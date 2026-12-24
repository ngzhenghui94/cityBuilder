import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { applyTool, createWorld } from '../src/sim/world.js';
import { addLine } from '../src/sim/transport.js';
import { tick } from '../src/sim/sim.js';
import { updateWishes } from '../src/sim/wishes.js';
import { deserialize, serialize } from '../src/sim/save.js';

const CORE = [0, 0]; // puts the always-open centre at (32, 32), whatever the map size

test('old towns earn only new improvements, never repeat a payout after demolition or reload', () => {
  const w = createWorld(1, CORE);
  applyTool(w, T.road, 32, 32);
  applyTool(w, T.wind, 32, 31);
  const town = deserialize(serialize(w));
  assert.deepEqual(updateWishes(town).earned, []);
  applyTool(town, T.wind, 33, 33); // diagonals do not count
  assert.deepEqual(updateWishes(town).earned, []);
  applyTool(town, T.road, 33, 32);
  const before = town.money;
  const { earned } = updateWishes(town);
  assert.deepEqual(earned.map((wish) => wish.id), ['wind']);
  assert.equal(town.money, before + earned[0].bonus);
  const saved = serialize(town);
  const loaded = deserialize(saved);
  applyTool(loaded, T.bulldoze, 33, 33);
  updateWishes(loaded);
  applyTool(loaded, T.wind, 33, 33);
  assert.deepEqual(updateWishes(loaded).earned, []);
  assert.equal(loaded.money, town.money - T.bulldoze.cost - T.wind.cost);
  for (const targets of [[], null, [1, 2, 3, -1, 0, 0], ['1', 2, 3, 4, 5, 6]]) {
    assert.throws(() => deserialize(JSON.stringify({ ...JSON.parse(saved), targets })), /wish targets/);
  }
});

test('out-of-order wishes survive a partial save and a growing neighbourhood finishes the festival', () => {
  let w = createWorld(8, CORE);
  updateWishes(w);
  for (let x = 27; x <= 36; x++) {
    applyTool(w, T.road, x, 32);
    applyTool(w, T.res, x, 31);
    applyTool(w, T.res, x, 30);
    applyTool(w, T.ind, x, 33);
  }
  applyTool(w, T.park, 28, 29);
  for (let x = 27; x < 33; x++) applyTool(w, T.avenue, x, 32);
  assert.deepEqual(updateWishes(w).earned.map((v) => v.id), ['avenue']);
  w = deserialize(serialize(w));
  applyTool(w, T.park, 33, 29);
  addLine(w, 'bus', [idx(27, 32), idx(36, 32)]);
  assert.deepEqual(updateWishes(w).earned.map((v) => v.id), ['park']);
  addLine(w, 'bus', [idx(27, 32), idx(32, 32), idx(36, 32)]);
  applyTool(w, T.wind, 26, 32);
  applyTool(w, T.coal, 37, 32);
  assert.ok(applyTool(w, T.watertower, 29, 29));
  assert.deepEqual(updateWishes(w).earned.map((v) => v.id), ['wind', 'bus']);
  for (let i = 0; i < 250; i++) tick(w);
  assert.deepEqual(updateWishes(w).earned.map((v) => v.id), ['com', 'res']);
  assert.deepEqual(updateWishes(deserialize(serialize(w))).earned, []);
});
