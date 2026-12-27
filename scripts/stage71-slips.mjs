// Stage 7 part B1 slips check: contract B1-03, and the slips parts of B1-05 and B1-06. Measures the
// power slips, bowl, lift cylinders and hose from the shared pure function src/sim/slipsShape.js on
// every tick of the contract's runs (inputs.runs) and extra runs (inputs.extra). Pipe sizes and the
// taper are held here, not read from the simulator. Poses already measured are skipped. The old box
// slips (src/rig/floorEquipment.js before this check) are ported below as a labelled reference and
// must fail the same measurements.
//
//   node scripts/stage71-slips.mjs [--only <run name part>] [--no-old]
import * as THREE from 'three';
import { makeRig, run, DT, fmt, L, RS } from './lib/stage7-harness.mjs';
import { slipsShape, SLIPS_REQUIRED_KINDS } from '../src/sim/slipsShape.js';
import { elevatorShape } from '../src/sim/elevatorShape.js';
import { primCover, primBound } from './lib/elevator-gap.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ONLY = argOf('--only');
const OLD = !args.includes('--no-old');

/* ---------------- sizes and limits, held by the check ---------------- */
const PIPE_R = 0.127 / 2;       // contract inputs.pipe
const TJ_R = 0.168 / 2;
const BOX_LEN = 0.42;
const PIN_LEN = 0.30;
const JOINT_LEN = 9.5;
const TAPER = Math.atan(2 / 12) * 180 / Math.PI;   // inputs.slipTaper: 4 inches per foot on the diameter
const SET = 0.999, PULLED = 0.001;
const TOUCH = 0.005, OVERLAP = 0.002, TJ_CLEAR = 0.03, CLEAR = 0.010, TAPER_TOL = 1;   // B1-03
const LEN_TOL = 0.001, ROD_IN = 0.05, PIN_TOL = 0.005, ROD_MOVE = 0.05, REST_PART = 0.0001, REST_ROD = 0.001;   // B1-05
const FIT_TOL = 0.01, HOSE_CLEAR = 0.005;   // B1-06
const ELEV_SEAT_MAX = 10.0;   // m, elevator measured when its seat is below this: the highest slip part (pulled crosshead, about 8.81 m) is then over 1 m below the seat
const NEAR_WELL = 1.0;        // m, roughneck measured when a part of it is this close to the well centre
const STEP = 0.008;           // m, surface sample spacing
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);
const MOVING = new Set(['segment', 'die', 'handle', 'arm', 'rod']);   // slip parts that ride with the segments

/* ---------------- handled pipe as makeTubular draws it ---------------- */
function pipePieces(name, top, axis, len, cut = false) {
  const at = (d) => top.clone().addScaledVector(axis, Math.min(len, d));
  const out = [{ name, a: at(0), b: at(len), r: PIPE_R }];
  for (let t = 0; t < len - 1e-9; t += JOINT_LEN) {
    out.push({ name: `${name} tool joint`, a: at(t), b: at(t + BOX_LEN), r: TJ_R });
    const bot = t + JOINT_LEN;
    if (bot <= len + 1e-6) out.push({ name: `${name} tool joint`, a: at(bot - PIN_LEN), b: at(bot), r: TJ_R });
    else if (!cut) out.push({ name: `${name} tool joint`, a: at(Math.max(t, len - PIN_LEN)), b: at(len), r: TJ_R });
  }
  return out;
}
const _c1 = V(), _c2 = V(), _c0 = V(0, 8.3, 0), _ab = V(), _ap = V(), _q = V();
function segDist(p, a, b) {
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const k = l2 > 0 ? Math.min(1, Math.max(0, _ap.subVectors(p, a).dot(_ab) / l2)) : 0;
  return p.distanceTo(_q.copy(a).addScaledVector(_ab, k));
}
/** Handled pipe near the slips: stand, single, build and the string above the rotary table. */
function nearPipe(s) {
  const out = [];
  for (const k of ['stand', 'single', 'build']) { const t = s[k]; if (t) out.push(...pipePieces(k, t.top, t.axis, t.len)); }
  if (s.stringTopY > L.rotaryTopY) out.push(...pipePieces('string', V(0, s.stringTopY, 0), DOWN, s.stringTopY - L.rotaryTopY, true));
  return out.filter((p) => segDist(_c0, p.a, p.b) - p.r < 1.2);
}
/** Gap from point p to a flat-ended cylinder piece (negative inside). */
function cylGap(p, pc) {
  _ab.subVectors(pc.b, pc.a);
  const len = _ab.length();
  _ab.divideScalar(len || 1);
  _ap.subVectors(p, pc.a);
  const t = _ap.dot(_ab);
  const rad = Math.sqrt(Math.max(0, _ap.lengthSq() - t * t));
  const dr = rad - pc.r;
  const dt = t < 0 ? -t : t > len ? t - len : 0;
  if (dt === 0) return dr > 0 ? dr : Math.max(dr, -t, t - len);
  return dr > 0 ? Math.hypot(dr, dt) : dt;
}

/* ---------------- surface samples of the shape's primitives ---------------- */
function prof(pr) { return pr.profile; }
/** Surface points of a primitive (raw samples: distances can read a few mm high). */
function surface(pr) {
  if (pr._surf) return pr._surf;
  const out = [];
  if (pr.type === 'rod') {
    const d = V().subVectors(pr.b, pr.a), n = Math.max(1, Math.ceil(d.length() / STEP)); d.normalize();
    const u = V(Math.abs(d.x) < 0.9 ? 1 : 0, Math.abs(d.x) < 0.9 ? 0 : 1, 0).cross(d).normalize(), w = V().crossVectors(d, u);
    for (let i = 0; i <= n; i++) for (let j = 0; j < 16; j++) out.push(pr.a.clone().lerp(pr.b, i / n).addScaledVector(u, pr.r * Math.cos(j * Math.PI / 8)).addScaledVector(w, pr.r * Math.sin(j * Math.PI / 8)));
  } else if (pr.type === 'ring') {
    const pf = prof(pr), rMax = Math.max(...pf.map((q) => q[0]));
    const na = Math.max(8, Math.ceil(((pr.a1 - pr.a0) * rMax) / STEP));
    for (let k = 0; k <= na; k++) {
      const a = pr.a0 + (pr.a1 - pr.a0) * (k / na);
      const dir = V().addScaledVector(pr.u, Math.cos(a)).addScaledVector(pr.v, Math.sin(a));
      for (let e = 0; e < pf.length; e++) {
        const [r0, h0] = pf[e], [r1, h1] = pf[(e + 1) % pf.length];
        const ne = Math.max(1, Math.ceil(Math.hypot(r1 - r0, h1 - h0) / STEP));
        for (let m = 0; m < ne; m++) { const f = m / ne; out.push(pr.centre.clone().addScaledVector(dir, r0 + (r1 - r0) * f).addScaledVector(pr.n, h0 + (h1 - h0) * f)); }
      }
    }
  } else {
    for (const c of primCover(pr, STEP)) out.push(c.a.clone());
  }
  pr._surf = out;
  return out;
}
/** Depth of point p inside a ring or box primitive (0 outside). */
function depthIn(p, pr) {
  if (pr.type === 'box') {
    _ap.subVectors(p, pr.centre);
    let m = Infinity;
    for (let i = 0; i < 3; i++) { const d = pr.half[i] - Math.abs(_ap.dot(pr.axes[i])); if (d <= 0) return 0; m = Math.min(m, d); }
    return m;
  }
  if (pr.type !== 'ring') return 0;
  _ap.subVectors(p, pr.centre);
  const h = _ap.dot(pr.n), x = _ap.dot(pr.u), y = _ap.dot(pr.v), r = Math.hypot(x, y);
  const a = Math.atan2(y, x);
  if (a < pr.a0 || a > pr.a1) return 0;
  const pf = pr.profile;
  let inside = false, edge = Infinity;
  for (let i = 0, j = pf.length - 1; i < pf.length; j = i++) {
    const [ri, hi] = pf[i], [rj, hj] = pf[j];
    if ((hi > h) !== (hj > h) && r < ((rj - ri) * (h - hi)) / (hj - hi) + ri) inside = !inside;
    const er = rj - ri, eh = hj - hi, l2 = er * er + eh * eh;
    const k = l2 > 0 ? Math.min(1, Math.max(0, ((r - ri) * er + (h - hi) * eh) / l2)) : 0;
    edge = Math.min(edge, Math.hypot(r - ri - k * er, h - hi - k * eh));
  }
  if (!inside) return 0;
  return Math.min(edge, r * Math.sin(a - pr.a0), r * Math.sin(pr.a1 - a));
}
/** Profile radius of a ring at height h on its outer (max) or inner (min) side. */
function ringR(pr, h, outer) {
  let best = outer ? -Infinity : Infinity;
  const pf = pr.profile;
  for (let i = 0; i < pf.length; i++) {
    const [r0, h0] = pf[i], [r1, h1] = pf[(i + 1) % pf.length];
    if ((h0 - h) * (h1 - h) > 0 || h0 === h1) continue;
    const r = r0 + ((r1 - r0) * (h - h0)) / (h1 - h0);
    best = outer ? Math.max(best, r) : Math.min(best, r);
  }
  return best;
}
/** Taper a side (deg) of a ring's outer or inner face, fitted at n heights over [lo, hi]. */
function taperOf(pr, lo, hi, outer, n = 10) {
  const xs = [], ys = [];
  for (let i = 0; i < n; i++) { const h = lo + (hi - lo) * ((i + 0.5) / n); const r = ringR(pr, h, outer); if (Number.isFinite(r)) { xs.push(h); ys.push(r); } }
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  return { deg: Math.atan(sxy / sxx) * 180 / Math.PI, heights: xs.length };
}

/* ---------------- the old box slips (labelled reference, not the shape under test) ---------------- */
// Ported from src/rig/floorEquipment.js at 6788a8f: three boxes per segment (insert, die face,
// handle) at radius lerp(0.62, 0.155, slips) and height lerp(top + 0.35, top + 0.1, slips). No bowl,
// cylinder or hose.
function oldShape(s) {
  const k = s.slips, r = THREE.MathUtils.lerp(0.62, 0.155, k), y = THREE.MathUtils.lerp(L.rotaryTopY + 0.35, L.rotaryTopY + 0.1, k);
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6, e = V(Math.cos(a), 0, Math.sin(a)), w = V(-Math.sin(a), 0, Math.cos(a)), c = V(Math.cos(a) * r, y, Math.sin(a) * r);
    const bx = (lx, ly, half) => ({ type: 'box', centre: c.clone().addScaledVector(e, lx).add(V(0, ly, 0)), axes: [e, V(0, 1, 0), w], half });
    parts.push({ name: `segment${i}`, kind: 'segment', prims: [bx(0, 0, [0.08, 0.21, 0.12])] });
    parts.push({ name: `die${i}`, kind: 'die', prims: [bx(-0.08, 0, [0.025, 0.15, 0.1])] });
    parts.push({ name: `handle${i}`, kind: 'handle', prims: [bx(0.06, 0.24, [0.05, 0.04, 0.15])] });
  }
  return { parts };
}

/* ---------------- roughneck: the drawn boxes of src/rig/floorEquipment.js ---------------- */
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
const { buildFloorEquipment } = await import('../src/rig/floorEquipment.js');
const { collectBoxes } = await import('../src/validation.js');
const floor = buildFloorEquipment();
const rnCache = new Map();
/** World boxes of the roughneck parts near the well centre, for a roughneck pose (empty when away). */
function roughneckBoxes(s) {
  const key = `${fmt(s.roughneck, 4)}|${fmt(s.roughneckSwing || 0, 4)}`;
  if (rnCache.has(key)) return rnCache.get(key);
  floor.update({ ...s, stand: null, setback: s.setback.map(() => false) });
  const boxes = collectBoxes([floor.roughneck]).filter((b) => Math.max(0, Math.abs(b.min.x + b.max.x) / 2 - (b.max.x - b.min.x) / 2) ** 2 + Math.max(0, Math.abs(b.min.z + b.max.z) / 2 - (b.max.z - b.min.z) / 2) ** 2 < NEAR_WELL ** 2);
  rnCache.set(key, boxes);
  return boxes;
}
const _bp = V();
function boxGap(p, b) { return _bp.copy(p).clamp(b.min, b.max).distanceTo(p); }

/* ---------------- exact and lower-bound distances ---------------- */
// Every clearance below is a lower bound: obstacles and slip parts are covered by capsules { a, b, r }
// that hold the whole surface (a = b for a point cover), so a reported gap can only read low, never
// high. Covers start coarse; a pair within REFINE of its limit is measured again with fine covers.
const COARSE = 0.015, FINE = 0.003, REFINE = 0.02;
const _u = V(), _v = V(), _w0 = V();
/** Distance between segments a0..a1 and b0..b1. Handles zero-length segments (a = b). */
function segSeg(a0, a1, b0, b1) {
  _u.subVectors(a1, a0); _v.subVectors(b1, b0); _w0.subVectors(a0, b0);
  const A = _u.dot(_u), B = _u.dot(_v), C = _v.dot(_v), Dd = _u.dot(_w0), E = _v.dot(_w0);
  let s, t;
  if (A < 1e-18 && C < 1e-18) { s = 0; t = 0; }
  else if (A < 1e-18) { s = 0; t = Math.min(1, Math.max(0, E / C)); }
  else if (C < 1e-18) { t = 0; s = Math.min(1, Math.max(0, -Dd / A)); }
  else {
    const den = A * C - B * B;
    s = den > 1e-18 ? Math.min(1, Math.max(0, (B * E - C * Dd) / den)) : 0;
    t = (B * s + E) / C;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -Dd / A)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (B - Dd) / A)); }
  }
  const dx = _w0.x + s * _u.x - t * _v.x, dy = _w0.y + s * _u.y - t * _v.y, dz = _w0.z + s * _u.z - t * _v.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const capGap = (c, d) => segSeg(c.a, c.b, d.a, d.b) - c.r - d.r;
/** Cover of a primitive at a sample step, cached per step. Rods are their own capsule (holds the flat-ended rod). */
function cover(pr, step) {
  pr._cv = pr._cv || {};
  if (pr._cv[step]) return pr._cv[step];
  let out;
  if (pr.type === 'rod') out = [{ a: pr.a, b: pr.b, r: pr.r }];
  else { const keep = pr._cover; delete pr._cover; out = primCover(pr, step); pr._cover = keep; if (keep === undefined) delete pr._cover; }
  pr._cv[step] = out;
  return out;
}
/** Bounding sphere of a primitive (never too small). */
function bound(pr) {
  if (pr._bd) return pr._bd;
  if (pr.type === 'rod') pr._bd = { c: pr.a.clone().lerp(pr.b, 0.5), r: pr.a.distanceTo(pr.b) / 2 + pr.r };
  else { const b = primBound(pr); pr._bd = { c: b.c, r: b.r + 0.02 }; }
  return pr._bd;
}
/** Lower bound on the gap between two primitives: coarse covers, refined with fine covers near `limit`. */
function primPairGap(p, q, limit) {
  const bp = bound(p), bq = bound(q);
  const far = bp.c.distanceTo(bq.c) - bp.r - bq.r;
  if (far > limit + REFINE) return far;
  const run = (step) => {
    const A = cover(p, step), B = cover(q, step);
    let best = Infinity;
    // only cover pieces that can be nearer than the coarse figure to the other primitive's bound
    const nearA = A.filter((c) => segSeg(c.a, c.b, bq.c, bq.c) - c.r - bq.r <= limit + REFINE);
    const nearB = B.filter((c) => segSeg(c.a, c.b, bp.c, bp.c) - c.r - bp.r <= limit + REFINE);
    for (const c of nearA) for (const d of nearB) { const g = capGap(c, d); if (g < best) best = g; }
    return best;
  };
  let g = run(COARSE);
  if (g < limit + REFINE && (p.type !== 'rod' || q.type !== 'rod')) g = Math.max(g, run(FINE));
  if (Number.isNaN(g)) throw new Error(`non-finite distance between primitives (${p.type}, ${q.type})`);
  return g;
}
/** Lower bound on the gap from a slip primitive to an axis-aligned box (drawn mesh bounds). */
function primBoxGap(pr, box) {
  const b = bound(pr);
  const far = box.distanceToPoint(b.c) - b.r;
  if (far > 0.05) return far;
  let best = Infinity;
  for (const c of cover(pr, COARSE)) {
    const d = c.a.equals(c.b) ? box.distanceToPoint(c.a) : golden((t) => box.distanceToPoint(_q.copy(c.a).lerp(c.b, t)), 0, 1);
    best = Math.min(best, d - c.r);
  }
  return best;
}
const GRt = (Math.sqrt(5) - 1) / 2;
function golden(f, lo, hi, it = 40) {
  let a = lo, b = hi, c = b - GRt * (b - a), d = a + GRt * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < it; i++) { if (fc < fd) { b = d; d = c; fd = fc; c = b - GRt * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + GRt * (b - a); fd = f(d); } }
  return Math.min(fc, fd, f(lo), f(hi));
}
/** Least horizontal distance from the well centre line to a primitive's surface (exact for rods and boxes, 0.0001 m for rings). */
function radialOf(pr) {
  if (pr._rad !== undefined) return pr._rad;
  let r;
  if (pr.type === 'rod') r = segSeg(pr.a, pr.b, V(0, -100, 0), V(0, 100, 0)) - pr.r;
  else if (pr.type === 'box') r = golden((y) => { _q.set(0, y, 0); _ap.subVectors(_q, pr.centre); let s2 = 0; for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_ap.dot(pr.axes[i])) - pr.half[i]); s2 += e * e; } return Math.sqrt(s2); }, pr.centre.y - 2, pr.centre.y + 2, 80);
  else {
    // ring about a vertical normal: for each angle the nearest profile point to the axis
    const n = 2000, rmin = Math.min(...pr.profile.map((q) => q[0])), rmax = Math.max(...pr.profile.map((q) => q[0]));
    r = Infinity;
    for (let i = 0; i <= n; i++) {
      const a = pr.a0 + (pr.a1 - pr.a0) * (i / n);
      const dx = pr.u.x * Math.cos(a) + pr.v.x * Math.sin(a), dz = pr.u.z * Math.cos(a) + pr.v.z * Math.sin(a);
      for (const rr of [rmin, rmax]) r = Math.min(r, Math.hypot(pr.centre.x + dx * rr, pr.centre.z + dz * rr));
    }
  }
  if (!Number.isFinite(r)) throw new Error('non-finite radial distance');
  pr._rad = r;
  return r;
}

/* ---------------- per slips value: shape, samples and joints ---------------- */
const cache = new Map();
function slipsAt(fn, k) {
  const key = `${fn === oldShape ? 'old' : 'new'}|${k.toFixed(5)}`;
  if (cache.has(key)) return cache.get(key);
  const shape = fn({ slips: k });
  const pts = (keep) => shape.parts.filter(keep).flatMap((q) => q.prims.flatMap((pr) => surface(pr).map((p) => ({ p, n: q.name }))));
  const moving = pts((q) => MOVING.has(q.kind));
  const lowY = Math.min(...moving.map((x) => x.p.y)), highY = Math.max(...moving.map((x) => x.p.y));
  const v = { shape, moving, hose: pts((q) => q.kind === 'hose'), dies: pts((q) => q.kind === 'die'), segs: pts((q) => q.kind === 'segment'), bowl: shape.parts.filter((q) => q.kind === 'bowl').flatMap((q) => q.prims), highY, lowY };
  v.box = new THREE.Box3().setFromPoints([...moving, ...v.hose].map((x) => x.p));
  if (cache.size > 4000) cache.clear();
  cache.set(key, v);
  return v;
}
function joints(shape) {
  const j = { rods: [], hose: null, fittings: [] };
  const byName = new Map(shape.parts.map((p) => [p.name, p]));
  for (const p of shape.parts) {
    if (p.kind !== 'rod') continue;
    const i = p.name.slice(3);
    const barrel = byName.get(`barrel${i}`), arm = byName.get(`arm${i}`), mount = byName.get(`mount${i}`);
    const pinOf = (part) => (part ? part.prims.find((q) => q.joint === 'pin') : null);
    j.rods.push({ name: p.name, rod: p.prims[0], barrel: barrel && barrel.prims[0], armPin: pinOf(arm)?.centre, mountPin: pinOf(mount)?.centre, armRef: arm && arm.prims[0].centre });
  }
  const hose = byName.get('hose');
  if (hose) j.hose = { a: hose.prims[0].a, b: hose.prims[hose.prims.length - 1].b, prims: hose.prims };
  for (const p of shape.parts) for (const q of p.prims) if (q.joint === 'fitting') j.fittings.push({ c: q.centre, moving: p.group !== 'fixed', part: p.name });
  return j;
}

/* ---------------- per run record ---------------- */
const newRec = (name, main) => ({ name, main, ticks: 0, measured: 0, fails: [], more: 0, missing: new Set(), slipsTicks: 0, setTicks: 0, pulledTicks: 0,
  set: { die: [Infinity, -Infinity], back: [Infinity, -Infinity] }, tj: Infinity, tjAt: '', elev: Infinity, elevAt: '', rn: Infinity, rnAt: '', bowlOver: 0, bowlAt: '', pipeOver: 0, pipeAt: '',
  lenDev: 0, rodLeft: Infinity, setNoPipe: 0, skipped: 0, elevHose: Infinity, qMin: Infinity, pinMiss: 0, pinAt: '', rodRange: new Map(), restBad: 0, restWorst: 0, fitMiss: 0, hoseGap: Infinity, hoseAt: '', end: null, prev: null, seen: new Set(), acts: new Set() });
const fail = (rec, msg) => { if (rec.fails.length < 10) rec.fails.push(msg); else rec.more++; };
const r4 = (n) => (Number.isFinite(n) ? n.toFixed(3) : 'x');
const len0 = new Map();

/* ---------------- per tick measurement ---------------- */
// Skip keys: each measurement is keyed only on what it depends on, and keys are rounded so finely
// that a skipped pose is within KEY_ERR of one already measured (see the KEY_ERR note below).
//  - slips alone (set contact, pulled tool joint clearance, bowl overlap, cylinders, hose ends):
//    slips value to 1e-6, cached across runs
//  - slips against handled pipe: measured on every tick (cheap: the string is the well centre line)
//  - slips against the elevator: slips value 1e-5, seat point 1e-4 m, bore direction 1e-5,
//    handler yaw 1e-4 rad, door 1e-4
//  - slips against the roughneck: slips value 1e-5 and the roughneck pose 1e-4
// KEY_ERR: worst movement of any surface between two poses that share a key, summed over the key
// fields: seat 0.00005 m x sqrt 3, bore 0.000005 rad x 1 m, yaw 0.00005 rad x 0.5 m, door
// 0.00005 x 1.9 rad x 0.5 m, slips 0.000005 x 0.39 m, roughneck 0.00005 x 3 m.
const KEY_ERR = 0.00005 * Math.sqrt(3) + 0.000005 + 0.000025 + 0.0000475 + 0.000002 + 0.00015;
const k6 = (n) => n.toFixed(6), k5 = (n) => n.toFixed(5), k4 = (n) => n.toFixed(4);
function yRange(pr) {
  if (pr._yr) return pr._yr;
  let lo, hi;
  if (pr.type === 'rod') { const d = V().subVectors(pr.b, pr.a).normalize(), e = pr.r * Math.sqrt(Math.max(0, 1 - d.y * d.y)); lo = Math.min(pr.a.y, pr.b.y) - e; hi = Math.max(pr.a.y, pr.b.y) + e; }
  else if (pr.type === 'box') { const e = pr.axes.reduce((t, ax, i) => t + Math.abs(ax.y) * pr.half[i], 0); lo = pr.centre.y - e; hi = pr.centre.y + e; }
  else { const hs = pr.profile.map((q) => q[1]); lo = pr.centre.y + Math.min(...hs); hi = pr.centre.y + Math.max(...hs); }
  pr._yr = [lo, hi];
  return pr._yr;
}
const kCache = new Map();
/** Everything that depends on the slips value alone. */
function slipsOnly(fn, k) {
  const key = `${fn === oldShape ? 'o' : 'n'}|${k6(k)}`;
  if (kCache.has(key)) return kCache.get(key);
  const A = slipsAt(fn, k);
  const mov = A.shape.parts.filter((q) => MOVING.has(q.kind)).flatMap((q) => q.prims.map((pr) => ({ pr, n: q.name, r: radialOf(pr), y: yRange(pr) })));
  const hose = A.shape.parts.filter((q) => q.kind === 'hose').flatMap((q) => q.prims.map((pr) => ({ pr, n: q.name, r: radialOf(pr), y: yRange(pr) })));
  const out = { A, mov, hose, dies: [], backs: [], tj: Infinity, tjWho: '', bowl: 0, bowlWho: '' };
  // set: die faces to the pipe body (well centre line), segment backs to the bowl
  for (let i = 0; i < 3; i++) {
    const d = mov.filter((m) => m.n === `die${i}`);
    out.dies.push({ gap: d.length ? Math.min(...d.map((m) => m.r)) - PIPE_R : NaN, top: d.length ? Math.max(...d.map((m) => m.y[1])) : NaN, bot: d.length ? Math.min(...d.map((m) => m.y[0])) : NaN });
    let back = Infinity;
    for (const { p, n } of A.segs) {
      if (n !== `segment${i}`) continue;
      for (const pr of A.bowl) {
        if (pr.type !== 'ring') continue;
        _ap.subVectors(p, pr.centre);
        const a = Math.atan2(_ap.dot(pr.v), _ap.dot(pr.u)), h = _ap.dot(pr.n);
        if (a < pr.a0 || a > pr.a1) continue;
        const rin = ringR(pr, h, false);
        if (Number.isFinite(rin)) back = Math.min(back, rin - Math.hypot(_ap.dot(pr.u), _ap.dot(pr.v)));
      }
    }
    out.backs.push(A.bowl.length ? back : NaN);
  }
  // pulled: every slip part to a tool joint on the well centre, at any height
  for (const m of mov) if (m.r - TJ_R < out.tj) { out.tj = m.r - TJ_R; out.tjWho = m.n; }
  // overlap with the bowl (surface samples of the moving parts inside the bowl)
  for (const { p, n } of A.moving) for (const pr of A.bowl) { const d = depthIn(p, pr); if (d > out.bowl) { out.bowl = d; out.bowlWho = n; } }
  kCache.set(key, out);
  return out;
}
/** Lower bound on the gap from a slip primitive (radial r, height range y) to a vertical column on the well centre. */
function columnGap(m, top, bottom, pieces) {
  let best = Infinity;
  // body: radius PIPE_R from bottom to top
  const vb = Math.max(0, m.y[0] - top, bottom - m.y[1]);
  best = Math.min(best, vb > 0 ? Math.hypot(Math.max(0, m.r - PIPE_R), vb) : m.r - PIPE_R);
  for (const [lo, hi] of pieces) {
    const v = Math.max(0, m.y[0] - hi, lo - m.y[1]);
    best = Math.min(best, v > 0 ? Math.hypot(Math.max(0, m.r - TJ_R), v) : m.r - TJ_R);
  }
  return best;
}
/** Handled pipe near the slips: vertical columns on the well centre (string, and any tubular hung over the well) and other pieces. */
function pipeNow(s) {
  const cols = [], other = [];
  if (s.stringLength > 0) {
    // the string runs from its top down the hole: tool joints every JOINT_LEN below the top
    const top = s.stringTopY, tjs = [];
    for (let t = 0; t < 30; t += JOINT_LEN) { tjs.push([top - t - BOX_LEN, top - t]); tjs.push([top - t - JOINT_LEN, top - t - JOINT_LEN + PIN_LEN]); }
    cols.push({ name: 'string', top, bottom: top - s.stringLength, tjs });
  }
  for (const nm of ['stand', 'single', 'build']) {
    const t = s[nm];
    if (!t) continue;
    const pcs = pipePieces(nm, t.top, t.axis, t.len);
    const onAxis = Math.hypot(t.top.x, t.top.z) < 1e-6 && Math.abs(t.axis.y + 1) < 1e-9;
    if (onAxis) cols.push({ name: nm, top: t.top.y, bottom: t.top.y - t.len, tjs: pcs.slice(1).map((p) => [Math.min(p.a.y, p.b.y), Math.max(p.a.y, p.b.y)]) });
    else other.push(...pcs.filter((p) => segDist(_c0, p.a, p.b) - p.r < 1.5).map((p) => ({ type: 'rod', a: p.a, b: p.b, r: p.r, name: nm })));
  }
  return { cols, other };
}
const elevCache = new Map(), rnGapCache = new Map();

function measure(rec, fn, s, label) {
  rec.ticks++;
  const k = s.slips;
  if (!Number.isFinite(k)) { fail(rec, `non-finite slips at "${label}"`); return; }
  const isNew = fn !== oldShape;
  const O = slipsOnly(fn, k);
  const A = O.A;
  if (s.activity === 'slips' && rec.lastK !== undefined && k !== rec.lastK) rec.acts.add(k > rec.lastK ? 'set slips' : 'pull slips');
  rec.lastK = k;
  const where = `slips ${fmt(k, 3)} at "${label}"`;
  // B1-05 and B1-06 on every tick: lengths, rod in barrel, pins, rod rest rule, hose ends
  if (isNew) {
    const J = joints(A.shape);
    const kinds = new Set(A.shape.parts.map((p) => p.kind));
    for (const kk of SLIPS_REQUIRED_KINDS) if (!kinds.has(kk)) rec.missing.add(kk);
    if (A.shape.parts.filter((p) => p.kind === 'segment').length < 3) rec.missing.add('3 segments');
    if (!J.rods.length) rec.missing.add('cylinder');
    for (const c of J.rods) {
      if (!c.barrel || !c.armPin || !c.mountPin) { rec.missing.add(`${c.name} barrel, arm pin or mount pin`); continue; }
      const lr = c.rod.a.distanceTo(c.rod.b), lb = c.barrel.a.distanceTo(c.barrel.b);
      if (!len0.has(c.name)) len0.set(c.name, [lr, lb]);
      const [l0r, l0b] = len0.get(c.name);
      const dev = Math.max(Math.abs(lr - l0r), Math.abs(lb - l0b));
      rec.lenDev = Math.max(rec.lenDev, Number.isFinite(dev) ? dev : Infinity);
      if (!(dev <= LEN_TOL)) fail(rec, `B1-05 ${c.name} length changed by ${fmt(dev, 4)} m at "${label}"`);
      const ax = V().subVectors(c.barrel.b, c.barrel.a).normalize();
      const left = V().subVectors(c.barrel.b, c.rod.a).dot(ax), foot = V().subVectors(c.rod.a, c.barrel.a).dot(ax);
      const off = Math.max(segDist(c.rod.a, c.barrel.a.clone().addScaledVector(ax, -10), c.barrel.b.clone().addScaledVector(ax, 10)), segDist(c.rod.b, c.barrel.a.clone().addScaledVector(ax, -10), c.barrel.b.clone().addScaledVector(ax, 10)));
      rec.rodLeft = Math.min(rec.rodLeft, Number.isFinite(left) ? left : -Infinity);
      if (!(left >= ROD_IN) || !(foot >= 0) || !(off <= LEN_TOL)) fail(rec, `B1-05 ${c.name}: ${fmt(left, 4)} m of rod in the barrel, ${fmt(foot, 4)} m above the barrel foot, ${fmt(off, 4)} m off the barrel axis at "${label}"`);
      const miss = Math.max(c.rod.b.distanceTo(c.armPin), c.barrel.a.distanceTo(c.mountPin));
      if (!(miss <= rec.pinMiss)) { rec.pinMiss = Number.isFinite(miss) ? miss : Infinity; rec.pinAt = `${c.name}, "${label}"`; }
      if (!(miss <= PIN_TOL)) fail(rec, `B1-05 ${c.name} end ${fmt(miss, 4)} m from its pin at "${label}"`);
      const along = c.rod.b.dot(ax);
      const rg = rec.rodRange.get(c.name) || [Infinity, -Infinity];
      rec.rodRange.set(c.name, [Math.min(rg[0], along), Math.max(rg[1], along)]);
      if (rec.prev) {
        const p = rec.prev.get(c.name);
        if (p) {
          const part = c.armRef.distanceTo(p.arm), rodMove = Math.max(c.rod.a.distanceTo(p.a), c.rod.b.distanceTo(p.b));
          if (part < REST_PART) { rec.restWorst = Math.max(rec.restWorst, rodMove); if (!(rodMove < REST_ROD)) { rec.restBad++; fail(rec, `B1-05 ${c.name} moved ${fmt(rodMove, 4)} m with its arm still at "${label}"`); } }
        }
      }
    }
    rec.prev = new Map(J.rods.map((c) => [c.name, { arm: c.armRef.clone(), a: c.rod.a.clone(), b: c.rod.b.clone() }]));
    if (!J.hose) rec.missing.add('hose');
    else {
      const fit = (p) => Math.min(...J.fittings.map((f) => f.c.distanceTo(p)));
      const movingEnd = J.fittings.some((f) => f.moving && (f.c.distanceTo(J.hose.a) <= FIT_TOL || f.c.distanceTo(J.hose.b) <= FIT_TOL));
      const m = Math.max(fit(J.hose.a), fit(J.hose.b));
      rec.fitMiss = Math.max(rec.fitMiss, Number.isFinite(m) ? m : Infinity);
      if (!(m <= FIT_TOL) || !movingEnd) fail(rec, `B1-06 hose end ${fmt(m, 4)} m from its fitting${movingEnd ? '' : ', no end on a moving part'} at "${label}"`);
    }
  } else rec.missing.add('bowl, cylinder and hose');
  if (k >= SET) rec.setTicks++;
  if (k <= PULLED) rec.pulledTicks++;
  rec.measured++;
  const P = pipeNow(s);
  // B1-03 set: dies on the pipe body (the string runs on down through the table), backs on the bowl
  if (k >= SET) {
    for (let i = 0; i < 3; i++) {
      const d = O.dies[i];
      const held = P.cols.some((c) => c.top >= d.top && c.bottom <= d.bot);
      const die = held ? d.gap : Infinity;
      if (!held) rec.setNoPipe++;
      else {
        rec.set.die = [Math.min(rec.set.die[0], die), Math.max(rec.set.die[1], die)];
        if (!(die <= TOUCH && die >= -OVERLAP)) fail(rec, `B1-03 set: die${i} ${fmt(die, 4)} m from the pipe body (touch within ${TOUCH}, overlap at most ${OVERLAP}), ${where}`);
      }
      const back = O.backs[i];
      rec.set.back = [Math.min(rec.set.back[0], back), Math.max(rec.set.back[1], back)];
      if (!(back <= TOUCH && back >= -OVERLAP)) fail(rec, `B1-03 set: segment${i} back ${fmt(back, 4)} m from the bowl, ${where}`);
    }
  }
  // B1-03 pulled: every slip part 0.03 m from a tool joint on the well centre (any height)
  if (k <= PULLED) {
    if (O.tj < rec.tj) { rec.tj = O.tj; rec.tjAt = `${O.tjWho}, ${where}`; }
    if (!(O.tj >= TJ_CLEAR)) fail(rec, `B1-03 pulled: ${O.tjWho} ${fmt(O.tj, 4)} m from a tool joint on the well centre, ${where}`);
  }
  // overlap with handled pipe: columns on the well centre, then any other piece near the slips
  let po = -Infinity, pw = '', hg = Infinity;
  for (const c of P.cols) {
    for (const m of O.mov) { const g = columnGap(m, c.top, c.bottom, c.tjs); if (-g > po) { po = -g; pw = `${m.n} into ${c.name}`; } }
    for (const m of O.hose) hg = Math.min(hg, columnGap(m, c.top, c.bottom, c.tjs));
  }
  for (const pc of P.other) {
    for (const m of O.mov) { const g = primPairGap(m.pr, pc, 0); if (-g > po) { po = -g; pw = `${m.n} into ${pc.name}`; } }
    for (const m of O.hose) hg = Math.min(hg, primPairGap(m.pr, pc, HOSE_CLEAR));
  }
  if (Number.isNaN(po) || Number.isNaN(hg)) throw new Error(`non-finite pipe distance, ${where}`);
  if (po > rec.pipeOver) { rec.pipeOver = po; rec.pipeAt = `${pw}, ${where}`; }
  if (po > OVERLAP) fail(rec, `B1-03 ${pw} by ${fmt(po, 4)} m, ${where}`);
  if (O.bowl > rec.bowlOver) { rec.bowlOver = O.bowl; rec.bowlAt = `${O.bowlWho}, ${where}`; }
  if (O.bowl > OVERLAP) fail(rec, `B1-03 ${O.bowlWho} overlaps the bowl by ${fmt(O.bowl, 4)} m, ${where}`);
  if (isNew) {
    if (hg < rec.hoseGap) { rec.hoseGap = hg; rec.hoseAt = where; }
    if (!(hg >= HOSE_CLEAR)) fail(rec, `B1-06 hose ${fmt(hg, 4)} m from handled pipe, ${where}`);
  }
  // elevator: only when its seat is low enough to come near the slips
  const E = RS.getElevatorPoint(s);
  if (!Number.isFinite(E.y)) throw new Error(`non-finite elevator point, ${where}`);
  if (E.y < ELEV_SEAT_MAX) {
    const up = s.elevatorUp || [0, 1, 0];
    const key = `${fn === oldShape ? 'o' : 'n'}|${k5(k)}|${k4(E.x)},${k4(E.y)},${k4(E.z)}|${up.map(k5).join(',')}|${k4(s.handlerYaw || 0)}|${k4(s.elevator)}`;
    let r = elevCache.get(key);
    if (!r) {
      const ev = elevatorShape(s);
      r = { gap: Infinity, who: '', hose: Infinity, seat: ev.frame.o.y };
      const eprims = ev.parts.flatMap((q) => q.prims.map((pr) => ({ pr, n: q.name })));
      for (const m of O.mov) for (const e of eprims) { const g = primPairGap(m.pr, e.pr, CLEAR); if (g < r.gap) { r.gap = g; r.who = `${m.n} to elevator ${e.n}`; } }
      for (const m of O.hose) for (const e of eprims) r.hose = Math.min(r.hose, primPairGap(m.pr, e.pr, CLEAR));
      if (elevCache.size > 20000) elevCache.clear();
      elevCache.set(key, r);
    } else rec.skipped++;
    if (!Number.isFinite(r.gap)) throw new Error(`non-finite elevator distance, ${where}`);
    if (r.gap < rec.elev) { rec.elev = r.gap; rec.elevAt = `${r.who}, seat ${fmt(r.seat, 3)}, ${where}`; }
    rec.elevHose = Math.min(rec.elevHose, r.hose);
    if (!(r.gap >= CLEAR)) fail(rec, `B1-03 ${r.who} ${fmt(r.gap, 4)} m (limit ${CLEAR}), ${where}`);
  }
  // roughneck: the drawn boxes near the well centre
  const rn = roughneckBoxes(s);
  if (rn.length) {
    const key = `${fn === oldShape ? 'o' : 'n'}|${k5(k)}|${k4(s.roughneck)},${k4(s.roughneckSwing || 0)}`;
    let r = rnGapCache.get(key);
    if (!r) {
      r = { gap: Infinity, who: '' };
      for (const m of O.mov) for (const b of rn) { const g = primBoxGap(m.pr, b); if (g < r.gap) { r.gap = g; r.who = m.n; } }
      rnGapCache.set(key, r);
    }
    if (!Number.isFinite(r.gap)) throw new Error(`non-finite roughneck distance, ${where}`);
    if (r.gap < rec.rn) { rec.rn = r.gap; rec.rnAt = `${r.who} to roughneck, ${where}`; }
    if (!(r.gap >= CLEAR)) fail(rec, `B1-03 ${r.who} ${fmt(r.gap, 4)} m from the roughneck (limit ${CLEAR}), ${where}`);
  }
  rec.qMin = Math.min(rec.qMin, s.q);
}

/* ---------------- runs (as scripts/stage71-elevator.mjs) ---------------- */
const recs = [];
const want = (name) => !ONLY || name.includes(ONLY);
const tick = (rec, fn) => (r, g) => measure(rec, fn, g.state, r.label);
const offBottom = (s) => s.holeDepth - s.bitDepth;
const endState = (rec, ok, text) => { rec.end = { ok: !!ok, text }; };
function go(rec, rig, mode, maxTime, stop, fn = slipsShape) { rig.setMode(mode); run(rig, { maxTime, until: (r, g) => stop(g), onTick: tick(rec, fn) }); }

if (want('Drilling')) {
  const rec = newRec('Drilling from reset through 2 connections', true);
  const rig = makeRig();
  go(rec, rig, 'drilling', 900, (g) => g.state.connections >= 2);
  endState(rec, rig.state.connections >= 2, `connections ${rig.state.connections}`);
  recs.push(rec);
}
if (want('Trip')) {
  const rig = makeRig();
  let rec = newRec('Trip out from reset until the setback is full', true);
  go(rec, rig, 'hoisting', 9000, (g) => !!g.state.halt);
  endState(rec, /Setback full/.test(rig.state.halt || '') && rig.state.setback.every(Boolean), `halt "${(rig.state.halt || 'none').slice(0, 40)}", setback ${rig.state.setback.filter(Boolean).length}/${rig.state.setback.length}`);
  recs.push(rec);
  rec = newRec('Trip in from there until the bit is back on bottom', true);
  go(rec, rig, 'tripIn', 9000, () => false);
  endState(rec, !rig.busy && rig.state.connected && offBottom(rig.state) <= 0.6, `busy ${rig.busy}, connected ${rig.state.connected}, off bottom ${fmt(offBottom(rig.state), 2)} m`);
  recs.push(rec);
}
if (want('Build')) {
  const rig = makeRig();
  let rec = newRec('Trip out from reset stopped after 8 stands are racked', true);
  go(rec, rig, 'hoisting', 4000, (g) => g.state.standsRacked >= 8);
  endState(rec, rig.state.standsRacked >= 8, `racked ${rig.state.standsRacked}`);
  recs.push(rec);
  const set0 = rig.state.setback.filter(Boolean).length;
  rec = newRec('Then Build stands until 1 stand is built and racked', true);
  go(rec, rig, 'pipe', 2500, (g) => g.state.standsBuilt >= 1 && !g.state.stand && !g.state.build);
  const s = rig.state;
  endState(rec, s.standsBuilt >= 1 && !s.stand && !s.build && s.setback.filter(Boolean).length > set0, `built ${s.standsBuilt}, setback ${set0} to ${s.setback.filter(Boolean).length}`);
  rec.noSlipsStep = true;   // the slips stay set while stands are built at the mousehole
  recs.push(rec);
}
if (want('Idle')) {
  const rec = newRec('Idle manual hoist 9.35 to 39.8 to 20 m from reset', false);
  const rig = makeRig();
  const seen = [];
  for (const y of [9.35, 39.8, 20]) {
    rig.setHoistTarget(y);
    run(rig, { maxTime: 240, stopWhenIdle: false, onTick: tick(rec, slipsShape), until: (r, g) => Math.abs(g.state.q - g.hoistTarget) < 1e-6 });
    seen.push(rig.state.q);
  }
  endState(rec, Math.abs(seen[1] - 39.8) < 1e-6 && Math.abs(seen[2] - 20) < 1e-6 && seen[0] > 9.35, `reached ${seen.map((v) => fmt(v, 2)).join(' ')} m`);
  recs.push(rec);
}
if (want('switch')) {
  const rec = newRec('The 12 mode switches out of Drilling in the clearance check', false);
  let ok = 0;
  for (const next of ['hoisting', 'pipe']) for (const at of [20, 45, 75, 120, 160, 210]) {
    const rig = makeRig();
    rig.setMode('drilling');
    run(rig, { maxTime: at, stopWhenIdle: false, onTick: tick(rec, slipsShape) });
    rig.setMode(next);
    const c0 = rig.state.standsRacked + rig.state.standsBuilt;
    run(rig, { maxTime: 1200, onTick: tick(rec, slipsShape), until: (r, g) => g.refusal || r.racked + r.built - c0 >= 2 });
    if (rig.refusal || rig.state.standsRacked + rig.state.standsBuilt - c0 >= 2) ok++;
    rec.prev = null; rec.lastK = undefined;   // a new rig: no rod movement is measured across the restart
  }
  endState(rec, ok === 12, `${ok}/12 switches handled 2 stands or were refused`);
  recs.push(rec);
}
if (want('Live')) {
  for (const [program, stop] of [['drilling', (f) => f.state.connections >= 4], ['trip', (f) => f.state.standsRacked >= 4]]) {
    const rec = newRec(`Live ${program} from the RigFeed simulator, seed 7`, false);
    const feed = new RigFeed({ program, seed: 7 });
    const v = new TelemetryValidator();
    const rig = makeRig();
    rig.live = new LiveDriver(v);
    rig.setMode('live');
    let now = 0, next = 0, n = 0;
    const t = tick(rec, slipsShape);
    for (; n < 1500 * 30; n++) {
      feed.step(DT); now += DT * 1000;
      if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
      rig.update(DT, now);
      t({ label: rig.state.label }, rig);
      if (stop(feed)) break;
    }
    endState(rec, stop(feed), `${n} ticks, feed connections ${feed.state.connections}, racked ${feed.state.standsRacked}`);
    recs.push(rec);
  }
}
// the old box slips over the drilling run, measured by the same code
let oldRec = null;
if (OLD && want('Drilling')) {
  oldRec = newRec('Old box slips (reference), drilling from reset through 2 connections', false);
  const rig = makeRig();
  go(oldRec, rig, 'drilling', 900, (g) => g.state.connections >= 2, oldShape);
  endState(oldRec, rig.state.connections >= 2, `connections ${rig.state.connections}`);
}

/* ---------------- report ---------------- */
const lines = [];
let failed = 0, n = 0;
const row = (ok, text, more = []) => { n++; if (!ok) failed++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${text}`); for (const m of more) lines.push(`      ${m}`); };
const acts = new Set();
const travel = new Map();
for (const rec of recs) {
  for (const a of rec.acts) acts.add(a);
  if (rec.main) for (const [nm, [lo, hi]] of rec.rodRange) travel.set(nm, Math.max(travel.get(nm) || 0, hi - lo));
  const probs = [...rec.fails];
  if (rec.more) probs.push(`and ${rec.more} more`);
  if (rec.missing.size) probs.unshift(`missing parts: ${[...rec.missing].join(', ')}`);
  if (!rec.end || !rec.end.ok) probs.push(`did not reach its end state (${rec.end ? rec.end.text : 'not run'})`);
  if (!rec.ticks) probs.push('no ticks');
  if (rec.main && !rec.noSlipsStep && !(rec.setTicks && rec.pulledTicks && rec.acts.size === 2)) probs.push(`a slips step never ran (set ticks ${rec.setTicks}, pulled ticks ${rec.pulledTicks}, slips steps ${[...rec.acts].join(' ') || 'none'})`);
  row(!probs.length, `B1-03/05/06 ${rec.name}: ${rec.ticks} ticks, ${rec.measured} poses measured, end ${rec.end ? rec.end.text : '-'}`, [
    `set: die to pipe body ${fmt(rec.set.die[0], 4)} to ${fmt(rec.set.die[1], 4)} m, segment back to bowl ${fmt(rec.set.back[0], 4)} to ${fmt(rec.set.back[1], 4)} m (touch within ${TOUCH}, overlap at most ${OVERLAP}); pulled: tool joint ${fmt(rec.tj, 4)} m (${rec.tjAt || '-'}, limit ${TJ_CLEAR})`,
    `elevator ${fmt(rec.elev, 4)} m (${rec.elevAt || 'not near'}); roughneck ${fmt(rec.rn, 4)} m (${rec.rnAt || 'not near'}); limit ${CLEAR}. Overlap: bowl ${fmt(rec.bowlOver, 4)} m (${rec.bowlAt || '-'}), pipe ${fmt(rec.pipeOver, 4)} m (${rec.pipeAt || '-'}), limit ${OVERLAP}`,
    `cylinders: length change ${fmt(rec.lenDev, 5)} m, least rod in barrel ${fmt(rec.rodLeft, 4)} m, worst pin miss ${fmt(rec.pinMiss, 4)} m (${rec.pinAt || '-'}), rod move with arm still ${fmt(rec.restWorst, 5)} m; hose: fitting miss ${fmt(rec.fitMiss, 4)} m, least gap to pipe ${fmt(rec.hoseGap, 4)} m (${rec.hoseAt || '-'})`,
    ...probs]);
}
// taper of the bowl and segment backs, sampled from the shape at 10 heights
{
  const sh = slipsShape({ slips: 1 });
  const seg = sh.parts.find((p) => p.kind === 'segment'), bowl = sh.parts.find((p) => p.kind === 'bowl');
  if (!seg || !bowl) row(false, 'B1-03 taper: no segment or bowl to sample');
  else {
    const sp = seg.prims[0], bp = bowl.prims[0];
    const hs = sp.profile.map((q) => q[1]), bh = bp.profile.map((q) => q[1]);
    const ts = taperOf(sp, Math.min(...hs) - sp.centre.y + sp.centre.y, Math.max(...hs), true);
    const tb = taperOf(bp, Math.min(...bh), Math.max(...bh) - 0.25, false);
    row(ts.heights >= 8 && tb.heights >= 8 && Math.abs(ts.deg - TAPER) <= TAPER_TOL && Math.abs(tb.deg - TAPER) <= TAPER_TOL,
      `B1-03 taper a side: segment back ${fmt(ts.deg, 2)} deg over ${ts.heights} heights, bowl ${fmt(tb.deg, 2)} deg over ${tb.heights} heights, want ${fmt(TAPER, 2)} within ${TAPER_TOL}`);
  }
}
const steps = ['set slips', 'pull slips'];
const missingSteps = steps.filter((a) => !acts.has(a));
row(!missingSteps.length, `slips steps ran in the runs: ${[...acts].join(', ') || 'none'}${missingSteps.length ? `; never ran: ${missingSteps.join(', ')}` : ''}`);
const minTravel = travel.size ? Math.min(...travel.values()) : 0;
row(travel.size >= 3 && minTravel >= ROD_MOVE, `B1-05 each slips rod moves at least ${ROD_MOVE} m in inputs.runs: ${[...travel].map(([k, v]) => `${k} ${fmt(v, 4)}`).join(', ') || 'no rods'} m`);
if (oldRec) {
  const why = [...oldRec.fails.map((f) => f.split(' at "')[0].split(', slips')[0])];
  const uniq = [...new Set(why)].slice(0, 6);
  const oldFails = oldRec.fails.length > 0 || oldRec.missing.size > 0;
  row(oldFails, `old box slips (reference) fail the same measurements: set die to pipe body ${fmt(oldRec.set.die[0], 4)} m, pulled tool joint ${fmt(oldRec.tj, 4)} m, elevator ${fmt(oldRec.elev, 4)} m, pipe overlap ${fmt(oldRec.pipeOver, 4)} m, missing ${[...oldRec.missing].join(', ') || 'nothing'}`, uniq);
}
// every run named in the contract must have been measured
const wantRuns = ['Drilling', 'Trip out from reset until', 'Trip in', 'stopped after 8', 'Build stands', 'Idle', 'switches', 'Live drilling', 'Live trip'];
if (!ONLY) { const lost = wantRuns.filter((w) => !recs.some((r) => r.name.includes(w))); row(!lost.length, `every run in inputs.runs and inputs.extra measured: ${recs.length} runs${lost.length ? `; missing ${lost.join(', ')}` : ''}`); }
// report only, not a B1-03 rule: slips and hose against the drawn top drive at its lowest
{
  const { buildMast } = await import('../src/rig/mast.js');
  const { buildHoistingAssembly } = await import('../src/rig/topDrive.js');
  const hoist = buildHoistingAssembly(buildMast());
  const qLow = Math.min(...recs.map((r) => r.qMin));
  hoist.update(qLow, 0, 0, true, null);
  const boxes = collectBoxes([hoist.group]);
  const parts = [];
  for (const k of [0, 0.5, 1]) {
    const O = slipsOnly(slipsShape, k);
    let g = Infinity, gh = Infinity;
    for (const m of O.mov) for (const b of boxes) g = Math.min(g, primBoxGap(m.pr, b));
    for (const m of O.hose) for (const b of boxes) gh = Math.min(gh, primBoxGap(m.pr, b));
    parts.push(`slips ${k}: slip parts ${fmt(g, 4)} m, hose ${fmt(gh, 4)} m`);
  }
  lines.push(`INFO  drawn top drive (mesh bounds) at its lowest in these runs, q ${fmt(qLow, 3)}: ${parts.join('; ')} (reported only, no pass rule)`);
}
for (const rec of recs) lines.push(`INFO  ${rec.name}: ${rec.skipped} elevator poses reused from a key within ${fmt(KEY_ERR, 5)} m; hose to elevator ${fmt(rec.elevHose, 4)} m`);
console.log(lines.join('\n'));
console.log(`\n${n - failed}/${n} Stage 7 B1 slips checks passed`);
process.exit(failed ? 1 : 0);
