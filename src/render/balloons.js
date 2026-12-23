import * as THREE from 'three';
import { builder } from './city/build.js';

const colours = [0xec5632, 0x329fa4, 0xffaa21, 0x4775ca, 0xd64b78, 0x70ae3d];

function balloon(colour) {
  const b = builder();
  b.box(0.32, 0.23, 0.32, 0, 0, 0, 0x975330);
  b.box(0.35, 0.06, 0.35, 0, 0.2, 0, 0xeaa44b);
  for (const x of [-0.13, 0.13]) for (const z of [-0.13, 0.13]) b.box(0.022, 0.33, 0.022, x, 0.25, z, 0x4a3230);
  const cream = 0xffebbb;
  b.cyl(0.48, 0.19, 0.41, 0, 0.55, 0, colour, 12);
  b.cyl(0.62, 0.48, 0.21, 0, 0.96, 0, cream, 12);
  b.cyl(0.7, 0.62, 0.26, 0, 1.17, 0, colour, 12);
  b.cyl(0.65, 0.7, 0.24, 0, 1.43, 0, colour, 12);
  b.cyl(0.48, 0.65, 0.22, 0, 1.67, 0, cream, 12);
  b.cyl(0.16, 0.48, 0.15, 0, 1.89, 0, colour, 12);
  return b.build();
}

export function createBalloons(scene) {
  const fleet = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  return (count, time) => {
    while (fleet.length < count) {
      const mesh = new THREE.Mesh(balloon(colours[fleet.length]), material);
      scene.add(mesh);
      fleet.push(mesh);
    }
    for (let i = 0; i < fleet.length; i++) {
      const mesh = fleet[i];
      mesh.visible = i < count;
      if (!mesh.visible) continue;
      const t = reduce.matches ? 0 : time;
      const angle = t * 0.018 + i * 2.4;
      const radius = 11 + i % 3 * 3;
      mesh.position.set(radius * Math.cos(angle), 4.5 + Math.sin(t * 0.42 + i), radius * Math.sin(angle));
      mesh.rotation.z = 0.045 * Math.sin(t * 0.68 + i);
    }
  };
}
