import * as THREE from 'three';

const CYCLE = 240; // real seconds per day at speed 1
const START = 0.11; // phase 0 = sun due "east", 0.25 = noon; this is mid-morning
const SHADOW_SIZE = 2048;
const smooth = THREE.MathUtils.smoothstep;
const col = (hex) => new THREE.Color(hex);

// Key looks. Everything between them is interpolated by sun height.
const LOOK = {
  day: { sun: col('#ffedd0'), sunI: 3.0, hemiSky: col('#cfe5ff'), hemiGround: col('#b0a888'), hemiI: 1.2, top: col('#4f9bdc'), horizon: col('#cde4ee') },
  dusk: { sun: col('#ffab6a'), sunI: 2.8, hemiSky: col('#f0c6b4'), hemiGround: col('#7d6468'), hemiI: 1.05, top: col('#4a5a9c'), horizon: col('#f4b088') },
  night: { sun: col('#9db8ff'), sunI: 0.95, hemiSky: col('#6f8fd8'), hemiGround: col('#27304f'), hemiI: 0.9, top: col('#0a1230'), horizon: col('#243660') },
};

// The sun arcs from screen-left to screen-right of the starting view, always leaning towards the
// viewer so the faces you look at are lit and shadows fall away from you.
const ARC = new THREE.Vector3(-1, 0, 1).normalize();
const LEAN = new THREE.Vector3(1, 0, 1).normalize();
const UP = new THREE.Vector3(0, 1, 0);

export function createSky(scene) {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 1.5;
  const hemi = new THREE.HemisphereLight();
  scene.add(sun, sun.target, hemi);

  scene.fog = new THREE.Fog(0xffffff, 60, 240);

  const uniforms = { top: { value: col(0) }, horizon: { value: col(0) } };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 24, 12),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // tone mapped like everything else, so the horizon matches the fog colour exactly
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          gl_FragColor = vec4(mix(horizon, top, pow(smoothstep(0.0, 0.4, h), 0.7)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  scene.add(dome);

  const dir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), centre = new THREE.Vector3();
  const state = { phase: START, night: 0 };

  function blend(a, b, t) {
    sun.color.lerpColors(a.sun, b.sun, t);
    hemi.color.lerpColors(a.hemiSky, b.hemiSky, t);
    hemi.groundColor.lerpColors(a.hemiGround, b.hemiGround, t);
    hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t);
    uniforms.top.value.lerpColors(a.top, b.top, t);
    uniforms.horizon.value.lerpColors(a.horizon, b.horizon, t);
    return THREE.MathUtils.lerp(a.sunI, b.sunI, t);
  }

  // Keep the shadow map tight around what the camera looks at, so shadows stay crisp when zoomed in.
  function fitShadow(rig) {
    // quantised so the map does not rescale (and shimmer) on every zoom step
    const half = Math.min(52, 10 * 1.25 ** Math.ceil(Math.log(Math.max(1, rig.dist * 0.085)) / Math.log(1.25)));
    const cam = sun.shadow.camera;
    if (cam.right !== half) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.updateProjectionMatrix();
    }
    // snap the centre to whole shadow texels (in light space) so panning does not make edges crawl
    const texel = (2 * half) / SHADOW_SIZE;
    right.crossVectors(UP, dir).normalize();
    up.crossVectors(dir, right);
    const snap = (v) => Math.round(rig.target.dot(v) / texel) * texel;
    centre.set(0, 0, 0).addScaledVector(right, snap(right)).addScaledVector(up, snap(up)).addScaledVector(dir, rig.target.dot(dir));
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(dir, 120);
    sun.target.updateMatrixWorld();
  }

  // dt is already speed-scaled (0 while paused). rig = camera rig from camera.js.
  function update(dt, rig) {
    state.phase = (state.phase + dt / CYCLE) % 1;
    const a = state.phase * Math.PI * 2;
    const s = Math.sin(a) + 0.45; // sun height; the bias makes days longer than nights

    const intensity = s >= 0
      ? blend(LOOK.dusk, LOOK.day, smooth(s, 0, 0.55))
      : blend(LOOK.dusk, LOOK.night, smooth(-s, 0, 0.3));
    state.night = 1 - smooth(s, -0.25, 0.2);

    // One light plays both sun and moon. It fades to black at the hand-over so the swap is invisible,
    // and the sky light fills in for it so twilight is never darker than night.
    const HANDOVER = -0.12;
    const fade = s > HANDOVER ? smooth(s, HANDOVER, 0.1) : smooth(-s, -HANDOVER, 0.3);
    if (s > HANDOVER) dir.copy(ARC).multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.max(0.34, s * 0.75));
    else dir.copy(ARC).multiplyScalar(-0.5 * Math.cos(a)).addScaledVector(UP, 0.8);
    sun.intensity = intensity * fade;
    hemi.intensity *= 1 + 0.6 * (1 - fade);
    dir.addScaledVector(LEAN, 0.5).normalize();

    scene.fog.color.copy(uniforms.horizon.value);
    scene.fog.near = rig.dist + 25;
    scene.fog.far = rig.dist + 190;
    dome.position.copy(rig.camera.position);
    fitShadow(rig);
  }

  return { update, state, sun, hemi };
}
