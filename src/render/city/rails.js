// Railway pieces: double track for each of the 16 neighbour masks (bit d = track leaves towards DIR d),
// level crossings laid over a road tile, barrier arms, the train station and the bus shelter.
// Each fits one tile, sits on y = 0, and (where it has a direction) runs east-west; instances turn it.
import { builder, LIGHT, TINT } from './build.js';
import { DX, DZ, ROAD_Y, BRIDGE_Y } from './roads.js';

export const TRACK = 0.2; // each track's centre line runs this far either side of the tile's centre line
const GAUGE = 0.045; // half the distance between a track's two rails
const BALLAST = 0x9b948a, BED = 0x8a8378, SLEEPER = 0x6e5a46, STEEL = 0xd0d3d6, DECK = 0xa9a698, PIER = 0x8f8c82;
const BUFFER = 0xd2553f, PANEL = 0xb8b3a6, WHITE = 0xf2efe6, RED = 0xd2453a, POLE = 0x3d4148;
const BED_H = 0.022, SLEEPER_H = 0.012, RAIL_H = 0.014;
/** Height of the rail tops, where wheels run: on land and on a bridge deck. */
export const RAIL_Y = BED_H + SLEEPER_H + RAIL_H, BRIDGE_RAIL_Y = BRIDGE_Y + SLEEPER_H + RAIL_H;
const ARC = 12;

// Box of size `along` x `across` x h, centred `fwd` from the tile centre along d and `side` to its right.
function piece(b, d, fwd, side, along, across, h, y, color) {
  const ns = d % 2 === 0, w = ns ? across : along, l = ns ? along : across;
  const x = DX[d] * fwd - DZ[d] * side, z = DZ[d] * fwd + DX[d] * side;
  if (h) b.box(w, h, l, x, y, z, color);
  else b.flat(w, l, x, y, z, color);
}

// Both tracks from `from` to `to` (distances from the centre along d), sleepers every 0.1.
function straight(b, d, from, to, base) {
  const len = to - from, mid = (from + to) / 2;
  for (const t of [-TRACK, TRACK]) {
    for (let k = from + 0.05; k < to; k += 0.1) piece(b, d, k, t, 0.032, 2 * GAUGE + 0.06, SLEEPER_H, base, SLEEPER);
    for (const g of [-GAUGE, GAUGE]) piece(b, d, mid, t + g, len, 0.012, RAIL_H, base + SLEEPER_H, STEEL);
  }
}

// Two tracks bending round the tile corner between sides d and d + 1: quarter circles of radius 0.5 -+ TRACK.
function curve(b, d, base) {
  const e = (d + 1) & 3;
  const px = (DX[d] + DX[e]) / 2, pz = (DZ[d] + DZ[e]) / 2;
  const ux = -DX[e], uz = -DZ[e], wx = -DX[d], wz = -DZ[d];
  const dir = (t) => {
    const c = Math.cos((t * Math.PI) / 2), s = Math.sin((t * Math.PI) / 2);
    return [c * ux + s * wx, c * uz + s * wz];
  };
  const at = (r, t) => {
    const [x, z] = dir(t);
    return [px + r * x, pz + r * z];
  };
  const out = [];
  const tri = (y, p, q, r) => {
    if ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) < 0) [q, r] = [r, q];
    out.push(p[0], y, p[1], q[0], y, q[1], r[0], y, r[1]);
  };
  const band = (r0, r1, y) => {
    for (let k = 0; k < ARC; k++) {
      const a = k / ARC, z = (k + 1) / ARC;
      tri(y, at(r0, a), at(r1, a), at(r1, z));
      tri(y, at(r0, a), at(r1, z), at(r0, z));
    }
  };
  for (const r of [0.5 - TRACK, 0.5 + TRACK]) {
    for (let k = 0; k < 9; k++) {
      const t = (k + 0.5) / 9, [x, z] = at(r, t), [rx, rz] = dir(t);
      b.box(2 * GAUGE + 0.06, SLEEPER_H, 0.032, x, base, z, SLEEPER, 0, Math.atan2(-rz, rx));
    }
    for (const g of [-GAUGE, GAUGE]) band(r + g - 0.006, r + g + 0.006, base + SLEEPER_H + RAIL_H);
  }
  b.raw(out.splice(0), STEEL);
  return [band, out];
}

export function railGeometry(mask, bridge) {
  const b = builder(3);
  const n = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);
  const base = bridge ? BRIDGE_Y : BED_H;
  let corner = -1;
  for (let d = 0; d < 4; d++) if (mask === ((1 << d) | (1 << ((d + 1) & 3)))) corner = d;
  if (bridge) {
    b.box(0.9, 0.1, 0.9, 0, -0.015, 0, DECK);
    if (mask === 5 || mask === 10) piece(b, mask === 5 ? 0 : 1, 0, 0, 0.22, 0.98, 0.33, -0.36, PIER);
    else b.box(0.4, 0.33, 0.4, 0, -0.36, 0, PIER);
    for (let d = 0; d < 4; d++) if ((mask >> d) & 1) piece(b, d, 0.475, 0, 0.05, 0.9, 0.1, -0.015, DECK);
    for (let d = 0; d < 4; d++) if (!((mask >> d) & 1)) piece(b, d, 0.43, 0, 0.03, 0.9, 0.05, base, POLE); // parapet
  } else if (corner < 0) {
    // a ballast bed under the tracks: a centre square plus an arm to each open side (curves get a band below)
    b.box(0.82, BED_H, 0.82, 0, 0, 0, BALLAST);
    for (let d = 0; d < 4; d++) if ((mask >> d) & 1) piece(b, d, 0.455, 0, 0.09, 0.82, BED_H, 0, BALLAST);
  }
  if (corner >= 0 && !bridge) {
    const [band, out] = curve(b, corner, base);
    band(0.5 - TRACK - 0.12, 0.5 + TRACK + 0.12, BED_H);
    b.raw(out.splice(0), BALLAST);
    band(0.5 - TRACK - 0.13, 0.5 + TRACK + 0.13, 0.004);
    b.raw(out.splice(0), BED);
  } else if (corner >= 0) curve(b, corner, base);
  else if (mask === 5 || mask === 10) straight(b, mask === 5 ? 0 : 1, -0.5, 0.5, base);
  else {
    for (let d = 0; d < 4; d++) if ((mask >> d) & 1) straight(b, d, 0, 0.5, base);
    if (n === 1) {
      // dead end: buffer stops just past the centre
      const d = [0, 1, 2, 3].find((k) => (mask >> k) & 1);
      for (const t of [-TRACK, TRACK]) piece(b, d, -0.04, t, 0.05, 0.13, 0.05, base, BUFFER);
    }
  }
  return b.build();
}

/** Distance from a crossing's centre line to its warning posts, for a road of asphalt half width `half`. */
export const postAt = (half) => Math.min(half + 0.04, 0.45);

// A level crossing over a road tile, track running east-west: rails sunk into concrete panels across the
// asphalt, and a warning post with a crossbuck and red lamps at each corner. half: the road's asphalt half width.
export function crossingGeometry(half) {
  const b = builder(5), y = ROAD_Y + 0.002;
  for (const t of [-TRACK, TRACK]) {
    b.flat(1, 2 * GAUGE + 0.07, 0, y, t, PANEL);
    for (const g of [-GAUGE, GAUGE]) b.flat(1, 0.012, 0, y + 0.002, t + g, STEEL);
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const px = x * postAt(half), pz = z * 0.43;
      b.box(0.018, 0.2, 0.018, px, 0, pz, POLE);
      b.box(0.11, 0.016, 0.006, px, 0.2, pz, WHITE, 0, Math.PI / 4).box(0.11, 0.016, 0.006, px, 0.2, pz, WHITE, 0, -Math.PI / 4);
      b.box(0.022, 0.022, 0.022, px, 0.15, pz - z * 0.012, RED, LIGHT);
    }
  return b.build();
}

/** A barrier arm, pivot at the origin, lying along +x (striped red and white). Length 1; instances scale it. */
export function armGeometry() {
  const b = builder(9);
  for (let k = 0; k < 5; k++) b.box(0.2, 0.016, 0.016, 0.1 + k * 0.2, -0.008, 0, k % 2 ? WHITE : RED);
  return b.build();
}

// Train station, track east-west: side platforms with canopies, and a glazed concourse spanning the tracks
// at the west end that trains run under. The track itself is drawn by the rail batch underneath.
export function stationGeometry() {
  const b = builder(13);
  const PAVE = 0xd9d2c0, EDGE = 0xe8b93a, ROOF = 0x5f6873, GLASS = 0x8cc4e4, WALL = 0xe6e1d4, SIGN = 0x3f7fc0;
  for (const z of [-1, 1]) {
    b.box(0.98, 0.07, 0.13, 0, 0, z * 0.415, PAVE).box(0.98, 0.004, 0.018, 0, 0.07, z * 0.355, EDGE);
    for (const x of [-0.05, 0.2, 0.42]) b.box(0.02, 0.2, 0.02, x, 0.07, z * 0.44, POLE);
    b.box(0.62, 0.018, 0.17, 0.18, 0.27, z * 0.41, ROOF);
    b.box(0.04, 0.03, 0.03, 0.3, 0.24, z * 0.37, 0xfff2c4, LIGHT); // platform lamp
    b.box(0.14, 0.035, 0.008, 0.1, 0.19, z * 0.455, SIGN); // name board
    b.box(0.03, 0.025, 0.06, -0.12, 0.07, z * 0.43, 0x9a6f48); // bench
  }
  // the concourse: walls on the platforms, a glazed hall over the tracks, a clock on each side
  for (const z of [-1, 1]) b.box(0.24, 0.24, 0.05, -0.34, 0.07, z * 0.455, WALL);
  b.box(0.26, 0.12, 0.98, -0.34, 0.3, 0, WALL);
  b.wrap(0.26, 0.98, -0.34, 0, 0.31, 1, 0.1, 2, 6, 0.08, 0.07, GLASS, 15);
  b.hip(0.3, 0.07, 1.0, -0.34, 0.42, 0, ROOF, 0.6);
  for (const f of [1, 3]) b.face(f, -0.34 + (f === 1 ? 0.131 : -0.131), 0.39, 0, 0.06, 0.06, WALL, LIGHT);
  return b.build();
}

// Bus shelter on the pavement at +x, facing the road: glass back, roof, bench, and a sign in the line's colour.
export function shelterGeometry() {
  const b = builder(17);
  const GLASS = 0x8cc4e4, FRAME = 0x4a4f57;
  b.box(0.012, 0.11, 0.2, 0.47, 0.02, 0, GLASS).box(0.07, 0.01, 0.23, 0.45, 0.13, 0, FRAME);
  for (const z of [-0.1, 0.1]) b.box(0.012, 0.11, 0.012, 0.425, 0.02, z, FRAME).box(0.05, 0.11, 0.008, 0.45, 0.02, z, GLASS);
  b.box(0.03, 0.02, 0.16, 0.455, 0.045, 0, 0x9a6f48);
  b.box(0.01, 0.17, 0.01, 0.43, 0.02, 0.16, FRAME).box(0.012, 0.05, 0.05, 0.43, 0.16, 0.16, 0xffffff, TINT);
  b.box(0.03, 0.012, 0.03, 0.45, 0.118, 0, 0xfff2c4, LIGHT);
  return b.build();
}
