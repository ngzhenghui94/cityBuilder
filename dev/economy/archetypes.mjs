// node dev/economy/archetypes.mjs [years]
import { manager, naive, run, SEEDS, median, levels, KIND, T, place, zoneNext, ensureRoad, C } from './lib.mjs';

const YEARS = +process.argv[2] || 10;
const { RES, COM, IND } = KIND;

export const BOTS = {
  planner: () => manager(),
  'naive-passive': () => naive(),
  'naive-reactive': () => naive({ reactive: true }),
  'coal-first': () => manager({ coalFirst: true }),
  // paints a huge area at once: all the cash goes into zones on day 0
  'over-zoner': () => manager({ batch: 12, lots: 40, reserve: 0, opening: (w, st) => { zoneNext(w, st, RES, 70, 300); zoneNext(w, st, IND, 30, 100); zoneNext(w, st, COM, 12, 0); } }),
  // lays the whole street grid first
  'road-spammer': () => manager({ opening: (w) => { for (const yr of [32, 27, 37, 22, 42, 17, 47]) ensureRoad(w, 58, yr) && ensureRoad(w, 6, yr); } }),
  'no-shops': () => manager({ shops: false }),
  'no-parks': () => manager({ parks: false }),
};

function row(name, rs) {
  const m = (i) => median(rs.map((r) => r.milestones[i] ?? null));
  const reached = (i) => rs.filter((r) => r.milestones.length > i).length;
  const f = (k) => median(rs.map((r) => r.final[k]));
  return {
    bot: name,
    first: median(rs.map((r) => r.firstBuild)),
    Hamlet: `${m(0) ?? '-'} (${reached(0)}/${rs.length})`,
    Village: `${m(1) ?? '-'} (${reached(1)})`,
    Town: `${m(2) ?? '-'} (${reached(2)})`,
    City: `${m(3) ?? '-'} (${reached(3)})`,
    Metro: `${m(4) ?? '-'} (${reached(4)})`,
    pop: f('pop'), money: f('money'), net: f('net'), happy: f('happy'),
    minMoney: Math.round(Math.min(...rs.map((r) => r.minMoney))),
    brokeDays: median(rs.map((r) => r.daysBroke)), brokeMax: Math.max(...rs.map((r) => r.longestBroke)),
    blocked: median(rs.map((r) => r.blocked)), dead: median(rs.map((r) => r.deadLongest)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const table = [];
  const detail = {};
  for (const [name, make] of Object.entries(BOTS)) {
    const rs = SEEDS.map((seed) => run(make(), seed, YEARS));
    table.push(row(name, rs));
    detail[name] = rs;
  }
  console.log(`\n== ${YEARS} years, ${SEEDS.length} seeds, medians; milestone = day reached (seeds that reached it) ==`);
  console.table(table);
  for (const [name, rs] of Object.entries(detail)) {
    const r = rs[0];
    console.log(`\n-- ${name}, seed ${r.seed}: opening money ${r.openingMoney}, first building day ${r.firstBuild}, milestones ${r.milestones.join(',')}, longest dead stretch ${r.deadLongest}d from day ${r.deadFrom}`);
    console.log(`   levels R ${levels(r.world, RES)} C ${levels(r.world, COM)} I ${levels(r.world, IND)}`);
    console.table(r.samples.filter((s) => [1, 2, 3, 4, 5, 7, 10, 15, 20].includes(s.year)));
  }
}
void T; void place; void C;
