import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, idx, KIND, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { createWorld, applyTool, recompute } from '../src/sim/world.js';
import { lineTiles, windingTiles, rectTiles, dragTiles, previewTiles, serviceHint } from '../src/ui/input.js';

const CORE = [0, 0]; // puts the always-open centre at (32, 32), whatever the map size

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

const bare = () => ({ kind: new Uint8Array(SIZE * SIZE), terrain: new Uint8Array(SIZE * SIZE) });

test('windingTiles joins both ends, bends, and never touches itself', () => {
  const w = bare();
  for (let a = 0; a < SIZE * SIZE; a += 397) for (let b = 0; b < SIZE * SIZE; b += 1511) {
    const from = { x: a % SIZE, y: Math.floor(a / SIZE) }, to = { x: b % SIZE, y: Math.floor(b / SIZE) };
    const tiles = windingTiles(w, from.x, from.y, to.x, to.y), at = new Map(tiles.map((t, k) => [idx(t.x, t.y), k]));
    assert.deepEqual([tiles[0], tiles.at(-1), at.size], [from, to, tiles.length]);
    for (const [k, t] of tiles.entries()) {
      assert.ok(t.x >= 0 && t.y >= 0 && t.x < SIZE && t.y < SIZE);
      let touching = 0;
      for (const [x, y] of [[t.x + 1, t.y], [t.x - 1, t.y], [t.x, t.y + 1], [t.x, t.y - 1]]) {
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || !at.has(idx(x, y))) continue;
        touching++;
        assert.equal(Math.abs(at.get(idx(x, y)) - k), 1);
      }
      assert.equal(touching, tiles.length === 1 ? 0 : k === 0 || k === tiles.length - 1 ? 1 : 2);
    }
  }
  assert.ok(new Set(windingTiles(w, 10, 20, 30, 20).map((t) => t.y)).size > 2, 'a straight drag still wanders');
});

test('windingTiles goes round a building and crosses other streets without merging into them', () => {
  const w = bare(), plain = windingTiles(w, 10, 20, 40, 20), mid = plain[15];
  w.kind[idx(mid.x, mid.y)] = KIND.PARK;
  assert.ok(windingTiles(w, 10, 20, 40, 20).every((t) => w.kind[idx(t.x, t.y)] === KIND.NONE));

  // slabs: 2 × 2 blocks of road
  const slabs = () => w.kind.reduce((n, k, i) => n + (i % SIZE < SIZE - 1 && [i, i + 1, i + SIZE, i + SIZE + 1].every((j) => w.kind[j] === KIND.ROAD)), 0);
  let merged = 0;
  for (let slant = -12; slant <= 12; slant += 2) for (let shift = 0; shift < 8; shift++) {
    w.kind.fill(KIND.NONE);
    for (const line of [[20, 40, 60, 40], [36 + shift - slant, 24, 36 + shift + slant, 56]]) {
      for (const t of windingTiles(w, ...line)) w.kind[idx(t.x, t.y)] = KIND.ROAD;
    }
    merged += slabs();
  }
  assert.ok(merged <= 3, `${merged} slabs in 104 crossings`); // a very slanted crossing may still leave one
});

test('dragTiles picks the shape from the drag mode', () => {
  const a = { x: 1, y: 1 };
  const b = { x: 3, y: 2 };
  assert.equal(dragTiles('line', a, b).length, 4);
  assert.equal(dragTiles('rect', a, b).length, 6);
  assert.deepEqual(dragTiles('single', a, b), [{ x: 3, y: 2 }]);
});

test('service previews predict coverage from a neighbouring grid before placement', () => {
  const w = createWorld(1, CORE);
  w.kind[idx(30, 29)] = KIND.RES;
  w.level[idx(30, 29)] = 2;
  applyTool(w, T.wind, 30, 30);
  assert.match(serviceHint(w, KIND.SCHOOL, { x: 31, y: 30 }), /needs road\)/);
  applyTool(w, T.road, 30, 31);
  for (const [tool, x, y] of [[T.school, 31, 30], [T.clinic, 29, 30], [T.police, 31, 31], [T.fire, 29, 31]]) {
    const hint = serviceHint(w, tool.kind, { x, y });
    assert.ok(applyTool(w, tool, x, y));
    const covered = w[`${tool.id}Residents`];
    assert.equal(covered, w.population);
    assert.ok(hint.endsWith(`+${covered} newly covered`), hint);
    assert.match(serviceHint(w, tool.kind, { x: 30, y: 32 }), /\+0 newly covered/);
  }
});

test('service previews follow each department’s funded reach', () => {
  const w = createWorld(1, CORE);
  const site = { x: 30, y: 30 };
  w.kind[idx(34, 30)] = w.kind[idx(36, 30)] = KIND.RES;
  w.level[idx(34, 30)] = w.level[idx(36, 30)] = 1;
  for (const [tool, dept, normal, reduced] of [
    [T.school, 'education', 4, 0], [T.clinic, 'health', 4, 0],
    [T.police, 'police', 8, 4], [T.fire, 'fire', 8, 4],
  ]) {
    assert.ok(serviceHint(w, tool.kind, site).includes(`+${normal} once connected`));
    w.funding[dept] = 50;
    assert.ok(serviceHint(w, tool.kind, site).includes(`+${reduced} once connected`));
  }
});

test('building and bulldozing outline the same whole site but charge once', () => {
  const w = createWorld(1, CORE);
  w.milestone = 4;
  w.money = 20000;
  const site = previewTiles(w, T.airport, [{ x: 30, y: 30 }]);
  assert.deepEqual(keys(site.outline), keys(rectTiles(29, 29, 32, 32)));
  assert.deepEqual(keys(site.targets), ['30,30']);
  assert.ok(applyTool(w, T.airport, 30, 30));
  const demolition = previewTiles(w, T.bulldoze, rectTiles(31, 32, 33, 32));
  assert.deepEqual(keys(demolition.outline), [...keys(site.outline), '33,32']);
  assert.deepEqual(keys(demolition.targets), ['31,32', '33,32']);
});

test('service previews distinguish isolated sites, row edges and full grids', () => {
  const w = createWorld(1, CORE);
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
