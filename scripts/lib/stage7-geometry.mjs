// Pure Three.js pipe geometry and primitive distance math shared by Stage 7 / Stage 7.1 checks.
// Kept free of simulator harness and telemetry imports so checks pay no extra startup cost.
import * as THREE from 'three';

/* ---------------- pipe as drawn (contract inputs.pipe) ---------------- */
export const PIPE_R = 0.127 / 2;
export const TJ_R = 0.168 / 2;
export const BOX_LEN = 0.42;
export const PIN_LEN = 0.30;
export const JOINT_LEN = 9.5;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const DOWN = V(0, -1, 0);

/**
 * Pipe pieces { name, a, b, r } of a tubular from `top` along `axis` for `len`, as makeTubular
 * draws it: the body, then a box at the top and a pin at the bottom of each joint. With `cut` the
 * tubular is the string above the rotary table (cut at the table, so its lower end is not a pin).
 * Set `labelToolJoints` to true to label tool-joint pieces `${name} tool joint` instead of `name`.
 */
export function pipePieces(name, top, axis, len, cut = false, labelToolJoints = false) {
  const at = (d) => top.clone().addScaledVector(axis, Math.min(len, d));
  const tjName = labelToolJoints ? `${name} tool joint` : name;
  const out = [{ name, a: at(0), b: at(len), r: PIPE_R }];
  for (let t = 0; t < len - 1e-9; t += JOINT_LEN) {
    out.push({ name: tjName, a: at(t), b: at(t + BOX_LEN), r: TJ_R });
    const bot = t + JOINT_LEN;
    if (bot <= len + 1e-6) out.push({ name: tjName, a: at(bot - PIN_LEN), b: at(bot), r: TJ_R });
    else if (!cut) out.push({ name: tjName, a: at(Math.max(t, len - PIN_LEN)), b: at(len), r: TJ_R });
  }
  return out;
}

/** Handled pipe (contract inputs.pipe): stand, single, build and the string above the rotary table. */
export function handledPipe(s, rotaryTopY, labelToolJoints = false) {
  const out = [];
  for (const k of ['stand', 'single', 'build']) {
    const t = s[k];
    if (t) out.push(...pipePieces(k, t.top, t.axis, t.len, false, labelToolJoints));
  }
  if (s.stringTopY > rotaryTopY) {
    out.push(...pipePieces('string', V(0, s.stringTopY, 0), DOWN, s.stringTopY - rotaryTopY, true, labelToolJoints));
  }
  return out;
}

/* ---------------- distances and optimization ---------------- */
const _ab = V(), _ap = V(), _q = V(), _d = V(), _u = V(), _v = V(), _w0 = V();

/** Distance from point p to segment a..b. */
export function segDist(p, a, b) {
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const k = l2 > 0 ? Math.min(1, Math.max(0, _ap.subVectors(p, a).dot(_ab) / l2)) : 0;
  return p.distanceTo(_q.copy(a).addScaledVector(_ab, k));
}

/** Distance between segments a0..a1 and b0..b1. Handles zero-length segments (a = b), so it never gives NaN for them. */
export function segSeg(a0, a1, b0, b1) {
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

/** Distance from point p to oriented box bx (0 inside). */
export function pointBoxDist(p, bx) {
  _d.subVectors(p, bx.centre);
  let s2 = 0;
  for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_d.dot(bx.axes[i])) - bx.half[i]); s2 += e * e; }
  return Math.sqrt(s2);
}

/** Depth of point p inside oriented box bx (0 outside). */
export function boxDepth(p, bx) {
  _d.subVectors(p, bx.centre);
  let m = Infinity;
  for (let i = 0; i < 3; i++) { const d = bx.half[i] - Math.abs(_d.dot(bx.axes[i])); if (d <= 0) return 0; m = Math.min(m, d); }
  return m;
}

/** Gap from point p to a flat-ended cylinder piece { a, b, r } (negative inside). */
export function cylGap(p, pc) {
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

const GR = (Math.sqrt(5) - 1) / 2;

/** Least value of convex f0 on [lo, hi] by golden section (both ends included). Any non-finite evaluation yields NaN. */
export function golden(f0, lo, hi, it = 40) {
  let bad = false;   // any evaluation that is not a finite number makes the result NaN
  const f = (x) => { const v = f0(x); if (!Number.isFinite(v)) bad = true; return v; };
  let a = lo, b = hi, c = b - GR * (b - a), d = a + GR * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < it; i++) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - GR * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + GR * (b - a); fd = f(d); }
  }
  const m = Math.min(fc, fd, f(lo), f(hi));
  return bad ? NaN : m;
}
