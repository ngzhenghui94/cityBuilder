// Shambling zombies. The sim moves each one a whole tile per day; here they walk there smoothly,
// arms out, swaying. Render positions are kept per zombie id so a kill does not make others jump.
import * as THREE from 'three';
import { SIZE, KIND, ZOMBIE } from '../../sim/constants.js';
import { builder } from './build.js';
import { withColor } from './batch.js';

const WALK = 1.9; // tiles per game second: a little faster than one tile per day, so they keep up
const TRAIL = 0.5; // seconds a shot trail stays visible
const SCALE = 1.6; // larger than life, or they vanish at city zoom
const SKIN = 0x8fb06a, SHIRT = 0x4d6a8a, PANTS = 0x4a3f36;

function zombieGeometry() {
  const b = builder(61);
  for (const x of [-0.035, 0.035]) b.box(0.045, 0.12, 0.05, x, 0, 0, PANTS);
  b.box(0.13, 0.13, 0.08, 0, 0.12, 0, SHIRT).box(0.08, 0.08, 0.08, 0, 0.255, 0.01, SKIN);
  for (const x of [-0.085, 0.085]) b.box(0.04, 0.04, 0.14, x, 0.2, 0.08, SKIN); // arms reaching forward
  b.box(0.015, 0.015, 0.006, -0.02, 0.29, 0.052, 0xd23c2c).box(0.015, 0.015, 0.006, 0.02, 0.29, 0.052, 0xd23c2c);
  return b.build();
}

export function createZombies(scene, mat) {
  const mesh = withColor(new THREE.InstancedMesh(zombieGeometry(), mat, ZOMBIE.max));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  scene.add(mesh);

  // Shot trails: a zombie that vanishes within reach of a watchtower was shot, so draw a fading
  // beam from the tower's lamp to it. A beam is a unit box stretched along z; it thins out as it ages.
  // (GL lines are always 1 px wide, which vanished against the daytime ground.)
  const pos = new Float32Array(ZOMBIE.max * 6), age = new Float32Array(ZOMBIE.max);
  const trails = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false, fog: false }),
    ZOMBIE.max,
  );
  trails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  trails.frustumCulled = false;
  trails.count = 0;
  scene.add(trails);
  const beam = new THREE.Object3D(), end = new THREE.Vector3();
  let trailN = 0;

  function shotFrom(world, p) {
    if (trailN === ZOMBIE.max) return;
    let best = -1, bestD = (ZOMBIE.range + 0.75) ** 2;
    for (let i = 0; i < world.kind.length; i++) {
      if (world.kind[i] !== KIND.TOWER) continue;
      const d = ((i % SIZE) + 0.5 - SIZE / 2 - p.x) ** 2 + (((i / SIZE) | 0) + 0.5 - SIZE / 2 - p.z) ** 2;
      if (d < bestD) (bestD = d), (best = i);
    }
    if (best < 0) return;
    pos.set([(best % SIZE) + 0.5 - SIZE / 2, 0.83, ((best / SIZE) | 0) + 0.5 - SIZE / 2, p.x, 0.3, p.z], trailN * 6);
    age[trailN++] = 0;
  }

  function fadeTrails(dt) {
    for (let k = trailN - 1; k >= 0; k--) {
      age[k] += dt;
      if (age[k] < TRAIL) continue;
      trailN--; // move the last trail into this slot
      pos.copyWithin(k * 6, trailN * 6, trailN * 6 + 6);
      age[k] = age[trailN];
    }
    for (let k = 0; k < trailN; k++) {
      const o = k * 6, w = 0.07 * (1 - age[k] / TRAIL);
      beam.position.set(pos[o], pos[o + 1], pos[o + 2]);
      end.set(pos[o + 3], pos[o + 4], pos[o + 5]);
      beam.lookAt(end);
      beam.scale.set(w, w, beam.position.distanceTo(end));
      beam.updateMatrix();
      trails.setMatrixAt(k, beam.matrix);
    }
    trails.count = trailN;
    if (trailN) trails.instanceMatrix.needsUpdate = true;
  }

  const at = new Map(); // id -> { x, z, h, seen }
  const dummy = new THREE.Object3D();
  dummy.scale.setScalar(SCALE);
  let time = 0, frame = 0, last = null;

  return {
    update(dt, world) {
      time += dt;
      frame++;
      if (world !== last) at.clear(); // new city or load: nobody was shot
      last = world;
      fadeTrails(dt);
      const list = world.zombies;
      for (let k = 0; k < list.length; k++) {
        const z = list[k], tx = z.x + 0.5 - SIZE / 2, tz = z.y + 0.5 - SIZE / 2;
        let p = at.get(z.id);
        if (!p) at.set(z.id, (p = { x: tx, z: tz, h: 0, seen: 0 }));
        const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
        if (d > 2.5) (p.x = tx), (p.z = tz); // loaded save or a long pause: no sliding across the map
        else if (d > 1e-3) {
          const s = Math.min(1, (WALK * dt) / d);
          p.x += dx * s;
          p.z += dz * s;
          p.h = Math.atan2(dx, dz);
        }
        p.seen = frame;
        const phase = time * 5 + z.id * 1.7;
        dummy.position.set(p.x, Math.abs(Math.sin(phase)) * 0.02, p.z);
        dummy.rotation.set(0.12, p.h, Math.sin(phase) * 0.12, 'YXZ');
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
      }
      for (const [id, p] of at) {
        if (p.seen === frame) continue;
        at.delete(id);
        shotFrom(world, p);
      }
      mesh.count = list.length;
      if (list.length) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
