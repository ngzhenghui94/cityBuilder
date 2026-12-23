import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIZE, N, idx, inBounds, tileCenter, TERRAIN, KIND } from '../sim/constants.js';

const LAND_DEPTH = 0.3; // land tiles are slabs from y = -LAND_DEPTH up to 0
const WATER_Y = -0.13;
const BASE_DEPTH = 2.2;
const MAX_TREES = N * 4;

const col = (hex) => new THREE.Color(hex);
const GRASS = [col('#7fb565'), col('#8dc070')];
const FOREST_FLOOR = [col('#6ba257'), col('#76ad5f')];
const SAND = [col('#dfcf9d'), col('#e7d8ab')];
const LEAF = [col('#46914f'), col('#76b65a')];

// Cheap deterministic 0..1 hash so trees keep their place across resyncs.
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function tinted(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = col(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function treeGeometries() {
  const trunk = (h) => tinted(new THREE.CylinderGeometry(0.03, 0.045, h, 5).translate(0, h / 2, 0), '#8a6444');
  const pine = mergeGeometries([
    trunk(0.2),
    tinted(new THREE.ConeGeometry(0.21, 0.36, 6).translate(0, 0.32, 0), '#ffffff'),
    tinted(new THREE.ConeGeometry(0.15, 0.32, 6).translate(0, 0.54, 0), '#f4ffe8'),
  ]);
  const round = mergeGeometries([
    trunk(0.26),
    tinted(new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.9, 1).translate(0, 0.4, 0), '#ffffff'),
    tinted(new THREE.IcosahedronGeometry(0.13, 0).translate(0.1, 0.53, 0.04), '#f4ffe8'),
  ]);
  return [pine, round];
}

function waterMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({ color: '#3f9fb5', roughness: 0.45, metalness: 0.05 });
  // Standard lighting, shadows and fog, plus: paler shallows and a foam line by the shore, and slow ripples.
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTile;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTile = (modelMatrix * vec4(position, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform sampler2D uLand; varying vec2 vTile;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float land = texture2D(uLand, vTile / ${SIZE}.0 + 0.5).r; // 0 open water .. 0.5 at the bank
        float ripple = sin(vTile.x * 2.3 + uTime * 0.9) * sin(vTile.y * 2.9 - uTime * 0.7) + sin((vTile.x - vTile.y) * 1.3 + uTime * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.78, 0.76), smoothstep(0.0, 0.5, land) * 0.55);
        diffuseColor.rgb *= 1.0 + 0.07 * ripple;
        float foam = smoothstep(0.30, 0.38, land + 0.035 * ripple);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 0.95), foam * 0.8);`);
  };
  return mat;
}

// Ground, water, forest trees and the diorama base. Nothing man-made (that is the city layer).
export function createTerrain(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const matte = { roughness: 0.95, metalness: 0 };

  // Land: one box per land tile, so banks and map edges get real sides.
  const land = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, LAND_DEPTH, 1).translate(0, -LAND_DEPTH / 2, 0),
    new THREE.MeshStandardMaterial(matte),
    N,
  );
  land.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  land.receiveShadow = true;
  land.frustumCulled = false;

  const landMask = new THREE.DataTexture(new Uint8Array(N), SIZE, SIZE, THREE.RedFormat);
  landMask.magFilter = landMask.minFilter = THREE.LinearFilter;
  const uniforms = { uTime: { value: 0 }, uLand: { value: landMask } };
  const waterDepth = LAND_DEPTH + WATER_Y;
  const water = new THREE.Mesh(
    // a hair smaller than the map so its sides never z-fight with the land slabs on the map edge
    new THREE.BoxGeometry(SIZE - 0.02, waterDepth, SIZE - 0.02).translate(0, WATER_Y - waterDepth / 2, 0),
    waterMaterial(uniforms),
  );
  water.receiveShadow = true;

  // Plinth under the map, standing on a big matte "table" that fades into the fog.
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(SIZE + 1.2, BASE_DEPTH, SIZE + 1.2).translate(0, -LAND_DEPTH - BASE_DEPTH / 2, 0),
    new THREE.MeshStandardMaterial({ color: '#8d6f55', ...matte }),
  );
  base.castShadow = base.receiveShadow = true;
  const table = new THREE.Mesh(
    new THREE.CircleGeometry(700, 48).rotateX(-Math.PI / 2).translate(0, -LAND_DEPTH - BASE_DEPTH, 0),
    new THREE.MeshStandardMaterial({ color: '#d8cdb8', ...matte }),
  );
  table.receiveShadow = true;

  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, ...matte });
  const trees = treeGeometries().map((geo) => {
    const mesh = new THREE.InstancedMesh(geo, treeMat, MAX_TREES);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TREES * 3), 3);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  });
  group.add(land, water, base, table, ...trees);

  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), tmp = new THREE.Color();

  const isWater = (world, x, y) => inBounds(x, y) && world.terrain[idx(x, y)] === TERRAIN.WATER;
  const nearWater = (world, x, y) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isWater(world, x + dx, y + dy)) return true;
    return false;
  };

  // What the land and trees show per tile: the terrain, plus 4 if forest trees stand on it (nothing built there).
  // Buildings change almost daily while this rarely does, so sync skips the rebuild when no tile's look changed.
  const shown = new Uint8Array(N);
  let shownWorld = null;

  function sync(world) {
    let same = world === shownWorld;
    for (let i = 0; i < N; i++) {
      const t = world.terrain[i], look = t | (t === TERRAIN.FOREST && world.kind[i] === KIND.NONE ? 4 : 0);
      if (shown[i] !== look) (shown[i] = look), (same = false);
    }
    if (same) return;
    shownWorld = world;
    let lands = 0;
    const count = [0, 0];
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const i = idx(x, y), terrain = world.terrain[i], v = world.variant[i];
        landMask.image.data[i] = terrain === TERRAIN.WATER ? 0 : 255;
        if (terrain === TERRAIN.WATER) continue;
        const [wx, wz] = tileCenter(x, y);

        const pair = nearWater(world, x, y) ? SAND : terrain === TERRAIN.FOREST ? FOREST_FLOOR : GRASS;
        tmp.lerpColors(pair[0], pair[1], v / 255).toArray(land.instanceColor.array, lands * 3);
        land.setMatrixAt(lands++, m4.makeTranslation(wx, 0, wz));

        // a forest tile that has been built on keeps no trees, whatever the sim does with its terrain
        if (terrain !== TERRAIN.FOREST || world.kind[i] !== KIND.NONE) continue;
        for (let t = 0, n = 2 + (v % 3); t < n; t++) {
          const h = i * 4 + t;
          const type = hash(h + 0.5) < 0.6 ? 0 : 1;
          const mesh = trees[type], at = count[type]++;
          // one tree per quadrant, jittered, so they never overlap
          const q = (t + v) & 3;
          pos.set(wx + ((q & 1) - 0.5) * 0.5 + (hash(h) - 0.5) * 0.3, 0, wz + ((q >> 1) - 0.5) * 0.5 + (hash(h + 0.25) - 0.5) * 0.3);
          const size = 0.8 + hash(h + 0.75) * 0.6;
          scl.set(size, size * (0.9 + hash(h + 0.1) * 0.35), size);
          mesh.setMatrixAt(at, m4.compose(pos, quat.setFromAxisAngle(Y, hash(h + 0.6) * 6.283), scl));
          tmp.lerpColors(LEAF[0], LEAF[1], hash(h + 0.9)).toArray(mesh.instanceColor.array, at * 3);
        }
      }
    }
    land.count = lands;
    land.instanceMatrix.needsUpdate = land.instanceColor.needsUpdate = landMask.needsUpdate = true;
    trees.forEach((mesh, type) => {
      mesh.count = count[type];
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    });
  }

  function update(time) {
    uniforms.uTime.value = time;
  }

  return { sync, update, landMaterial: land.material };
}
