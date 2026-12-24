import test from 'node:test';
import assert from 'node:assert/strict';
import { N, idx, TERRAIN, KIND, SERVICE, DISASTER, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { createWorld, recompute, applyTool } from '../src/sim/world.js';
import { DISASTERS, startDisaster, disasterTick } from '../src/sim/disasters.js';
import { serialize, deserialize } from '../src/sim/save.js';

function town(radius = 2) {
  const w = createWorld(1);
  w.disasters.random = false;
  w.terrain.fill(TERRAIN.GRASS);
  w.terrain[idx(32, 22)] = TERRAIN.WATER;
  for (let y = 32 - radius; y <= 32 + radius; y++) {
    for (let x = 32 - radius; x <= 32 + radius; x++) {
      const i = idx(x, y);
      w.kind[i] = KIND.RES;
      w.level[i] = 1;
    }
  }
  recompute(w);
  return w;
}

function days(w, n) {
  const events = [];
  for (let day = 0; day < n; day++) {
    disasterTick(w, events);
    w.day++;
  }
  return events;
}

test('fire crews save a block on the last day before the same fire destroys an uncovered home', () => {
  for (const covered of [true, false]) {
    const w = town(), i = idx(32, 32);
    if (covered) {
      applyTool(w, T.fire, 29, 32);
      applyTool(w, T.road, 28, 32);
      applyTool(w, T.wind, 27, 32);
      assert.ok(w.services[i] & SERVICE[KIND.FIRE].bit);
    }
    w.fires.push({ i, left: 1 });
    w.rng = 8; // first roll falls between the two extinction chances
    const before = w.population;
    days(w, 1);
    if (covered) {
      assert.equal(w.population, before);
      assert.deepEqual(w.fires, []);
    } else {
      assert.equal(w.level[i], 0);
      assert.ok(w.population < before);
    }
  }
});

test('spread lights one adjacent forest without a second alarm or losing a burn day', () => {
  const w = town(0), tree = idx(32, 31);
  w.terrain[tree] = TERRAIN.FOREST;
  const start = startDisaster(w, 'fire');
  assert.equal(start.events[0].at, idx(32, 32));
  w.rng = 1;
  assert.deepEqual(days(w, 1), []);
  assert.deepEqual(w.fires, [{ i: idx(32, 32), left: DISASTER.burnDays - 1 }, { i: tree, left: DISASTER.burnDays }]);
});

test('a road stops a fire and a burning forest returns to grass', () => {
  const w = town(0), forest = idx(32, 30);
  w.kind[idx(32, 31)] = KIND.ROAD;
  w.terrain[forest] = TERRAIN.FOREST;
  w.fires.push({ i: forest, left: 1 });
  w.rng = 1;
  const events = days(w, 1);
  assert.equal(w.terrain[forest], TERRAIN.GRASS);
  assert.equal(w.kind[idx(32, 31)], KIND.ROAD);
  assert.equal(w.level[idx(32, 32)], 1);
  assert.deepEqual(w.fires, []);
  assert.deepEqual(events, []);
});

test('bulldozing a firebreak puts out the fire on it, even while paused', () => {
  const w = town(), home = idx(32, 32), tree = idx(20, 20);
  w.terrain[tree] = TERRAIN.FOREST;
  w.fires.push({ i: home, left: 5 }, { i: tree, left: 5 }, { i: home + 1, left: 5 });
  assert.ok(applyTool(w, T.bulldoze, 32, 32) && applyTool(w, T.bulldoze, 20, 20));
  assert.deepEqual(w.fires, [{ i: home + 1, left: 5 }]);
  assert.ok(applyTool(w, T.park, 32, 32));
  assert.ok(!w.fires.some((f) => f.i === home), 'the new park is not on fire');
});

for (const { id } of DISASTERS) {
  test(`${id} runs to completion and leaves a loadable city`, () => {
    const w = town(), start = startDisaster(w, id);
    assert.equal(start.ok, true, start.reason);
    assert.ok(start.events.some((e) => e.at >= 0 && e.at < N));
    if (id === 'quake') assert.ok(start.events.some((e) => e.shake));
    if (id === 'tornado' || id === 'crab') assert.equal(w.storm.id, id);
    if (id === 'fire') assert.equal(w.fires.length, 1);
    const events = days(w, 150);
    assert.equal(w.storm, null);
    assert.deepEqual(w.fires, []);
    if (id === 'tornado' || id === 'crab') assert.ok(events.some((e) => /\d+ buildings? lost/.test(e.text) && e.at >= 0));
    const loaded = deserialize(serialize(w));
    assert.deepEqual(loaded.kind, w.kind);
    assert.deepEqual(loaded.level, w.level);
    assert.equal(loaded.population, w.population);
  });
}

for (const prize of [0, DISASTER.crabReward]) test(`towers drive a crab away from the nearest water for a $${prize} prize`, () => {
  const w = town(0), at = idx(32, 30);
  w.terrain[at] = TERRAIN.WATER;
  for (let y = 29; y <= 33; y++)
    for (let x = 30; x <= 34; x++) if (idx(x, y) !== at) w.kind[idx(x, y)] = KIND.TOWER;
  w.kind[idx(32, 32)] = KIND.COAL;
  w.level[idx(32, 32)] = 0;
  recompute(w);
  const money = w.money, start = startDisaster(w, 'crab');
  assert.equal(start.events[0].at, at);
  assert.equal(idx(w.storm.tx, w.storm.ty), idx(32, 32));
  assert.equal(w.storm.prize, 0, 'calling a crab from the menu must not earn money');
  w.storm.prize = prize;
  const events = days(w, 45);
  assert.equal(w.storm, null);
  assert.equal(w.money, money + prize);
  assert.equal(events.filter((e) => e.type === 'milestone').length, 1);
  assert.equal(w.kind[idx(32, 32)], KIND.COAL);
});

test('a burning reactor wrecks the whole plant once and lights only nearby flammable tiles', () => {
  const w = town(-1), plant = idx(32, 32), edge = idx(37, 32), outside = idx(38, 32);
  w.money = 20000;
  w.milestone = 4;
  assert.ok(applyTool(w, T.nuclear, 32, 32));
  w.terrain[edge] = w.terrain[outside] = TERRAIN.FOREST;
  w.kind[idx(34, 32)] = KIND.WATERTOWER;
  w.fires.push({ i: plant, left: 1 }, { i: plant + 1, left: 3 });
  w.rng = 1;
  const rev = w.rev, events = days(w, 1);
  assert.equal(w.rev, rev + 1);
  assert.equal(w.powerSupply, 0);
  assert.equal(w.kind.filter((k) => k === KIND.RUBBLE).length, 9);
  assert.equal(events.filter((e) => /meltdown/.test(e.text)).length, 1);
  assert.deepEqual(w.fires, [{ i: edge, left: DISASTER.burnDays }]);
});

test('accidents respect the quiet period, the switch, alarms and fire coverage', () => {
  const w = town(-1);
  for (let x = 22; x < 44; x++) for (let y = 22; y < 44; y++) w.kind[idx(x, y)] = KIND.COAL;
  recompute(w);
  // This roll clears the unprotected hazard but not half of it.
  const roll = () => {
    w.rng = 35;
    return days(w, 1);
  };
  w.day = w.disasters.safe - 1;
  w.disasters.random = true;
  assert.deepEqual(roll(), []);
  w.disasters.random = false;
  assert.deepEqual(roll(), []);
  w.disasters.random = true;
  w.council.policies.push('alarms');
  assert.deepEqual(roll(), []);
  w.council.policies.length = 0;
  w.services.fill(SERVICE[KIND.FIRE].bit);
  assert.deepEqual(roll(), []);
  w.services.fill(0);
  assert.equal(roll().length, 1);
  assert.equal(w.kind[w.fires[0].i], KIND.COAL);
});

test('saving mid-storm with a fire preserves the path, losses, events and random stream', () => {
  for (const id of ['tornado', 'crab']) {
    const w = town(5);
    startDisaster(w, id);
    days(w, 6);
    w.fires.push({ i: idx(32, 32), left: 3 });
    const loaded = deserialize(serialize(w));
    assert.deepEqual(loaded.storm, w.storm);
    assert.deepEqual(loaded.fires, w.fires);
    assert.deepEqual(days(loaded, 45), days(w, 45));
    assert.equal(serialize(loaded), serialize(w));
  }
});

test('starts refuse an empty city, a dry map, an unknown disaster or a second storm', () => {
  const w = town(-1);
  function refused(id) {
    const before = serialize(w), result = startDisaster(w, id);
    assert.equal(result.ok, false);
    assert.ok(result.reason);
    assert.deepEqual(result.events, []);
    assert.equal(serialize(w), before);
  }
  for (const { id } of DISASTERS) refused(id);
  w.kind[idx(32, 32)] = KIND.WIND;
  w.terrain.fill(TERRAIN.GRASS);
  refused('crab');
  refused('flood');
  assert.ok(startDisaster(w, 'tornado').ok);
  for (const { id } of DISASTERS) refused(id);
});
