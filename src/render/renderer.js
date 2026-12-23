import * as THREE from 'three';
import { SIZE, N, KIND, TERRAIN, SERVICE_REACH, SERVICE_COLORS, inBounds, tileCenter } from '../sim/constants.js';
import { beside } from '../sim/wishes.js';
import { createCameraRig } from './camera.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { createCityLayer } from './city.js';
import { createOverlay } from './overlay.js';
import { createBalloons } from './balloons.js';

const PREVIEW_Y = 0.09; // above road and lot decals, below anything with height
const PREVIEW_OK = new THREE.Color('#4fec8c');
const PREVIEW_BAD = new THREE.Color('#ff5a4d');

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
  const overlay = createOverlay(scene);
  overlay.patch(city.mat);
  overlay.patch(terrain.landMaterial);
  // what the map view shows: a tint ('city' = none), whether line ribbons show, and which line stands out
  const look = { view: 'city', lines: false, highlight: null };
  let paintedRev = -1, paintedDay = -1, painted = null;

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
    2 * SERVICE_REACH * (SERVICE_REACH + 1),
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
  let neighbour = null;
  function updateSites() {
    if (service) {
      reach.visible = !!centre;
      sites.visible = false;
      if (!centre) return;
      reach.count = sites.count = 0;
      for (let dy = -SERVICE_REACH; dy <= SERVICE_REACH; dy++) {
        const span = SERVICE_REACH - Math.abs(dy);
        for (let dx = -span; dx <= span; dx++) {
          const x = centre.x + dx, y = centre.y + dy;
          if ((!dx && !dy) || !inBounds(x, y)) continue;
          matrix.makeTranslation(x + 0.5 - SIZE / 2, PREVIEW_Y, y + 0.5 - SIZE / 2);
          reach.setMatrixAt(reach.count++, matrix);
          // Gold frames mark homes that would gain this service once the facility operates.
          const i = y * SIZE + x;
          if (world.kind[i] === KIND.RES && !(world.services[i] & service)) sites.setMatrixAt(sites.count++, matrix);
        }
      }
      reach.instanceMatrix.needsUpdate = true;
      sites.visible = sites.count > 0;
      if (sites.visible) {
        sites.instanceMatrix.clearUpdateRanges();
        sites.instanceMatrix.addUpdateRange(0, sites.count * 16);
        sites.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    sites.visible = !!neighbour;
    if (!sites.visible) return;
    sites.count = 0;
    sites.instanceMatrix.clearUpdateRanges();
    for (let i = 0; i < N; i++) {
      if (world.kind[i] || world.terrain[i] === TERRAIN.WATER || !beside(world.kind, i, neighbour)) continue;
      const [x, z] = tileCenter(i % SIZE, Math.floor(i / SIZE));
      sites.setMatrixAt(sites.count++, matrix.makeTranslation(x, PREVIEW_Y, z));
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
    if (!world || (world === painted && world.rev === paintedRev && world.day === paintedDay)) return;
    painted = world;
    paintedRev = world.rev;
    paintedDay = world.day;
    overlay.set(world, look.view, look.lines, look.highlight);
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
    gl.render(scene, rig.camera);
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
      const [wx, wz] = tileCenter(tiles[i].x, tiles[i].y);
      m[i * 16 + 12] = wx;
      m[i * 16 + 13] = PREVIEW_Y;
      m[i * 16 + 14] = wz;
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
      if (world !== next) setPreview(null, false);
      world = next;
      syncIfChanged();
    },
    render,
    pick,
    setPreview,
    suggestSites(tool) {
      setPreview(null, false);
      const kind = tool?.kind;
      service = kind === KIND.SCHOOL ? 1 : kind === KIND.CLINIC ? 2 : 0;
      if (service) {
        reach.material.color.set(SERVICE_COLORS[service]);
        reach.material.opacity = 0.48;
      }
      // Ground markings must stay visible even under high-rises and trees.
      preview.material.depthTest = sites.material.depthTest = sites.material.depthWrite = !service;
      sites.material.transparent = !!service;
      sites.renderOrder = service ? 9 : 0;
      neighbour = kind === KIND.PARK ? KIND.RES : kind === KIND.WIND || kind === KIND.COAL ? KIND.ROAD : null;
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
