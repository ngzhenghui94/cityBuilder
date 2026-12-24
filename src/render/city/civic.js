import { LIGHT, EPS } from './build.js';
import { airliner, RUNWAY } from './plane.js';

export const WHEEL_HUB = 1.22;
const ivory = 0xfff8e6, navy = 0x305181, copper = 0x418d83;
const plot = (b, size, color) => b.box(size - 0.06, 0.02, size - 0.06, 0, 0, 0, color);

function flag(b, x, y, z, color) {
  b.box(0.022, 0.44, 0.022, x, y, z, ivory).box(0.22, 0.13, 0.02, x + 0.11, y + 0.29, z, color);
  b.box(0.22, 0.035, 0.02, x + 0.11, y + 0.29, z, ivory);
}

function dome(b, x, y, z, r, color) {
  b.cyl(r * 0.85, r, r * 0.5, x, y, z, color, 12).cyl(r * 0.5, r * 0.85, r * 0.33, x, y + r * 0.5, z, color, 12);
  b.cyl(0, r * 0.5, r * 0.16, x, y + r * 0.83, z, color, 12);
}

export function createCivic(C, tree, make) {
  function police(b) {
    plot(b, 1, C.paving);
    b.box(0.8, 0.55, 0.54, 0, 0.02, -0.1, ivory).wrap(0.8, 0.54, 0, -0.1, 0.02, 2, 0.26, 5, 3, 0.11, 0.15, C.glass);
    b.box(0.86, 0.09, 0.6, 0, 0.57, -0.1, navy).box(0.8, 0.02, 0.54, 0, 0.66, -0.1, C.signBlue);
    b.box(0.27, 0.66, 0.22, 0, 0.02, 0.2, navy).win(0, 0, 0.15, 0.314, 0.17, 0.25, C.glassBlue);
    b.box(0.35, 0.04, 0.21, 0, 0.28, 0.31, ivory).hip(0.16, 0.17, 0.05, 0, 0.42, 0.32, C.yellow, 0.5);
    b.cyl(0.075, 0.09, 0.13, 0, 0.68, 0.2, 0x318aff, 8, LIGHT);
    flag(b, -0.3, 0.68, -0.2, navy);
    return { h: 1.12 };
  }

  function fire(b) {
    plot(b, 1, C.paving);
    b.box(0.84, 0.44, 0.56, 0, 0.02, -0.07, C.brick).wrap(0.84, 0.56, 0, -0.07, 0.12, 1, 0.2, 4, 3, 0.12, 0.13, C.glass, 14);
    b.box(0.88, 0.045, 0.62, 0, 0.46, -0.07, ivory).gable(0.9, 0.14, 0.64, 0, 0.505, -0.07, C.roofSlate);
    for (const x of [-0.25, 0.04]) {
      b.box(0.28, 0.38, 0.06, x, 0.02, 0.22, ivory).face(0, x, 0.19, 0.254, 0.23, 0.34, 0xe53f2d);
      b.win(0, x, 0.27, 0.258, 0.19, 0.06, C.glass);
    }
    b.box(0.23, 1, 0.3, 0.31, 0.02, 0.1, C.red).wrap(0.23, 0.3, 0.31, 0.1, 0.69, 1, 0.28, 1, 2, 0.1, 0.17, C.glass);
    b.box(0.29, 0.05, 0.36, 0.31, 1.02, 0.1, ivory).hip(0.32, 0.19, 0.39, 0.31, 1.07, 0.1, C.roofSlate);
    return { h: 1.26 };
  }

  function pump(b) {
    plot(b, 1, C.stone);
    b.box(0.7, 0.36, 0.4, 0, 0.02, -0.2, C.brick).gable(0.8, 0.17, 0.48, 0, 0.38, -0.2, C.roofSlate, 0, C.brick);
    b.wrap(0.7, 0.4, 0, -0.2, 0.08, 1, 0.24, 3, 2, 0.12, 0.15, C.glass, 14).win(0, -0.2, 0.21, EPS, 0.16, 0.16, C.glassBlue);
    b.m.makeRotationX(Math.PI / 2).setPosition(0.09, 0.17, 0);
    b.cyl(0.125, 0.125, 0.46, 0, 0, 0, copper, 10).cyl(0.15, 0.15, 0.05, 0, 0.44, 0, C.steel, 10).cyl(0.11, 0.11, EPS, 0, 0.49, 0, C.dark, 10);
    b.m.identity();
    b.box(0.04, 0.13, 0.04, 0.09, 0.29, 0.26, C.dark);
    for (let j = 0; j < 8; j++) {
      b.m.makeRotationY(j * Math.PI / 4).setPosition(0.09, 0.4, 0.26);
      b.box(0.14, 0.04, 0.035, 0, 0, 0.14, C.red);
      if (j < 2) b.box(0.27, 0.03, 0.025, 0, 0, 0, C.red, 0, j * Math.PI / 4);
    }
    b.m.identity();
    return { h: 0.55 };
  }

  function watertower(b) {
    plot(b, 1, C.lawn);
    for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) b.box(0.06, 0.92, 0.06, x, 0.02, z, C.roofSlate);
    for (const s of [-1, 1]) b.box(0.44, 0.05, 0.04, 0, 0.41, s * 0.2, C.steel).box(0.04, 0.05, 0.44, s * 0.2, 0.41, 0, C.steel);
    b.cyl(0.35, 0.12, 0.22, 0, 0.72, 0, C.trim, 12).cyl(0.35, 0.35, 0.47, 0, 0.94, 0, C.water, 12);
    b.cyl(0.36, 0.36, 0.09, 0, 1.04, 0, ivory, 12).cyl(0, 0.4, 0.24, 0, 1.41, 0, C.roofRed, 12);
    return { h: 1.65 };
  }

  function statue(b) {
    plot(b, 1, C.paving);
    for (const x of [-0.36, 0.36]) for (const z of [-0.36, 0.36]) b.box(0.14, 0.09, 0.14, x, 0.02, z, C.hedge);
    b.box(0.53, 0.08, 0.53, 0, 0.02, 0, C.stone).hip(0.38, 0.4, 0.38, 0, 0.1, 0, C.roofSlate, 0.72);
    b.box(0.36, 0.06, 0.36, 0, 0.5, 0, C.stone).box(0.19, 0.11, 0.035, 0, 0.27, 0.17, C.yellow);
    // A bronze gardener holding a golden sapling aloft.
    for (const x of [-0.07, 0.07]) b.box(0.09, 0.22, 0.1, x, 0.56, 0, copper);
    b.hip(0.24, 0.3, 0.16, 0, 0.76, 0, copper, 0.8).blob(0.135, 0, 1.15, 0, copper);
    b.box(0.07, 0.25, 0.08, -0.14, 0.79, 0, copper).box(0.17, 0.08, 0.08, 0.18, 0.96, 0, copper);
    b.box(0.07, 0.25, 0.08, 0.23, 1, 0, copper).blob(0.1, 0.23, 1.32, 0, C.yellow, 1.35);
    return { h: 1.46 };
  }

  function rubble(b) {
    plot(b, 1, 0xa59682);
    b.box(0.56, 0.12, 0.08, -0.1, 0.02, -0.28, 0x76675b).box(0.09, 0.23, 0.27, -0.34, 0.02, -0.11, C.slab);
    for (let j = 0; j < 5; j++) b.box(0.11 + b.rnd() * 0.15, 0.04 + b.rnd() * 0.12, 0.15, b.rnd() * 0.58 - 0.29, 0.02, b.rnd() * 0.5 - 0.18, j % 2 ? C.stone : 0x847b72, 0, b.rnd() * 3);
    b.box(0.61, 0.05, 0.06, 0, 0.09, 0.08, C.trunk, 0, b.rnd() * 3).box(0.37, 0.04, 0.06, 0.14, 0.02, 0.31, C.dark, 0, -0.64);
    return { h: 0.25 };
  }

  function solar(b) {
    plot(b, 2, C.lawn);
    for (const z of [-0.61, 0, 0.61]) {
      for (const x of [-0.66, 0.66]) b.box(0.06, 0.22, 0.08, x, 0.02, z, C.dark);
      b.m.makeRotationX(0.46).setPosition(0, 0.24, z);
      b.box(1.8, 0.05, 0.53, 0, -0.05, 0, C.steel);
      for (let j = 0; j < 6; j++) for (const row of [-1, 1]) b.flat(0.278, 0.24, (j - 2.5) * 0.3, EPS, row * 0.13, row === 1 ? navy : 0x39669d);
      b.m.identity();
    }
    return { h: 0.37 };
  }

  function portico(b, z, roof) {
    b.box(0.76, 0.08, 0.4, 0, 0.02, z, C.stone).box(0.7, 0.05, 0.32, 0, 0.1, z, ivory);
    for (const x of [-0.29, -0.1, 0.1, 0.29]) b.cyl(0.035, 0.042, 0.51, x, 0.15, z + 0.1, ivory);
    b.box(0.73, 0.07, 0.36, 0, 0.66, z, ivory).gable(0.4, 0.18, 0.79, 0, 0.73, z, roof, Math.PI / 2, ivory);
    b.face(0, 0, 0.29, z - 0.09, 0.17, 0.29, C.door);
  }

  function university(b) {
    plot(b, 2, C.parkLawn);
    b.flat(0.19, 1.1, 0, 0.024, 0.42, C.path).flat(1.4, 0.13, 0, 0.024, 0.53, C.path);
    b.box(1.76, 0.69, 0.66, 0, 0.02, -0.51, C.brick).wrap(1.76, 0.66, 0, -0.51, 0.07, 3, 0.21, 10, 3, 0.09, 0.14, C.glass);
    b.hip(1.84, 0.23, 0.74, 0, 0.71, -0.51, C.roofSlate, 0.54);
    for (const x of [-0.71, 0.71]) {
      b.box(0.37, 0.48, 0.92, x, 0.02, 0.25, 0xc57250).wrap(0.37, 0.92, x, 0.25, 0.07, 2, 0.2, 2, 5, 0.1, 0.13, C.glass);
      b.hip(0.44, 0.18, 1, x, 0.5, 0.25, C.roofSlate, 0.36);
      tree(b, x * 0.55, 0.76, 1.1);
    }
    portico(b, -0.08, C.roofSlate);
    b.cyl(0.32, 0.32, 0.3, 0, 0.83, -0.45, ivory, 12);
    dome(b, 0, 1.13, -0.45, 0.36, copper);
    b.cyl(0, 0.05, 0.18, 0, 1.46, -0.45, C.yellow);
    return { h: 1.64 };
  }

  function mayor(b) {
    plot(b, 2, C.lawn);
    b.flat(0.25, 0.87, 0, 0.024, 0.53, C.path);
    b.box(1.34, 0.62, 0.74, 0, 0.02, -0.31, ivory).wrap(1.34, 0.74, 0, -0.31, 0.09, 2, 0.26, 7, 4, 0.105, 0.18, C.glassDeep);
    b.hip(1.46, 0.31, 0.85, 0, 0.64, -0.31, C.roofRed, 0.49);
    portico(b, 0.16, C.roofRed);
    flag(b, 0, 0.95, -0.31, C.red);
    for (const s of [-1, 1]) {
      b.box(0.59, 0.11, 0.09, s * 0.5, 0.02, 0.83, C.hedge).box(0.09, 0.11, 1.59, s * 0.84, 0.02, 0.08, C.hedge);
      tree(b, s * 0.62, 0.43, 1.55, true);
      for (let j = 0; j < 3; j++) b.blob(0.074, s * (0.31 + j * 0.16), 0.08, 0.64, j % 2 ? C.yellow : C.pink);
    }
    return { h: 1.39 };
  }

  function wheel(b) {
    plot(b, 2, C.paving);
    b.box(1.8, 0.15, 0.94, 0, 0.02, 0, C.wood).box(1.4, 0.07, 0.16, 0, 0.02, 0.55, C.stone);
    for (const s of [-1, 1]) {
      for (const z of [-0.24, 0.24]) {
        b.m.makeRotationZ(s * 0.4).setPosition(0, WHEEL_HUB, z);
        b.box(0.084, 1.17, 0.075, 0, -1.17, 0, navy);
      }
      b.m.identity();
      const x = s * 0.7;
      b.box(0.31, 0.33, 0.28, x, 0.02, 0.73, C.red).win(0, x, 0.23, 0.874, 0.21, 0.14, C.glassBlue);
      b.hip(0.4, 0.18, 0.36, x, 0.35, 0.73, C.yellow);
    }
    b.box(0.16, 0.16, 0.64, 0, WHEEL_HUB - 0.08, 0, C.yellow, LIGHT);
    return { h: WHEEL_HUB + 0.96 };
  }

  function wheelRotor(b) {
    const colors = [C.red, C.yellow, C.signBlue, copper];
    for (let j = 0; j < 12; j++) {
      b.m.makeRotationZ(j * Math.PI / 6);
      b.box(0.035, 0.85, 0.04, 0, 0, 0, ivory).box(0.17, 0.15, 0.25, 0, 0.78, 0, colors[j % 4]);
      b.box(0.1, 0.075, 0.26, 0, 0.82, 0, C.glassBlue, LIGHT);
      b.m.makeRotationZ((j + 0.5) * Math.PI / 6);
      for (const z of [-0.09, 0.09]) b.box(0.46, 0.044, 0.04, 0, 0.79, z, C.red);
    }
    b.m.identity();
    return { h: 0 };
  }

  function nuclear(b) {
    plot(b, 3, C.slab);
    const smoke = [];
    for (const x of [-0.68, 0.68]) {
      const z = -0.7;
      b.cyl(0.61, 0.64, 0.18, x, 0.02, z, C.dark, 14);
      b.cyl(0.44, 0.61, 0.49, x, 0.2, z, C.tower, 14).cyl(0.36, 0.44, 0.55, x, 0.69, z, C.tower, 14);
      b.cyl(0.38, 0.36, 0.35, x, 1.24, z, C.tower, 14).cyl(0.45, 0.38, 0.34, x, 1.59, z, C.tower, 14);
      b.cyl(0.47, 0.45, 0.065, x, 1.93, z, C.red, 14).cyl(0.4, 0.4, 0.01, x, 1.995, z, C.dark, 14);
      smoke.push([x, 2, z, 3.4, 0]);
    }
    b.cyl(0.54, 0.54, 0.66, -0.78, 0.02, 0.69, C.tank, 12).cyl(0.55, 0.55, 0.12, -0.78, 0.41, 0.69, copper, 12);
    dome(b, -0.78, 0.68, 0.69, 0.54, ivory);
    b.box(1.43, 0.59, 1.08, 0.59, 0.02, 0.72, 0x7d9bb0).wrap(1.43, 1.08, 0.59, 0.72, 0.22, 2, 0.17, 7, 5, 0.14, 0.1, C.glass);
    for (let j = 0; j < 3; j++) b.wedge(1.47, 0.18, 0.36, 0.59, 0.61, 0.36 + 0.36 * j, C.trim, 0, C.glassDeep);
    b.box(0.22, 0.13, 0.13, -0.19, 0.36, 0.7, C.steel);
    return { h: 2.01, smoke };
  }

  function stadium(b) {
    plot(b, 3, C.paving);
    b.flat(2.26, 1.53, 0, 0.024, 0, C.hedge);
    for (let j = -2; j <= 2; j++) b.flat(0.21, 1.24, j * 0.42, 0.028, 0, 0x71b965);
    for (const s of [-1, 1]) {
      b.flat(1.68, 0.03, 0, 0.032, s * 0.47, ivory).flat(0.03, 0.94, s * 0.83, 0.032, 0, ivory);
      b.box(0.1, 0.1, 0.34, s * 0.88, 0.03, 0, ivory);
      for (const z of [-1.11, 1.11]) {
        b.box(0.055, 1.13, 0.055, s * 1.16, 0.02, z, C.dark).box(0.4, 0.19, 0.1, s * 1.16, 1.15, z, C.roofSlate);
        b.box(0.34, 0.13, 0.11, s * 1.16, 1.18, z, ivory, LIGHT);
      }
    }
    b.flat(0.03, 0.94, 0, 0.032, 0, ivory).cyl(0.16, 0.16, EPS, 0, 0.032, 0, ivory, 16).cyl(0.13, 0.13, EPS, 0, 0.036, 0, C.hedge, 16);
    // Sweep the stepped bowl from pitch to parapet and down the outside wall.
    const point = (a, r, y) => [(1.12 + r) * Math.cos(a), y, (0.79 + r) * Math.sin(a)];
    for (let j = 0; j < 32; j++) {
      const a = j * Math.PI / 16, end = (j + 1) * Math.PI / 16;
      let p = point(a, 0, 0.02), q = point(end, 0, 0.02);
      const seat = j % 4 ? C.red : C.trim;
      for (const [r, y, color] of [[0, 0.14, C.dark], [0.13, 0.31, seat], [0.17, 0.31, ivory], [0.27, 0.51, seat], [0.34, 0.51, ivory], [0.26, 0.02, j % 2 ? C.roofSlate : C.steel]]) {
        const u = point(a, r, y), v = point(end, r, y);
        b.raw([...p, ...q, ...v, ...p, ...v, ...u], color);
        p = u; q = v;
      }
    }
    return { h: 1.34 };
  }

  function seaport(b) {
    plot(b, 3, C.slab);
    b.box(2.96, 0.1, 0.42, 0, 0.02, 1.28, C.wood);
    for (let j = -3; j <= 3; j++) b.box(0.105, 0.17, 0.105, j * 0.44, 0.02, 1.43, C.dark);
    b.box(1.34, 0.58, 0.94, -0.65, 0.02, -0.83, C.tank).gable(1.44, 0.23, 1.04, -0.65, 0.6, -0.83, C.roofSlate);
    b.wrap(1.34, 0.94, -0.65, -0.83, 0.39, 1, 0.16, 7, 4, 0.13, 0.1, C.glassDeep);
    for (const x of [-1, -0.3]) b.face(0, x, 0.19, -0.356, 0.46, 0.34, C.dark);
    const colors = [C.red, copper, C.yellow, C.signBlue];
    for (let j = 0; j < 8; j++) {
      const x = 0.43 + (j % 2) * 0.65, z = -1.14 + (j >> 1) * 0.39;
      for (let l = 0; l <= j % 3; l++) b.box(0.6, 0.245, 0.32, x, 0.02 + l * 0.25, z, colors[(j + l) % 4]);
    }
    for (const x of [-0.88, 0.88]) {
      for (const s of [-1, 1]) b.box(0.09, 0.82, 0.33, x + s * 0.21, 0.02, 0.75, C.yellow);
      b.box(0.58, 0.14, 0.41, x, 0.84, 0.75, C.yellow).box(0.19, 0.31, 0.22, x, 0.98, 0.73, C.yellow);
      b.box(0.18, 0.12, 1.26, x, 1.29, 0.83, C.yellow).box(0.29, 0.23, 0.3, x, 1.18, 0.27, C.dark);
      b.box(0.24, 0.2, 0.23, x, 1.08, 0.94, C.trim).win(0, x, 1.18, 1.059, 0.18, 0.12, C.glass);
      b.box(0.025, 0.54, 0.025, x, 0.75, 1.39, C.dark).box(0.16, 0.07, 0.09, x, 0.69, 1.39, C.red);
    }
    return { h: 1.41 };
  }

  function airport(b) {
    plot(b, 4, C.lawn);
    b.flat(3.72, 2.59, 0, 0.024, 0.6, C.slab).box(3.86, 0.02, 0.76, 0, 0.02, RUNWAY, C.dark);
    for (let j = -4; j <= 4; j++) b.flat(0.16, 0.035, j * 0.33, 0.044, RUNWAY, ivory);
    for (const s of [-1, 1]) {
      for (let j = -2; j <= 2; j++) b.flat(0.23, 0.055, s * 1.66, 0.044, RUNWAY + j * 0.115, ivory);
      b.flat(3.78, 0.025, 0, 0.044, RUNWAY + s * 0.34, ivory).flat(0.41, 0.48, s * 1.49, 0.028, -0.83, C.slab);
      for (let j = -3; j <= 3; j++) b.box(0.05, 0.05, 0.05, j * 0.58, 0.02, RUNWAY + s * 0.4, C.yellow, LIGHT);
    }
    b.box(2.65, 0.55, 0.8, -0.36, 0.024, 1.23, C.trim).wrap(2.65, 0.8, -0.36, 1.23, 0.08, 2, 0.22, 12, 4, 0.19, 0.19, C.glassDeep);
    b.box(2.86, 0.07, 1.04, -0.36, 0.574, 1.23, ivory).box(1.16, 0.05, 0.29, -0.36, 0.29, 1.73, navy);
    for (const x of [-1, 0.28]) {
      b.box(0.13, 0.14, 0.4, x - 0.2, 0.17, 0.64, C.steel);
      b.m.makeRotationY(-Math.PI / 2).setPosition(x, 0.03, 0.1);
      airliner(b, x < 0 ? C.red : C.signBlue);
      b.m.identity();
    }
    b.cyl(0.15, 0.24, 1.12, 1.44, 0.024, 1.16, ivory).cyl(0.33, 0.15, 0.15, 1.44, 1.144, 1.16, navy);
    b.cyl(0.36, 0.33, 0.23, 1.44, 1.294, 1.16, C.glassBlue, 8, 0.45).cyl(0.29, 0.39, 0.08, 1.44, 1.524, 1.16, ivory);
    b.box(0.035, 0.24, 0.035, 1.44, 1.604, 1.16, C.dark).box(0.08, 0.07, 0.08, 1.44, 1.844, 1.16, C.red, LIGHT);
    return { h: 1.92 };
  }

  return {
    police: make(police, 67), fire: make(fire, 71), pump: make(pump, 73), watertower: make(watertower, 79), statue: make(statue, 83),
    rubble: [89, 97, 101].map((seed) => make(rubble, seed)), solar: make(solar, 103), university: make(university, 107),
    mayor: make(mayor, 109), wheel: make(wheel, 113), wheelRotor: make(wheelRotor, 127), nuclear: make(nuclear, 131),
    stadium: make(stadium, 137), seaport: make(seaport, 139), airport: make(airport, 149),
  };
}
