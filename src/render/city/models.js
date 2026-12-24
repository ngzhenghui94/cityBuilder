// Procedural low-poly models. Buildings sit on y = 0 with their front on +z.
// Each entry is { geo, h (roof height, for status icons), smoke: [[x, y, z, size, dark]] }.
import { builder, TINT as T, LIGHT, EPS } from './build.js';
import { createCivic } from './civic.js';

const W = 0xffffff; // white + TINT = "paint me with the instance colour"
const C = {
  lawn: 0x9ccc78, parkLawn: 0x8fc96c, hedge: 0x5f9c55, leaf: 0x4f9a58, leaf2: 0x86bd5c, pine: 0x3f7f55, trunk: 0x7a5a3c,
  paving: 0xd9d2c0, yard: 0xc9b98f, slab: 0x8f9095, path: 0xe2d3a3, stone: 0xbdb8ac, water: 0x4fb0c6,
  roofRed: 0xb9573d, roofBrown: 0x8c5b45, roofSlate: 0x5f6873, roofTin: 0x8d99a0, trim: 0xe9e4d8, flat: 0xa9a59a,
  brick: 0xa8553f, door: 0x6b4a36, wood: 0x9a6f48, glass: 0x3a4d63, glassBlue: 0x8cc4e4, glassDeep: 0x4a7fa8,
  steel: 0xa6aeb2, dark: 0x4a4f57, soot: 0x33363b, rust: 0xb0623c, tank: 0xe8e4d6, red: 0xd2553f, signBlue: 0x3f7fc0,
  yellow: 0xe8b93a, pink: 0xe58fa8, coal: 0x2b2d31, tower: 0xe6e1d4,
};

// Per-instance wall tints, picked by world.variant.
export const TINTS = {
  res: [0xf2e6c9, 0xf7efe0, 0xdb8f6e, 0xa9bf98, 0xf0d898, 0xe3b7a0, 0xc9d6dc, 0xd9a35f],
  com: [0xf2f4f5, 0x9fc3e0, 0xd6dde2, 0x8fc1c4, 0x86a3c8, 0xe6eef2],
  ind: [0xcdb48a, 0xb9704a, 0xa9adad, 0xc9a25a, 0x9f9c80, 0xd8c9a8],
};

const base = (b, color) => b.box(0.94, 0.02, 0.94, 0, 0, 0, color);

function tree(b, x, z, s = 1, pine = false, y = 0.02) {
  b.box(0.035 * s, 0.12 * s, 0.035 * s, x, y, z, C.trunk);
  if (pine) b.cyl(0, 0.1 * s, 0.3 * s, x, y + 0.08 * s, z, C.pine, 6);
  else b.blob(0.12 * s, x, y + 0.2 * s, z, b.rnd() < 0.5 ? C.leaf : C.leaf2, 1.1);
  return b;
}

// Chimney with a sooty lip; returns its smoke point.
function stack(b, x, z, h, r, color, y = 0.02, striped = false) {
  if (striped) for (let k = 0; k < 4; k++) b.cyl(r * (1 - 0.06 * (k + 1)), r * (1 - 0.06 * k), h / 4, x, y + k * h / 4, z, k % 2 ? C.tank : C.red, 8);
  else b.cyl(r * 0.76, r, h, x, y, z, color, 8);
  b.cyl(r * 0.8, r * 0.8, 0.03, x, y + h, z, C.soot, 8);
  return [x, y + h + 0.03, z];
}

const tankAt = (b, x, z, r, h, color = C.tank) => b.cyl(r, r, h, x, 0.02, z, color, 10).cyl(r * 0.3, r, r * 0.3, x, 0.02 + h, z, color, 10);

// ---------- homes ----------
const res = [
  [ // level 1: cottages
    (b) => {
      base(b, C.lawn);
      b.box(0.5, 0.22, 0.36, 0.06, 0.02, -0.1, W, T).gable(0.58, 0.2, 0.46, 0.06, 0.24, -0.1, C.roofRed, 0, W, T);
      b.box(0.07, 0.17, 0.07, 0.2, 0.28, -0.17, C.brick);
      b.face(0, -0.06, 0.1, 0.08 + EPS, 0.08, 0.15, C.door).win(0, 0.16, 0.14, 0.08 + EPS, 0.12, 0.1, C.glass);
      b.win(1, 0.31 + EPS, 0.14, -0.1, 0.12, 0.1, C.glass).win(3, -0.19 - EPS, 0.14, -0.1, 0.12, 0.1, C.glass);
      b.box(0.07, 0.006, 0.36, -0.06, 0.02, 0.27, C.path);
      tree(b, -0.32, 0.22);
      b.box(0.3, 0.06, 0.06, 0.26, 0.02, 0.4, C.hedge);
      return { h: 0.5 };
    },
    (b) => { // L-shaped
      base(b, C.lawn);
      b.box(0.56, 0.22, 0.3, 0, 0.02, -0.2, W, T).gable(0.62, 0.17, 0.38, 0, 0.24, -0.2, C.roofSlate, 0, W, T);
      b.box(0.28, 0.22, 0.4, -0.14, 0.02, 0.0, W, T).gable(0.5, 0.17, 0.36, -0.14, 0.24, 0.0, C.roofSlate, Math.PI / 2, W, T);
      b.face(0, -0.14, 0.1, 0.2 + EPS, 0.08, 0.15, C.door).win(0, 0.14, 0.14, -0.05 + EPS, 0.14, 0.1, C.glass);
      b.win(1, 0.28 + EPS, 0.14, -0.2, 0.12, 0.1, C.glass).win(3, -0.28 - EPS, 0.14, 0.0, 0.12, 0.1, C.glass);
      b.box(0.06, 0.15, 0.06, 0.18, 0.3, -0.24, C.brick);
      tree(b, 0.3, 0.28, 1.1).box(0.07, 0.006, 0.26, -0.14, 0.02, 0.33, C.path);
      return { h: 0.48 };
    },
    (b) => { // hip-roof bungalow with porch
      base(b, C.lawn);
      b.box(0.58, 0.2, 0.44, 0, 0.02, -0.1, W, T).hip(0.66, 0.2, 0.52, 0, 0.22, -0.1, C.roofBrown);
      b.box(0.24, 0.02, 0.12, 0.1, 0.17, 0.18, C.trim).box(0.02, 0.15, 0.02, 0.0, 0.02, 0.22, C.trim).box(0.02, 0.15, 0.02, 0.2, 0.02, 0.22, C.trim);
      b.face(0, 0.1, 0.1, 0.12 + EPS, 0.08, 0.15, C.door).win(0, -0.14, 0.13, 0.12 + EPS, 0.16, 0.1, C.glass);
      b.win(1, 0.29 + EPS, 0.13, -0.1, 0.14, 0.1, C.glass).win(3, -0.29 - EPS, 0.13, -0.1, 0.14, 0.1, C.glass);
      b.box(0.86, 0.07, 0.05, 0, 0.02, -0.42, C.hedge);
      tree(b, -0.34, 0.3, 0.9, true);
      tree(b, 0.36, 0.32, 0.8);
      return { h: 0.45 };
    },
  ],
  [ // level 2: townhouses
    (b) => { // terrace of three, gables to the street
      base(b, C.paving);
      for (let k = 0; k < 3; k++) {
        const x = -0.27 + k * 0.27, h = k === 1 ? 0.56 : 0.46, g = k === 1 ? 0 : T, col = k === 1 ? C.trim : W;
        b.box(0.26, h, 0.5, x, 0.02, -0.1, col, g).gable(0.56, 0.16, 0.27, x, 0.02 + h, -0.1, k === 1 ? C.roofSlate : C.roofRed, Math.PI / 2, col, g);
        b.face(0, x - 0.05, 0.1, 0.15 + EPS, 0.07, 0.15, C.door).win(0, x + 0.06, 0.13, 0.15 + EPS, 0.08, 0.1, C.glass);
        for (let f = 1; f * 0.17 + 0.2 < h; f++) b.win(0, x - 0.06, 0.13 + f * 0.17, 0.15 + EPS, 0.08, 0.1, C.glass).win(0, x + 0.06, 0.13 + f * 0.17, 0.15 + EPS, 0.08, 0.1, C.glass);
      }
      b.wrap(0.8, 0.5, 0, -0.1, 0.08, 2, 0.17, 0, 3, 0.09, 0.1, C.glass, 10);
      b.box(0.06, 0.14, 0.06, 0.34, 0.5, -0.2, C.brick).box(0.06, 0.14, 0.06, -0.2, 0.5, -0.2, C.brick);
      b.box(0.8, 0.05, 0.05, 0, 0.02, 0.36, C.hedge);
      return { h: 0.8 };
    },
    (b) => { // flat-roofed walk-up with balconies
      base(b, C.paving);
      b.box(0.68, 0.62, 0.54, 0, 0.02, -0.08, W, T).box(0.72, 0.035, 0.58, 0, 0.64, -0.08, C.trim);
      b.box(0.16, 0.1, 0.16, -0.16, 0.675, -0.14, C.flat);
      b.wrap(0.68, 0.54, 0, -0.08, 0.06, 3, 0.2, 3, 3, 0.11, 0.11, C.glass);
      for (let f = 1; f < 3; f++) b.box(0.5, 0.05, 0.07, 0, 0.02 + f * 0.2, 0.22, C.trim);
      b.face(0, 0, 0.09, 0.19 + EPS * 2, 0.09, 0.14, C.door);
      tree(b, 0.36, 0.34, 0.9);
      tree(b, -0.36, 0.34, 0.8);
      return { h: 0.85 };
    },
    (b) => { // big gabled duplex with dormers
      base(b, C.lawn);
      b.box(0.72, 0.4, 0.48, 0, 0.02, -0.1, W, T).gable(0.8, 0.3, 0.58, 0, 0.42, -0.1, C.roofBrown, 0, W, T);
      for (const x of [-0.18, 0.18]) {
        b.box(0.14, 0.14, 0.16, x, 0.46, 0.08, W, T).gable(0.18, 0.07, 0.18, x, 0.6, 0.08, C.roofBrown, Math.PI / 2, W, T);
        b.win(0, x, 0.53, 0.16 + EPS, 0.08, 0.08, C.glass).face(0, x - 0.08, 0.1, 0.14 + EPS, 0.07, 0.15, C.door);
        b.win(0, x + 0.07, 0.14, 0.14 + EPS, 0.1, 0.1, C.glass).win(0, x, 0.32, 0.14 + EPS, 0.16, 0.1, C.glass);
      }
      b.wrap(0.72, 0.48, 0, -0.1, 0.08, 2, 0.18, 0, 2, 0.1, 0.1, C.glass, 10);
      b.box(0.07, 0.2, 0.07, 0.3, 0.5, -0.16, C.brick).box(0.07, 0.2, 0.07, -0.3, 0.5, -0.16, C.brick);
      b.box(0.02, 0.1, 0.5, 0, 0.02, 0.2, C.hedge);
      tree(b, -0.38, 0.36, 0.8);
      return { h: 0.85 };
    },
  ],
  [ // level 3: apartment blocks
    (b) => { // slab with balcony bands
      base(b, C.paving);
      b.box(0.66, 1.5, 0.5, 0, 0.02, -0.08, W, T).box(0.7, 0.04, 0.54, 0, 1.52, -0.08, C.trim);
      b.wrap(0.66, 0.5, 0, -0.08, 0.08, 8, 0.18, 4, 3, 0.1, 0.1, C.glass);
      for (let f = 1; f < 8; f++) b.box(0.6, 0.045, 0.06, 0, 0.02 + f * 0.18, 0.2, C.trim);
      b.box(0.2, 0.12, 0.2, 0.14, 1.56, -0.1, C.flat).cyl(0.07, 0.07, 0.12, -0.16, 1.56, -0.1, C.steel, 8);
      b.box(0.3, 0.16, 0.08, 0, 0.02, 0.2, C.trim).face(0, 0, 0.09, 0.24 + EPS, 0.12, 0.13, C.glass);
      tree(b, -0.37, 0.36, 1);
      tree(b, 0.37, 0.36, 0.9);
      return { h: 1.75 };
    },
    (b) => { // stepped pair
      base(b, C.paving);
      b.box(0.44, 1.85, 0.46, -0.14, 0.02, -0.14, W, T).box(0.48, 0.04, 0.5, -0.14, 1.87, -0.14, C.trim);
      b.wrap(0.44, 0.46, -0.14, -0.14, 0.08, 10, 0.175, 3, 3, 0.09, 0.1, C.glass);
      b.box(0.36, 1.15, 0.56, 0.22, 0.02, 0.06, C.trim).box(0.4, 0.04, 0.6, 0.22, 1.17, 0.06, W, T);
      b.wrap(0.36, 0.56, 0.22, 0.06, 0.08, 6, 0.175, 2, 3, 0.1, 0.1, C.glass, 3);
      b.box(0.3, 0.05, 0.4, 0.22, 1.21, 0.06, C.hedge).box(0.14, 0.14, 0.14, -0.14, 1.91, -0.14, C.flat);
      tree(b, -0.34, 0.34, 1);
      return { h: 2.1 };
    },
    (b) => { // point block with a hip roof
      base(b, C.lawn);
      b.box(0.64, 0.16, 0.64, 0, 0.02, 0, C.trim).box(0.56, 1.25, 0.56, 0, 0.18, 0, W, T);
      b.hip(0.64, 0.24, 0.64, 0, 1.43, 0, C.roofRed, 0.25);
      b.wrap(0.56, 0.56, 0, 0, 0.22, 7, 0.17, 3, 3, 0.11, 0.1, C.glass);
      b.face(0, 0, 0.1, 0.32 + EPS, 0.14, 0.13, C.door);
      for (const x of [-0.28, 0.28]) for (let f = 1; f < 7; f += 2) b.box(0.05, 0.05, 0.3, x * 1.08, 0.2 + f * 0.17, 0, C.trim);
      tree(b, -0.4, 0.4, 0.8, true);
      tree(b, 0.4, 0.4, 0.8, true);
      return { h: 1.8 };
    },
  ],
];

// ---------- shops ----------
const awning = (b, x0, n, z, y, a, c2 = C.trim) => { for (let k = 0; k < n; k++) b.wedge(0.1, 0.06, 0.13, x0 + k * 0.1, y, z, k % 2 ? c2 : a, Math.PI); };

const com = [
  [ // level 1: small stores
    (b) => { // store with striped awning
      base(b, C.paving);
      b.box(0.64, 0.3, 0.44, 0, 0.02, -0.12, W, T).box(0.68, 0.03, 0.48, 0, 0.32, -0.12, C.trim);
      b.win(0, -0.1, 0.14, 0.1 + EPS, 0.34, 0.17, C.glassBlue).face(0, 0.2, 0.12, 0.1 + EPS, 0.1, 0.2, C.door);
      awning(b, -0.25, 6, 0.165, 0.24, C.red);
      b.box(0.34, 0.1, 0.04, 0, 0.35, 0.06, C.signBlue);
      b.box(0.1, 0.07, 0.1, -0.36, 0.02, 0.3, C.hedge).box(0.1, 0.07, 0.1, 0.36, 0.02, 0.3, C.hedge);
      return { h: 0.5 };
    },
    (b) => { // glass corner shop with a rooftop billboard
      base(b, C.paving);
      b.box(0.52, 0.26, 0.52, -0.1, 0.02, -0.1, W, T).box(0.6, 0.035, 0.6, -0.1, 0.28, -0.1, C.signBlue);
      b.win(0, -0.1, 0.14, 0.16 + EPS, 0.42, 0.16, C.glassBlue).win(1, 0.16 + EPS, 0.14, -0.1, 0.42, 0.16, C.glassBlue);
      b.box(0.02, 0.14, 0.02, -0.24, 0.31, -0.2, C.dark).box(0.02, 0.14, 0.02, 0.04, 0.31, -0.2, C.dark);
      b.box(0.4, 0.16, 0.03, -0.1, 0.42, -0.2, C.yellow);
      b.box(0.14, 0.03, 0.3, 0.34, 0.02, 0.2, C.slab);
      tree(b, 0.34, -0.34, 0.8);
      return { h: 0.62 };
    },
    (b) => { // cafe with parasols
      base(b, C.paving);
      b.box(0.44, 0.28, 0.42, -0.2, 0.02, -0.2, W, T).hip(0.5, 0.12, 0.48, -0.2, 0.3, -0.2, C.roofRed, 0.5);
      b.win(0, -0.2, 0.15, 0.01 + EPS, 0.3, 0.15, C.glassBlue).win(1, 0.02 + EPS, 0.15, -0.2, 0.26, 0.15, C.glassBlue);
      for (const [x, z, c] of [[0.22, 0.2, C.red], [-0.14, 0.26, C.signBlue], [0.26, -0.18, C.yellow]]) {
        b.box(0.015, 0.16, 0.015, x, 0.02, z, C.dark).cyl(0, 0.11, 0.05, x, 0.17, z, c, 6).cyl(0.05, 0.05, 0.05, x, 0.02, z, C.trim, 6);
      }
      return { h: 0.5 };
    },
  ],
  [ // level 2: mid-rise
    (b) => { // office over shops
      base(b, C.paving);
      b.box(0.72, 0.2, 0.6, 0, 0.02, -0.08, C.trim).box(0.66, 0.66, 0.54, 0, 0.22, -0.08, W, T).box(0.7, 0.035, 0.58, 0, 0.88, -0.08, C.trim);
      b.wrap(0.72, 0.6, 0, -0.08, 0.04, 1, 0.16, 3, 2, 0.19, 0.12, C.glassBlue, 11);
      b.wrap(0.66, 0.54, 0, -0.08, 0.26, 3, 0.2, 4, 3, 0.12, 0.12, C.glass);
      b.box(0.12, 0.07, 0.16, 0.16, 0.915, -0.14, C.steel).box(0.12, 0.07, 0.12, -0.14, 0.915, 0, C.steel);
      awning(b, -0.3, 6, 0.285, 0.17, C.signBlue);
      return { h: 1.05 };
    },
    (b) => { // two volumes with a sign
      base(b, C.paving);
      b.box(0.4, 1.0, 0.52, -0.18, 0.02, -0.1, W, T).box(0.44, 0.03, 0.56, -0.18, 1.02, -0.1, C.trim);
      b.wrap(0.4, 0.52, -0.18, -0.1, 0.24, 4, 0.19, 2, 3, 0.13, 0.12, C.glass);
      b.box(0.36, 0.64, 0.52, 0.2, 0.02, -0.1, C.trim).box(0.4, 0.03, 0.56, 0.2, 0.66, -0.1, W, T);
      b.wrap(0.36, 0.52, 0.2, -0.1, 0.24, 2, 0.19, 2, 3, 0.13, 0.12, C.glass, 7);
      b.win(0, -0.18, 0.11, 0.16 + EPS, 0.3, 0.14, C.glassBlue).win(0, 0.2, 0.11, 0.16 + EPS, 0.26, 0.14, C.glassBlue);
      b.box(0.3, 0.14, 0.03, 0.2, 0.74, 0.1, C.red).box(0.02, 0.06, 0.02, 0.1, 0.69, 0.1, C.dark).box(0.02, 0.06, 0.02, 0.3, 0.69, 0.1, C.dark);
      tree(b, 0.38, 0.36, 0.8);
      return { h: 1.2 };
    },
    (b) => { // department store with fins
      base(b, C.paving);
      b.box(0.76, 0.66, 0.64, 0, 0.02, -0.06, W, T).box(0.8, 0.04, 0.68, 0, 0.68, -0.06, C.trim);
      for (let k = 0; k < 5; k++) b.box(0.035, 0.46, 0.035, -0.32 + k * 0.16, 0.22, 0.27, C.trim);
      for (let k = 0; k < 4; k++) b.win(0, -0.24 + k * 0.16, 0.45, 0.26 + EPS, 0.11, 0.4, C.glassBlue).win(0, -0.24 + k * 0.16, 0.11, 0.26 + EPS, 0.13, 0.14, C.glassBlue);
      b.wrap(0.76, 0.64, 0, -0.06, 0.26, 2, 0.2, 0, 3, 0.14, 0.13, C.glassBlue, 10);
      b.box(0.8, 0.03, 0.1, 0, 0.2, 0.3, C.red);
      b.box(0.34, 0.14, 0.05, 0, 0.76, 0, C.signBlue).box(0.02, 0.05, 0.02, -0.12, 0.72, 0, C.dark).box(0.02, 0.05, 0.02, 0.12, 0.72, 0, C.dark);
      return { h: 0.98 };
    },
  ],
  [ // level 3: glass towers
    (b) => { // setback tower with antenna
      base(b, C.paving);
      b.box(0.78, 0.22, 0.78, 0, 0.02, 0, C.trim).wrap(0.78, 0.78, 0, 0, 0.05, 1, 0.16, 3, 3, 0.2, 0.12, C.glassBlue);
      b.box(0.52, 1.65, 0.52, 0, 0.24, 0, W, T).wrap(0.52, 0.52, 0, 0, 0.28, 10, 0.16, 3, 3, 0.14, 0.11, C.glassBlue);
      b.box(0.38, 0.28, 0.38, 0, 1.89, 0, C.glassDeep).wrap(0.38, 0.38, 0, 0, 1.92, 1, 0.22, 2, 2, 0.15, 0.16, C.glassBlue);
      b.box(0.02, 0.4, 0.02, 0.08, 2.17, -0.08, C.dark).box(0.03, 0.03, 0.03, 0.08, 2.57, -0.08, C.red, LIGHT);
      return { h: 2.5 };
    },
    (b) => { // twin slabs with a skybridge
      base(b, C.paving);
      b.box(0.82, 0.18, 0.6, 0, 0.02, 0, C.trim).wrap(0.82, 0.6, 0, 0, 0.04, 1, 0.14, 4, 0, 0.16, 0.11, C.glassBlue, 1);
      b.box(0.32, 1.95, 0.44, -0.22, 0.2, 0, W, T).wrap(0.32, 0.44, -0.22, 0, 0.26, 11, 0.165, 2, 3, 0.12, 0.11, C.glassBlue);
      b.box(0.32, 1.4, 0.44, 0.22, 0.2, 0, C.glassDeep).wrap(0.32, 0.44, 0.22, 0, 0.26, 8, 0.165, 2, 3, 0.12, 0.11, C.glassBlue);
      b.box(0.14, 0.1, 0.2, 0, 1.0, 0, C.trim).box(0.36, 0.03, 0.48, -0.22, 2.15, 0, C.trim).box(0.36, 0.03, 0.48, 0.22, 1.6, 0, C.trim);
      b.box(0.14, 0.1, 0.14, 0.22, 1.63, 0, C.steel);
      return { h: 2.4 };
    },
    (b) => { // hexagonal tower, floors light up as rings
      base(b, C.paving);
      b.cyl(0.4, 0.42, 0.2, 0, 0.02, 0, C.trim, 6).cyl(0.29, 0.29, 1.85, 0, 0.22, 0, W, 6, T);
      for (let f = 0; f < 11; f++) b.cyl(0.3, 0.3, 0.08, 0, 0.3 + f * 0.16, 0, C.glassBlue, 6, 0.02 + 0.98 * b.rnd());
      b.cyl(0.2, 0.31, 0.14, 0, 2.07, 0, C.glassDeep, 6).cyl(0, 0.05, 0.4, 0, 2.21, 0, C.trim, 6);
      tree(b, 0.38, 0.38, 0.7);
      tree(b, -0.38, 0.38, 0.7);
      return { h: 2.6 };
    },
  ],
];

// ---------- industry ----------
const ind = [
  [ // level 1: sheds
    (b) => { // gabled shed with crates
      base(b, C.yard);
      b.box(0.6, 0.24, 0.5, -0.06, 0.02, -0.1, W, T).gable(0.66, 0.11, 0.56, -0.06, 0.26, -0.1, C.roofTin, 0, W, T);
      b.face(0, -0.06, 0.12, 0.15 + EPS, 0.26, 0.2, C.dark).win(1, 0.24 + EPS, 0.16, -0.1, 0.16, 0.08, C.glass);
      b.box(0.11, 0.11, 0.11, 0.33, 0.02, 0.28, C.wood).box(0.11, 0.11, 0.11, 0.33, 0.02, 0.14, C.wood).box(0.1, 0.1, 0.1, 0.33, 0.13, 0.21, C.rust);
      return { h: 0.45 };
    },
    (b) => { // workshop with a silo
      base(b, C.yard);
      b.box(0.5, 0.26, 0.46, -0.14, 0.02, -0.12, W, T).box(0.54, 0.03, 0.5, -0.14, 0.28, -0.12, C.roofTin);
      b.face(0, -0.22, 0.11, 0.11 + EPS, 0.18, 0.18, C.dark).win(0, 0.0, 0.17, 0.11 + EPS, 0.12, 0.08, C.glass);
      b.cyl(0.11, 0.11, 0.38, 0.28, 0.02, -0.2, C.steel, 8).cyl(0.02, 0.11, 0.07, 0.28, 0.4, -0.2, C.roofTin, 8);
      b.box(0.2, 0.03, 0.03, 0.18, 0.2, -0.2, C.rust).box(0.2, 0.05, 0.12, 0.28, 0.02, 0.26, C.wood);
      return { h: 0.5 };
    },
    (b) => { // two sheds and a barrel yard
      base(b, C.yard);
      b.box(0.34, 0.22, 0.54, -0.24, 0.02, -0.1, W, T).gable(0.6, 0.1, 0.4, -0.24, 0.24, -0.1, C.roofTin, Math.PI / 2, W, T);
      b.face(0, -0.24, 0.11, 0.17 + EPS, 0.2, 0.18, C.dark);
      b.box(0.32, 0.16, 0.3, 0.2, 0.02, -0.24, C.steel).wedge(0.36, 0.07, 0.34, 0.2, 0.18, -0.24, C.rust);
      for (const [x, z] of [[0.1, 0.2], [0.2, 0.2], [0.15, 0.3], [0.32, 0.26]]) b.cyl(0.04, 0.04, 0.09, x, 0.02, z, b.rnd() < 0.5 ? C.rust : C.signBlue, 6);
      return { h: 0.42 };
    },
  ],
  [ // level 2: factories with chimneys
    (b) => { // sawtooth roof
      base(b, C.yard);
      b.box(0.76, 0.34, 0.6, 0, 0.02, -0.06, W, T);
      for (let k = 0; k < 3; k++) b.wedge(0.76, 0.12, 0.2, 0, 0.36, -0.26 + k * 0.2, C.roofTin, 0, C.glassBlue, 0.02 + 0.98 * b.rnd());
      b.wrap(0.76, 0.6, 0, -0.06, 0.16, 1, 0.14, 4, 0, 0.1, 0.08, C.glass, 1).face(0, 0.2, 0.1, 0.24 + EPS * 2, 0.2, 0.16, C.dark);
      return { h: 0.6, smoke: [[...stack(b, 0.3, -0.4, 0.95, 0.06, C.brick), 1, 1]] };
    },
    (b) => { // hall, annex and twin stacks
      base(b, C.yard);
      b.box(0.5, 0.48, 0.62, -0.16, 0.02, -0.08, W, T).gable(0.66, 0.1, 0.54, -0.16, 0.5, -0.08, C.roofTin, Math.PI / 2, W, T);
      b.box(0.32, 0.26, 0.42, 0.26, 0.02, 0.0, C.steel).box(0.34, 0.025, 0.44, 0.26, 0.28, 0.0, C.dark);
      b.wrap(0.5, 0.62, -0.16, -0.08, 0.3, 1, 0.12, 3, 0, 0.1, 0.08, C.glass, 1).face(0, -0.16, 0.12, 0.23 + EPS, 0.24, 0.2, C.dark);
      b.box(0.3, 0.035, 0.035, 0.1, 0.36, -0.2, C.rust);
      return { h: 0.65, smoke: [[...stack(b, 0.2, -0.1, 0.7, 0.04, C.steel, 0.3), 0.8, 1], [...stack(b, 0.34, -0.1, 0.6, 0.04, C.steel, 0.3), 0.8, 1]] };
    },
    (b) => { // block works with a tank
      base(b, C.yard);
      b.box(0.52, 0.42, 0.52, -0.16, 0.02, -0.14, W, T).box(0.56, 0.03, 0.56, -0.16, 0.44, -0.14, C.dark);
      b.wrap(0.52, 0.52, -0.16, -0.14, 0.24, 1, 0.12, 3, 3, 0.1, 0.08, C.glass, 3).face(0, -0.16, 0.11, 0.12 + EPS, 0.22, 0.18, C.dark);
      tankAt(b, 0.26, 0.22, 0.16, 0.26);
      b.box(0.035, 0.035, 0.3, 0.26, 0.2, -0.02, C.rust).box(0.14, 0.08, 0.14, -0.24, 0.47, -0.2, C.steel);
      return { h: 0.6, smoke: [[...stack(b, 0.3, -0.32, 1.0, 0.06, C.brick), 1, 1]] };
    },
  ],
  [ // level 3: big plants with tanks
    (b) => { // hall, two tanks, striped chimney
      base(b, C.slab);
      b.box(0.86, 0.5, 0.44, 0, 0.02, -0.22, W, T).box(0.9, 0.03, 0.48, 0, 0.52, -0.22, C.dark);
      b.wrap(0.86, 0.44, 0, -0.22, 0.3, 1, 0.14, 5, 0, 0.1, 0.09, C.glass, 1);
      for (let k = 0; k < 3; k++) b.box(0.12, 0.06, 0.12, -0.26 + k * 0.22, 0.55, -0.26, C.steel);
      tankAt(b, -0.24, 0.24, 0.18, 0.4);
      tankAt(b, 0.14, 0.26, 0.16, 0.32, C.steel);
      b.box(0.3, 0.035, 0.035, -0.05, 0.3, 0.25, C.rust);
      return { h: 0.75, smoke: [[...stack(b, 0.37, 0.1, 1.7, 0.065, 0, 0.02, true), 1.3, 1]] };
    },
    (b) => { // refinery: sphere tank, columns, flare
      base(b, C.slab);
      b.blob(0.2, -0.22, 0.3, 0.2, C.tank);
      for (const [x, z] of [[-0.32, 0.1], [-0.12, 0.1], [-0.32, 0.3], [-0.12, 0.3]]) b.box(0.025, 0.2, 0.025, x, 0.02, z, C.dark);
      for (const [x, z, r, h, c] of [[0.2, -0.26, 0.06, 1.1, C.steel], [0.36, -0.2, 0.05, 0.8, C.tank], [0.04, -0.3, 0.07, 0.62, C.rust]]) {
        b.cyl(r, r, h, x, 0.02, z, c, 8).cyl(r * 1.5, r * 1.5, 0.02, x, h * 0.55, z, C.dark, 8).cyl(r * 0.3, r, r, x, 0.02 + h, z, c, 8);
      }
      b.box(0.7, 0.03, 0.04, 0, 0.22, -0.1, C.rust).box(0.7, 0.03, 0.04, 0, 0.3, -0.06, C.steel).box(0.3, 0.2, 0.28, 0.24, 0.02, 0.26, W, T);
      b.wrap(0.3, 0.28, 0.24, 0.26, 0.06, 1, 0.12, 2, 0, 0.09, 0.08, C.glass, 1);
      b.cyl(0.018, 0.025, 1.5, -0.36, 0.02, -0.34, C.dark, 6).box(0.05, 0.06, 0.05, -0.36, 1.52, -0.34, C.yellow, LIGHT);
      return { h: 1.3, smoke: [[0.2, 1.2, -0.26, 0.9, 0], [-0.36, 1.6, -0.34, 0.7, 1]] };
    },
    (b) => { // sawtooth plant with silos
      base(b, C.slab);
      b.box(0.86, 0.48, 0.52, 0, 0.02, -0.18, W, T);
      for (let k = 0; k < 4; k++) b.wedge(0.86, 0.12, 0.13, 0, 0.5, -0.375 + k * 0.13, C.roofTin, 0, C.glassBlue, 0.02 + 0.98 * b.rnd());
      b.wrap(0.86, 0.52, 0, -0.18, 0.26, 1, 0.14, 5, 0, 0.1, 0.09, C.glass, 1);
      for (let k = 0; k < 3; k++) b.cyl(0.085, 0.085, 0.56, -0.32 + k * 0.18, 0.02, 0.26, C.steel, 8).cyl(0.01, 0.085, 0.07, -0.32 + k * 0.18, 0.58, 0.26, C.roofTin, 8);
      b.box(0.5, 0.03, 0.05, -0.14, 0.4, 0.26, C.rust).box(0.16, 0.14, 0.16, 0.3, 0.02, 0.3, C.wood);
      return { h: 0.8, smoke: [[...stack(b, 0.36, 0.1, 1.55, 0.06, C.brick), 1.3, 1]] };
    },
  ],
];

// ---------- plants, parks, lots ----------
function coal(b) {
  b.box(0.96, 0.03, 0.96, 0, 0, 0, C.slab);
  b.cyl(0.19, 0.3, 0.52, -0.16, 0.03, -0.14, C.tower, 12).cyl(0.23, 0.19, 0.3, -0.16, 0.55, -0.14, C.tower, 12);
  b.cyl(0.2, 0.2, 0.01, -0.16, 0.845, -0.14, C.soot, 12).cyl(0.305, 0.305, 0.04, -0.16, 0.03, -0.14, C.dark, 12);
  b.box(0.44, 0.3, 0.34, 0.2, 0.03, 0.26, 0x7d9bb0).box(0.48, 0.03, 0.38, 0.2, 0.33, 0.26, C.dark);
  b.wrap(0.44, 0.34, 0.2, 0.26, 0.16, 1, 0.12, 3, 2, 0.09, 0.08, C.glass, 3);
  b.cyl(0, 0.15, 0.13, -0.28, 0.03, 0.3, C.coal, 7).cyl(0, 0.1, 0.09, -0.12, 0.03, 0.36, C.coal, 6);
  b.box(0.04, 0.04, 0.34, 0.24, 0.4, 0.0, C.rust);
  const a = stack(b, 0.3, -0.3, 1.25, 0.06, 0, 0.03, true), c = stack(b, 0.42, -0.12, 1.0, 0.05, 0, 0.03, true);
  b.box(0.03, 0.03, 0.03, 0.3, 1.31, -0.3, C.red, LIGHT);
  return { h: 1.4, smoke: [[-0.16, 0.9, -0.14, 2.2, 0], [...a, 1.2, 1], [...c, 1, 1]] };
}

// Turbine. Tower and rotor are separate so the rotor can spin; HUB is the rotor origin in tower space.
export const HUB = [0, 1.3, 0.15];
function windTower(b) {
  b.cyl(0.28, 0.31, 0.03, 0, 0, 0, C.stone, 10).cyl(0.028, 0.055, 1.27, 0, 0.03, 0, C.trim, 8);
  b.box(0.09, 0.09, 0.24, 0, 1.255, 0.01, C.trim).box(0.03, 0.02, 0.03, 0, 1.345, -0.08, C.red, LIGHT);
  return { h: 1.9 };
}
function windRotor(b) {
  b.m.makeRotationX(Math.PI / 2);
  b.cyl(0, 0.045, 0.09, 0, -0.02, 0, C.red, 8);
  for (let k = 0; k < 3; k++) {
    b.m.makeRotationZ(k * Math.PI * 2 / 3);
    b.box(0.06, 0.24, 0.014, 0, 0.02, 0, C.trim).box(0.04, 0.26, 0.012, 0, 0.26, 0, C.trim);
  }
  b.m.identity();
  return { h: 0 };
}

// Brick schoolhouse with a slate belfry and a brass bell visible from every side.
function school(b) {
  base(b, C.lawn);
  b.box(0.82, 0.43, 0.46, 0, 0.02, -0.1, 0xc66c4e).wrap(0.82, 0.46, 0, -0.1, 0.05, 2, 0.19, 6, 3, 0.085, 0.12, C.glass);
  b.box(0.86, 0.035, 0.5, 0, 0.45, -0.1, C.trim).gable(0.9, 0.2, 0.54, 0, 0.485, -0.1, C.roofSlate, 0, C.brick);
  b.box(0.3, 0.68, 0.32, 0, 0.02, 0.1, C.brick).box(0.34, 0.045, 0.36, 0, 0.7, 0.1, C.trim);
  b.face(0, 0, 0.14, 0.26 + EPS, 0.18, 0.23, C.door).win(0, 0, 0.45, 0.26 + EPS, 0.12, 0.16, C.glass);
  b.box(0.24, 0.035, 0.12, 0, 0.26, 0.3, C.trim).flat(0.22, 0.21, 0, 0.02 + EPS, 0.365, C.path);
  for (const x of [-0.12, 0.12]) for (const z of [-0.02, 0.22]) b.box(0.035, 0.2, 0.035, x, 0.745, z, C.trim);
  b.cyl(0.05, 0.095, 0.15, 0, 0.795, 0.1, C.yellow).hip(0.38, 0.24, 0.38, 0, 0.945, 0.1, C.roofSlate);
  for (const x of [-0.31, 0.31]) tree(b, x, 0.32, 0.95);
  return { h: 1.19 };
}

function clinic(b) {
  const teal = 0x128978;
  base(b, C.paving);
  b.box(0.76, 0.56, 0.58, 0, 0.02, -0.1, 0xfffcf2).wrap(0.76, 0.58, 0, -0.1, 0.06, 2, 0.25, 5, 4, 0.115, 0.14, C.glassDeep);
  b.box(0.8, 0.055, 0.62, 0, 0.58, -0.1, teal).box(0.75, 0.02, 0.57, 0, 0.635, -0.1, W);
  // Cross on the roof as well as the entrance, so it reads from any camera angle.
  b.flat(0.46, 0.15, 0, 0.655 + EPS, -0.1, teal).flat(0.15, 0.46, 0, 0.655 + EPS, -0.1, teal);
  b.box(0.28, 0.55, 0.14, 0, 0.02, 0.24, W).win(0, 0, 0.14, 0.31 + EPS, 0.2, 0.23, C.glass);
  b.box(0.38, 0.045, 0.22, 0, 0.265, 0.32, teal);
  b.face(0, 0, 0.44, 0.31 + EPS, 0.2, 0.07, teal).face(0, 0, 0.44, 0.31 + EPS, 0.07, 0.2, teal);
  for (const x of [-0.32, 0.32]) b.box(0.19, 0.1, 0.12, x, 0.02, 0.34, C.hedge);
  return { h: 0.66 };
}

// Timber lookout on a stone footing, with a lamp that burns all night.
function watchtower(b) {
  b.box(0.5, 0.08, 0.5, 0, 0, 0, C.stone);
  for (const x of [-0.15, 0.15]) for (const z of [-0.15, 0.15]) b.box(0.05, 0.62, 0.05, x, 0.08, z, C.wood);
  b.box(0.36, 0.03, 0.03, 0, 0.32, -0.15, C.wood).box(0.36, 0.03, 0.03, 0, 0.32, 0.15, C.wood);
  b.box(0.46, 0.04, 0.46, 0, 0.7, 0, C.wood).box(0.46, 0.12, 0.03, 0, 0.74, 0.215, C.trunk).box(0.46, 0.12, 0.03, 0, 0.74, -0.215, C.trunk);
  b.box(0.03, 0.12, 0.4, 0.215, 0.74, 0, C.trunk).box(0.03, 0.12, 0.4, -0.215, 0.74, 0, C.trunk);
  for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) b.box(0.03, 0.2, 0.03, x, 0.74, z, C.wood);
  b.hip(0.56, 0.18, 0.56, 0, 0.94, 0, C.roofRed);
  b.box(0.06, 0.06, 0.06, 0, 0.8, 0, C.yellow, LIGHT);
  return { h: 1.15 };
}

const bench = (b, x, z, ry = 0) => b.box(0.12, 0.012, 0.045, x, 0.06, z, C.wood, 0, ry).box(0.1, 0.035, 0.02, x, 0.025, z, C.dark, 0, ry);
const park = [
  (b) => { // crossing paths and a little fountain
    b.box(0.96, 0.025, 0.96, 0, 0, 0, C.parkLawn).box(0.12, 0.006, 0.96, 0, 0.025, 0, C.path).box(0.96, 0.006, 0.12, 0, 0.025, 0, C.path);
    b.cyl(0.17, 0.17, 0.012, 0, 0.025, 0, C.path, 10).cyl(0.1, 0.11, 0.04, 0, 0.03, 0, C.stone, 8).cyl(0.08, 0.08, 0.01, 0, 0.065, 0, C.water, 8).cyl(0.012, 0.02, 0.08, 0, 0.07, 0, C.stone, 5);
    tree(b, -0.28, -0.28, 1.3, false, 0.025);
    tree(b, 0.3, -0.26, 1.1, true, 0.025);
    tree(b, -0.3, 0.28, 1.0, true, 0.025);
    tree(b, 0.27, 0.3, 1.25, false, 0.025);
    bench(b, 0.2, -0.1, 0);
    bench(b, -0.2, 0.1, 0);
    return { h: 0.5 };
  },
  (b) => { // pond
    b.box(0.96, 0.025, 0.96, 0, 0, 0, C.parkLawn);
    b.cyl(0.3, 0.3, 0.006, 0.08, 0.025, 0.06, C.path, 9).cyl(0.25, 0.25, 0.006, 0.08, 0.031, 0.06, C.water, 9);
    b.box(0.06, 0.012, 0.2, 0.08, 0.035, 0.28, C.wood);
    for (const [x, z] of [[-0.1, -0.08], [0.3, -0.1], [0.28, 0.22]]) b.box(0.012, 0.09, 0.012, x, 0.03, z, C.hedge).box(0.012, 0.07, 0.012, x + 0.03, 0.03, z + 0.02, C.hedge);
    tree(b, -0.32, -0.3, 1.35, false, 0.025);
    tree(b, -0.34, 0.14, 1.1, false, 0.025);
    tree(b, 0.32, -0.34, 1.0, true, 0.025);
    bench(b, -0.26, 0.38, 0);
    b.blob(0.05, 0.36, 0.36, 0.36, C.stone, 0.6);
    return { h: 0.5 };
  },
  (b) => { // gazebo and flower beds
    b.box(0.96, 0.025, 0.96, 0, 0, 0, C.parkLawn).cyl(0.2, 0.2, 0.012, -0.12, 0.025, -0.1, C.path, 8).box(0.1, 0.006, 0.5, -0.12, 0.025, 0.24, C.path);
    for (const [x, z] of [[-0.22, -0.2], [-0.02, -0.2], [-0.22, 0], [-0.02, 0]]) b.box(0.02, 0.17, 0.02, x, 0.03, z, C.trim);
    b.hip(0.3, 0.1, 0.3, -0.12, 0.2, -0.1, C.roofRed);
    for (const [x, z, w, d] of [[0.26, 0.26, 0.28, 0.14], [0.3, -0.06, 0.14, 0.3]]) {
      b.box(w, 0.02, d, x, 0.025, z, C.trunk);
      for (let k = 0; k < 5; k++) b.blob(0.035, x + (b.rnd() - 0.5) * (w - 0.06), 0.06, z + (b.rnd() - 0.5) * (d - 0.06), [C.red, C.yellow, C.pink][k % 3], 0.8);
    }
    tree(b, 0.3, -0.34, 1.2, false, 0.025);
    tree(b, -0.36, 0.34, 1.1, true, 0.025);
    tree(b, -0.38, -0.38, 0.9, true, 0.025);
    return { h: 0.5 };
  },
];

// Empty zoned land. Readable without colour: homes = picket frame + tiny house, shops = diagonal
// stripes + tiny storefront, industry = cross-hatch + tiny shed with a stack.
const lots = [
  (b, n) => {
    b.box(0.9, 0.012, 0.9, 0, 0, 0, 0xbfe3a4);
    for (const s of [-1, 1]) b.box(0.9, 0.022, 0.035, 0, 0, s * 0.4325, 0x5fae5a).box(0.035, 0.022, 0.9, s * 0.4325, 0, 0, 0x5fae5a);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(0.05, 0.08, 0.05, x * 0.43, 0, z * 0.43, C.trim);
    for (const x of n) b.box(0.16, 0.1, 0.14, x, 0.012, 0, C.trim).gable(0.2, 0.08, 0.18, x, 0.112, 0, 0x4f9a50);
    return { h: 0.2 };
  },
  (b, n) => {
    b.box(0.9, 0.012, 0.9, 0, 0, 0, 0xb5d6ef);
    for (const o of [-0.34, 0, 0.34]) b.box(0.9 * Math.SQRT2 - 2 * Math.abs(o) - 0.12, 0.02, 0.07, o * Math.SQRT1_2, 0, o * Math.SQRT1_2, 0x4d8fd0, 0, Math.PI / 4);
    for (const x of n) b.box(0.2, 0.1, 0.14, x, 0.02, 0, C.trim).box(0.24, 0.035, 0.18, x, 0.12, 0, 0x2f6fb5);
    return { h: 0.2 };
  },
  (b, n) => {
    b.box(0.9, 0.012, 0.9, 0, 0, 0, 0xf0d58a);
    for (const o of [-0.2, 0.2]) b.box(0.9, 0.02, 0.05, 0, 0, o, 0xb88a2a).box(0.05, 0.02, 0.9, o, 0, 0, 0xb88a2a);
    for (const x of n) b.box(0.18, 0.09, 0.14, x - 0.02, 0.02, 0, C.trim).box(0.045, 0.2, 0.045, x + 0.07, 0.02, 0, 0x8a6a22);
    return { h: 0.25 };
  },
];

function make(fn, seed) {
  const b = builder(seed);
  const meta = fn(b);
  return { geo: b.build(), h: meta.h, smoke: meta.smoke || [] };
}
const set = (fns, seed) => fns.map((fn, k) => make(fn, seed + k * 13));

export function createModels() {
  return {
    res: res.map((lv, l) => set(lv, 11 + l * 100)),
    com: com.map((lv, l) => set(lv, 17 + l * 100)),
    ind: ind.map((lv, l) => set(lv, 23 + l * 100)),
    // Density order: dense, light, medium.
    lots: lots.map((lot) => [[-0.28, 0, 0.28], [0], [-0.15, 0.15]].map((xs) => make((b) => lot(b, xs), 5))),
    ...createCivic(C, tree, make),
    park: set(park, 31),
    coal: make(coal, 41),
    windTower: make(windTower, 43),
    windRotor: make(windRotor, 47),
    tower: make(watchtower, 53),
    school: make(school, 59),
    clinic: make(clinic, 61),
  };
}
