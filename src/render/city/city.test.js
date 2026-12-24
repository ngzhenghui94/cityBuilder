import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SIZE, N, KIND, DENSITY, TERRAIN, idx, sizeOf, footprint } from '../../sim/constants.js';
import { buildingSite, looseSite } from '../city.js';
import { WHEEL_HUB } from './civic.js';
import { createPlane, RUNWAY } from './plane.js';
import { createModels } from './models.js';
import { roadGeometry } from './roads.js';
import { Batch } from './batch.js';
import { createTraffic } from './traffic.js';

const box = (geo) => { geo.computeBoundingBox(); return geo.boundingBox; };

test('every model fits its tile and sits on the ground', () => {
  const m = createModels();
  const all = [...m.res.flat(), ...m.com.flat(), ...m.ind.flat(), ...m.lots.flat(), ...m.park, m.coal, m.windTower, m.school, m.clinic, ...m.rubble];
  assert.equal(m.rubble.length, 3);
  for (const name of ['police', 'fire', 'pump', 'watertower', 'statue', 'solar', 'university', 'mayor', 'wheel', 'nuclear', 'stadium', 'seaport', 'airport']) {
    const half = sizeOf(KIND[name.toUpperCase()]) / 2, b = box(m[name].geo);
    assert.ok(b.min.x >= -half && b.max.x <= half && b.min.z >= -half && b.max.z <= half, `${name} footprint`);
    assert.ok(b.min.y === 0 && b.max.y < 3 && m[name].h > 0, `${name} height`);
  }
  const p = m.wheelRotor.geo.attributes.position;
  for (let j = 0; j < p.count; j++) {
    const r = Math.hypot(p.getX(j), p.getY(j));
    assert.ok(r <= 1 && Math.abs(p.getZ(j)) <= 1 && WHEEL_HUB >= r && WHEEL_HUB + r < 3, 'wheel fits throughout a turn');
  }
  for (let k = 0; k < 3; k++) {
    const counts = new Set();
    for (const d of Object.values(DENSITY)) counts.add(m.lots[k][d].geo.attributes.position.count);
    assert.equal(counts.size, 3, 'light, medium and dense lots have distinct silhouettes');
  }
  for (const [k, model] of all.entries()) {
    const b = box(model.geo);
    assert.ok(b.min.x >= -0.5 && b.max.x <= 0.5 && b.min.z >= -0.5 && b.max.z <= 0.5, `model ${k} overhangs its tile`);
    assert.ok(b.min.y >= 0 && b.max.y < 3 && model.h > 0, `model ${k} height`);
  }
  for (let k = 0; k < 32; k++) {
    const b = box(roadGeometry(k & 15, k > 15));
    assert.ok(b.min.x >= -0.5 && b.max.x <= 0.5 && b.min.z >= -0.5 && b.max.z <= 0.5, `road ${k} overhangs its tile`);
  }
});

test('one airport instance at the footprint centre uses services and roads at opposite corners', () => {
  const w = { kind: new Uint8Array(N), level: new Uint8Array(N), variant: new Uint8Array(N), powered: new Uint8Array(N), roadAccess: new Uint8Array(N) };
  const tiles = footprint(KIND.AIRPORT, 11, 18).map(({ x, y }) => idx(x, y));
  tiles.forEach((i, part) => { w.kind[i] = KIND.AIRPORT; w.level[i] = part; });
  w.powered[tiles[3]] = 1;
  w.roadAccess[tiles[12]] = 1;
  w.kind[idx(9, 20)] = KIND.ROAD;
  assert.deepEqual(tiles.map((i) => buildingSite(w, i)).filter(Boolean), [
    { x: 12 - SIZE / 2, z: 19 - SIZE / 2, rot: 3, power: true, access: true },
  ]);
});

test('small houses stand loosely on their lots and turn towards a bending street', () => {
  const w = { kind: new Uint8Array(N), variant: new Uint8Array(N), terrain: new Uint8Array(N) };
  const road = (x, y) => (w.kind[idx(x, y)] = KIND.ROAD);
  const off = (x, y, ax, az) => { // angle between where the house faces and (ax, az)
    const { cos, sin } = looseSite(w, idx(x, y));
    return Math.acos((sin * ax + cos * az) / Math.hypot(ax, az));
  };
  for (let x = 4; x <= 10; x++) road(x, 10); // west-east, then south at (10, 10)
  for (let y = 11; y <= 16; y++) road(10, y);
  assert.ok(off(6, 9, 0, 1) < 0.13, 'straight street: square on');
  assert.ok(off(9, 11, 1, -1) < 0.13, 'inside the bend: diagonal');
  assert.ok(off(10, 9, -1, 3) < 0.13, 'outside the bend: towards its middle');
  road(11, 10); // a junction is drawn square, so nobody turns
  assert.ok(off(9, 11, 1, -1) > 0.6);
  for (const i of [0, SIZE - 1, N - SIZE, N - 1, idx(6, 9), idx(9, 11)]) for (let v = 0; v < 256; v++) {
    w.variant[i] = v;
    const { cos, sin, scale, dx, dz } = looseSite(w, i);
    assert.ok(0.47 * scale * (Math.abs(cos) + Math.abs(sin)) + Math.max(Math.abs(dx), Math.abs(dz)) < 0.6, 'stays on its lot and pavement');
  }
});

test('waterfront buildings turn the pipe and quay to water rather than the street', () => {
  const w = { kind: new Uint8Array(N), level: new Uint8Array(N), variant: new Uint8Array(N), terrain: new Uint8Array(N), powered: new Uint8Array(N), roadAccess: new Uint8Array(N) };
  const i = idx(4, 4);
  w.kind[i - SIZE] = KIND.ROAD;
  for (const k of [KIND.PUMP, KIND.SEAPORT]) {
    w.kind[i] = k;
    const shore = idx(4 + sizeOf(k), 3 + sizeOf(k));
    w.terrain[shore] = TERRAIN.WATER;
    assert.equal(buildingSite(w, i).rot, 1);
    w.terrain[shore] = TERRAIN.GRASS;
  }
});

test('an airliner leaves and returns to the rotated runway, freezes with time and stops without service', () => {
  const scene = new THREE.Scene(), fly = createPlane(scene, new THREE.MeshBasicMaterial());
  const plane = scene.children[0], m = plane.instanceMatrix.array;
  const draw = (time) => fly(time, 8, 4, 0, 1, true);
  draw(0);
  assert.ok(Math.abs(m[12] - (8 + RUNWAY)) < 1e-5 && m[13] < 0.1 && m[14] === 4);
  const rest = m.slice();
  draw(3);
  assert.ok(m[14] < 4 && Math.abs(m[12] - (8 + RUNWAY)) < 0.05);
  draw(16);
  assert.ok(m[13] > 3);
  const flight = m.slice();
  draw(16);
  assert.deepEqual(m, flight);
  draw(36);
  assert.ok(m[13] < 0.1 && Math.abs(m[14] - 4) < 1e-5);
  draw(39);
  assert.deepEqual(m, rest);
  fly(40, 8, 4, 0, 1, false);
  assert.equal(plane.visible, false);
});

test('a batch keeps its instances when it grows', () => {
  const bt = new Batch(new THREE.Scene(), new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), { tint: true, seed: true, cap: 2 });
  for (let k = 0; k < 9; k++) { const s = bt.slot(); bt.put(s, k, 0, 0, 1, 0, 1, 1); bt.sd[s] = k; }
  bt.upload(true);
  assert.equal(bt.mesh.count, 9);
  assert.ok(bt.cap >= 9);
  for (let k = 0; k < 9; k++) assert.deepEqual([bt.m[k * 16 + 12], bt.sd[k]], [k, k]);
});

test('cars stay on roads, also after a road is bulldozed', () => {
  const world = { kind: new Uint8Array(N), terrain: new Uint8Array(N), population: 5000 };
  for (let k = 10; k <= 20; k++) for (const [x, y] of [[k, 10], [k, 20], [10, k], [20, k], [15, k], [k + 11, 15]]) world.kind[idx(x, y)] = KIND.ROAD;
  const scene = new THREE.Scene(), traffic = createTraffic(scene, new THREE.MeshBasicMaterial());
  const cars = scene.children[0], list = new Int32Array(N);
  const relist = () => { let n = 0; for (let i = 0; i < N; i++) if (world.kind[i] === KIND.ROAD) list[n++] = i; traffic.setRoads(world, list, n); };
  const drive = (steps) => {
    for (let s = 0; s < steps; s++) {
      traffic.update(1 / 30, 0);
      for (let c = 0; c < cars.count; c++) {
        const x = cars.instanceMatrix.array[c * 16 + 12] + SIZE / 2, z = cars.instanceMatrix.array[c * 16 + 14] + SIZE / 2;
        // 1e-4 inwards: a car exactly on a tile edge belongs to either side
        const on = [-1e-4, 1e-4].some((e) => world.kind[idx(Math.floor(x + e), Math.floor(z + e))] === KIND.ROAD);
        assert.ok(on, `car ${c} left the road at ${x}, ${z}`);
      }
    }
  };
  relist();
  assert.ok(cars.count > 10);
  drive(1500);
  for (let k = 12; k <= 18; k++) world.kind[idx(k, 10)] = KIND.NONE;
  relist();
  traffic.update(1 / 30, 0); // cars heading for the gap respawn on their next tile change
  drive(1500);
});

test('cars queue and stop for people instead of driving through them', () => {
  const world = { kind: new Uint8Array(N), terrain: new Uint8Array(N), population: 3000 };
  for (let k = 10; k <= 30; k++) for (const j of [10, 15, 20, 25, 30]) world.kind[idx(k, j)] = world.kind[idx(j, k)] = KIND.ROAD;
  const scene = new THREE.Scene(), mat = new THREE.MeshBasicMaterial();
  const cars = createTraffic(scene, mat), people = createTraffic(scene, mat, true);
  const list = new Int32Array(N);
  let n = 0;
  for (let i = 0; i < N; i++) if (world.kind[i] === KIND.ROAD) list[n++] = i;
  cars.setRoads(world, list, n);
  people.setRoads(world, list, n);
  const nc = scene.children[0].count, np = scene.children[1].count;
  let samples = 0, crashes = 0, run = 0;
  for (let s = 0; s < 3000; s++) {
    cars.update(1 / 30, 0, [cars, people]);
    people.update(1 / 30, 0, [cars]);
    if (s < 60 || s % 10) continue; // the first second sorts out cars spawned on top of each other
    samples++;
    for (let i = 0; i < nc; i++) {
      for (let j = i + 1; j < nc; j++) if (Math.hypot(cars.X[i] - cars.X[j], cars.Z[i] - cars.Z[j]) < 0.12) crashes++;
      for (let j = 0; j < np; j++) if (Math.hypot(cars.X[i] - people.X[j], cars.Z[i] - people.Z[j]) < 0.07) run++;
    }
  }
  assert.ok(nc > 40 && np > 40);
  assert.ok(crashes / samples < 0.2, `${crashes} car overlaps in ${samples} samples`);
  assert.ok(run / samples < 0.05, `${run} people run over in ${samples} samples`);
});

test('rail pieces, stations, crossings and shelters fit their tile', async () => {
  const { railGeometry, crossingGeometry, stationGeometry, shelterGeometry, armGeometry } = await import('./rails.js');
  const pieces = [...Array.from({ length: 32 }, (_, k) => railGeometry(k & 15, k > 15)), crossingGeometry(0.35), crossingGeometry(0.43), stationGeometry(), shelterGeometry()];
  for (let k = 0; k < 32; k++) pieces.push(roadGeometry(k & 15, k > 15, true)); // avenues
  for (const [k, geo] of pieces.entries()) {
    const b = box(geo);
    assert.ok(b.min.x >= -0.5 && b.max.x <= 0.5 && b.min.z >= -0.5 && b.max.z <= 0.5, `piece ${k} overhangs its tile`);
    assert.ok(b.max.y < 1, `piece ${k} height`);
  }
  assert.ok(box(armGeometry()).max.x <= 1.001, 'a barrier arm is one unit long, scaled per crossing');
});

test('buses and trains keep to their line, and crossing barriers drop for trains', async () => {
  const { createTransit } = await import('./transit.js');
  const { loopPath } = await import('../../sim/transport.js');
  const { ROADF } = await import('../../sim/constants.js');
  const world = { kind: new Uint8Array(N), level: new Uint8Array(N), terrain: new Uint8Array(N), lines: [] };
  for (let x = 10; x <= 30; x++) world.kind[idx(x, 20)] = KIND.RAIL;
  for (const x of [12, 28]) world.kind[idx(x, 20)] = KIND.STATION;
  for (let y = 15; y <= 25; y++) world.kind[idx(20, y)] = KIND.ROAD;
  world.level[idx(20, 20)] = ROADF.RAILX; // the north-south road crosses the east-west track
  for (let x = 20; x <= 26; x++) world.kind[idx(x, 15)] = world.kind[idx(x, 25)] = KIND.ROAD;
  for (let y = 15; y <= 25; y++) world.kind[idx(26, y)] = KIND.ROAD;
  world.level[idx(26, 20)] = ROADF.RAILX; // a second crossing
  const line = (id, mode, stops, vehicles) => ({ id, mode, stops, vehicles, color: id, ok: true, ...((p) => ({ path: p.path, stopAt: p.at }))(loopPath(world, mode, stops)) });
  world.lines = [line(1, 'train', [idx(12, 20), idx(28, 20)], 2), line(2, 'bus', [idx(20, 16), idx(26, 24)], 3)];
  const scene = new THREE.Scene(), transit = createTransit(scene, new THREE.MeshBasicMaterial());
  transit.setWorld(world, transit.crossingsOf(world));
  const [buses, cabs, coaches] = scene.children;
  const on = (mesh, ok) => {
    for (let c = 0; c < mesh.count; c++) {
      const x = mesh.instanceMatrix.array[c * 16 + 12] + SIZE / 2, z = mesh.instanceMatrix.array[c * 16 + 14] + SIZE / 2;
      const fits = [-1e-4, 1e-4].some((e) => ok(world.kind[idx(Math.floor(x + e), Math.floor(z + e))]));
      assert.ok(fits, `vehicle ${c} left its line at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    }
  };
  let down = 0, up = 0;
  for (let f = 0; f < 3000; f++) {
    transit.update(1 / 30, 0, null);
    on(buses, (k) => k === KIND.ROAD);
    on(cabs, (k) => k === KIND.RAIL || k === KIND.STATION || k === KIND.ROAD);
    on(coaches, (k) => k === KIND.RAIL || k === KIND.STATION || k === KIND.ROAD);
    transit.closed[idx(20, 20)] ? down++ : up++;
  }
  assert.equal(buses.count, 3);
  assert.equal(cabs.count, 4, 'two trains, a cab at each end');
  assert.ok(down > 30 && up > 300, `the crossing closes for trains and opens after (${down} frames down, ${up} up)`);
});
