// Equivalence and benchmark check for routeClearance optimization and async startup validation.
// Usage: node scripts/startup-validation-check.mjs
import * as THREE from 'three';
import { performance } from 'node:perf_hooks';

// Minimal DOM stubs for headless scene build (same pattern as scripts/site-smoke.mjs)
const grad = { addColorStop() {} };
const ctxStub = new Proxy({}, {
  get(t, k) {
    if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
    if (k === 'measureText') return () => ({ width: 10 });
    if (k in t) return t[k];
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
function makeEl(tag) {
  return {
    tagName: tag, style: {}, className: '', textContent: '', innerHTML: '', children: [], width: 0, height: 0,
    getContext() { return ctxStub; }, appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); },
    addEventListener() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  };
}
globalThis.document = { createElement: makeEl, createElementNS: makeEl, getElementById: makeEl, body: makeEl('body'), createTextNode: (t) => ({ text: t }) };
globalThis.window = { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, addEventListener() {} };

const imp = (p) => import(new URL(p, import.meta.url));
const { buildMast } = await imp('../src/rig/mast.js');
const { buildSubstructure } = await imp('../src/rig/substructure.js');
const { buildHoistingAssembly } = await imp('../src/rig/topDrive.js');
const { buildDrawworks } = await imp('../src/rig/drawworks.js');
const { buildPipeHandling } = await imp('../src/rig/pipeHandling.js');
const { buildWellControl } = await imp('../src/rig/wellControl.js');
const { buildMudSystem } = await imp('../src/rig/mudSystem.js');
const { buildAuxiliary } = await imp('../src/rig/auxiliary.js');
const { buildThirdParty } = await imp('../src/rig/thirdParty.js');
const { buildDrillString } = await imp('../src/rig/drillString.js');
const { buildFloorEquipment } = await imp('../src/rig/floorEquipment.js');
const { buildEnvironment } = await imp('../src/environment.js');
const { ParticleSystem } = await imp('../src/site/particles.js');
const { buildTraffic, routeClearance } = await imp('../src/site/vehicles.js');
const { buildWildlife } = await imp('../src/site/wildlife.js');
const { RigAnimator } = await imp('../src/animations.js');
const { collectBoxes, runValidation, runValidationAsync } = await imp('../src/validation.js');
const { GATE_Z } = await imp('../src/site/terrain.js');

// Reference O(S x B) implementation matching the original routeClearance before optimization.
const TRUCK_HALF_WIDTH = 1.25;
function referenceRouteClearance(route, boxes) {
  let min = Infinity;
  let where = null;
  const relevant = boxes.filter((b) => b.max.y > 0.45 && b.min.y < 3.6);
  for (let i = 8; i < route.n - 8; i += 2) {
    const c = route.samples[i];
    if (c.z > GATE_Z + 8) continue;
    const r = route.samples[i - 8];
    const f = route.samples[i + 8];
    for (const p of [r, c, f]) {
      for (const b of relevant) {
        const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
        const dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
        const d = Math.hypot(dx, dz) - TRUCK_HALF_WIDTH;
        if (d < min) { min = d; where = [p.x, p.z]; }
      }
    }
  }
  return { min, where };
}

let failed = 0;
function assert(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function sameClearance(a, b) {
  const minOk = (a.min === Infinity && b.min === Infinity) || Math.abs(a.min - b.min) < 1e-12;
  const whereOk = (a.where === null && b.where === null) ||
    (a.where !== null && b.where !== null && Math.abs(a.where[0] - b.where[0]) < 1e-12 && Math.abs(a.where[1] - b.where[1]) < 1e-12);
  return minOk && whereOk;
}

// Build full scene
const scene = new THREE.Scene();
const env = buildEnvironment();
scene.add(env.group);
const mast = buildMast(), sub = buildSubstructure(), hoist = buildHoistingAssembly(mast), drawworks = buildDrawworks(mast);
const bop = buildWellControl(), pipe = buildPipeHandling(), mud = buildMudSystem(hoist, bop), aux = buildAuxiliary(), string = buildDrillString(), floor = buildFloorEquipment();
const thirdParty = buildThirdParty();
const rigGroup = new THREE.Group();
rigGroup.add(mast.group, sub.group, floor.group, hoist.group, hoist.linkGroup, hoist.lines, hoist.serviceLoop.mesh, string.group, drawworks.group, drawworks.fastLine, bop.group);
scene.add(rigGroup, pipe.group, mud.group, aux.group, thirdParty.group);
const particles = new ParticleSystem(900);
const traffic = buildTraffic(particles);
const wildlife = buildWildlife(particles);
scene.add(traffic.group, wildlife.group, particles.points);

const obstacleRoots = [rigGroup, pipe.group, mud.group, aux.group, thirdParty.group];
const rig = { scene, mast, sub, hoist, drawworks, pipe, mud, bop, aux, string, floor, thirdParty, traffic, wildlife, env, site: { enabled: true, time: 0 }, obstacleRoots };
const animator = new RigAnimator(rig);
rig.animator = animator;
animator.setMode('drilling');

// 1. Compare reference vs optimized routeClearance on real scene boxes and benchmark
const allBoxes = collectBoxes(obstacleRoots);
for (const route of Object.values(traffic.routes)) {
  const t0 = performance.now();
  const ref = referenceRouteClearance(route, allBoxes);
  const refMs = performance.now() - t0;

  const t1 = performance.now();
  const opt = routeClearance(route, allBoxes);
  const optMs = performance.now() - t1;

  assert(
    `routeClearance(${route.kind}) matches reference`,
    sameClearance(ref, opt),
    `min=${opt.min.toFixed(6)} m (ref=${ref.min.toFixed(6)} m), ref=${refMs.toFixed(2)} ms -> opt=${optMs.toFixed(2)} ms (${(refMs / Math.max(optMs, 0.01)).toFixed(1)}x faster)`,
  );
}

// 2. Edge cases for routeClearance (empty, height-filtered, sparse distant, many distant, overlapping)
const waterRoute = traffic.routes.water;
const edgeCases = [
  ['empty boxes', []],
  ['out-of-height-range boxes', [new THREE.Box3(new THREE.Vector3(25, 0, 10), new THREE.Vector3(26, 0.4, 11)), new THREE.Box3(new THREE.Vector3(25, 3.7, 10), new THREE.Vector3(26, 5, 11))]],
  ['single sparse distant box', [new THREE.Box3(new THREE.Vector3(200, 1, -200), new THREE.Vector3(202, 2, -198))]],
  ['120 distant boxes (grid path)', Array.from({ length: 120 }, (_, i) => new THREE.Box3(new THREE.Vector3(150 + i * 2, 1, -150), new THREE.Vector3(151 + i * 2, 2, -149)))],
  ['overlapping box on route', [new THREE.Box3(new THREE.Vector3(28, 1, 7), new THREE.Vector3(29, 2, 9))]],
];
for (const [label, boxes] of edgeCases) {
  const ref = referenceRouteClearance(waterRoute, boxes);
  const opt = routeClearance(waterRoute, boxes);
  assert(`routeClearance edge case: ${label}`, sameClearance(ref, opt), `min=${opt.min}, ref=${ref.min}`);
}

// 3. Compare runValidation vs runValidationAsync (with cached static boxes and setTimeout fallback)
const staticBoxesByRoot = new Map();
for (const root of [pipe.group, mud.group, aux.group, thirdParty.group]) {
  staticBoxesByRoot.set(root, collectBoxes([root]));
}

// Silence verbose console.group output during comparison
const origLog = console.log, origGroup = console.group, origGroupEnd = console.groupEnd;
console.group = () => {};
console.groupEnd = () => {};
console.log = () => {};
const syncResults = runValidation(rig);
const asyncResults = await runValidationAsync(rig, { cachedBoxesByRoot: staticBoxesByRoot });
console.log = origLog;
console.group = origGroup;
console.groupEnd = origGroupEnd;

const resultsMatch = syncResults.length === asyncResults.length &&
  syncResults.every((r, i) => r.name === asyncResults[i].name && r.pass === asyncResults[i].pass && r.detail === asyncResults[i].detail);
assert(
  'runValidationAsync matches runValidation results',
  resultsMatch && asyncResults.every((r) => r.pass),
  `${asyncResults.filter((r) => r.pass).length}/${asyncResults.length} passed, all names/details identical`,
);

if (failed > 0) process.exit(1);
