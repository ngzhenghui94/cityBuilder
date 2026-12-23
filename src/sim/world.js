// World state, terrain generation, placement rules and everything derived from the tiles.
// Pure logic: no three.js, no DOM. recompute() derives city stats from the tiles, tax rate,
// policies and traffic, so a save only needs the primary data.

import { SIZE, N, idx, inBounds, TERRAIN, KIND, KIND_COUNT, isZone, MAX_LEVEL, ECON, TOOLS, TOOL_BY_ID, ROADF, WORK_RATIO, SERVICE_REACH } from './constants.js';
import { step, railOpen, dropStops, emptyTransport, load, wear } from './transport.js';
import { createCouncil } from './council.js';

const { GRASS, WATER, FOREST } = TERRAIN;
const { NONE, ROAD, RES, COM, IND, COAL, PARK, HIGHWAY, RAIL, STATION, SCHOOL, CLINIC } = KIND;
const HIGHWAY_INSET = 4; // tiles from the map edge
const TRADE = { r: 0.1, c: 0.3, i: 0.3 }; // demand added while the city is linked to the highway
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const byKind = (table) => Array.from({ length: KIND_COUNT }, (_, k) => table[k] || 0);
const SUPPLY = byKind(ECON.power);
const UPKEEP = byKind(ECON.upkeep);
const LABEL = byKind(Object.fromEntries([...TOOLS].reverse().map((t) => [t.kind, t.label]))); // the first tool of a kind names it

// --- balance knobs that are not part of the shared contract ---
export { WORK_RATIO };
const COM_SHARE = 0.22; // shop jobs wanted per resident
const EMIT_IND = [0, 4, 7, 11]; // pollution emitted per industry tile, by level
const EMIT_COAL = 70;
const AMENITY = { park: 50, water: 2.5, forest: 2 };
const COMMUTE_OK = 26; // minutes; longer average commutes cost happiness and demand for homes
const FIELD_RADIUS = 3; // pollution and amenity reach 2 * radius tiles
const BASE_LAND = 80;
const COVER_LAND = [0, 10, 24]; // land value for walking distance to a bus stop / a train station
const NOISE = 16; // land value lost beside a road running at capacity (twice that when it is twice as busy)
const LAND_NEED = { [RES]: [0, 0, 70, 115], [COM]: [0, 0, 60, 100], [IND]: [0, 0, 0, 0] };
/** Land value a zone tile needs before it can reach `level`. */
export const landNeed = (kind, level) => LAND_NEED[kind][level];

/** mulberry32. State lives in world.rng so ticks are deterministic and survive save/load. */
export function rand(world) {
  let t = (world.rng = (world.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// --- terrain -------------------------------------------------------------------------------

function hash(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const top = hash(xi, yi, s) + (hash(xi + 1, yi, s) - hash(xi, yi, s)) * u;
  const bot = hash(xi, yi + 1, s) + (hash(xi + 1, yi + 1, s) - hash(xi, yi + 1, s)) * u;
  return top + (bot - top) * v;
}

const fbm = (x, y, s) => noise(x, y, s) * 0.6 + noise(x * 2, y * 2, s + 1) * 0.3 + noise(x * 4, y * 4, s + 2) * 0.1;

// value below which `fraction` of the samples fall
function quantile(values, fraction) {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

const OPEN_RADIUS = 7.5; // the centre is always plain grass so every game can start there

function generateTerrain(terrain, seed) {
  const mid = SIZE / 2 - 0.5;
  const fromCentre = (x, y) => Math.hypot(x - mid, y - mid);

  // Lakes: the lowest 7% of a height field that is pushed up around the centre.
  const height = new Float64Array(N);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      height[idx(x, y)] = fbm(x / 14, y / 14, seed) + 0.4 * Math.max(0, 1 - fromCentre(x, y) / 16);
  const lakeLevel = quantile(height, 0.07);

  // River: one meandering band crossing the map, 15..23 tiles to one side of the centre.
  const vertical = hash(1, 0, seed) < 0.5;
  const side = hash(2, 0, seed) < 0.5 ? -1 : 1;
  const base = mid + side * (15 + 8 * hash(3, 0, seed));
  const riverAt = (t) => base + 10 * (noise(t / 10, 0.5, seed + 7) - 0.5);

  const forest = new Float64Array(N);
  const forestSamples = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = idx(x, y);
      if (fromCentre(x, y) < OPEN_RADIUS) continue;
      const across = vertical ? x : y, along = vertical ? y : x;
      const halfWidth = 1.1 + 0.5 * noise(along / 6, 3.5, seed + 9);
      if (height[i] < lakeLevel || Math.abs(across - riverAt(along)) <= halfWidth) terrain[i] = WATER;
      else forestSamples.push((forest[i] = fbm(x / 8 + 40, y / 8 + 40, seed + 99)));
    }
  }
  // Forest: the densest 20% of the remaining land outside the centre.
  const treeLine = quantile(forestSamples, 0.8);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = idx(x, y);
      if (terrain[i] === GRASS && fromCentre(x, y) >= OPEN_RADIUS && forest[i] >= treeLine) terrain[i] = FOREST;
    }
}

// The state highway: a straight line near one edge, crossing the river (on bridges) instead of running along it.
function placeHighway(world) {
  const { seed, terrain, kind } = world;
  const riverVertical = hash(1, 0, seed) < 0.5; // same draw as generateTerrain
  const at = hash(4, 0, seed) < 0.5 ? HIGHWAY_INSET : SIZE - 1 - HIGHWAY_INSET;
  for (let k = 0; k < SIZE; k++) {
    const i = riverVertical ? idx(k, at) : idx(at, k);
    kind[i] = HIGHWAY;
    if (terrain[i] === FOREST) terrain[i] = GRASS;
  }
}

export function createWorld(seed = 1) {
  seed = seed >>> 0;
  const world = {
    seed,
    rng: (seed ^ 0x5bd1e995) >>> 0,
    rev: 0,
    terrain: new Uint8Array(N),
    kind: new Uint8Array(N),
    level: new Uint8Array(N),
    variant: new Uint8Array(N),
    powered: new Uint8Array(N),
    powerGrid: new Uint16Array(N),
    powerSpare: new Uint32Array(N + 1),
    services: new Uint8Array(N),
    schoolResidents: 0,
    clinicResidents: 0,
    roadAccess: new Uint8Array(N),
    pollution: new Uint8Array(N),
    landValue: new Uint8Array(N),
    money: ECON.startMoney,
    day: 0,
    population: 0,
    jobs: 0,
    demand: { r: 0, c: 0, i: 0 },
    taxRate: ECON.defaultTax,
    happiness: 0,
    powerSupply: 0,
    powerDemand: 0,
    income: 0,
    expenses: 0,
    council: createCouncil(),
    milestone: 0,
    linked: false,
    alerts: { power: 0, money: 0, lines: 0, traffic: 0 }, // earliest day each warning may fire again (see sim.js)
    horde: null, // zombie outbreak, see zombies.js
    zombies: [],
    lines: [], // bus and train lines, see transport.js
    nextLine: 1,
    traffic: new Uint16Array(N),
    cover: new Uint8Array(N),
    transport: emptyTransport(),
    transportRev: -1, // world.rev the transport figures were worked out for
  };
  generateTerrain(world.terrain, seed);
  placeHighway(world);
  for (let i = 0; i < N; i++) world.variant[i] = rand(world) * 256;
  recompute(world);
  return world;
}

// --- placement -----------------------------------------------------------------------------

const no = (reason, cost = 0) => ({ ok: false, cost, reason });
const isRoadAt = (w, i) => i >= 0 && w.kind[i] === ROAD;

// Which way a track through tile i would run: true = north-south, false = east-west, null = both (a junction).
// `ns` (the direction of the drag) wins when given; else the track follows the rails next door.
function trackAxis(w, i, ns) {
  if (ns !== undefined && ns !== null) return !!ns;
  const opens = (d) => {
    const j = step(i, d);
    return j >= 0 && railOpen(w, j, (d + 2) & 3);
  };
  const v = opens(0) || opens(2), h = opens(1) || opens(3);
  return v && h ? null : v;
}
// A plain rail tile's axis from its own links, or null if it turns or branches.
function railAxisOf(w, i) {
  const linked = (d) => {
    const j = step(i, d);
    return j >= 0 && railOpen(w, j, (d + 2) & 3);
  };
  const v = linked(0) || linked(2), h = linked(1) || linked(3);
  return v && h ? null : v ? true : h ? false : undefined;
}
// A level crossing needs the road to cross the track, not run along it: no road on the track's line.
const roadAlong = (w, i, ns) => (ns ? isRoadAt(w, step(i, 0)) || isRoadAt(w, step(i, 2)) : isRoadAt(w, step(i, 1)) || isRoadAt(w, step(i, 3)));
// A new road tile next to a crossing, on the crossing's track line, would run along the railway.
function besideCrossing(w, i) {
  for (let d = 0; d < 4; d++) {
    const j = step(i, d);
    if (j >= 0 && w.kind[j] === ROAD && w.level[j] & ROADF.RAILX && ((w.level[j] & ROADF.NS) !== 0) === (d % 2 === 0)) return true;
  }
  return false;
}

// What the tool would do at (x, y): { ok, cost, reason } plus, when ok, the tile's new kind and level.
// `ns` is the direction the player is dragging there (true = north-south), used to lay track straight.
function plan(world, tool, x, y, ns) {
  if (!tool) return no('no tool selected');
  if (tool.kind === null || tool.kind === undefined) return no('pick stops with the line tool');
  if (!inBounds(x, y)) return no('out of bounds');
  const i = idx(x, y), k = world.kind[i], lv = world.level[i], terrain = world.terrain[i];
  let cost = tool.cost, kind = tool.kind, level = 0;
  if (tool.kind === NONE) {
    if (k === HIGHWAY) return no('the state highway cannot be removed');
    if (k === NONE && terrain !== FOREST) return no('nothing to remove');
  } else if (tool.kind === ROAD && k === ROAD) {
    // drawing over a road: only an avenue changes anything, and costs the difference
    if (!tool.grade || lv & ROADF.AVENUE) return no(tool.grade ? 'already an avenue' : 'occupied');
    cost = (tool.cost - TOOL_BY_ID.road.cost) * (terrain === WATER ? ECON.bridgeMult : 1);
    level = lv | ROADF.AVENUE;
  } else if (tool.kind === ROAD && k === RAIL) {
    // a road across a track: a level crossing
    if (terrain === WATER) return no('roads cannot cross a railway bridge');
    let axis = railAxisOf(world, i);
    if (axis === null) return no('roads cannot cross a railway junction');
    if (axis === undefined) axis = ns === undefined ? false : !ns;
    if (roadAlong(world, i, axis)) return no('a road must cross the railway, not run along it');
    level = (tool.grade || 0) | ROADF.RAILX | (axis ? ROADF.NS : 0);
  } else if (tool.kind === RAIL && k === ROAD) {
    // a track across a road: a level crossing
    if (lv & ROADF.RAILX) return no('occupied');
    if (terrain === WATER) return no('rails cannot cross a road bridge');
    const vRoad = isRoadAt(world, step(i, 0)) || isRoadAt(world, step(i, 2)), hRoad = isRoadAt(world, step(i, 1)) || isRoadAt(world, step(i, 3));
    let axis = ns;
    if (axis === undefined) axis = vRoad && !hRoad ? false : hRoad && !vRoad ? true : trackAxis(world, i);
    if (axis === null || roadAlong(world, i, axis)) return no('rails cross roads between junctions');
    kind = ROAD;
    level = lv | ROADF.RAILX | (axis ? ROADF.NS : 0);
  } else if (tool.kind === STATION && k === RAIL) {
    const axis = railAxisOf(world, i);
    if (axis === null) return no('a station needs a straight track');
    level = (axis ?? !!ns) ? ROADF.NS : 0;
  } else if (k === HIGHWAY && tool.kind === ROAD) {
    // "occupied" here read as "roads can't reach the highway"; ending beside it is what links them
    return no(world.linked ? 'your roads already join the highway' : 'end the road beside the highway to join it');
  } else if (k !== NONE) return no('occupied');
  else {
    if (terrain === WATER) {
      if (tool.kind !== ROAD && tool.kind !== RAIL) return no('only roads and rails can cross water');
      cost *= ECON.bridgeMult;
    } else if (terrain === FOREST) cost += ECON.forestClearCost;
    if (tool.kind === ROAD) {
      if (besideCrossing(world, i)) return no('a road must cross the railway, not run along it');
      level = tool.grade || 0;
    } else if (tool.kind === STATION) {
      const axis = trackAxis(world, i, ns);
      if (axis === null) return no('a station needs a straight track');
      level = axis ? ROADF.NS : 0;
    }
  }
  // Demolition stays possible while broke: it is the only way left to cut upkeep, so the game cannot lock up.
  if (world.money < cost && tool.kind !== NONE) return no('not enough money', cost);
  return { ok: true, cost, reason: '', kind, level };
}

export function canPlace(world, tool, x, y, ns) {
  const { ok, cost, reason } = plan(world, tool, x, y, ns);
  return { ok, cost, reason };
}

export function applyTool(world, tool, x, y, ns) {
  const p = plan(world, tool, x, y, ns);
  if (!p.ok) return false;
  const i = idx(x, y);
  world.kind[i] = p.kind;
  world.level[i] = p.level;
  if (world.terrain[i] === FOREST) world.terrain[i] = GRASS;
  world.money -= p.cost;
  world.rev++;
  dropStops(world, i); // a bulldozed stop or station leaves its lines
  recompute(world);
  return true;
}

export function setTax(world, percent) {
  if (!Number.isFinite(percent)) return;
  world.taxRate = clamp(Math.round(percent), ECON.minTax, ECON.maxTax);
  recompute(world); // demand and happiness depend on tax
}

// --- derived data --------------------------------------------------------------------------

const queue = new Int32Array(N);
const plants = new Int32Array(N);
const mark = new Uint8Array(N);
const fieldA = new Float64Array(N);
const fieldB = new Float64Array(N);

// enqueue the built 4-neighbours of i whose mark is `from`, re-marking them `to`
function spread(kind, i, tail, from, to) {
  const x = i % SIZE;
  if (x > 0) tail = visit(kind, i - 1, tail, from, to);
  if (x < SIZE - 1) tail = visit(kind, i + 1, tail, from, to);
  if (i >= SIZE) tail = visit(kind, i - SIZE, tail, from, to);
  if (i < N - SIZE) tail = visit(kind, i + SIZE, tail, from, to);
  return tail;
}
function visit(kind, j, tail, from, to) {
  if (kind[j] !== NONE && kind[j] !== HIGHWAY && mark[j] === from) { // power runs through buildings and roads, not the highway
    mark[j] = to;
    queue[tail++] = j;
  }
  return tail;
}

function markReach(field, x, y, reach, bit) {
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = Math.abs(dy) - reach; dx <= reach - Math.abs(dy); dx++)
      if (inBounds(x + dx, y + dy)) field[idx(x + dx, y + dy)] |= bit;
}

function computePower(world) {
  const { kind, level, powered, powerGrid, powerSpare, services, roadAccess } = world;
  powered.fill(0);
  powerGrid.fill(0);
  powerSpare.fill(0);
  services.fill(0);
  mark.fill(0);
  for (let start = 0; start < N; start++) {
    if (mark[start] || !SUPPLY[kind[start]]) continue;
    // 1) flood this network to find all of its plants and their combined supply
    let head = 0, tail = 0, plantCount = 0, left = 0;
    queue[tail++] = start;
    mark[start] = 1;
    while (head < tail) {
      const i = queue[head++];
      if (SUPPLY[kind[i]]) {
        plants[plantCount++] = i;
        left += SUPPLY[kind[i]];
      }
      tail = spread(kind, i, tail, 0, 1);
    }
    // 2) hand the supply out breadth-first from the plants, so the furthest tiles brown out first
    const grid = start + 1; // reserve zero for tiles with no path to a plant
    head = tail = 0;
    for (let p = 0; p < plantCount; p++) {
      queue[tail++] = plants[p];
      mark[plants[p]] = 2;
    }
    while (head < tail) {
      const i = queue[head++];
      powerGrid[i] = grid;
      const k = kind[i], use = isZone(k) ? ECON.powerUse[level[i]] : 0;
      if (left > 0 && use <= left) {
        powered[i] = 1;
        left -= use;
        if ((k === SCHOOL || k === CLINIC) && roadAccess[i])
          markReach(services, i % SIZE, Math.floor(i / SIZE), SERVICE_REACH, k === SCHOOL ? 1 : 2);
      } else left = 0; // once one tile goes dark, everything further out does too
      tail = spread(kind, i, tail, 1, 2);
    }
    powerSpare[grid] = left;
  }
}

function computeRoadAccess(world) {
  const { kind, roadAccess } = world;
  const reach = ECON.roadReach;
  roadAccess.fill(0);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      if (kind[idx(x, y)] === ROAD) markReach(roadAccess, x, y, reach, 1);
}

// running-sum box filter along one axis; tiles off the map count as 0
function box(src, dst, r, step, lineStep) {
  for (let line = 0; line < SIZE; line++) {
    const base = line * lineStep;
    let sum = 0;
    for (let k = 0; k <= r; k++) sum += src[base + k * step];
    for (let k = 0; k < SIZE; k++) {
      dst[base + k * step] = sum;
      if (k + r + 1 < SIZE) sum += src[base + (k + r + 1) * step];
      if (k >= r) sum -= src[base + (k - r) * step];
    }
  }
}

// Two box passes per axis = a pyramid falloff reaching 2r tiles. Scaled so a lone source keeps its own value.
function diffuse(field) {
  const r = FIELD_RADIUS, scale = 1 / (2 * r + 1) ** 2;
  box(field, fieldB, r, 1, SIZE);
  box(fieldB, field, r, 1, SIZE);
  box(field, fieldB, r, SIZE, 1);
  box(fieldB, field, r, SIZE, 1);
  for (let i = 0; i < N; i++) field[i] *= scale;
}

function computeFields(world) {
  const { kind, level, terrain, pollution, landValue } = world;
  for (let i = 0; i < N; i++) fieldA[i] = kind[i] === IND ? EMIT_IND[level[i]] : kind[i] === COAL ? EMIT_COAL : 0;
  diffuse(fieldA);
  const emissions = world.council.policies.includes('cleanAir') ? 0.5 : 1;
  for (let i = 0; i < N; i++) pollution[i] = Math.min(255, Math.round(fieldA[i] * emissions));
  for (let i = 0; i < N; i++)
    fieldA[i] = kind[i] === PARK ? AMENITY.park : terrain[i] === WATER ? AMENITY.water : terrain[i] === FOREST ? AMENITY.forest : 0;
  diffuse(fieldA);
  const { cover } = world;
  for (let i = 0; i < N; i++) {
    // traffic noise: the busiest road at or next to the tile
    let noise = kind[i] === ROAD ? load(world, i) : 0;
    for (let d = 0; d < 4; d++) {
      const j = step(i, d);
      if (j >= 0 && kind[j] === ROAD) noise = Math.max(noise, load(world, j));
    }
    noise = Math.min(2.2, Math.max(0, noise - 0.35)) * NOISE;
    const school = world.services[i] & 1 ? 25 : 0;
    landValue[i] = clamp(Math.round(BASE_LAND + fieldA[i] - pollution[i] - noise + COVER_LAND[cover[i]] + school), 0, 255);
  }
}

function computeStats(world) {
  const { kind, level, powered, pollution, landValue } = world;
  let schoolResidents = 0, clinicResidents = 0;
  let upkeep = 0, coalPlants = 0, unpowered = 0, brownout = false;
  let pop = 0, comJobs = 0, indJobs = 0, supply = 0, use = 0, built = 0, lit = 0, landSum = 0, smogSum = 0;
  for (let i = 0; i < N; i++) {
    const k = kind[i], l = level[i];
    if (k === NONE) continue;
    upkeep += UPKEEP[k];
    if (k === ROAD) {
      if (l & ROADF.AVENUE) upkeep += ECON.avenueUpkeep;
      continue;
    }
    if (k === COAL) coalPlants++;
    supply += SUPPLY[k];
    if (!isZone(k)) continue;
    if (!powered[i]) {
      if (world.powerGrid[i]) brownout = true;
      else unpowered++;
    }
    if (!l) continue;
    use += ECON.powerUse[l];
    built++;
    lit += powered[i];
    if (k === RES) {
      const homes = ECON.housing[l];
      pop += homes;
      if (world.services[i] & 1) schoolResidents += homes;
      if (world.services[i] & 2) clinicResidents += homes;
      landSum += homes * landValue[i];
      smogSum += homes * pollution[i];
    } else if (k === COM) comJobs += ECON.jobs[COM][l];
    else indJobs += ECON.jobs[IND][l];
  }
  const jobs = comJobs + indJobs, workers = pop * WORK_RATIO;
  const taxDelta = world.taxRate - ECON.defaultTax;
  world.population = pop;
  world.schoolResidents = schoolResidents;
  world.clinicResidents = clinicResidents;
  world.jobs = jobs;
  world.industryJobs = indJobs;
  world.coalPlants = coalPlants;
  world.tileUpkeep = Math.round(upkeep * 100) / 100;
  world.unpowered = unpowered;
  world.brownout = brownout;
  world.powerSupply = supply;
  world.powerDemand = use;

  const land = pop ? landSum / pop : BASE_LAND, smog = pop ? smogSum / pop : 0;
  const jobless = pop ? Math.max(0, workers - jobs - 10) / workers : 0; // the first few settlers get by without employers
  const dark = built ? 1 - lit / built : 0;
  // long commutes and neighbourhoods cut off from the jobs wear people down (figures from transport.js)
  const t = world.transport, slow = Math.min(15, Math.max(0, t.commute - COMMUTE_OK) * 0.6);
  const cutOff = workers ? Math.min(1, t.stranded / workers) : 0;
  const health = pop ? 12 * clinicResidents / pop : 0;
  world.happiness = Math.round(clamp(58 + (land - BASE_LAND) * 0.2 - smog * 0.4 - dark * 35 - jobless * 30 - taxDelta * 2.5 - slow - cutOff * 25 + health, 0, 100));

  // Homes want spare jobs, shops want customers, industry wants idle workers. The constant terms let a
  // brand-new city start growing; the 0.15/0.1 slack keeps homes and industry from deadlocking each other.
  const scale = 0.5 * workers + 30;
  world.demand.r = clamp((jobs - workers + 20 + 0.15 * workers) / scale + (world.happiness - 50) / 100 - taxDelta * 0.06 - slow * 0.025, -1, 1);
  world.demand.c = clamp((COM_SHARE * pop - comJobs) / (0.5 * COM_SHARE * pop + 12) - taxDelta * 0.04, -1, 1);
  world.demand.i = clamp((workers - jobs + 15 + 0.1 * workers) / scale - taxDelta * 0.04, -1, 1);
  if (world.linked) for (const k of ['r', 'c', 'i']) world.demand[k] = clamp(world.demand[k] + TRADE[k], -1, 1);
  const { policies } = world.council;
  if (policies.includes('housing')) world.demand.r = Math.min(1, world.demand.r + 0.2);
  if (policies.includes('enterprise')) {
    world.demand.c = Math.min(1, world.demand.c + 0.2);
    world.demand.i = Math.min(1, world.demand.i + 0.2);
  }
}

// Linked: some road network touches both the highway and a zone.
function computeLink(world) {
  const { kind } = world;
  const touches = (i, k) => {
    const x = i % SIZE;
    return (x > 0 && kind[i - 1] === k) || (x < SIZE - 1 && kind[i + 1] === k) || (i >= SIZE && kind[i - SIZE] === k) || (i < N - SIZE && kind[i + SIZE] === k);
  };
  mark.fill(0);
  let head = 0, tail = 0;
  for (let i = 0; i < N; i++) if (kind[i] === ROAD && touches(i, HIGHWAY)) (mark[i] = 1), (queue[tail++] = i);
  world.linked = false;
  while (head < tail) {
    const i = queue[head++], x = i % SIZE;
    if (touches(i, RES) || touches(i, COM) || touches(i, IND)) return void (world.linked = true);
    for (const j of [x > 0 ? i - 1 : -1, x < SIZE - 1 ? i + 1 : -1, i - SIZE, i + SIZE])
      if (j >= 0 && j < N && kind[j] === ROAD && !mark[j]) (mark[j] = 1), (queue[tail++] = j);
  }
}

export function recompute(world) {
  computeRoadAccess(world);
  computePower(world);
  computeFields(world);
  computeLink(world);
  computeStats(world);
}

// --- hover text ----------------------------------------------------------------------------

export function tileInfo(world, x, y) {
  if (!inBounds(x, y)) return '';
  const i = idx(x, y), k = world.kind[i], l = world.level[i], terrain = world.terrain[i];
  const value = world.landValue[i];
  const land = value < 60 ? 'poor land' : value < 100 ? 'fair land' : value < 140 ? 'good land' : 'prime land';
  const parts = [];
  if (k === NONE) {
    parts.push(['Grass', 'Water', 'Forest'][terrain]);
    if (terrain !== WATER) parts.push(land);
  } else if (k === ROAD) {
    parts.push(`${l & ROADF.AVENUE ? 'Avenue' : 'Road'}${terrain === WATER ? ' bridge' : ''}${l & ROADF.RAILX ? ' with a level crossing' : ''}`);
    const r = load(world, i), v = world.traffic[i];
    parts.push(v ? `${nf(v)} trips a day · ${r < 0.5 ? 'quiet' : r < 0.85 ? 'busy' : r < 1.2 ? 'congested' : 'jammed'}` : 'no traffic');
    if (wear(world, i) >= 0.05) parts.push(`wear $${wear(world, i).toFixed(2)}/day`);
    const stops = world.lines.filter((ln) => ln.stops.includes(i));
    if (stops.length) parts.push(`bus stop: ${stops.map(lineName).join(', ')}`);
  } else if (k === RAIL) parts.push(terrain === WATER ? 'Railway bridge' : 'Railway');
  else if (k === STATION) {
    const lines = world.lines.filter((ln) => ln.stops.includes(i));
    parts.push('Train station', lines.length ? lines.map(lineName).join(', ') : 'no train line stops here yet: use the Train line tool');
  }
  else if (k === HIGHWAY) parts.push('Highway', world.linked ? 'trade flowing into your city' : 'connect a road to it to bring in trade');
  else if (isZone(k)) {
    parts.push(LABEL[k], l ? `level ${l}` : 'empty lot');
    if (l) parts.push(k === RES ? `${ECON.housing[l]} residents` : `${ECON.jobs[k][l]} jobs`);
    if (!world.roadAccess[i]) parts.push('no road');
    if (!world.powered[i]) parts.push('no power');
    if (world.roadAccess[i] && world.powered[i]) {
      if (l && l < MAX_LEVEL && value < landNeed(k, l + 1)) parts.push('needs nicer surroundings to grow');
      else if (k !== IND) parts.push(land);
    }
    if (k === RES) parts.push(['no school or clinic', 'school nearby', 'clinic nearby', 'school and clinic nearby'][world.services[i]]);
  } else if (k === SCHOOL || k === CLINIC) {
    parts.push(LABEL[k]);
    if (world.powered[i] && world.roadAccess[i]) parts.push(`open · serves homes within ${SERVICE_REACH} tiles`);
    else {
      parts.push('closed');
      if (!world.powered[i]) parts.push('no power');
      if (!world.roadAccess[i]) parts.push(`needs a road within ${ECON.roadReach} tiles`);
    }
  } else {
    parts.push(LABEL[k]);
    if (SUPPLY[k]) parts.push(`${SUPPLY[k]} power`);
  }
  if (terrain !== WATER && world.pollution[i] > 40) parts.push('polluted');
  if (world.cover[i] && k !== STATION && k !== ROAD) parts.push(world.cover[i] === 2 ? 'near a train station' : 'near a bus stop');
  return parts.join(' · ');
}

const nf = (n) => Math.round(n).toLocaleString('en-US');
export const lineName = (line) => `${line.mode === 'bus' ? 'Bus' : 'Train'} ${line.id}`;
