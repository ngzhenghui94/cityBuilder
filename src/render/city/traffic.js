// Little cars and pedestrians. Each one crosses one road tile at a time along a curve from the side it
// entered (a) to the side it leaves by (b), keeping to its lane, then picks its next exit.
// Cars keep right; pedestrians walk the pavement on either side and swing their arms and legs.
// Nobody drives or walks through anyone it is told to yield to (see update): it waits until the way is clear.
import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN } from '../../sim/constants.js';
import { builder, TINT, LIGHT } from './build.js';
import { withColor } from './batch.js';
import { DX, DZ, ROAD_Y, BRIDGE_Y, HWY_LANES, RAMP_OUT } from './roads.js';

export const RAMP = 8; // gate flag: drawn as slip roads (roads.js rampGeometry), so cars drive their curves
import { delay } from '../../sim/transport.js';

const PAINT = [0xd9523f, 0xf2c14e, 0x4f8fd0, 0xf4f1ea, 0x5fae7a, 0x3d4148, 0xe58f5a, 0x8f6fc0];
const CLOTHES = [0xc0453a, 0x3f6fb5, 0xe2b13c, 0x5a9a5e, 0xeeeae0, 0x7a5aa6, 0xd9774b, 0x35a3a3];
const JAM = 2.5; // seconds stuck before an agent squeezes through anyway, so a gridlocked junction clears
const SQUEEZE = 0.8; // seconds it then ignores everyone
const STRIDE = 70; // walk-cycle radians per tile walked
const HIP = 0.05, SHOULDER = 0.1;

export function carGeometry() {
  const b = builder();
  b.box(0.1, 0.045, 0.2, 0, 0.018, 0, 0xffffff, TINT).box(0.09, 0.04, 0.1, 0, 0.063, -0.015, 0x2f3b4a);
  for (const x of [-0.045, 0.045]) for (const z of [-0.06, 0.06]) b.box(0.025, 0.036, 0.045, x, 0, z, 0x22252a);
  for (const x of [-0.03, 0.03]) b.box(0.025, 0.02, 0.01, x, 0.035, 0.1, 0xfff2c4, LIGHT).box(0.025, 0.02, 0.01, x, 0.035, -0.1, 0xb8322a);
  return b.build();
}

// Torso and head only; limbs are separate instances so they can swing.
const walkerGeometry = () => builder(23).box(0.05, 0.055, 0.03, 0, HIP, 0, 0xffffff, TINT).box(0.032, 0.032, 0.032, 0, 0.105, 0, 0xe8b894).build();
// Limbs hang from their joint at y = 0.
const LEG = () => builder().box(0.018, HIP, 0.022, 0, -HIP, 0, 0x3a3f4a).build();
const ARM = () => builder().box(0.013, 0.045, 0.016, 0, -0.045, 0, 0xe8b894).build();

// max: instances; lane: offset from the tile centre line; speed: tiles/s, base + random; perPop: residents per agent;
// look/width: how far ahead and how wide a corridor must be clear of anyone it yields to
// Cars: one on screen per PER_TRIPS daily trips the sim counts (w.traffic), on the roads they are counted on.
const PER_TRIPS = 300;
const CARS = { max: 220, lane: 0.16, speed: [1.1, 0.8], perPop: 14, colors: PAINT, geo: carGeometry, beams: true, bothSides: false, lift: 0, look: 0.3, width: 0.09 };
const WALKERS = { max: 320, lane: 0.42, speed: [0.22, 0.12], perPop: 6, colors: CLOTHES, geo: walkerGeometry, beams: false, bothSides: true, lift: 0.015, look: 0.2, width: 0.1 };

// Headlight pool on the road ahead: additive, fading to black at the far end.
export function beamGeometry() {
  const g = new THREE.BufferGeometry();
  const y = 0.006, z0 = 0.11, z1 = 0.5;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, y, z0, 0.14, y, z1, 0.05, y, z0, -0.05, y, z0, -0.14, y, z1, 0.14, y, z1], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.85, 0.55, 0, 0, 0, 1, 0.85, 0.55, 1, 0.85, 0.55, 0, 0, 0, 0, 0, 0], 3));
  return g;
}

function instanced(scene, geo, mat, max) {
  const mesh = withColor(new THREE.InstancedMesh(geo, mat, max));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

// Write heading (cs, sn) * rotX(swing) placed at (x, y, z) + heading * (ox, oy, 0) into m at o.
function pose(m, o, cs, sn, swing, x, y, z, ox, oy) {
  const c = Math.cos(swing), s = Math.sin(swing);
  m[o] = cs; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0;
  m[o + 4] = sn * s; m[o + 5] = c; m[o + 6] = cs * s; m[o + 7] = 0;
  m[o + 8] = sn * c; m[o + 9] = -s; m[o + 10] = cs * c; m[o + 11] = 0;
  m[o + 12] = x + cs * ox; m[o + 13] = y + oy; m[o + 14] = z - sn * ox; m[o + 15] = 1;
}

const flush = (mesh, n) => {
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, n * 16);
  mesh.instanceMatrix.needsUpdate = true;
};

// closed: per tile, 1 while a level crossing's barriers are down (see transit.js); nobody enters it then.
export function createTraffic(scene, mat, walkers = false, closed = null) {
  const cfg = walkers ? WALKERS : CARS;
  const { max: MAX, lane: LANE, speed: SPEED, perPop, colors, beams: lit, bothSides, lift, look, width } = cfg;
  const body = instanced(scene, cfg.geo(), mat, MAX);
  body.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  let beams = null, legs = null, arms = null;
  if (lit) {
    beams = new THREE.InstancedMesh(beamGeometry(), beamMat, MAX);
    beams.instanceMatrix = body.instanceMatrix; // same transforms, one buffer
    beams.frustumCulled = false;
    beams.count = 0;
    scene.add(beams);
  }
  if (walkers) (legs = instanced(scene, LEG(), mat, MAX * 2)), (arms = instanced(scene, ARM(), mat, MAX * 2));

  const tile = new Int32Array(MAX), a = new Int8Array(MAX), bDir = new Int8Array(MAX);
  // Ramps (cars only): gate[i] = 1 + the side road tile i meets the highway on, head-on, | RAMP (see city.js).
  // A car reaching a gate turns right onto the highway and is handed to `hwy`, then parks out of sight
  // until a highway car turns off into town and takes its slot (enter), so the town keeps its count.
  let gate = null, gateN = 0, hwy = null;
  const park = new Uint8Array(MAX);
  const t = new Float32Array(MAX), speed = new Float32Array(MAX), side = new Float32Array(MAX);
  const wait = new Float32Array(MAX), phase = new Float32Array(MAX), amp = new Float32Array(MAX);
  // last drawn position and heading, bucketed per tile, for the others to look up
  const X = new Float32Array(MAX), Z = new Float32Array(MAX), HX = new Float32Array(MAX), HZ = new Float32Array(MAX);
  const head = new Int32Array(N).fill(-1), next = new Int32Array(MAX);
  const m = body.instanceMatrix.array, tint = new THREE.Color();
  let world = null, roads = null, roadN = 0, count = 0, trips = 0;
  let pickW = new Float64Array(0); // cumulative spawn weights over `roads`
  const vol = (i) => (walkers || !world.traffic ? 1 : world.traffic[i] + 4); // busy roads draw more cars

  const isRoad = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && world.kind[y * SIZE + x] === KIND.ROAD;
  const surface = (i) => (world.terrain[i] === TERRAIN.WATER ? BRIDGE_Y : ROAD_Y);

  // Random connected side of tile i other than `not`, likelier towards busier roads; falls back to `not`
  // (U-turn at a dead end).
  const exitW = new Float64Array(4);
  function exit(i, not) {
    const x = i % SIZE, y = (i / SIZE) | 0;
    let sum = 0;
    for (let d = 0; d < 4; d++) {
      exitW[d] = d === not ? 0 : isRoad(x + DX[d], y + DZ[d]) ? vol((y + DZ[d]) * SIZE + x + DX[d]) : gate && (gate[i] & 7) === d + 1 ? vol(i) : 0;
      sum += exitW[d];
    }
    if (!sum) return not;
    let r = Math.random() * sum;
    for (let d = 0; d < 4; d++) if ((r -= exitW[d]) < 0 && exitW[d]) return d;
    return not;
  }

  // Cars take turns through junctions: one at a time, the next waits before the zebra crossing.
  // That keeps crossing paths apart and stops four cars from deadlocking each other mid-junction.
  const hold = new Int32Array(N).fill(-1);
  const junction = (i) => {
    const x = i % SIZE, y = (i / SIZE) | 0;
    return isRoad(x, y - 1) + isRoad(x + 1, y) + isRoad(x, y + 1) + isRoad(x - 1, y) >= 3;
  };
  const release = (c) => hold[tile[c]] === c && (hold[tile[c]] = -1);
  function held(c) {
    if (t[c] < 0.85) return false;
    const nx = tile[c] % SIZE + DX[bDir[c]], ny = ((tile[c] / SIZE) | 0) + DZ[bDir[c]], j = ny * SIZE + nx;
    if (gate && (gate[tile[c]] & 7) === bDir[c] + 1) return !hwy.clear(j, (bDir[c] + 1) & 3); // wait for a gap to merge
    if (!isRoad(nx, ny)) return false;
    if (closed && closed[j]) return true; // barriers down
    return !walkers && hold[j] >= 0 && hold[j] !== c && junction(j);
  }

  function spawn(c) {
    if (count > c) release(c);
    let lo = 0, hi = roadN - 1;
    const r = Math.random() * pickW[roadN - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pickW[mid] > r) hi = mid;
      else lo = mid + 1;
    }
    const i = roads[lo];
    tile[c] = i;
    bDir[c] = exit(i, -1);
    a[c] = bDir[c] < 0 ? (bDir[c] = 0) : exit(i, bDir[c]);
    t[c] = Math.random();
    speed[c] = SPEED[0] + Math.random() * SPEED[1];
    side[c] = bothSides && Math.random() < 0.5 ? -LANE : LANE;
    wait[c] = 0;
    park[c] = 0;
    X[c] = Z[c] = 1e9; // not drawn yet: blocks no one
    tint.setHex(colors[(Math.random() * colors.length) | 0]).toArray(body.instanceColor.array, c * 3);
    body.instanceColor.needsUpdate = true;
  }

  function resize() {
    const crowd = walkers || !world.traffic ? world.population / perPop : trips / PER_TRIPS;
    const want = roadN ? Math.min(MAX, roadN >> 1, Math.ceil(crowd)) : 0;
    for (let c = want; c < count; c++) release(c);
    for (let c = count; c < want; c++) spawn(c);
    count = body.count = want;
    if (beams) beams.count = want;
    if (legs) legs.count = arms.count = want * 2;
  }

  // Is anyone in `others` inside the corridor just ahead of agent c?
  function blocked(c, others) {
    const x = X[c], z = Z[c], hx = HX[c], hz = HZ[c], tx = tile[c] % SIZE, ty = (tile[c] / SIZE) | 0;
    for (const g of others)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const gx = tx + dx, gy = ty + dy;
          if (gx < 0 || gy < 0 || gx >= SIZE || gy >= SIZE) continue;
          for (let o = g.head[gy * SIZE + gx]; o >= 0; o = g.next[o]) {
            if (g === api && o === c) continue;
            const ox = g.X[o] - x, oz = g.Z[o] - z, ahead = ox * hx + oz * hz;
            if (!(ahead > 0 && ahead < look && Math.abs(ox * hz - oz * hx) < width)) continue;
            // Face to face, each waiting on the other: right of way to cars over people, else the lower index.
            const back = -ox * g.HX[o] - oz * g.HZ[o];
            const mutual = back > 0 && back < g.look && Math.abs(oz * g.HX[o] - ox * g.HZ[o]) < g.width;
            if (!mutual || (g === api ? o < c : walkers)) return true;
          }
        }
    return false;
  }

  const api = {
    X, Z, HX, HZ, head, next, look, width,
    setRoads(w, list, n) {
      world = w; roads = list; roadN = n;
      if (pickW.length < n) pickW = new Float64Array(N);
      trips = 0;
      for (let k = 0; k < n; k++) {
        pickW[k] = (k ? pickW[k - 1] : 0) + vol(list[k]);
        if (w.traffic) trips += w.traffic[list[k]];
      }
      hold.fill(-1); // a new map or a bulldozed junction: start over, cars re-reserve as they arrive
      for (let c = 0; c < count && roadN; c++) {
        const k = w.kind[tile[c]];
        if (park[c] ? !gateN : k !== KIND.ROAD && !(gate && k === KIND.HIGHWAY)) spawn(c);
      }
      resize();
    },
    // others: the traffic layers this one gives way to (itself included, for cars queueing behind cars)
    setRamps(g, n, highway) {
      gate = g; gateN = n; hwy = highway;
    },
    // A highway car turns off at highway tile j, heading h: a parked car takes over from it. False if none is parked.
    enter(j, h, rgb) {
      let c = 0;
      while (c < count && !park[c]) c++;
      if (c === count) return false;
      park[c] = 0;
      tile[c] = j; a[c] = (h + 2) & 3; bDir[c] = (h + 1) & 3; t[c] = 0; wait[c] = 0;
      speed[c] = SPEED[0] + Math.random() * SPEED[1];
      body.instanceColor.array.set(rgb, c * 3);
      body.instanceColor.needsUpdate = true;
      return true;
    },
    update(dt, night, others = []) {
      if (!world) return;
      resize(); // population changes without a sync
      if (beams) {
        beams.visible = night > 0.3;
        beamMat.opacity = Math.min(1, (night - 0.3) * 2.5) * 0.5;
      }
      if (!count) return void head.fill(-1);
      for (let c = 0; c < count; c++) {
        if (park[c]) {
          m.fill(0, c * 16, c * 16 + 16);
          continue;
        }
        let go = dt > 0;
        if (wait[c] < 0) wait[c] = Math.min(0, wait[c] + dt); // squeezing through a jam
        else if (go && (held(c) || blocked(c, others))) {
          wait[c] += dt;
          if ((go = wait[c] > JAM)) wait[c] = -SQUEEZE;
        } else wait[c] = 0;
        // slow down for U-turns, and in traffic the sim counts as congested
        const jam = walkers || !world.traffic ? 1 : 1 / Math.sqrt(delay(world, tile[c]));
        const step = go ? dt * speed[c] * jam * (a[c] === bDir[c] ? 0.6 : 1) : 0;
        t[c] += step;
        if (t[c] >= 1) {
          const nx = tile[c] % SIZE + DX[bDir[c]], ny = ((tile[c] / SIZE) | 0) + DZ[bDir[c]];
          const j = ny * SIZE + nx, onHwy = (k) => gate && world.kind[k] === KIND.HIGHWAY;
          if (isRoad(nx, ny)) {
            release(c);
            t[c] -= 1;
            tile[c] = j;
            if (!walkers && junction(tile[c])) hold[tile[c]] = c;
            a[c] = (bDir[c] + 2) & 3;
            bDir[c] = exit(tile[c], a[c]);
          } else if (onHwy(tile[c]) && onHwy(j)) {
            // merged: the highway takes over from here
            hwy.merge(tile[c], bDir[c], speed[c], body.instanceColor.array.subarray(c * 3, c * 3 + 3));
            park[c] = 1;
            continue;
          } else if (onHwy(j) && (gate[tile[c]] & 7) === bDir[c] + 1) {
            release(c);
            t[c] -= 1;
            tile[c] = j;
            a[c] = (bDir[c] + 2) & 3;
            bDir[c] = (bDir[c] + 1) & 3; // right turn onto the near carriageway
          } else spawn(c); // its road was bulldozed
        }
        const i = tile[c], u = t[c], da = a[c], db = bDir[c], ln = side[c];
        // Highway tiles: the end along the highway sits in its outer lane. Either side of a slip road's edge with
        // the highway, the car is RAMP_OUT off centre: out of the street's lane and onto its ramp.
        const tx0 = i % SIZE, ty0 = (i / SIZE) | 0, hwyHere = world.kind[i] === KIND.HIGHWAY;
        const near = (d) => {
          const nx = tx0 + DX[d], ny = ty0 + DZ[d];
          return nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE ? ny * SIZE + nx : -1;
        };
        const ramp = (j) => j >= 0 && gate && gate[j] & RAMP;
        const lane = (d) => {
          const j = near(d), k = j >= 0 ? world.kind[j] : -1;
          if (hwyHere) return k === KIND.HIGHWAY ? HWY_LANES[1] : ramp(j) ? RAMP_OUT : ln;
          return ramp(i) && k === KIND.HIGHWAY ? RAMP_OUT : ln;
        };
        const la = lane(da), lb = lane(db);
        // lane offsets: right-hand side (left if negative) of the heading in (-DIR[a]) and of the heading out (DIR[b])
        const rax = DZ[da] * la, raz = -DX[da] * la, rbx = -DZ[db] * lb, rbz = DX[db] * lb;
        const x0 = DX[da] * 0.5 + rax, z0 = DZ[da] * 0.5 + raz, x2 = DX[db] * 0.5 + rbx, z2 = DZ[db] * 0.5 + rbz;
        let x1, z1; // Bezier control point
        if (da === db) { x1 = -DX[da] * 0.5; z1 = -DZ[da] * 0.5; } // U-turn: swing through the centre
        else if (((da + 2) & 3) === db) {
          // straight on, or onto / off a slip road: hold the street's lane to the centre, then bend out
          if (la !== lb) (x1 = la < lb ? rax : rbx), (z1 = la < lb ? raz : rbz);
          else (x1 = (x0 + x2) / 2), (z1 = (z0 + z2) / 2);
        }
        else { x1 = rax + rbx; z1 = raz + rbz; }
        const v = 1 - u, px = v * v * x0 + 2 * v * u * x1 + u * u * x2, pz = v * v * z0 + 2 * v * u * z1 + u * u * z2;
        const hx = v * (x1 - x0) + u * (x2 - x1), hz = v * (z1 - z0) + u * (z2 - z1), hl = Math.hypot(hx, hz) || 1;
        // ride up onto bridges: blend this tile's surface with the neighbour's across each edge
        const tx = i % SIZE, ty = (i / SIZE) | 0, d = u < 0.5 ? da : db, j = (ty + DZ[d]) * SIZE + tx + DX[d];
        const here = surface(i), there = isRoad(tx + DX[d], ty + DZ[d]) ? surface(j) : here;
        const cs = hz / hl, sn = hx / hl, wx = tx + 0.5 - SIZE / 2 + px, wz = ty + 0.5 - SIZE / 2 + pz;
        let y = here + (there - here) * Math.abs(u - 0.5) + lift;
        X[c] = wx; Z[c] = wz; HX[c] = sn; HZ[c] = cs;
        if (legs) {
          // stride with distance walked; ease into a standing pose while waiting
          phase[c] += step * hl * 2 * STRIDE;
          amp[c] = go ? Math.min(1, amp[c] + dt * 5) : Math.max(0, amp[c] - dt * 5);
          const swing = Math.sin(phase[c]) * 0.6 * amp[c];
          y += Math.abs(Math.cos(phase[c])) * 0.005 * amp[c];
          const lm = legs.instanceMatrix.array, am = arms.instanceMatrix.array;
          pose(lm, c * 32, cs, sn, swing, wx, y, wz, -0.012, HIP);
          pose(lm, c * 32 + 16, cs, sn, -swing, wx, y, wz, 0.012, HIP);
          pose(am, c * 32, cs, sn, -swing, wx, y, wz, -0.032, SHOULDER);
          pose(am, c * 32 + 16, cs, sn, swing, wx, y, wz, 0.032, SHOULDER);
        }
        const o = c * 16;
        m[o] = cs; m[o + 2] = -sn; m[o + 5] = 1; m[o + 8] = sn; m[o + 10] = cs; m[o + 15] = 1;
        m[o + 12] = wx; m[o + 13] = y; m[o + 14] = wz;
      }
      flush(body, count);
      head.fill(-1); // rebuilt after everyone moved, so each agent sees all the others where they were last frame
      for (let c = 0; c < count; c++) if (!park[c]) (next[c] = head[tile[c]]), (head[tile[c]] = c);
      if (legs) flush(legs, count * 2), flush(arms, count * 2);
    },
  };
  return api;
}
