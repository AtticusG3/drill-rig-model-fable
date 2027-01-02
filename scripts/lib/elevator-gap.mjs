// Distances from the shared elevator shape (src/sim/elevatorShape.js) for the clearance check.
//
// 1. Handled pipe against the elevator: the same method as scripts/stage71-elevator.mjs (B1-01),
//    with the pipe as makeTubular draws it (contract inputs.pipe): 0.127 m body, 0.168 m tool joints,
//    box 0.42 m and pin 0.30 m long.
// 2. The elevator against fixed and moving obstacles: each primitive is covered by spheres (a point
//    and a radius) or capsules that hold the whole primitive surface, so a reported gap can only be
//    smaller than the true one. Primitives far from an obstacle report the gap of their bounding
//    sphere, which is also a lower bound.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------------- pipe as drawn ---------------- */
export const PIPE_R = 0.127 / 2;
export const TJ_R = 0.168 / 2;
const BOX_LEN = 0.42;
const PIN_LEN = 0.30;
const JOINT_LEN = 9.5;
const DOWN = V(0, -1, 0);

/** Pipe pieces (segment a..b, radius r) for a tubular, as in scripts/stage71-elevator.mjs. */
export function pipePieces(name, top, axis, len, cut = false) {
  const at = (d) => top.clone().addScaledVector(axis, Math.min(len, d));
  const out = [{ name, a: at(0), b: at(len), r: PIPE_R }];
  for (let t = 0; t < len - 1e-9; t += JOINT_LEN) {
    out.push({ name, a: at(t), b: at(t + BOX_LEN), r: TJ_R });
    const bot = t + JOINT_LEN;
    if (bot <= len + 1e-6) out.push({ name, a: at(bot - PIN_LEN), b: at(bot), r: TJ_R });
    else if (!cut) out.push({ name, a: at(Math.max(t, len - PIN_LEN)), b: at(len), r: TJ_R });
  }
  return out;
}
/** Handled pipe (contract inputs.pipe): stand, single, build and the string above the rotary table. */
export function handledPipe(s, rotaryTopY) {
  const out = [];
  for (const k of ['stand', 'single', 'build']) { const t = s[k]; if (t) out.push(...pipePieces(k, t.top, t.axis, t.len)); }
  if (s.stringTopY > rotaryTopY) out.push(...pipePieces('string', V(0, s.stringTopY, 0), DOWN, s.stringTopY - rotaryTopY, true));
  return out;
}

/* ---------------- primitive to pipe piece (method of scripts/stage71-elevator.mjs) ---------------- */
const _ab = V(), _ap = V(), _q = V(), _d = V();
function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const k = l2 > 0 ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / l2)) : 0;
  const dx = apx - abx * k, dy = apy - aby * k, dz = apz - abz * k;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function pointBoxDist(p, bx) {
  _d.subVectors(p, bx.centre);
  let s2 = 0;
  for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_d.dot(bx.axes[i])) - bx.half[i]); s2 += e * e; }
  return Math.sqrt(s2);
}
const GR = (Math.sqrt(5) - 1) / 2;
function golden(f0, lo, hi, it = 40) {
  let bad = false;   // any evaluation that is not a finite number makes the result NaN
  const f = (x) => { const v = f0(x); if (!Number.isFinite(v)) bad = true; return v; };
  let a = lo, b = hi, c = b - GR * (b - a), d = a + GR * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < it; i++) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - GR * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + GR * (b - a); fd = f(d); }
  }
  const m = Math.min(fc, fd, f(lo), f(hi));
  return bad ? NaN : m;
}
function arcPoint(pr, a, out = V()) {
  return out.copy(pr.centre).addScaledVector(pr.u, pr.radius * Math.cos(a)).addScaledVector(pr.v, pr.radius * Math.sin(a));
}
/** Cached cos/sin tables for (a0, a1) and flattened (r, h) profile samples to avoid per-tick trig & allocations. */
const _angleCache = new Map();
function angleTable(a0, a1) {
  const key = `${a0},${a1}`;
  let tbl = _angleCache.get(key);
  if (!tbl) {
    const NA = 32;
    tbl = new Float64Array((NA + 1) * 2);
    for (let i = 0; i <= NA; i++) {
      const a = a0 + (a1 - a0) * (i / NA);
      tbl[i * 2] = Math.cos(a);
      tbl[i * 2 + 1] = Math.sin(a);
    }
    if (_angleCache.size > 4096) _angleCache.clear();
    _angleCache.set(key, tbl);
  }
  return tbl;
}

const _profCache = new WeakMap();
function profileSamples(prof) {
  let entry = _profCache.get(prof);
  if (!entry) {
    const n = prof.length * 4;
    const rArr = new Float64Array(n);
    const hArr = new Float64Array(n);
    const rh2 = new Float64Array(n);
    let o = 0;
    for (let e = 0; e < prof.length; e++) {
      const p0 = prof[e], p1 = prof[(e + 1) % prof.length];
      const r0 = p0[0], h0 = p0[1], dr = p1[0] - r0, dh = p1[1] - h0;
      for (let q = 0; q < 4; q++) {
        const f = q * 0.25;
        const r = r0 + dr * f, h = h0 + dh * f;
        rArr[o] = r; hArr[o] = h; rh2[o] = r * r + h * h; o++;
      }
    }
    entry = { n, rArr, hArr, rh2 };
    _profCache.set(prof, entry);
  }
  return entry;
}

/** Zero-allocation smallest cylGap over a ring primitive's sampled surface. */
function ringGapDirect(pr, pc, limit = Infinity) {
  const ang = angleTable(pr.a0, pr.a1);
  const { n: nSmp, rArr, hArr, rh2 } = profileSamples(pr.profile);
  const abx = pc.b.x - pc.a.x, aby = pc.b.y - pc.a.y, abz = pc.b.z - pc.a.z;
  const len = Math.sqrt(abx * abx + aby * aby + abz * abz);
  const invLen = len ? 1 / len : 1;
  const pux = abx * invLen, puy = aby * invLen, puz = abz * invLen;
  const { centre: c, u, v, n } = pr;
  const c0x = c.x - pc.a.x, c0y = c.y - pc.a.y, c0z = c.z - pc.a.z;
  const ux = u.x, uy = u.y, uz = u.z;
  const vx = v.x, vy = v.y, vz = v.z;
  const nx = n.x, ny = n.y, nz = n.z;
  const t0 = c0x * pux + c0y * puy + c0z * puz;
  const tn = nx * pux + ny * puy + nz * puz;
  const c0Sq = c0x * c0x + c0y * c0y + c0z * c0z;
  const cn = c0x * nx + c0y * ny + c0z * nz;
  const radP = pc.r;
  let best = limit;
  let maxRadSq = best < Infinity ? (best > 0 ? (radP + best) * (radP + best) : radP * radP) : Infinity;
  // Verify NaN propagation cleanly: if any input coordinate is NaN, return NaN immediately
  if (!(t0 === t0 && tn === tn && c0Sq === c0Sq && cn === cn && len === len && radP === radP)) return NaN;
  for (let i = 0; i < ang.length; i += 2) {
    const ca = ang[i], sa = ang[i + 1];
    const dx = ux * ca + vx * sa, dy = uy * ca + vy * sa, dz = uz * ca + vz * sa;
    const td = dx * pux + dy * puy + dz * puz;
    const cd = c0x * dx + c0y * dy + c0z * dz;
    for (let j = 0; j < nSmp; j++) {
      const r = rArr[j], h = hArr[j];
      const t = t0 + td * r + tn * h;
      const dt = t < 0 ? -t : t > len ? t - len : 0;
      if (dt >= best) continue;
      const d2 = c0Sq + rh2[j] + 2 * (cd * r + cn * h) - t * t;
      if (d2 >= maxRadSq) continue;
      const dr = Math.sqrt(d2 > 0 ? d2 : 0) - radP;
      const g = dt === 0 ? (dr > 0 ? dr : Math.max(dr, -t, t - len)) : dr > 0 ? Math.sqrt(dr * dr + dt * dt) : dt;
      if (!(g >= best)) {
        best = g;
        if (best > 0) {
          const mr = radP + best;
          maxRadSq = mr * mr;
        } else {
          maxRadSq = radP * radP;
        }
      }
    }
  }
  return best;
}
function primBound(pr) {
  if (pr._bound) return pr._bound;
  let b;
  if (pr.type === 'box') b = { c: pr.centre, r: Math.hypot(...pr.half) };
  else if (pr.type === 'rod') b = { c: pr.a.clone().lerp(pr.b, 0.5), r: pr.a.distanceTo(pr.b) / 2 + pr.r };
  else if (pr.type === 'arc') b = { c: pr.centre, r: pr.radius + pr.tube };
  else {
    let r = 0;
    for (const [pr0, h] of pr.profile) r = Math.max(r, Math.hypot(pr0, h));
    b = { c: pr.centre, r };
  }
  pr._bound = b;
  return b;
}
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
function primGap(pr, pc, limit = Infinity) {
  if (pr.type === 'rod') return rodGap(pr, pc);
  if (pr.type === 'box') return golden((t) => pointBoxDist(_q.copy(pc.a).lerp(pc.b, t), pr), 0, 1) - pc.r;
  if (pr.type === 'arc') {
    const N = 64;
    let best = Infinity, bi = 0;
    for (let i = 0; i <= N; i++) {
      const d = cylGap(arcPoint(pr, pr.a0 + (pr.a1 - pr.a0) * (i / N)), pc);
      if (!Number.isFinite(d)) return NaN;
      if (d < best) { best = d; bi = i; }
    }
    const step = (pr.a1 - pr.a0) / N;
    const lo = Math.max(pr.a0, pr.a0 + (bi - 1) * step), hi = Math.min(pr.a1, pr.a0 + (bi + 1) * step);
    best = Math.min(best, golden((a) => cylGap(arcPoint(pr, a), pc), lo, hi, 30));
    return best - pr.tube;
  }
  return ringGapDirect(pr, pc, limit);
}
/** Lower bound on the gap from a rod (round bar a..b, radius r) to a flat-ended pipe piece: points on
 * the rod's axis every 0.002 m or closer, each padded by the rod radius and half the spacing. */
function rodGap(pr, pc) {
  const len = pr.a.distanceTo(pr.b), n = Math.max(1, Math.ceil(len / 0.002));
  let best = Infinity;
  for (let i = 0; i <= n; i++) best = Math.min(best, cylGap(_q.copy(pr.a).lerp(pr.b, i / n), pc));
  return best - pr.r - len / n / 2;
}
/**
 * Smallest gap (negative is overlap) from a shape part to the pipe pieces, shared by the clearance
 * check and the B1-01 elevator check. Pieces whose bounding spheres are over 0.05 m apart give the
 * sphere gap (a lower bound); nearer ones use primGap. Any non-finite primitive distance (NaN or
 * Infinity) makes the result NaN. primGap and bound are passed in, so each check keeps its own primitive distances.
 */
export function partGapWith(part, pieces, primGap, bound = primBound) {
  let best = Infinity, who = '';
  for (const pr of part.prims) {
    const bd = bound(pr);
    for (const pc of pieces) {
      const far = segDist(bd.c, pc.a, pc.b) - bd.r - pc.r;
      // Sphere-to-capsule distance is a strict lower bound on primGap; if far >= best and finite,
      // this (pr, pc) pair cannot improve best (NaN fails the >= check and still triggers failure).
      const g = (far > 0.05 || far >= best) ? far : primGap(pr, pc, best);
      // a primitive distance that is not a finite number fails the whole part: g < best is false for
      // NaN, so without this one bad primitive would drop out of the minimum unseen
      if (!Number.isFinite(g)) return { gap: NaN, who: `${pc.name} (non-finite ${g} from a ${pr.type})` };
      if (g < best) { best = g; who = pc.name; }
    }
  }
  return { gap: best, who };
}
/** Smallest gap (negative is overlap) from a shape part to the pipe pieces. */
export function partPipeGap(part, pieces) {
  return partGapWith(part, pieces, primGap);
}

/* ---------------- sphere and capsule covers for obstacles ---------------- */
const COVER_STEP = 0.015;   // m, largest spacing of cover points on a primitive surface
/**
 * Cover of a primitive: capsules { a, b, r } whose union holds the primitive's whole surface.
 * A point cover is a capsule with a = b; each point holds the surface cell around it.
 */
export function primCover(pr, step = COVER_STEP) {
  if (pr._cover) return pr._cover;
  const out = [];
  if (pr.type === 'rod') {
    // a round bar is its own capsule, which holds the flat-ended bar
    out.push({ a: pr.a, b: pr.b, r: pr.r });
  } else if (pr.type === 'arc') {
    const n = Math.max(4, Math.ceil(((pr.a1 - pr.a0) * pr.radius) / step));
    const sag = pr.radius * (1 - Math.cos((pr.a1 - pr.a0) / n / 2));
    for (let i = 0; i < n; i++) {
      out.push({ a: arcPoint(pr, pr.a0 + (pr.a1 - pr.a0) * (i / n)), b: arcPoint(pr, pr.a0 + (pr.a1 - pr.a0) * ((i + 1) / n)), r: pr.tube + sag });
    }
  } else if (pr.type === 'box') {
    // grid on each face, a point at each cell centre with the cell's half diagonal
    for (let f = 0; f < 3; f++) {
      const [i, j] = [(f + 1) % 3, (f + 2) % 3];
      const ni = Math.max(1, Math.ceil((2 * pr.half[i]) / step)), nj = Math.max(1, Math.ceil((2 * pr.half[j]) / step));
      const di = (2 * pr.half[i]) / ni, dj = (2 * pr.half[j]) / nj;
      const r = Math.hypot(di, dj) / 2;
      for (const sf of [-1, 1]) for (let a = 0; a < ni; a++) for (let b = 0; b < nj; b++) {
        const p = pr.centre.clone().addScaledVector(pr.axes[f], sf * pr.half[f])
          .addScaledVector(pr.axes[i], -pr.half[i] + (a + 0.5) * di).addScaledVector(pr.axes[j], -pr.half[j] + (b + 0.5) * dj);
        out.push({ a: p, b: p, r });
      }
    }
  } else {
    // swept profile: each profile edge times each angle step is a surface cell
    const prof = pr.profile;
    const rMax = Math.max(...prof.map((q) => q[0]));
    const na = Math.max(2, Math.ceil(((pr.a1 - pr.a0) * rMax) / step));
    const da = (pr.a1 - pr.a0) / na;
    const dirs = [];
    for (let k = 0; k < na; k++) {
      const a = pr.a0 + (k + 0.5) * da;
      dirs.push(V().addScaledVector(pr.u, Math.cos(a)).addScaledVector(pr.v, Math.sin(a)));
    }
    for (let e = 0; e < prof.length; e++) {
      const [r0, h0] = prof[e];
      const [r1, h1] = prof[(e + 1) % prof.length];
      const len = Math.hypot(r1 - r0, h1 - h0);
      if (len < 1e-9) continue;
      const ne = Math.max(1, Math.ceil(len / step));
      for (let m = 0; m < ne; m++) {
        const f = (m + 0.5) / ne;
        const r = r0 + (r1 - r0) * f, h = h0 + (h1 - h0) * f;
        // cell: edge length len/ne by arc length r da; a point at the cell centre holds the cell
        // within half its diagonal, plus the sag of the arc chord
        const rr = Math.hypot(len / ne, Math.max(r, 1e-6) * da) / 2 + r * (1 - Math.cos(da / 2));
        for (const dir of dirs) {
          const p = pr.centre.clone().addScaledVector(dir, r).addScaledVector(pr.n, h);
          out.push({ a: p, b: p, r: rr });
        }
      }
    }
  }
  pr._cover = out;
  return out;
}
export { primBound };
