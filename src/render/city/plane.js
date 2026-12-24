import * as THREE from 'three';
import { builder, LIGHT } from './build.js';
import { withColor } from './batch.js';

// In airport space the runway runs west to east. The little planes face +x.
export const RUNWAY = -1.34;
export function airliner(b, accent) {
  const white = 0xfffcf1;
  b.box(0.81, 0.14, 0.14, 0, 0.025, 0, white).blob(0.097, 0.4, 0.09, 0, white, 0.84);
  b.box(0.1, 0.054, 0.145, 0.34, 0.113, 0, 0x344861).box(0.13, 0.2, 0.043, -0.36, 0.13, 0, accent);
  b.box(0.14, 0.03, 0.39, -0.34, 0.12, 0, white);
  for (const s of [-1, 1]) {
    b.box(0.18, 0.044, 0.5, -0.02, 0.08, s * 0.245, white, 0, -s * 0.38);
    b.box(0.14, 0.075, 0.075, 0.07, 0.015, s * 0.22, accent).box(0.06, 0.04, 0.06, -0.11, 0.1, s * 0.47, accent, LIGHT);
  }
}

export function createPlane(scene, mat) {
  const b = builder(), pose = new THREE.Object3D();
  airliner(b, 0xd2553f);
  const mesh = withColor(new THREE.InstancedMesh(b.build(), mat, 1));
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.visible = false;
  scene.add(mesh);

  return function fly(time, x, z, c, s, operating) {
    mesh.visible = operating;
    if (!operating) return;
    x += s * RUNWAY; z += c * RUNWAY;
    // A loop tangent to the strip, bowed towards the centre even for a corner airport.
    // Ease into the takeoff roll and out of the landing, then wait at midfield.
    const t = Math.min(1, time % 39 / 33);
    const a = Math.PI * 2 * t - Math.sin(Math.PI * 2 * t);
    const sin = Math.sin(a), cos = Math.cos(a), turn = 1 - cos;
    const along = x * c - z * s, across = x * s + z * c;
    const radius = (across > 0 ? -1 : 1) * (11 + Math.abs(across) * 0.42);
    const u = 20 * sin - along * 0.65 * turn, v = radius * turn;
    const climb = Math.min(1, Math.max(0, (20 * Math.sqrt(2 * turn) - 0.8) / 10));
    const heading = Math.atan2(radius * sin, 20 * cos - along * 0.65 * sin);
    pose.position.set(x + c * u + s * v, 0.045 + climb * (2 - climb) * 6, z - s * u + c * v);
    pose.rotation.set(Math.sign(radius) * climb * 0.23, Math.atan2(s, c) - heading, sin * (1 - climb) * 1.4, 'YZX');
    pose.updateMatrix();
    mesh.setMatrixAt(0, pose.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  };
}
