import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SIZE, OLD_SIZE, N, idx, KIND, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { createWorld, oldOrigin, applyTool } from '../src/sim/world.js';
import { addLine } from '../src/sim/transport.js';
import { tick } from '../src/sim/sim.js';
import { serialize, deserialize, isSmallSave } from '../src/sim/save.js';

const ARRAYS = ['terrain', 'kind', 'level', 'density', 'variant'];
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

// The save the old game would have written for the part of `w` that covers the old map.
function oldSave(w) {
  const [ox, oy] = oldOrigin(w.seed), data = JSON.parse(serialize(w));
  const tile = (i) => ((i / SIZE) | 0) * OLD_SIZE - oy * OLD_SIZE + (i % SIZE) - ox;
  for (const key of ARRAYS) data[key] = b64(Uint8Array.from({ length: OLD_SIZE ** 2 }, (_, i) => w[key][idx((i % OLD_SIZE) + ox, ((i / OLD_SIZE) | 0) + oy)]));
  for (const l of data.lines) l.stops = l.stops.map(tile);
  for (const f of data.fires) f.i = tile(f.i);
  for (const z of data.zombies) (z.x -= ox), (z.y -= oy);
  if (data.storm) (data.storm.x -= ox), (data.storm.y -= oy), (data.storm.tx -= ox), (data.storm.ty -= oy);
  return { ...data, size: OLD_SIZE };
}

test('a seed keeps the land the 64-tile map gave it, and the highway stays by the edge', () => {
  // Hashes of the terrain the 64-tile game made for these seeds.
  const land = ['705e014d5fce73cc', '252a79c3e3453fd0', '9014b8b0c4603c0e', '9f3137e401907e15', 'c8d2ce60b3d5c45c'];
  for (const [k, expected] of land.entries()) {
    const [ox, oy] = oldOrigin(k + 1), w = createWorld(k + 1, [ox, oy]);
    const core = Uint8Array.from({ length: OLD_SIZE ** 2 }, (_, i) => w.terrain[idx((i % OLD_SIZE) + ox, ((i / OLD_SIZE) | 0) + oy)]);
    assert.equal(createHash('sha256').update(core).digest('hex').slice(0, 16), expected, `seed ${k + 1}`);
    assert.equal(w.kind.filter((v) => v === KIND.HIGHWAY).length, SIZE);
  }
});

test('a city from the old map opens with everything in place, plays on and saves at the new size', () => {
  for (const seed of [1, 3, 5]) {
    const origin = oldOrigin(seed), [cx, cy] = origin.map((o) => o + 32), w = createWorld(seed, origin);
    w.money = 1e5;
    for (let x = cx - 5; x <= cx + 4; x++) applyTool(w, T.road, x, cy);
    for (let x = cx - 5; x <= cx + 4; x++) applyTool(w, x < cx ? T.res : T.ind, x, cy - 1);
    assert.ok(applyTool(w, T.wind, cx + 5, cy) && applyTool(w, T.solar, cx, cy + 1));
    assert.ok(addLine(w, 'bus', [idx(cx - 5, cy), idx(cx + 4, cy)]).ok);
    for (let d = 0; d < 60; d++) tick(w);
    w.fires = [{ i: idx(cx - 1, cy - 1), left: 9 }];
    w.storm = { id: 'crab', x: cx, y: cy + 5, tx: cx, ty: cy, left: 7, health: 8, lost: 2, prize: 0 };
    w.horde = { wave: 1, next: 99, id: 2 };
    w.zombies = [{ id: 1, x: cx + 3, y: cy + 4 }];
    const text = JSON.stringify(oldSave(w)), loaded = deserialize(text);
    assert.ok(isSmallSave(text) && !isSmallSave(serialize(loaded)));
    for (const key of ['kind', 'level', 'density', 'terrain', 'lines', 'fires', 'storm', 'zombies', 'population', 'money']) assert.deepEqual(loaded[key], w[key], key);
    const again = deserialize(serialize(loaded));
    for (let d = 0; d < 20; d++) assert.deepEqual(tick(again), tick(loaded));
    assert.equal(serialize(again), serialize(loaded));
  }
});

test('an old save cannot point outside its own map', () => {
  const good = oldSave(createWorld(1, oldOrigin(1))), max = OLD_SIZE ** 2;
  assert.doesNotThrow(() => deserialize(JSON.stringify(good)));
  const crab = { id: 'crab', x: 1, y: 1, tx: 1, ty: 1, left: 7, health: 8, lost: 0, prize: 0 };
  const cases = [
    { fires: [{ i: max, left: 1 }] }, { fires: [{ i: -1, left: 1 }] }, { fires: [{ left: 1 }] }, { fires: 7 }, { fires: [null] },
    { storm: { ...crab, x: OLD_SIZE } }, { storm: { ...crab, ty: 0.5 } }, { storm: 'crab' },
    { horde: { wave: 1, next: 9, id: 2 }, zombies: [{ id: 1, x: OLD_SIZE, y: 0 }] }, { zombies: 'x' },
    { nextLine: 2, lines: [{ id: 1, mode: 'bus', stops: [max, 0], vehicles: 1, color: 0 }] }, { lines: [{ id: 1, stops: 3 }] },
    { terrain: b64(new Uint8Array(N)) }, { size: 128 },
  ];
  for (const patch of cases) assert.throws(() => deserialize(JSON.stringify({ ...good, ...patch })), /Save file/, JSON.stringify(patch).slice(0, 80));
});
