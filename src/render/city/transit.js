// Buses and trains running their lines, and level-crossing barriers that drop for passing trains.
// A line's loop (line.path, from the sim) becomes a list of steps, one per tile, each entering from side a
// and leaving by side b, like a car in traffic.js. Vehicles ride a distance s along that list.
// Trains are push-pull (a cab at each end): at a terminus they stop at the buffers, then the train is
// mirrored onto the other track, so it leaves the way it came in without turning on the spot.
import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN, ROADF, TRANSIT } from '../../sim/constants.js';
import { builder, TINT, LIGHT } from './build.js';
import { withColor } from './batch.js';
import { DX, DZ, ROAD_Y, BRIDGE_Y, ROAD_HALF, AVENUE_HALF } from './roads.js';
import { TRACK, RAIL_Y, BRIDGE_RAIL_Y, armGeometry, postAt } from './rails.js';

const LANE = { bus: 0.16, train: TRACK };
const CAR = 0.27, CARS = 3, TRAIN = CAR * CARS; // train: a cab at each end and a carriage between
const SPEED = { bus: 0.8, train: 1.6 }; // tiles per second at game speed 1
const DWELL = { bus: 1.1, train: 1.8 }; // seconds at a stop
const MAX = { bus: 160, train: 64 };
const ARMS = 4; // barrier arms per level crossing

function busGeometry() {
  const b = builder(29);
  b.box(0.11, 0.035, 0.3, 0, 0.018, 0, 0xf4f1ea).box(0.112, 0.03, 0.302, 0, 0.053, 0, 0xffffff, TINT);
  b.box(0.114, 0.026, 0.27, 0, 0.083, -0.005, 0x2f3b4a, LIGHT).box(0.1, 0.012, 0.29, 0, 0.109, 0, 0xe9e4d8);
  b.box(0.104, 0.03, 0.004, 0, 0.07, 0.151, 0x2f3b4a, LIGHT); // windscreen
  for (const x of [-0.045, 0.045]) for (const z of [-0.09, 0.1]) b.box(0.025, 0.036, 0.05, x, 0, z, 0x22252a);
  for (const x of [-0.035, 0.035]) b.box(0.022, 0.016, 0.01, x, 0.03, 0.15, 0xfff2c4, LIGHT).box(0.022, 0.016, 0.01, x, 0.03, -0.15, 0xb8322a);
  b.box(0.06, 0.016, 0.006, 0, 0.1, 0.149, 0xffd66b, LIGHT); // route sign
  return b.build();
}

// One train car, front on +z. cab: a driving car with a sloped nose and headlights.
function trainGeometry(cab) {
  const b = builder(cab ? 31 : 37);
  const len = CAR - 0.02, z0 = cab ? -0.01 : 0;
  b.box(0.12, 0.02, len, 0, 0.008, 0, 0x3d4148); // bogies and underframe
  b.box(0.12, 0.05, len - (cab ? 0.03 : 0), 0, 0.028, z0, 0xffffff, TINT);
  b.box(0.122, 0.03, len - (cab ? 0.05 : 0.02), 0, 0.078, z0, 0x2f3b4a, LIGHT); // window band
  b.box(0.112, 0.014, len - 0.02, 0, 0.108, z0, 0xd6dde2);
  if (cab) {
    b.wedge(0.12, 0.08, 0.05, 0, 0.028, len / 2 - 0.025, 0xffffff, 0, 0x2f3b4a, 0); // sloped nose
    for (const x of [-0.035, 0.035]) b.box(0.02, 0.014, 0.008, x, 0.04, len / 2 + 0.002, 0xfff2c4, LIGHT);
    b.box(0.006, 0.05, 0.006, 0, 0.122, -0.05, 0x3d4148).box(0.06, 0.004, 0.01, 0, 0.17, -0.05, 0x3d4148); // pantograph
  }
  return b.build();
}

function instanced(scene, geo, mat, max) {
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  withColor(mesh); // tinted meshes write their colours; the rest stay white
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

// heading (cs, sn) + translation into m at o; cs/sn as in traffic.js (front +z turned to the heading)
function pose(m, o, cs, sn, x, y, z) {
  m[o] = cs; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0;
  m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
  m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = cs; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}

const dirTo = (i, j) => (j === i - SIZE ? 0 : j === i + 1 ? 1 : j === i + SIZE ? 2 : 3);

export function createTransit(scene, mat) {
  const meshes = { bus: instanced(scene, busGeometry(), mat, MAX.bus) };
  const cab = instanced(scene, trainGeometry(true), mat, MAX.train * 2);
  const coach = instanced(scene, trainGeometry(false), mat, MAX.train * (CARS - 2));
  const arms = instanced(scene, armGeometry(), mat, 64 * ARMS);
  arms.castShadow = false;
  const closed = new Uint8Array(N); // level crossings with a train near: cars wait (see traffic.js)
  const tint = new THREE.Color();
  let world = null, runs = [], crossings = [], sig = '', quick = '';
  // buses as obstacles for cars, in the shape traffic.js reads (see blocked() there)
  const buses = { X: new Float32Array(MAX.bus), Z: new Float32Array(MAX.bus), HX: new Float32Array(MAX.bus), HZ: new Float32Array(MAX.bus), head: new Int32Array(N).fill(-1), next: new Int32Array(MAX.bus), look: 0.4, width: 0.09 };
  const out = { x: 0, z: 0, y: 0, cs: 1, sn: 0 };

  // Where a vehicle at distance s along run r is: fills `out`.
  function at(r, s) {
    const { steps, total, mode } = r;
    s = ((s % total) + total) % total;
    let k = r.hint;
    if (s < steps[k].from || s >= steps[k].from + steps[k].len) {
      k = 0;
      let hi = steps.length - 1;
      while (k < hi) {
        const mid = (k + hi + 1) >> 1;
        if (steps[mid].from <= s) k = mid;
        else hi = mid - 1;
      }
    }
    r.hint = k;
    const st = steps[k], u = (s - st.from) / st.len, da = st.a, db = st.b, ln = LANE[mode];
    let px, pz, hx, hz;
    if (da === db && mode === 'train') {
      // into the tile up to the buffers on the arriving track, then back out on the other track
      const inward = u < 0.5, v = inward ? u * 2 : (u - 0.5) * 2, side = inward ? ln : -ln;
      const along = inward ? 0.5 - 0.95 * v : -0.45 + 0.95 * v; // distance from the centre towards side a
      px = DX[da] * along + DZ[da] * side;
      pz = DZ[da] * along - DX[da] * side;
      hx = inward ? -DX[da] : DX[da];
      hz = inward ? -DZ[da] : DZ[da];
    } else {
      const rax = DZ[da] * ln, raz = -DX[da] * ln, rbx = -DZ[db] * ln, rbz = DX[db] * ln;
      const x0 = DX[da] * 0.5 + rax, z0 = DZ[da] * 0.5 + raz, x2 = DX[db] * 0.5 + rbx, z2 = DZ[db] * 0.5 + rbz;
      let x1, z1;
      if (da === db) (x1 = -DX[da] * 0.5), (z1 = -DZ[da] * 0.5);
      else if (((da + 2) & 3) === db) (x1 = (x0 + x2) / 2), (z1 = (z0 + z2) / 2);
      else (x1 = rax + rbx), (z1 = raz + rbz);
      const v = 1 - u;
      px = v * v * x0 + 2 * v * u * x1 + u * u * x2;
      pz = v * v * z0 + 2 * v * u * z1 + u * u * z2;
      hx = v * (x1 - x0) + u * (x2 - x1);
      hz = v * (z1 - z0) + u * (z2 - z1);
    }
    const hl = Math.hypot(hx, hz) || 1, i = st.tile, tx = i % SIZE, ty = (i / SIZE) | 0;
    // blend the surface height across tile edges, so vehicles ride up onto bridges
    const d = u < 0.5 ? da : db, j = (ty + DZ[d]) * SIZE + tx + DX[d];
    const here = r.y[k], there = j >= 0 && j < N ? surface(mode, j) : here;
    out.y = here + (there - here) * Math.abs(u - 0.5);
    out.x = tx + 0.5 - SIZE / 2 + px;
    out.z = ty + 0.5 - SIZE / 2 + pz;
    out.cs = hz / hl;
    out.sn = hx / hl;
  }
  const surface = (mode, i) => {
    const water = world.terrain[i] === TERRAIN.WATER;
    return mode === 'train' ? (water ? BRIDGE_RAIL_Y : RAIL_Y) : water ? BRIDGE_Y : ROAD_Y;
  };

  // A run per working line: its steps, the stop points vehicles wait at, and the vehicles' positions.
  function build(line, old) {
    const { path, mode } = line, n = path.length;
    let from = 0;
    const steps = path.map((tile, k) => {
      const a = dirTo(tile, path[(k - 1 + n) % n]), b = dirTo(tile, path[(k + 1) % n]);
      const len = a === b && mode === 'train' ? 2 : 1;
      const st = { tile, a, b, from, len };
      from += len;
      return st;
    });
    const total = from;
    const stops = line.stopAt.map((k) => {
      const st = steps[k], rev = st.a === st.b;
      if (mode === 'bus') return { s: st.from + (rev ? 0.3 : 0.5), rev: false };
      return rev ? { s: st.from + 1, rev: true } : { s: Math.min(st.from + 0.5 + TRAIN / 2, total), rev: false };
    });
    const r = { id: line.id, mode, steps, total, stops, hint: 0, y: steps.map((st) => surface(mode, st.tile)), color: new THREE.Color(TRANSIT.colors[line.color]), v: [] };
    // keep running vehicles where they were if the route is the same; else spread them round the loop
    const same = old && old.total === total && old.steps.every((st, k) => st.tile === steps[k].tile);
    for (let k = 0; k < Math.min(line.vehicles, MAX[mode]); k++) {
      const prev = same && old.v[k];
      if (prev) r.v.push(prev);
      else {
        const s = (total * k) / line.vehicles;
        let next = stops.findIndex((p) => p.s >= s);
        if (next < 0) next = 0;
        r.v.push({ s, wait: 0, next, speed: 0 });
      }
    }
    return r;
  }

  function setWorld(w, crossList) {
    world = w;
    crossings = crossList;
    closed.fill(0);
    check(w, true);
  }

  // Rebuild the runs whose line changed. full: compare whole paths (after a sync); else a cheap per-frame look.
  function check(w, full = false) {
    const p = (l) => (full ? l.path.join(',') : `${l.path.length}:${l.path[0]}:${l.path[l.path.length >> 1]}:${l.path[(l.path.length * 3) >> 2]}`);
    const key = w.lines.map((l) => `${l.id}:${l.ok ? p(l) : '-'}:${l.vehicles}:${l.color}`).join('|');
    if (key === (full ? sig : quick)) return;
    if (full) sig = key;
    else quick = key;
    const old = new Map(runs.map((r) => [r.id, r]));
    runs = w.lines.filter((l) => l.ok && l.path.length > 1).map((l) => build(l, old.get(l.id)));
    if (full) quick = '';
  }

  // Is a car (or a walker) in the lane just ahead of a bus at out.x/z, heading out.sn/cs?
  function carAhead(cars, tile) {
    const tx = tile % SIZE, ty = (tile / SIZE) | 0, hx = out.sn, hz = out.cs;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const gx = tx + dx, gy = ty + dy;
        if (gx < 0 || gy < 0 || gx >= SIZE || gy >= SIZE) continue;
        for (let o = cars.head[gy * SIZE + gx]; o >= 0; o = cars.next[o]) {
          const ox = cars.X[o] - out.x, oz = cars.Z[o] - out.z, ahead = ox * hx + oz * hz;
          if (ahead > 0.1 && ahead < 0.32 && Math.abs(ox * hz - oz * hx) < 0.07 && cars.HX[o] * hx + cars.HZ[o] * hz > 0.3) return true;
        }
      }
    return false;
  }

  // Move vehicle v of run r by dt seconds: cruise, ease into the next stop, dwell, (trains) reverse.
  function drive(r, v, dt) {
    if (v.wait > 0) {
      v.wait -= dt;
      if (v.wait <= 0) {
        const stop = r.stops[v.next];
        if (stop.rev) v.s += TRAIN; // the far cab now leads, on the other track
        v.next = (v.next + 1) % r.stops.length;
      }
      return;
    }
    const stop = r.stops[v.next];
    let ahead = stop.s - (v.s % r.total);
    if (ahead < -1e-6) ahead += r.total;
    const vmax = SPEED[r.mode], want = Math.min(vmax, 0.12 + ahead * 1.6);
    v.speed += Math.max(-3 * dt, Math.min(vmax * dt, want - v.speed));
    const move = v.speed * dt;
    if (move >= ahead) {
      v.s += ahead;
      v.speed = 0;
      v.wait = DWELL[r.mode];
    } else v.s += move;
    v.s %= r.total;
  }

  function update(dt, night, cars) {
    if (!world) return;
    buses.head.fill(-1);
    let nb = 0, nc = 0, nm = 0;
    const bm = meshes.bus.instanceMatrix.array, cm = cab.instanceMatrix.array, mm = coach.instanceMatrix.array;
    const heads = []; // train car positions, for the crossings
    for (const r of runs) {
      for (const v of r.v) {
        if (r.mode === 'bus') {
          if (nb >= MAX.bus) continue;
          at(r, v.s);
          // a bus queues behind the car in front, but only so long (the car may be queueing behind it)
          const stuck = dt > 0 && v.wait <= 0 && cars && carAhead(cars, r.steps[r.hint].tile);
          v.jam = stuck ? (v.jam || 0) + dt : 0;
          if (dt > 0 && (!stuck || v.jam > 2.5)) drive(r, v, dt), at(r, v.s);
          pose(bm, nb * 16, out.cs, out.sn, out.x, out.y, out.z);
          r.color.toArray(meshes.bus.instanceColor.array, nb * 3);
          const t = r.steps[r.hint].tile;
          buses.X[nb] = out.x; buses.Z[nb] = out.z; buses.HX[nb] = out.sn; buses.HZ[nb] = out.cs;
          buses.next[nb] = buses.head[t];
          buses.head[t] = nb;
          nb++;
          continue;
        }
        if (dt > 0) drive(r, v, dt);
        for (let k = 0; k < CARS; k++) {
          at(r, v.s - (k + 0.5) * CAR);
          heads.push(out.x, out.z);
          const end = k === 0 || k === CARS - 1, flip = k === CARS - 1;
          const cs = flip ? -out.cs : out.cs, sn = flip ? -out.sn : out.sn;
          if (end && nc < MAX.train * 2) pose(cm, nc * 16, cs, sn, out.x, out.y, out.z), r.color.toArray(cab.instanceColor.array, nc * 3), nc++;
          else if (!end && nm < MAX.train * (CARS - 2)) pose(mm, nm * 16, cs, sn, out.x, out.y, out.z), r.color.toArray(coach.instanceColor.array, nm * 3), nm++;
        }
      }
    }
    for (const [mesh, n] of [[meshes.bus, nb], [cab, nc], [coach, nm]]) {
      mesh.count = n;
      if (!n) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }

    // barriers: down while any train car is within 1.3 tiles of the crossing, up (slowly) once it has passed
    const am = arms.instanceMatrix.array;
    let na = 0;
    for (const c of crossings) {
      let near = false;
      for (let k = 0; k < heads.length && !near; k += 2) near = Math.abs(heads[k] - c.x) < 1.3 && Math.abs(heads[k + 1] - c.z) < 1.3;
      closed[c.i] = near ? 1 : 0;
      c.down = Math.max(0, Math.min(1, c.down + (near ? 2.5 : -1) * Math.max(dt, near ? 0.02 : 0)));
      const lift = (1 - c.down) * 1.35; // radians above horizontal
      const ca = Math.cos(lift), sa = Math.sin(lift), len = c.half + 0.03;
      for (let k = 0; k < ARMS; k++) {
        if (na >= 64 * ARMS) break;
        // arm k at corner (sx, sz) in crossing space (track along x), pointing across the road towards its middle
        const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1;
        let px = sx * postAt(c.half), pz = sz * 0.36, fx = -sx, fz = 0;
        if (c.ns) [px, pz, fx, fz] = [pz, -px, fz, -fx]; // track north-south: turn a quarter
        const o = na++ * 16;
        // columns: arm along (f, lifted), up, side; scaled by len along the arm
        am[o] = fx * ca * len; am[o + 1] = sa * len; am[o + 2] = fz * ca * len; am[o + 3] = 0;
        am[o + 4] = -fx * sa; am[o + 5] = ca; am[o + 6] = -fz * sa; am[o + 7] = 0;
        am[o + 8] = -fz; am[o + 9] = 0; am[o + 10] = fx; am[o + 11] = 0;
        am[o + 12] = c.x + px; am[o + 13] = 0.13; am[o + 14] = c.z + pz; am[o + 15] = 1;
      }
    }
    arms.count = na;
    if (na) arms.instanceMatrix.needsUpdate = true;
  }

  /** Level crossings of world w, for setWorld: tile, centre, track direction, road half width. */
  function crossingsOf(w) {
    const list = [];
    for (let i = 0; i < N; i++) {
      const lv = w.level[i];
      if (w.kind[i] !== KIND.ROAD || !(lv & ROADF.RAILX)) continue;
      const prev = crossings.find((c) => c.i === i);
      list.push({ i, x: (i % SIZE) + 0.5 - SIZE / 2, z: ((i / SIZE) | 0) + 0.5 - SIZE / 2, ns: !!(lv & ROADF.NS), half: lv & ROADF.AVENUE ? AVENUE_HALF : ROAD_HALF, down: prev ? prev.down : 0 });
    }
    return list;
  }

  return { setWorld, check, update, crossingsOf, closed, buses, runs: () => runs };
}
