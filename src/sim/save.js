// Save format: JSON with a version, scalars as numbers, primary tile arrays as base64.
// Derived data (power, road access, pollution, land value, stats, demand) is rebuilt on load.

import {
  SIZE, OLD_SIZE, N, idx, TERRAIN, KIND, KIND_COUNT, isZone, sizeOf, anchorOf, MAX_LEVEL, MAX_ROAD_LEVEL, ROADF, DENSITY,
  ECON, DEPARTMENTS, FUNDING, LOAN, HISTORY, DISASTER, MILESTONES, ZOMBIE, MODES, TRANSIT,
} from './constants.js';
import { createWorld, oldOrigin, recompute } from './world.js';
import { refreshTransport } from './sim.js';
import { canStop } from './transport.js';
import { WISHES } from './wishes.js';
import { PLEDGES, offers, activePledge } from './council.js';
import { POLICIES, policySlots } from './policies.js';

const VERSION = 3;
export const UPGRADE_GRANT = 6000; // older towns need water, police and fire protection
const ARRAYS = { terrain: TERRAIN.FOREST, kind: KIND_COUNT - 1, level: sizeOf(KIND.AIRPORT) ** 2 - 1, density: DENSITY.MEDIUM, variant: 255 };
const CITY = ['name', 'taxes', 'funding', 'loans', 'history', 'fires', 'storm', 'disasters'];
const U32 = 0xffffffff;
const int = (max, min = 0) => (v) => Number.isInteger(v) && v >= min && v <= max;
const big = int(Number.MAX_SAFE_INTEGER), onMap = int(SIZE - 1), tax = int(ECON.maxTax, ECON.minTax);
const finite = (v) => Number.isFinite(v);
// Far beyond any real city, but low enough that playing on can never outgrow what loads again.
const cash = (v) => finite(v) && Math.abs(v) <= 1e12;
const SCALARS = {
  seed: int(U32),
  rng: int(U32),
  rev: int(1e12),
  day: int(1e9),
  money: cash,
  income: finite,
  expenses: finite,
  milestone: int(MILESTONES.length),
};

const encode = (bytes) => btoa(String.fromCharCode(...bytes));

export function serialize(world) {
  const data = { v: VERSION, size: SIZE, alerts: world.alerts, horde: world.horde, zombies: world.zombies, nextLine: world.nextLine };
  data.lines = world.lines.map(({ id, mode, stops, vehicles, color }) => ({ id, mode, stops, vehicles, color }));
  data.targets = world.targets;
  data.council = world.council;
  for (const key of CITY) data[key] = world[key];
  for (const key in SCALARS) data[key] = world[key];
  for (const key in ARRAYS) data[key] = encode(world[key]);
  return JSON.stringify(data);
}

const bad = (what) => new Error(`Save file is damaged (${what})`);

const older = (v) => v === 1 || v === 2;

export function isOlderSave(text) {
  try {
    return older(JSON.parse(text)?.v);
  } catch {
    return false;
  }
}

/** Was this city saved before the map grew? */
export function isSmallSave(text) {
  try {
    return JSON.parse(text)?.size === OLD_SIZE;
  } catch {
    return false;
  }
}

// Moves every tile reference of a save from the old map to its place on this one. Anything that was not on the old
// map becomes NaN, which the checks below refuse like any other damage.
function widen(data, tile, [ox, oy]) {
  const onOld = int(OLD_SIZE - 1), x = (v) => (onOld(v) ? v + ox : NaN), y = (v) => (onOld(v) ? v + oy : NaN);
  const each = (list, move) => (Array.isArray(list) ? list.map((v) => (v && typeof v === 'object' ? { ...v, ...move(v) } : v)) : list);
  const { lines, zombies, fires, storm } = data;
  return {
    ...data,
    lines: each(lines, (l) => ({ stops: Array.isArray(l.stops) ? l.stops.map(tile) : l.stops })),
    zombies: each(zombies, (z) => ({ x: x(z.x), y: y(z.y) })),
    fires: each(fires, (f) => ({ i: tile(f.i) })),
    storm: storm && { ...storm, x: x(storm.x), y: y(storm.y), tx: x(storm.tx), ty: y(storm.ty) },
  };
}

/** Reads untrusted text (localStorage): every field is validated, anything off throws. */
export function deserialize(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad('not JSON');
  }
  if (!data || typeof data !== 'object') throw bad('not a save');
  const legacy = older(data.v);
  const small = data.size === OLD_SIZE;
  if ((!legacy && data.v !== VERSION) || (!small && data.size !== SIZE)) throw new Error('Save file is from an incompatible version');
  for (const key in SCALARS) if (!SCALARS[key](data[key])) throw bad(key);
  const origin = small ? oldOrigin(data.seed) : undefined;
  const tile = (i) => (!small ? i : int(OLD_SIZE ** 2 - 1)(i) ? idx((i % OLD_SIZE) + origin[0], Math.floor(i / OLD_SIZE) + origin[1]) : NaN);
  if (small) data = widen(data, tile, origin);
  const alerts = data.alerts;
  if (!alerts || !big(alerts.power) || !big(alerts.money)) throw bad('alerts');
  // Saves from before the zombie scenario have neither field: no outbreak.
  const h = data.horde ?? null, zombies = data.zombies ?? [];
  if (h !== null && (typeof h !== 'object' || !int(ZOMBIE.waves.length)(h.wave) || !big(h.next) || !big(h.id))) throw bad('horde');
  if (!Array.isArray(zombies) || zombies.length > ZOMBIE.max || zombies.some((z) => !z || !big(z.id) || !onMap(z.x) || !onMap(z.y)))
    throw bad('zombies');

  const world = createWorld(data.seed, origin);
  for (const key in SCALARS) world[key] = data[key];
  if (legacy) {
    if (!tax(data.taxRate)) throw bad('taxRate');
    world.taxes = { r: data.taxRate, c: data.taxRate, i: data.taxRate };
    world.money += UPGRADE_GRANT;
    world.disasters.safe = world.day + DISASTER.quietDays;
  } else readCity(world, data);
  for (const topic in world.alerts) {
    if (alerts[topic] === undefined) continue;
    if (!big(alerts[topic])) throw bad('alerts');
    world.alerts[topic] = alerts[topic];
  }
  if (data.council !== undefined) readCouncil(world, data.council);
  const highway = world.kind.map((k) => +(k === KIND.HIGHWAY)); // the seed's highway, for saves made before it existed
  for (const key in ARRAYS) {
    if (legacy && key === 'density') continue;
    if (typeof data[key] !== 'string') throw bad(key);
    let raw;
    try {
      raw = atob(data[key]);
    } catch {
      throw bad(key);
    }
    if (raw.length !== data.size ** 2) throw bad(`${key} length`);
    for (let i = 0; i < raw.length; i++) {
      const value = raw.charCodeAt(i);
      if (value > ARRAYS[key]) throw bad(`${key} value`);
      world[key][tile(i)] = value;
    }
  }
  for (let i = 0; i < N; i++)
    if (highway[i] && world.kind[i] === KIND.NONE) {
      world.kind[i] = KIND.HIGHWAY;
      if (world.terrain[i] === TERRAIN.FOREST) world.terrain[i] = TERRAIN.GRASS;
    }
  for (let i = 0; i < N; i++) {
    const kind = world.kind[i], terrain = world.terrain[i], level = world.level[i];
    if (world.density[i] && !isZone(kind)) throw bad('density outside a zone');
    const size = sizeOf(kind);
    if (size > 1) checkBuilding(world, i, size);
    else {
      // Rezoning limits future growth without cutting down an existing building.
      const max = isZone(kind) ? MAX_LEVEL : kind === KIND.ROAD ? MAX_ROAD_LEVEL : 0;
      if (level > max && !(kind === KIND.STATION && level === ROADF.NS)) throw bad('level on a tile that has none');
    }
    if (kind === KIND.ROAD && level & ROADF.RAILX && terrain === TERRAIN.WATER) throw bad('level crossing on a bridge');
    // Stations could once be built on rail bridges, so cities that have one must open.
    const bridges = kind === KIND.ROAD || kind === KIND.HIGHWAY || kind === KIND.RAIL || kind === KIND.STATION;
    if (kind !== KIND.NONE && (terrain === TERRAIN.FOREST || (terrain === TERRAIN.WATER && !bridges))) throw bad('building on bad terrain');
  }
  world.lines = readLines(world, data);
  if (data.targets !== undefined) {
    const maxTarget = N * ECON.housing[MAX_LEVEL] + N;
    if (!Array.isArray(data.targets) || data.targets.length !== WISHES.length || !data.targets.every(int(maxTarget))) throw bad('wish targets');
    world.targets = data.targets;
  }
  world.horde = h && { wave: h.wave, next: h.next, id: h.id };
  world.zombies = zombies.map((z) => ({ id: z.id, x: z.x, y: z.y }));
  recompute(world);
  refreshTransport(world);
  return world;
}

// Each part must belong to an anchor, and each anchor must have its whole square, without wrapping rows.
function checkBuilding(world, i, size) {
  const { kind, level } = world;
  if (level[i]) {
    const anchor = anchorOf(world, i);
    if (level[i] >= size * size || kind[anchor] !== kind[i] || level[anchor] !== 0) throw bad('building part');
    return;
  }
  if (i % SIZE + size > SIZE || i + (size - 1) * SIZE >= N) throw bad('building bounds');
  for (let p = 1; p < size * size; p++) {
    const j = i + p % size + Math.floor(p / size) * SIZE;
    if (kind[j] !== kind[i] || level[j] !== p) throw bad('incomplete building');
  }
}

const fields = (v, count) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === count;

function readCity(world, data) {
  const { name, taxes, funding, loans, history, fires, storm, disasters } = data;
  if (typeof name !== 'string' || name.length > 24) throw bad('name');
  if (!fields(taxes, 3) || !tax(taxes.r) || !tax(taxes.c) || !tax(taxes.i)) throw bad('taxes');
  const rate = int(FUNDING.max, FUNDING.min);
  if (!fields(funding, DEPARTMENTS.length) || DEPARTMENTS.some(({ id }) => !rate(funding[id]) || funding[id] % FUNDING.step)) throw bad('funding');
  if (!Array.isArray(loans) || loans.length > LOAN.max || !loans.every(int(LOAN.days, 1))) throw bad('loans');
  if (!Array.isArray(history) || history.length > HISTORY.months ||
      history.some((row) => !Array.isArray(row) || row.length !== HISTORY.keys.length || !row.every(finite))) throw bad('history');
  if (!Array.isArray(fires) || fires.length > DISASTER.maxFires) throw bad('fires');
  const burning = new Set();
  for (const f of fires) {
    if (!fields(f, 2) || !int(N - 1)(f.i) || !int(DISASTER.burnDays, 1)(f.left) || burning.has(f.i)) throw bad('fires');
    burning.add(f.i);
  }
  if (storm !== null) {
    if (!fields(storm, 9) || (storm.prize !== 0 && storm.prize !== DISASTER.crabReward) || !onMap(storm.x) || !onMap(storm.y) || !onMap(storm.tx) || !onMap(storm.ty) || !int(N)(storm.lost)) throw bad('storm');
    const crab = storm.id === 'crab';
    if ((!crab && storm.id !== 'tornado') || !int(crab ? 40 : 26, 1)(storm.left) ||
        !(crab ? int(DISASTER.crabHealth, 1)(storm.health) : storm.health === 0)) throw bad('storm');
  }
  if (!fields(disasters, 2) || typeof disasters.random !== 'boolean' || !big(disasters.safe)) throw bad('disasters');
  for (const key of CITY) world[key] = data[key];
}

// The smallest first-tier step bounds the goal, so pledges signed under earlier, easier targets still load.
function readCouncil(world, data) {
  if (!data || !int(Number.MAX_SAFE_INTEGER)(data.round) || !int(data.round)(data.won)) throw bad('council');
  const { won, round, policies, records, active } = data;
  const c = world.council;
  c.won = won;
  c.round = round;
  if (!Array.isArray(policies) || policies.length > policySlots(world) || new Set(policies).size !== policies.length ||
      policies.some((id) => !POLICIES.some((p) => p.id === id))) throw bad('council policies');
  c.policies = policies;

  const ids = Object.keys(PLEDGES);
  if (!records || Object.keys(records).length !== ids.length) throw bad('council records');
  let wins = 0;
  for (const id of ids) {
    if (!int(PLEDGES[id].cap)(records[id])) throw bad('council records');
    if (records[id]) wins++;
  }
  if (wins > won || (won && !wins)) throw bad('council records');
  c.records = records;

  if (active === null) return;
  if (!active || Object.keys(active).length !== 4) throw bad('council pledge');
  const { id, goal, remaining, streak } = active;
  const terms = offers(world).find((p) => p.id === id);
  if (!terms) throw bad('council pledge');
  const { cap, step } = PLEDGES[id];
  if (!int(cap)(goal) || goal < Math.min(cap, records[id] + Math.ceil(step * 0.2)) ||
      !int(terms.days)(remaining) || !remaining || !int(terms.days - remaining)(streak)) throw bad('council pledge');
  c.active = { id, goal, remaining, streak };
  if (streak >= activePledge(world).hold) throw bad('council streak');
}

// Lines reference tiles, so they are checked against the tiles already loaded. Saves from before transit have none.
function readLines(world, data) {
  const lines = data.lines ?? [], next = data.nextLine ?? 1;
  if (!Number.isInteger(next) || next < 1 || next > 1e9) throw bad('nextLine');
  if (!Array.isArray(lines) || lines.length > TRANSIT.maxLines) throw bad('lines');
  const ids = new Set();
  const out = lines.map((l) => {
    if (!l || typeof l !== 'object' || !Number.isInteger(l.id) || l.id < 1 || l.id >= next || ids.has(l.id)) throw bad('line id');
    ids.add(l.id);
    if (typeof l.mode !== 'string' || !Object.hasOwn(MODES, l.mode)) throw bad('line mode');
    const m = MODES[l.mode];
    if (!Array.isArray(l.stops) || l.stops.length < 2 || l.stops.length > TRANSIT.maxStops) throw bad('line stops');
    if (l.stops.some((s) => !Number.isInteger(s) || !canStop(world, l.mode, s))) throw bad('line stop');
    if (!Number.isInteger(l.vehicles) || l.vehicles < 1 || l.vehicles > m.maxVehicles) throw bad('line vehicles');
    if (!Number.isInteger(l.color) || l.color < 0 || l.color >= TRANSIT.colors.length) throw bad('line colour');
    return { id: l.id, mode: l.mode, stops: [...l.stops], vehicles: l.vehicles, color: l.color };
  });
  world.nextLine = next;
  return out;
}
