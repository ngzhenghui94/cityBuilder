// node dev/economy/probes.mjs : soft locks, exploits, and "is X a real decision" sweeps
import { manager, naive, run, SEEDS, median, levels, KIND, T, place, zoneNext, ensureRoad, buildPlant, C, W, S, idx, count } from './lib.mjs';
const { RES, COM, IND, ROAD, COAL, WIND, PARK, NONE } = KIND;
const N = C.N, SIZE = C.SIZE;
const med = (rs, f) => median(rs.map(f));
const sweep = (label, variants, years = 10, seeds = SEEDS.slice(0, 6)) => {
  const rows = [];
  for (const [name, make] of Object.entries(variants)) {
    const rs = seeds.map((s) => run(make(), s, years));
    rows.push({ variant: name, Hamlet: med(rs, (r) => r.milestones[0]), Village: med(rs, (r) => r.milestones[1]), Town: med(rs, (r) => r.milestones[2]), City: med(rs, (r) => r.milestones[3]),
      popY3: med(rs, (r) => r.samples[2]?.pop), popEnd: med(rs, (r) => r.final.pop), moneyEnd: med(rs, (r) => r.final.money), netEnd: med(rs, (r) => r.final.net),
      happy: med(rs, (r) => r.final.happy), minMoney: Math.round(Math.min(...rs.map((r) => r.minMoney))), brokeDays: med(rs, (r) => r.daysBroke), dead: med(rs, (r) => r.deadLongest) });
  }
  console.log(`\n== ${label} (${years}y, ${seeds.length} seeds, medians) ==`);
  console.table(rows);
};

// ---------- 1. hard locks: scripted openings, then the player can only watch -----------------
function scripted(name, setup, days = 1800, during) {
  const out = [];
  for (const seed of SEEDS.slice(0, 6)) {
    const w = W.createWorld(seed);
    setup(w);
    const open = w.money;
    let min = w.money, broke = 0, firstBroke = null, peak = 0;
    for (let d = 0; d < days; d++) {
      S.tick(w);
      during?.(w);
      min = Math.min(min, w.money);
      peak = Math.max(peak, w.population);
      if (w.money < 0) { broke++; firstBroke ??= w.day; }
    }
    out.push({ seed, open: Math.round(open), pop: w.population, peak, money: Math.round(w.money), net: +(w.income - w.expenses).toFixed(1), min: Math.round(min), broke, firstBroke });
  }
  console.log(`\n-- ${name}`);
  console.table(out);
}
const hintTown = (w) => naive().start(w);
const spendOn = (w, tool, cells) => { for (const [x, y] of cells) place(w, tool, x, y); };

scripted('LOCK A: all the money into roads, nothing left to zone (grid of streets first)', (w) => {
  for (let y = 12; y <= 52; y += 4) for (let x = 12; x <= 52; x++) place(w, T.road, x, y);
});
scripted('LOCK B: all the money into zones + roads, no power plant', (w) => {
  for (let x = 20; x <= 44; x++) place(w, T.road, x, 32);
  for (let x = 20; x <= 44; x++) for (const y of [30, 31, 33, 34]) place(w, y < 32 ? T.res : x < 30 ? T.ind : T.com, x, y);
  for (let x = 20; x <= 44; x++) place(w, T.road, x, 37);
  for (let x = 20; x <= 44; x++) for (const y of [35, 36, 38, 39]) place(w, T.res, x, y);
  for (let x = 20; x <= 44 && w.money > 60; x++) place(w, T.res, x, 29);
});
scripted('LOCK C: hint town, then a coal plant right next to the homes with the Hamlet bonus (no new zones)', hintTown, 3600, (w) => {
  if (w.milestone >= 1 && !count(w, COAL) && w.money >= 3000) place(w, T.coal, 31, 29);
});
scripted('LOCK D: hint town + 2 coal plants on day 0 (over-investing in power)', (w) => { hintTown(w); place(w, T.coal, 39, 31); place(w, T.wind, 39, 33); place(w, T.wind, 39, 34); place(w, T.wind, 40, 32); });
scripted('LOCK E: hint town + parks everywhere with all remaining money', (w) => { hintTown(w); for (let x = 26; w.money >= 150 && x < 60; x++) place(w, T.park, x, 29) || place(w, T.park, x, 35); });
scripted('LOCK F: healthy 1-turbine town, plant bulldozed by mistake on day 200 with < $500 in hand', hintTown, 1800, (w) => {
  if (w.day === 200) { place(w, T.bulldoze, 38, 32); w.money = Math.min(w.money, 300); }
});
scripted('LOCK G: tax slammed to 20% on day 200 and left there (hint town + 2nd turbine)', (w) => { hintTown(w); place(w, T.wind, 38, 31); }, 3600, (w) => { if (w.day === 200) W.setTax(w, 20); });

// ---------- 2. sweeps ---------------------------------------------------------------------------
if (!process.env.LOCKS_ONLY) {
sweep('TAX: fixed rate all game (planner)', Object.fromEntries([0, 5, 7, 9, 11, 13, 15, 17, 20].map((t) => [`tax ${t}`, () => manager({ tax: () => t })])));
sweep('TAX EXPLOIT: grow cheap, then harvest', {
  'tax 9 (baseline)': () => manager(),
  'tax 0 until 1000 pop, then 17': () => manager({ tax: (w) => (w.population < 1000 && w.milestone < 3 ? 0 : 17) }),
  'tax 4 until Y3, then 16': () => manager({ tax: (w) => (w.day < 1080 ? 4 : 16) }),
  'pulse: 20% for 30d, 0% for 30d': () => manager({ tax: (w) => (Math.floor(w.day / 30) % 2 ? 20 : 0) }),
  'tax 16 always': () => manager({ tax: () => 16 }),
});
sweep('POWER: coal vs wind (planner)', {
  auto: () => manager(),
  'wind only': () => manager({ power: 'wind' }),
  'coal only': () => manager({ power: 'coal', coalFirst: true }),
});
sweep('PARKS / SHOPS (planner)', {
  baseline: () => manager(),
  'no parks': () => manager({ parks: false }),
  'no shops': () => manager({ shops: false }),
  'no shops, no parks': () => manager({ shops: false, parks: false }),
});
sweep('ACTIVITY: how often the player acts / how much they zone at a time', {
  'every 5d, 4 tiles (active)': () => manager(),
  'every 30d, 4 tiles (casual)': () => manager({ every: 30 }),
  'every 90d, 6 tiles (idle)': () => manager({ every: 90, batch: 6 }),
  'every 5d, 12 tiles, keep 12 lots free': () => manager({ batch: 12, lots: 12 }),
  'every 5d, 24 tiles, keep 40 lots free (sprawl)': () => manager({ batch: 24, lots: 40 }),
  'sprawl + no parks': () => manager({ batch: 24, lots: 40, parks: false }),
});
}

// ---------- 3. coherence metrics on the planner's year-10 city ---------------------------------
{
  const rows = [];
  for (const seed of SEEDS.slice(0, 6)) {
    const r = run(manager(), seed, 10), w = r.world;
    let built = 0, jag = 0, pairs = 0, jagPairs = 0;
    const byRing = {};
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = idx(x, y);
      if (!C.isZone(w.kind[i]) || !w.level[i]) continue;
      built++;
      let worst = 0;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const j = idx(x + dx, y + dy);
        if (!C.inBounds(x + dx, y + dy) || !C.isZone(w.kind[j])) continue;
        const d = Math.abs(w.level[i] - w.level[j]);
        worst = Math.max(worst, d);
        if (dx + dy > 0) { pairs++; if (d >= 2) jagPairs++; }
      }
      if (worst >= 2) jag++;
      if (w.kind[i] === RES) { const ring = Math.min(4, Math.floor(Math.hypot(x - 36, y - 32) / 6)); (byRing[ring] ??= []).push(w.level[i]); }
    }
    const mean = (a) => (a ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(2) : '-');
    rows.push({ seed, built, 'tiles with a neighbour 2+ levels apart %': Math.round((100 * jag) / built), 'adjacent pairs 2+ apart %': Math.round((100 * jagPairs) / pairs),
      'mean RES level by ring (0-6,6-12,..)': [0, 1, 2, 3, 4].map((k) => mean(byRing[k])).join(' ') });
  }
  console.log('\n== COHERENCE of the planner city at year 10 ==');
  console.table(rows);
}
void [naive, levels, zoneNext, ensureRoad, buildPlant, ROAD, WIND, PARK, NONE, COM, IND, N];
