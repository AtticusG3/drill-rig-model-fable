// S7-08 clearance (slow, a few minutes). Runs the contract's run list headless and measures, every tick
// at 30 ticks a second, the surface-to-surface clearance between handled pipe, links, elevator and top
// drive and every obstacle the criterion names. Pipe is modelled at tool-joint diameter over its whole
// length; overlapping boxes count as 0. Geometry comes from src/layout.js and the sizes the rig view
// draws (noted inline). The links and elevator come from the shared shape src/sim/elevatorShape.js,
// and handled pipe is also measured against the drawn elevator (stage 7 part B1, 0.010 m). The only
// exemptions are contract inputs.clearance and, for that pair, the closed gripping faces (B1-01).
// The iron roughneck comes from the shared shape src/sim/roughneckShape.js (stage 7 part B1), the one
// the view draws, measured part by part: its parts that close round the pipe (jaws, dies, spinner
// arms, rollers and their stripes) are exempt from handled pipe only while the jaws are closing,
// closed or opening (s.roughneckGrip > 0). Every other roughneck part keeps LIMIT against handled
// pipe on every tick, and every roughneck part keeps LIMIT against the links, elevator and top drive.
// The elevator door and link tilt hydraulics (src/sim/hydraulicsShape.js) are movers against every
// obstacle at LIMIT; scripts/stage71-hydraulics.mjs measures them against handled pipe and the slips.
//   node scripts/stage7-clearance.mjs [--json out.json]
import fs from 'node:fs';
import * as THREE from 'three';
import { makeRig, run, fmt, DT, L, RS } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';
import { fingerboardGeometry, standpipeClamps, gooseneckElbow, hoseFixedEndFittings, hoseInletFittings, topDriveInletMount } from '../src/structure.js';
import { hoseSag } from '../src/hoseSag.js';
import { elevatorShape, linkEnds, LINK_RADIUS } from '../src/sim/elevatorShape.js';
import { roughneckShape } from '../src/sim/roughneckShape.js';
import { hydraulicsShape } from '../src/sim/hydraulicsShape.js';
import { handledPipe, partPipeGap, primCover, primBound } from './lib/elevator-gap.mjs';

const LIMIT = 0.03;
// Handled pipe against the drawn elevator (contract B1-01 and B1-08): 0.010 m, and the named gripping
// faces may overlap pipe by up to 0.002 m only while the elevator is at least 0.999 closed. Every
// other pair keeps LIMIT.
const ELEV_PIPE_LIMIT = 0.010;
const GRIP_OVERLAP = 0.002;
const CLOSED = 0.999;
const PAIR_LIMIT = { 'handled pipe | elevator': ELEV_PIPE_LIMIT };
// Clear centre lane between the tool-joint surfaces of racked stands either side of well centre (m,
// contract S7-08). The handled stand, elevator and derrickman work along x = 0 from well centre to
// the derrickman's position, so the lane is measured from x = 0 on each side.
const LANE = 1.3;
const t0 = Date.now();
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SQ2 = Math.SQRT2;
const { getElevatorPoint, tubularBottom, troughFrame, slotPos, STAND, MOUSE_Z } = RS;
const SLOTS = L.setbackXs.length * L.setbackZs.length;

/* ---------------- distance helpers ---------------- */
const _d1 = V(), _d2 = V(), _r = V();
function segSeg(p1, q1, p2, q2) {
  _d1.subVectors(q1, p1); _d2.subVectors(q2, p2); _r.subVectors(p1, p2);
  const a = _d1.dot(_d1), e = _d2.dot(_d2), f = _d2.dot(_r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) return p1.distanceTo(p2);
  if (a <= 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)); } else {
    const c = _d1.dot(_r);
    if (e <= 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else {
      const b = _d1.dot(_d2), den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const cx = p1.x + _d1.x * s - (p2.x + _d2.x * t), cy = p1.y + _d1.y * s - (p2.y + _d2.y * t), cz = p1.z + _d1.z * s - (p2.z + _d2.z * t);
  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}
function ptBox(p, b) {
  const dx = Math.max(b.min[0] - p.x, 0, p.x - b.max[0]);
  const dy = Math.max(b.min[1] - p.y, 0, p.y - b.max[1]);
  const dz = Math.max(b.min[2] - p.z, 0, p.z - b.max[2]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const _p = V();
function segBox(a, b, box) {
  let lo = 0, hi = 1;
  for (let it = 0; it < 40; it++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (ptBox(_p.lerpVectors(a, b, m1), box) < ptBox(_p.lerpVectors(a, b, m2), box)) hi = m2; else lo = m1;
  }
  return ptBox(_p.lerpVectors(a, b, (lo + hi) / 2), box);
}
function boxBox(a, b) {
  const dx = Math.max(a.min[0] - b.max[0], 0, b.min[0] - a.max[0]);
  const dy = Math.max(a.min[1] - b.max[1], 0, b.min[1] - a.max[1]);
  const dz = Math.max(a.min[2] - b.max[2], 0, b.min[2] - a.max[2]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
/** Distance from point p to a hollow vertical tube (axis x, z; bore r0; outside r1; y from y0 to y1). */
function ptTube(p, T) {
  const r = Math.hypot(p.x - T.x, p.z - T.z);
  const dr = Math.max(0, T.r0 - r, r - T.r1);
  const dy = Math.max(0, T.y0 - p.y, p.y - T.y1);
  return Math.hypot(dr, dy);
}
function segTube(a, b, T) {
  let best = Infinity;
  for (let i = 0; i <= 80; i++) best = Math.min(best, ptTube(_p.lerpVectors(a, b, i / 80), T));
  return best;
}
const seg = (a, b, r) => ({ t: 'seg', a, b, r });
/**
 * Gap from an elevator shape primitive to an obstacle part. Far away, the gap of the primitive's
 * bounding sphere; near, the least gap over a cover that holds the whole primitive surface. Both can
 * only be smaller than the true gap.
 */
function primDist(pr, O) {
  const bd = primBound(pr);
  const far = dist(seg(bd.c, bd.c, bd.r), O);
  if (!Number.isFinite(far)) return NaN;
  if (far > 0.25) return far;          // well over every limit: the sphere's gap is enough
  let best = Infinity;
  for (const c of primCover(pr)) {
    const d = dist(seg(c.a, c.b, c.r), O);
    if (!Number.isFinite(d)) return NaN;   // one bad cover piece fails the primitive (NaN < best is false)
    if (d < best) best = d;
  }
  return Math.max(best, far);
}
const box = (min, max) => ({ t: 'box', min, max });
const tube = (x, z, r0, r1, y0, y1) => ({ t: 'tube', x, z, r0, r1, y0, y1, min: [x - r1, y0, z - r1], max: [x + r1, y1, z + r1] });
const GROUP_FAR = 0.08;   // m, a group or roughneck primitive whose bounding sphere is farther than this reports the sphere's gap (a lower bound, above every limit here)
const _p2 = V(0, 0, 0), _p3 = V(0, 0, 0);
/** Gap from a capsule to an oriented box: least over the segment of the point to box distance (convex along it), less the radius. */
function segObb(A, pr) {
  const pb = (p) => {
    _p2.subVectors(p, pr.centre);
    let s2 = 0;
    for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_p2.dot(pr.axes[i])) - pr.half[i]); s2 += e * e; }
    return Math.sqrt(s2);
  };
  // golden section on the convex point to box distance along the segment (40 steps: 0.618^40 of its length)
  const G = 0.6180339887;
  let lo = 0, hi = 1, c = hi - G * (hi - lo), d = lo + G * (hi - lo);
  let fc = pb(_p3.lerpVectors(A.a, A.b, c)), fd = pb(_p3.lerpVectors(A.a, A.b, d));
  for (let it = 0; it < 40; it++) {
    if (fc < fd) { hi = d; d = c; fd = fc; c = hi - G * (hi - lo); fc = pb(_p3.lerpVectors(A.a, A.b, c)); }
    else { lo = c; c = d; fc = fd; d = lo + G * (hi - lo); fd = pb(_p3.lerpVectors(A.a, A.b, d)); }
  }
  return Math.min(fc, fd, pb(A.a), pb(A.b)) - A.r;
}
/** Bounding sphere of a roughneck primitive (cached on it). */
const rnBound = (pr) => pr._rb || (pr._rb = primBound(pr));
/** Gap from a capsule to a roughneck primitive: its bounding sphere's gap when that is past GROUP_FAR, else exact. */
function segRn(A, pr) {
  const b = rnBound(pr);
  const far = segSeg(A.a, A.b, b.c, b.c) - A.r - b.r;
  if (far > GROUP_FAR) return far;
  return pr.type === 'box' ? segObb(A, pr) : segSeg(A.a, A.b, pr.a, pr.b) - A.r - pr.r;
}
function dist(A, B) {
  if (B.t === 'group' || A.t === 'group') {
    const [G, O] = B.t === 'group' ? [B, A] : [A, B];
    // two groups: their bounding spheres first, then the larger is opened against the other whole, so
    // a near pair never covers one group's primitives once for every kid of the other
    if (O.t === 'group') {
      const far = G.c.distanceTo(O.c) - G.r - O.r;
      if (far > GROUP_FAR) return far;
      const [big, small] = G.r >= O.r ? [G, O] : [O, G];
      let best = Infinity;
      for (const k of big.kids) best = Math.min(best, dist(small, k));
      if (Number.isNaN(best)) throw new Error(`non-finite distance to ${big.name || 'roughneck'}`);
      return best;
    }
    const far = dist(seg(G.c, G.c, G.r), O);
    if (far > GROUP_FAR) return far;
    // a covered primitive (ring, arc) against a group: cover it once and measure each cover capsule
    // against the whole group (the same cover and exact capsule distances as one kid at a time)
    if (O.t === 'prim' && O.pr.type !== 'box' && O.pr.type !== 'rod') return primDist(O.pr, G);
    let best = Infinity;
    for (const k of G.kids) best = Math.min(best, dist(O, k));
    if (Number.isNaN(best)) throw new Error(`non-finite distance to ${G.name || 'roughneck'}`);
    return best;
  }
  // a capsule against a roughneck box or rod: exact, so no cover padding near a limit
  if (A.t === 'seg' && B.t === 'prim' && (B.pr.type === 'box' || B.pr.type === 'rod')) return segRn(A, B.pr);
  if (B.t === 'seg' && A.t === 'prim' && (A.pr.type === 'box' || A.pr.type === 'rod')) return segRn(B, A.pr);
  // an elevator primitive against a roughneck primitive: both bounding spheres first
  if (A.t === 'prim' && B.t === 'prim') {
    const ba = primBound(A.pr), bb = rnBound(B.pr);
    const far = ba.c.distanceTo(bb.c) - ba.r - bb.r;
    if (far > GROUP_FAR) return far;
    // cover only one of the two: the other, if a box or rod, is measured exactly against each cover
    // capsule (segRn), not through a second cover
    const exact = (pr) => pr.type === 'box' || pr.type === 'rod';
    if (exact(B.pr) && !exact(A.pr)) return primDist(A.pr, B);
    if (exact(A.pr) && !exact(B.pr)) return primDist(B.pr, A);
    if (exact(A.pr) && exact(B.pr)) return primDist(A.pr, B);
  }
  if (A.t === 'prim') return primDist(A.pr, B);
  if (B.t === 'prim') return primDist(B.pr, A);
  if (A.t === 'seg' && B.t === 'seg') return segSeg(A.a, A.b, B.a, B.b) - A.r - B.r;
  if (A.t === 'seg' && B.t === 'box') return segBox(A.a, A.b, B) - A.r;
  if (A.t === 'box' && B.t === 'seg') return segBox(B.a, B.b, A) - B.r;
  if (A.t === 'seg' && B.t === 'tube') return segTube(A.a, A.b, B) - A.r;
  if (A.t === 'box' && B.t === 'tube') return boxBox(A, B);
  return boxBox(A, B);
}

/* ---------------- fixed obstacles (mast.js, mudSystem.js, substructure.js) ---------------- */
const bayH = (L.mastTopY - L.mastBaseY) / L.mastBays;
const halfXAt = (i) => L.mastBaseHalfX + (L.mastTopHalfX - L.mastBaseHalfX) * (i / L.mastBays);
const vSide = Math.sign(L.catwalkZ0);       // V-door face sign, from the catwalk
const ring = (i) => {
  const y = L.mastBaseY + i * bayH, hx = halfXAt(i), hz = L.mastHalfZ;
  return [V(-hx, y, -hz), V(hx, y, -hz), V(hx, y, hz), V(-hx, y, hz)];
};
const FACE_V = vSide > 0 ? 2 : 0;           // ring face index on the V-door side
function mastMembers() {
  const legs = [], bracing = [], rails = [];
  const legR = 0.22 / 2 * SQ2;               // legs: 'box' beams 0.22
  for (let i = 0; i < L.mastBays; i++) {
    const b = ring(i), t = ring(i + 1);
    for (let k = 0; k < 4; k++) legs.push(seg(b[k], t[k], legR));
    const open = t[0].y <= L.mastFrontOpenTopY + 1e-6;
    const faces = [true, i >= 1, true, i >= 1];
    faces[FACE_V] = !open;
    const crown = i === L.mastBays - 1;
    const hr = crown ? 0.11 : 0.085, dr = crown ? 0.08 : 0.065;
    for (let f = 0; f < 4; f++) {
      const ringMember = !(f === FACE_V && open && t[0].y < L.mastFrontOpenTopY - 1e-6);
      if (ringMember) bracing.push(seg(t[f], t[(f + 1) % 4], hr));
      if (faces[f]) {
        const j = (f + 1) % 4;
        bracing.push(seg(b[f], t[j], dr), seg(b[j], t[f], dr));
        const my = b[0].y + bayH / 2, hx = (halfXAt(i) + halfXAt(i + 1)) / 2, hz = L.mastHalfZ;
        const m = [V(-hx, my, -hz), V(hx, my, -hz), V(hx, my, hz), V(-hx, my, hz)];
        bracing.push(seg(m[f], m[j], 0.05));
      }
    }
  }
  const r0 = ring(0);
  for (let i = 0; i < 4; i++) bracing.push(seg(r0[i], r0[(i + 1) % 4], 0.12));
  for (const n of r0) legs.push(box([n.x - 0.375, n.y, n.z - 0.375], [n.x + 0.375, n.y + 0.6, n.z + 0.375]));
  for (const sx of [-1, 1]) {
    rails.push(seg(V(sx * L.guideRailX, L.mastBaseY + 1, L.guideRailZ), V(sx * L.guideRailX, L.crownUndersideY - 0.3, L.guideRailZ), 0.08 / 2 * SQ2));
    for (let i = 1; i < L.mastBays; i++) {
      const y = ring(i)[0].y;
      rails.push(seg(V(sx * L.guideRailX, y, L.guideRailZ - vSide * 0.08), V(sx * L.guideRailX, y, -vSide * L.mastHalfZ), 0.05 / 2 * SQ2));   // brackets to the face opposite the V-door
    }
  }
  return { legs, bracing, rails };
}
function boardParts() {
  const B = fingerboardGeometry();
  const fingers = [...B.fingers, ...B.latches].map(([a, b]) => box(a, b));   // box-section fingers and their latches
  const board = B.beams.map(([a, b, r]) => seg(V(...a), V(...b), r));
  for (const bx of B.boxes) board.push(box(bx[0], bx[1]));
  return { fingers, board };
}
function standpipeParts() {
  const x = L.standpipeX, z = L.standpipeZ, parts = [];
  parts.push(seg(V(x, L.floorY, z), V(x, L.standpipeTopY, z), 0.12));
  for (const [a, b, r] of gooseneckElbow()) parts.push(seg(V(...a), V(...b), r));   // steel gooseneck elbow (src/structure.js)
  parts.push(box([x - 0.3, L.floorY, z - 0.25], [x + 0.58, L.floorY + 1.4, z + 0.25]));   // manifold and valve wheels
  for (const c of standpipeClamps()) parts.push(seg(V(...c[0]), V(...c[1]), 0.05 / 2 * SQ2));
  return parts;
}
const MAST = mastMembers();
const BOARD = boardParts();
const STANDPIPE = standpipeParts();
const [mhx, mhy, mhz] = L.mousehole;
// substructure.js: scabbard r 0.2 and collar r 0.24 up to mouseholeCollarTop; bore r 0.15 (the drawn
// liner below the floor). A pipe run down the bore is inside the hole, so the tube is hollow.
const SCABBARD = tube(mhx, mhz, 0.15, 0.24, mhy - 1.0, mhy + L.mouseholeCollarTop);
const DERRICKMAN = [seg(V(...L.derrickmanPos).setY(L.monkeyBoardY + 0.3), V(...L.derrickmanPos).setY(L.monkeyBoardY + 1.8), 0.3)];
const TJ = L.toolJointOD / 2;

/* ---------------- moving parts for a state ---------------- */
const swingAngle = Math.atan2(MOUSE_Z, L.roughneckWorkX);
const mouseReach = Math.hypot(MOUSE_Z, L.roughneckWorkX);
const E = V();
const hoseCurve = new THREE.CubicBezierCurve3(V(), V(), V(), V());
const HOSE_A = V(L.standpipeX + L.standpipeGooseneck[0], L.standpipeTopY + L.standpipeGooseneck[1], L.standpipeZ + L.standpipeGooseneck[2]);
function hoseSegs(q) {
  const b = V(L.hoseInlet[0], q + L.hoseInlet[1], L.hoseInlet[2]);
  const a = HOSE_A;
  const { v1, v2 } = hoseSag(a, b, L.rotaryHoseLength, L.rotaryHoseMinSag);   // the view's sag rule (src/hoseSag.js)
  hoseCurve.v0.copy(a); hoseCurve.v3.copy(b);
  hoseCurve.v1.set(...v1);
  hoseCurve.v2.set(...v2);
  const pts = hoseCurve.getPoints(48);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) out.push(seg(pts[i], pts[i + 1], 0.1));
  // end fittings: fixed at the gooseneck, and at the top drive moving with the hoist (src/structure.js)
  for (const p of HOSE_FIXED_FIT) out.push(p);
  for (const p of inletFittingSegs(q)) out.push(p);
  return out;
}
const fitSegs = (f, dy = 0) => [...f.steel, ...f.cable].map(([a, b, r]) => seg(V(a[0], a[1] + dy, a[2]), V(b[0], b[1] + dy, b[2]), r));
const HOSE_FIXED_FIT = fitSegs(hoseFixedEndFittings());
const INLET_MOUNT = topDriveInletMount();
// the inlet fittings plus the steel gooseneck pipe and lug bracket that hold them on the top drive
const INLET_FIT = (() => { const f = hoseInletFittings(); return { steel: [...f.steel, ...INLET_MOUNT.pipe, ...INLET_MOUNT.bracket], cable: f.cable }; })();
/** Top drive end fittings of the rotary hose at hoist position q (local to the quill datum, so they move with q). */
const inletFittingSegs = (q) => fitSegs(INLET_FIT, q);
// the iron roughneck from the shared shape: a two level bound (whole machine, then each part) over
// its primitives, so far ticks cost one sphere test. Parts that close round the pipe are kept apart.
const RN_GRIPPING = new Set(['jaw', 'die', 'spinner', 'roller', 'mark']);
let rnLast = null;
function sphereOf(items) {
  const c = items.reduce((a, b) => a.add(b.c), V(0, 0, 0)).divideScalar(items.length);
  return { c, r: Math.max(...items.map((b) => b.c.distanceTo(c) + b.r)) };
}
function roughneckParts(s) {
  const key = [s.roughneck, s.roughneckSwing || 0, s.roughneckGrip, s.roughneckSpin].join('|');
  if (rnLast && rnLast.key === key) return rnLast.v;
  const shape = roughneckShape(s);
  const groups = { grip: [], rest: [] };
  for (const part of shape.parts) {
    const kids = part.prims.map((pr) => ({ t: 'prim', pr, part: part.name }));
    const sp = sphereOf(part.prims.map((pr) => primBound(pr)));
    groups[RN_GRIPPING.has(part.kind) ? 'grip' : 'rest'].push({ t: 'group', c: sp.c, r: sp.r, kids, name: part.name });
  }
  const top = (kids) => { const sp = sphereOf(kids); return { t: 'group', c: sp.c, r: sp.r, kids }; };
  const v = { all: [top([...groups.grip, ...groups.rest])], rest: [top(groups.rest)] };
  rnLast = { key, v };
  return v;
}
// elevator door and link tilt hydraulics from the shared shape (src/sim/hydraulicsShape.js), one bound
// group per part, measured as a mover against every obstacle at LIMIT
function hydraulicsParts(s) {
  return hydraulicsShape(s).parts.map((part) => {
    // a round bar is measured as its capsule (which holds it, so a lower bound), a box through its cover
    const kids = part.prims.map((pr) => (pr.type === 'rod' ? seg(pr.a, pr.b, pr.r) : { t: 'prim', pr, part: part.name }));
    const sp = sphereOf(part.prims.map((pr) => primBound(pr)));
    return { t: 'group', c: sp.c, r: sp.r, kids, name: part.name, tool: part.tool };
  });
}
function troughParts(s) {
  const f = troughFrame(s.catwalk);
  const a = f.T.clone().addScaledVector(f.n, 0.2);
  return [seg(a, a.clone().addScaledVector(f.u, L.troughLength), 0.5)];
}
function topDriveParts(q) {
  const gz = L.guideRailZ;
  return [
    box([-0.9, q - 0.5, -1.2], [0.9, q + L.blockTopLocal, 1.05]),
    box([-L.guideRailX - 0.21, q + 1.55, Math.min(gz - 0.06, gz + 0.39)], [L.guideRailX + 0.21, q + 4.35, Math.max(gz - 0.06, gz + 0.39)]),
    ...inletFittingSegs(q),             // the hose end fittings that ride on the top drive
  ];
}
// links and elevator from the shared shape (src/sim/elevatorShape.js), the same function the view
// draws from: each link is a beam of LINK_RADIUS between linkEnds(s), and each elevator primitive is
// measured through a cover of spheres and capsules that holds its whole surface (scripts/lib/elevator-gap.mjs)
function linkParts(s, shape) {
  return linkEnds(s, shape.frame).map(({ top, bottom }) => seg(top, bottom, LINK_RADIUS));
}
function elevatorParts(shape) {
  const out = [];
  for (const part of shape.parts) for (const pr of part.prims) out.push({ t: 'prim', pr, part: part.name });
  // the whole elevator under one bound sphere: an obstacle farther than GROUP_FAR from it costs one
  // test; nearer, every primitive is measured as before
  const sp = sphereOf(out.map((k) => primBound(k.pr)));
  return [{ t: 'group', c: sp.c, r: sp.r, kids: out, name: 'elevator' }];
}
const _b = V();
const pipeOf = (t) => seg(t.top.clone(), tubularBottom(t, _b).clone(), TJ);

/* ---------------- measurement ---------------- */
const MOVERS = ['handled pipe', 'links', 'elevator', 'top drive'];
const OBST = ['racked stands', 'fingerboard', 'racking board', 'mast legs', 'mast bracing', 'guide rails', 'standpipe', 'rotary hose', 'catwalk trough', 'iron roughneck', 'derrickman', 'mousehole scabbard and collar', 'joint in the mousehole'];
function makeRec(name) { return { name, pairs: {}, ticks: 0, fails: [], lane: Infinity, laneTicks: 0, laneFails: [] }; }
// a distance that is not a finite number (NaN from a degenerate segment, or Infinity) fails the run:
// Math.min keeps a NaN once it is in, and d < lim is false for NaN, so it is counted here instead
function nonFinite(rec, k, d, label, q) {
  rec.nonFinite = (rec.nonFinite || 0) + 1;
  if (rec.fails.length < 20) rec.fails.push(`non-finite distance (${d}) ${k} at q ${fmt(q, 2)} "${label}"`);
}
function note(rec, mover, obst, d, label, q) {
  const k = `${mover} | ${obst}`;
  if (!Number.isFinite(d)) { nonFinite(rec, k, d, label, q); return; }
  const p = rec.pairs[k];
  if (!p || d < p.d) rec.pairs[k] = { d, label, q };
  const lim = PAIR_LIMIT[k] ?? LIMIT;
  if (d < lim && rec.fails.length < 20) rec.fails.push(`${fmt(d)} m ${k} (limit ${lim}) at q ${fmt(q, 2)} "${label}"`);
}
function measure(rec, s, label) {
  rec.ticks++;
  const racked = [];
  for (let i = 0; i < SLOTS; i++) {
    if (!s.setback[i] || (s.stand && s.stand.slot === i)) continue;
    const p = slotPos(i);
    racked.push(seg(V(p.x, L.setbackY, p.z), V(p.x, L.setbackY + STAND, p.z), TJ));
  }
  // clear lane, measured on the racked stands this tick: twice the smallest surface distance of a
  // racked stand from x = 0 (a stand across x = 0 leaves no lane), for stands between well centre and
  // the derrickman's position in z
  const laneZ = [Math.min(0, L.derrickmanPos[2]), Math.max(0, L.derrickmanPos[2])];
  let half = Infinity;
  for (const r of racked) {
    const z0 = Math.min(r.a.z, r.b.z) - r.r, z1 = Math.max(r.a.z, r.b.z) + r.r;
    if (z1 < laneZ[0] || z0 > laneZ[1]) continue;
    const x0 = Math.min(r.a.x, r.b.x), x1 = Math.max(r.a.x, r.b.x);
    const gap = x0 <= 0 && x1 >= 0 ? 0 : Math.min(Math.abs(x0), Math.abs(x1));
    half = Math.min(half, Math.max(0, gap - r.r));
  }
  if (half < Infinity) {
    rec.laneTicks++;
    const lane = 2 * half;
    if (!Number.isFinite(lane)) { nonFinite(rec, 'clear lane', lane, label, s.q); return; }
    if (lane < rec.lane) rec.lane = lane;
    if (lane < LANE - 1e-9 && rec.laneFails.length < 20) rec.laneFails.push(`clear lane ${fmt(lane)} m < ${LANE} m between racked stands at q ${fmt(s.q, 2)} "${label}"`);
  }
  const inMouse = s.build && s.build.attach === 'mousehole' ? s.build : null;
  const mouseJoint = inMouse ? [seg(V(mhx, mhy + L.mouseholeCollarTop, mhz), inMouse.top.clone(), TJ)] : [];
  const hose = hoseSegs(s.q);
  const jawsOn = s.roughneckGrip > 0;   // jaws closing, closed or opening round the joint
  const rn = roughneckParts(s);
  const obst = {
    'racked stands': racked, fingerboard: BOARD.fingers, 'racking board': BOARD.board, 'mast legs': MAST.legs, 'mast bracing': MAST.bracing,
    'guide rails': MAST.rails, standpipe: STANDPIPE, 'rotary hose': hose, 'catwalk trough': troughParts(s),
    'iron roughneck': rn.all, derrickman: DERRICKMAN, 'mousehole scabbard and collar': [SCABBARD], 'joint in the mousehole': mouseJoint,
  };
  getElevatorPoint(s, E);
  const elevOverMouse = Math.hypot(E.x - mhx, E.z - mhz) < 0.05;
  const shape = elevatorShape(s);
  const hyd = hydraulicsParts(s);
  // each tool's hydraulics under one bound sphere (both sides), so a far obstacle costs one test
  const hydTop = (tool) => { const kids = hyd.filter((g) => g.tool === tool); const sp = sphereOf(kids); return [{ t: 'group', c: sp.c, r: sp.r, kids, name: `${tool} hydraulics` }]; };
  const movers = { links: linkParts(s, shape), elevator: elevatorParts(shape), 'top drive': topDriveParts(s.q), 'door hydraulics': hydTop('doors'), 'tilt hydraulics': hydTop('tilt') };
  // handled pipe against the drawn elevator, pipe as makeTubular draws it (contract inputs.pipe),
  // including the string above the rotary table
  {
    const pieces = handledPipe(s, L.rotaryTopY);
    if (pieces.length) {
      const closed = s.elevator >= CLOSED;
      let best = Infinity;
      for (const part of shape.parts) {
        const { gap } = partPipeGap(part, pieces);
        if (!Number.isFinite(gap)) { rec.fails.push(`non-finite distance handled pipe | elevator ${part.name} at "${label}"`); continue; }
        if (part.kind === 'grip' && closed) {
          if (gap < -GRIP_OVERLAP - 1e-9 && rec.fails.length < 20) rec.fails.push(`${fmt(gap)} m handled pipe | elevator ${part.name} overlaps by more than ${GRIP_OVERLAP} at q ${fmt(s.q, 2)} "${label}"`);
          continue;                                                                          // gripping faces, closed
        }
        best = Math.min(best, gap);
      }
      if (best < Infinity || Number.isNaN(best)) note(rec, 'handled pipe', 'elevator', best, label, s.q);
    }
  }
  const pipes = [];
  for (const key of ['stand', 'single', 'build']) {
    const t = s[key];
    if (!t || t === inMouse) continue;
    pipes.push({ key, t, part: pipeOf(t) });
  }
  for (const [mn, parts, pkey] of [...pipes.map((p) => ['handled pipe', [p.part], p.key]), ...Object.entries(movers).map(([k, v]) => [k, v, null])]) {
    for (const on of OBST) {
      // the roughneck parts that close round the pipe, against handled pipe, only while the jaws are on it
      const oparts = mn === 'handled pipe' && on === 'iron roughneck' && jawsOn ? rn.rest : obst[on];
      if (!oparts.length) continue;
      // inputs.clearance exemptions, and only these
      if (mn === 'handled pipe' && on === 'catwalk trough' && pkey === 'single') continue;   // a joint with the catwalk trough and skate
      if (mn === 'top drive' && on === 'guide rails') continue;                              // guide dolly on the rails
      if (mn === 'top drive' && on === 'rotary hose') continue;                              // the hose on its own end fitting
      if (mn === 'elevator' && on === 'joint in the mousehole' && elevOverMouse) continue;   // elevator closed round that joint
      if (mn === 'door hydraulics' && on === 'joint in the mousehole' && elevOverMouse) continue;   // on the elevator closed round that joint (the hydraulics check keeps them clear of handled pipe)
      let best = Infinity;
      for (const m of parts) {
        for (const o of oparts) {
          if (mn === 'handled pipe' && on === 'joint in the mousehole') {
            const pin = m.b;
            if (Math.hypot(pin.x - mhx, pin.z - mhz) < 0.05) continue;                        // pin stabbed into that box
          }
          best = Math.min(best, dist(m, o));
        }
      }
      if (best < Infinity || Number.isNaN(best)) note(rec, mn, on, best, label, s.q);
    }
  }
  // the gooseneck elbow and the rotary hose end fittings (fix round 1): every mover against them, and
  // the top drive end fittings (they ride on the hoist) against the mast, stands and fingerboard. They
  // are already inside 'standpipe', 'rotary hose' and 'top drive' above; this line reports them alone.
  const fit = inletFittingSegs(s.q);
  const fixedNew = [...GOOSENECK, ...HOSE_FIXED_FIT];
  for (const [mn, parts] of [...pipes.map((p) => ['handled pipe', [p.part]]), ['links', movers.links], ['elevator', movers.elevator]]) {
    for (const [on, oparts] of [['gooseneck and fixed hose fittings', fixedNew], ['top drive hose fittings', fit]]) {
      let best = Infinity;
      for (const m of parts) for (const o of oparts) best = Math.min(best, dist(m, o));
      noteNew(`${mn} | ${on}`, best, label, s.q);
    }
  }
  for (const on of ['mast legs', 'mast bracing', 'racked stands', 'fingerboard', 'racking board', 'guide rails']) {
    let best = Infinity;
    for (const m of fit) for (const o of obst[on]) best = Math.min(best, dist(m, o));
    if (best < Infinity) noteNew(`top drive hose fittings | ${on}`, best, label, s.q);
  }
}
const GOOSENECK = gooseneckElbow().map(([a, b, r]) => seg(V(...a), V(...b), r));
const NEW_PARTS = {};
let NEW_NONFINITE = 0, NEW_NONFINITE_AT = '';
function noteNew(k, d, label, q) {
  if (d === Infinity) return;   // nothing of that kind this tick
  if (!Number.isFinite(d)) { NEW_NONFINITE++; if (!NEW_NONFINITE_AT) NEW_NONFINITE_AT = `${k} at q ${fmt(q, 2)} "${label}"`; return; }
  if (!NEW_PARTS[k] || d < NEW_PARTS[k].d) NEW_PARTS[k] = { d, label, q };
}
/* ---------------- runs (contract S7-08 run list) ---------------- */
const recs = [];
// L3: each run proves it reached its end state, so a run that stops early cannot pass on the ticks
// it did measure. end(rig) returns [ok, text].
const offBottom = (s) => s.holeDepth - s.bitDepth;
const setbackOf = (s) => `${s.setback.filter(Boolean).length}/${s.setback.length}`;
function measured(name, rig, opts, end) {
  const rec = makeRec(name);
  run(rig, { ...opts, onTick: (r, g) => measure(rec, g.state, r.label) });
  const [ok, text] = end(rig);
  rec.end = { ok: !!ok, text };
  rec.state = { setback: rig.state.setback.slice(), standsRacked: rig.state.standsRacked, standsBuilt: rig.state.standsBuilt, connections: rig.state.connections };
  recs.push(rec);
  return rec;
}
// 1. drilling until the setback is empty
{
  const rig = makeRig();
  rig.setMode('drilling');
  measured('Drilling until the setback is empty', rig, { maxTime: 6000 }, (g) => [g.state.setback.every((x) => !x) && !g.busy, `setback ${setbackOf(g.state)}, connections ${g.state.connections}, busy ${g.busy}`]);
  // 2. trip out until full, from that state: the setback refills with what was drilled
  const tripRig = makeRig();
  tripRig.setMode('hoisting');
  measured('Trip out from reset until the setback is full', tripRig, { maxTime: 4000 }, (g) => [/Setback full/.test(g.state.halt || '') && g.state.setback.every(Boolean), `halt "${(g.state.halt || 'none').slice(0, 40)}", setback ${setbackOf(g.state)}`]);
  // 6. the S7-04 trip in back to bottom
  tripRig.setMode('tripIn');
  measured('Trip in back to bottom (S7-04)', tripRig, { maxTime: 4000 }, (g) => [!g.busy && g.state.connected && offBottom(g.state) <= 0.6, `busy ${g.busy}, connected ${g.state.connected}, off bottom ${fmt(offBottom(g.state), 2)} m`]);
}
// 3. build stands until full from the start state (trip out stopped after 8 racked)
{
  const rig = makeRig();
  const r0 = rig.state.standsRacked;
  rig.setMode('hoisting');
  run(rig, { maxTime: 4000, until: (r, g) => { if (r.racked - r0 >= 8 && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  rig.setMode('pipe');
  measured('Build stands until the setback is full', rig, { maxTime: 3000 }, (g) => [g.state.setback.every(Boolean) && !g.busy && g.state.standsBuilt >= 1, `setback ${setbackOf(g.state)}, built ${g.state.standsBuilt}, busy ${g.busy}`]);
}
// 4. the 12 panel-route switches of the layout study's probe: drilling to trip out or build stands
{
  const rec = makeRec('Panel-route switches out of Drilling (12)');
  let handled = 0;
  for (const next of ['hoisting', 'pipe']) {
    for (const tSwitch of [20, 45, 75, 120, 160, 210]) {
      const rig = makeRig();
      rig.setMode('drilling');
      run(rig, { maxTime: tSwitch, stopWhenIdle: false, onTick: (r, g) => measure(rec, g.state, r.label) });
      rig.setMode(next);
      const c0 = rig.state.standsRacked + rig.state.standsBuilt;
      run(rig, { maxTime: 1200, until: (r, g) => g.refusal || r.racked + r.built - c0 >= 2, onTick: (r, g) => measure(rec, g.state, `${next} after ${tSwitch} s: ${r.label}`) });
      if (rig.refusal || rig.state.standsRacked + rig.state.standsBuilt - c0 >= 2) handled++;
    }
  }
  rec.end = { ok: handled === 12, text: `${handled}/12 switches handled 2 stands or were refused` };
  recs.push(rec);
}
// 5. Live drilling and tripping from the simulated feed
for (const [program, stop] of [['drilling', (f) => f.state.connections >= 4], ['trip', (f) => f.state.standsRacked >= 4]]) {
  const rec = makeRec(`Live ${program} from the simulated feed`);
  const feed = new RigFeed({ program, seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  let now = 0, next = 0;
  for (let i = 0; i < 1500 * 30; i++) {
    feed.step(DT); now += DT * 1000;
    if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
    rig.update(DT, now);
    measure(rec, rig.state, rig.state.label);
    if (stop(feed)) break;
  }
  rec.end = { ok: stop(feed), text: `feed connections ${feed.state.connections}, racked ${feed.state.standsRacked} (needs ${program === 'drilling' ? '4 connections' : '4 racked'})` };
  rec.state = { setback: rig.state.setback.slice(), standsRacked: rig.state.standsRacked, standsBuilt: rig.state.standsBuilt, connections: rig.state.connections };
  recs.push(rec);
}

/* ---------------- report ---------------- */
let failed = 0;
const lines = [];
const needPairs = ['handled pipe | elevator', 'handled pipe | racked stands', 'handled pipe | fingerboard', 'links | rotary hose', 'elevator | mousehole scabbard and collar', 'links | mast bracing'];
for (const rec of recs) {
  const entries = Object.entries(rec.pairs).sort((a, b) => a[1].d - b[1].d);
  const missing = rec.name.startsWith('Live') || rec.name.startsWith('Trip in') ? [] : needPairs.filter((k) => !(k in rec.pairs));
  if (rec.laneTicks === 0) missing.push('clear lane (no racked stand measured)');
  const ok = rec.ticks > 100 && rec.fails.length === 0 && !rec.nonFinite && rec.laneFails.length === 0 && missing.length === 0 && !!rec.end && rec.end.ok;
  if (!ok) failed++;
  lines.push(`${ok ? 'PASS' : 'FAIL'}  S7-08 ${rec.name}: ${rec.ticks} ticks, closest ${entries.length ? `${fmt(entries[0][1].d)} m ${entries[0][0]} ("${entries[0][1].label}")` : 'nothing measured'}`);
  lines.push(`      clear lane between racked stands: narrowest ${fmt(rec.lane)} m over ${rec.laneTicks} ticks (at least ${LANE} m)`);
  if (rec.state) lines.push(`      setback ${rec.state.setback.filter(Boolean).length}/${SLOTS}, racked ${rec.state.standsRacked}, built ${rec.state.standsBuilt}, connections ${rec.state.connections}`);
  lines.push(`      end state: ${rec.end ? `${rec.end.ok ? 'reached' : 'NOT reached'}, ${rec.end.text}` : 'not checked (fails)'}`);
  if (rec.nonFinite) lines.push(`      ${rec.nonFinite} non-finite distances`);
  for (const f of rec.fails.slice(0, 6)) lines.push(`      below ${LIMIT}: ${f}`);
  for (const f of rec.laneFails.slice(0, 3)) lines.push(`      ${f}`);
  if (missing.length) lines.push(`      pairs never measured: ${missing.join(', ')}`);
  for (const [k, v] of entries.slice(0, 8)) lines.push(`        ${fmt(v.d).padStart(7)} m  ${k}`);
}
console.log(lines.join('\n'));
// gooseneck elbow and hose end fittings, over every run
const newEntries = Object.entries(NEW_PARTS).sort((a, b) => a[1].d - b[1].d);
const newOk = newEntries.length > 0 && newEntries[0][1].d >= LIMIT && NEW_NONFINITE === 0;
if (!newOk) failed++;
console.log(`${newOk ? 'PASS' : 'FAIL'}  S7-08 gooseneck elbow and rotary hose end fittings, all runs: closest ${newEntries.length ? `${fmt(newEntries[0][1].d)} m ${newEntries[0][0]} at q ${fmt(newEntries[0][1].q, 2)} ("${newEntries[0][1].label}")` : 'nothing measured'}`);
for (const [k, v] of newEntries.slice(0, 8)) console.log(`        ${fmt(v.d).padStart(7)} m  ${k}`);
if (NEW_NONFINITE) console.log(`      ${NEW_NONFINITE} non-finite distances, first ${NEW_NONFINITE_AT}`);
console.log(`\n${recs.length + 1 - failed}/${recs.length + 1} clearance results passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(recs.map((r) => ({ name: r.name, ticks: r.ticks, lane: +r.lane.toFixed(4), pairs: Object.fromEntries(Object.entries(r.pairs).map(([k, v]) => [k, +v.d.toFixed(4)])) })), null, 1));
process.exit(failed ? 1 : 0);
