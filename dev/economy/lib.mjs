// Throwaway economy harness: bots that play the sim as different player archetypes.
// SIM env var picks the sim directory so the same bots can play a patched copy.
const dir = process.env.SIM || '../../src/sim';
export const C = await import(`${dir}/constants.js`);
export const W = await import(`${dir}/world.js`);
export const S = await import(`${dir}/sim.js`);
const { idx, inBounds, KIND, TERRAIN, TOOL_BY_ID: T, ECON, MILESTONES, N, isZone } = C;
const { ROAD, RES, COM, IND, COAL, WIND, PARK, NONE } = KIND;

export const place = (w, tool, x, y) => inBounds(x, y) && W.applyTool(w, tool, x, y);
export const count = (w, kind, minLevel = 0) => {
  let n = 0;
  for (let i = 0; i < N; i++) if (w.kind[i] === kind && w.level[i] >= minLevel) n++;
  return n;
};
const emptyLots = (w, kind) => {
  let n = 0;
  for (let i = 0; i < N; i++) if (w.kind[i] === kind && w.level[i] === 0) n++;
  return n;
};

// ---- shared town plan: trunk road at x=25, avenues every 5 rows, industry west, shops then homes east
const TRUNK = 25;
const AVENUES = [32, 27, 37, 22, 42, 17, 47, 12, 52, 7, 57];
const ROWS = [-1, 1, -2, 2];
const isParkSlot = (x, dy) => dy === 2 && (x - 32) % 8 === 3;
function slots(x0, x1, order) {
  const out = [];
  for (const yr of AVENUES)
    for (let x = x0; x0 <= x1 ? x <= x1 : x >= x1; x += x0 <= x1 ? 1 : -1)
      for (const dy of ROWS) out.push({ x, y: yr + dy, yr, dy, key: Math.abs(x - x0) / 1.6 + Math.abs(yr - 32) * order });
  return out.sort((a, b) => a.key - b.key);
}
const PLAN = {
  [RES]: slots(32, 60, 1).filter((s) => !isParkSlot(s.x, s.dy)),
  [COM]: slots(26, 31, 1),
  [IND]: slots(16, 3, 1),
  park: slots(32, 60, 1).filter((s) => isParkSlot(s.x, s.dy)),
  coal: slots(18, 17, 1),
  wind: slots(24, 19, 1),
};

// continuous road from the trunk to (x, yr); returns false if money ran out
function ensureRoad(w, x, yr) {
  const step = (a, b, fn) => {
    for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? 1 : -1) if (!fn(v)) return false;
    return true;
  };
  const road = (rx, ry) => w.kind[idx(rx, ry)] === ROAD || (w.kind[idx(rx, ry)] === NONE && place(w, T.road, rx, ry));
  return step(32, yr, (y) => road(TRUNK, y)) && step(TRUNK, x, (rx) => road(rx, yr));
}

function zoneNext(w, st, kind, n, reserve, withRoads = true) {
  const tool = { [RES]: T.res, [COM]: T.com, [IND]: T.ind }[kind];
  const list = PLAN[kind];
  let done = 0;
  while (done < n && st.cur[kind] < list.length) {
    const s = list[st.cur[kind]];
    if (w.money < tool.cost + 80 + reserve) break;
    st.cur[kind]++;
    if (!inBounds(s.x, s.y) || w.terrain[idx(s.x, s.y)] === TERRAIN.WATER || w.kind[idx(s.x, s.y)] !== NONE) continue;
    if (withRoads && !w.roadAccess[idx(s.x, s.y)] && !ensureRoad(w, s.x, s.yr)) { st.cur[kind]--; break; }
    if (withRoads && w.kind[idx(s.x, s.yr)] !== ROAD && !ensureRoad(w, s.x, s.yr)) { st.cur[kind]--; break; }
    if (place(w, tool, s.x, s.y)) done++;
  }
  return done;
}

function buildPlant(w, st, which) {
  const list = PLAN[which], tool = T[which];
  while (st.cur[which] < list.length) {
    const s = list[st.cur[which]];
    if (w.money < tool.cost + 100) return false;
    st.cur[which]++;
    if (w.terrain[idx(s.x, s.y)] === TERRAIN.WATER || w.kind[idx(s.x, s.y)] !== NONE) continue;
    if (!ensureRoad(w, s.x, s.yr)) { st.cur[which]--; return false; }
    if (place(w, tool, s.x, s.y)) return true;
  }
  return false;
}

function buildParks(w, st, reserve) {
  for (const s of PLAN.park) {
    if (w.money < 150 + reserve) return;
    if (!inBounds(s.x, s.y) || w.kind[idx(s.x, s.y)] !== NONE || w.terrain[idx(s.x, s.y)] === TERRAIN.WATER) continue;
    let homes = 0;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++)
        if (inBounds(s.x + dx, s.y + dy) && w.kind[idx(s.x + dx, s.y + dy)] === RES && w.level[idx(s.x + dx, s.y + dy)] >= 1) homes++;
    if (homes >= 6) place(w, T.park, s.x, s.y);
  }
}

/**
 * The generic "manager" bot. opts: shops, parks, coalFirst, reserve, batch (tiles zoned per decision),
 * every (days between decisions), tax(world) -> percent, power: 'auto' | 'wind' | 'coal'
 */
export function manager(opts = {}) {
  const o = { shops: true, parks: true, reserve: 300, batch: 4, every: 5, power: 'auto', lots: 3, ...opts };
  const st = { cur: { [RES]: 0, [COM]: 0, [IND]: 0, park: 0, coal: 0, wind: 0 } };
  return {
    st,
    start(w) {
      ensureRoad(w, 32, 32);
      if (o.coalFirst) buildPlant(w, st, 'coal');
      else buildPlant(w, st, 'wind');
      o.opening?.(w, st, { zoneNext, ensureRoad, buildPlant });
      zoneNext(w, st, RES, 8, 0);
      zoneNext(w, st, IND, 4, 0);
    },
    act(w) {
      if (w.day % o.every) return;
      if (o.tax) {
        const t = o.tax(w);
        if (w.taxes.r !== t || w.taxes.c !== t || w.taxes.i !== t) W.setTax(w, t);
      }
      // power first: nothing grows without spare capacity
      const spare = w.powerSupply - w.powerDemand;
      if (spare < Math.max(8, 0.08 * w.powerDemand)) {
        const wantCoal = o.power === 'coal' || (o.power === 'auto' && (count(w, WIND) >= 3 || w.powerDemand >= 60));
        if (!(wantCoal && buildPlant(w, st, 'coal')) && (o.power !== 'coal' || spare < 3) && (!wantCoal || spare < 3 || o.power === 'wind')) buildPlant(w, st, 'wind');
      }
      const kinds = o.shops ? [RES, IND, COM] : [RES, IND];
      const d = { [RES]: w.demand.r, [COM]: w.demand.c, [IND]: w.demand.i };
      for (const k of kinds) if (d[k] > 0.15 && emptyLots(w, k) < o.lots) zoneNext(w, st, k, o.batch, o.reserve);
      if (o.parks) buildParks(w, st, o.reserve + 300);
    },
  };
}

// ---- the literal hint follower: road, homes + industry beside it, one turbine touching the road, 4x, watch.
export function naive({ reactive = false } = {}) {
  let ext = 0;
  return {
    start(w) {
      for (let x = 26; x <= 37; x++) place(w, T.road, x, 32);
      for (let x = 26; x <= 37; x++) { place(w, T.res, x, 31); place(w, T.res, x, 30); place(w, T.ind, x, 33); place(w, T.ind, x, 34); }
      place(w, T.wind, 38, 32);
    },
    act(w, events) {
      if (!reactive) return;
      // reacts only to what the game tells them: power toasts -> another turbine; spare cash -> more of the same
      if (events.some((e) => /power/i.test(e.text)) && w.money >= 500) {
        for (let y = 31; y >= 20; y--) if (place(w, T.wind, 38, y) ) break;
      }
      if (w.day % 60 === 0 && w.money > 1500) {
        ext++;
        const y = 32 + (ext % 2 ? -5 : 5) * Math.ceil(ext / 2);
        for (let yy = Math.min(32, y); yy <= Math.max(32, y); yy++) place(w, T.road, 25, yy);
        for (let x = 25; x <= 37; x++) place(w, T.road, x, y);
        for (let x = 26; x <= 37; x++) { place(w, T.res, x, y - 1); place(w, T.res, x, y - 2); place(w, T.ind, x, y + 1); place(w, T.ind, x, y + 2); }
      }
    },
  };
}

// ---- runner -----------------------------------------------------------------------------------
export function run(bot, seed, years = 10, sampleEvery = 360) {
  const w = W.createWorld(seed);
  bot.start(w);
  const days = years * 360;
  const r = { seed, firstBuild: null, milestones: [], minMoney: w.money, daysBroke: 0, longestBroke: 0, blocked: 0, deadLongest: 0, deadFrom: 0,
    warnings: 0, samples: [], peakPop: 0, openingMoney: w.money };
  let brokeRun = 0, lastPop = 0, lastGrowDay = 0;
  for (let d = 0; d < days; d++) {
    const events = S.tick(w);
    for (const e of events) {
      if (e.type === 'milestone') r.milestones.push(w.day);
      if (e.type === 'warning') r.warnings++;
    }
    bot.act(w, events);
    if (r.firstBuild === null && w.population > 0) r.firstBuild = w.day;
    r.minMoney = Math.min(r.minMoney, w.money);
    if (w.money < 0) { r.daysBroke++; brokeRun++; r.longestBroke = Math.max(r.longestBroke, brokeRun); } else brokeRun = 0;
    if (w.money < 40) r.blocked++;
    if (w.population > lastPop) { lastPop = w.population; lastGrowDay = w.day; }
    else if (r.firstBuild !== null && w.day - lastGrowDay > r.deadLongest) { r.deadLongest = w.day - lastGrowDay; r.deadFrom = lastGrowDay; }
    r.peakPop = Math.max(r.peakPop, w.population);
    if (w.day % sampleEvery === 0)
      r.samples.push({ year: w.day / 360, pop: w.population, jobs: w.jobs, money: Math.round(w.money), net: +(w.income - w.expenses).toFixed(1),
        inc: w.income, exp: w.expenses, happy: w.happiness, dr: +w.demand.r.toFixed(2), dc: +w.demand.c.toFixed(2), di: +w.demand.i.toFixed(2),
        pw: `${w.powerDemand}/${w.powerSupply}` });
  }
  r.world = w;
  r.final = r.samples.at(-1);
  return r;
}

export const SEEDS = [1, 2, 3, 7, 42, 1234, 99991, 20261120];
export const median = (a) => { const s = a.filter((v) => v != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
export const levels = (w, kind) => [0, 1, 2, 3].map((l) => { let n = 0; for (let i = 0; i < N; i++) if (w.kind[i] === kind && w.level[i] === l) n++; return n; });
export { T, KIND, ECON, MILESTONES, isZone, idx, zoneNext, ensureRoad, buildPlant, PLAN };
