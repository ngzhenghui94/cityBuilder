// A growable InstancedMesh. sync() rewrites instances from scratch: reset(), slot() per instance, upload().
import * as THREE from 'three';

// Give an instanced mesh white instance colours if it has none. Every instanced mesh on the shared city material
// needs them: three.js re-resolves the shader program each time it draws meshes on one material that differ in it.
export function withColor(mesh) {
  if (!mesh.instanceColor) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
  return mesh;
}

export class Batch {
  constructor(scene, geo, mat, { tint = false, seed = false, cast = true, cap = 32 } = {}) {
    Object.assign(this, { scene, geo, mat, tint, seed, cast, n: 0, cap: 0, mesh: null, dirty: false });
    this.alloc(cap);
  }

  alloc(cap) {
    const old = this.mesh, oldSeed = this.sd;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // instances move every sync; the city is nearly always in view anyway
    mesh.castShadow = this.cast;
    mesh.receiveShadow = true;
    withColor(mesh); // untinted batches stay white
    if (this.seed) {
      this.geo.dispose(); // frees the old per-instance buffer too; the geometry re-uploads on next draw
      this.geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
      this.sd = this.geo.attributes.aSeed.array;
    }
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (this.tint) mesh.instanceColor.array.set(old.instanceColor.array);
      if (this.seed) this.sd.set(oldSeed);
      mesh.count = old.count;
      mesh.visible = old.visible;
      this.scene.remove(old);
      old.dispose();
    }
    this.mesh = mesh;
    this.m = mesh.instanceMatrix.array;
    this.col = this.tint ? mesh.instanceColor.array : null;
    this.cap = cap;
    this.scene.add(mesh);
  }

  reset() { this.n = 0; }
  slot() {
    if (this.n === this.cap) this.alloc(this.cap * 2);
    return this.n++;
  }

  // Y-rotation (cos c, sin s) + scale + translation, written straight into the instance buffer.
  put(k, x, y, z, c, s, sxz, sy) {
    const m = this.m, o = k * 16;
    m[o] = c * sxz; m[o + 1] = 0; m[o + 2] = -s * sxz; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * sxz; m[o + 9] = 0; m[o + 10] = c * sxz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    this.dirty = true;
  }

  // Push the first n instances to the GPU. `all` also sends colours and seeds (after a sync).
  upload(all) {
    const mesh = this.mesh, send = (attr, size) => {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.n * size);
      attr.needsUpdate = true;
    };
    mesh.count = this.n;
    mesh.visible = this.n > 0;
    this.dirty = false;
    if (!this.n) return;
    send(mesh.instanceMatrix, 16);
    if (all && this.tint) send(mesh.instanceColor, 3);
    if (all && this.seed) send(this.geo.attributes.aSeed, 1);
  }
}
