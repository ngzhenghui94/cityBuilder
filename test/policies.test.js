import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, TERRAIN, KIND, TOOL_BY_ID as T, MODES } from '../src/sim/constants.js';
import { createWorld, applyTool, recompute, setTax } from '../src/sim/world.js';
import { addLine, setVehicles } from '../src/sim/transport.js';
import { budget, refreshTransport, setPolicy, tick } from '../src/sim/sim.js';
import { POLICIES, policySlots } from '../src/sim/policies.js';
import { serialize, deserialize } from '../src/sim/save.js';

// Five apartment blocks, a shop and two factories: 120 residents, 62 jobs, 44 in industry.
function town() {
  const w = createWorld(1);
  w.terrain.fill(TERRAIN.GRASS);
  function put(x, y, kind, level = 0) {
    w.kind[idx(x, y)] = kind;
    w.level[idx(x, y)] = level;
  }
  for (let x = 20; x <= 40; x++) put(x, 32, KIND.ROAD);
  for (let x = 21; x <= 25; x++) put(x, 31, KIND.RES, 3);
  put(23, 33, KIND.SCHOOL);
  put(24, 33, KIND.CLINIC);
  put(25, 33, KIND.COM, 3);
  put(32, 33, KIND.COAL);
  put(39, 31, KIND.IND, 3);
  put(40, 31, KIND.IND, 3);
  for (let x = 24; x < 39; x++) put(x, 34, KIND.RAIL);
  put(23, 34, KIND.STATION);
  put(39, 34, KIND.STATION);
  w.milestone = 1; // the first population bonus was already paid
  recompute(w);
  refreshTransport(w);
  return w;
}

function routes(w) {
  assert.ok(addLine(w, 'train', [idx(23, 34), idx(39, 34)]).ok);
  assert.ok(addLine(w, 'bus', [idx(23, 32), idx(39, 32)]).ok);
}

test('grants immediately raise only the intended demand and charge for residents or jobs', () => {
  const w = town(), { r, c, i } = w.demand;
  const base = budget(w);
  assert.ok(setPolicy(w, 'housing', true).ok);
  assert.deepEqual(w.demand, { r: r + 0.2, c, i });
  assert.equal(budget(w).policies, 1.2);
  setPolicy(w, 'housing', false);
  assert.ok(setPolicy(w, 'enterprise', true).ok);
  assert.deepEqual(w.demand, { r, c: c + 0.2, i: i + 0.2 });
  assert.equal(budget(w).policies, 1.24);
  setPolicy(w, 'enterprise', false);
  assert.deepEqual(w.demand, { r, c, i });
  assert.deepEqual(budget(w), base);
});

test('even at maximum demand, grants grow eligible lots that miss the normal growth roll', () => {
  for (const [tool, key, policy] of [[T.res, 'r', 'housing'], [T.com, 'c', 'enterprise'], [T.ind, 'i', 'enterprise']]) {
    const w = town();
    applyTool(w, T.bulldoze, 25, 33);
    assert.ok(applyTool(w, T.watertower, 25, 33));
    assert.ok(applyTool(w, tool, 29, 31));
    setTax(w, 0);
    refreshTransport(w);
    assert.equal(w.demand[key], 1);
    w.rng = 0x92d4870d; // first roll is 4.86%, between the ordinary 4% and boosted 8%
    const funded = deserialize(serialize(w));
    setPolicy(funded, policy, true);
    tick(w);
    tick(funded);
    assert.equal(w.level[idx(29, 31)], 0);
    assert.equal(funded.level[idx(29, 31)], 1);
    assert.equal(funded.expenses, budget(funded).expenses, 'new residents and jobs count on growth day');
  }
});

test('filters cut pollution at both sources, improve land and bill only polluters', () => {
  const w = town(), coal = idx(32, 33), factory = idx(39, 31);
  const pollution = w.pollution.slice(), land = w.landValue[factory];
  assert.ok(setPolicy(w, 'cleanAir', true).ok);
  assert.equal(w.pollution[coal], 35);
  assert.equal(w.pollution[factory], Math.round(pollution[factory] / 2));
  assert.ok(w.landValue[factory] > land);
  assert.equal(budget(w).policies, 7.32);
  setPolicy(w, 'cleanAir', false);
  assert.deepEqual(w.pollution, pollution);
  assert.equal(w.landValue[factory], land);
  assert.equal(budget(w).policies, 0);
});

test('watch bills residents; smoke alarms also cover jobs', () => {
  const w = town(), crime = w.crimeRate;
  assert.ok(setPolicy(w, 'watch', true).ok);
  assert.ok(w.crimeRate < crime);
  assert.equal(budget(w).policies, 0.72);
  assert.ok(setPolicy(w, 'watch', false).ok);
  assert.equal(w.crimeRate, crime);
  assert.ok(setPolicy(w, 'alarms', true).ok);
  assert.equal(budget(w).policies, 0.73);
});

test('free transit shifts commuters onto lines immediately, waives every fare but not upkeep, and reverses', () => {
  const w = town();
  routes(w);
  const paid = budget(w), before = w.transport;
  assert.ok(w.lines.every((l) => l.fares > 0));
  assert.ok(setPolicy(w, 'freeTransit', true).ok);
  assert.ok(w.transport.riders > before.riders && w.transport.cars < before.cars);
  assert.ok(w.lines.every((l) => l.fares === 0 && l.riders <= l.capacity));
  const free = budget(w);
  assert.equal(free.fares, 0);
  assert.equal(free.income, paid.taxes);
  assert.equal(free.vehicles, paid.vehicles);
  assert.equal(free.policies, 0);
  tick(w);
  assert.equal(w.income, free.income);
  setPolicy(w, 'freeTransit', false);
  assert.deepEqual(w.transport, before);
  assert.deepEqual(budget(w), paid);
});

test('slots unlock at two and five wins, and changing policies cannot move money or time', () => {
  const w = town();
  tick(w);
  const ledger = () => [w.day, w.rng, w.money, w.income, w.expenses];
  const before = ledger();
  assert.equal(setPolicy(w, 'constructor', true).ok, false);
  assert.equal(setPolicy(w, 'housing', 'yes').ok, false);
  assert.ok(setPolicy(w, 'housing', true).ok);
  assert.ok(setPolicy(w, 'housing', true).ok);
  assert.equal(setPolicy(w, 'enterprise', true).ok, false);
  assert.deepEqual(w.council.policies, ['housing']);
  w.council.won = 2;
  assert.ok(setPolicy(w, 'enterprise', true).ok);
  assert.equal(setPolicy(w, 'cleanAir', true).ok, false);
  w.council.won = 5;
  assert.equal(policySlots(w), 3);
  assert.ok(setPolicy(w, 'cleanAir', true).ok);
  assert.equal(budget(w).policies, 9.76);
  assert.equal(setPolicy(w, 'freeTransit', true).ok, false);
  assert.ok(setPolicy(w, 'enterprise', false).ok);
  assert.ok(setPolicy(w, 'freeTransit', true).ok);
  assert.deepEqual(ledger(), before);
});

test('paused build, tax and fleet forecasts match the next unchanged day without touching yesterday', () => {
  const w = town();
  tick(w);
  const last = [w.income, w.expenses];
  assert.ok(applyTool(w, T.avenue, 30, 32));
  assert.equal(budget(w).upkeep, 31.35); // roads, avenue, rails, stations, coal, school and clinic
  setTax(w, 11);
  assert.equal(budget(w).taxes, 19.93); // land value above 100 raises home tax to 14.48, plus 1.58 and 3.87 for jobs
  routes(w);
  const initial = budget(w);
  assert.ok(setVehicles(w, w.lines[1].id, 2).ok);
  assert.ok(budget(w).fares > initial.fares);
  setPolicy(w, 'housing', true);
  const projection = budget(w), cash = w.money;
  assert.deepEqual([w.income, w.expenses], last);
  assert.equal(projection.vehicles, MODES.train.upkeep + 2 * MODES.bus.upkeep);
  assert.ok(projection.wear > 0);
  assert.equal(projection.expenses, Number((31.35 + projection.vehicles + projection.wear + 1.2).toFixed(2)));
  tick(w);
  assert.equal(w.income, projection.income);
  assert.equal(w.expenses, projection.expenses);
  assert.equal(Number((w.money - cash).toFixed(2)), projection.net);
});

test('active policies rebuild on load and the same city continues deterministically', () => {
  for (const { id } of POLICIES) {
    const w = town();
    routes(w);
    tick(w);
    applyTool(w, T.res, 29, 31);
    setPolicy(w, id, true);
    const loaded = deserialize(serialize(w));
    assert.deepEqual(loaded, w);
    for (let d = 0; d < 10; d++) tick(w), tick(loaded);
    assert.deepEqual(loaded, w);
    setPolicy(loaded, id, false);
    assert.equal(budget(loaded).policies, 0);
    assert.ok(loaded.transport.fares > 0);
  }
});
