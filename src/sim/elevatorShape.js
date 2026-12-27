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
 * Parts: [{ name, kind: 'body' | 'door' | 'ear' | 'latch' | 'hinge' | 'grip', prims }]
 */
const R = L.elevatorRingRadius;
const TUBE = L.elevatorRingTube;
const _Y = new THREE.Vector3(0, 1, 0);
const D = Math.PI / 180;

/** Arcs (rad) of the gripping faces, in the u,v frame of the body or of their door. */
const FACE_ARCS = { faceBodyLeft: [100 * D, 165 * D], faceBodyRight: [15 * D, 80 * D], faceDoor: [15 * D, 75 * D] };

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
  const ys = yt - 0.012;   // shoulder starts this far below the top of the face
  const back = L.elevatorFaceBack;
  const rt = Math.min(back - 0.002, rb + (yt - ys) * Math.tan(L.elevatorShoulderDeg * Math.PI / 180));
  return [[rb, yb], [back, yb], [back, yt], [rt, yt], [rb, ys]];
}

/** Hinge pin profile: shaft through the body and door knuckles, head resting on top of the ring. */
function pinProfile() {
  const r = L.elevatorPinRadius;
  const rh = L.elevatorPinHeadRadius;
  const [y0, y1, y2] = L.elevatorPinY;
  return [[0, y0], [r, y0], [r, y1], [rh, y1], [rh, y2], [0, y2]];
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
function doorLocal(sx, th) {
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
  parts.push({
    name: 'body', kind: 'body', prims: [
      { type: 'arc', centre: f.o.clone(), u: bodyU, v: bodyV, a0: 0, a1: Math.PI, radius: R, tube: TUBE },
      box(f, 0, 0, -(R + 0.025), [0.11, 0.045, 0.025]),
    ],
  });
  const doors = [];
  for (const [name, sx] of [['doorLeft', -1], ['doorRight', 1]]) {
    const d = doorLocal(sx, th);
    const centre = toWorld(f, d.cx, 0, d.cz);
    const u = dirWorld(f, d.u[0], 0, d.u[1]);
    const v = dirWorld(f, d.v[0], 0, d.v[1]);
    doors.push({ sx, d, centre, u, v });
    parts.push({ name, kind: 'door', prims: [{ type: 'arc', centre, u, v, a0: 0, a1: Math.PI / 2, radius: R, tube: TUBE }] });
  }
  const ear = L.elevatorEarHalf;
  parts.push({ name: 'earLeft', kind: 'ear', prims: [box(f, -L.elevatorEarX, 0.01, 0, ear)] });
  parts.push({ name: 'earRight', kind: 'ear', prims: [box(f, L.elevatorEarX, 0.01, 0, ear)] });
  // latch on the tip of the right door, just outside its ring centre line, and the latch handle
  // standing out from it. Both boxes follow the door: along the door tip (u), up, out (v)
  {
    const { d } = doors[1];
    const ax = dirWorld(f, d.u[0], 0, d.u[1]);
    const az = dirWorld(f, d.v[0], 0, d.v[1]);
    const at = (k) => toWorld(f, d.cx + d.v[0] * k, 0, d.cz + d.v[1] * k);
    const latchOut = R + 0.03;
    parts.push({ name: 'latch', kind: 'latch', prims: [{ type: 'box', centre: at(latchOut), axes: [ax, f.y.clone(), az], half: L.elevatorLatchHalf.slice() }] });
    const handleOut = latchOut + L.elevatorLatchHalf[2] + L.elevatorHandleHalf[2];
    parts.push({ name: 'latchHandle', kind: 'latch', prims: [{ type: 'box', centre: at(handleOut), axes: [ax.clone(), f.y.clone(), az.clone()], half: L.elevatorHandleHalf.slice() }] });
  }
  // hinge pins through the body and door knuckles at each end of the body, head on top of the ring
  for (const [name, sx] of [['hingeLeft', -1], ['hingeRight', 1]]) {
    parts.push({ name, kind: 'hinge', prims: [{ type: 'ring', centre: toWorld(f, sx * R, 0, 0), u: bodyU.clone(), v: bodyV.clone(), n: f.y.clone(), a0: 0, a1: 2 * Math.PI, profile: pinProfile() }] });
  }
  // gripping faces: two on the body (they do not swing, so they draw back as the elevator opens)
  // and one on each door
  const n = f.y;
  parts.push(face('faceBodyLeft', f.o, bodyU, bodyV, n, FACE_ARCS.faceBodyLeft, prof, out));
  parts.push(face('faceBodyRight', f.o, bodyU, bodyV, n, FACE_ARCS.faceBodyRight, prof, out));
  for (const { sx, centre, u, v } of doors) parts.push(face(sx < 0 ? 'faceDoorLeft' : 'faceDoorRight', centre, u, v, n, FACE_ARCS.faceDoor, prof, out));
  return { frame: f, parts };
}

/** Radius the elevator links are drawn and measured with. */
export const LINK_RADIUS = 0.045;

/**
 * The two elevator links for a rig state: from the link ear on the pipe handler, which turns with
 * s.handlerYaw about the well centre, to the centre of the elevator's link ear on the same side,
 * so they meet at every tilt and yaw. View and clearance check both use these ends.
 * Returns [{ sx, top, bottom }] for handler sides sx -1 then +1.
 */
export function linkEnds(s, f = elevatorFrame(s)) {
  const yaw = s.handlerYaw || 0;
  return [-1, 1].map((sx) => ({
    sx,
    top: new THREE.Vector3(sx * L.linkPivotX, 0, 0).applyAxisAngle(_Y, yaw).setY(s.q + L.linkPivotLocal),
    bottom: toWorld(f, sx * L.elevatorEarX, 0.01, 0),
  }));
}

/** Parts the shape must always have (B1-01). */
export const ELEVATOR_REQUIRED_PARTS = ['body', 'doorLeft', 'doorRight', 'earLeft', 'earRight', 'latch'];
