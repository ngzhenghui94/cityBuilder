// Tiny low-poly geometry builder: accumulates coloured primitives into one non-indexed BufferGeometry.
// Per-vertex `aGlow` drives the shared city material (see material.js):
//   0 = plain, -1 = takes the per-instance tint, (0..1] = window (random id), 2 = always-on night light.
import * as THREE from 'three';

export const TINT = -1;
export const LIGHT = 2;
const EPS = 0.004; // windows sit this far off their wall to avoid z-fighting

const verts = (geo) => (geo.index ? geo.toNonIndexed() : geo).attributes.position.array;
const BOX = verts(new THREE.BoxGeometry(1, 1, 1));
const BLOB = verts(new THREE.IcosahedronGeometry(1, 0));
// Square-based pyramid / frustum roof: 1x1 base at y = -0.5, apex (or top of relative size t) at y = 0.5.
const hipVerts = (t) => verts(new THREE.CylinderGeometry(t * Math.SQRT1_2, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4));
const FLAT = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5]; // faces up
const QUAD = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
// Unit prisms on a 1x1 base at y = 0. Gable: ridge along x. Wedge (sawtooth): vertical face on +z.
const GABLE_SLOPES = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0,
  0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0];
const GABLE_ENDS = [-0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0];
const WEDGE_FACE = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0.5, -0.5, 0, 0.5, 0.5, 1, 0.5, -0.5, 1, 0.5];
const WEDGE_REST = [0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0.5, 0.5, 0, -0.5, -0.5, 1, 0.5, 0.5, 1, 0.5,
  -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0.5];

export function builder(seed = 7) {
  const pos = [], col = [], glow = [];
  const m = new THREE.Matrix4(); // optional extra transform, applied last (set it, emit, then m.identity())
  const c = new THREE.Color(), v = new THREE.Vector3();
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // scale -> rotate about Y -> translate -> m
  function emit(src, color, g, sx, sy, sz, x, y, z, ry = 0) {
    c.setHex(color);
    const cs = Math.cos(ry), sn = Math.sin(ry);
    for (let i = 0; i < src.length; i += 3) {
      const lx = src[i] * sx, lz = src[i + 2] * sz;
      v.set(lx * cs + lz * sn + x, src[i + 1] * sy + y, -lx * sn + lz * cs + z).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      col.push(c.r, c.g, c.b);
      glow.push(g);
    }
  }

  const b = {
    m, rnd,
    // All primitives: x,z = centre, y = bottom.
    box(w, h, d, x, y, z, color, g = 0, ry = 0) { emit(BOX, color, g, w, h, d, x, y + h / 2, z, ry); return b; },
    flat(w, d, x, y, z, color) { emit(FLAT, color, 0, w, 1, d, x, y, z); return b; },
    // Triangles given as flat [x, y, z, ...] positions, no transform.
    raw(src, color) { emit(src, color, 0, 1, 1, 1, 0, 0, 0); return b; },
    cyl(rTop, rBot, h, x, y, z, color, seg = 8, g = 0) {
      emit(verts(new THREE.CylinderGeometry(rTop, rBot, 1, seg)), color, g, 1, h, 1, x, y + h / 2, z);
      return b;
    },
    blob(r, x, y, z, color, sy = 1) { emit(BLOB, color, 0, r, r * sy, r, x, y, z, rnd() * 6); return b; },
    hip(w, h, d, x, y, z, color, top = 0) { emit(hipVerts(top), color, 0, w, h, d, x, y + h / 2, z); return b; },
    gable(w, h, d, x, y, z, color, ry = 0, end = color, endG = 0) {
      emit(GABLE_SLOPES, color, 0, w, h, d, x, y, z, ry);
      emit(GABLE_ENDS, end, endG, w, h, d, x, y, z, ry);
      return b;
    },
    wedge(w, h, d, x, y, z, color, ry = 0, face = color, faceG = 0) {
      emit(WEDGE_REST, color, 0, w, h, d, x, y, z, ry);
      emit(WEDGE_FACE, face, faceG, w, h, d, x, y, z, ry);
      return b;
    },
    // One upright quad. f = facing: 0 +z, 1 +x, 2 -z, 3 -x. x,y,z = its centre.
    face(f, x, y, z, w, h, color, g = 0) { emit(QUAD, color, g, w, h, 1, x, y, z, f * Math.PI / 2); return b; },
    win(f, x, y, z, w, h, color) { return b.face(f, x, y, z, w, h, color, 0.02 + 0.98 * rnd()); },
    // Window grid on the walls of a w x d box centred at x,z. `faces` is a bitmask of f.
    wrap(w, d, x, z, y0, rows, rowH, colsW, colsD, ww, wh, color, faces = 15) {
      for (let f = 0; f < 4; f++) {
        if (!(faces >> f & 1)) continue;
        const alongX = f % 2 === 0, span = alongX ? w : d, cols = alongX ? colsW : colsD;
        const out = ((alongX ? d : w) / 2 + EPS) * (f < 2 ? 1 : -1);
        for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
          const o = ((k + 0.5) / cols - 0.5) * span;
          b.win(f, alongX ? x + o : x + out, y0 + (r + 0.5) * rowH, alongX ? z + out : z + o, ww, wh, color);
        }
      }
      return b;
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
      g.computeVertexNormals();
      return g;
    },
  };
  return b;
}
export { EPS };
