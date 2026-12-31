import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { elevatorFrame, elevatorShape, linkEnds, doorLocal, LINK_RADIUS } from './elevatorShape.js';

/**
 * Elevator door and link tilt hydraulics as plain primitives (the types of src/sim/slipsShape.js: box,
 * rod), in world space. Pure: no meshes, no browser APIs. Every barrel and rod keeps its length; each
 * cylinder end sits on a pin centred on a point of the drawn part it joins, so the checks read the
 * pins from the primitives (joint 'pin') and the hose ends from fittings (joint 'fitting').
 *
 * Door cylinders: one each side on top of the elevator, on the hinge side. The barrel foot is pinned
 * on a block over the body back rib, the rod end on a pedestal bracket on the door, so the rod draws in
 * as the door opens (s.elevator 1 latched, 0 open). A hose runs from a fitting on the body back rib to
 * a port on each barrel, which swings with the door.
 *
 * Link tilt cylinders: one each side, its foot pinned on a bracket hung below and outboard of the pipe
 * handler's link ear (it turns with s.handlerYaw), its rod end on a stub pin of a clamp round the link,
 * so the rod moves as the links tilt (s.linkTilt). A hose runs from a fitting on the bracket to a port
 * on the barrel.
 *
 * Returns { parts, cylinders }. Parts: { name, kind, group, tool, prims }, kind one of 'barrel',
 * 'rod', 'mount' (foot block or plate), 'bracket' (door pedestal or link clamp), 'hose'. Groups move as
 * one. Cylinders: { name, tool: 'doors' | 'tilt', barrel, rod, foot, end, drives } with drives the
 * name of the drawn part whose motion moves the rod (a door, or the link the clamp is on).
 */
export const HYDRAULICS_REQUIRED = { doors: ['barrel', 'rod', 'mount', 'bracket', 'hose'], tilt: ['barrel', 'rod', 'mount', 'bracket', 'hose'] };
const D = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rod = (a, b, r, x = {}) => ({ type: 'rod', a, b, r, ...x });
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const HD = L.hydraulicsDetail;
/** Door and body top above the seat point: the top of the forged section (elevatorBodyProfile). */
const BODY_TOP = Math.max(...L.elevatorBodyProfile.map((q) => q[1]));

/** A cylinder from foot pin F to rod end pin P: barrel from F along FP, rod from P back along PF. */
function cylinder(F, P, c) {
  const ax = V().subVectors(P, F).normalize();
  return {
    barrel: rod(F.clone(), F.clone().addScaledVector(ax, c.barrelLen), c.barrelR),
    gland: rod(F.clone().addScaledVector(ax, c.barrelLen - HD.glandLen), F.clone().addScaledVector(ax, c.barrelLen), c.barrelR + HD.glandPad),
    rod: rod(P.clone().addScaledVector(ax, -c.rodLen), P.clone(), c.rodR),
    ax,
  };
}
/** A short pin through point p along unit n, half length h, radius r (joint 'pin'). */
const pinAt = (p, n, h, r) => rod(p.clone().addScaledVector(n, -h), p.clone().addScaledVector(n, h), r, { joint: 'pin' });
/** End eye of a cylinder: a short bar round its pin. */
const eyeAt = (p, n, h, r) => rod(p.clone().addScaledVector(n, -h), p.clone().addScaledVector(n, h), r);
/** A hose: cubic curve from h0 to h1 with handle offsets d0 and d1, HD.hoseSegs rods. */
function hose(h0, h1, d0, d1, r) {
  const cv = new THREE.CubicBezierCurve3(h0, h0.clone().add(d0), h1.clone().add(d1), h1), qs = cv.getPoints(HD.hoseSegs);
  return qs.slice(1).map((b, i) => rod(qs[i], b, r));
}
const box = (c, axes, half, x = {}) => ({ type: 'box', centre: c, axes: axes.map((a) => a.clone()), half, ...x });

/** Unit vector nearest n that is square to the unit axis ax. */
const square = (n, ax) => n.clone().addScaledVector(ax, -n.dot(ax)).normalize();
/** Neck block between a rod and its eye. It goes first: a group's frame comes from its first primitive,
 *  and a rod's frame does not hold its turn about its own axis. */
function neck(p, ax, n, r) {
  const a = square(n, ax);
  return box(p.clone().addScaledVector(ax, -r), [ax, a, V().crossVectors(ax, a)], [r * HD.neck[0], r * HD.neck[1], r * HD.neck[1]]);
}

export function hydraulicsShape(s) {
  const parts = [], cylinders = [];
  const add = (name, kind, group, tool, prims, x = {}) => parts.push({ name, kind, group, tool, prims, ...x });

  /* ---- elevator doors ---- */
  const dc = L.elevatorDoorCyl, f = elevatorFrame(s), R = L.elevatorRingRadius;
  const th = (1 - clamp01(s.elevator)) * L.elevatorDoorSwing;
  const loc = (x, y, z) => f.o.clone().addScaledVector(f.x, x).addScaledVector(f.y, y).addScaledVector(f.z, z);
  for (const sx of [-1, 1]) {
    const S = sx < 0 ? 'Left' : 'Right';
    // a point on the door: radius rr from the door circle centre, angle a from the hinge toward the latch
    const d = doorLocal(sx, th);
    const onDoor = (rr, a, y) => loc(d.cx + rr * (Math.cos(a) * d.u[0] + Math.sin(a) * d.v[0]), y, d.cz + rr * (Math.cos(a) * d.u[1] + Math.sin(a) * d.v[1]));
    const onBody = (rr, deg, y) => loc(sx * rr * Math.cos(deg * D), y, -rr * Math.sin(deg * D));
    const F = onBody(dc.foot[0], dc.foot[1], dc.y), P = onDoor(dc.rodEnd[0], dc.rodEnd[1] * D, dc.y);
    const c = cylinder(F, P, dc);
    const top = BODY_TOP;
    const n = f.y;      // pins stand up the bore
    // foot: a block standing on the body back rib, a pin through it and the barrel eye on the pin
    add(`doorFoot${S}`, 'mount', 'body', 'doors', [
      box(onBody(dc.foot[0], dc.foot[1], (top + dc.y - dc.eyeR) / 2 - dc.footSink), [f.x, f.y, f.z], [dc.lug, (dc.y - dc.eyeR - top) / 2 + dc.footReach, dc.lug]),
      box(F.clone().addScaledVector(n, -dc.eyeR - dc.plateT), [f.x, f.y, f.z], [dc.lug + dc.plateOver, dc.plateT, dc.lug + dc.plateOver]),
      pinAt(F, n, dc.eyeR + dc.pinOver, dc.pinR),
    ]);
    // door bracket: a pedestal standing on the door top straight under the rod end pin (the pin sits
    // over the door section), a cap plate under the rod eye, and the pin. Boxes on the door's own axes.
    const du = V(d.u[0], 0, d.u[1]), dux = f.x.clone().multiplyScalar(du.x).addScaledVector(f.z, du.z).normalize(), duz = V().crossVectors(dux, n);
    const pedH = (dc.y - dc.eyeR - top) / 2;
    add(`doorBracket${S}`, 'bracket', `door${S}`, 'doors', [
      box(P.clone().addScaledVector(n, -dc.eyeR - pedH), [dux, n, duz], [dc.lug, pedH + dc.pedSink, dc.lug]),
      box(P.clone().addScaledVector(n, -dc.eyeR - dc.capT), [dux, n, duz], [dc.lug + dc.capOver, dc.capT, dc.lug + dc.capOver]),
      pinAt(P, n, dc.eyeR + dc.pinOver, dc.pinR),
    ]);
    add(`doorBarrel${S}`, 'barrel', `doorBarrel${S}`, 'doors', [
      box(F.clone().addScaledVector(c.ax, dc.portAlong).addScaledVector(n, dc.barrelR + dc.portUp), [c.ax, n, V().crossVectors(c.ax, n)], [...dc.portHalf], { joint: 'fitting' }),   // port
      c.barrel, c.gland, eyeAt(F, n, dc.eyeR * dc.eyeHalf, dc.eyeR)]);
    add(`doorRod${S}`, 'rod', `doorRod${S}`, 'doors', [neck(P, c.ax, n, dc.eyeR), c.rod, eyeAt(P, n, dc.eyeR * dc.eyeHalf, dc.eyeR * HD.rodEyeShare)]);
    cylinders.push({ name: `door${S}`, tool: 'doors', barrel: `doorBarrel${S}`, rod: `doorRod${S}`, foot: `doorFoot${S}`, end: `doorBracket${S}`, drives: `door${S}` });
    // hose: from a fitting on the body back rib over to the port on the barrel
    const h0 = onBody(dc.hoseFit[0], dc.hoseFit[1], top + dc.hoseFitUp), h1 = F.clone().addScaledVector(c.ax, dc.portAlong).addScaledVector(n, dc.barrelR + dc.portUp);   // on the fitting and port centres
    add(`doorHoseFit${S}`, 'mount', 'body', 'doors', [box(onBody(dc.hoseFit[0], dc.hoseFit[1], top + dc.hoseFitUp), [f.x, f.y, f.z], [...dc.hoseFitHalf], { joint: 'fitting' })]);
    add(`doorHose${S}`, 'hose', 'hose', 'doors', hose(h0, h1, n.clone().multiplyScalar(dc.hoseLoop[0]), n.clone().multiplyScalar(dc.hoseLoop[1]), dc.hoseR));
  }

  /* ---- link tilt ---- */
  const tc = L.linkTiltCyl, yaw = s.handlerYaw || 0;
  const hx = V(1, 0, 0).applyAxisAngle(V(0, 1, 0), yaw), hz = V(0, 0, 1).applyAxisAngle(V(0, 1, 0), yaw), Y = V(0, 1, 0);
  const ends = linkEnds(s, f);
  for (const e of ends) {
    const S = e.sx < 0 ? 'Left' : 'Right';
    const out = hx.clone().multiplyScalar(e.sx);   // outboard along the ear axis
    const ear = e.topEye;                           // pipe handler link ear pin centre
    const F = ear.clone().addScaledVector(out, tc.foot[0]).addScaledVector(Y, tc.foot[1]);
    const ld = V().subVectors(e.bottom, e.top).normalize();
    const C = e.top.clone().addScaledVector(ld, tc.along);             // clamp centre on the link axis
    // every axis is tied to the part it rides, so each rigid group keeps its shape: the stub leaves the
    // clamp square to the link (its outboard direction), the foot pin runs along the ear axis
    const so = square(out, ld), sw = V().crossVectors(ld, so);
    const P = C.clone().addScaledVector(so, tc.stub);                  // rod end pin on the stub, outboard of the link
    const c = cylinder(F, P, tc);
    const side = square(out, c.ax), cw = V().crossVectors(c.ax, side);   // barrel and rod frame: eye axis is side
    // foot: two cheeks either side of the barrel eye along the ear axis, a pin through them, and a
    // hanger plate from the cheeks up to the pipe handler ring under the link ear, with a hose fitting
    const fw = V().crossVectors(out, Y), cx = tc.eyeR * tc.eyeHalf + tc.cheekGap, hang = -tc.foot[1] - tc.hangerTop;
    add(`tiltFoot${S}`, 'mount', 'handler', 'tilt', [
      box(F.clone().addScaledVector(out, -cx - tc.plateIn).addScaledVector(Y, tc.hangerDrop + hang / 2), [out, Y, fw], [tc.plateT, hang / 2 + tc.hangerDrop, tc.eyeR + tc.plateOver]),   // hanger plate up to the handler ring
      ...[-1, 1].map((q) => box(F.clone().addScaledVector(out, q * cx).addScaledVector(Y, tc.cheekUp), [out, Y, fw], [tc.cheekT, tc.eyeR + tc.cheekOver[0], tc.eyeR + tc.cheekOver[1]])),
      box(F.clone().addScaledVector(out, -cx - tc.fitOut).addScaledVector(Y, tc.fitUp), [out, Y, fw], [...tc.fitHalf], { joint: 'fitting' }),
      rod(F.clone().addScaledVector(out, -cx - tc.pinOver), F.clone().addScaledVector(out, cx + tc.pinOver), tc.pinR, { joint: 'pin' }),
    ]);
    // link clamp: a collar round the link, a stub out to the rod end pin; the pin is the stub's end
    add(`tiltClamp${S}`, 'bracket', `link${S}`, 'tilt', [
      box(C.clone(), [ld, so, sw], [tc.clampCore[0], tc.clampR * tc.clampCore[1], tc.clampR * tc.clampCore[1]]),   // inside the collar, sets the frame
      rod(C.clone().addScaledVector(ld, -tc.clampHalfLen), C.clone().addScaledVector(ld, tc.clampHalfLen), tc.clampR),
      box(C.clone().addScaledVector(so, tc.clampR + tc.bossOut), [so, ld, sw], [...tc.bossHalf]),   // clamp boss
      rod(C.clone(), P.clone().addScaledVector(so, -tc.eyeR * tc.eyeHalf - tc.stubGap), tc.stubR),
      rod(P.clone().addScaledVector(so, -tc.eyeR * tc.eyeHalf - tc.stubPinOver), P.clone().addScaledVector(so, tc.eyeR * tc.eyeHalf + tc.stubPinOver), tc.pinR, { joint: 'pin' }),   // centred on the rod end
    ]);
    add(`tiltBarrel${S}`, 'barrel', `tiltBarrel${S}`, 'tilt', [
      box(F.clone().addScaledVector(c.ax, tc.portAlong).addScaledVector(cw, tc.barrelR + tc.portUp), [c.ax, cw, side], [...tc.portHalf], { joint: 'fitting' }),   // port
      c.barrel, c.gland, eyeAt(F, side, tc.eyeR * tc.eyeHalf, tc.eyeR)]);
    add(`tiltRod${S}`, 'rod', `tiltRod${S}`, 'tilt', [neck(P, c.ax, side, tc.eyeR), c.rod, eyeAt(P, side, tc.eyeR * tc.eyeHalf, tc.eyeR * HD.rodEyeShare)]);
    cylinders.push({ name: `tilt${S}`, tool: 'tilt', barrel: `tiltBarrel${S}`, rod: `tiltRod${S}`, foot: `tiltFoot${S}`, end: `tiltClamp${S}`, drives: `link${S}` });
    const h0 = F.clone().addScaledVector(out, -tc.eyeR * tc.eyeHalf - tc.cheekGap - tc.fitOut).addScaledVector(Y, tc.fitUp);    // on the fitting centre
    const h1 = F.clone().addScaledVector(c.ax, tc.portAlong).addScaledVector(cw, tc.barrelR + tc.portUp);   // on the port centre
    add(`tiltHose${S}`, 'hose', 'hose', 'tilt', hose(h0, h1, out.clone().multiplyScalar(-tc.hoseLoop[0]), cw.clone().multiplyScalar(tc.hoseLoop[1]), tc.hoseR));
  }
  return { parts, cylinders };
}

/** The drawn parts a cylinder drives, for the rest rule: a door of the elevator shape, or a link bar. */
export function drivenParts(s) {
  const ev = elevatorShape(s), out = new Map();
  for (const n of ['doorLeft', 'doorRight']) out.set(n, ev.parts.find((p) => p.name === n));
  for (const e of linkEnds(s, ev.frame)) out.set(e.sx < 0 ? 'linkLeft' : 'linkRight', { name: e.sx < 0 ? 'linkLeft' : 'linkRight', prims: [{ type: 'rod', a: e.top, b: e.bottom, r: LINK_RADIUS }] });
  return out;
}
