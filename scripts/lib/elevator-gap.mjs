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
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const k = l2 > 0 ? Math.min(1, Math.max(0, _ap.subVectors(p, a).dot(_ab) / l2)) : 0;
  return p.distanceTo(_q.copy(a).addScaledVector(_ab, k));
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
/** Points on a swept profile as x, y, z in one flat array: a vector object for each was most of the check's time. */
function ringPoints(pr) {
  if (pr._pts) return pr._pts;
  const NA = 32;
  const prof = pr.profile, { centre: c, u, v, n } = pr;
  const pts = new Float64Array((NA + 1) * prof.length * 4 * 3);
  let o = 0;
  for (let i = 0; i <= NA; i++) {
    const a = pr.a0 + (pr.a1 - pr.a0) * (i / NA), ca = Math.cos(a), sa = Math.sin(a);
    const dx = u.x * ca + v.x * sa, dy = u.y * ca + v.y * sa, dz = u.z * ca + v.z * sa;
    for (let e = 0; e < prof.length; e++) {
      const p0 = prof[e], p1 = prof[(e + 1) % prof.length];
      for (let k = 0; k < 4; k++) {
        const f = k / 4, r = p0[0] + (p1[0] - p0[0]) * f, h = p0[1] + (p1[1] - p0[1]) * f;
        pts[o++] = c.x + dx * r + n.x * h;
        pts[o++] = c.y + dy * r + n.y * h;
        pts[o++] = c.z + dz * r + n.z * h;
      }
    }
  }
  pr._pts = pts;
  return pts;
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
function primGap(pr, pc) {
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
  return ringGap(ringPoints(pr), pc);
}
/** Smallest cylGap over the flat array of points: the same sums in the same order, on plain numbers. */
function ringGap(pts, pc) {
  _ab.subVectors(pc.b, pc.a);
  const len = _ab.length();
  _ab.divideScalar(len || 1);
  const { x: ux, y: uy, z: uz } = _ab, { x: ax, y: ay, z: az } = pc.a, pr = pc.r;
  let best = Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i] - ax, y = pts[i + 1] - ay, z = pts[i + 2] - az;
    const t = x * ux + y * uy + z * uz;
    const dr = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t)) - pr;
    const dt = t < 0 ? -t : t > len ? t - len : 0;
    const g = dt === 0 ? (dr > 0 ? dr : Math.max(dr, -t, t - len)) : dr > 0 ? Math.hypot(dr, dt) : dt;
    best = Math.min(best, g);   // Math.min keeps a NaN, so a bad point still fails the part
  }
  return best;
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
      const g = far > 0.05 ? far : primGap(pr, pc);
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
