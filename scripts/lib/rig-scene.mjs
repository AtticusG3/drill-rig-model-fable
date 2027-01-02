// Builds the whole site in Node with DOM stubs, wired like src/main.js but without a renderer, so a
// check can run the rig and the site life together. Used by scripts/seasonal-check.mjs.
import * as THREE from 'three';

const ctx = new Proxy({}, {
  get(t, k) {
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray((w ?? x) * (h ?? y) * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return () => ({ width: 10 });
    return k in t ? t[k] : () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
const makeEl = (tag) => ({
  tagName: tag, style: {}, children: [], width: 0, height: 0, getContext: () => ctx,
  appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); },
  addEventListener() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
});
globalThis.document = { createElement: makeEl, createElementNS: (ns, t) => makeEl(t), getElementById: makeEl, body: makeEl('body'), createTextNode: (text) => ({ text }) };
globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {} };

const imp = (p) => import(new URL(`../../src/${p}`, import.meta.url));
const [{ buildEnvironment, makeSkyEnvScene }, { buildMast }, { buildSubstructure }, { buildHoistingAssembly }, { buildDrawworks }, { buildPipeHandling }, { buildWellControl },
  { buildMudSystem }, { buildAuxiliary }, { buildThirdParty }, { buildDrillString }, { buildFloorEquipment }, { ParticleSystem }, { buildTraffic }, { buildWildlife },
  { createDayNight }, { RigAnimator }, { TelemetryValidator }, { LiveDriver }] = await Promise.all([
  'environment.js', 'rig/mast.js', 'rig/substructure.js', 'rig/topDrive.js', 'rig/drawworks.js', 'rig/pipeHandling.js', 'rig/wellControl.js',
  'rig/mudSystem.js', 'rig/auxiliary.js', 'rig/thirdParty.js', 'rig/drillString.js', 'rig/floorEquipment.js', 'site/particles.js', 'site/vehicles.js', 'site/wildlife.js',
  'site/dayNight.js', 'animations.js', 'telemetry/validator.js', 'telemetry/liveDriver.js'].map(imp));

/** One fresh site. `step(dt)` does what one frame of src/main.js does: rig, site life, then `rig.seasonal` if set. */
export function buildRigScene() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 280, 1250);
  const env = buildEnvironment();
  const mast = buildMast();
  const sub = buildSubstructure();
  const hoist = buildHoistingAssembly(mast);
  const drawworks = buildDrawworks(mast);
  const bop = buildWellControl();
  const pipe = buildPipeHandling();
  const mud = buildMudSystem(hoist, bop);
  const aux = buildAuxiliary();
  const thirdParty = buildThirdParty();
  const string = buildDrillString();
  const floor = buildFloorEquipment();
  const rigGroup = new THREE.Group();
  rigGroup.add(mast.group, sub.group, floor.group, hoist.group, hoist.linkGroup, hoist.lines, hoist.serviceLoop.mesh, string.group, drawworks.group, drawworks.fastLine, bop.group);
  const particles = new ParticleSystem(900);
  const traffic = buildTraffic(particles);
  const wildlife = buildWildlife(particles);
  scene.add(env.group, rigGroup, pipe.group, mud.group, aux.group, thirdParty.group, traffic.group, wildlife.group, particles.points);
  const site = { enabled: true, time: 0 };
  const envSky = makeSkyEnvScene();
  const dayNight = createDayNight({
    scene, renderer: { toneMappingExposure: 1 }, sun: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight(), ambient: new THREE.AmbientLight(),
    skyMat: env.skyMat, envSky, bakeEnvironment() {}, particles, wildlife,
  });
  const rig = { scene, envSky, mast, sub, hoist, drawworks, pipe, mud, bop, aux, string, floor, thirdParty, traffic, wildlife, env, site, dayNight, obstacleRoots: [rigGroup, pipe.group, mud.group, aux.group, thirdParty.group] };
  const animator = new RigAnimator(rig);
  rig.animator = animator;
  animator.live = new LiveDriver(new TelemetryValidator());
  let nowMs = 0;
  rig.step = (dt) => {
    nowMs += dt * 1000;
    animator.applyView(animator.frame(dt, nowMs));
    site.time += dt;
    env.update(dt, site.time);
    thirdParty.update(dt, site.time);
    traffic.state.enabled = site.enabled;
    traffic.update(dt, site.time);
    if (site.enabled) wildlife.update(dt, site.time);
    particles.update(dt);
    dayNight.update(dt);
    if (rig.seasonal) rig.seasonal.update(dt);
  };
  rig.particles = particles;
  rig.dispose = () => disposeRigScene(rig);
  return rig;
}

/** Disposes geometries, materials, and textures in a rig scene and detaches all children. */
export function disposeRigScene(rig) {
  if (!rig) return;
  const disposed = new Set();
  const disposeTexture = (t) => {
    if (!t || !t.isTexture || disposed.has(t)) return;
    disposed.add(t);
    if (typeof t.dispose === 'function') t.dispose();
  };
  const disposeMaterial = (m) => {
    if (!m || disposed.has(m)) return;
    disposed.add(m);
    for (const v of Object.values(m)) {
      if (v && v.isTexture) disposeTexture(v);
      else if (v && typeof v === 'object' && v.value && v.value.isTexture) disposeTexture(v.value);
    }
    if (m.uniforms) {
      for (const u of Object.values(m.uniforms)) {
        if (u && u.value && u.value.isTexture) disposeTexture(u.value);
      }
    }
    if (typeof m.dispose === 'function') m.dispose();
  };
  const disposeRoot = (root) => {
    if (!root || typeof root.traverse !== 'function') return;
    const nodes = [];
    root.traverse((o) => {
      nodes.push(o);
      if (o.geometry && !disposed.has(o.geometry)) {
        disposed.add(o.geometry);
        if (typeof o.geometry.dispose === 'function') o.geometry.dispose();
      }
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(disposeMaterial);
        else disposeMaterial(o.material);
      }
    });
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].children && nodes[i].children.length) nodes[i].clear();
    }
  };
  if (rig.scene) {
    disposeTexture(rig.scene.background);
    disposeTexture(rig.scene.environment);
    disposeRoot(rig.scene);
  }
  if (rig.envSky?.scene) disposeRoot(rig.envSky.scene);
  if (rig.envSky?.material) disposeMaterial(rig.envSky.material);
}
