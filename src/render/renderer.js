import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN, SERVICE, SERVICE_COLORS, FUNDING, ECON, reachOf, inBounds, isZone } from '../sim/constants.js';
import { beside } from '../sim/wishes.js';
import { createCameraRig } from './camera.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { createCityLayer } from './city.js';
import { createDisasters } from './city/disasters.js';
import { createOverlay } from './overlay.js';
import { createBalloons } from './balloons.js';

const PREVIEW_Y = 0.09; // above road and lot decals, below anything with height
const PREVIEW_OK = new THREE.Color('#4fec8c');
const PREVIEW_BAD = new THREE.Color('#ff5a4d');
const MAX_REACH = Math.round(Math.max(...Object.values(SERVICE).map((s) => s.reach)) * FUNDING.max / 100);
const SHAKE_TIME = 1.2;

const GROUND = [0xb4cc85, 0x469eb7, 0x568353];
const LOT = { [KIND.RES]: 0x89d89b, [KIND.COM]: 0x86bcec, [KIND.IND]: 0xf7db8a };
const MAP = {
  [KIND.ROAD]: 0x504d50, [KIND.HIGHWAY]: 0x302e34, [KIND.RAIL]: 0x905b38, [KIND.STATION]: 0xfff1cf,
  [KIND.RES]: 0x239355, [KIND.COM]: 0x316cc0, [KIND.IND]: 0xeaa322, [KIND.PARK]: 0x40763a, [KIND.RUBBLE]: 0x877c70,
};

function mapColor(world, i, muted) {
  const k = world.kind[i], t = world.terrain[i];
  if (muted) {
    if (k === KIND.ROAD || k === KIND.HIGHWAY || k === KIND.RAIL) return 0x847e77;
    if (k) return 0xb9b3a9;
    return t === TERRAIN.WATER ? 0x98b9be : t === TERRAIN.FOREST ? 0xb7bca4 : 0xd6d2c8;
  }
  if (!k) return GROUND[t];
  if (isZone(k) && !world.level[i]) return LOT[k];
  if (MAP[k]) return MAP[k];
  if (ECON.power[k]) return 0xffe349;
  if (ECON.water[k]) return 0x31e0ed;
  if (SERVICE[k] || k === KIND.UNIVERSITY || k === KIND.TOWER) return 0xb04759;
  return 0x8353ad; // landmarks
}

export function createRenderer(canvas) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.0;
  gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap; // soft in r187; PCFSoftShadowMap was removed and only warns

  const scene = new THREE.Scene();
  const rig = createCameraRig(canvas);
  const sky = createSky(scene);
  const balloons = createBalloons(scene);
  let balloonCount = 0;
  const terrain = createTerrain(scene);
  const city = createCityLayer(scene);
  const disasters = createDisasters(scene, city.mat);
  const overlay = createOverlay(scene);
  overlay.patch(city.mat);
  overlay.patch(terrain.landMaterial);
  // what the map view shows: a tint ('city' = none), whether line ribbons show, and which line stands out
  const look = { view: 'city', lines: false, highlight: null };
  let paintedRev = -1, paintedDay = -1, paintedFires = 0, painted = null;
  let map = null, shakeLeft = 0;
  const still = new THREE.Vector3();

  const preview = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, fog: false }),
    N,
  );
  preview.count = 0;
  preview.frustumCulled = false;
  preview.renderOrder = 10;
  // rotation and scale never change, so setPreview only rewrites the translation of each matrix
  for (let i = 0; i < N; i++) preview.setMatrixAt(i, preview.matrix);
  scene.add(preview);

  // One diamond minus its centre (the ordinary green/red placement tile).
  const reach = new THREE.InstancedMesh(
    preview.geometry,
    new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }),
    2 * MAX_REACH * (MAX_REACH + 1),
  );
  reach.visible = reach.frustumCulled = false;
  reach.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  reach.renderOrder = 8;
  scene.add(reach);
  let service = 0, centre = null;

  // Mark useful sites, not placement restrictions: a player can still build the neighbouring road or homes later.
  const sites = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.44, 0.61, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffed83, toneMapped: false, fog: false }),
    N,
  );
  sites.visible = sites.frustumCulled = false;
  scene.add(sites);
  const matrix = new THREE.Matrix4();
  let neighbour = null, shore = false;
  function updateSites() {
    if (service) {
      reach.visible = !!centre;
      sites.visible = false;
      if (!centre) return;
      reach.count = sites.count = 0;
      const radius = reachOf(world, service), bit = SERVICE[service].bit;
      for (let dy = -radius; dy <= radius; dy++) {
        const span = radius - Math.abs(dy);
        for (let dx = -span; dx <= span; dx++) {
          const x = centre.x + dx, y = centre.y + dy;
          if ((!dx && !dy) || !inBounds(x, y)) continue;
          matrix.makeTranslation(x + 0.5 - SIZE / 2, PREVIEW_Y, y + 0.5 - SIZE / 2);
          reach.setMatrixAt(reach.count++, matrix);
          // Gold frames mark homes that would gain this service once the facility operates.
          const i = y * SIZE + x;
          if (world.kind[i] === KIND.RES && !(world.services[i] & bit)) sites.setMatrixAt(sites.count++, matrix);
        }
      }
      reach.instanceMatrix.clearUpdateRanges();
      reach.instanceMatrix.addUpdateRange(0, reach.count * 16);
      reach.instanceMatrix.needsUpdate = true;
      sites.visible = sites.count > 0;
      if (sites.visible) {
        sites.instanceMatrix.clearUpdateRanges();
        sites.instanceMatrix.addUpdateRange(0, sites.count * 16);
        sites.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    sites.visible = shore || !!neighbour;
    if (!sites.visible) return;
    sites.count = 0;
    sites.instanceMatrix.clearUpdateRanges();
    for (let i = 0; i < N; i++) {
      if ((world.kind[i] && world.kind[i] !== KIND.RUBBLE) || world.terrain[i] === TERRAIN.WATER) continue;
      if (!beside(shore ? world.terrain : world.kind, i, shore ? TERRAIN.WATER : neighbour)) continue;
      sites.setMatrixAt(sites.count++, matrix.makeTranslation((i % SIZE) + 0.5 - SIZE / 2, PREVIEW_Y, ((i / SIZE) | 0) + 0.5 - SIZE / 2));
    }
    sites.instanceMatrix.needsUpdate = true;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    gl.setSize(w, h, false);
    rig.setAspect(w / h);
  }
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize); // also catches a pixel-ratio change with no size change
  resize();

  let world = null, syncedWorld = null, syncedRev = -1, time = 0;
  const hit = new THREE.Vector3();

  function syncIfChanged() {
    if (!world || (world === syncedWorld && world.rev === syncedRev)) return;
    syncedWorld = world;
    syncedRev = world.rev;
    terrain.sync(world);
    city.sync(world);
    balloonCount = world.targets?.reduce((n, target) => n + Number(!target), 0) ?? 0;
    updateSites();
  }

  // Views follow the city as it changes: repaint after a build and once a day (traffic and riders move daily).
  function paintIfChanged() {
    if (!world || (world === painted && world.rev === paintedRev && world.day === paintedDay && world.fires.length === paintedFires)) return;
    painted = world;
    paintedRev = world.rev;
    paintedDay = world.day;
    paintedFires = world.fires.length;
    overlay.set(world, look.view, look.lines, look.highlight);
  }

  function mapImage(ctx) {
    paintIfChanged(); // the HUD can ask for the new day before render()
    map ??= ctx.createImageData(SIZE, SIZE);
    const pixels = map.data, tint = overlay.data, muted = overlay.view !== 'city';
    for (let i = 0, o = 0; i < N; i++, o += 4) {
      if (muted && tint[o + 3] !== overlay.muteAlpha) {
        pixels[o] = tint[o];
        pixels[o + 1] = tint[o + 1];
        pixels[o + 2] = tint[o + 2];
      } else {
        const c = mapColor(world, i, muted);
        pixels[o] = c >> 16;
        pixels[o + 1] = (c >> 8) & 255;
        pixels[o + 2] = c & 255;
      }
      pixels[o + 3] = 255;
    }
    if (!muted) for (let n = 0; n < world.fires.length; n++) pixels.set(overlay.burning, world.fires[n].i * 4);
    ctx.putImageData(map, 0, 0);
  }

  function shake() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) shakeLeft = SHAKE_TIME;
  }

  function render(dt, speed) {
    dt = Math.min(dt, 0.1); // a background tab must not come back as one giant step
    const scaled = dt * speed;
    time += scaled;
    syncIfChanged();
    paintIfChanged();
    rig.update(dt);
    sky.update(scaled, rig);
    terrain.update(time);
    balloons(look.view === 'city' ? balloonCount : 0, time);
    city.update(scaled, { night: sky.state.night, time, camera: rig.camera });
    if (world.fires.length || world.storm || disasters.active) disasters.update(scaled, world, time);
    const camera = rig.camera;
    if (shakeLeft <= 0) return gl.render(scene, camera);
    const amplitude = rig.dist * 0.008 * (shakeLeft / SHAKE_TIME) ** 2;
    still.copy(camera.position);
    camera.position.x += Math.sin(shakeLeft * 66) * amplitude;
    camera.position.y += Math.sin(shakeLeft * 48) * amplitude * 0.7;
    camera.position.z += Math.sin(shakeLeft * 87) * amplitude;
    shakeLeft -= dt;
    try {
      gl.render(scene, camera);
    } finally {
      camera.position.copy(still);
      camera.updateMatrixWorld();
    }
  }

  function pick(clientX, clientY) {
    if (!rig.groundPoint(clientX, clientY, hit)) return null;
    const x = Math.floor(hit.x + SIZE / 2), y = Math.floor(hit.z + SIZE / 2);
    return inBounds(x, y) ? { x, y } : null;
  }

  function setPreview(tiles, ok) {
    const n = tiles ? Math.min(tiles.length, N) : 0;
    const m = preview.instanceMatrix.array;
    for (let i = 0; i < n; i++) {
      m[i * 16 + 12] = tiles[i].x + 0.5 - SIZE / 2;
      m[i * 16 + 13] = PREVIEW_Y;
      m[i * 16 + 14] = tiles[i].y + 0.5 - SIZE / 2;
    }
    preview.count = n;
    preview.material.color.copy(ok ? PREVIEW_OK : PREVIEW_BAD);
    if (n) {
      preview.instanceMatrix.clearUpdateRanges();
      preview.instanceMatrix.addUpdateRange(0, n * 16);
      preview.instanceMatrix.needsUpdate = true;
    }
    if (service) {
      centre = n && ok ? tiles[0] : null;
      updateSites();
    }
  }

  return {
    setWorld(next) {
      if (world !== next) {
        setPreview(null, false);
        shakeLeft = 0;
      }
      world = next;
      syncIfChanged();
    },
    render,
    pick,
    focus: rig.focus,
    viewCorners: rig.viewCorners,
    mapImage,
    shake,
    setPreview,
    suggestSites(tool) {
      setPreview(null, false);
      const kind = tool?.kind;
      service = SERVICE[kind] ? kind : 0;
      if (service) {
        reach.material.color.set(service === KIND.POLICE ? '#3450be' : service === KIND.FIRE ? '#d53938' : SERVICE_COLORS[SERVICE[service].bit]);
        reach.material.opacity = 0.48;
      }
      // Ground markings must stay visible even under high-rises and trees.
      preview.material.depthTest = sites.material.depthTest = sites.material.depthWrite = !service;
      sites.material.transparent = !!service;
      sites.renderOrder = service ? 9 : 0;
      shore = !!tool?.shore;
      neighbour = kind === KIND.PARK ? KIND.RES : ECON.power[kind] ? KIND.ROAD : null;
      updateSites();
    },
    /** view: one of VIEWS; lines: show line ribbons outside the transit view; highlight: one line id, or null. */
    setView(view, lines = look.lines, highlight = look.highlight) {
      Object.assign(look, { view, lines, highlight });
      painted = null;
      paintIfChanged();
    },
    get view() {
      return look.view;
    },
    setDraft: overlay.setDraft,
    scene,
    camera: rig.camera,
    // extras, for debugging and tests only
    rig,
    sky,
    city,
    webgl: gl,
  };
}
