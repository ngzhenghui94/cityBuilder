// Only active effects belong to the scene. All poses use game time, including the walk between daily tiles.
import * as THREE from 'three';
import { SIZE, KIND, TERRAIN, DISASTER, idx, isZone } from '../../sim/constants.js';
import { builder, LIGHT } from './build.js';
import { withColor } from './batch.js';

const TAU = Math.PI * 2, OFFSET = 0.5 - SIZE / 2;
const pose = new THREE.Object3D();

function instances(parent, geo, mat, count) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function put(mesh, i, x, y, z, w, h, d, yaw = 0, roll = 0, pitch = 0) {
  pose.position.set(x, y, z);
  pose.scale.set(w, h, d);
  pose.rotation.set(pitch, yaw, roll, 'YXZ');
  pose.updateMatrix();
  mesh.setMatrixAt(i, pose.matrix);
}

function createFires(group) {
  const b = builder();
  b.cyl(1, 0.65, 0.25, 0, 0, 0, 0xff5014, 6).cyl(0.62, 1, 0.32, 0, 0.25, 0, 0xff9217, 6);
  b.m.makeShear(0, 0, 1.2, 0, 0, 0).setPosition(0, 0.57, 0);
  b.cyl(0, 0.62, 0.43, 0, 0, 0, 0xffe354, 6);
  const flame = instances(group, b.build(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }), DISASTER.maxFires * 4);
  const smoke = instances(group, new THREE.IcosahedronGeometry(1), new THREE.MeshLambertMaterial({
    color: 0x433c3d, transparent: true, opacity: 0.86, depthWrite: false,
  }), DISASTER.maxFires * 4);

  // Additive light falls off to black at the rim, so neighbouring fires can share the street.
  const pool = new THREE.RingGeometry(0, 1, 16, 4).rotateX(-Math.PI / 2), at = pool.attributes.position;
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const f = Math.max(0, 1 - Math.hypot(at.getX(i), at.getZ(i))) ** 2.5; // steep in linear light, even on screen
    colors.set([f, 0.22 * f, 0.02 * f], i * 3);
  }
  pool.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const glow = instances(group, pool, new THREE.MeshBasicMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false,
  }), DISASTER.maxFires);

  return (world, time) => {
    const count = world.fires.length;
    glow.count = count;
    flame.count = smoke.count = count * 4;
    for (let n = 0; n < count; n++) {
      const i = world.fires[n].i, kind = world.kind[i];
      const x = i % SIZE + OFFSET, z = ((i / SIZE) | 0) + OFFSET;
      const size = kind === KIND.NONE ? 0.68 : 1;
      const tall = (kind === KIND.RES || kind === KIND.COM) && world.level[i] === 3;
      const height = tall ? (kind === KIND.COM ? 3.2 : 2.7) : size * (isZone(kind) && world.level[i] === 1 ? 1.25 : 1.65);
      const phase = i * 1.71, radius = size * (1.52 + 0.14 * Math.sin(time * 12 + phase));
      put(glow, n, x, 0.095, z, radius, 1, radius);
      for (let k = 0; k < 4; k++) {
        const slot = n * 4 + k, angle = phase + k * TAU / 3, wave = Math.sin(time * 13 + k * 4 + phase);
        const r = k ? size * 0.33 : 0, w = size * (k ? 0.25 : 0.37) * (1 - wave * 0.1);
        put(flame, slot, x + r * Math.cos(angle), 0.08, z + r * Math.sin(angle),
          w, height * ((k ? 0.78 : 1.08) + wave * 0.14), w, angle + wave * 0.7, 0.09 * wave);
        const p = (time * 0.64 + phase + k / 4) % 1;
        const puff = size * (0.23 + 0.35 * p) * Math.min(1, p * 7, (1 - p) * 3);
        put(smoke, slot, x + p * p * 0.9, height + p * 1.95, z + p * 0.3 + wave * 0.055, puff, puff, puff, angle);
      }
    }
    glow.instanceMatrix.needsUpdate = flame.instanceMatrix.needsUpdate = smoke.instanceMatrix.needsUpdate = true;
  };
}

function funnelGeometry() {
  // A bent axis and helical ridges keep the whirl visible as it spins, even seen from above.
  const geo = new THREE.CylinderGeometry(1, 1, 5, 14, 24).translate(0, 2.5, 0);
  const pos = geo.attributes.position, colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const shade = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), t = y / 5;
    const curl = Math.sin(Math.atan2(z, x) * 2 + t * 23);
    const r = (0.12 + t * 0.65 + t ** 3 * 0.78) * (1 + curl * 0.13);
    pos.setXYZ(i, r * x + 0.22 * Math.sin(t * 7), y, r * z + 0.3 * t);
    shade.setHex(curl > 0.35 ? 0xa1a3ac : curl < -0.35 ? 0x4b4757 : 0x757684);
    colors.setXYZ(i, shade.r, shade.g, shade.b);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  return geo;
}

function createTornado(group) {
  const funnel = new THREE.Mesh(funnelGeometry(), new THREE.MeshLambertMaterial({
    vertexColors: true, flatShading: true, emissive: 0x211f2a, transparent: true,
  }));
  group.add(funnel);
  const debris = instances(group, new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ transparent: true }), 18);
  const color = new THREE.Color(), scraps = [0xaa5a38, 0x514339, 0xe1bf88];
  for (let k = 0; k < debris.count; k++) debris.setColorAt(k, color.setHex(scraps[k % 3]));
  return (time, fade) => {
    funnel.material.opacity = fade * 0.94;
    debris.material.opacity = fade;
    funnel.rotation.y = -time * 4.6;
    for (let k = 0; k < debris.count; k++) {
      const p = (k * 0.383 + time * 0.22) % 1, a = k * 2.4 + time * (6 + k % 4);
      const r = 0.65 + p * p * 1.6 + (k % 3) * 0.13, w = 0.27 * Math.min(1, p * 8, (1 - p) * 6);
      put(debris, k, r * Math.cos(a), p * 4.9, r * Math.sin(a), w, w * 0.3, w * 0.5, a, a * 1.3, a * 0.5);
    }
    debris.instanceMatrix.needsUpdate = true;
  };
}

const SHELL = 0xf04a22, CORAL = 0xff742c, JOINT = 0xb32f19, CREAM = 0xffdfa1, INK = 0x271d27;

function crabBody() {
  const b = builder(83);
  b.m.makeScale(1.42, 1, 0.96);
  b.cyl(0.5, 0.36, 0.17, 0, 0.32, 0, CREAM, 10).cyl(0.45, 0.54, 0.2, 0, 0.49, 0, SHELL, 10);
  b.cyl(0.29, 0.45, 0.12, 0, 0.69, 0, CORAL, 10);
  b.m.identity();
  b.box(0.22, 0.05, 0.04, 0, 0.55, 0.485, INK).box(0.07, 0.055, 0.045, 0.045, 0.56, 0.49, CREAM);
  for (const side of [-1, 1]) {
    b.cyl(0.052, 0.072, 0.32, side * 0.24, 0.69, 0.26, JOINT);
    b.blob(0.175, side * 0.24, 1.04, 0.26, 0xfff6d6, 1.1);
    b.blob(0.105, side * 0.22, 1.095, 0.36, INK);
    b.box(0.042, 0.045, 0.046, side * 0.22, 1.15, 0.428, 0xffffff, LIGHT);
    b.cyl(0.066, 0.066, 0.015, side * 0.19, 0.808, -0.09, 0xffad4c);
    b.blob(0.26, side * 0.84, 0.88, 0.39, SHELL);
    b.m.makeRotationZ(-side * 0.77).setPosition(side * 0.5, 0.48, 0.32);
    b.cyl(0.115, 0.088, 0.5, 0, 0, 0, JOINT);
    b.m.identity();
  }
  return b.build();
}

function createCrab(group, mat) {
  const leg = builder();
  leg.m.makeRotationZ(-1.16);
  leg.cyl(0.085, 0.07, 0.39, 0, 0, 0, CORAL, 6);
  leg.m.makeRotationZ(0.39).setPosition(0.35, 0.15, 0);
  leg.cyl(0.094, 0.02, 0.61, 0, -0.61, 0, SHELL, 6).blob(0.105, 0, 0, 0, JOINT);
  const claw = builder();
  claw.cyl(0.071, 0.116, 0.23, 0, 0, 0, CORAL, 7);
  claw.m.makeRotationZ(0.58).setPosition(0, 0.21, 0);
  claw.cyl(0.008, 0.072, 0.165, 0, 0, 0, CREAM, 7);

  const body = withColor(instances(group, crabBody(), mat, 1));
  const legs = withColor(instances(group, leg.build(), mat, 6));
  const pincers = withColor(instances(group, claw.build(), mat, 4));
  body.castShadow = legs.castShadow = pincers.castShadow = true;
  return (time, hit) => {
    const step = time * 12;
    group.rotation.z = Math.sin(step) * 0.04 + hit * 0.19;
    group.position.y += Math.abs(Math.sin(step)) * 0.046 + hit * 0.12;
    for (let k = 0; k < 6; k++) {
      const side = k < 3 ? -1 : 1, row = k % 3 - 1, stride = step + k * Math.PI;
      const lift = Math.max(0, Math.sin(stride));
      put(legs, k, side * 0.46 + Math.cos(stride) * 0.088, 0.42 + lift * 0.095, row * 0.23,
        1, 1, 1, (side < 0 ? Math.PI : 0) - side * row * 0.48, lift * 0.14);
    }
    for (let k = 0; k < 4; k++) {
      const side = k < 2 ? -1 : 1, jaw = k % 2 ? 1 : -1;
      const open = 1 - Math.max(0, Math.sin(time * 5 + side)) ** 4;
      put(pincers, k, side * 0.84 + jaw * 0.107, 0.97, 0.39, 1, 1, 1, jaw < 0 ? Math.PI : 0, 0.06 - open * 0.49);
    }
    legs.instanceMatrix.needsUpdate = pincers.instanceMatrix.needsUpdate = true;
  };
}

export function createDisasters(scene, mat) {
  const fires = new THREE.Group(), tornado = new THREE.Group(), crab = new THREE.Group();
  const burn = createFires(fires), twist = createTornado(tornado), scuttle = createCrab(crab, mat);
  const dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), new THREE.MeshLambertMaterial({
    color: 0xd5b98e, transparent: true, depthWrite: false,
  }), 12);
  dust.frustumCulled = false;
  dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  let last = null, actor = null, x = 0, z = 0, yaw = 0, sink = 0, health = 0, hit = 0, born = 0, finalDay = 0;

  return {
    get active() { return !!(fires.parent || actor); },
    update(dt, world, time) {
      if (world.fires.length) {
        if (!fires.parent) scene.add(fires);
        burn(world, time);
      } else fires.removeFromParent();

      const s = world.storm;
      if (s !== last) {
        actor?.removeFromParent();
        last = s;
        actor = null;
        if (!s) return;
        actor = s.id === 'crab' ? crab : tornado;
        scene.add(actor);
        actor.add(dust);
        x = s.x; z = s.y;
        yaw = Math.abs(s.tx - x) > Math.abs(s.ty - z) ? 0 : Math.PI / 2;
        sink = world.terrain[idx(x, z)] === TERRAIN.WATER ? 1 : 0;
        health = s.health;
        hit = 0;
        born = finalDay = time;
      }
      if (!s) return;
      const dx = s.x - x, dz = s.y - z, distance = Math.hypot(dx, dz);
      if (distance > 2.5) {
        x = s.x; z = s.y;
      } else if (distance > 0) {
        const step = Math.min(1, dt * 2.5 / distance);
        x += dx * step;
        z += dz * step;
      }
      actor.position.set(x + OFFSET, 0, z + OFFSET);
      const giant = actor === crab;
      if (giant) {
        if (s.health < health) hit = 1;
        else hit = Math.max(0, hit - dt * 4);
        health = s.health;
        if (distance > 0.01) yaw += ((Math.abs(dx) > Math.abs(dz) ? 0 : Math.PI / 2) - yaw) * (1 - Math.exp(-dt * 11));
        const water = world.terrain[idx(Math.round(x), Math.round(z))] === TERRAIN.WATER;
        sink += ((water ? 1 : 0) - sink) * (1 - Math.exp(-dt * 9));
        actor.position.y = -sink * (0.54 + 0.055 * Math.sin(time * 5));
        actor.rotation.y = yaw;
        scuttle(time, hit);
        dust.material.opacity = 0.68 * (1 - sink);
      } else {
        // A funnel reaching its destination at the map edge can leave before its timer expires.
        const edge = s.tx === 0 || s.ty === 0 || s.tx === SIZE - 1 || s.ty === SIZE - 1;
        if (s.left > 1 && !(edge && Math.abs(s.tx - s.x) <= 1 && Math.abs(s.ty - s.y) <= 1)) finalDay = time;
        const fade = Math.min(1, 0.25 + (time - born) * 2, Math.max(0, 1 - (time - finalDay) * 1.6));
        twist(time, fade);
        dust.material.opacity = 0.8 * fade;
      }
      dust.count = giant ? 6 : 12;
      for (let k = 0; k < dust.count; k++) {
        const p = (time * 1.8 + k * 0.39) % 1, a = time * 6 + k * 2.4;
        const r = 0.3 + p * 0.76, w = Math.sin(p * Math.PI) * (giant ? 0.14 : 0.33);
        const px = giant ? (k < 3 ? -1 : 1) * (0.85 + p * 0.3) : r * Math.cos(a);
        const pz = giant ? (k % 3 - 1) * 0.39 : r * Math.sin(a);
        put(dust, k, px, 0.04 + p * (giant ? 0.15 : 0.48), pz, w, w * 0.8, w, a);
      }
      dust.instanceMatrix.needsUpdate = true;
    },
  };
}
