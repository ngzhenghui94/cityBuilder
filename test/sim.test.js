import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, N, idx, TERRAIN, KIND, TOOL_BY_ID as T, ECON, MILESTONES, MAX_LEVEL, ZOMBIE } from '../src/sim/constants.js';
import { startOutbreak } from '../src/sim/zombies.js';
import { createWorld, canPlace, applyTool, recompute, setTax } from '../src/sim/world.js';
import { tileInfo } from '../src/sim/inspect.js';
import { tick, dateOf } from '../src/sim/sim.js';
import { serialize, deserialize } from '../src/sim/save.js';

const CORE = [0, 0]; // puts the always-open centre at (32, 32), whatever the map size

// A rich world of plain grass, for tests that need exact geometry.
function meadow() {
  const w = createWorld(1, CORE);
  w.terrain.fill(TERRAIN.GRASS);
  w.money = 1e6;
  recompute(w);
  return w;
}
const fill = (w, tool, x0, y0, x1, y1) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) applyTool(w, tool, x, y);
};
const findTerrain = (w, terrain) => {
  const i = w.terrain.indexOf(terrain);
  return [i % SIZE, Math.floor(i / SIZE)];
};

// The "reasonable player" opening: a main street with homes, a park, shops, industry downwind, water and three turbines.
function buildTown(w) {
  fill(w, T.road, 24, 32, 41, 32);
  fill(w, T.res, 24, 30, 29, 31);
  fill(w, T.res, 24, 33, 29, 34);
  applyTool(w, T.bulldoze, 27, 31);
  applyTool(w, T.park, 27, 31);
  fill(w, T.com, 31, 30, 33, 31);
  fill(w, T.com, 31, 33, 33, 34);
  fill(w, T.ind, 37, 30, 40, 31);
  fill(w, T.ind, 37, 33, 40, 34);
  for (const [x, y] of [[42, 32], [41, 31], [41, 33]]) applyTool(w, T.wind, x, y);
  assert.ok(applyTool(w, T.watertower, 30, 31));
}
const TURBINE_SPOTS = [[42, 31], [42, 33], [43, 32], [43, 31], [43, 33], [44, 32], [44, 31], [44, 33]];
// One day of play: once a month, add a turbine when power is nearly used up.
function playDay(w) {
  if (w.day % 30 === 0 && w.powerSupply - w.powerDemand < 10 && w.money > 700) TURBINE_SPOTS.some(([x, y]) => applyTool(w, T.wind, x, y));
  return tick(w);
}

test('terrain: mostly buildable, open centre, water and forest, varies with the seed', () => {
  const maps = [];
  for (let seed = 1; seed <= 12; seed++) {
    const w = createWorld(seed);
    const count = [0, 0, 0];
    for (const t of w.terrain) count[t]++;
    assert.ok(count[TERRAIN.GRASS] / N >= 0.65, `seed ${seed}: only ${count[TERRAIN.GRASS]} grass tiles`);
    assert.ok(count[TERRAIN.WATER] > 50 && count[TERRAIN.FOREST] > 50, `seed ${seed}: needs water and forest`);
    for (let y = SIZE / 2 - 5; y < SIZE / 2 + 5; y++) for (let x = SIZE / 2 - 5; x < SIZE / 2 + 5; x++) assert.equal(w.terrain[idx(x, y)], TERRAIN.GRASS);
    assert.equal(w.money, ECON.startMoney);
    assert.ok(w.demand.r > 0 && w.demand.i > 0, 'a new city can start growing');
    maps.push(w.terrain.join(''));
  }
  assert.equal(new Set(maps).size, maps.length, 'every seed gives a different map');
  assert.deepEqual(createWorld(5), createWorld(5), 'same seed, same world');
});

test('placement rules', () => {
  const w = createWorld(1, CORE);
  const [wx, wy] = findTerrain(w, TERRAIN.WATER);
  const [fx, fy] = findTerrain(w, TERRAIN.FOREST);

  assert.equal(canPlace(w, T.res, wx, wy).ok, false, 'no zones on water');
  assert.equal(canPlace(w, T.coal, wx, wy).cost, 0);
  assert.deepEqual(canPlace(w, T.road, wx, wy), { ok: true, cost: T.road.cost * ECON.bridgeMult, reason: '' });

  assert.equal(canPlace(w, T.res, fx, fy).cost, T.res.cost + ECON.forestClearCost);
  const before = w.money, rev = w.rev;
  assert.equal(applyTool(w, T.res, fx, fy), true);
  assert.equal(w.terrain[idx(fx, fy)], TERRAIN.GRASS, 'building clears the forest');
  assert.equal(w.kind[idx(fx, fy)], KIND.RES);
  assert.equal(w.money, before - T.res.cost - ECON.forestClearCost);
  assert.equal(w.rev, rev + 1);

  const occupied = canPlace(w, T.road, fx, fy);
  assert.deepEqual([occupied.ok, occupied.cost, occupied.reason], [false, 0, 'occupied']);
  assert.equal(applyTool(w, T.road, fx, fy), false);
  assert.equal(w.money, before - T.res.cost - ECON.forestClearCost, 'a rejected build is free');

  assert.equal(canPlace(w, T.bulldoze, 32, 32).ok, false, 'nothing to bulldoze on bare grass');
  assert.equal(canPlace(w, T.bulldoze, wx, wy).ok, false);
  assert.equal(canPlace(w, T.bulldoze, fx, fy).cost, T.bulldoze.cost);
  assert.equal(applyTool(w, T.bulldoze, fx, fy), true);
  assert.equal(w.kind[idx(fx, fy)], KIND.NONE);
  const [gx, gy] = findTerrain(w, TERRAIN.FOREST);
  assert.equal(applyTool(w, T.bulldoze, gx, gy), true, 'bulldozing clears bare forest');
  assert.equal(w.terrain[idx(gx, gy)], TERRAIN.GRASS);

  for (const [x, y] of [[-1, 0], [0, -1], [SIZE, 0], [0, SIZE]]) {
    assert.equal(canPlace(w, T.road, x, y).ok, false);
    assert.equal(applyTool(w, T.road, x, y), false);
  }
  applyTool(w, T.road, 31, 32);
  w.money = T.road.cost - 1;
  assert.deepEqual(canPlace(w, T.road, 32, 32), { ok: false, cost: T.road.cost, reason: 'not enough money' });
  assert.equal(applyTool(w, T.road, 32, 32), false);
  w.money = -50;
  assert.equal(canPlace(w, T.wind, 33, 33).reason, 'not enough money');
  assert.equal(applyTool(w, T.bulldoze, 31, 32), true, 'a broke city can still demolish to cut upkeep');
  assert.equal(w.money, -50 - T.bulldoze.cost);
});

test('power spreads through connected built tiles and browns out furthest first', () => {
  const w = meadow();
  applyTool(w, T.wind, 10, 10);
  fill(w, T.road, 11, 10, 14, 10);
  fill(w, T.res, 15, 10, 19, 10); // a chain hanging off the end of the road
  applyTool(w, T.res, 30, 30); // not connected to anything
  const chain = () => [15, 16, 17, 18, 19].map((x) => w.powered[idx(x, 10)]);

  assert.equal(w.powerSupply, ECON.power[KIND.WIND]);
  assert.deepEqual(chain(), [1, 1, 1, 1, 1], 'roads conduct power to empty lots');
  assert.equal(w.powered[idx(30, 30)], 0);
  assert.equal(w.powered[idx(12, 11)], 0, 'unbuilt land is not powered');

  // 5 homes at level 2 need 5 * powerUse[2]; one turbine covers only some of them
  for (let x = 15; x <= 19; x++) w.level[idx(x, 10)] = 2;
  recompute(w);
  const served = Math.floor(ECON.power[KIND.WIND] / ECON.powerUse[2]);
  assert.ok(served > 0 && served < 5, 'test assumes one turbine cannot run five level-2 homes');
  assert.deepEqual(chain(), [0, 1, 2, 3, 4].map((k) => (k < served ? 1 : 0)), 'the far end goes dark');
  assert.equal(w.powerDemand, 5 * ECON.powerUse[2]);

  applyTool(w, T.wind, 10, 11); // touching the first turbine: same network
  assert.equal(w.powerSupply, 2 * ECON.power[KIND.WIND]);
  assert.deepEqual(chain(), [1, 1, 1, 1, 1]);
  assert.match(tileInfo(w, 30, 30), /no power/);
});

test('road access reaches ECON.roadReach tiles (Manhattan)', () => {
  const w = meadow();
  applyTool(w, T.road, 20, 20);
  const r = ECON.roadReach;
  assert.equal(w.roadAccess[idx(20 + r, 20)], 1);
  assert.equal(w.roadAccess[idx(20, 20 - r)], 1);
  assert.equal(w.roadAccess[idx(20 + r - 1, 21)], 1);
  assert.equal(w.roadAccess[idx(20 + r + 1, 20)], 0);
  assert.equal(w.roadAccess[idx(20 + r, 21)], 0, 'diagonal distance counts both axes');
  applyTool(w, T.res, 20 + r + 1, 20);
  assert.match(tileInfo(w, 20 + r + 1, 20), /no road/);
  applyTool(w, T.bulldoze, 20, 20);
  assert.equal(w.roadAccess[idx(21, 20)], 0);
});

test('zones only grow with power and a road; unserved buildings decay', () => {
  const w = meadow();
  fill(w, T.res, 10, 10, 13, 13); // no road, no power
  fill(w, T.road, 20, 20, 29, 20);
  fill(w, T.res, 20, 21, 29, 21); // road but no power
  for (let d = 0; d < 120; d++) tick(w);
  assert.equal(w.population, 0);

  applyTool(w, T.wind, 30, 20);
  for (let d = 0; d < 10; d++) tick(w);
  assert.ok(w.population > 0, 'first homes appear within 10 days of being served');
  for (let d = 0; d < 110; d++) tick(w);
  const built = [...w.level].filter((l) => l > 0).length;
  assert.ok(built >= 6, `the street fills up over a few months (got ${built} of 10)`);
  assert.ok(w.level.every((l) => l <= MAX_LEVEL));

  applyTool(w, T.bulldoze, 30, 20); // lights out
  for (let d = 0; d < 400; d++) tick(w);
  assert.equal(w.population, 0, 'homes without power are abandoned');
});

test('only lots with local water and room under their density limit roll for taller buildings', () => {
  const w = meadow(), low = idx(31, 31), mid = idx(32, 31);
  fill(w, T.road, 31, 32, 33, 32);
  applyTool(w, T.wind, 33, 31);
  applyTool(w, T.resLow, 31, 31);
  applyTool(w, T.resMid, 32, 31);
  applyTool(w, T.park, 32, 30);
  w.level[low] = w.level[mid] = 1;
  applyTool(w, T.watertower, 40, 30); // spare supply, but not on this street
  setTax(w, 0);
  const first = (-0x6d2b79f5) >>> 0; // next mulberry32 roll is zero
  w.rng = first;
  assert.ok(!tick(w).some((e) => /water pump/.test(e.text)), 'a hamlet is not nagged about water');
  tick(w);
  assert.equal(w.rng, first);
  assert.equal(w.level[mid], 1);
  assert.ok(applyTool(w, T.watertower, 31, 33));
  tick(w);
  assert.deepEqual([w.level[low], w.level[mid]], [1, 2]);
  assert.equal(w.waterDemand, ECON.waterUse[2]);
  w.rng = first;
  tick(w);
  assert.equal(w.rng, first);
  assert.equal(w.level[mid], 2);
});

test('large neighborhoods warn about the missing landmark and police, once per topic', () => {
  const w = meadow();
  for (let y = 20; y < 34; y++) for (let x = 20; x < 34; x++) {
    w.kind[idx(x, y)] = KIND.RES;
    w.level[idx(x, y)] = MAX_LEVEL;
  }
  recompute(w);
  const events = tick(w);
  assert.ok(events.some((e) => /homes.*stadium/i.test(e.text)));
  assert.ok(events.some((e) => e.text.includes('police stations (O)')));
  assert.ok(events.some((e) => e.text.includes('water pump')));
  assert.ok(!tick(w).some((e) => /stadium|police|water pump/.test(e.text)));
});

test('pollution falls off with distance; parks, water and forest raise land value', () => {
  const w = meadow();
  applyTool(w, T.coal, 20, 20);
  const p = (x) => w.pollution[idx(x, 20)];
  assert.ok(p(21) > p(23) && p(23) > p(25) && p(25) > 0);
  assert.equal(p(40), 0);
  const plain = w.landValue[idx(50, 50)];
  assert.ok(w.landValue[idx(21, 20)] < plain, 'pollution lowers land value');
  applyTool(w, T.park, 50, 51);
  assert.ok(w.landValue[idx(50, 50)] > plain, 'parks raise it');

  const wild = createWorld(1, CORE);
  const near = (terrain) => {
    const [x, y] = findTerrain(wild, terrain);
    return wild.landValue[idx(x, y)];
  };
  assert.ok(near(TERRAIN.WATER) > wild.landValue[idx(32, 32)]);
  assert.ok(near(TERRAIN.FOREST) > wild.landValue[idx(32, 32)]);
});

test('tax is clamped and trades demand and happiness for income', () => {
  const w = createWorld(1, CORE);
  setTax(w, 99);
  assert.deepEqual(w.taxes, { r: ECON.maxTax, c: ECON.maxTax, i: ECON.maxTax });
  const high = { ...w.demand, happy: w.happiness };
  setTax(w, -3);
  assert.deepEqual(w.taxes, { r: ECON.minTax, c: ECON.minTax, i: ECON.minTax });
  assert.ok(w.demand.r > high.r && w.demand.i > high.i && w.happiness > high.happy);
  setTax(w, NaN);
  assert.deepEqual(w.taxes, { r: ECON.minTax, c: ECON.minTax, i: ECON.minTax });
});

test('dateOf is 1-based', () => {
  assert.deepEqual(dateOf({ day: 0 }), { year: 1, month: 1, day: 1 });
  assert.deepEqual(dateOf({ day: 29 }), { year: 1, month: 1, day: 30 });
  assert.deepEqual(dateOf({ day: 360 + 31 }), { year: 2, month: 2, day: 2 });
});

test('a road network with no residents loses money', () => {
  const w = createWorld(1, CORE);
  fill(w, T.road, 24, 24, 40, 24);
  fill(w, T.road, 24, 25, 24, 40);
  const start = w.money;
  for (let d = 0; d < 60; d++) tick(w);
  assert.equal(w.income, 0);
  assert.ok(w.expenses > 0 && w.money < start);
});

test('warnings are throttled and money can run dry', () => {
  const w = createWorld(1, CORE);
  fill(w, T.road, 24, 32, 40, 32);
  fill(w, T.res, 24, 31, 40, 31);
  const events = [];
  for (let d = 0; d < 90; d++) events.push(...tick(w));
  const power = events.filter((e) => e.type === 'warning' && /power/i.test(e.text));
  assert.ok(power.length >= 1 && power.length <= 3, `expected 1-3 power warnings in 90 days, got ${power.length}`);

  w.money = 5;
  events.length = 0;
  for (let d = 0; d < 90; d++) events.push(...tick(w));
  assert.ok(w.money < 0, 'upkeep can push money below zero');
  assert.equal(canPlace(w, T.road, 30, 40).reason, 'not enough money');
  const money = events.filter((e) => e.type === 'warning' && /deficit|treasury/i.test(e.text));
  assert.ok(money.length >= 1 && money.length <= 3, `expected 1-3 money warnings, got ${money.length}`);
});

test('save round-trips exactly and the loaded world continues identically', () => {
  const w = createWorld(7, CORE);
  buildTown(w);
  setTax(w, 11);
  for (let d = 0; d < 150; d++) playDay(w);
  const text = serialize(w);
  assert.equal(typeof text, 'string');
  assert.equal(JSON.parse(text).v, 3);
  const loaded = deserialize(text);
  assert.deepEqual(loaded, w);
  for (let d = 0; d < 150; d++) {
    playDay(w);
    playDay(loaded);
  }
  assert.ok(w.population > 0);
  assert.deepEqual(loaded, w);
});

test('determinism: same seed and actions give identical worlds after 200 ticks', () => {
  const a = createWorld(3, CORE), b = createWorld(3, CORE), other = createWorld(4, CORE);
  for (const w of [a, b, other]) buildTown(w);
  for (let d = 0; d < 200; d++) for (const w of [a, b, other]) playDay(w);
  assert.deepEqual(a, b);
  assert.equal(serialize(a), serialize(b));
  assert.notEqual(serialize(a), serialize(other));
});

test('deserialize rejects corrupt or hostile saves', () => {
  const w = createWorld(2, CORE);
  buildTown(w);
  const good = JSON.parse(serialize(w));
  const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const broken = {
    'not json': 'city!',
    'empty object': '{}',
    'json null': 'null',
    'an array': '[1,2,3]',
    'future version': JSON.stringify({ ...good, v: 99 }),
    'other map size': JSON.stringify({ ...good, size: 128 }),
    'missing array': JSON.stringify({ ...good, kind: undefined }),
    'short array': JSON.stringify({ ...good, kind: b64(new Uint8Array(100)) }),
    'long array': JSON.stringify({ ...good, level: b64(new Uint8Array(N + 1)) }),
    'not base64': JSON.stringify({ ...good, terrain: '***' }),
    'array is a number': JSON.stringify({ ...good, variant: 7 }),
    'unknown kind': JSON.stringify({ ...good, kind: b64(new Uint8Array(N).fill(200)) }),
    'unknown terrain': JSON.stringify({ ...good, terrain: b64(new Uint8Array(N).fill(9)) }),
    'level on empty land': JSON.stringify({ ...good, kind: b64(new Uint8Array(N)), level: b64(new Uint8Array(N).fill(2)) }),
    'homes on water': JSON.stringify({ ...good, terrain: b64(new Uint8Array(N).fill(TERRAIN.WATER)) }),
    'money is null': JSON.stringify({ ...good, money: null }),
    'money is a string': JSON.stringify({ ...good, money: '1e9' }),
    'tax out of range': JSON.stringify({ ...good, taxes: { ...good.taxes, c: 500 } }),
    'negative day': JSON.stringify({ ...good, day: -1 }),
    'rng not uint32': JSON.stringify({ ...good, rng: 2 ** 40 }),
    'milestone out of range': JSON.stringify({ ...good, milestone: MILESTONES.length + 1 }),
    'missing alerts': JSON.stringify({ ...good, alerts: undefined }),
    truncated: serialize(w).slice(0, 5000),
  };
  for (const [name, text] of Object.entries(broken)) assert.throws(() => deserialize(text), Error, name);
  for (const value of [undefined, null, 42, {}]) assert.throws(() => deserialize(value), Error);
  assert.doesNotThrow(() => deserialize(JSON.stringify(good)));
});

test('a reasonable player grows a healthy small town over 600 days', () => {
  const w = createWorld(1, CORE);
  buildTown(w);
  assert.ok(w.money > 0, 'the opening is affordable');
  const events = [];
  let lowest = w.money;
  const started = performance.now();
  for (let d = 0; d < 600; d++) {
    events.push(...playDay(w));
    lowest = Math.min(lowest, w.money);
    if (d === 10) assert.ok(w.population > 0, 'first buildings within ~10 days');
  }
  const perTick = (performance.now() - started) / 600;
  assert.ok(w.population > MILESTONES[0].pop, `population ${w.population} passed the first milestone`);
  assert.ok(w.milestone >= 1);
  assert.match(events.find((e) => e.type === 'milestone').text, new RegExp(MILESTONES[0].name));
  assert.ok(events.every((e) => ['milestone', 'warning', 'info'].includes(e.type) && typeof e.text === 'string' && e.text));
  assert.ok(lowest > 0, `money never ran out (lowest ${lowest})`);
  assert.ok(w.income > w.expenses, `daily surplus at default tax (+${w.income} -${w.expenses})`);
  assert.ok(w.income - w.expenses < w.income, 'but upkeep still costs something');
  assert.ok(w.jobs > 0 && w.happiness > 40 && w.happiness <= 100);
  assert.equal(dateOf(w).year, 2);

  for (const key of ['money', 'day', 'population', 'jobs', 'happiness', 'powerSupply', 'powerDemand', 'waterSupply', 'waterDemand', 'income', 'expenses', 'rng', 'rev'])
    assert.ok(Number.isFinite(w[key]), `${key} is ${w[key]}`);
  for (const key of ['r', 'c', 'i']) {
    assert.equal(w.taxes[key], ECON.defaultTax);
    assert.ok(w.demand[key] >= -1 && w.demand[key] <= 1, `demand.${key} is ${w.demand[key]}`);
  }
  assert.ok(w.level.every((l, i) => l <= MAX_LEVEL && (l === 0 || w.kind[i] >= KIND.RES)));
  assert.ok(perTick < 2, `a tick takes well under 2 ms (took ${perTick.toFixed(3)} ms)`);
});

test('a coal-first opening dips into debt but is not locked there', () => {
  // The opening a first-time player builds: roads, zones, then one coal plant and a turbine with most of the money.
  const w = createWorld(1, CORE);
  fill(w, T.road, 24, 32, 40, 32);
  fill(w, T.road, 32, 26, 32, 38);
  fill(w, T.road, 28, 26, 28, 38);
  fill(w, T.res, 24, 30, 31, 31);
  fill(w, T.res, 33, 28, 39, 31);
  fill(w, T.res, 24, 33, 27, 34);
  fill(w, T.com, 29, 33, 31, 34);
  fill(w, T.ind, 37, 33, 40, 35);
  assert.ok(applyTool(w, T.coal, 41, 32) && applyTool(w, T.wind, 32, 25), 'the opening is affordable');
  let lowest = w.money, daysBroke = 0;
  for (let d = 0; d < 400; d++) {
    const first = !w.milestone;
    tick(w);
    if (first && w.milestone) assert.ok(applyTool(w, T.watertower, 33, 33), 'the first bonus pays for water');
    lowest = Math.min(lowest, w.money);
    if (w.money < 0) daysBroke++;
  }
  assert.ok(lowest > -500, `debt stays shallow (lowest ${lowest})`);
  assert.ok(daysBroke < 60, `building is not blocked for long (${daysBroke} days below zero)`);
});

// A grown town with an outbreak under way. `towers` rings it with watchtowers first.
function besieged(towers) {
  const w = createWorld(1, CORE);
  buildTown(w);
  for (let d = 0; d < 150; d++) playDay(w);
  w.money = 1e6;
  if (towers) {
    for (let x = 22; x <= 46; x += 4) for (const y of [28, 36]) assert.ok(applyTool(w, T.tower, x, y), `tower at ${x},${y}`);
    for (const x of [21, 46]) assert.ok(applyTool(w, T.tower, x, 32));
  }
  assert.equal(startOutbreak(w), true);
  assert.equal(startOutbreak(w), false, 'one outbreak at a time');
  return w;
}

test('zombies: an undefended town gets eaten', () => {
  const w = besieged(false), before = w.population, events = [];
  let lowest = before, most = 0;
  for (let d = 0; d < 120; d++) {
    events.push(...playDay(w));
    lowest = Math.min(lowest, w.population);
    most = Math.max(most, w.zombies.length);
    for (const z of w.zombies) assert.notEqual(w.terrain[idx(z.x, z.y)] === TERRAIN.WATER && w.kind[idx(z.x, z.y)] !== KIND.ROAD, true, 'zombies cannot swim');
  }
  assert.equal(events.filter((e) => /^Wave/.test(e.text)).length, ZOMBIE.waves.length);
  assert.ok(most > ZOMBIE.waves[0], `the horde grew to ${most}`);
  assert.ok(lowest < before * 0.7, `population fell from ${before} to ${lowest}`);
  assert.ok(w.horde, 'without towers the outbreak never ends');
});

test('zombies: a ring of watchtowers wins and pays the reward', () => {
  const w = besieged(true), events = [];
  const money = w.money;
  for (let d = 0; d < 200 && w.horde; d++) events.push(...tick(w));
  assert.equal(w.horde, null, `outbreak over (${w.zombies.length} zombies left)`);
  assert.deepEqual(w.zombies, []);
  assert.ok(events.some((e) => e.type === 'milestone' && /outbreak is over/.test(e.text)));
  assert.ok(w.money > money, 'the reward outweighs tower upkeep');
});

test('zombies: an outbreak survives save and load, and bad zombie data is rejected', () => {
  const w = besieged(false);
  for (let d = 0; d < 20; d++) tick(w);
  assert.ok(w.zombies.length > 0);
  const loaded = deserialize(serialize(w));
  assert.deepEqual(loaded, w);
  for (let d = 0; d < 40; d++) tick(w), tick(loaded);
  assert.deepEqual(loaded, w);

  const good = JSON.parse(serialize(w));
  for (const zombies of [7, [null], [{ id: 1, x: SIZE, y: 0 }], [{ id: 1, x: 0.5, y: 0 }], Array(ZOMBIE.max + 1).fill({ id: 1, x: 0, y: 0 })])
    assert.throws(() => deserialize(JSON.stringify({ ...good, zombies })), /zombies/);
  for (const horde of [5, { wave: 99, next: 0, id: 1 }, { wave: 0, next: -1, id: 1 }])
    assert.throws(() => deserialize(JSON.stringify({ ...good, horde })), /horde/);
  const { horde, zombies, ...old } = good; // a save from before zombies existed
  const plain = deserialize(JSON.stringify(old));
  assert.deepEqual([plain.horde, plain.zombies], [null, []]);
});

test('highway: always there, cannot be removed, and linking a road to it boosts demand', () => {
  const w = meadow();
  const hwy = [...w.kind.keys()].filter((i) => w.kind[i] === KIND.HIGHWAY);
  assert.equal(hwy.length, SIZE, 'one straight line across the map');
  const [hx, hy] = [hwy[0] % SIZE, Math.floor(hwy[0] / SIZE)];
  assert.equal(canPlace(w, T.bulldoze, hx, hy).ok, false);
  assert.equal(canPlace(w, T.road, hx, hy).reason, 'end the road beside the highway to join it');

  // a homes block with a street running out towards the highway, one tile short of it
  const vertical = w.kind[idx(hx, hy + 1)] === KIND.HIGHWAY;
  const out = hx === 4 || hy === 4 ? 1 : -1; // inland from the highway
  const at = (k, j) => (vertical ? [hx + out * k, j] : [j, hy + out * k]);
  for (let k = 2; k <= 12; k++) applyTool(w, T.road, ...at(k, 32));
  for (let k = 8; k <= 12; k++) applyTool(w, T.res, ...at(k, 33));
  const before = { ...w.demand };
  assert.equal(w.linked, false);
  applyTool(w, T.road, ...at(1, 32));
  assert.equal(w.linked, true);
  assert.equal(canPlace(w, T.road, hx, hy).reason, 'your roads already join the highway');
  assert.ok(w.demand.c > before.c && w.demand.i > before.i, 'trade raises shop and industry demand');

  // a save made before the highway existed gets it back on load
  const old = JSON.parse(serialize(w));
  const kinds = Uint8Array.from(atob(old.kind), (ch) => ch.charCodeAt(0)).map((k) => (k === KIND.HIGHWAY ? 0 : k));
  old.kind = btoa(String.fromCharCode(...kinds));
  const loaded = deserialize(JSON.stringify(old));
  assert.deepEqual(loaded.kind, w.kind);
  assert.equal(loaded.linked, true);
});
