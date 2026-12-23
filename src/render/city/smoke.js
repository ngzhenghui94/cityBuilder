// Smoke puffs. Stateless: every puff's position is a pure function of time, so nothing is allocated
// per frame and it freezes exactly when time does.
import * as THREE from 'three';

// shortcut: emitters past MAX are dropped in scan order; sample them evenly if a real city ever gets there
const MAX = 1000, PUFFS = 4;
const WIND_X = 0.55, WIND_Z = 0.25; // drift per unit of rise

export function createSmoke(scene) {
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    // the grey emissive flattens the shading so puffs read as soft smoke, not rocks
    new THREE.MeshLambertMaterial({ emissive: 0x444444, transparent: true, opacity: 0.88 }),
    MAX * PUFFS,
  );
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * PUFFS * 3), 3);
  scene.add(mesh);

  const e = new Float32Array(MAX * 5); // x, y, z, size, phase
  const m = mesh.instanceMatrix.array, col = mesh.instanceColor.array;
  const tones = [new THREE.Color(0xf4f1ea), new THREE.Color(0x6f6b67)]; // steam, soot
  let n = 0;

  return {
    reset() { n = 0; },
    setNight(night) { mesh.material.emissive.setScalar(0.27 - 0.22 * night); },
    add(x, y, z, size, dark) {
      if (n === MAX) return;
      const t = tones[dark];
      for (let k = 0; k < PUFFS; k++) t.toArray(col, (n * PUFFS + k) * 3);
      const o = n++ * 5;
      e[o] = x; e[o + 1] = y; e[o + 2] = z; e[o + 3] = size; e[o + 4] = Math.abs(x * 0.37 + z * 0.61) % 1;
    },
    commit() {
      mesh.count = n * PUFFS;
      mesh.visible = n > 0;
      mesh.instanceColor.needsUpdate = true;
    },
    update(time) {
      if (!n) return;
      for (let i = 0, o = 0; i < n; i++) {
        const x = e[i * 5], y = e[i * 5 + 1], z = e[i * 5 + 2], size = e[i * 5 + 3], ph = e[i * 5 + 4];
        for (let k = 0; k < PUFFS; k++, o += 16) {
          const p = (time * 0.2 + k / PUFFS + ph) % 1;
          const rise = p * (0.4 + 0.3 * size), wob = Math.sin(time * 1.1 + ph * 40 + k * 2.1) * 0.03 * p;
          // swell in, drift, then thin out to nothing
          const s = size * (0.045 + 0.085 * p) * Math.min(1, p * 7) * Math.min(1, (1 - p) * 2.5);
          m[o] = m[o + 5] = m[o + 10] = s;
          m[o + 12] = x + rise * rise * WIND_X + wob;
          m[o + 13] = y + rise;
          m[o + 14] = z + rise * rise * WIND_Z;
          m[o + 15] = 1;
        }
      }
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * PUFFS * 16);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
