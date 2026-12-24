import * as THREE from 'three';
import { SIZE } from '../sim/constants.js';

const HALF = SIZE / 2;
const MIN_DIST = 7, MAX_DIST = SIZE * 1.9;
const MIN_PITCH = 0.32, MAX_PITCH = 1.45; // radians above the horizon
const clamp = THREE.MathUtils.clamp;

const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();

// Orbit camera around a point on the ground. Uses right/middle mouse, wheel and keys; never the left button.
export function createCameraRig(canvas) {
  const camera = new THREE.PerspectiveCamera(34, 1, 1, 1200);
  const cur = { target: new THREE.Vector3(), yaw: Math.PI / 4, pitch: 0.76, dist: 52 };
  const goal = { target: new THREE.Vector3(), yaw: cur.yaw, pitch: cur.pitch, dist: cur.dist };
  const keys = new Set();
  const hit = new THREE.Vector3();
  let lastX = 0, lastY = 0, focusing = false;
  const corners = [[0, 0], [0, 0], [0, 0], [0, 0]];

  function place() {
    const c = Math.cos(cur.pitch);
    camera.position.set(
      cur.target.x + cur.dist * c * Math.sin(cur.yaw),
      cur.dist * Math.sin(cur.pitch),
      cur.target.z + cur.dist * c * Math.cos(cur.yaw),
    );
    camera.lookAt(cur.target);
    camera.updateMatrixWorld();
  }

  // Ground point (y = 0) under a client position, or null when the ray misses the plane.
  function groundPoint(clientX, clientY, out) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(ground, out);
  }

  // Clockwise from top left, in minimap pixels. Don't clip to the map: the HUD clips the polygon.
  function viewCorners() {
    for (let n = 0; n < 4; n++) {
      ndc.set(n === 0 || n === 3 ? -1 : 1, n < 2 ? 1 : -1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(ground, hit)) ray.ray.at(camera.far, hit);
      corners[n][0] = hit.x + HALF;
      corners[n][1] = hit.z + HALF;
    }
    return corners;
  }

  function focus(i) {
    goal.target.set((i % SIZE) + 0.5 - HALF, 0, ((i / SIZE) | 0) + 0.5 - HALF);
    goal.dist = Math.min(cur.dist, 26);
    focusing = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setView({});
  }

  function interruptFocus() {
    if (!focusing) return;
    focusing = false;
    goal.target.copy(cur.target);
    goal.dist = cur.dist;
  }

  // Move the goal target along the view-relative ground axes.
  function pan(right, forward) {
    const s = Math.sin(goal.yaw), c = Math.cos(goal.yaw);
    goal.target.x += right * c - forward * s;
    goal.target.z += -right * s - forward * c;
  }

  function limit() {
    goal.target.x = clamp(goal.target.x, -HALF, HALF);
    goal.target.z = clamp(goal.target.z, -HALF, HALF);
    goal.dist = clamp(goal.dist, MIN_DIST, MAX_DIST);
    goal.pitch = clamp(goal.pitch, MIN_PITCH, MAX_PITCH);
  }

  function move(dx, dy, zoom = 1) {
    interruptFocus();
    const upp = (2 * goal.dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / canvas.clientHeight;
    pan(-dx * upp, (dy * upp) / Math.sin(goal.pitch));
    goal.dist *= zoom;
    limit();
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    lastX = e.clientX;
    lastY = e.clientY;
    if (e.button === 0) return;
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 1) e.preventDefault(); // no middle-click autoscroll
  });

  // Driven by e.buttons rather than pointerdown/up so a right-press during a left-drag still works.
  canvas.addEventListener('pointermove', (e) => {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    const rotate = e.buttons & 4 || (e.buttons & 2 && e.altKey);
    if (rotate) {
      interruptFocus();
      goal.yaw -= dx * 0.006;
      goal.pitch += dy * 0.005;
      limit();
    } else if (e.buttons & 2) move(dx, dy);
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    interruptFocus();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    const before = goal.dist;
    goal.dist = clamp(before * Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0015)), MIN_DIST, MAX_DIST);
    // zoom towards the pointer: keep the ground point under it roughly in place
    if (groundPoint(e.clientX, e.clientY, hit)) goal.target.lerp(hit, 1 - goal.dist / before);
    limit();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    // also clears: macOS never sends keyup for keys released while Cmd is held
    if (e.ctrlKey || e.metaKey) return keys.clear();
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], dialog[open]')) return;
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  const axis = (pos, pos2, neg, neg2) => (keys.has(pos) || keys.has(pos2) ? 1 : 0) - (keys.has(neg) || keys.has(neg2) ? 1 : 0);

  function update(dt) {
    if (keys.size) {
      const right = axis('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'), forward = axis('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown');
      const turn = axis('KeyE', '', 'KeyQ', ''), tilt = axis('KeyR', '', 'KeyF', '');
      if (right || forward || turn || tilt) interruptFocus();
      const step = goal.dist * 0.7 * dt;
      pan(right * step, forward * step);
      goal.yaw += turn * 1.6 * dt;
      goal.pitch += tilt * 0.9 * dt;
      limit();
    }
    const k = 1 - Math.exp(-dt * 12);
    cur.target.lerp(goal.target, k);
    cur.yaw += (goal.yaw - cur.yaw) * k;
    cur.pitch += (goal.pitch - cur.pitch) * k;
    cur.dist += (goal.dist - cur.dist) * k;
    if (focusing && cur.target.distanceToSquared(goal.target) < 1e-6 && Math.abs(cur.dist - goal.dist) < 0.001) focusing = false;
    place();
  }

  function setAspect(aspect) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  // Jump straight to a view (no easing). Any of target [x, z], yaw, pitch, dist.
  function setView(view) {
    focusing = false;
    if (view.target) goal.target.set(view.target[0], 0, view.target[1]);
    for (const key of ['yaw', 'pitch', 'dist']) if (view[key] !== undefined) goal[key] = view[key];
    limit();
    cur.target.copy(goal.target);
    Object.assign(cur, { yaw: goal.yaw, pitch: goal.pitch, dist: goal.dist });
    place();
  }

  place();
  return { camera, update, move, setAspect, setView, focus, viewCorners, groundPoint, target: cur.target, get dist() { return cur.dist; } };
}
