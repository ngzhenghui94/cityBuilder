// Map views and transit maps.
// A view tints whole tiles: a texture with one pixel per tile, sampled by world position in the city and land shaders, so roads,
// buildings, ground and vehicles all take their tile's colour. Lines are drawn as floating ribbons in their
// colour with a pin at every stop, and the route being drawn with the line tool the same way, in white.
import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN, TRANSIT, SERVICE, SERVICE_COLORS, CIVIC, ECON, isZone } from '../sim/constants.js';
import { load } from '../sim/transport.js';

export const VIEW_LEGENDS = {
  city: [],
  traffic: [['Free', '#4caf50'], ['Busy', '#e5c13b'], ['Slow', '#ee8a2f'], ['Jammed', '#d83c2f']],
  transit: [['Walk to bus', '#e2a63b'], ['Walk to train', '#3f7fc0']],
  land: [['Low', '#c23b2f'], ['Average', '#e8d25a'], ['High', '#2f8f4e']],
  pollution: [['Clean', '#e9e4d4'], ['Moderate', '#c9a86a'], ['Heavy', '#4a2f3a']],
  services: ['Neither', 'School only', 'Clinic only', 'Both'].map((label, i) => [label, SERVICE_COLORS[i]]),
  power: [['Powered', '#28975c'], ['No power', '#d53938'], ['Plant', '#ffc338'], ['Grid road', '#a1df93']],
  water: [['Watered', '#317bc4'], ['Dry', '#d53938'], ['Water source', '#35e5f0']],
  crime: [['Calm', '#329c76'], ['Moderate', '#ecd25d'], ['High', '#e97a31'], ['Severe', '#b62343'], ['Police', '#3450be']],
  fire: [['Covered', '#339769'], ['Uncovered', '#e8b247'], ['High risk', '#be3041'], ['Burning', '#ff650e'], ['Fire station', '#7845be']],
};
export const VIEWS = Object.keys(VIEW_LEGENDS);
const RIBBON_Y = 0.26, PIN_Y = 0.75, MAX_SEGS = 4096, MAX_PINS = 512;

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const MUTE = [214, 210, 200]; // everything a view is not about
const MUTE_ALPHA = 0.55;
const NIGHT_KEYS = new Set(['services', 'power', 'water', 'crime', 'fire']);
const palette = (view) => VIEW_LEGENDS[view].map(([, css]) => rgb(parseInt(css.slice(1), 16)));
const LOADS = palette('traffic'), SERVICES = palette('services');
const [AMBER, BLUE] = palette('transit');
const [LOW, AVERAGE, HIGH] = palette('land');
const [CLEAN, MODERATE, HEAVY] = palette('pollution');
const [POWERED, OUTAGE, PLANT, GRID] = palette('power');
const [WATERED, DRY, SOURCE] = palette('water');
const [CALM, UNEASY, UNSAFE, SEVERE, POLICE] = palette('crime');
const [COVERED, UNCOVERED, RISK, BURNING, STATION] = palette('fire');
const lerp3 = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
// colour at v along [[value, rgb], ...]
function ramp(stops, v) {
  for (let k = 1; k < stops.length; k++)
    if (v <= stops[k][0]) return lerp3(stops[k - 1][1], stops[k][1], (v - stops[k - 1][0]) / (stops[k][0] - stops[k - 1][0]));
  return stops[stops.length - 1][1];
}
const LAND = [[0, LOW], [70, rgb(0xe58f3a)], [100, AVERAGE], [140, rgb(0x7fbf4d)], [190, HIGH]];
const SMOG = [[0, CLEAN], [30, MODERATE], [80, rgb(0x8a5a3a)], [160, HEAVY]];
const CRIME = [[0, CALM], [20, UNEASY], [41, UNSAFE], [85, SEVERE]];
// colour per byte value, so a repaint allocates nothing
const lut = (stops) => Array.from({ length: 256 }, (_, v) => ramp(stops, v));
const LAND_LUT = lut(LAND), SMOG_LUT = lut(SMOG), CRIME_LUT = lut(CRIME);

function ribbonMesh(scene, max, geo, opacity = 1) {
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false, fog: false, transparent: opacity < 1, opacity }), max);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.renderOrder = 6;
  scene.add(mesh);
  return mesh;
}

export function createOverlay(scene) {
  const data = new Uint8Array(N * 4);
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const uniforms = { uOverlay: { value: tex }, uOverlayOn: { value: 0 } };

  /** Let a material take the view's tint (chains any onBeforeCompile it already has). */
  function patch(mat) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev?.call(mat, sh, r);
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vOvXZ;').replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 ovP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          ovP = instanceMatrix * ovP;
        #endif
        vOvXZ = (modelMatrix * ovP).xz;`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vOvXZ;\nuniform sampler2D uOverlay;\nuniform float uOverlayOn;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec4 ov = vec4(0.0);
          if (uOverlayOn > 0.5) {
            ov = texture2D(uOverlay, (vOvXZ + ${SIZE / 2}.0) / ${SIZE}.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, ov.rgb, ov.a);
          }`,
        )
        // Keep highlighted tiles readable in moonlight without brightening unrelated tiles.
        .replace(
          '#include <tonemapping_fragment>',
          `#include <tonemapping_fragment>
          if (uOverlayOn > 1.5 && ov.a > 0.6) gl_FragColor.rgb = mix(gl_FragColor.rgb, ov.rgb, ov.a * 0.75);`,
        );
    };
  }

  const ribbonGeo = new THREE.BoxGeometry(1, 1, 1);
  const pinGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16).translate(0, 0.04, 0);
  const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 6).translate(0, 0.5, 0);
  const lines = { seg: ribbonMesh(scene, MAX_SEGS, ribbonGeo), pin: ribbonMesh(scene, MAX_PINS, pinGeo), stem: ribbonMesh(scene, MAX_PINS, stemGeo, 0.7) };
  const draft = { seg: ribbonMesh(scene, 1024, ribbonGeo, 0.92), pin: ribbonMesh(scene, 64, pinGeo), stem: ribbonMesh(scene, 64, stemGeo, 0.7) };
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  let view = 'city', shownLines = false;

  function paint(world) {
    const { kind, terrain, landValue, pollution, cover } = world;
    for (let i = 0; i < N; i++) {
      let c = MUTE, a = MUTE_ALPHA;
      const k = kind[i], water = terrain[i] === TERRAIN.WATER, road = k === KIND.ROAD;
      if (view === 'traffic') {
        if (road && world.traffic[i]) {
          const r = load(world, i);
          c = LOADS[r < 0.5 ? 0 : r < 0.85 ? 1 : r < 1.2 ? 2 : 3];
          a = 0.85;
        }
      } else if (view === 'transit') {
        if (cover[i] === 2) (c = BLUE), (a = 0.5);
        else if (cover[i] === 1) (c = AMBER), (a = 0.45);
      } else if (view === 'land') {
        if (!water && !road && kind[i] !== KIND.HIGHWAY) (c = LAND_LUT[landValue[i]]), (a = 0.62);
      } else if (view === 'pollution') {
        if (!water) (c = SMOG_LUT[pollution[i]]), (a = pollution[i] > 3 ? 0.65 : 0.5);
      } else if (view === 'services') {
        if (k === KIND.RES) (c = SERVICES[world.services[i] & 3]), (a = 0.9);
        else if (k === KIND.SCHOOL || k === KIND.CLINIC) (c = SERVICES[SERVICE[k].bit]), (a = 0.65);
      } else if (k !== KIND.NONE && k !== KIND.HIGHWAY) {
        const rubble = k === KIND.RUBBLE; // carries the mains, but nothing stands there
        if (view === 'power') {
          if (ECON.power[k]) c = PLANT;
          else if (road || rubble) c = world.powerGrid[i] ? GRID : MUTE;
          else if (world.powered[i]) c = POWERED;
          else if (isZone(k) || CIVIC.has(k) || k === KIND.PUMP) c = OUTAGE; // parks and rails do fine in the dark
        } else if (view === 'water') {
          if (ECON.water[k]) c = SOURCE;
          else if (world.watered[i]) c = WATERED;
          else if (isZone(k) && world.level[i] > 1) c = DRY;
        } else if (!rubble && (!isZone(k) || world.level[i])) {
          if (view === 'crime') c = k === KIND.POLICE ? POLICE : CRIME_LUT[world.crime[i]];
          else if (k === KIND.FIRE) c = STATION;
          else if (world.services[i] & SERVICE[KIND.FIRE].bit) c = COVERED;
          else c = k === KIND.IND || k === KIND.COAL ? RISK : UNCOVERED;
        }
        if (c !== MUTE) a = 0.9;
      }
      const o = i * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = a * 255;
    }
    // Forest fires have no building; burning overrides every coverage colour.
    if (view === 'fire') {
      for (let n = 0; n < world.fires.length; n++) {
        const o = world.fires[n].i * 4;
        data.set(BURNING, o);
        data[o + 3] = 255;
      }
    }
    tex.needsUpdate = true;
  }

  // Ribbons along each path (tile index lists) and pins at the stops, into the mesh set `set`.
  function ribbons(set, paths) {
    let ns = 0, np = 0;
    const share = new Map(); // tile -> lines through it so far, to set side by side
    paths.forEach(({ path, stops, color, loop }, li) => {
      col.set(color);
      const off = (li % 4) * 0.07 - 0.1;
      const n = loop ? path.length : path.length - 1;
      for (let k = 0; k < n && ns < MAX_SEGS; k++) {
        const a = path[k], b = path[(k + 1) % path.length];
        if (a === b) continue;
        const ax = (a % SIZE) + 0.5 - SIZE / 2, az = ((a / SIZE) | 0) + 0.5 - SIZE / 2;
        const bx = (b % SIZE) + 0.5 - SIZE / 2, bz = ((b / SIZE) | 0) + 0.5 - SIZE / 2;
        const along = ax === bx; // north-south segment
        const key = a < b ? a * N + b : b * N + a;
        if (share.get(key) === li) continue; // there and back again: one ribbon
        share.set(key, li);
        m4.makeScale(along ? 0.09 : 1.09, 0.03, along ? 1.09 : 0.09).setPosition((ax + bx) / 2 + (along ? off : 0), RIBBON_Y, (az + bz) / 2 + (along ? 0 : off));
        set.seg.setMatrixAt(ns, m4);
        set.seg.setColorAt(ns++, col);
      }
      for (const s of stops) {
        if (np >= MAX_PINS) break;
        const x = (s % SIZE) + 0.5 - SIZE / 2, z = ((s / SIZE) | 0) + 0.5 - SIZE / 2;
        set.pin.setMatrixAt(np, m4.makeTranslation(x, PIN_Y, z));
        set.pin.setColorAt(np, col);
        set.stem.setMatrixAt(np, m4.makeScale(1, PIN_Y, 1).setPosition(x, 0, z));
        set.stem.setColorAt(np++, col);
      }
    });
    for (const [mesh, n] of [[set.seg, ns], [set.pin, np], [set.stem, np]]) {
      mesh.count = n;
      if (!n) continue;
      // send only the instances in use: the buffers are sized for the biggest network
      for (const [attr, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * size);
        attr.needsUpdate = true;
      }
    }
  }

  return {
    patch,
    data, muteAlpha: Math.floor(MUTE_ALPHA * 255), burning: BURNING,
    get view() {
      return view;
    },
    /** Re-tint for view `v` ('city' clears it) and show or hide line ribbons (shown in the transit view or when asked). */
    set(world, v, showLines, highlight = null) {
      view = VIEWS.includes(v) ? v : 'city';
      uniforms.uOverlayOn.value = view === 'city' ? 0 : NIGHT_KEYS.has(view) ? 2 : 1;
      if (view !== 'city') paint(world);
      shownLines = showLines || view === 'transit';
      const paths = shownLines
        ? world.lines.filter((l) => l.ok && (highlight === null || l.id === highlight)).map((l) => ({ path: l.path, stops: l.stops, color: TRANSIT.colors[l.color], loop: true }))
        : [];
      ribbons(lines, paths);
    },
    /** The route being drawn: path tiles and stop tiles, or null to clear. */
    setDraft(path, stops, color = '#ffffff') {
      ribbons(draft, path || stops?.length ? [{ path: path || [], stops: stops || [], color, loop: !!path }] : []);
    },
  };
}
