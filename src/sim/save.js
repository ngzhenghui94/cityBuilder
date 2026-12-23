// Save format: JSON with a version, scalars as numbers, primary tile arrays as base64.
// Derived data (power, road access, pollution, land value, stats, demand) is rebuilt on load.

import { SIZE, N, TERRAIN, KIND, KIND_COUNT, isZone, MAX_LEVEL, MAX_ROAD_LEVEL, ROADF, ECON, MILESTONES, ZOMBIE, MODES, TRANSIT } from './constants.js';
import { createWorld, recompute } from './world.js';
import { refreshTransport } from './sim.js';
import { canStop } from './transport.js';
import { WISHES } from './wishes.js';
import { PLEDGES, offers, activePledge } from './council.js';
import { POLICIES, policySlots } from './policies.js';

const VERSION = 2; // 2: rails, stations, avenues and transit lines. Version 1 saves still load.
const ARRAYS = { terrain: TERRAIN.FOREST, kind: KIND_COUNT - 1, level: MAX_ROAD_LEVEL, variant: 255 }; // name -> max value
const U32 = 0xffffffff;
const int = (max) => (v) => Number.isInteger(v) && v >= 0 && v <= max;
const finite = (v) => Number.isFinite(v);
const SCALARS = {
  seed: int(U32),
  rng: int(U32),
  rev: int(Number.MAX_SAFE_INTEGER),
  day: int(Number.MAX_SAFE_INTEGER),
  money: finite,
  income: finite,
  expenses: finite,
  taxRate: (v) => Number.isInteger(v) && v >= ECON.minTax && v <= ECON.maxTax,
  milestone: int(MILESTONES.length),
};

const encode = (bytes) => btoa(String.fromCharCode(...bytes));

export function serialize(world) {
  const data = { v: VERSION, size: SIZE, alerts: world.alerts, horde: world.horde, zombies: world.zombies, nextLine: world.nextLine };
  data.lines = world.lines.map(({ id, mode, stops, vehicles, color }) => ({ id, mode, stops, vehicles, color }));
  data.targets = world.targets;
  data.council = world.council;
  for (const key in SCALARS) data[key] = world[key];
  for (const key in ARRAYS) data[key] = encode(world[key]);
  return JSON.stringify(data);
}

const bad = (what) => new Error(`Save file is damaged (${what})`);

/** Reads untrusted text (localStorage): every field is validated, anything off throws. */
export function deserialize(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad('not JSON');
  }
  if (!data || typeof data !== 'object') throw bad('not a save');
  if ((data.v !== VERSION && data.v !== 1) || data.size !== SIZE) throw new Error('Save file is from an incompatible version');
  for (const key in SCALARS) if (!SCALARS[key](data[key])) throw bad(key);
  const alerts = data.alerts;
  if (!alerts || !int(Number.MAX_SAFE_INTEGER)(alerts.power) || !int(Number.MAX_SAFE_INTEGER)(alerts.money)) throw bad('alerts');
  for (const topic of ['lines', 'traffic']) if (alerts[topic] !== undefined && !int(Number.MAX_SAFE_INTEGER)(alerts[topic])) throw bad('alerts');
  // Saves from before the zombie scenario have neither field: no outbreak.
  const h = data.horde ?? null, zombies = data.zombies ?? [];
  const big = int(Number.MAX_SAFE_INTEGER), onMap = int(SIZE - 1);
  if (h !== null && (typeof h !== 'object' || !int(ZOMBIE.waves.length)(h.wave) || !big(h.next) || !big(h.id))) throw bad('horde');
  if (!Array.isArray(zombies) || zombies.length > ZOMBIE.max || zombies.some((z) => !z || !big(z.id) || !onMap(z.x) || !onMap(z.y)))
    throw bad('zombies');

  const world = createWorld(data.seed);
  if (data.council !== undefined) readCouncil(world, data.council);
  const highway = world.kind.map((k) => +(k === KIND.HIGHWAY)); // the seed's highway, for saves made before it existed
  for (const key in ARRAYS) {
    let raw;
    try {
      raw = atob(data[key]);
    } catch {
      throw bad(key);
    }
    if (raw.length !== N) throw bad(`${key} length`);
    for (let i = 0; i < N; i++) {
      const value = raw.charCodeAt(i);
      if (value > ARRAYS[key]) throw bad(`${key} value`);
      world[key][i] = value;
    }
  }
  for (let i = 0; i < N; i++)
    if (highway[i] && world.kind[i] === KIND.NONE) {
      world.kind[i] = KIND.HIGHWAY;
      if (world.terrain[i] === TERRAIN.FOREST) world.terrain[i] = TERRAIN.GRASS;
    }
  for (let i = 0; i < N; i++) {
    const kind = world.kind[i], terrain = world.terrain[i], level = world.level[i];
    const maxLevel = isZone(kind) ? MAX_LEVEL : kind === KIND.ROAD ? MAX_ROAD_LEVEL : 0;
    if (level > maxLevel && !(kind === KIND.STATION && level === ROADF.NS)) throw bad('level on a tile that has none');
    if (kind === KIND.ROAD && level & ROADF.RAILX && terrain === TERRAIN.WATER) throw bad('level crossing on a bridge');
    const bridges = kind === KIND.ROAD || kind === KIND.HIGHWAY || kind === KIND.RAIL;
    if (kind !== KIND.NONE && (terrain === TERRAIN.FOREST || (terrain === TERRAIN.WATER && !bridges))) throw bad('building on bad terrain');
  }
  world.lines = readLines(world, data);
  if (data.targets !== undefined) {
    const maxTarget = N * ECON.housing[MAX_LEVEL] + N;
    if (!Array.isArray(data.targets) || data.targets.length !== WISHES.length || !data.targets.every(int(maxTarget))) throw bad('wish targets');
    world.targets = data.targets;
  }
  for (const key in SCALARS) world[key] = data[key];
  world.alerts = { power: alerts.power, money: alerts.money, lines: alerts.lines ?? 0, traffic: alerts.traffic ?? 0 };
  world.horde = h && { wave: h.wave, next: h.next, id: h.id };
  world.zombies = zombies.map((z) => ({ id: z.id, x: z.x, y: z.y }));
  recompute(world);
  refreshTransport(world);
  return world;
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
