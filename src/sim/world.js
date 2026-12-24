// World state, terrain generation, placement rules and everything derived from the tiles.
// Pure logic: no three.js, no DOM. Only the primary data needs saving.

import {
  SIZE, OLD_SIZE, N, idx, inBounds, TERRAIN, KIND, KIND_COUNT, isZone, MAX_LEVEL, DENSITY, footprint, anchorOf, sizeOf,
  ECON, TOOLS, TOOL_BY_ID, ROADF, WORK_RATIO, SERVICE, reachOf, FUNDING, DEPARTMENTS, MILESTONES, NEEDS, DISASTER,
} from './constants.js';
import { step, railOpen, dropStops, emptyTransport, load } from './transport.js';
import { createCouncil } from './council.js';

const { GRASS, WATER, FOREST } = TERRAIN;
const {
  NONE, ROAD, RES, COM, IND, COAL, PARK, HIGHWAY, RAIL, STATION, SCHOOL, CLINIC, POLICE, FIRE, RUBBLE, PUMP,
  MAYOR, STATUE, WHEEL, UNIVERSITY, STADIUM, AIRPORT, SEAPORT,
} = KIND;
const HIGHWAY_INSET = 4; // tiles from the map edge
const TRADE = { r: 0.1, c: 0.3, i: 0.3 }; // demand added while the city is linked to the highway
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const byKind = (table) => Array.from({ length: KIND_COUNT }, (_, k) => table[k] || 0);
const POWER = byKind(ECON.power), MAINS = byKind(ECON.water);
const GIFTS = TOOLS.filter((t) => t.once);
const ZONE_KEYS = Object.keys(NEEDS);
const ACCOUNTS = ['general', ...DEPARTMENTS.map((d) => d.id)];

// --- balance knobs that are not part of the shared contract ---
const COM_SHARE = 0.22; // shop jobs wanted per resident
const EMIT_IND = [0, 4, 7, 11]; // pollution emitted per industry tile, by level
const EMIT = byKind({ [COAL]: 70, [AIRPORT]: 4, [SEAPORT]: 5 });
const CRIME = { [RES]: [0, 6, 14, 30], [COM]: [0, 10, 22, 44], [IND]: [0, 4, 8, 14] };
const AMENITY = byKind({ [PARK]: 50, [MAYOR]: 30, [STATUE]: 90, [WHEEL]: 35, [UNIVERSITY]: 10, [RUBBLE]: -20 });
const SCENERY = { [GRASS]: 0, [WATER]: 2.5, [FOREST]: 2 };
const COMMUTE_OK = 26; // minutes; longer average commutes cost happiness and demand for homes
const FIELD_RADIUS = 3; // pollution and amenity reach 2 * radius tiles
const BASE_LAND = 80;
const COVER_LAND = [0, 10, 24]; // land value for walking distance to a bus stop / a train station
const NOISE = 16; // land value lost beside a road running at capacity (twice that when it is twice as busy)
const LAND_NEED = { [RES]: [0, 0, 70, 115], [COM]: [0, 0, 60, 100], [IND]: [0, 0, 0, 0] };
/** Land value a zone tile needs before it can reach `level`. */
export const landNeed = (kind, level) => LAND_NEED[kind][level];
export const homeTaxBase = (homes, land) => homes * clamp(1 + (land - BASE_LAND) / 250, 0.6, 1.5);
export const maxLevel = (w, i) => w.density[i] || MAX_LEVEL;
export const isUnlocked = (w, tool) => w.milestone >= (tool.rank || 0);
/** The department that pays for a kind of building, or undefined for the general budget. */
export const deptOf = (kind) => (kind === ROAD ? 'roads' : kind === UNIVERSITY ? 'education' : SERVICE[kind]?.dept);
export const lineName = (line) => `${line.mode === 'bus' ? 'Bus' : 'Train'} ${line.id}`;

export function nameCity(w, text) {
  // The save limit is 24 UTF-16 units; don't split a surrogate pair at the cut.
  const name = text.trim().replace(/\s+/g, ' ').slice(0, 24).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  if (name) w.name = name;
}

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

const CENTRE = [(SIZE - OLD_SIZE) / 2, (SIZE - OLD_SIZE) / 2];
const highwayAt = (seed) => (hash(4, 0, seed) < 0.5 ? HIGHWAY_INSET : SIZE - 1 - HIGHWAY_INSET);
const riverVertical = (seed) => hash(1, 0, seed) < 0.5;

/** Where a city from the old map goes on this one, so that its highway still runs along the edge. */
export function oldOrigin(seed) {
  const across = highwayAt(seed) === HIGHWAY_INSET ? 0 : SIZE - OLD_SIZE;
  return riverVertical(seed) ? [CENTRE[0], across] : [across, CENTRE[1]];
}

// Everything is measured from the core at [ox, oy], the size of the old map. A seed gives the core the same land it
// always had, and the river, lakes and woods simply run on beyond it.
function generateTerrain(terrain, seed, [ox, oy]) {
  const mid = OLD_SIZE / 2 - 0.5;
  const fromCentre = (x, y) => Math.hypot(x - ox - mid, y - oy - mid);
  const inCore = (x, y) => x >= ox && y >= oy && x < ox + OLD_SIZE && y < oy + OLD_SIZE;

  // Lakes: the lowest 7% of a height field that is pushed up around the centre.
  const height = new Float64Array(N), coreHeights = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const h = (height[idx(x, y)] = fbm((x - ox) / 14, (y - oy) / 14, seed) + 0.4 * Math.max(0, 1 - fromCentre(x, y) / 16));
      if (inCore(x, y)) coreHeights.push(h);
    }
  const lakeLevel = quantile(coreHeights, 0.07);

  // River: one meandering band crossing the map, 15..23 tiles to one side of the centre.
  const vertical = riverVertical(seed);
  const side = hash(2, 0, seed) < 0.5 ? -1 : 1;
  const base = mid + side * (15 + 8 * hash(3, 0, seed));
  const riverAt = (t) => base + 10 * (noise(t / 10, 0.5, seed + 7) - 0.5);

  const forest = new Float64Array(N);
  const forestSamples = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = idx(x, y);
      if (fromCentre(x, y) < OPEN_RADIUS) continue;
      const across = vertical ? x - ox : y - oy, along = vertical ? y - oy : x - ox;
      const halfWidth = 1.1 + 0.5 * noise(along / 6, 3.5, seed + 9);
      if (height[i] < lakeLevel || Math.abs(across - riverAt(along)) <= halfWidth) terrain[i] = WATER;
      else {
        forest[i] = fbm((x - ox) / 8 + 40, (y - oy) / 8 + 40, seed + 99);
        if (inCore(x, y)) forestSamples.push(forest[i]);
      }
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
  const at = highwayAt(seed), alongX = riverVertical(seed);
  for (let k = 0; k < SIZE; k++) {
    const i = alongX ? idx(k, at) : idx(at, k);
    kind[i] = HIGHWAY;
    if (terrain[i] === FOREST) terrain[i] = GRASS;
  }
}

export function createWorld(seed = 1, origin = CENTRE) {
  seed = seed >>> 0;
  const world = {
    seed,
    rng: (seed ^ 0x5bd1e995) >>> 0,
    rev: 0,
    name: '',
    terrain: new Uint8Array(N),
    kind: new Uint8Array(N),
    level: new Uint8Array(N),
    density: new Uint8Array(N),
    variant: new Uint8Array(N),
    powered: new Uint8Array(N),
    powerGrid: new Uint16Array(N),
    powerSpare: new Uint32Array(N + 1),
    watered: new Uint8Array(N),
    waterGrid: new Uint16Array(N),
    waterSpare: new Uint32Array(N + 1),
    waterSupply: 0,
    waterDemand: 0,
    dry: 0,
    services: new Uint8Array(N),
    schoolResidents: 0,
    clinicResidents: 0,
    policeResidents: 0,
    fireResidents: 0,
    operating: new Uint8Array(KIND_COUNT),
    crime: new Uint8Array(N),
    crimeRate: 0,
    smog: 0,
    land: BASE_LAND,
    roadAccess: new Uint8Array(N),
    pollution: new Uint8Array(N),
    landValue: new Uint8Array(N),
    money: ECON.startMoney,
    day: 0,
    population: 0,
    jobs: 0,
    comJobs: 0,
    industryJobs: 0,
    demand: { r: 0, c: 0, i: 0 },
    capped: { r: false, c: false, i: false },
    taxes: { r: ECON.defaultTax, c: ECON.defaultTax, i: ECON.defaultTax },
    taxBase: { r: 0, c: 0, i: 0 },
    funding: Object.fromEntries(DEPARTMENTS.map(({ id }) => [id, FUNDING.normal])),
    upkeep: Object.fromEntries(ACCOUNTS.map((id) => [id, 0])),
    loans: [],
    history: [],
    fires: [],
    storm: null,
    disasters: { random: true, safe: DISASTER.quietDays },
    happiness: 0,
    powerSupply: 0,
    powerDemand: 0,
    income: 0,
    expenses: 0,
    council: createCouncil(),
    milestone: 0,
    linked: false,
    alerts: { power: 0, water: 0, money: 0, lines: 0, traffic: 0, needs: 0, crime: 0 }, // earliest day each warning may fire again (see sim.js)
    horde: null, // zombie outbreak, see zombies.js
    zombies: [],
    lines: [], // bus and train lines, see transport.js
    nextLine: 1,
    traffic: new Uint16Array(N),
    cover: new Uint8Array(N),
    transport: emptyTransport(),
    transportRev: -1, // world.rev the transport figures were worked out for
  };
  generateTerrain(world.terrain, seed, origin);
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

function touches(field, i, value) {
  const x = i % SIZE;
  return (x > 0 && field[i - 1] === value) || (x < SIZE - 1 && field[i + 1] === value) ||
    (i >= SIZE && field[i - SIZE] === value) || (i < N - SIZE && field[i + SIZE] === value);
}

const free = (k) => k === NONE || k === RUBBLE;
const clearing = (w, i) => (w.kind[i] === RUBBLE ? TOOL_BY_ID.bulldoze.cost : 0) + (w.terrain[i] === FOREST ? ECON.forestClearCost : 0);

// What the tool would do at (x, y): { ok, cost, reason } plus, when ok, the tile's new kind and level.
// `ns` is the direction the player is dragging there (true = north-south), used to lay track straight.
function plan(world, tool, x, y, ns) {
  if (!tool) return no('no tool selected');
  if (!tool.plant && tool.kind == null) return no('pick stops with the line tool');
  if (!isUnlocked(world, tool)) {
    const m = MILESTONES[tool.rank - 1];
    return no(`unlocks at ${m.name} (${m.pop.toLocaleString('en-US')} residents)`);
  }
  if (tool.once && world.kind.includes(tool.kind)) return no('the city already has one');
  const size = sizeOf(tool.kind);
  if (size === 1 && !inBounds(x, y)) return no('out of bounds');
  const i = idx(x, y), k = world.kind[i], lv = world.level[i], terrain = world.terrain[i];
  let cost = tool.cost, kind = tool.kind, level = 0, tiles;
  if (tool.kind === NONE) {
    if (k === HIGHWAY) return no('the state highway cannot be removed');
    if (k === NONE && terrain !== FOREST) return no('nothing to remove');
    cost *= sizeOf(k) ** 2;
  } else if (tool.plant) {
    if (!free(k) || terrain !== GRASS) return no('trees need bare grass');
    cost += clearing(world, i);
    kind = NONE;
  } else if (size > 1) {
    tiles = footprint(kind, x, y);
    let shore = false;
    for (const tile of tiles) {
      const j = idx(tile.x, tile.y);
      if (!inBounds(tile.x, tile.y) || !free(world.kind[j]) || world.terrain[j] === WATER) return no(`needs ${size} × ${size} free tiles`);
      cost += clearing(world, j);
      if (tool.shore && touches(world.terrain, j, WATER)) shore = true;
    }
    if (tool.shore && !shore) return no('must touch a river or lake');
  } else if (kind === k && isZone(k)) {
    if (world.density[i] === tool.density) return no('already zoned like this');
    level = lv;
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
    if (terrain === WATER) return no('a station cannot stand on a bridge');
    const axis = railAxisOf(world, i);
    if (axis === null) return no('a station needs a straight track');
    level = (axis ?? !!ns) ? ROADF.NS : 0;
  } else if (k === HIGHWAY && tool.kind === ROAD) {
    // "occupied" here read as "roads can't reach the highway"; ending beside it is what links them
    return no(world.linked ? 'your roads already join the highway' : 'end the road beside the highway to join it');
  } else if (!free(k)) return no('occupied');
  else {
    if (terrain === WATER) {
      if (tool.kind !== ROAD && tool.kind !== RAIL) return no('only roads and rails can cross water');
      cost *= ECON.bridgeMult;
    }
    if (tool.shore && !touches(world.terrain, i, WATER)) return no('must touch a river or lake');
    cost += clearing(world, i);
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
  return { ok: true, cost, reason: '', kind, level, tiles };
}

export function canPlace(world, tool, x, y, ns) {
  const { ok, cost, reason } = plan(world, tool, x, y, ns);
  return { ok, cost, reason };
}

function removeBuilding(w, i, replacement) {
  const start = anchorOf(w, i), size = sizeOf(w.kind[i]);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const j = start + idx(x, y);
      w.kind[j] = replacement;
      w.level[j] = w.density[j] = 0;
      if (w.terrain[j] === FOREST) w.terrain[j] = GRASS;
      dropStops(w, j);
    }
}

// Disasters batch tile changes and recompute once.
export function wreck(w, i) {
  const k = w.kind[i];
  if (k === NONE || k === HIGHWAY || k === RUBBLE) return false;
  if (isZone(k)) {
    if (!w.level[i]) return false;
    w.level[i] = 0;
  } else removeBuilding(w, i, w.terrain[i] === WATER ? NONE : RUBBLE);
  return true;
}

export function applyTool(world, tool, x, y, ns) {
  const p = plan(world, tool, x, y, ns);
  if (!p.ok) return false;
  const i = idx(x, y);
  if (tool.kind === NONE) {
    removeBuilding(world, i, NONE);
    world.fires = world.fires.filter((f) => world.kind[f.i] || world.terrain[f.i] === FOREST); // nothing left to burn
  } else if (p.tiles) {
    for (let part = 0; part < p.tiles.length; part++) {
      const tile = p.tiles[part], j = idx(tile.x, tile.y);
      world.kind[j] = p.kind;
      world.level[j] = part;
      world.terrain[j] = GRASS;
    }
  } else {
    world.kind[i] = p.kind;
    world.level[i] = p.level;
    world.density[i] = tool.density || 0;
    if (tool.plant) world.terrain[i] = FOREST;
    else if (world.terrain[i] === FOREST) world.terrain[i] = GRASS;
  }
  world.money -= p.cost;
  world.rev++;
  recompute(world);
  return true;
}

export function setTax(world, percent, zone) {
  if (!Number.isFinite(percent) || (zone !== undefined && !ZONE_KEYS.includes(zone))) return;
  const rate = clamp(Math.round(percent), ECON.minTax, ECON.maxTax);
  if (zone === undefined) world.taxes.r = world.taxes.c = world.taxes.i = rate;
  else world.taxes[zone] = rate;
  recompute(world); // demand and happiness depend on tax
}

// --- derived data --------------------------------------------------------------------------

const queue = new Int32Array(N);
const plants = new Int32Array(N);
const mark = new Uint8Array(N);
const fieldA = new Float64Array(N);
const fieldB = new Float64Array(N);
const standing = new Uint16Array(KIND_COUNT);
const roadNoise = new Float64Array(N);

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
  // Mains run underground, so they survive under rubble: else one broken road would empty whole districts.
  if (mark[j] === from && kind[j] !== NONE && kind[j] !== HIGHWAY) {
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

function flood(world, supply, demand, served, grids, spare) {
  const { kind, level, powered } = world;
  served.fill(0);
  grids.fill(0);
  spare.fill(0);
  mark.fill(0);
  let total = 0;
  for (let start = 0; start < N; start++) {
    const k = kind[start];
    if (!supply[k] || level[start] || mark[start] || (k === PUMP && !powered[start])) continue;
    // 1) flood this network to find all of its plants and their combined supply
    let head = 0, tail = 0, plantCount = 0, left = 0;
    queue[tail++] = start;
    mark[start] = 1;
    while (head < tail) {
      const i = queue[head++], source = kind[i];
      if (supply[source] && !level[i] && (source !== PUMP || powered[i])) {
        plants[plantCount++] = i;
        left += supply[source];
      }
      tail = spread(kind, i, tail, 0, 1);
    }
    // 2) hand the supply out breadth-first from the plants, so the furthest tiles brown out first
    total += left;
    const grid = start + 1; // reserve zero for tiles with no path to a plant
    head = tail = 0;
    for (let p = 0; p < plantCount; p++) {
      queue[tail++] = plants[p];
      mark[plants[p]] = 2;
    }
    while (head < tail) {
      const i = queue[head++];
      grids[i] = grid;
      const use = isZone(kind[i]) ? demand[level[i]] : 0;
      if (left > 0 && use <= left) {
        served[i] = 1;
        left -= use;
      } else left = 0; // once one tile goes dark, everything further out does too
      tail = spread(kind, i, tail, 1, 2);
    }
    spare[grid] = left;
  }
  return total;
}

function computeRoadAccess(world) {
  const { kind, roadAccess } = world;
  roadAccess.fill(0);
  roadNoise.fill(0);
  mark.fill(0);
  let head = 0, tail = 0;
  for (let i = 0; i < N; i++) {
    if (kind[i] !== ROAD) continue;
    markReach(roadAccess, i % SIZE, (i / SIZE) | 0, ECON.roadReach, 1);
    if (touches(kind, i, HIGHWAY)) (mark[i] = 1), (queue[tail++] = i);
    if (!world.traffic[i]) continue;
    // Only the busiest adjacent road counts.
    const noise = Math.min(2.2, load(world, i) - 0.35) * NOISE;
    if (noise <= 0) continue;
    roadNoise[i] = Math.max(roadNoise[i], noise);
    for (let d = 0; d < 4; d++) {
      const j = step(i, d);
      if (j >= 0) roadNoise[j] = Math.max(roadNoise[j], noise);
    }
  }
  // Linked: a road network touches both the highway and a zone.
  world.linked = false;
  while (head < tail) {
    const i = queue[head++];
    for (let d = 0; d < 4; d++) {
      const j = step(i, d);
      if (j < 0) continue;
      if (isZone(kind[j])) return void (world.linked = true);
      if (kind[j] === ROAD && !mark[j]) (mark[j] = 1), (queue[tail++] = j);
    }
  }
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

function computeBuildings(w) {
  const { kind, level, powered, roadAccess, services, operating, upkeep } = w;
  standing.fill(0);
  operating.fill(0);
  services.fill(0);
  let avenues = 0;
  for (let i = 0; i < N; i++) {
    const k = kind[i];
    if (k === NONE || k === HIGHWAY || k === RUBBLE || isZone(k)) continue;
    if (k === ROAD) {
      standing[ROAD]++;
      if (level[i] & ROADF.AVENUE) avenues++;
      continue;
    }
    const size = sizeOf(k);
    if (size > 1 && level[i]) continue;
    standing[k]++;
    let lit = powered[i], access = roadAccess[i];
    for (let part = 1; part < size * size && !(lit && access); part++) {
      const j = i + part % size + ((part / size) | 0) * SIZE;
      lit |= powered[j];
      access |= roadAccess[j];
    }
    if (!lit || !access) continue;
    if (operating[k] < 255) operating[k]++;
    if (SERVICE[k]) markReach(services, i % SIZE, (i / SIZE) | 0, reachOf(w, k), SERVICE[k].bit);
  }
  w.coalPlants = standing[COAL];
  for (const id of ACCOUNTS) upkeep[id] = 0;
  upkeep.roads = avenues * ECON.avenueUpkeep;
  for (let k = 1; k < KIND_COUNT; k++) {
    if (!standing[k] || !ECON.upkeep[k]) continue;
    const dept = deptOf(k) || 'general';
    upkeep[dept] += standing[k] * ECON.upkeep[k];
  }
  for (const id of ACCOUNTS) upkeep[id] = Math.round(upkeep[id] * 100) / 100;
}

function computeFields(w, jobless) {
  const { kind, level, terrain, services, crime, pollution, landValue, population, operating, taxBase } = w;
  const { policies } = w.council;
  if (population) {
    // The zone census left crime sources in fieldA.
    diffuse(fieldA);
    const rate = 0.16 * (1 + jobless) * Math.min(1, population / 1000) * (policies.includes('watch') ? 0.8 : 1);
    for (let i = 0; i < N; i++)
      crime[i] = Math.min(255, Math.round(fieldA[i] * rate * (services[i] & SERVICE[POLICE].bit ? 0.25 : 1)));
  } else crime.fill(0);

  if (w.industryJobs || standing[COAL] || standing[AIRPORT] || standing[SEAPORT]) {
    const industry = operating[UNIVERSITY] ? 0.75 : 1;
    for (let i = 0; i < N; i++) fieldA[i] = kind[i] === IND ? EMIT_IND[level[i]] * industry : EMIT[kind[i]];
    diffuse(fieldA);
    const emissions = policies.includes('cleanAir') ? 0.5 : 1;
    for (let i = 0; i < N; i++) pollution[i] = Math.min(255, Math.round(fieldA[i] * emissions));
  } else pollution.fill(0);

  for (let i = 0; i < N; i++) fieldA[i] = AMENITY[kind[i]] || SCENERY[terrain[i]];
  diffuse(fieldA);
  let school = 0, clinic = 0, police = 0, fire = 0, landSum = 0, smogSum = 0, crimeSum = 0, homeBase = 0;
  for (let i = 0; i < N; i++) {
    const bits = services[i];
    const bonus = (bits & SERVICE[SCHOOL].bit ? 25 : 0) + (kind[i] === RES && w.density[i] === DENSITY.LIGHT ? 15 : 0);
    const value = BASE_LAND + fieldA[i] - pollution[i] - roadNoise[i] + COVER_LAND[w.cover[i]] + bonus - crime[i] * 0.2;
    landValue[i] = clamp(Math.round(value), 0, 255);
    if (kind[i] !== RES || !level[i]) continue;
    const homes = ECON.housing[level[i]];
    if (bits & SERVICE[SCHOOL].bit) school += homes;
    if (bits & SERVICE[CLINIC].bit) clinic += homes;
    if (bits & SERVICE[POLICE].bit) police += homes;
    if (bits & SERVICE[FIRE].bit) fire += homes;
    landSum += homes * landValue[i];
    smogSum += homes * pollution[i];
    crimeSum += homes * crime[i];
    homeBase += homeTaxBase(homes, landValue[i]);
  }
  w.schoolResidents = school;
  w.clinicResidents = clinic;
  w.policeResidents = police;
  w.fireResidents = fire;
  w.land = population ? Math.round(landSum * 10 / population) / 10 : BASE_LAND;
  w.smog = population ? Math.round(smogSum * 10 / population) / 10 : 0;
  w.crimeRate = population ? Math.round(crimeSum * 10 / population) / 10 : 0;
  taxBase.r = homeBase;
  const perJob = w.jobs ? Math.min(w.jobs, population * WORK_RATIO) / w.jobs * 0.8 * (operating[UNIVERSITY] ? 1.1 : 1) : 0;
  taxBase.c = w.comJobs * perJob;
  taxBase.i = w.industryJobs * perJob;
}

function computeStats(w) {
  const { kind, level, powered, watered, taxes, operating, demand, capped } = w;
  let unpowered = 0, brownout = false, dry = 0, powerUse = 0, waterUse = 0;
  let pop = 0, comJobs = 0, indJobs = 0, built = 0, lit = 0;
  fieldA.fill(0);
  for (let i = 0; i < N; i++) {
    const k = kind[i], l = level[i];
    if (!isZone(k)) continue;
    if (!powered[i]) {
      if (w.powerGrid[i]) brownout = true;
      else unpowered++;
    }
    if (!l) continue;
    fieldA[i] = CRIME[k][l];
    powerUse += ECON.powerUse[l];
    waterUse += ECON.waterUse[l];
    if (ECON.waterUse[l] && !watered[i]) dry++;
    built++;
    lit += powered[i];
    if (k === RES) pop += ECON.housing[l];
    else if (k === COM) comJobs += ECON.jobs[COM][l];
    else indJobs += ECON.jobs[IND][l];
  }
  const jobs = comJobs + indJobs, workers = pop * WORK_RATIO;
  w.population = pop;
  w.jobs = jobs;
  w.comJobs = comJobs;
  w.industryJobs = indJobs;
  w.unpowered = unpowered;
  w.brownout = brownout;
  w.powerDemand = powerUse;
  w.waterDemand = waterUse;
  w.dry = dry;

  const jobless = pop ? Math.max(0, workers - jobs - 10) / workers : 0; // the first few settlers get by without employers
  computeFields(w, jobless);
  const utilities = built ? (35 * (built - lit) + 12 * dry) / built : 0;
  const t = w.transport, slow = Math.min(15, Math.max(0, t.commute - COMMUTE_OK) * 0.6);
  const cutOff = workers ? Math.min(1, t.stranded / workers) : 0;
  const health = pop ? 12 * w.clinicResidents / pop : 0;
  let landmarks = operating[STADIUM] ? 4 : 0;
  for (const tool of GIFTS) if (standing[tool.kind]) landmarks += 2;
  const r = taxes.r - ECON.defaultTax, c = taxes.c - ECON.defaultTax, i = taxes.i - ECON.defaultTax;
  // Every town has some crime; people mind what goes beyond it.
  const mood = 58 + (w.land - BASE_LAND) * 0.2 - w.smog * 0.4 - Math.max(0, w.crimeRate - 20) * 0.1 - utilities -
    jobless * 30 - slow - cutOff * 25 + health + landmarks;
  w.happiness = Math.round(clamp(mood - 2 * r - 0.25 * (c + i), 0, 100));

  // Keep the original single-rate response for homes without charging them for changes to business tax.
  const homeMood = Math.round(clamp(mood - 2.5 * r, 0, 100));
  const scale = 0.5 * workers + 30;
  demand.r = clamp((jobs - workers + 20 + 0.15 * workers) / scale + (homeMood - 50) / 100 - r * 0.06 - slow * 0.025, -1, 1);
  demand.c = clamp((COM_SHARE * pop - comJobs) / (0.5 * COM_SHARE * pop + 12) - c * 0.04, -1, 1);
  demand.i = clamp((workers - jobs + 15 + 0.1 * workers) / scale - i * 0.04, -1, 1);
  if (w.linked) for (const z of ZONE_KEYS) demand[z] = clamp(demand[z] + TRADE[z], -1, 1);
  const { policies } = w.council;
  if (policies.includes('housing')) demand.r += 0.2;
  if (policies.includes('enterprise')) {
    demand.c += 0.2;
    demand.i += 0.2;
  }
  if (operating[AIRPORT]) demand.c += 0.1;
  if (operating[SEAPORT]) demand.i += 0.1;
  capped.r = pop > NEEDS.r.over && !operating[NEEDS.r.kind];
  capped.c = comJobs > NEEDS.c.over && !operating[NEEDS.c.kind];
  capped.i = indJobs > NEEDS.i.over && !operating[NEEDS.i.kind];
  for (const z of ZONE_KEYS) demand[z] = Math.min(capped[z] ? 0 : 1, demand[z]);
}

export function recompute(w) {
  computeRoadAccess(w);
  w.powerSupply = flood(w, POWER, ECON.powerUse, w.powered, w.powerGrid, w.powerSpare);
  w.waterSupply = flood(w, MAINS, ECON.waterUse, w.watered, w.waterGrid, w.waterSpare);
  computeBuildings(w);
  computeStats(w);
}
