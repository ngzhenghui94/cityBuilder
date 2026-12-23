// World state, terrain generation, placement rules and everything derived from the tiles.
// Pure logic: no three.js, no DOM. Derived data is a pure function of (tiles, taxRate) and is
// refreshed by recompute() after every change, so a save only needs the primary arrays.

import { SIZE, N, idx, inBounds, TERRAIN, KIND, isZone, MAX_LEVEL, ECON, TOOLS } from './constants.js';

const { GRASS, WATER, FOREST } = TERRAIN;
const { NONE, ROAD, RES, COM, IND, COAL, PARK } = KIND;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const byKind = (table) => Array.from({ length: 8 }, (_, k) => table[k] || 0);
const SUPPLY = byKind(ECON.power);
const LABEL = byKind(Object.fromEntries(TOOLS.map((t) => [t.kind, t.label])));

// --- balance knobs that are not part of the shared contract ---
export const WORK_RATIO = 0.55; // workers per resident
const COM_SHARE = 0.22; // shop jobs wanted per resident
const EMIT_IND = [0, 4, 7, 11]; // pollution emitted per industry tile, by level
const EMIT_COAL = 70;
const AMENITY = { park: 50, water: 2.5, forest: 2 };
const FIELD_RADIUS = 3; // pollution and amenity reach 2 * radius tiles
const BASE_LAND = 80;
const LAND_NEED = { [RES]: [0, 0, 90, 135], [COM]: [0, 0, 86, 125], [IND]: [0, 0, 0, 0] };
const BUSTLE = 0.6, BUSTLE_MAX = 40; // land value gained from homes and shops nearby (sum of their levels)
const SHOP_HAPPY = 12; // happiness lost when there are no shops at all
export const TAX = { happy: 1.5, r: 0.035, ci: 0.025 };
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
    milestone: 0,
    alerts: { power: 0, money: 0 }, // earliest day each warning may fire again (see sim.js)
  };
  generateTerrain(world.terrain, seed);
  for (let i = 0; i < N; i++) world.variant[i] = rand(world) * 256;
  recompute(world);
  return world;
}

// --- placement -----------------------------------------------------------------------------

const no = (reason, cost = 0) => ({ ok: false, cost, reason });

export function canPlace(world, tool, x, y) {
  if (!tool) return no('no tool selected');
  if (!inBounds(x, y)) return no('out of bounds');
  const i = idx(x, y), built = world.kind[i] !== NONE, terrain = world.terrain[i];
  let cost = tool.cost;
  if (tool.kind === NONE) {
    if (!built && terrain !== FOREST) return no('nothing to remove');
    const k = world.kind[i];
    if (built && !isZone(k)) cost = -Math.floor(ECON.refund * TOOLS.find((t) => t.kind === k).cost);
  } else {
    if (built) return no('occupied');
    if (terrain === WATER) {
      if (tool.kind !== ROAD) return no('only roads can cross water');
      cost *= ECON.bridgeMult;
    } else if (terrain === FOREST) cost += ECON.forestClearCost;
  }
  // Demolition stays possible while broke: it is the only way left to cut upkeep, so the game cannot lock up.
  if (world.money < cost && tool.kind !== NONE) return no('not enough money', cost);
  return { ok: true, cost, reason: '' };
}

export function applyTool(world, tool, x, y) {
  const { ok, cost } = canPlace(world, tool, x, y);
  if (!ok) return false;
  const i = idx(x, y);
  world.kind[i] = tool.kind;
  world.level[i] = 0;
  if (world.terrain[i] === FOREST) world.terrain[i] = GRASS;
  world.money -= cost;
  world.rev++;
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
const fieldC = new Float64Array(N);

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
  if (kind[j] !== NONE && mark[j] === from) {
    mark[j] = to;
    queue[tail++] = j;
  }
  return tail;
}

function computePower(world) {
  const { kind, level, powered } = world;
  powered.fill(0);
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
    head = tail = 0;
    for (let p = 0; p < plantCount; p++) {
      queue[tail++] = plants[p];
      mark[plants[p]] = 2;
    }
    while (head < tail) {
      const i = queue[head++];
      const use = isZone(kind[i]) ? ECON.powerUse[level[i]] : 0;
      if (left > 0 && use <= left) {
        powered[i] = 1;
        left -= use;
      } else left = 0; // once one tile goes dark, everything further out does too
      tail = spread(kind, i, tail, 1, 2);
    }
  }
}

function computeRoadAccess(world) {
  const { kind, roadAccess } = world;
  const reach = ECON.roadReach;
  roadAccess.fill(0);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      if (kind[idx(x, y)] !== ROAD) continue;
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = Math.abs(dy) - reach; dx <= reach - Math.abs(dy); dx++)
          if (inBounds(x + dx, y + dy)) roadAccess[idx(x + dx, y + dy)] = 1;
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

function computeFields(world) {
  const { kind, level, terrain, pollution, landValue } = world;
  for (let i = 0; i < N; i++) fieldA[i] = kind[i] === IND ? EMIT_IND[level[i]] : kind[i] === COAL ? EMIT_COAL : 0;
  diffuse(fieldA);
  for (let i = 0; i < N; i++) pollution[i] = Math.min(255, Math.round(fieldA[i]));
  for (let i = 0; i < N; i++)
    fieldA[i] = kind[i] === PARK ? AMENITY.park : terrain[i] === WATER ? AMENITY.water : terrain[i] === FOREST ? AMENITY.forest : 0;
  diffuse(fieldA);
  for (let i = 0; i < N; i++) fieldC[i] = fieldA[i];
  for (let i = 0; i < N; i++) fieldA[i] = kind[i] === RES || kind[i] === COM ? level[i] : 0;
  diffuse(fieldA);
  for (let i = 0; i < N; i++) landValue[i] = clamp(Math.round(BASE_LAND + fieldC[i] + Math.min(BUSTLE_MAX, BUSTLE * fieldA[i]) - pollution[i]), 0, 255);
}

function computeStats(world) {
  const { kind, level, powered, pollution, landValue } = world;
  let pop = 0, comJobs = 0, indJobs = 0, supply = 0, use = 0, built = 0, lit = 0, landSum = 0, smogSum = 0;
  for (let i = 0; i < N; i++) {
    const k = kind[i], l = level[i];
    if (k === NONE || k === ROAD) continue;
    supply += SUPPLY[k];
    if (!l) continue; // only developed zone tiles have a level
    use += ECON.powerUse[l];
    if (l > 1) { built++; lit += powered[i]; }
    if (k === RES) {
      const homes = ECON.housing[l];
      pop += homes;
      landSum += homes * landValue[i];
      smogSum += homes * pollution[i];
    } else if (k === COM) comJobs += ECON.jobs[COM][l];
    else indJobs += ECON.jobs[IND][l];
  }
  const jobs = comJobs + indJobs, workers = pop * WORK_RATIO;
  const taxDelta = world.taxRate - ECON.defaultTax;
  world.population = pop;
  world.jobs = jobs;
  world.powerSupply = supply;
  world.powerDemand = use;

  const land = pop ? landSum / pop : BASE_LAND, smog = pop ? smogSum / pop : 0;
  const jobless = pop ? Math.max(0, workers - jobs - 10) / workers : 0; // the first few settlers get by without employers
  const dark = built ? 1 - lit / built : 0;
  const shopless = pop > 60 ? clamp(1 - comJobs / (COM_SHARE * pop), 0, 1) : 0;
  world.shopless = shopless;
  world.happiness = Math.round(clamp(58 + (land - BASE_LAND) * 0.2 - smog * 0.4 - dark * 35 - jobless * 30 - shopless * SHOP_HAPPY - taxDelta * TAX.happy, 0, 100));

  // Homes want spare jobs, shops want customers, industry wants idle workers. The constant terms let a
  // brand-new city start growing; the 0.15/0.1 slack keeps homes and industry from deadlocking each other.
  const scale = 0.5 * workers + 30;
  world.demand.r = clamp((jobs - workers + 20 + 0.15 * workers) / scale + (world.happiness - 50) / 100 - taxDelta * TAX.r, -1, 1);
  world.demand.c = clamp((COM_SHARE * pop - comJobs) / (0.5 * COM_SHARE * pop + 12) - taxDelta * TAX.ci, -1, 1);
  world.demand.i = clamp((workers - jobs + 15 + 0.1 * workers) / scale - taxDelta * TAX.ci, -1, 1);
}

export function recompute(world) {
  computePower(world);
  computeRoadAccess(world);
  computeFields(world);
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
  } else if (k === ROAD) parts.push(terrain === WATER ? 'Bridge' : 'Road');
  else if (isZone(k)) {
    parts.push(LABEL[k], l ? `level ${l}` : 'empty lot');
    if (l) parts.push(k === RES ? `${ECON.housing[l]} residents` : `${ECON.jobs[k][l]} jobs`);
    if (!world.roadAccess[i]) parts.push('no road');
    if (!world.powered[i]) parts.push('no power');
    if (world.roadAccess[i] && world.powered[i]) {
      if (l && l < MAX_LEVEL && value < landNeed(k, l + 1)) parts.push('needs nicer surroundings to grow');
      else if (k !== IND) parts.push(land);
    }
  } else {
    parts.push(LABEL[k]);
    if (SUPPLY[k]) parts.push(`${SUPPLY[k]} power`);
  }
  if (terrain !== WATER && world.pollution[i] > 40) parts.push('polluted');
  return parts.join(' · ');
}
