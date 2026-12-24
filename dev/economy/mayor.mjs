// node dev/economy/mayor.mjs [years] [seeds]. Elapsed years; 0 = already reached, '-' = never.
import { pathToFileURL } from 'node:url';
import { availableParallelism } from 'node:os';
import { Worker, workerData, parentPort } from 'node:worker_threads';
import { advise } from '../../src/sim/advisors.js';
import { DAYS_PER_MONTH, MONTHS_PER_YEAR, SIZE, N, TERRAIN, KIND, TOOL_BY_ID as T, ECON, SERVICE, NEEDS,
  MILESTONES, ROADF, idx, inBounds, isZone, reachOf, sizeOf, anchorOf, footprint } from '../../src/sim/constants.js';
import { createCity } from '../../src/sim/starter.js';
import { applyTool, canPlace, createWorld, isUnlocked, setTax } from '../../src/sim/world.js';
import { budget, setFunding, takeLoan, tick } from '../../src/sim/sim.js';
import { addLine, step, DX, DY } from '../../src/sim/transport.js';
import { beside, updateWishes } from '../../src/sim/wishes.js';

const YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
const { ROAD, HIGHWAY, RES, COM, IND, RUBBLE, RAIL } = KIND;
const mid = SIZE / 2;
const x = (i) => i % SIZE, y = (i) => Math.floor(i / SIZE);
const put = (w, tool, i) => i >= 0 && applyTool(w, tool, x(i), y(i));
const free = (w, i) => !w.kind[i] || w.kind[i] === RUBBLE;
const zones = { r: T.res, c: T.com, i: T.ind };

// Trace the grid out from downtown through the starting streets. Only pay for the
// stretches we actually use. Leave the cross streets clear even on the second row.
function streets(w) {
  const root = idx(mid, mid), roads = [root], prev = new Int16Array(N).fill(-1);
  prev[root] = root;
  for (const i of roads) {
    for (let d = 0; d < 4; d++) {
      const j = step(i, d);
      if (j < 0 || prev[j] >= 0) continue;
      if (w.kind[j] !== ROAD && (w.kind[j] || ((x(j) - mid) % 10 && (y(j) - mid) % 5))) continue;
      prev[j] = i;
      roads.push(j);
    }
  }
  const laid = roads.filter((i) => w.kind[i] === ROAD);
  const tracks = [];
  for (let i = 0; i < N; i++) {
    if (w.kind[i] === RAIL || w.kind[i] === KIND.STATION || (w.kind[i] === ROAD && w.level[i] & ROADF.RAILX)) tracks.push(i);
  }
  function pave(i) {
    if (w.kind[i] === ROAD) return true;
    if (i !== root && !pave(prev[i])) return false;
    if (!put(w, T.road, i)) return false;
    laid.push(i);
    return true;
  }
  const link = roads.find((i) => beside(w.kind, i, HIGHWAY));
  const lots = [], seen = new Set();
  for (let depth = 1; depth <= ECON.roadReach; depth++) {
    for (const road of roads) for (let d = 0; d < 4; d++) {
      const a = x(road) + depth * DX[d], b = y(road) + depth * DY[d], i = idx(a, b);
      if (!inBounds(a, b) || prev[i] >= 0 || w.kind[i] || w.terrain[i] === TERRAIN.WATER || seen.has(i)) continue;
      seen.add(i);
      lots.push({ i, road, depth });
    }
  }
  // Interleave shops and homes, with a buffer between housing and the industrial west.
  const parcels = {};
  for (const tool of Object.values(zones)) {
    const industrial = tool.kind === IND;
    const score = ({ i, depth }) => Math.abs(x(i) - (industrial ? 22 : 34)) + Math.abs(y(i) - mid) + depth * 2;
    parcels[tool.kind] = lots.filter(({ i }) => industrial ? x(i) < 26 : x(i) >= 28 && ((x(i) + 2 * y(i)) % 5 === 0) === (tool.kind === COM))
      .sort((a, b) => score(b) - score(a));
  }
  function zone(tool, n) {
    const list = parcels[tool.kind];
    while (n && list.length && w.money >= tool.cost) {
      const { i, road } = list.at(-1);
      if (free(w, i)) {
        if (!pave(road)) break;
        if (!w.powerSupply || (w.powerGrid[road] && beside(w.powerGrid, i, w.powerGrid[road]))) {
          if (!put(w, tool, i)) break;
          n--;
        }
      }
      list.pop();
    }
  }
  // Try existing frontage first. A shore or big footprint may need a new spur.
  function utility(tool) {
    if (w.money < tool.cost || !isUnlocked(w, tool)) return false;
    const size = sizeOf(tool.kind), off = (size - 1) >> 1;
    for (const list of [laid, roads]) for (const road of list) {
      for (let d = 0; d < 4; d++) {
        const i = step(road, d);
        if (i < 0 || !free(w, i) || prev[i] >= 0 || w.terrain[i] === TERRAIN.WATER) continue;
        if (tool === T.coal && x(i) > 23) continue;
        const a = x(i) + off + Math.min(0, DX[d]) * (size - 1);
        const b = y(i) + off + Math.min(0, DY[d]) * (size - 1);
        if (!canPlace(w, tool, a, b).ok) continue;
        if (size > 1 && footprint(tool.kind, a, b).some((p) => prev[idx(p.x, p.y)] >= 0)) continue;
        if (pave(road) && applyTool(w, tool, a, b)) return true;
      }
    }
    return false;
  }
  function repair(tool) {
    if (tool === T.road) {
      for (const i of laid) if (free(w, i)) put(w, T.road, i);
    } else {
      for (const i of tracks) {
        if (free(w, i) && laid.includes(i)) put(w, T.road, i); // restore a crossing, not a roadblock
        if (free(w, i) || w.kind[i] === ROAD) put(w, T.rail, i);
      }
    }
  }
  return { zone, utility, repair, tracks, reserved: prev, start: () => pave(root), link: () => link !== undefined && pave(link) };
}

// Score every site by unserved people inside its actual funded catchment. Packed
// starter blocks may need to give up an empty lot or a cottage for the service.
function serve(w, grid, tool) {
  if (w.money < tool.cost) return false;
  const service = SERVICE[tool.kind], reach = service ? reachOf(w, tool.kind) : 3;
  const scores = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (w.kind[i] !== RES || !w.level[i] || (service ? w.services[i] & service.bit : w.landValue[i] >= 150)) continue;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = Math.abs(dy) - reach; dx <= reach - Math.abs(dy); dx++) {
      if (inBounds(x(i) + dx, y(i) + dy)) scores[i + dx + SIZE * dy] += ECON.housing[w.level[i]];
    }
  }
  let best = -1, most = 0;
  for (let i = 0; i < N; i++) {
    if (tool === T.fire) for (const f of w.fires) {
      if (!(w.services[f.i] & service.bit) && Math.abs(x(f.i) - x(i)) + Math.abs(y(f.i) - y(i)) <= reach) scores[i] += w.population + 1;
    }
    if (scores[i] <= most || grid.reserved[i] >= 0 || w.terrain[i] === TERRAIN.WATER || !beside(w.powered, i, 1) || (service && !w.roadAccess[i])) continue;
    if (!free(w, i) && !(isZone(w.kind[i]) && w.level[i] <= 1)) continue;
    const score = scores[i] - (isZone(w.kind[i]) ? 10 + 30 * w.level[i] : 0);
    if (score > most) { most = score; best = i; }
  }
  if (best < 0 || w.money < tool.cost + T.bulldoze.cost + ECON.forestClearCost) return false;
  if (isZone(w.kind[best])) put(w, T.bulldoze, best);
  return put(w, tool, best);
}

function widen(w) {
  let best = -1, most = 0;
  for (let i = 0; i < N; i++) if (w.traffic[i] > most && !(w.level[i] & ROADF.AVENUE)) {
    best = i;
    most = w.traffic[i];
  }
  return put(w, T.avenue, best);
}

// Advisors: the first named tool only. A failed purchase never lets a lower
// priority suggestion jump the queue. Zoning includes its connecting street.
function follow(w, grid, tool) {
  if (isZone(tool.kind)) grid.zone(tool, 8);
  else if (SERVICE[tool.kind] || tool === T.park) serve(w, grid, tool);
  else if (tool === T.road && !w.upkeep.roads) grid.start();
  else if (tool === T.road || tool === T.rail) grid.repair(tool);
  else if (tool === T.avenue) widen(w);
  else if (tool === T.bus) {
    const near = (kind) => w.kind.findIndex((k, i) => k === ROAD && beside(w.kind, i, kind) && !w.cover[i]);
    const a = near(RES), b = near(IND);
    if (a >= 0 && b >= 0) addLine(w, 'bus', [a, b]);
  } else if (tool === T.tower) {
    const { x: a, y: b } = w.storm || w.zombies[0] || { x: mid, y: mid };
    // A tower on a wrecked street would block the next road repair.
    for (let i = 0; i < N; i++) if (grid.reserved[i] < 0 && Math.hypot(x(i) - a, y(i) - b) <= 4 && put(w, tool, i)) break;
  } else grid.utility(tool);
}

// The planner and pledge builders share a grid, reserves and construction rules.
// Neglectful buys only streets, zoning and electricity. Fixed tax and omissions
// let a paired run isolate a budget choice without changing the simulation.
export function builder(w, { player = 'Planner', tax, omit } = {}) {
  const grid = streets(w), plan = player === 'Planner';
  // Keep destroyed tracks clear for the transport advisor's repair, just like streets.
  if (player === 'Advisors') for (const i of grid.tracks) if (grid.reserved[i] < 0) grid.reserved[i] = i;
  updateWishes(w);
  if (tax !== undefined) setTax(w, tax);
  if (plan && !w.population && w.money < 10000) takeLoan(w);
  function act(pledge) {
    if (player === 'Advisors') {
      const advice = advise(w).find((a) => a.tool);
      if (advice) follow(w, grid, T[advice.tool]);
      return advice?.title;
    }
    const net = w.income - w.expenses;
    if (plan) {
      if (w.day % DAYS_PER_MONTH === 0) {
        const tight = net < 0 && w.money < -net * 90;
        if (tax === undefined) {
          const rate = tight ? 12 : ECON.defaultTax;
          if (rate !== w.taxes.r) setTax(w, rate);
        }
        for (const dept of ['fire', 'police', 'health', 'education']) setFunding(w, dept, tight ? 60 : 100);
        grid.repair(T.road);
      }
      if (!w.linked && w.money > 1500) grid.link();
    }
    const spare = w.powerSupply - w.powerDemand;
    if (spare < Math.max(18, w.powerDemand * 0.04)) {
      // Save for bulk capacity instead of buying 12 turbines at double the upkeep.
      if (w.money > T.coal.cost + 800) grid.utility(T.coal);
      else if (plan && w.powerSupply >= ECON.power[KIND.COAL] && net > 10) return;
      else if (spare < 12) grid.utility(T.wind);
    }
    if (plan) {
      if (omit !== 'water' && w.waterSupply - w.waterDemand < 20 && w.money > 450) grid.utility(T.watertower);
      for (const z in NEEDS) if (w.capped[z]) {
        const tool = Object.values(T).find((t) => t.kind === NEEDS[z].kind);
        if (isUnlocked(w, tool) && !grid.utility(tool)) return;
      }
      if (pledge && SERVICE[T[pledge.tool].kind] && pledge.current < pledge.goal) serve(w, grid, T[pledge.tool]);
      if (w.money > 1700 && net > 12) {
        const services = ['police', 'fire', 'school', 'clinic'].sort((a, b) => w[`${a}Residents`] - w[`${b}Residents`]);
        for (const id of services) {
          if (id !== omit && w.population - w[`${id}Residents`] > 180 && serve(w, grid, T[id])) break;
        }
      }
      if (w.money > 700 && net > 5 && w.population && (w.land < 122 || w.happiness < pledge?.minHappy)) serve(w, grid, T.park);
      if (w.transport.jam && w.money > 400) widen(w);
    }
    for (const z of ['r', 'i', 'c']) {
      if (w.money < 350 || w.demand[z] <= 0.1) continue;
      const tool = zones[z];
      let vacant = 0;
      for (let i = 0; i < N; i++) if (w.kind[i] === tool.kind && !w.level[i]) vacant++;
      if (vacant < (z === 'r' ? 24 : 12)) grid.zone(tool, z === 'r' ? 6 : 3);
    }
  }
  return act;
}

// As in starter.js, skip expensive commute solves between samples. Keep growth,
// budget, emergencies and council on daily ticks; refresh traffic each month.
export function day(w) {
  const events = tick(w, { transport: w.day % DAYS_PER_MONTH === 0 });
  if (w.targets.some(Boolean)) updateWishes(w);
  return events;
}

// Storm and quake totals count whole buildings, not road tiles or footprint
// parts. Fires don't emit totals; watch the buildings on their last burn day.
export function play(start, player, seed, years, options) {
  const w = start === 'Ready' ? createCity(seed) : createWorld(seed);
  w.money = { Ready: 7500, Easy: 20000, Normal: 7500, Hard: 3000 }[start];
  const act = builder(w, { player, ...options });
  const row = { start, player, seed };
  let rank = w.milestone, lost = 0, broke = 0, capped = 0, last, repeats = 0;
  const loans = w.loans.length, burning = new Set();
  for (const [i, m] of MILESTONES.entries()) row[m.name] = i < rank ? 0 : '-';
  for (let d = 0; d < years * YEAR; d++) {
    if (d % 5 === 0) {
      const title = act();
      if (title) {
        repeats = title === last ? repeats + 1 : 1;
        last = title;
      }
    }
    burning.clear();
    for (const f of w.fires) if (f.left === 1 && w.kind[f.i]) burning.add(anchorOf(w, f.i));
    for (const e of day(w)) {
      const hit = e.text.match(/([\d,]+) buildings? lost\./);
      if (hit) lost += Number(hit[1].replaceAll(',', ''));
    }
    for (const i of burning) if (w.kind[i] === RUBBLE || (isZone(w.kind[i]) && !w.level[i])) lost++;
    if (w.money < 0) broke++;
    if (w.capped.r || w.capped.c || w.capped.i) capped++;
    while (rank < w.milestone) row[MILESTONES[rank++].name] = +(w.day / YEAR).toFixed(2);
  }
  const { net } = budget(w);
  Object.assign(row, { residents: w.population, jobs: w.jobs, happy: w.happiness, crime: w.crimeRate,
    cash: Math.round(w.money), net, broke, capped, loans, lost: lost + (w.storm?.lost ?? 0) });
  if (last) row.advice = `${last} ×${repeats}`;
  return { row, world: w };
}

// Keep independent games parallel without changing the order of the table.
export async function games(url, inputs) {
  const rows = [];
  let next = 0;
  async function run() {
    while (next < inputs.length) {
      const i = next++;
      rows[i] = await new Promise((resolve, reject) => {
        new Worker(url, { workerData: inputs[i] }).once('message', resolve).once('error', reject);
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), inputs.length) }, run));
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (parentPort) parentPort.postMessage(play(...workerData).row);
  else {
    const years = Number(process.argv[2]) || 12, seeds = Number(process.argv[3]) || 3;
    const inputs = [];
    for (const player of ['Planner', 'Neglectful', 'Advisors']) for (const start of ['Ready', 'Easy', 'Normal', 'Hard']) {
      for (let seed = 1; seed <= seeds; seed++) inputs.push([start, player, seed, years]);
    }
    console.log('Rank = elapsed years (0: at start). Net per day; broke/capped in days. Monthly commutes.');
    console.table(await games(new URL(import.meta.url), inputs));
  }
}
