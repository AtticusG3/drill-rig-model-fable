import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { getElevatorPoint, smooth, clamp01 } from './rigState.js';

/**
 * Shape of the elevator for a rig state, in world space, as plain primitives that a view can draw
 * and a check can measure. Pure: no meshes, no browser APIs. The view (src/rig/topDrive.js) builds
 * one mesh per primitive once and moves it by the primitive's frame on every frame, so the drawn
 * elevator is this shape; scripts/stage71-elevator-view.mjs compares the two.
 *
 * Local frame: origin at the seat point, +y up the bore (s.elevatorUp), turned by s.handlerYaw
 * about it. The body is the half ring on local -z; the two doors are hinged at its ends and swing
 * out to local +z as the elevator opens (s.elevator 0 open, 1 latched).
 *
 * Every primitive keeps its size and profile in every state; only its frame moves. The gripping
 * faces keep the closed profile and draw back by sliding out along the middle of their arc.
 *
 * Primitives (all vectors are THREE.Vector3 in world space):
 *   box:  { type, centre, axes: [x, y, z] unit vectors, half: [hx, hy, hz] }
 *   arc:  { type, centre, u, v, a0, a1, radius, tube }  centre line centre + radius (cos a u + sin a v), a0..a1
 *   ring: { type, centre, u, v, n, a0, a1, profile }    profile [[r, h], ...] closed polygon swept about n,
 *                                                       r out from centre in the u,v plane, h along n
 *   Any primitive may carry finish: 'steel' (bare forged steel); without it, it takes its part's finish.
 * Parts: [{ name, kind: 'body' | 'door' | 'ear' | 'eye' | 'latch' | 'hinge' | 'grip', group, prims }]
 * Parts with the same group move as one rigid piece, so a view can merge them; the group's first
 * primitive carries its frame.
 */
const R = L.elevatorRingRadius;
const _Y = new THREE.Vector3(0, 1, 0);
const D = Math.PI / 180;

/** Arcs (rad) of the gripping faces, in the u,v frame of the body or of their door. */
const FACE_ARCS = Object.fromEntries(Object.entries(L.elevatorFaceArcs).map(([k, [a0, a1]]) => [k, [a0 * D, a1 * D]]));

/** World frame of the elevator: origin and unit axes x, y (up the bore), z (door side). */
export function elevatorFrame(s) {
  const o = getElevatorPoint(s, new THREE.Vector3());
  const y = new THREE.Vector3().fromArray(s.elevatorUp || [0, 1, 0]).normalize();
  // shortest turn from world up to the bore, then the handler yaw about the bore: smooth for any lean
  // short of upside down
  const q = new THREE.Quaternion().setFromUnitVectors(_Y, y).multiply(new THREE.Quaternion().setFromAxisAngle(_Y, s.handlerYaw || 0));
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const z = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return { o, x, y, z };
}

/** Local point (x, y, z) to world. */
function toWorld(f, x, y, z) {
  return f.o.clone().addScaledVector(f.x, x).addScaledVector(f.y, y).addScaledVector(f.z, z);
}
/** Local direction to world. */
function dirWorld(f, x, y, z) {
  return new THREE.Vector3().addScaledVector(f.x, x).addScaledVector(f.y, y).addScaledVector(f.z, z).normalize();
}
function box(f, cx, cy, cz, half) {
  return { type: 'box', centre: toWorld(f, cx, cy, cz), axes: [f.x.clone(), f.y.clone(), f.z.clone()], half: half.slice() };
}

/** Gripping face profile at bore radius rb: inner face, 18 degree shoulder on top, back in the ring. */
function faceProfile(rb) {
  const yb = L.elevatorFaceBottom;
  const yt = L.elevatorFaceTop;
  const ys = yt - L.elevatorShoulderH;   // shoulder starts this far below the top of the face
  const back = L.elevatorFaceBack;
  const rt = Math.min(back - L.elevatorShoulderGap, rb + (yt - ys) * Math.tan(L.elevatorShoulderDeg * Math.PI / 180));
  return [[rb, yb], [back, yb], [back, yt], [rt, yt], [rb, ys]];
}

/** Hinge pin profile: shaft through the body and door knuckles, head resting on the top knuckle. */
function pinProfile() {
  const r = L.elevatorPinRadius;
  const rh = L.elevatorPinHeadRadius;
  const [y0, y1, y2] = L.elevatorPinY;
  return [[0, y0], [r, y0], [r, y1], [rh, y1], [rh, y2], [0, y2]];
}

/** Closed polygon [[r, h]] of a flat topped section from r0 to r1, h0 to h1, with chamfered corners. */
function chamferedSection(r0, r1, h0, h1, c, cTopIn = c) {
  return [[r0, h0 + c], [r0 + c, h0], [r1 - c, h0], [r1, h0 + c], [r1, h1 - c], [r1 - c, h1], [r0 + cTopIn, h1], [r0, h1 - cTopIn]];
}

/**
 * Forged body and door section: flat top and bottom, chamfered edges, a thick outer wall. The
 * chamfers keep it within the old round tube envelope near the bore, where handled pipe passes.
 */
function bodyProfile() {
  return L.elevatorBodyProfile.map((q) => q.slice());
}

/** Solid round bar along n from h0 to h1: a ring profile swept a full turn. */
function barProfile(r, h0, h1, c = 0) {
  return c > 0 ? [[0, h0], [r - c, h0], [r, h0 + c], [r, h1 - c], [r - c, h1], [0, h1]] : [[0, h0], [r, h0], [r, h1], [0, h1]];
}

/** A full turn ring primitive about n at centre c. u is any unit vector at right angles to n. */
function fullRing(centre, u, n, profile) {
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { type: 'ring', centre, u: u.clone(), v, n: n.clone(), a0: 0, a1: 2 * Math.PI, profile };
}

/** Forged link eye section: flat sided, chamfered, centred on the eye's plane. */
function eyeProfile() {
  const [r0, r1] = L.elevatorEyeR;
  const t = L.elevatorEyeHalfT;
  return chamferedSection(r0, r1, -t, t, L.elevatorEyeChamfer);
}

/**
 * Bore radius of the gripping faces at the middle of each face: closed bore when latched, back
 * inside the ring as it opens.
 */
export function faceBoreRadius(elevator) {
  const f = smooth(clamp01((1 - elevator) / L.elevatorFaceRetractShare));
  const closed = L.elevatorBoreClosed / 2;
  const open = L.elevatorFaceOpenBore / 2;
  return closed + (open - closed) * f;
}

/**
 * Door frame: centre of the door's circle and its u, v axes in local x,z, for side sx (+1 right,
 * -1 left) and swing th. The door is the quarter from u (at the hinge) to v (at the latch).
 */
export function doorLocal(sx, th) {
  const c = Math.cos(th);
  const sn = Math.sin(th);
  // right door turns by +th about +y at the hinge (R, 0, 0); the left door mirrors it
  return {
    cx: sx * (R - R * c), cz: R * sn,
    u: [sx * c, -sn],
    v: [sx * sn, c],
  };
}

/** A gripping face on the circle (centre, u, v), slid out by `out` along the middle of its arc. */
function face(name, centre, u, v, n, arc, prof, out) {
  const am = (arc[0] + arc[1]) / 2;
  const c = centre.clone().addScaledVector(u, out * Math.cos(am)).addScaledVector(v, out * Math.sin(am));
  return { name, kind: 'grip', prims: [{ type: 'ring', centre: c, u: u.clone(), v: v.clone(), n: n.clone(), a0: arc[0], a1: arc[1], profile: prof }] };
}

export function elevatorShape(s) {
  const f = elevatorFrame(s);
  const th = (1 - clamp01(s.elevator)) * L.elevatorDoorSwing;
  const closed = L.elevatorBoreClosed / 2;
  const out = faceBoreRadius(clamp01(s.elevator)) - closed;
  const prof = faceProfile(closed);
  const parts = [];
  const bodyU = dirWorld(f, 1, 0, 0);
  const bodyV = dirWorld(f, 0, 0, -1);
  const n = f.y;
  // split lines: the body and each door stop short of the joint by half the split gap
  const gapA = L.elevatorSplitGap / 2 / R;
  const bp = bodyProfile();
  const [rb0, rb1, rbh, rba0, rba1] = L.elevatorBackRib;
  // body: forged half ring with a thicker outer wall across the back, where no pipe passes
  parts.push({
    name: 'body', kind: 'body', group: 'body', prims: [
      { type: 'ring', centre: f.o.clone(), u: bodyU, v: bodyV, n: n.clone(), a0: gapA, a1: Math.PI - gapA, profile: bp },
      { type: 'ring', centre: f.o.clone(), u: bodyU.clone(), v: bodyV.clone(), n: n.clone(), a0: rba0 * D, a1: rba1 * D, profile: chamferedSection(rb0, rb1, -rbh, rbh, L.elevatorChamfer) },
    ],
  });
  const doors = [];
  for (const [name, sx] of [['doorLeft', -1], ['doorRight', 1]]) {
    const d = doorLocal(sx, th);
    const centre = toWorld(f, d.cx, 0, d.cz);
    const u = dirWorld(f, d.u[0], 0, d.u[1]);
    const v = dirWorld(f, d.v[0], 0, d.v[1]);
    doors.push({ sx, d, centre, u, v });
    // the door's middle hinge knuckle turns with it about the hinge pin
    const [, , k0, k1] = L.elevatorKnuckleY;
    const hinge = toWorld(f, sx * R, 0, 0);
    parts.push({
      name, kind: 'door', group: name, prims: [
        { type: 'ring', centre, u, v, n: n.clone(), a0: gapA, a1: Math.PI / 2 - gapA, profile: bp },
        { type: 'ring', centre: hinge, u: u.clone(), v: v.clone(), n: n.clone(), a0: 0, a1: 2 * Math.PI, profile: barProfile(L.elevatorKnuckleR, k0, k1, L.elevatorKnuckleChamfer) },
      ],
    });
  }
  // link ears: a forged boss on each side of the body carrying a round trunnion, with a retainer
  // collar on its outer end. The link's lower eye hangs on the trunnion between boss and retainer.
  const [bx0, bx1, bhy, bhz] = L.elevatorEarBoss;
  const [tr, tx0, tx1] = L.elevatorTrunnion;
  const [rr, rx0, rx1] = L.elevatorRetainer;
  const ends = linkEnds(s, f);
  for (const [name, sx] of [['earLeft', -1], ['earRight', 1]]) {
    const ex = sx * L.elevatorEarX;
    const c = toWorld(f, ex, L.elevatorEarY, 0);
    const axis = dirWorld(f, sx, 0, 0);
    parts.push({
      name, kind: 'ear', group: 'body', prims: [
        // trunnion first: its centre is the link ear centre the links hang from
        { type: 'ring', centre: c, u: f.y.clone(), v: new THREE.Vector3().crossVectors(axis, f.y).normalize(), n: axis, a0: 0, a1: 2 * Math.PI, profile: barProfile(tr, tx0 - L.elevatorEarX, tx1 - L.elevatorEarX, L.elevatorTrunnionChamfer) },
        box(f, sx * (bx0 + bx1) / 2, L.elevatorEarY, 0, [(bx1 - bx0) / 2, bhy, bhz]),
        { finish: 'steel', ...fullRing(c.clone(), f.y, axis, barProfile(rr, rx0 - L.elevatorEarX, rx1 - L.elevatorEarX, L.elevatorKnuckleChamfer)) },
      ],
    });
  }
  // forged eyes at both ends of each link, each looping round its ear. The lower eyes are full turns
  // about the elevator's ear axis, so they move with the body; the upper eyes are full turns about the
  // pipe handler's ear axis, so they move with the handler.
  const ep = eyeProfile();
  const yaw = s.handlerYaw || 0;
  const hx = new THREE.Vector3(1, 0, 0).applyAxisAngle(_Y, yaw);
  for (const e of ends) {
    const side = e.sx < 0 ? 'Left' : 'Right';
    parts.push({ name: `eye${side}`, kind: 'eye', group: 'body', prims: [{ finish: 'steel', ...fullRing(e.bottomEye, f.y, dirWorld(f, e.sx, 0, 0), ep) }] });
  }
  for (const e of ends) {
    const side = e.sx < 0 ? 'Left' : 'Right';
    parts.push({ name: `eyeTop${side}`, kind: 'eye', group: 'eyesTop', prims: [{ finish: 'steel', ...fullRing(e.topEye, _Y, hx.clone().multiplyScalar(e.sx), ep) }] });
  }
  // latch on the tip of the right door, reaching across the split onto the left door, and the latch
  // handle standing out from it with a cross grip. They follow the door: along the door tip (u), up,
  // out (v)
  {
    const { d } = doors[1];
    const ax = dirWorld(f, d.u[0], 0, d.u[1]);
    const az = dirWorld(f, d.v[0], 0, d.v[1]);
    // the split sits gapA past the door tip, a little toward -u; the latch is centred on it
    const tip = L.elevatorSplitGap / 2;
    const at = (k, t = 0) => toWorld(f, d.cx + d.v[0] * k - d.u[0] * t, 0, d.cz + d.v[1] * k - d.u[1] * t);
    const lh = L.elevatorLatchHalf;
    const latchOut = L.elevatorBodyR[1] + lh[2] - L.elevatorLatchInset;
    parts.push({ name: 'latch', kind: 'latch', group: 'doorRight', prims: [{ type: 'box', centre: at(latchOut, tip), axes: [ax, f.y.clone(), az], half: lh.slice() }] });
    const hh = L.elevatorHandleHalf;
    const handleOut = latchOut + lh[2] + hh[2];
    const gh = L.elevatorHandleGripHalf;
    parts.push({
      name: 'latchHandle', kind: 'latch', group: 'doorRight', prims: [
        { finish: 'steel', type: 'box', centre: at(handleOut, -lh[0] * L.elevatorHandleOffset), axes: [ax.clone(), f.y.clone(), az.clone()], half: hh.slice() },
        { finish: 'steel', type: 'box', centre: at(handleOut + hh[2] - gh[2], -lh[0] * L.elevatorHandleOffset), axes: [ax.clone(), f.y.clone(), az.clone()], half: gh.slice() },
      ],
    });
  }
  // hinges: two body knuckles round each hinge pin (the door knuckle sits between them), pin through
  // all three, head resting on the top knuckle
  const [k0, k1, , , k2, k3] = L.elevatorKnuckleY;
  for (const [name, sx] of [['hingeLeft', -1], ['hingeRight', 1]]) {
    const c = toWorld(f, sx * R, 0, 0);
    parts.push({
      name, kind: 'hinge', group: 'body', prims: [
        { type: 'ring', centre: c, u: bodyU.clone(), v: bodyV.clone(), n: f.y.clone(), a0: 0, a1: 2 * Math.PI, profile: barProfile(L.elevatorKnuckleR, k0, k1, L.elevatorKnuckleChamfer) },
        { type: 'ring', centre: c.clone(), u: bodyU.clone(), v: bodyV.clone(), n: f.y.clone(), a0: 0, a1: 2 * Math.PI, profile: barProfile(L.elevatorKnuckleR, k2, k3, L.elevatorKnuckleChamfer) },
        { finish: 'steel', type: 'ring', centre: c.clone(), u: bodyU.clone(), v: bodyV.clone(), n: f.y.clone(), a0: 0, a1: 2 * Math.PI, profile: pinProfile() },
      ],
    });
  }
  // gripping faces: two on the body (they do not swing, so they draw back as the elevator opens)
  // and one on each door. Each slides on its own, so each is its own group.
  for (const p of [
    face('faceBodyLeft', f.o, bodyU, bodyV, n, FACE_ARCS.faceBodyLeft, prof, out),
    face('faceBodyRight', f.o, bodyU, bodyV, n, FACE_ARCS.faceBodyRight, prof, out),
    ...doors.map(({ sx, centre, u, v }) => face(sx < 0 ? 'faceDoorLeft' : 'faceDoorRight', centre, u, v, n, FACE_ARCS.faceDoor, prof, out)),
  ]) parts.push({ ...p, group: p.name });
  return { frame: f, parts };
}

/** Radius the elevator links are drawn and measured with. */
export const LINK_RADIUS = L.linkBarR;

/**
 * The two elevator links for a rig state. Each link is a forged bar with an eye at each end: the
 * upper eye hangs on the pipe handler's link ear, which turns with s.handlerYaw about the well
 * centre, and the lower eye on the elevator's link ear trunnion on the same side, so they meet at
 * every tilt and yaw. topEye and bottomEye are the eye centres (the ear centres); top and bottom are
 * the ends of the bar, where it runs into the rim of each eye. View and clearance check both use these.
 * Returns [{ sx, top, bottom, topEye, bottomEye }] for handler sides sx -1 then +1.
 */
export function linkEnds(s, f = elevatorFrame(s)) {
  const yaw = s.handlerYaw || 0;
  const into = L.elevatorEyeBarInto;
  return [-1, 1].map((sx) => {
    const topEye = new THREE.Vector3(sx * L.linkPivotX, 0, 0).applyAxisAngle(_Y, yaw).setY(s.q + L.linkPivotLocal);
    const bottomEye = toWorld(f, sx * L.elevatorEarX, L.elevatorEarY, 0);
    // each eye turns on its ear's axis, so the bar leaves it in the eye's plane: the line between the
    // eye centres, with its part along that ear's axis taken out
    const d = new THREE.Vector3().subVectors(topEye, bottomEye);
    const inPlane = (n) => { const v = d.clone().addScaledVector(n, -d.dot(n)); return v.lengthSq() > 1e-12 ? v.normalize() : d.clone().normalize(); };
    const nb = f.x.clone().multiplyScalar(sx);
    const nt = new THREE.Vector3(sx, 0, 0).applyAxisAngle(_Y, yaw);
    return { sx, top: topEye.clone().addScaledVector(inPlane(nt), -into), bottom: bottomEye.clone().addScaledVector(inPlane(nb), into), topEye, bottomEye };
  });
}

/** Parts the shape must always have (B1-01). */
export const ELEVATOR_REQUIRED_PARTS = ['body', 'doorLeft', 'doorRight', 'earLeft', 'earRight', 'latch'];
