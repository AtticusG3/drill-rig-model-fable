// Stage 7 part B1 drawn elevator and slips check. Builds the top drive view (src/rig/topDrive.js) with DOM
// stubs, poses it from real rig states and from set poses, and compares the world bounds of each
// drawn elevator part with the bounds of the same part of the shared shape (src/sim/elevatorShape.js).
// The slips and the iron roughneck (src/rig/floorEquipment.js) are compared with src/sim/slipsShape.js
// and src/sim/roughneckShape.js the same way, and no roughneck mesh may change its world scale. The
// elevator door and link tilt hydraulics (src/rig/topDrive.js) are compared with
// src/sim/hydraulicsShape.js part by part, hoses included, over the same elevator states.
// It also checks that each link meets the elevator's link ear and the pipe handler's link ear, that
// the elevator geometry is built once, and that the moving parts are left out of the static merge.
//
//   node scripts/stage71-elevator-view.mjs
import * as THREE from 'three';
import { makeRig, run, fmt, L } from './lib/stage7-harness.mjs';
import { elevatorShape, linkEnds } from '../src/sim/elevatorShape.js';
import { slipsShape, SLIPS_REQUIRED_KINDS } from '../src/sim/slipsShape.js';
import { roughneckShape, ROUGHNECK_REQUIRED_KINDS } from '../src/sim/roughneckShape.js';
import { hydraulicsShape } from '../src/sim/hydraulicsShape.js';
import { DRILL_TILT, RACK_TILT, YAW_V_DOOR, YAW_WELL } from '../src/sim/rigState.js';

const TOL = 0.005;          // m, drawn part bounds against shape part bounds (job brief)
const LINK_TOL = 0.002;     // m, link end to ear centre

/* ---------------- DOM stubs, as the site smoke test uses ---------------- */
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
  return { tagName: tag, style: {}, children: [], width: 0, height: 0, getContext() { return ctxStub; }, appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, setAttribute() {} };
}
globalThis.document = { createElement: makeEl, createElementNS: makeEl, getElementById: makeEl, body: makeEl('body') };
globalThis.window = { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, addEventListener() {} };
const { buildMast } = await import('../src/rig/mast.js');
const { buildHoistingAssembly } = await import('../src/rig/topDrive.js');
const { buildFloorEquipment } = await import('../src/rig/floorEquipment.js');

/* ---------------- shape part bounds ---------------- */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const AX = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
function primBox(pr, out) {
  if (pr.type === 'rod') {
    // round bar: each end widened by r * sqrt(1 - (d . e)^2) along axis e
    const d = V().subVectors(pr.b, pr.a).normalize();
    const ext = V(...AX.map((e) => pr.r * Math.sqrt(Math.max(0, 1 - d.dot(e) ** 2))));
    for (const p of [pr.a, pr.b]) { out.expandByPoint(p.clone().sub(ext)); out.expandByPoint(p.clone().add(ext)); }
  } else if (pr.type === 'box') {
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
      out.expandByPoint(pr.centre.clone().addScaledVector(pr.axes[0], a * pr.half[0]).addScaledVector(pr.axes[1], b * pr.half[1]).addScaledVector(pr.axes[2], c * pr.half[2]));
    }
  } else if (pr.type === 'arc') {
    // swept circle of radius tube in the plane normal to the centre line: its extent along axis e
    // is tube * sqrt(1 - (t . e)^2) about the centre line point
    const N = 720;
    for (let i = 0; i <= N; i++) {
      const a = pr.a0 + (pr.a1 - pr.a0) * (i / N);
      const p = pr.centre.clone().addScaledVector(pr.u, pr.radius * Math.cos(a)).addScaledVector(pr.v, pr.radius * Math.sin(a));
      const t = V().addScaledVector(pr.u, -Math.sin(a)).addScaledVector(pr.v, Math.cos(a)).normalize();
      const ext = AX.map((e) => pr.tube * Math.sqrt(Math.max(0, 1 - t.dot(e) ** 2)));
      out.expandByPoint(V(p.x - ext[0], p.y - ext[1], p.z - ext[2]));
      out.expandByPoint(V(p.x + ext[0], p.y + ext[1], p.z + ext[2]));
    }
  } else {
    const N = 720;
    for (let i = 0; i <= N; i++) {
      const a = pr.a0 + (pr.a1 - pr.a0) * (i / N);
      const d = V().addScaledVector(pr.u, Math.cos(a)).addScaledVector(pr.v, Math.sin(a));
      for (const [r, h] of pr.profile) out.expandByPoint(pr.centre.clone().addScaledVector(d, r).addScaledVector(pr.n, h));
    }
  }
  return out;
}
function shapeBoxes(shape) {
  const m = new Map();
  for (const p of shape.parts) {
    const b = new THREE.Box3();
    for (const pr of p.prims) primBox(pr, b);
    m.set(p.name, b);
  }
  return m;
}
function boxDiff(a, b) {
  return Math.max(...['x', 'y', 'z'].flatMap((k) => [Math.abs(a.min[k] - b.min[k]), Math.abs(a.max[k] - b.max[k])]));
}

/** World bounds of drawn pieces { mesh, start, count }: the part's own vertices in a merged mesh. */
const _p = new THREE.Vector3();
function drawnBox(pieces) {
  const b = new THREE.Box3();
  for (const { mesh, start, count } of pieces) {
    const pos = mesh.geometry.attributes.position;
    for (let i = start; i < start + count; i++) b.expandByPoint(_p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  }
  return b;
}

/* ---------------- states ---------------- */
const poses = [];
const pose = (label, s) => poses.push({ label, s: structuredClone({ q: s.q, quillAngle: s.quillAngle || 0, linkTilt: s.linkTilt, elevator: s.elevator, elevatorUp: s.elevatorUp, handlerYaw: s.handlerYaw, slips: s.slips }) });
// set poses: open, part open, closed, at both handler turns, at racking and drill-down tilt, leaning
for (const yaw of [YAW_WELL, YAW_V_DOOR, Math.PI / 2, 2.3]) {
  for (const [tilt, tn] of [[0, 'vertical'], [RACK_TILT, 'racking tilt'], [DRILL_TILT, 'drill-down tilt'], [-0.2, 'tilted back']]) {
    for (const e of [0, 0.02, 0.5, 0.97, 1]) {
      const lean = V(0.12 * Math.sin(yaw + tilt), 1, 0.2 * Math.cos(yaw) + tilt).normalize().toArray();
      pose(`yaw ${fmt(yaw, 2)} ${tn} elevator ${e}`, { q: 20 + 5 * tilt, linkTilt: tilt, elevator: e, elevatorUp: lean, handlerYaw: yaw });
    }
  }
}
// real states from a drilling connection and a trip out, every 2 s
const nSet = poses.length;
for (const [mode, time] of [['drilling', 120], ['hoisting', 260]]) {
  const rig = makeRig();
  rig.setMode(mode);
  let t = 0;
  run(rig, { maxTime: time, stopWhenIdle: false, onTick: (r, g) => { t += 1 / 30; if (Math.round(t * 30) % 60 === 0) pose(`${mode} ${fmt(t, 0)} s "${r.label}"`, g.state); } });
}

/* ---------------- build and measure ---------------- */
const mast = buildMast();
const hoist = buildHoistingAssembly(mast);
const scene = new THREE.Scene();
scene.add(hoist.group, hoist.linkGroup);
const geoms0 = new Set();
hoist.linkGroup.traverse((o) => { if (o.geometry) geoms0.add(o.geometry); });
const drawn = hoist.elevatorParts();
const handler = hoist.group.getObjectByName('PipeHandler');
const linkMeshes = ['ElevatorLinkLeft', 'ElevatorLinkRight'].map((n) => hoist.linkGroup.getObjectByName(n));
const fails = [];
let worst = 0, worstAt = '', worstLink = 0, worstLinkAt = '', worstTop = 0, worstTopAt = '';
let hWorst = 0, hWorstAt = '';
const hFails = [], hMissing = new Set();
const missing = new Set();
const _a = V(), _b = V(), _ax = V();
for (const { label, s } of poses) {
  hoist.update(s.q, s.quillAngle, s.linkTilt, s.elevator, s);
  scene.updateMatrixWorld(true);
  const shape = elevatorShape(s);
  const want = shapeBoxes(shape);
  for (const [name, wb] of want) {
    const meshes = drawn.get(name);
    if (!meshes) { missing.add(name); continue; }
    const db = drawnBox(meshes);
    const d = boxDiff(db, wb);
    if (d > worst) { worst = d; worstAt = `${name}, ${label}`; }
    if (d > TOL && fails.length < 12) fails.push(`${name} drawn bounds differ by ${fmt(d, 4)} m at ${label}`);
  }
  for (const name of drawn.keys()) if (!want.has(name)) missing.add(`${name} (drawn, not in the shape)`);
  // door and link tilt hydraulics: each drawn part (hoses as their run of the hose chain) against its shape part
  const hshape = hydraulicsShape(s), hwant = shapeBoxes(hshape), hdrawn = hoist.hydraulicsParts();
  for (const [name, wb] of hwant) {
    const pieces = hdrawn.get(name);
    if (!pieces) { hMissing.add(name); continue; }
    const d = boxDiff(drawnBox(pieces), wb);
    if (!Number.isFinite(d)) { hMissing.add(`${name} (non-finite bounds)`); continue; }
    if (d > hWorst) { hWorst = d; hWorstAt = `${name}, ${label}`; }
    if (d > TOL && hFails.length < 12) hFails.push(`${name} drawn bounds differ by ${fmt(d, 4)} m at ${label}`);
  }
  for (const name of hdrawn.keys()) if (!hwant.has(name)) hMissing.add(`${name} (drawn, not in the shape)`);
  // links: each drawn bar runs between the ends linkEnds gives; each end lies on the rim of its eye
  // (the eye is a shape part, so its drawn bounds are compared above), the lower eye is centred on
  // the elevator's link ear trunnion and the upper eye on the pipe handler's link ear pin
  const ends = linkEnds(s, shape.frame);
  for (let i = 0; i < 2; i++) {
    const m = linkMeshes[i];
    _ax.set(0, 1, 0).applyQuaternion(m.quaternion);
    _a.copy(m.position).addScaledVector(_ax, -m.scale.y / 2);
    _b.copy(m.position).addScaledVector(_ax, m.scale.y / 2);
    const d = Math.max(_a.distanceTo(ends[i].top), _b.distanceTo(ends[i].bottom));
    const side = i ? 'Right' : 'Left';
    const earC = shape.parts.find((p) => p.name === `ear${side}`).prims[0].centre;
    const eyeB = shape.parts.find((p) => p.name === `eye${side}`).prims[0];
    const eyeT = shape.parts.find((p) => p.name === `eyeTop${side}`).prims[0];
    const [er0, er1] = L.elevatorEyeR;
    // bar end inside the eye rim (between inner and outer radius of the eye), in the eye's plane
    const rimMiss = (end, eye) => {
      const rel = end.clone().sub(eye.centre);
      const off = Math.abs(rel.dot(eye.n));
      const r = Math.sqrt(Math.max(0, rel.lengthSq() - off * off));
      return Math.max(off - L.elevatorEyeHalfT, er0 - r, r - er1, 0);
    };
    const dEar = Math.max(eyeB.centre.distanceTo(earC), rimMiss(_b, eyeB), rimMiss(_a, eyeT));
    const dd = Math.max(d, dEar);
    if (dd > worstLink) { worstLink = dd; worstLinkAt = `${i ? 'right' : 'left'} link, ${label}`; }
    // the handler's link ear: the upper eye is centred on its pin
    const ear = V(ends[i].sx * L.linkPivotX, L.linkPivotLocal, 0);
    handler.localToWorld(ear);
    const dt = Math.max(ear.distanceTo(eyeT.centre), ear.distanceTo(ends[i].topEye));
    if (dt > worstTop) { worstTop = dt; worstTopAt = `${i ? 'right' : 'left'} link, ${label}`; }
  }
}
const geoms1 = new Set();
hoist.linkGroup.traverse((o) => { if (o.geometry) geoms1.add(o.geometry); });
const rebuilt = [...geoms1].filter((g) => !geoms0.has(g)).length;
// moving parts stay out of the merge: every elevator mesh and link is its own mesh, not MergedStatic
let merged = 0;
hoist.linkGroup.traverse((o) => { if (o.name === 'MergedStatic') merged++; });
const handlerMerged = handler && handler.parent === hoist.group;
// mesh budget (job 1e brief): the elevator, link eyes included, in 12 meshes or fewer
const ELEV_MESH_MAX = 12;
let elevMeshes = 0;
hoist.linkGroup.getObjectByName('Elevator').traverse((o) => { if (o.isMesh) elevMeshes++; });

const out = [];
let failed = 0;
const crit = (ok, text, more = []) => { if (!ok) failed++; out.push(`${ok ? 'PASS' : 'FAIL'}  ${text}`); for (const m of more) out.push(`      ${m}`); };
crit(missing.size === 0 && worst <= TOL, `drawn elevator parts match the shared shape within ${TOL} m in ${poses.length} states (${nSet} set poses, ${poses.length - nSet} from runs): largest bounds difference ${fmt(worst, 4)} m (${worstAt})`, [...(missing.size ? [`parts missing or extra: ${[...missing].join(', ')}`] : []), ...fails]);
crit(worstLink <= LINK_TOL && worstTop <= LINK_TOL, `links end in eyes round the elevator's and the pipe handler's link ears at every tilt and yaw: worst ${fmt(worstLink, 4)} m at the elevator (${worstLinkAt}), ${fmt(worstTop, 4)} m at the handler (${worstTopAt})`);
crit(rebuilt === 0, `elevator geometry built once and moved by transforms: ${rebuilt} new geometries after ${poses.length} updates`);
crit(merged === 0 && !!handlerMerged, `moving parts left out of the static merge: ${merged} merged meshes among the links and elevator; pipe handler ${handler ? 'is its own group on the hoist' : 'missing'}`);
crit(elevMeshes > 0 && elevMeshes <= ELEV_MESH_MAX, `elevator drawn in ${elevMeshes} meshes, link eyes included (no more than ${ELEV_MESH_MAX})`);
crit(hMissing.size === 0 && hWorst <= TOL && hoist.hydraulics.parent === hoist.linkGroup, `drawn door and link tilt hydraulics match the shared hydraulics shape within ${TOL} m in ${poses.length} states: largest bounds difference ${fmt(hWorst, 4)} m (${hWorstAt})`, [...(hMissing.size ? [`parts missing or extra: ${[...hMissing].join(', ')}`] : []), ...hFails]);

/* ---------------- slips: drawn parts against the shared slips shape ---------------- */
// Same rule as the elevator: each drawn part's world bounds within TOL of the shape part's bounds,
// at set, pulled and part way, and at states from the runs. Only the hose may rebuild its vertices.
const floor = buildFloorEquipment();
const fscene = new THREE.Scene();
fscene.add(floor.group);
const fgeoms0 = new Set();
floor.slips.traverse((o) => { if (o.geometry) fgeoms0.add(o.geometry); });
const slipsStates = [0, 0.001, 0.1, 0.25, 0.5, 0.75, 0.9, 0.999, 1].map((k) => ({ label: `slips ${k}`, k }));
for (const { label, s } of poses) if (Number.isFinite(s.slips)) slipsStates.push({ label, k: s.slips });
const sbase = makeRig().state;
let sWorst = 0, sWorstAt = '';
const sFails = [];
const sMissing = new Set();
const kinds = new Set();
for (const { label, k } of slipsStates) {
  const s = { ...sbase, slips: k };
  floor.update(s);
  fscene.updateMatrixWorld(true);
  const shape = slipsShape(s);
  for (const p of shape.parts) kinds.add(p.kind);
  const want = shapeBoxes(shape);
  const fdrawn = floor.slipsParts();
  for (const [name, wb] of want) {
    const pieces = fdrawn.get(name);
    if (!pieces) { sMissing.add(name); continue; }
    const d = boxDiff(drawnBox(pieces), wb);
    if (!Number.isFinite(d)) { sMissing.add(`${name} (non-finite bounds)`); continue; }
    if (d > sWorst) { sWorst = d; sWorstAt = `${name}, ${label}`; }
    if (d > TOL && sFails.length < 12) sFails.push(`${name} drawn bounds differ by ${fmt(d, 4)} m at ${label}`);
  }
  for (const name of fdrawn.keys()) if (!want.has(name)) sMissing.add(`${name} (drawn, not in the shape)`);
}
for (const k of SLIPS_REQUIRED_KINDS) if (!kinds.has(k)) sMissing.add(`no ${k} in the shape`);
const fgeoms1 = new Set();
floor.slips.traverse((o) => { if (o.geometry) fgeoms1.add(o.geometry); });
const sRebuilt = [...fgeoms1].filter((g) => !fgeoms0.has(g)).length;
let sMerged = 0, sMeshes = 0;
floor.slips.traverse((o) => { if (o.name === 'MergedStatic') sMerged++; if (o.isMesh) sMeshes++; });
const SLIPS_MESH_MAX = 12;   // job 2b brief: slips, bowl, cylinders and hose in 12 draw calls or fewer
crit(sMissing.size === 0 && sWorst <= TOL, `drawn slips parts match the shared slips shape within ${TOL} m in ${slipsStates.length} states: largest bounds difference ${fmt(sWorst, 4)} m (${sWorstAt})`, [...(sMissing.size ? [`parts missing or extra: ${[...sMissing].join(', ')}`] : []), ...sFails]);
crit(sRebuilt === 0 && sMerged === 0 && floor.slips.parent === floor.group, `slips geometry built once, moved by transforms and left out of the static merge: ${sRebuilt} new geometries, ${sMerged} merged meshes in the slips`);
crit(sMeshes > 0 && sMeshes <= SLIPS_MESH_MAX, `slips, bowl, cylinders and hose drawn in ${sMeshes} meshes (no more than ${SLIPS_MESH_MAX})`);

/* ---------------- roughneck: drawn parts against the shared roughneck shape ---------------- */
// Same rule: each drawn part's world bounds within TOL of the shape part's bounds, over set poses
// (travel, swing, grip and spin) and states from the runs. No roughneck mesh may change its world
// scale by more than SCALE_TOL (B1-04: parts only move). Only the hoses may rebuild their vertices.
const SCALE_TOL = 1e-6;
const RN_MESH_MAX = 20;   // job 4 brief: the roughneck in 20 meshes or fewer
const rgeoms0 = new Set();
floor.roughneck.traverse((o) => { if (o.geometry) rgeoms0.add(o.geometry); });
const rnStates = [];
for (const sw of [0, 0.3, 0.6, 1]) for (const k of [0, 0.25, 0.5, 0.85, 0.9, 1]) for (const g of [0, 0.5, 1]) rnStates.push({ label: `travel ${k} swing ${sw * k} grip ${g}`, s: { roughneck: k, roughneckSwing: sw * k, roughneckGrip: g, roughneckSpin: 1.3 * k + g } });
for (const [mode, time] of [['drilling', 200], ['pipe', 400]]) {
  const rig = makeRig();
  if (mode === 'pipe') { rig.setMode('hoisting'); run(rig, { maxTime: 4000, until: (r, g) => g.state.standsRacked >= 8 }); }
  rig.setMode(mode);
  let t = 0;
  run(rig, { maxTime: time, stopWhenIdle: false, onTick: (r, g) => { t += 1 / 30; if (g.state.roughneck > 0 && Math.round(t * 30) % 15 === 0) rnStates.push({ label: `${mode} ${fmt(t, 1)} s "${r.label}"`, s: { roughneck: g.state.roughneck, roughneckSwing: g.state.roughneckSwing, roughneckGrip: g.state.roughneckGrip, roughneckSpin: g.state.roughneckSpin } }); } });
}
let rWorst = 0, rWorstAt = '', rScale = 0, rScaleAt = '';
const rFails = [], rMissing = new Set(), rKinds = new Set();
const rnMeshes = [];
floor.roughneck.traverse((o) => { if (o.isMesh) rnMeshes.push(o); });
const _sp = V(), _sq = new THREE.Quaternion(), _ss = V();
for (const { label, s: rs } of rnStates) {
  const s = { ...sbase, ...rs };
  floor.update(s);
  fscene.updateMatrixWorld(true);
  const shape = roughneckShape(s);
  for (const p of shape.parts) rKinds.add(p.kind);
  const want = shapeBoxes(shape);
  const rdrawn = floor.roughneckParts();
  for (const [name, wb] of want) {
    const pieces = rdrawn.get(name);
    if (!pieces) { rMissing.add(name); continue; }
    const d = boxDiff(drawnBox(pieces), wb);
    if (!Number.isFinite(d)) { rMissing.add(`${name} (non-finite bounds)`); continue; }
    if (d > rWorst) { rWorst = d; rWorstAt = `${name}, ${label}`; }
    if (d > TOL && rFails.length < 12) rFails.push(`${name} drawn bounds differ by ${fmt(d, 4)} m at ${label}`);
  }
  for (const name of rdrawn.keys()) if (!want.has(name)) rMissing.add(`${name} (drawn, not in the shape)`);
  for (const m of rnMeshes) {
    m.matrixWorld.decompose(_sp, _sq, _ss);
    const d = Math.max(Math.abs(_ss.x - 1), Math.abs(_ss.y - 1), Math.abs(_ss.z - 1));
    if (!(d <= rScale)) { rScale = Number.isFinite(d) ? d : Infinity; rScaleAt = `${m.name}, ${label}`; }
  }
}
for (const k of ROUGHNECK_REQUIRED_KINDS) if (!rKinds.has(k)) rMissing.add(`no ${k} in the shape`);
const rgeoms1 = new Set();
floor.roughneck.traverse((o) => { if (o.geometry) rgeoms1.add(o.geometry); });
const rRebuilt = [...rgeoms1].filter((g) => !rgeoms0.has(g)).length;
let rMerged = 0;
floor.roughneck.traverse((o) => { if (o.name === 'MergedStatic') rMerged++; });
crit(rMissing.size === 0 && rWorst <= TOL, `drawn roughneck parts match the shared roughneck shape within ${TOL} m in ${rnStates.length} states: largest bounds difference ${fmt(rWorst, 4)} m (${rWorstAt})`, [...(rMissing.size ? [`parts missing or extra: ${[...rMissing].join(', ')}`] : []), ...rFails]);
crit(rScale <= SCALE_TOL, `no roughneck mesh changes its world scale by more than ${SCALE_TOL}: largest ${rScale} (${rScaleAt || '-'})`);
crit(rRebuilt === 0 && rMerged === 0 && floor.roughneck.parent === floor.group, `roughneck geometry built once, moved by transforms and left out of the static merge: ${rRebuilt} new geometries, ${rMerged} merged meshes in the roughneck`);
crit(rnMeshes.length > 0 && rnMeshes.length <= RN_MESH_MAX, `roughneck drawn in ${rnMeshes.length} meshes (no more than ${RN_MESH_MAX})`);

/* ---------------- no stale pose: the views skip rebuilding only when nothing they read changed ---------------- */
// The top drive and floor views rebuild a shape only when a value it reads changes (fix round 1, M4).
// Drive one real rig through a drilling connection, then a reset, a mode switch to Trip out, a loaded
// state (taken part way through the drilling run) and a few still frames, updating both views from the
// rig state after every tick as src/animations.js does. After each update every drawn elevator,
// hydraulics, slips and roughneck part must match the shape for that state within TOL, so a pose left
// over from before a reset, switch or load fails. Still frames must not rebuild: every rebuild
// rewrites the hose chain vertices, so their position attribute version must not move.
{
  const vh = buildHoistingAssembly(buildMast()), vf = buildFloorEquipment();
  const vs = new THREE.Scene();
  vs.add(vh.group, vh.linkGroup, vf.group);
  const rig = makeRig();
  let worstS = 0, worstSAt = '', checked = 0, saved = null;
  const sMiss = new Set();
  const view = (label) => {
    const s = rig.state;
    vh.update(s.q, s.quillAngle, s.linkTilt, s.elevator, s);
    vf.update(s);
    vs.updateMatrixWorld(true);
    checked++;
    const groups = [
      [shapeBoxes(elevatorShape(s)), vh.elevatorParts()],
      [shapeBoxes(hydraulicsShape(s)), vh.hydraulicsParts()],
      [shapeBoxes(slipsShape(s)), vf.slipsParts()],
      [shapeBoxes(roughneckShape(s)), vf.roughneckParts()],
    ];
    for (const [want, got] of groups) for (const [name, wb] of want) {
      const pieces = got.get(name);
      if (!pieces) { sMiss.add(name); continue; }
      const d = boxDiff(drawnBox(pieces), wb);
      if (!(d <= worstS)) { worstS = Number.isFinite(d) ? d : Infinity; worstSAt = `${name}, ${label}`; }
    }
  };
  const tick = (label, n) => { for (let i = 0; i < n; i++) { rig.update(1 / 30, 0); view(label); } };
  rig.setMode('drilling');
  for (let i = 0; i < 90 * 30; i++) {
    rig.update(1 / 30, 0); view('drilling');
    if (!saved && rig.state.slips >= 0.999 && !rig.state.connected && rig.state.q > 20 && !rig.state.stand && !rig.state.single && !rig.state.build) saved = structuredClone(rig.state);
  }
  rig.reset(); view('after reset'); tick('after reset', 3);
  rig.setMode('drilling'); tick('drilling again', 400);
  rig.setMode('hoisting'); view('after a mode switch to Trip out'); tick('trip out', 300);
  if (saved) { rig.loadState(saved); view('after loadState'); tick('after loadState', 3); }
  // still frames: nothing changes, so nothing may rebuild
  const s = rig.state;
  const posBefore = [];
  vs.traverse((o) => { if (o.isMesh && o.geometry && /hose/i.test(o.name)) posBefore.push([o, o.geometry.attributes.position.version]); });
  for (let i = 0; i < 5; i++) { vh.update(s.q, s.quillAngle, s.linkTilt, s.elevator, s); vf.update(s); }
  const moved = posBefore.filter(([o, v]) => o.geometry.attributes.position.version !== v).map(([o]) => o.name);
  crit(sMiss.size === 0 && worstS <= TOL && !!saved, `no stale pose after a reset, a mode switch or a loaded state: ${checked} updates, every drawn elevator, hydraulics, slips and roughneck part within ${fmt(worstS, 4)} m of its shape (limit ${TOL}, ${worstSAt || '-'})${saved ? '' : '; no state was saved to load'}`, sMiss.size ? [`parts missing: ${[...sMiss].join(', ')}`] : []);
  crit(moved.length === 0, `a still frame rebuilds no shape: hose vertices rewritten in 5 still frames: ${moved.length ? moved.join(', ') : 'none'}`);
  // pure vertical hoist travel with fixed articulation must not rebuild shapes or rewrite hose vertices
  // (tested both with an explicit pose object and with pose = null)
  const hydHoseMesh = vh.hydraulics.getObjectByName('Hydraulics_hoses');
  const vhLinks = ['ElevatorLinkLeft', 'ElevatorLinkRight'].map((n) => vh.linkGroup.getObjectByName(n));
  let travelWorst = 0, travelLinkWorst = 0, travelRebuilt = 0;
  const travelQs = [12, 18.5, 25, 32.25, 39];
  for (const usePose of [true, false]) {
    const base = { q: travelQs[0], quillAngle: 0, linkTilt: RACK_TILT, elevator: 0.65, handlerYaw: YAW_V_DOOR, elevatorUp: V(0.08, 1, 0.15).normalize().toArray() };
    vh.update(base.q, base.quillAngle, base.linkTilt, base.elevator, usePose ? base : null);
    const v0 = hydHoseMesh.geometry.attributes.position.version;
    for (const q of travelQs.slice(1)) {
      const ts = { ...base, q };
      vh.update(q, ts.quillAngle, ts.linkTilt, ts.elevator, usePose ? ts : null);
      if (hydHoseMesh.geometry.attributes.position.version !== v0) travelRebuilt++;
      vs.updateMatrixWorld(true);
      if (usePose) {
        const es = elevatorShape(ts), hs = hydraulicsShape(ts);
        for (const [want, got] of [[shapeBoxes(es), vh.elevatorParts()], [shapeBoxes(hs), vh.hydraulicsParts()]]) {
          for (const [name, wb] of want) {
            const d = boxDiff(drawnBox(got.get(name)), wb);
            if (!(d <= travelWorst)) travelWorst = Number.isFinite(d) ? d : Infinity;
          }
        }
        const ends = linkEnds(ts, es.frame);
        for (let i = 0; i < 2; i++) {
          const m = vhLinks[i];
          _ax.set(0, 1, 0).applyQuaternion(m.quaternion);
          _a.copy(m.position).addScaledVector(_ax, -m.scale.y / 2);
          _b.copy(m.position).addScaledVector(_ax, m.scale.y / 2);
          const d = Math.max(_a.distanceTo(ends[i].top), _b.distanceTo(ends[i].bottom));
          if (d > travelLinkWorst) travelLinkWorst = d;
        }
      }
    }
  }
  crit(travelRebuilt === 0 && travelWorst <= TOL && travelLinkWorst <= LINK_TOL, `vertical hoist travel skips pose rebuilds and keeps world bounds: ${travelRebuilt} hose rewrites across ${2 * (travelQs.length - 1)} moves, max bounds diff ${fmt(travelWorst, 4)} m, max link diff ${fmt(travelLinkWorst, 4)} m`);
}
console.log(out.join('\n'));
const total = out.filter((l) => /^(PASS|FAIL)/.test(l)).length;
console.log(`\n${total - failed}/${total} drawn elevator, slips and roughneck checks passed`);
process.exit(failed ? 1 : 0);
