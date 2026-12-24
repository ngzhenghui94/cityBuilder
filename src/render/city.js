// Everything man-made on the map: roads, bridges, lots, buildings, plants, parks, status icons, cars, smoke.
// All repeated geometry is instanced; sync() rewrites the instance buffers in place.
import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN, ROADF, TRANSIT, CIVIC, isZone, sizeOf, inBounds } from '../sim/constants.js';
import { railLink } from '../sim/transport.js';
import { Batch } from './city/batch.js';
import { createModels, TINTS, HUB } from './city/models.js';
import { WHEEL_HUB } from './city/civic.js';
import { createPlane } from './city/plane.js';
import { roadGeometry, highwayGeometry, rampGeometry, DX, DZ, ROAD_HALF, AVENUE_HALF } from './city/roads.js';
import { railGeometry, crossingGeometry, stationGeometry, shelterGeometry } from './city/rails.js';
import { createTransit } from './city/transit.js';
import { createTraffic, RAMP } from './city/traffic.js';
import { createHighway } from './city/highway.js';
import { createZombies } from './city/zombies.js';
import { createSmoke } from './city/smoke.js';

const POP_TIME = 0.45; // seconds a building takes to pop in
const WIND_DIR = 0.6; // every turbine faces the same breeze
const FACING = [2, 1, 0, 3]; // DIR towards a road -> quarter turns that point a model's front (+z) at it
const QCOS = [1, 0, -1, 0], QSIN = [0, 1, 0, -1];
const SIDE_COS = [0, 1, 0, -1], SIDE_SIN = [1, 0, -1, 0]; // turns a +x-side model (bus shelter) to side DIR d
const ICON_BLOCK = 3; // group zone warnings in 3x3 blocks; each facility keeps its own badges
const ICON_COLS = Math.ceil(SIZE / ICON_BLOCK), ICON_MID = (ICON_BLOCK - 1) / 2;

function facing(w, i, size) {
  const x = i % SIZE, y = (i / SIZE) | 0, v = w.variant[i];
  const shore = w.kind[i] === KIND.PUMP || w.kind[i] === KIND.SEAPORT;
  for (let n = 0; n < 4; n++) {
    const dir = (v + n) & 3;
    for (let j = 0; j < size; j++) {
      const tx = x + (DX[dir] ? (DX[dir] < 0 ? -1 : size) : j);
      const ty = y + (DZ[dir] ? (DZ[dir] < 0 ? -1 : size) : j);
      if (!inBounds(tx, ty)) continue;
      const tile = ty * SIZE + tx;
      if (shore ? w.terrain[tile] === TERRAIN.WATER : w.kind[tile] === KIND.ROAD) return FACING[dir];
    }
  }
  return v & 3;
}

const isRoad = (w, x, y) => inBounds(x, y) && w.kind[y * SIZE + x] === KIND.ROAD;

// The two open sides of a road tile drawn as a curve, as the step from its centre to the tile corner the
// curve goes round (doubled), or null for any other road.
function bend(w, x, y) {
  if (!isRoad(w, x, y) || w.terrain[y * SIZE + x] === TERRAIN.WATER) return null;
  const n = isRoad(w, x, y - 1), e = isRoad(w, x + 1, y), s = isRoad(w, x, y + 1), o = isRoad(w, x - 1, y);
  return n !== s && e !== o ? [e ? 1 : -1, s ? 1 : -1] : null;
}

// Where a small building stands on its lot: shifted, turned and sized a little differently from its neighbours,
// and facing the middle of the curve when its road bends. Drawing only: the lot itself stays on the grid.
export function looseSite(w, i) {
  const x = i % SIZE, y = (i / SIZE) | 0, hash = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(w.variant[i] + 1, 0x85ebca6b);
  const vary = (shift) => (((hash >>> shift) & 255) / 255) * 2 - 1; // -1..1
  const dir = FACING.indexOf(facing(w, i, 1));
  let ax = DX[dir], az = DZ[dir];
  // on the inside of a bend: face the corner of the lot the road goes round
  let inside = false;
  for (let k = 0; k < 4 && !inside; k++) {
    const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1, b = bend(w, x + sx, y + sy);
    if (b && b[0] === -sx && b[1] === -sy) [ax, az, inside] = [sx, sy, true];
  }
  if (!inside) {
    const b = bend(w, x + ax, y + az);
    if (b) [ax, az] = [ax * 2 + b[0], az * 2 + b[1]];
  }
  const angle = Math.atan2(ax, az) + vary(0) * 0.12;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const scale = Math.min(0.97 + vary(8) * 0.06, 1.12 / (Math.abs(cos) + Math.abs(sin))); // a turned lawn must still fit its lot
  const along = vary(16) * 0.05, out = vary(24) * 0.03;
  return { cos, sin, scale, dx: cos * along + sin * out, dz: cos * out - sin * along };
}

// Only the north-west part emits an instance. Different parts can supply the power and the road.
export function buildingSite(w, i) {
  const size = sizeOf(w.kind[i]);
  if (size > 1 && w.level[i]) return null;
  let power = false, access = false;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const j = i + y * SIZE + x;
    power ||= !!w.powered[j];
    access ||= !!w.roadAccess[j];
  }
  const offset = (size - SIZE) / 2;
  return { x: i % SIZE + offset, z: ((i / SIZE) | 0) + offset, rot: facing(w, i, size), power, access };
}

// One Lambert material for the whole city. Vertex attribute aGlow (see build.js) + per-instance aSeed
// decide which vertices take the instance tint and which windows light up as uNight rises.
function cityMaterial(night) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nattribute float aSeed;\nuniform float uNight;\nvarying float vLit;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (aGlow > -0.5) vColor.rgb = color;
        float gh = fract(aGlow * 37.31 + aSeed * 11.17);
        // windows switch on one by one through dusk; about a third never do; aSeed 0 = no power
        vLit = aGlow > 1.5 ? smoothstep(0.3, 0.55, uNight)
          : (aGlow > 0.0 && aSeed > 0.0 && gh < 0.58) ? step(0.3 + gh * 0.6, uNight) : 0.0;
        if (aGlow > 1.5 && color.b > color.r) vLit = -vLit;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;')
      // a lit window shows its lamp, not moonlight on glass
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.85 * abs(vLit);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += abs(vLit) * (vLit < 0.0 ? vec3(0.12, 0.5, 1.0) : vec3(1.0, 0.56, 0.18)) * 0.95;');
  };
  return mat;
}

// Two badges on one canvas: left = no power (round, bolt), right = no road (square, road).
function iconTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  g.lineJoin = g.lineCap = 'round';
  g.lineWidth = 9;
  g.strokeStyle = '#2b2f36';
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#2b2f36';
  g.beginPath();
  for (const [x, y] of [[74, 22], [40, 70], [60, 70], [50, 106], [90, 54], [68, 54]]) g.lineTo(x, y);
  g.fill();
  g.fillStyle = '#e8573f';
  g.beginPath(); g.roundRect(140, 12, 104, 104, 22); g.fill(); g.stroke();
  g.strokeStyle = '#fff6e6'; // a road running to the horizon: two verges and a dashed centre line
  g.lineWidth = 8;
  g.beginPath(); g.moveTo(180, 30); g.lineTo(158, 100); g.moveTo(204, 30); g.lineTo(226, 100); g.stroke();
  g.setLineDash([11, 13]);
  g.lineWidth = 7;
  g.beginPath(); g.moveTo(192, 34); g.lineTo(192, 104); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createIcons(scene) {
  const mat = new THREE.MeshBasicMaterial({ map: iconTexture(), alphaTest: 0.5, toneMapped: false, fog: false });
  const blocks = ICON_COLS ** 2;
  return [0, 1].map((k) => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + k) / 2);
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 5;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    // per icon: resting x, y, z + sideways offset in icon widths
    return { mesh, at: new Float32Array(N * 4), n: 0, best: new Uint8Array(blocks), slot: new Uint16Array(blocks) };
  });
}

const easeOutBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

export function createCityLayer(scene) {
  const night = { value: 0 };
  const mat = cityMaterial(night);
  const models = createModels();
  const batches = [];
  const batch = (geo, opts) => batches[batches.push(new Batch(scene, geo, mat, opts)) - 1];

  // defs[]: every placeable model. Zones are laid out so def = zoneBase[kind] + (level - 1) * 3 + silhouette.
  const defs = [];
  const def = (model, tints, opts) => defs.push({ ...model, tints, batch: batch(model.geo, opts) }) - 1;
  const colors = (list) => list.map((hex) => new THREE.Color(hex));
  const zoneBase = [], lotDef = [];
  for (const [kind, key] of [[KIND.RES, 'res'], [KIND.COM, 'com'], [KIND.IND, 'ind']]) {
    const tints = colors(TINTS[key]);
    zoneBase[kind] = defs.length;
    for (const level of models[key]) for (const model of level) def(model, tints, { tint: true, seed: true });
  }
  [KIND.RES, KIND.COM, KIND.IND].forEach((kind, k) => { lotDef[kind] = models.lots[k].map((m) => def(m, null, { cast: false })); });
  const parkDef = models.park.map((model) => def(model, null, { seed: true }));
  const coalDef = def(models.coal, null, { seed: true });
  const windDef = def(models.windTower, null, { seed: true });
  const towerDef = def(models.tower, null, { seed: true });
  const rubbleDef = models.rubble.map((model) => def(model));
  const civicDef = [];
  for (const name of ['school', 'clinic', 'police', 'fire', 'pump', 'watertower', 'statue', 'solar', 'university', 'mayor', 'wheel', 'nuclear', 'stadium', 'seaport', 'airport']) {
    civicDef[KIND[name.toUpperCase()]] = def(models[name], null, { seed: true, cap: 4 });
  }
  const rotor = batch(models.windRotor.geo), wheelRotor = batch(models.wheelRotor.geo, { cap: 1 });
  const fly = createPlane(scene, mat);
  const roadBatch = []; // index: avenue * 32 + bridge * 16 + mask
  for (let k = 0; k < 64; k++) roadBatch.push(batch(roadGeometry(k & 15, !!(k & 16), k > 31), { cap: 16, cast: !!(k & 16) })); // only bridges cast
  const railBatch = []; // index: bridge * 16 + mask
  for (let k = 0; k < 32; k++) railBatch.push(batch(railGeometry(k & 15, k > 15), { cap: 16, cast: k > 15 }));
  const crossBatch = [crossingGeometry(ROAD_HALF), crossingGeometry(AVENUE_HALF)].map((g) => batch(g, { cap: 8, cast: false }));
  const stationBatch = batch(stationGeometry(), { cap: 8 });
  const shelterBatch = batch(shelterGeometry(), { cap: 16, tint: true });
  const lineColor = TRANSIT.colors.map((hex) => new THREE.Color(hex));
  const hwyBatch = []; // index: bridge * 8 + vertical * 4 + sides
  for (let k = 0; k < 16; k++) hwyBatch.push(batch(highwayGeometry(!!(k & 4), k & 3, k > 7), { cap: 64, cast: k > 7 }));
  const rampBatch = [rampGeometry(false), rampGeometry(true)].map((g) => batch(g, { cap: 4, cast: false }));

  const transit = createTransit(scene, mat);
  const traffic = createTraffic(scene, mat, false, transit.closed);
  const walkers = createTraffic(scene, mat, true);
  const highway = createHighway(scene, mat);
  const zombies = createZombies(scene, mat);
  const smoke = createSmoke(scene);
  const icons = createIcons(scene);

  // Per-tile render state, kept across syncs so we can tell what changed and animate it.
  const key = new Uint16Array(N); // what was drawn here last sync
  const tDef = new Int16Array(N).fill(-1), tSlot = new Int32Array(N);
  const tCos = new Float32Array(N), tSin = new Float32Array(N), tSy = new Float32Array(N), tScale = new Float32Array(N);
  const popT = new Float32Array(N).fill(1); // 0..1 pop-in progress, 1 = settled
  // road tiles meeting the highway head-on: 1 + the side it is on, + RAMP when drawn as slip roads (see traffic.js)
  const gate = new Int8Array(N);
  let gateN = 0;
  const popList = new Int32Array(N), roadList = new Int32Array(N), rotorList = new Int32Array(N);
  let popN = 0, roadN = 0, rotorN = 0, time = 0, world = null;
  let airport = -1, runwayX = 0, runwayZ = 0, departure = 0;

  // (Re)write the model instance of tile i at pop progress p.
  function place(i, p, x, z) {
    const e = p < 1 ? easeOutBack(p) : 1;
    // turned lawns can overlap at a corner: a hair of height each keeps them from flickering
    const y = tScale[i] === 1 ? 0 : (i % SIZE % 3 + ((i / SIZE) | 0) % 3 * 3) * 0.0012;
    defs[tDef[i]].batch.put(tSlot[i], x, y, z, tCos[i], tSin[i], (0.55 + 0.45 * e) * tScale[i], tSy[i] * e);
  }

  function sync(w) {
    const fresh = w !== world; // new city or load: no pop-in parade
    world = w;
    const { kind, level, variant, terrain, powered, roadAccess } = w;
    for (const bt of batches) bt.reset();
    smoke.reset();
    for (const ic of icons) { ic.n = 0; ic.best.fill(0); }
    roadN = rotorN = 0;
    const previousAirport = airport;
    airport = -1;
    const road = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && kind[y * SIZE + x] === KIND.ROAD;
    const shelter = new Map(); // bus stop tile -> colour of the first line stopping there
    for (const line of w.lines) if (line.mode === 'bus') for (const st of line.stops) if (!shelter.has(st)) shelter.set(st, line.color);
    const hwy = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && kind[y * SIZE + x] === KIND.HIGHWAY;
    // A road at (x, y) meets the highway one step (dx, dy) away head-on: the road arrives from the far side, or
    // is a lone stub. Roads running alongside it stay closed, else each one bends into it like a roundabout.
    const meets = (x, y, dx, dy) => road(x - dx, y - dy) || !(road(x + dy, y + dx) || road(x - dy, y - dx));
    const link = (x, y, dx, dy) => road(x + dx, y + dy) || (hwy(x + dx, y + dy) && meets(x, y, dx, dy));

    gate.fill(0);
    gateN = 0;
    for (let y = 0, i = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i++) {
      const k = kind[i], lv = level[i], v = variant[i];
      let wx = x + 0.5 - SIZE / 2, wz = y + 0.5 - SIZE / 2;
      const now = k | lv << 5 | w.density[i] << 9;
      const changed = key[i] !== now;
      key[i] = now;
      tDef[i] = -1;
      if (k === KIND.NONE) { popT[i] = 1; continue; }

      if (k === KIND.HIGHWAY) {
        const vertical = hwy(x, y - 1) || hwy(x, y + 1);
        const joins = (dx, dy) => road(x + dx, y + dy) && meets(x + dx, y + dy, -dx, -dy);
        const sides = vertical ? (joins(1, 0) ? 1 : 0) | (joins(-1, 0) ? 2 : 0) : (joins(0, 1) ? 1 : 0) | (joins(0, -1) ? 2 : 0);
        const bt = hwyBatch[(terrain[i] === TERRAIN.WATER ? 8 : 0) + (vertical ? 4 : 0) + sides];
        bt.put(bt.slot(), wx, 0, wz, 1, 0, 1, 1);
        popT[i] = 1;
        continue;
      }

      if (k === KIND.ROAD) {
        const mask = (link(x, y, 0, -1) ? 1 : 0) | (link(x, y, 1, 0) ? 2 : 0) | (link(x, y, 0, 1) ? 4 : 0) | (link(x, y, -1, 0) ? 8 : 0);
        const avenue = lv & ROADF.AVENUE ? 1 : 0, ns = lv & ROADF.NS;
        for (let d = 0; d < 4; d++) if (hwy(x + DX[d], y + DZ[d]) && meets(x, y, DX[d], DZ[d])) (gate[i] = d + 1), gateN++;
        const d = gate[i] - 1;
        // a plain street end on land splits into slip roads; junctions, bridges and level crossings stay as they are
        if (d >= 0 && mask === ((1 << d) | (1 << ((d + 2) & 3))) && terrain[i] !== TERRAIN.WATER && !(lv & ROADF.RAILX)) {
          gate[i] |= RAMP;
          rampBatch[avenue].put(rampBatch[avenue].slot(), wx, 0, wz, SIDE_COS[d], SIDE_SIN[d], 1, 1);
        } else {
          const bt = roadBatch[avenue * 32 + mask + (terrain[i] === TERRAIN.WATER ? 16 : 0)];
          bt.put(bt.slot(), wx, 0, wz, 1, 0, 1, 1);
        }
        if (lv & ROADF.RAILX) crossBatch[avenue].put(crossBatch[avenue].slot(), wx, 0, wz, ns ? 0 : 1, ns ? 1 : 0, 1, 1);
        if (shelter.has(i)) {
          let side = 1; // the first side with no road joining, east if every side has one
          for (const d of [1, 2, 3, 0]) if (!(mask >> d & 1)) { side = d; break; }
          const s = shelterBatch.slot();
          shelterBatch.put(s, wx, 0, wz, SIDE_COS[side], SIDE_SIN[side], 1, 1);
          lineColor[shelter.get(i)].toArray(shelterBatch.col, s * 3);
        }
        roadList[roadN++] = i;
        popT[i] = 1;
        continue;
      }

      if (k === KIND.RAIL || k === KIND.STATION) {
        let mask = 0;
        for (let d = 0; d < 4; d++) if (railLink(w, i, d)) mask |= 1 << d;
        if (k === KIND.STATION) {
          const ns = lv & ROADF.NS;
          mask = ns ? 5 : 10; // a station's track always runs straight through
          stationBatch.put(stationBatch.slot(), wx, 0, wz, ns ? 0 : 1, ns ? 1 : 0, 1, 1);
        }
        const bt = railBatch[mask + (terrain[i] === TERRAIN.WATER ? 16 : 0)];
        bt.put(bt.slot(), wx, 0, wz, 1, 0, 1, 1);
        popT[i] = 1;
        continue;
      }

      let d, rot = v & 3, sy = 1, built = true, loose = null;
      const zone = isZone(k);
      const facility = CIVIC.has(k) || k === KIND.PUMP;
      let power = powered[i], access = roadAccess[i];
      if (zone && lv === 0) { d = lotDef[k][w.density[i]]; rot = 0; built = false; }
      else if (zone) {
        d = zoneBase[k] + (lv - 1) * 3 + (v >> 2) % 3;
        sy = 0.9 + ((v * 37) & 15) / 15 * (lv === 1 ? 0.15 : 0.28); // ragged skyline
        if (lv === 1 && k !== KIND.IND || lv === 2 && k === KIND.RES) {
          loose = looseSite(w, i);
          wx += loose.dx;
          wz += loose.dz;
          sy *= loose.scale;
        } else rot = facing(w, i, 1);
      } else if (k === KIND.PARK) d = parkDef[v % 3];
      else if (k === KIND.COAL) d = coalDef;
      else if (k === KIND.WIND) { d = windDef; rotorList[rotorN++] = i; rotor.slot(); }
      else if (k === KIND.TOWER) d = towerDef;
      else if (k === KIND.RUBBLE) { d = rubbleDef[v % 3]; built = false; }
      else {
        const site = buildingSite(w, i);
        if (!site) { popT[i] = 1; continue; }
        d = civicDef[k];
        ({ x: wx, z: wz, rot, power, access } = site);
        if (k === KIND.WHEEL) { rotorList[rotorN++] = i; wheelRotor.slot(); }
        if (k === KIND.AIRPORT && power && access && airport < 0) {
          airport = i; runwayX = wx; runwayZ = wz;
          if (fresh || airport !== previousAirport) departure = time;
        }
      }

      const D = defs[d], bt = D.batch, s = bt.slot();
      tDef[i] = d; tSlot[i] = s; tSy[i] = sy; tScale[i] = loose ? loose.scale : 1;
      tCos[i] = loose ? loose.cos : k === KIND.WIND ? Math.cos(WIND_DIR) : QCOS[rot];
      tSin[i] = loose ? loose.sin : k === KIND.WIND ? Math.sin(WIND_DIR) : QSIN[rot];
      if (fresh || !built) popT[i] = 1;
      else if (changed) popT[i] = 0;
      place(i, popT[i], wx, wz);
      if (bt.tint) D.tints[(v >> 4) % D.tints.length].toArray(bt.col, s * 3);
      if (bt.seed) bt.sd[s] = (zone || facility) && !power ? 0 : (v + 1) / 256;

      if (k === KIND.COAL || k === KIND.NUCLEAR || (k === KIND.IND && lv >= 2 && power)) {
        for (const p of D.smoke) smoke.add(wx + p[0] * tCos[i] + p[2] * tSin[i], p[1] * sy, wz - p[0] * tSin[i] + p[2] * tCos[i], p[3], p[4]);
      }
      if (zone || facility) {
        const both = !power && !access, block = ((y / ICON_BLOCK) | 0) * ICON_COLS + ((x / ICON_BLOCK) | 0);
        const off = 1 + Math.abs(x % ICON_BLOCK - ICON_MID) + Math.abs(y % ICON_BLOCK - ICON_MID);
        for (let t = 0; t < 2; t++) {
          const ic = icons[t];
          if (t ? access : power) continue;
          let o;
          if (facility) o = ic.n++ * 4;
          else {
            if (ic.best[block] && ic.best[block] <= off) continue;
            o = (ic.best[block] ? ic.slot[block] : (ic.slot[block] = ic.n++)) * 4;
            ic.best[block] = off;
          }
          ic.at[o] = wx; ic.at[o + 1] = D.h * sy + 0.3; ic.at[o + 2] = wz;
          ic.at[o + 3] = both ? t - 0.5 : 0; // side by side when both are missing
        }
      }
    }

    popN = 0;
    for (let i = 0; i < N; i++) if (popT[i] < 1) popList[popN++] = i;
    spinRotors();
    for (const bt of batches) bt.upload(true);
    smoke.commit();
    smoke.update(time);
    for (const ic of icons) ic.mesh.count = ic.n;
    highway.setWorld(w);
    highway.setRamps(gate, traffic);
    traffic.setRamps(gate, gateN, highway);
    traffic.setRoads(w, roadList, roadN);
    walkers.setRoads(w, roadList, roadN);
    transit.setWorld(w, transit.crossingsOf(w));
  }

  // Rotor and base batches have identical slot order within each kind.
  function spinRotors() {
    for (let k = 0; k < rotorN; k++) {
      const i = rotorList[k], v = world.variant[i], wheel = world.kind[i] === KIND.WHEEL;
      const m = wheel ? wheelRotor.m : rotor.m, o = tSlot[i] * 16, base = defs[tDef[i]].batch.m;
      const c = tCos[i], s = tSin[i], depth = wheel ? 0 : HUB[2];
      const e = popT[i] < 1 ? easeOutBack(popT[i]) : 1;
      const a = wheel ? time * 0.17 : time * (2.2 + (v & 7) * 0.12) + v, ca = Math.cos(a) * e, sa = Math.sin(a) * e;
      m[o] = c * ca; m[o + 1] = sa; m[o + 2] = -s * ca; m[o + 3] = 0;
      m[o + 4] = -c * sa; m[o + 5] = ca; m[o + 6] = s * sa; m[o + 7] = 0;
      m[o + 8] = s * e; m[o + 9] = 0; m[o + 10] = c * e; m[o + 11] = 0;
      m[o + 12] = base[o + 12] + s * depth; m[o + 13] = (wheel ? WHEEL_HUB : HUB[1]) * e; m[o + 14] = base[o + 14] + c * depth; m[o + 15] = 1;
    }
    rotor.dirty = rotor.n > 0;
    wheelRotor.dirty = wheelRotor.n > 0;
  }

  // Icons face the camera, bob, and keep a roughly constant on-screen size between zoom limits.
  function faceIcons(camera) {
    camera.updateMatrixWorld(); // the camera rig moved it this frame, before the renderer refreshes it
    const cm = camera.matrixWorld.elements, cx = cm[12], cy = cm[13], cz = cm[14];
    for (const ic of icons) {
      const m = ic.mesh.instanceMatrix.array;
      for (let k = 0, o = 0; k < ic.n; k++, o += 16) {
        const x = ic.at[k * 4], y = ic.at[k * 4 + 1], z = ic.at[k * 4 + 2];
        const s = Math.min(1.3, Math.max(0.22, Math.hypot(x - cx, y - cy, z - cz) * 0.015));
        const side = ic.at[k * 4 + 3] * s; // along the camera's right axis
        for (let j = 0; j < 12; j++) m[o + j] = cm[j] * s;
        m[o + 12] = x + cm[0] * side; m[o + 13] = y + s * 0.5 + Math.sin(time * 2.6 + x * 1.7 + z * 2.3) * 0.07; m[o + 14] = z + cm[2] * side; m[o + 15] = 1;
      }
      if (ic.n) {
        ic.mesh.instanceMatrix.clearUpdateRanges();
        ic.mesh.instanceMatrix.addUpdateRange(0, ic.n * 16);
        ic.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  function update(dt, env) {
    if (!world) return;
    time += dt;
    night.value = env.night;

    // While paused nothing may animate, so pending pops just land instead of hanging half-grown.
    for (let k = popN - 1; k >= 0; k--) {
      const i = popList[k];
      popT[i] = dt > 0 ? Math.min(1, popT[i] + dt / POP_TIME) : 1;
      const m = defs[tDef[i]].batch.m, o = tSlot[i] * 16;
      place(i, popT[i], m[o + 12], m[o + 14]);
      if (popT[i] >= 1) popList[k] = popList[--popN];
    }
    if (rotorN) spinRotors();
    fly(time - departure, runwayX, runwayZ, tCos[airport], tSin[airport], airport >= 0 && popT[airport] === 1 && world.operating[KIND.AIRPORT] > 0);
    for (const bt of batches) if (bt.dirty) bt.upload(false);
    transit.check(world); // the sim re-routes lines once a day, without a tile change
    transit.update(dt, env.night, traffic);
    traffic.update(dt, env.night, [traffic, walkers, transit.buses]); // cars queue behind cars and buses and stop for people crossing
    walkers.update(dt, env.night, [traffic]); // people wait for cars, but squeeze past each other
    highway.update(dt, env.night);
    zombies.update(dt, world);
    smoke.setNight(env.night);
    if (dt > 0) smoke.update(time);
    if (env.camera) faceIcons(env.camera);
  }

  return { sync, update, mat, transit };
}
