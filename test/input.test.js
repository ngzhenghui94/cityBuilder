import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, idx, KIND, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { createWorld, applyTool, recompute } from '../src/sim/world.js';
import { lineTiles, rectTiles, dragTiles, serviceHint } from '../src/ui/input.js';

const keys = (tiles) => tiles.map((t) => `${t.x},${t.y}`);

test('lineTiles walks the longer axis first, then turns', () => {
  assert.deepEqual(keys(lineTiles(1, 1, 4, 3)), ['1,1', '2,1', '3,1', '4,1', '4,2', '4,3']);
  assert.deepEqual(keys(lineTiles(4, 3, 3, 0)), ['4,3', '4,2', '4,1', '4,0', '3,0']);
});

test('lineTiles: ties go horizontal first, a single tile is one tile', () => {
  assert.deepEqual(keys(lineTiles(0, 0, 2, 2)), ['0,0', '1,0', '2,0', '2,1', '2,2']);
  assert.deepEqual(keys(lineTiles(5, 5, 5, 5)), ['5,5']);
});

test('lineTiles never repeats a tile and has |dx| + |dy| + 1 tiles', () => {
  for (const [x0, y0, x1, y1] of [[0, 0, 7, 3], [7, 3, 0, 0], [2, 9, 2, 1], [6, 1, 1, 8], [3, 3, 9, 3]]) {
    const tiles = keys(lineTiles(x0, y0, x1, y1));
    assert.equal(tiles.length, Math.abs(x1 - x0) + Math.abs(y1 - y0) + 1);
    assert.equal(new Set(tiles).size, tiles.length);
    assert.equal(tiles[0], `${x0},${y0}`);
    assert.equal(tiles.at(-1), `${x1},${y1}`);
  }
});

test('rectTiles fills the rectangle whichever corners are given', () => {
  const expected = ['2,1', '3,1', '4,1', '2,2', '3,2', '4,2'];
  assert.deepEqual(keys(rectTiles(2, 1, 4, 2)), expected);
  assert.deepEqual(keys(rectTiles(4, 2, 2, 1)), expected);
  assert.deepEqual(keys(rectTiles(4, 1, 2, 2)), expected);
  assert.deepEqual(keys(rectTiles(3, 3, 3, 3)), ['3,3']);
});

test('dragTiles picks the shape from the drag mode', () => {
  const a = { x: 1, y: 1 };
  const b = { x: 3, y: 2 };
  assert.equal(dragTiles('line', a, b).length, 4);
  assert.equal(dragTiles('rect', a, b).length, 6);
  assert.deepEqual(dragTiles('single', a, b), [{ x: 3, y: 2 }]);
});

test('service previews predict coverage from a neighbouring grid before placement', () => {
  const w = createWorld();
  w.kind[idx(30, 29)] = KIND.RES;
  w.level[idx(30, 29)] = 2;
  applyTool(w, T.wind, 30, 30);
  assert.match(serviceHint(w, KIND.SCHOOL, { x: 31, y: 30 }), /needs road\)/);
  applyTool(w, T.road, 30, 31);
  for (const [tool, x, total] of [[T.school, 31, 'schoolResidents'], [T.clinic, 29, 'clinicResidents']]) {
    const hint = serviceHint(w, tool.kind, { x, y: 30 });
    assert.ok(applyTool(w, tool, x, 30));
    assert.equal(w[total], w.population);
    assert.ok(hint.endsWith(`+${w[total]} newly covered`), hint);
  }
});

test('service previews distinguish isolated sites, row edges and full grids', () => {
  const w = createWorld();
  const hint = () => serviceHint(w, KIND.CLINIC, { x: 0, y: 1 });
  w.kind[idx(SIZE - 1, 0)] = KIND.WIND;
  recompute(w);
  assert.match(hint(), /needs road and power/);
  w.kind[idx(0, 2)] = KIND.ROAD;
  recompute(w);
  assert.match(hint(), /needs power/);
  w.kind[idx(0, 3)] = KIND.WIND;
  w.kind[idx(1, 3)] = KIND.RES;
  w.kind[idx(2, 3)] = KIND.RES;
  w.level[idx(1, 3)] = 3;
  w.level[idx(2, 3)] = 2;
  recompute(w);
  assert.match(hint(), /if grid load allows/);
});
