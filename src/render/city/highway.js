// Through traffic on the state highway: always busy, whatever the size of the town. Cars drive two lanes
// each way (keeping right), keep their distance from the car ahead in their lane, and drive in and out
// of the map at its edges. Where a road meets the highway, town cars merge onto the near carriageway and
// highway cars turn off into town (see traffic.js: they swap places, so neither side gains or loses cars).
import * as THREE from 'three';
import { SIZE, KIND, TERRAIN } from '../../sim/constants.js';
import { carGeometry, beamGeometry } from './traffic.js';
import { HWY_LANES, ROAD_Y, BRIDGE_Y, DX, DZ } from './roads.js';

const PER_LANE = SIZE / 4, LANES = 4, BASE = PER_LANE * LANES, MAX = BASE + 32; // the rest: cars merged in from town
const TURN_OFF = 0.35; // chance a passing car takes an off-ramp when town has a car waiting to swap in
const GAP = 0.45, FOLLOW = 1.2; // tiles: closest a car gets to the one ahead / where it starts matching its speed
const PAINT = [0xd9523f, 0xf2c14e, 0x4f8fd0, 0xf4f1ea, 0x5fae7a, 0x3d4148, 0xe58f5a, 0x8f6fc0, 0xbfc4ca, 0x2f5d8a];

export function createHighway(scene, mat) {
  const cars = new THREE.InstancedMesh(carGeometry(), mat, MAX);
  cars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  cars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cars.castShadow = true;
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const beams = new THREE.InstancedMesh(beamGeometry(), beamMat, MAX);
  beams.instanceMatrix = cars.instanceMatrix;
  for (const mesh of [cars, beams]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
  }
  const tint = new THREE.Color();
  for (let c = 0; c < MAX; c++) tint.setHex(PAINT[(Math.random() * PAINT.length) | 0]).toArray(cars.instanceColor.array, c * 3);

  // Car c drives lane c % LANES. s: distance travelled along the highway in its direction, 0..SIZE.
  const s = new Float32Array(MAX), v = new Float32Array(MAX), vmax = new Float32Array(MAX);
  const laneOf = new Uint8Array(MAX), live = new Uint8Array(MAX);
  for (let c = 0; c < BASE; c++) {
    const lane = (laneOf[c] = c % LANES), k = (c / LANES) | 0;
    live[c] = 1;
    s[c] = ((k + 0.6 * Math.random()) * SIZE) / PER_LANE;
    vmax[c] = (lane & 1 ? 3.2 : 2.4) + Math.random() * 0.8; // the inner lane is the fast one
    v[c] = vmax[c];
  }
  const order = Array.from({ length: LANES }, (_, lane) => Array.from({ length: PER_LANE }, (_, k) => k * LANES + lane));
  const surf = new Float32Array(SIZE);
  let vertical = false, at = 0, on = false;
  let ramps = [], town = null; // ramps: { lane, enter: s where a car enters the ramp's tile, tile, h }

  // Highway tile j, heading h: the outer lane of that carriageway, and how far along it in that direction.
  const place = (j, h) => {
    const fwd = DX[h] + DZ[h] > 0, k = vertical ? (j / SIZE) | 0 : j % SIZE;
    return { lane: fwd ? 1 : 3, enter: fwd ? k : SIZE - 1 - k };
  };
  const recolor = (c, rgb) => (rgb ? cars.instanceColor.array.set(rgb, c * 3) : tint.setHex(PAINT[(Math.random() * PAINT.length) | 0]).toArray(cars.instanceColor.array, c * 3));

  return {
    setWorld(world) {
      on = false;
      for (let i = 0; i < world.kind.length && !on; i++) {
        if (world.kind[i] !== KIND.HIGHWAY) continue;
        const x = i % SIZE, y = (i / SIZE) | 0;
        vertical = y + 1 < SIZE && world.kind[i + SIZE] === KIND.HIGHWAY;
        at = vertical ? x : y;
        on = true;
      }
      for (let k = 0; on && k < SIZE; k++) surf[k] = world.terrain[vertical ? k * SIZE + at : at * SIZE + k] === TERRAIN.WATER ? BRIDGE_Y : ROAD_Y;
      cars.count = beams.count = on ? MAX : 0;
    },
    // gate: as in traffic.js. Off-ramps are on the right of the carriageway heading (side + 1).
    setRamps(gate, traffic) {
      town = traffic;
      ramps = [];
      for (let i = 0; i < gate.length; i++) {
        if (!gate[i]) continue;
        const d = (gate[i] & 7) - 1, h = (d + 1) & 3, j = i + DZ[d] * SIZE + DX[d];
        ramps.push({ ...place(j, h), tile: j, h });
      }
    },
    // Is the outer lane clear around highway tile j for a car merging in heading h?
    clear(j, h) {
      if (!on) return false;
      const { lane, enter } = place(j, h);
      for (const c of order[lane]) {
        const d = (s[c] - enter + SIZE) % SIZE;
        if (d < 1.6 || d > SIZE - 3.5) return false;
      }
      return true;
    },
    // A town car finished merging at highway tile j, heading h.
    merge(j, h, speed, rgb) {
      let c = BASE;
      while (c < MAX && live[c]) c++;
      if (!on || c === MAX) return; // shortcut: past 32 merged cars at once, extra ones just vanish
      const { lane, enter } = place(j, h);
      live[c] = 1; laneOf[c] = lane;
      s[c] = (enter + 1) % SIZE; v[c] = speed;
      vmax[c] = 2.4 + Math.random() * 0.8;
      recolor(c, rgb);
      cars.instanceColor.needsUpdate = true;
      order[lane].push(c);
    },
    update(dt, night) {
      beams.visible = night > 0.3;
      beamMat.opacity = Math.min(1, (night - 0.3) * 2.5) * 0.5;
      if (!on) return;
      const m = cars.instanceMatrix.array, line = at + 0.5 - SIZE / 2;
      const gone = [];
      for (const [L, lane] of order.entries()) {
        lane.sort((p, q) => s[p] - s[q]);
        const n = lane.length;
        for (let k = 0; k < n; k++) {
          const c = lane[k], ahead = lane[(k + 1) % n], behind = lane[(k + n - 1) % n];
          const gap = (s[ahead] - s[c] + SIZE) % SIZE || SIZE;
          // brake hard when close, match the car ahead when following, else cruise
          const want = gap < GAP ? 0 : gap < FOLLOW ? Math.min(vmax[c], v[ahead] * (gap - GAP) / (FOLLOW - GAP) + 0.3) : vmax[c];
          v[c] += Math.max(-6 * dt, Math.min(1.5 * dt, want - v[c]));
          const from = s[c], to = from + v[c] * dt;
          s[c] = to % SIZE;
          if (to >= SIZE && c >= BASE) gone.push(c); // merged cars drive off the map for good
          // off-ramp: only with room behind, so the car slowing into the turn is not driven through
          for (const r of ramps)
            if (r.lane === L && from < r.enter && to >= r.enter && Math.random() < TURN_OFF && (s[c] - s[behind] + SIZE) % SIZE > FOLLOW && town.enter(r.tile, r.h, cars.instanceColor.array.subarray(c * 3, c * 3 + 3))) {
              if (c >= BASE) gone.push(c);
              else (s[c] = 0), recolor(c), (cars.instanceColor.needsUpdate = true); // a fresh car drives in at the map edge
            }
        }
      }
      for (const c of gone) {
        if (!live[c]) continue; // listed twice: wrapped and turned off in one step
        live[c] = 0;
        const lane = order[laneOf[c]];
        lane.splice(lane.indexOf(c), 1);
      }
      for (let c = 0; c < MAX; c++) {
        if (!live[c]) {
          m.fill(0, c * 16, c * 16 + 16);
          continue;
        }
        const lane = laneOf[c], fwd = lane < 2 ? 1 : -1; // lanes 0-1 drive towards +x / +z
        const along = fwd > 0 ? s[c] : SIZE - s[c];
        // right-hand traffic: heading +z keeps to -x, heading +x keeps to +z
        const off = HWY_LANES[lane & 1] * fwd * (vertical ? -1 : 1);
        const sc = Math.min(1, s[c] * 2, (SIZE - s[c]) * 2); // shrink in and out at the map edge
        const hx = vertical ? 0 : fwd, hz = vertical ? fwd : 0, o = c * 16;
        m[o] = hz * sc; m[o + 1] = 0; m[o + 2] = -hx * sc; m[o + 3] = 0;
        m[o + 4] = 0; m[o + 5] = sc; m[o + 6] = 0; m[o + 7] = 0;
        m[o + 8] = hx * sc; m[o + 9] = 0; m[o + 10] = hz * sc; m[o + 11] = 0;
        m[o + 12] = vertical ? line + off : along - SIZE / 2;
        m[o + 13] = surf[Math.min(SIZE - 1, along | 0)];
        m[o + 14] = vertical ? along - SIZE / 2 : line + off;
        m[o + 15] = 1;
      }
      cars.instanceMatrix.needsUpdate = true;
    },
  };
}
