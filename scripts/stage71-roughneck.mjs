// Stage 7 part B1 iron roughneck check: contract B1-04, and the roughneck arm and jaw parts of B1-05
// and B1-06. Measures the roughneck from the shared pure function src/sim/roughneckShape.js, the one
// the view draws, on every tick of the contract's runs (inputs.runs) and extra runs (inputs.extra,
// Live included). Pipe sizes are held in scripts/lib/stage71-runs.mjs, not read from the simulator.
// Poses already measured are skipped by key (see KEY_ERR). The drawn meshes are posed from the same
// states and each roughneck mesh's world scale is checked. The old box roughneck (6613589) is ported
// below as a labelled reference and must fail the same measurements.
//
//   node scripts/stage71-roughneck.mjs [--only <run name part>] [--no-old]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { fmt, L, RS } from './lib/stage7-harness.mjs';
import { roughneckShape, ROUGHNECK_REQUIRED_KINDS, roughneckGripFor } from '../src/sim/roughneckShape.js';
import { PIPE_R, TJ_R, V, pipePieces, handledPipe, segDist, cylGap, golden, finite, k5, k4, runContractMulti, stepKey, lostRuns } from './lib/stage71-runs.mjs';

/* ---------------- limits, held by the check ---------------- */
const TOUCH = 0.005, OVERLAP = 0.002, TRAVEL_CLEAR = 0.03, SCALE_TOL = 1e-6;                      // B1-04
const LEN_TOL = 0.001, ROD_IN = 0.05, PIN_TOL = 0.005, ROD_MOVE = 0.05, REST_PART = 0.0001, REST_ROD = 0.001;   // B1-05
const FIT_TOL = 0.01, HOSE_CLEAR = 0.005;                                                         // B1-06
const GRIP_STEPS = ['roughneckSpinIn', 'torqueUp', 'breakOutLower', 'breakOutStand', 'roughneckSpinMousehole'];
const TRAVEL_STEPS = ['roughneckIn', 'roughneckOut', 'roughneckToMousehole', 'roughneckPark'];
const GRIPPING = new Set(['jaw', 'die', 'roller', 'mark', 'spinner']);   // parts that close round the pipe with the jaws
const STEP = 0.002;            // m, surface sample spacing on swept (ring) primitives
const NEAR = 2.5;              // m, pipe pieces this close to the roughneck head are measured
const REFINE = 0.06;           // m, a primitive whose bounding sphere is farther than limit + REFINE reports that sphere's gap
// KEY_ERR: worst movement of any roughneck surface between two poses that share a key: travel,
// swing and grip rounded to 0.000005 (5 decimal places) move a part by at most 0.000005 x 3 m, 0.000005 x
// 0.8 rad x 3 m and 0.000005 x 0.075 m; pipe ends rounded to 0.00005 m (4 places) move by at most
// 0.00005 x sqrt 3. Stripes on the rollers also key on the spin to 0.00005 rad x 0.05 m.
const KEY_ERR = 0.000015 + 0.000012 + 0.0000004 + 0.00005 * Math.sqrt(3);

/* ---------------- primitive to pipe distances ---------------- */
// Each returns { lo, hi }: lo can only be below the true gap and hi only above (hi = lo where the
// distance is exact or a lower bound is all that is needed). Negative is overlap.
const _p = V(), _d = V();
function pointBoxDist(p, bx) {
  _d.subVectors(p, bx.centre);
  let s2 = 0;
  for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_d.dot(bx.axes[i])) - bx.half[i]); s2 += e * e; }
  return Math.sqrt(s2);
}
/** Depth of point p inside a box (0 outside). */
function boxDepth(p, bx) {
  _d.subVectors(p, bx.centre);
  let m = Infinity;
  for (let i = 0; i < 3; i++) { const d = bx.half[i] - Math.abs(_d.dot(bx.axes[i])); if (d <= 0) return 0; m = Math.min(m, d); }
  return m;
}
/** Least of f(p) over surface samples of a ring primitive, made on the fly (not kept), and the pad
 * that bounds how far the true surface can be from the nearest sample. */
function ringMin(pr, f, step = STEP) {
  const pf = pr.profile, rMax = Math.max(...pf.map((q) => q[0]));
  const na = Math.max(8, Math.ceil(((pr.a1 - pr.a0) * rMax) / step));
  let pad = 0, m = Infinity;
  for (let k = 0; k <= na; k++) {
    const a = pr.a0 + (pr.a1 - pr.a0) * (k / na);
    _d.set(0, 0, 0).addScaledVector(pr.u, Math.cos(a)).addScaledVector(pr.v, Math.sin(a));
    for (let e = 0; e < pf.length; e++) {
      const [r0, h0] = pf[e], [r1, h1] = pf[(e + 1) % pf.length];
      const len = Math.hypot(r1 - r0, h1 - h0), ne = Math.max(1, Math.ceil(len / step));
      for (let q = 0; q <= ne; q++) {
        const t = q / ne;
        _p.copy(pr.centre).addScaledVector(_d, r0 + (r1 - r0) * t).addScaledVector(pr.n, h0 + (h1 - h0) * t);
        const g = f(_p);
        if (g < m) m = g;
      }
      pad = Math.max(pad, Math.hypot(len / ne, rMax * (pr.a1 - pr.a0) / na) / 2 + rMax * (1 - Math.cos((pr.a1 - pr.a0) / na / 2)));
    }
  }
  return { m, pad };
}
function bound(pr) {
  if (pr._b) return pr._b;
  if (pr.type === 'rod') pr._b = { c: pr.a.clone().lerp(pr.b, 0.5), r: pr.a.distanceTo(pr.b) / 2 + pr.r };
  else if (pr.type === 'box') pr._b = { c: pr.centre, r: Math.hypot(...pr.half) };
  else { let r = 0; for (const [r0, h] of pr.profile) r = Math.max(r, Math.hypot(r0, h)); pr._b = { c: pr.centre, r }; }
  return pr._b;
}
function primPipe(pr, pc, limit) {
  const b = bound(pr);
  const far = segDist(b.c, pc.a, pc.b) - b.r - pc.r;
  if (far > limit + REFINE) return { lo: far, hi: far };
  if (pr.type === 'box') {
    // flat-ended pipe piece: least over its axis of the point to box distance less the pipe radius,
    // which is the gap to the rounded piece (a lower bound); a box corner inside the piece is caught
    // by the depth of the axis points in the box
    const g = golden((t) => pointBoxDist(_p.copy(pc.a).lerp(pc.b, t), pr), 0, 1, 60) - pc.r;
    let deep = 0;
    for (let i = 0; i <= 40; i++) deep = Math.max(deep, boxDepth(_p.copy(pc.a).lerp(pc.b, i / 40), pr));
    const lo = deep > 0 ? -deep - pc.r : g;
    return { lo, hi: lo };
  }
  if (pr.type === 'rod') {
    const len = pr.a.distanceTo(pr.b), n = Math.max(1, Math.ceil(len / STEP));
    let m = Infinity;
    for (let i = 0; i <= n; i++) m = Math.min(m, cylGap(_p.copy(pr.a).lerp(pr.b, i / n), pc));
    return { lo: m - pr.r - len / n / 2, hi: m - pr.r };
  }
  // coarse samples first; refine at STEP only where the coarse lower bound comes near a limit (the
  // gripping touch limit sits above every clearance limit, so near TOUCH + REFINE means refine)
  const f = (p) => cylGap(p, pc);
  const c = ringMin(pr, f, 0.012);
  if (c.m - c.pad > Math.max(limit, TOUCH) + 0.01) return { lo: c.m - c.pad, hi: c.m };
  const { m, pad } = ringMin(pr, f);
  return { lo: m - pad, hi: m };
}
/** Least gap { lo, hi } from a part to the pipe pieces, and the piece it is nearest. */
function partPipe(part, pieces, limit) {
  let lo = Infinity, hi = Infinity, who = '';
  // one sphere round the whole part first: far from every piece, its gap is the part's lower bound
  if (!part._b) {
    const bs = part.prims.map(bound), c = bs.reduce((a, b) => a.add(b.c), V()).divideScalar(bs.length);
    part._b = { c, r: Math.max(...bs.map((b) => b.c.distanceTo(c) + b.r)) };
  }
  let far = Infinity, fw = '';
  for (const pc of pieces) { const g = finite(segDist(part._b.c, pc.a, pc.b) - part._b.r - pc.r, `${part.name} bound to pipe`); if (g < far) { far = g; fw = pc.name; } }
  if (far > limit + REFINE) return { lo: finite(far, `${part.name} to pipe`), hi: Infinity, who: fw };
  for (const pr of part.prims) for (const pc of pieces) {
    const g = primPipe(pr, pc, limit);
    finite(g.lo, `${part.name} (a ${pr.type}) to ${pc.name}`);   // one bad primitive fails: g.lo < lo is false for NaN
    if (g.lo < lo) { lo = g.lo; who = pc.name; }
    hi = Math.min(hi, g.hi);
  }
  finite(lo, `${part.name} to pipe`);
  return { lo, hi, who };
}

/* ---------------- pipe near the roughneck ---------------- */
function pipeNow(s, near) {
  const out = handledPipe(s);
  // racked stands in the setback: not handled, but pipe all the same (B1-04 says all pipe)
  for (let i = 0; i < s.setback.length; i++) {
    if (!s.setback[i] || (s.stand && s.stand.slot === i)) continue;
    const p = RS.slotPos(i);
    out.push(...pipePieces(`racked stand ${i}`, V(p.x, L.setbackY + RS.STAND, p.z), V(0, -1, 0), RS.STAND));
  }
  return out.filter((pc) => segDist(near, pc.a, pc.b) - pc.r < NEAR);
}
const pipeKey = (pieces) => pieces.map((p) => `${k4(p.a.x)},${k4(p.a.y)},${k4(p.a.z)},${k4(p.b.x)},${k4(p.b.y)},${k4(p.b.z)},${p.r}`).join('|');

/* ---------------- the old box roughneck (labelled reference, not the shape under test) ---------------- */
// Ported from src/rig/floorEquipment.js at 6613589: a carriage of boxes on the track, an arm, a head
// with a back plate, two box wrenches each side and two rollers, moved by s.roughneck and
// s.roughneckSwing. No cylinder, hose, die or grip state.
function oldShape(s) {
  const MZ = L.mousehole[2], swing = Math.atan2(MZ, L.roughneckWorkX), far = Math.hypot(MZ, L.roughneckWorkX);
  const car = L.roughneckParkX + (L.roughneckWorkX - L.roughneckParkX) * s.roughneck, sw = s.roughneckSwing || 0;
  const th = swing * sw, reach = L.roughneckReach + (far - L.roughneckReach) * sw;
  const e = V(Math.cos(th), 0, -Math.sin(th)), w = V(Math.sin(th), 0, Math.cos(th)), Y = V(0, 1, 0);
  const at = (x, y, z) => V(car, y, 0).addScaledVector(e, x).addScaledVector(w, z);
  const bx = (x, y, z, sx, sy, sz) => ({ type: 'box', centre: at(x, y, z), axes: [e, Y, w], half: [sx / 2, sy / 2, sz / 2] });
  const hy = 8.45 + 0.7, h = -reach, parts = [];
  parts.push({ name: 'base', kind: 'frame', prims: [bx(0, L.floorY + 0.28, 0, 1.1, 0.4, 0.9), bx(0.25, L.floorY + 0.95, 0, 0.4, 1.0, 0.45)] });
  parts.push({ name: 'arm', kind: 'boom', prims: [bx(-(reach - 0.25) / 2 + 0.1, L.floorY + 1.15, 0, reach - 0.25, 0.22, 0.32)] });
  parts.push({ name: 'backPlate', kind: 'frame', prims: [bx(h + 0.36, hy, 0, 0.12, 0.85, 0.7)] });
  for (const sz of [-1, 1]) {
    const S = sz < 0 ? 'L' : 'R';
    // the wrench boxes are the old gripping faces, so they are measured as dies
    parts.push({ name: `lower${S}Die`, kind: 'die', prims: [bx(h + 0.12, hy - 0.25, sz * 0.27, 0.5, 0.22, 0.12)] });
    parts.push({ name: `upper${S}Die`, kind: 'die', prims: [bx(h + 0.12, hy + 0.25, sz * 0.27, 0.5, 0.2, 0.12)] });
    parts.push({ name: `spin${S}A`, kind: 'roller', prims: [{ type: 'rod', a: at(h, hy + 0.14, sz * 0.155), b: at(h, hy + 0.36, sz * 0.155), r: 0.07 }] });
  }
  return { parts, cylinders: [] };
}

/* ---------------- drawn meshes: world scale ---------------- */
let _buildFloorEquipment = null;
async function getBuildFloorEquipment() {
  if (_buildFloorEquipment) return _buildFloorEquipment;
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
  globalThis.document = globalThis.document || { createElement: makeEl, createElementNS: makeEl, getElementById: makeEl, body: makeEl('body') };
  globalThis.window = globalThis.window || { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, addEventListener() {} };
  const mod = await import('../src/rig/floorEquipment.js');
  _buildFloorEquipment = mod.buildFloorEquipment;
  return _buildFloorEquipment;
}

const pin = (part) => (part ? part.prims.find((q) => q.joint === 'pin') : null);

/* ---------------- per run record ---------------- */
const newRec = (name, main) => ({ name, main, ticks: 0, fails: [], more: 0, missing: new Set(), steps: new Map(),
  grip: { lower: [Infinity, -Infinity], upper: [Infinity, -Infinity], roller: [Infinity, -Infinity], over: -Infinity, overAt: '' },
  travel: Infinity, travelAt: '', exempt: 0, exemptOver: -Infinity, partOver: -Infinity, partOverAt: '',
  lenDev: 0, rodLeft: Infinity, rodLeftAt: '', pinMiss: 0, pinAt: '', rodRange: new Map(), restWorst: 0, fitMiss: 0, fitAt: '', hoseGap: Infinity, hoseAt: '',
  scale: 0, scaleAt: '', poses: 0, skipped: 0, partTravel: new Map(), prev: null, end: null });
const fail = (rec, msg) => { if (rec.fails.length < 12) rec.fails.push(msg); else rec.more++; };
const isOld = (fn) => fn === oldShape;

export async function createRoughneckObserver({ only = null, old = true } = {}) {
  const buildFloorEquipment = await getBuildFloorEquipment();
  const floor = buildFloorEquipment();
  const fscene = new THREE.Scene();
  fscene.add(floor.group);
  const rnMeshes = [];
  floor.roughneck.traverse((o) => { if (o.isMesh) rnMeshes.push(o); });
  const _sc = V(), _pos = V(), _qt = new THREE.Quaternion();
  const scaleSeen = new Set();
  /** Largest change of world scale of any drawn roughneck mesh from 1, for a state (cached by pose key). */
  function drawnScale(s, key) {
    if (scaleSeen.has(key)) return null;
    scaleSeen.add(key);
    floor.update(s);
    fscene.updateMatrixWorld(true);
    let worst = 0, who = '';
    for (const m of rnMeshes) {
      m.matrixWorld.decompose(_pos, _qt, _sc);
      const d = Math.max(Math.abs(_sc.x - 1), Math.abs(_sc.y - 1), Math.abs(_sc.z - 1));
      if (!(d <= worst)) { worst = Number.isFinite(d) ? d : Infinity; who = m.name; }
    }
    return { worst, who };
  }

  const poseLastByFn = new Map();
  function poseOf(fn, s) {
    const grip = Number.isFinite(s.roughneckGrip) ? s.roughneckGrip : NaN;
    const base = `${fn === oldShape ? 'o' : 'n'}|${k5(s.roughneck)}|${k5(s.roughneckSwing || 0)}|${k5(grip)}`;
    const key = `${base}|${k4(s.roughneckSpin || 0)}`;
    const prev = poseLastByFn.get(fn);
    if (prev && prev.key === key) return { ...prev, cached: true };
    const shape = fn(s);
    const byName = new Map(shape.parts.map((p) => [p.name, p]));
    const jaw = shape.parts.find((p) => p.kind === 'jaw' || p.kind === 'die');
    const near = jaw ? bound(jaw.prims[0]).c.clone().setY(9.2) : V(0, 9.2, 0);
    const entry = { shape, byName, near, key, base };
    poseLastByFn.set(fn, entry);
    return { ...entry, cached: false };
  }
  const gapCache = new Map();
  let gapHits = 0, gapMisses = 0;
  function gaps(P, pieces, pkey, fn) {
    const out = new Map();
    if (!P.sphere) {
      const pts = P.shape.parts.flatMap((q) => q.prims.map(bound));
      const c = pts.reduce((a, b) => a.add(b.c), V()).divideScalar(pts.length);
      P.sphere = { c, r: Math.max(...pts.map((b) => b.c.distanceTo(c) + b.r)) };
      const prev = poseLastByFn.get(fn);
      if (prev && prev.key === P.key) prev.sphere = P.sphere;
    }
    let far = Infinity;
    for (const pc of pieces) far = Math.min(far, finite(segDist(P.sphere.c, pc.a, pc.b) - P.sphere.r - pc.r, 'roughneck bound to pipe'));
    if (far > TRAVEL_CLEAR + REFINE) {
      for (const part of P.shape.parts) out.set(part.name, { lo: far, hi: Infinity, who: 'all pipe (whole roughneck bound)' });
      return out;
    }
    for (const part of P.shape.parts) {
      const key = `${part.kind === 'mark' ? P.key : P.base}#${pkey}#${part.name}`;
      let g = gapCache.get(key);
      if (g) gapHits++;
      else {
        gapMisses++;
        g = partPipe(part, pieces, part.kind === 'hose' ? HOSE_CLEAR : TRAVEL_CLEAR);
        if (gapCache.size > 200000) gapCache.clear();
        gapCache.set(key, g);
      }
      out.set(part.name, g);
    }
    return out;
  }

  const len0 = new Map();

  function measure(rec, fn, rig, label) {
  const s = rig.state;
  rec.ticks++;
  const key = stepKey(rig);
  if (GRIP_STEPS.includes(key) || TRAVEL_STEPS.includes(key)) rec.steps.set(key, (rec.steps.get(key) || 0) + 1);
  for (const f of ['roughneck', 'roughneckSwing', 'roughneckGrip', 'roughneckSpin']) if (!Number.isFinite(s[f])) { fail(rec, `non-finite ${f} at "${label}"`); return; }
  const P = poseOf(fn, s);
  if (P.cached) rec.skipped++; else rec.poses++;
  const where = `travel ${fmt(s.roughneck, 3)} swing ${fmt(s.roughneckSwing, 3)} grip ${fmt(s.roughneckGrip, 3)}, step ${key || '-'} "${label}"`;
  const parts = P.shape.parts, byName = P.byName;
  // parts every roughneck must have
  const kinds = new Set(parts.map((p) => p.kind));
  for (const k of ROUGHNECK_REQUIRED_KINDS) if (!kinds.has(k)) rec.missing.add(k);
  for (const n of ['lower', 'upper']) if (!parts.some((p) => p.kind === 'die' && p.name.startsWith(n))) rec.missing.add(`${n} jaw dies`);
  for (const tool of ['arm', 'jaws']) {
    if (!(P.shape.cylinders || []).some((c) => c.tool === tool)) rec.missing.add(`${tool} cylinder`);
    if (!parts.some((p) => p.kind === 'hose' && p.tool === tool)) rec.missing.add(`${tool} hose`);
  }
  // world scale of each drawn mesh (only for the shape under test: it is the one drawn)
  if (!isOld(fn)) {
    const sc = drawnScale(s, P.key);
    if (sc) {
      if (!(sc.worst <= rec.scale)) { rec.scale = sc.worst; rec.scaleAt = `${sc.who}, ${where}`; }
      if (!(sc.worst <= SCALE_TOL)) fail(rec, `B1-04 drawn ${sc.who} world scale off by ${sc.worst} at ${where}`);
    }
  }
  // B1-05: every cylinder on every tick
  for (const c of P.shape.cylinders || []) {
    const barrel = byName.get(c.barrel), rod = byName.get(c.rod), foot = pin(byName.get(c.foot)), end = pin(byName.get(c.end));
    if (!barrel || !rod || !foot || !end) { rec.missing.add(`${c.name} barrel, rod or pins`); continue; }
    const b = barrel.prims[0], r = rod.prims[0];
    const lb = b.a.distanceTo(b.b), lr = r.a.distanceTo(r.b);
    if (!len0.has(c.name)) len0.set(c.name, [lr, lb]);
    const [l0r, l0b] = len0.get(c.name);
    const dev = Math.max(Math.abs(lr - l0r), Math.abs(lb - l0b));
    if (!(dev <= rec.lenDev)) rec.lenDev = Number.isFinite(dev) ? dev : Infinity;
    if (!(dev <= LEN_TOL)) fail(rec, `B1-05 ${c.name} length changed by ${fmt(dev, 5)} m at ${where}`);
    const ax = V().subVectors(b.b, b.a).normalize();
    const left = V().subVectors(b.b, r.a).dot(ax), above = V().subVectors(r.a, b.a).dot(ax);
    const line = (p) => segDist(p, b.a.clone().addScaledVector(ax, -10), b.b.clone().addScaledVector(ax, 10));
    const off = Math.max(line(r.a), line(r.b));
    if (!(left >= rec.rodLeft)) { rec.rodLeft = Number.isFinite(left) ? left : -Infinity; rec.rodLeftAt = `${c.name}, ${where}`; }
    if (!(left >= ROD_IN) || !(above >= 0) || !(off <= LEN_TOL)) fail(rec, `B1-05 ${c.name}: ${fmt(left, 4)} m of rod in the barrel, ${fmt(above, 4)} m above the barrel foot, ${fmt(off, 4)} m off its axis at ${where}`);
    const miss = Math.max(b.a.distanceTo(foot.a.clone().lerp(foot.b, 0.5)), r.b.distanceTo(end.a.clone().lerp(end.b, 0.5)));
    if (!(miss <= rec.pinMiss)) { rec.pinMiss = Number.isFinite(miss) ? miss : Infinity; rec.pinAt = `${c.name}, ${where}`; }
    if (!(miss <= PIN_TOL)) fail(rec, `B1-05 ${c.name} end ${fmt(miss, 4)} m from its pin at ${where}`);
    const stroke = V().subVectors(r.b, b.a).dot(ax);
    const rg = rec.rodRange.get(c.name) || [Infinity, -Infinity];
    rec.rodRange.set(c.name, [Math.min(rg[0], stroke), Math.max(rg[1], stroke)]);
    // rest rule: the part it drives (two points on it) still within REST_PART, the rod within REST_ROD
    const drv = byName.get(c.end), ref = [end.a.clone(), bound(drv.prims[0]).c.clone()];
    // how far the driven part moves against the foot pin: the range of its two points' distances from it
    { const fp = foot.a.clone().lerp(foot.b, 0.5), rg2 = rec.partTravel.get(c.name) || [[Infinity, -Infinity], [Infinity, -Infinity]];
      ref.forEach((q, i) => { const d = q.distanceTo(fp); rg2[i] = [Math.min(rg2[i][0], d), Math.max(rg2[i][1], d)]; });
      rec.partTravel.set(c.name, rg2); }
    const p = rec.prev && rec.prev.get(c.name);
    if (p) {
      const partMove = Math.max(ref[0].distanceTo(p.ref[0]), ref[1].distanceTo(p.ref[1]));
      const rodMove = Math.max(r.a.distanceTo(p.a), r.b.distanceTo(p.b));
      if (partMove < REST_PART) { rec.restWorst = Math.max(rec.restWorst, rodMove); if (!(rodMove < REST_ROD)) fail(rec, `B1-05 ${c.name} rod moved ${fmt(rodMove, 4)} m with its part still at ${where}`); }
    }
    rec.next = rec.next || new Map();
    rec.next.set(c.name, { ref, a: r.a.clone(), b: r.b.clone() });
  }
  rec.prev = rec.next || null;
  rec.next = null;
  // B1-06: hose ends on fittings read from the drawn parts, one end on a part that moves against the other
  const fits = [];
  for (const part of parts) for (const q of part.prims) if (q.joint === 'fitting') fits.push({ c: q.centre, group: part.group, part: part.name });
  for (const h of parts.filter((q) => q.kind === 'hose')) {
    const ends = [h.prims[0].a, h.prims[h.prims.length - 1].b];
    const near = ends.map((e) => { let best = null; for (const f of fits) { const d = f.c.distanceTo(e); if (!best || d < best.d) best = { d, f }; } return best; });
    const m = Math.max(...near.map((x) => (x ? x.d : Infinity)));
    if (!(m <= rec.fitMiss)) { rec.fitMiss = Number.isFinite(m) ? m : Infinity; rec.fitAt = `${h.name}, ${where}`; }
    const moving = near.every(Boolean) && near[0].f.group !== near[1].f.group;
    if (!(m <= FIT_TOL) || !moving) fail(rec, `B1-06 ${h.name} end ${fmt(m, 4)} m from its fitting${moving ? '' : ', both ends on one rigid part'} at ${where}`);
  }
  // pipe gaps
  const pieces = pipeNow(s, P.near);
  if (!pieces.length) return;
  const G = gaps(P, pieces, pipeKey(pieces), fn);
  const gripStep = GRIP_STEPS.includes(key), travelStep = TRAVEL_STEPS.includes(key);
  const jawsMoving = s.roughneckGrip > 0;   // jaws opening, closing or closed round the joint
  for (const part of parts) {
    const g = G.get(part.name);
    // no part ever overlaps pipe by more than the overlap limit
    if (-g.lo > rec.partOver) { rec.partOver = -g.lo; rec.partOverAt = `${part.name} into ${g.who}, ${where}`; }
    if (!(g.lo >= -OVERLAP)) fail(rec, `B1-04 ${part.name} overlaps ${g.who} by ${fmt(-g.lo, 4)} m at ${where}`);
    if (part.kind === 'hose') {
      if (g.lo < rec.hoseGap) { rec.hoseGap = g.lo; rec.hoseAt = `${part.name} to ${g.who}, ${where}`; }
      if (!(g.lo >= HOSE_CLEAR)) fail(rec, `B1-06 ${part.name} ${fmt(g.lo, 4)} m from ${g.who} at ${where}`);
    }
    if (travelStep) {
      if (GRIPPING.has(part.kind) && jawsMoving) { rec.exempt++; rec.exemptOver = Math.max(rec.exemptOver, -g.lo); continue; }
      if (g.lo < rec.travel) { rec.travel = g.lo; rec.travelAt = `${part.name} to ${g.who}, ${where}`; }
      if (!(g.lo >= TRAVEL_CLEAR)) fail(rec, `B1-04 travel: ${part.name} ${fmt(g.lo, 4)} m from ${g.who} (limit ${TRAVEL_CLEAR}) at ${where}`);
    }
  }
  // gripping: lower jaws on the lower joint, upper jaws and rollers on the upper joint or body
  if (gripStep) {
    for (const [n, test] of [['lower', (p) => p.kind === 'die' && p.name.startsWith('lower')], ['upper', (p) => p.kind === 'die' && p.name.startsWith('upper')], ['roller', (p) => p.kind === 'roller']]) {
      const ps = parts.filter(test);
      if (!ps.length) { rec.missing.add(`${n} gripping faces`); continue; }
      for (const p of ps) {
        const g = G.get(p.name);
        const r = rec.grip[n];
        rec.grip[n] = [Math.min(r[0], g.lo), Math.max(r[1], g.hi)];
        if (!(g.hi <= TOUCH) || !(g.lo >= -OVERLAP)) fail(rec, `B1-04 grip: ${p.name} ${fmt(g.lo, 4)} to ${fmt(g.hi, 4)} m from ${g.who} (touch within ${TOUCH}, overlap at most ${OVERLAP}) at ${where}`);
      }
    }
  }
}

  const observer = {
    id: 'roughneck',
    newRec,
    onTick: (rec, rig, label) => measure(rec, roughneckShape, rig, label),
    onRestart: (rec) => { rec.prev = null; },   // a new rig: no rod movement is measured across the restart
  };
  const oldObserver = old ? {
    id: 'roughneck-old',
    want: (group, key) => key === 'drilling',
    newRec: (name) => newRec(`Old box roughneck (6613589, reference), ${name.toLowerCase()}`, false),
    onTick: (rec, rig, label) => measure(rec, oldShape, rig, label),
    onRestart: (rec) => { rec.prev = null; },
  } : null;

  function report(recs, oldRecs = [], { print = true } = {}) {
    const oldRec = oldRecs && oldRecs.length ? oldRecs[0] : null;
    const lines = [];
    let failed = 0, n = 0;
    const row = (ok, text, more = []) => { n++; if (!ok) failed++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${text}`); for (const m of more) lines.push(`      ${m}`); };
    const r4 = (a) => fmt(a, 4);
    const stepsMain = new Map(), travelMain = new Map(), partMain = new Map();
    for (const rec of recs) {
      if (rec.main) for (const [k, v] of rec.steps) stepsMain.set(k, (stepsMain.get(k) || 0) + v);
      if (rec.main) for (const [nm, [lo, hi]] of rec.rodRange) travelMain.set(nm, Math.max(travelMain.get(nm) || 0, hi - lo));
      if (rec.main) for (const [nm, rg2] of rec.partTravel) partMain.set(nm, Math.max(partMain.get(nm) || 0, ...rg2.map(([lo, hi]) => hi - lo)));
      const probs = [...rec.fails];
      if (rec.more) probs.push(`and ${rec.more} more`);
      if (rec.missing.size) probs.unshift(`missing parts: ${[...rec.missing].join(', ')}`);
      if (!rec.end || !rec.end.ok) probs.push(`did not reach its end state (${rec.end ? rec.end.text : 'not run'})`);
      if (!rec.ticks) probs.push('no ticks');
      const steps = [...rec.steps].map(([k, v]) => `${k} ${v}`).join(', ') || 'no roughneck steps';
      row(!probs.length, `B1-04/05/06 ${rec.main ? 'built-in' : 'extra'} run "${rec.name}": ${rec.ticks} ticks, ${rec.poses} poses measured, ${rec.skipped} reused, end ${rec.end ? rec.end.text : '-'}`, [
        `steps: ${steps}`,
        `grip: lower dies ${r4(rec.grip.lower[0])} to ${r4(rec.grip.lower[1])} m, upper dies ${r4(rec.grip.upper[0])} to ${r4(rec.grip.upper[1])} m, rollers ${r4(rec.grip.roller[0])} to ${r4(rec.grip.roller[1])} m (touch within ${TOUCH}, overlap at most ${OVERLAP})`,
        `travel: least ${r4(rec.travel)} m (${rec.travelAt || 'no travel ticks'}, limit ${TRAVEL_CLEAR}); ${rec.exempt} gripping-part ticks exempt while the jaws open or close, worst overlap then ${r4(Math.max(0, rec.exemptOver))} m; any part into pipe ${r4(Math.max(0, rec.partOver))} m (${rec.partOverAt || '-'})`,
        `cylinders: length change ${fmt(rec.lenDev, 6)} m, least rod in barrel ${r4(rec.rodLeft)} m (${rec.rodLeftAt || '-'}), worst pin miss ${r4(rec.pinMiss)} m (${rec.pinAt || '-'}), rod move with part still ${fmt(rec.restWorst, 6)} m`,
        `hoses: worst fitting miss ${r4(rec.fitMiss)} m (${rec.fitAt || '-'}), least gap to pipe ${r4(rec.hoseGap)} m (${rec.hoseAt || '-'}); drawn mesh world scale off by at most ${rec.scale} (${rec.scaleAt || '-'})`,
        ...probs]);
    }
    if (!only || only === 'Drilling' || only === 'Trip' || only === 'Build') {
      const need = only ? [] : [...GRIP_STEPS, ...TRAVEL_STEPS];
      const never = need.filter((k) => !stepsMain.get(k));
      row(!never.length, `B1-04 every named roughneck step ran in inputs.runs: ${[...stepsMain].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}${never.length ? `; never ran: ${never.join(', ')}` : ''}`);
    }
    const cylNames = [...new Set(recs.flatMap((r) => [...r.rodRange.keys()]))];
    const due = (c) => !only || (partMain.get(c) || 0) >= ROD_MOVE;
    const still = cylNames.filter((c) => due(c) && !((travelMain.get(c) || 0) >= ROD_MOVE));
    row(cylNames.length > 0 && !still.length && (!only || !recs.some((r) => r.main) || cylNames.some(due)), `B1-05 each roughneck rod moves at least ${ROD_MOVE} m in inputs.runs${only ? ` (with --only: each rod whose driven part moved ${ROD_MOVE} m or more against the cylinder foot in the built-in runs measured)` : ''}: ${cylNames.map((c) => `${c} ${r4(travelMain.get(c) || 0)}${only ? ` (part ${r4(partMain.get(c) || 0)})` : ''}`).join(', ') || 'no cylinders'} m${still.length ? `; never moved enough: ${still.join(', ')}` : ''}`);
    if (oldRec) {
      const why = [...new Set(oldRec.fails.map((f) => f.split(' at ')[0]))].slice(0, 6);
      const oldFails = oldRec.fails.length > 0 || oldRec.missing.size > 0;
      row(oldFails, `old box roughneck (reference) fails the same measurements: grip lower ${r4(oldRec.grip.lower[0])} m, upper ${r4(oldRec.grip.upper[0])} m, rollers ${r4(oldRec.grip.roller[0])} to ${r4(oldRec.grip.roller[1])} m, travel ${r4(oldRec.travel)} m (${oldRec.travelAt || '-'}), any part into pipe ${r4(Math.max(0, oldRec.partOver))} m, missing ${[...oldRec.missing].join(', ') || 'nothing'}`, why);
    }
    if (!only) { const lost = lostRuns(recs); row(!lost.length, `every run in inputs.runs and inputs.extra measured: ${recs.length} runs${lost.length ? `; missing ${lost.join(', ')}` : ''}`); }
    lines.push(`INFO  part to pipe gaps: ${gapMisses} measured, ${gapHits} reused from a key`);
    lines.push(`INFO  skipped poses are within ${fmt(KEY_ERR, 6)} m of one measured (KEY_ERR); ring surfaces sampled every ${STEP} m, lower bounds padded by the sample cell`);
    lines.push(`INFO  grip state check: roughneckGripFor(1) = ${roughneckGripFor(1)}, roughneckGripFor(${L.roughneckTravelEnd}) = ${roughneckGripFor(L.roughneckTravelEnd)}`);
    const summary = `${n - failed}/${n} Stage 7 B1 roughneck checks passed`;
    if (print) {
      console.log(lines.join('\n'));
      console.log(`\n${summary}`);
    }
    return { failed, total: n, lines, summary };
  }

  return { observer, oldObserver, report };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const ONLY = argOf('--only');
  const OLD = !args.includes('--no-old');
  const want = (name) => !ONLY || name.includes(ONLY);
  const { observer, oldObserver, report } = await createRoughneckObserver({ only: ONLY, old: OLD });
  const obsList = oldObserver ? [observer, oldObserver] : [observer];
  const [recs, oldRecs] = runContractMulti(obsList, { want });
  const { failed } = report(recs, oldRecs);
  process.exit(failed ? 1 : 0);
}
