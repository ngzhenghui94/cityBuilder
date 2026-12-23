// Road tile geometry for each of the 16 neighbour masks (bit d set = connected towards DIR d),
// as a land piece and as a bridge piece.
import { builder } from './build.js';

export const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0]; // N, E, S, W in tile space (y maps to z)
export const ROAD_Y = 0.03, BRIDGE_Y = 0.085; // driving surface heights
const ASPHALT = 0x585d66, KERB = 0xb9b4a4, DASH = 0xe9e3cf, DECK = 0xa9a698, RAIL = 0xc8553d, POST = 0xe8e0cc, PIER = 0x8f8c82;
const CENTRE = 0xe8c14a; // an avenue's double centre line
// asphalt half width; the rest of the tile is kerb. Avenues are four lanes and nearly fill the tile.
export const ROAD_HALF = 0.35, AVENUE_HALF = 0.43;
let HALF = ROAD_HALF;
const KERB_H = 0.045;
const ARC = 12; // segments per quarter circle

// A 2-way corner on land (open towards d and d + 1): a quarter circle around the tile corner between
// those two sides, so wandering streets read as curves instead of right-angle zigzags.
function curveGeometry(d, avenue) {
  const e = (d + 1) & 3;
  const px = (DX[d] + DX[e]) / 2, pz = (DZ[d] + DZ[e]) / 2; // pivot: the tile corner between the open sides
  const ux = -DX[e], uz = -DZ[e], wx = -DX[d], wz = -DZ[d]; // t = 0 ends on side d, t = 1 on side e
  const at = (r, t) => {
    const c = Math.cos((t * Math.PI) / 2), s = Math.sin((t * Math.PI) / 2);
    return [px + r * (c * ux + s * wx), pz + r * (c * uz + s * wz)];
  };
  const b = builder();
  const out = [];
  const tri = (y, p, q, r) => {
    if ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) < 0) [q, r] = [r, q]; // face up
    out.push(p[0], y, p[1], q[0], y, q[1], r[0], y, r[1]);
  };
  const band = (r0, r1, t0, t1, y, n) => {
    for (let k = 0; k < n; k++) {
      const a = t0 + ((t1 - t0) * k) / n, z = t0 + ((t1 - t0) * (k + 1)) / n;
      tri(y, at(r0, a), at(r1, a), at(r1, z));
      tri(y, at(r0, a), at(r1, z), at(r0, z));
    }
  };
  const draw = (color) => b.raw(out.splice(0), color);
  band(0.5 - HALF, 0.5 + HALF, 0, 1, ROAD_Y, ARC);
  draw(ASPHALT);
  if (avenue) {
    for (const r of [0.475, 0.525]) band(r - 0.008, r + 0.008, 0, 1, ROAD_Y + 0.004, ARC);
    draw(CENTRE);
    for (const r of [0.29, 0.71]) for (const [t0, t1] of [[0.1, 0.32], [0.68, 0.9]]) band(r - 0.012, r + 0.012, t0, t1, ROAD_Y + 0.004, 3);
  } else for (const [t0, t1] of [[0.1, 0.32], [0.68, 0.9]]) band(0.4825, 0.5175, t0, t1, ROAD_Y + 0.004, 3);
  draw(DASH);
  // pavement: the sliver inside the bend, and the outside of the bend out to the far corner
  band(0, 0.5 - HALF, 0, 1, KERB_H, ARC);
  const far = [px + ux + wx, pz + uz + wz], r = 0.5 + HALF;
  for (let k = 0; k < ARC; k++) tri(KERB_H, far, at(r, k / ARC), at(r, (k + 1) / ARC));
  tri(KERB_H, far, [px + ux, pz + uz], at(r, 0));
  tri(KERB_H, far, at(r, 1), [px + wx, pz + wz]);
  draw(KERB);
  return b.build();
}

export function roadGeometry(mask, bridge, avenue = false) {
  HALF = avenue ? AVENUE_HALF : ROAD_HALF;
  for (let d = 0; d < 4 && !bridge; d++) if (mask === ((1 << d) | (1 << ((d + 1) & 3)))) return curveGeometry(d, avenue);
  const b = builder();
  const KB = 0.5 - HALF; // kerb width
  const top = bridge ? BRIDGE_Y : ROAD_Y;
  // a box `along` the direction d by `across` it, centred `fwd` from the tile centre and `side` to its right
  // h = 0 makes it a flat decal (paint, asphalt) instead of a box
  const piece = (d, fwd, side, along, across, h, y, color) => {
    const ns = d % 2 === 0, w = ns ? across : along, l = ns ? along : across;
    const x = DX[d] * fwd - DZ[d] * side, z = DZ[d] * fwd + DX[d] * side;
    if (h) b.box(w, h, l, x, y, z, color);
    else b.flat(w, l, x, y, z, color);
  };
  const PAINT = top + 0.004;
  const n = (mask & 1) + (mask >> 1 & 1) + (mask >> 2 & 1) + (mask >> 3 & 1);
  const straight = mask === 5 || mask === 10;

  if (bridge) {
    b.box(0.86, 0.1, 0.86, 0, -0.03, 0, DECK).flat(HALF * 2, HALF * 2, 0, top, 0, ASPHALT);
    // piers poke out past the deck on straight spans so they read from above
    if (straight) piece(mask === 5 ? 0 : 1, 0, 0, 0.22, 0.98, 0.33, -0.36, PIER);
    else b.box(0.4, 0.33, 0.4, 0, -0.36, 0, PIER);
  } else {
    b.flat(HALF * 2, HALF * 2, 0, top, 0, ASPHALT);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(KB, 0.045, KB, x * (0.5 - KB / 2), 0, z * (0.5 - KB / 2), KERB);
  }
  for (let d = 0; d < 4; d++) {
    const open = mask >> d & 1;
    if (bridge) {
      if (open) {
        piece(d, 0.465, 0, 0.07, 0.86, 0.1, -0.03, DECK);
        piece(d, 0.425, 0, 0.15, HALF * 2, 0, top, ASPHALT);
      } else {
        piece(d, 0.415, 0, 0.025, 0.86, 0.02, 0.15, RAIL);
        piece(d, 0.415, 0, 0.02, 0.86, 0.02, 0.1, RAIL);
        for (const s of [-0.415, 0, 0.415]) piece(d, 0.415, s, 0.035, 0.035, 0.11, 0.07, POST);
      }
    } else if (open) piece(d, 0.5 - KB / 2, 0, KB, HALF * 2, 0, top, ASPHALT);
    else piece(d, 0.5 - KB / 2, 0, KB, HALF * 2, 0.045, 0, KERB);
    if (!open) continue;
    if (n >= 3) for (let k = avenue ? -3 : -2; k <= (avenue ? 3 : 2); k++) piece(d, 0.43, k * 0.12, 0.08, 0.055, 0, PAINT, DASH); // zebra
    else if (avenue) lanes(d, 0.27, 0.46);
    else piece(d, 1 / 3, 0, 0.16, 0.035, 0, PAINT, DASH);
  }
  if (straight && avenue) lanes(mask === 5 ? 0 : 1, 0, 0.5), lanes(mask === 5 ? 2 : 3, 0, 0.5);
  else if (straight) piece(mask === 5 ? 0 : 1, 0, 0, 0.16, 0.035, 0, PAINT, DASH);
  return b.build();

  // an avenue's markings from `from` to `to` along d: double centre line, dashed lane lines either side
  function lanes(d, from, to) {
    const mid = (from + to) / 2, len = to - from;
    for (const s of [-0.025, 0.025]) piece(d, mid, s, len, 0.016, 0, PAINT, CENTRE);
    for (const s of [-0.21, 0.21]) piece(d, mid, s, Math.min(0.16, len * 0.6), 0.024, 0, PAINT, DASH);
  }
}

// Slip roads where a road meets the highway head-on, built with the highway to the east (+x): the street comes
// in from the west and splits into a one-way on-ramp (south: drivers keep right, so they join traffic heading
// south) and off-ramp (north), with grass between. Each ramp is the path cars drive in traffic.js: a quadratic
// from the street lane (RAMP_IN) through that lane at the tile centre to RAMP_OUT at the highway edge.
export const RAMP_IN = 0.16, RAMP_OUT = 0.36;
export function rampGeometry(avenue) {
  const half = avenue ? AVENUE_HALF : ROAD_HALF, KB = 0.5 - half, paint = ROAD_Y + 0.004, W = avenue ? 0.13 : 0.11;
  const b = builder();
  b.flat(0.52, half * 2, -0.24, ROAD_Y, 0, ASPHALT); // the street, up to the fork
  for (const s of [-1, 1]) b.box(0.5, KERB_H, KB, -0.25, 0, s * (0.5 - KB / 2), KERB);
  if (avenue) for (const s of [-0.025, 0.025]) b.flat(0.4, 0.016, -0.3, paint, s, CENTRE);
  else b.flat(0.16, 0.035, -0.33, paint, 0, DASH);
  const out = [];
  const tri = (p, q, r) => {
    if ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) < 0) [q, r] = [r, q]; // face up
    const y = ROAD_Y - 0.002; // tucked under the highway's paving where the ramp ends slanted past the tile edge
    out.push(p[0], y, p[1], q[0], y, q[1], r[0], y, r[1]);
  };
  for (const s of [-1, 1]) {
    // bezier (-0.5, s*IN) -> (0, s*IN) -> (0.5, s*OUT), drawn from where it leaves the street
    const at = (u) => {
      const v = 1 - u, x = -0.5 * v * v + 0.5 * u * u, z = s * (RAMP_IN * (1 - u * u) + RAMP_OUT * u * u);
      const tx = 1, tz = s * 2 * u * (RAMP_OUT - RAMP_IN), tl = Math.hypot(tx, tz); // tangent / 2
      return [x - (tz / tl) * W, z + (tx / tl) * W, x + (tz / tl) * W, z - (tx / tl) * W];
    };
    const n = 8;
    for (let k = 0; k < n; k++) {
      const p = at(0.4 + (0.6 * k) / n), q = at(0.4 + (0.6 * (k + 1)) / n);
      tri([p[0], p[1]], [p[2], p[3]], [q[2], q[3]]);
      tri([p[0], p[1]], [q[2], q[3]], [q[0], q[1]]);
    }
  }
  b.raw(out, ASPHALT);
  return b.build();
}

// The state highway: two lanes each way either side of a median barrier, guard rails along the outside.
// vertical: runs north-south. sides: bit 0 = a road joins on the +x (or +z) side, bit 1 = on the other side;
// the rail opens there. Lane centres sit HWY_LANES from the median.
export const HWY_LANES = [0.13, 0.33];
const HWY = 0x4b4f57, LINE = 0xf1ede0, BARRIER = 0xd3cfc3, GUARD = 0xa9afb5;

export function highwayGeometry(vertical, sides, bridge) {
  const b = builder();
  const top = bridge ? BRIDGE_Y : ROAD_Y, paint = top + 0.004;
  // a = across, l = along the highway
  const box = (wa, h, wl, a, y, l, color) => (vertical ? b.box(wa, h, wl, a, y, l, color) : b.box(wl, h, wa, l, y, a, color));
  const flat = (wa, wl, a, l, color) => (vertical ? b.flat(wa, wl, a, paint, l, color) : b.flat(wl, wa, l, paint, a, color));
  if (bridge) box(0.98, 0.1, 1, 0, -0.03, 0, DECK), box(0.9, 0.33, 0.22, 0, -0.36, 0, PIER);
  vertical ? b.flat(0.96, 1, 0, top, 0, HWY) : b.flat(1, 0.96, 0, top, 0, HWY);
  box(0.05, 0.045, 1, 0, top, 0, BARRIER);
  for (const s of [-1, 1]) {
    for (const l of [-1 / 3, 0, 1 / 3]) flat(0.02, 0.15, s * 0.23, l, DASH);
    if (sides >> (s > 0 ? 0 : 1) & 1) {
      // a road joins here: pave out to the tile edge and break the edge line, so the two read as one surface
      vertical ? b.flat(0.03, 1, s * 0.485, top, 0, HWY) : b.flat(1, 0.03, 0, top, s * 0.485, HWY);
      for (const l of [-0.375, -0.125, 0.125, 0.375]) flat(0.02, 0.12, s * 0.445, l, LINE);
      continue;
    }
    flat(0.02, 1, s * 0.445, 0, LINE);
    const y0 = bridge ? top : 0;
    box(0.02, 0.02, 1, s * 0.485, top + 0.035, 0, GUARD);
    for (const l of [-0.4, 0, 0.4]) box(0.02, top + 0.055 - y0, 0.03, s * 0.485, y0, l, POST);
  }
  return b.build();
}
