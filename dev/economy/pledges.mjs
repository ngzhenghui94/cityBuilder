// Plays pledges back to back with simple builders. Usage: node dev/economy/pledges.mjs [rounds]
import { createCity } from '../../src/sim/starter.js';
import { offers, acceptPledge, activePledge } from '../../src/sim/council.js';
import { tick } from '../../src/sim/sim.js';
import { applyTool } from '../../src/sim/world.js';
import { ECON, KIND, N, SERVICE_REACH, SIZE, TERRAIN, TOOL_BY_ID as T } from '../../src/sim/constants.js';

const rounds = Number(process.argv[2]) || 14;
const neighbours = (i) => [i % SIZE && i - 1, i % SIZE < SIZE - 1 && i + 1, i - SIZE, i + SIZE];
const put = (w, tool, i) => i >= 0 && applyTool(w, T[tool], i % SIZE, Math.floor(i / SIZE));

function sites(w, cottages = false) {
  const out = [];
  for (let i = 0; i < N; i++)
    if ((!w.kind[i] || (cottages && w.kind[i] === KIND.RES && w.level[i] < 2)) &&
      w.terrain[i] !== TERRAIN.WATER && w.roadAccess[i] && neighbours(i).some((j) => j !== false && w.powered[j])) out.push(i);
  return out;
}

function bestSite(w, bit) {
  let best = -1, most = 0;
  for (const i of sites(w, true)) {
    let n = 0;
    for (let j = 0; j < N; j++)
      if (w.kind[j] === KIND.RES && !(w.services[j] & bit) &&
        Math.abs(i % SIZE - j % SIZE) + Math.abs(Math.floor(i / SIZE) - Math.floor(j / SIZE)) <= SERVICE_REACH) n += ECON.housing[w.level[j]];
    if (n > most) { most = n; best = i; }
  }
  return best;
}

const onStreet = (i) => i % SIZE % 4 === 0 || Math.floor(i / SIZE) % 5 === 0;

// Lays a loose street grid out from the town and zones beside it.
function expand(w, zones) {
  let roads = 3, lots = 6;
  const start = (w.day * 977) % N;
  for (let k = 0; k < N && (roads || lots) && w.money > 600; k++) {
    const i = (start + k) % N;
    if (w.kind[i] || w.terrain[i] === TERRAIN.WATER) continue;
    const beside = neighbours(i).filter((j) => j !== false && j >= 0 && j < N);
    if (roads && onStreet(i) && beside.some((j) => w.kind[j] === KIND.ROAD)) { if (put(w, 'road', i)) roads--; }
    else if (lots && !onStreet(i) && w.roadAccess[i] && beside.some((j) => w.powered[j]) && put(w, zones[lots % zones.length], i)) lots--;
  }
}

// Works on the pledge in hand, buying clinics and parks when happiness nears the floor.
function build(w, p) {
  if (w.powerSupply - w.powerDemand < 25) put(w, w.money > 4500 ? 'coal' : 'wind', sites(w)[0] ?? -1);
  if (w.happiness < p.minHappy + 5) {
    const i = w.day % 5 ? -1 : bestSite(w, 2);
    if (i >= 0 && w.money > 1500) {
      if (w.kind[i]) put(w, 'bulldoze', i);
      put(w, 'clinic', i);
    } else if (w.money > 400) put(w, 'park', sites(w)[w.day % 7] ?? -1);
  }
  if (p.current >= p.goal) return;
  const service = p.tool === 'school' || p.tool === 'clinic';
  if (service && w.money >= T[p.tool].cost + 200) {
    const i = bestSite(w, p.tool === 'school' ? 1 : 2);
    if (i >= 0 && w.kind[i]) put(w, 'bulldoze', i);
    if (put(w, p.tool, i)) return;
  }
  if (w.population < 7000) expand(w, p.id === 'jobs' ? ['ind', 'com', 'res'] : ['res', 'res', 'com', 'ind']);
}

const PLAYERS = { 'Schools and clinics': () => 0, 'Homes and jobs': () => 1, Mixed: (r) => (r % 4 < 2 ? 0 : 1) };
for (const [name, choose] of Object.entries(PLAYERS)) {
  const table = [];
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = createCity(seed), row = { seed };
    for (let r = 0; r < rounds; r++) {
      const p = offers(w)[choose(r)], won = w.council.won, start = w.day;
      if (!acceptPledge(w, p.id).ok) { row[r + 1] = 'broke'; break; }
      for (let d = 0; w.council.active; d++) { build(w, activePledge(w)); tick(w); }
      row[r + 1] = `${w.council.won > won ? '' : 'LOST '}+${Math.max(0, p.goal - p.current)} ${w.day - start}d`;
    }
    table.push({ ...row, won: w.council.won, cash: Math.round(w.money), happy: w.happiness });
  }
  console.log(name);
  console.table(table);
}
