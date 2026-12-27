import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';

/**
 * Iron roughneck as plain primitives (the same types as src/sim/slipsShape.js: box, rod, ring). Pure:
 * no meshes, no browser APIs. Lengths in m. Nothing is ever scaled: each part only moves.
 *
 * Carriage frame: origin on the floor track at the carriage position, x back along the boom away from
 * the well, y up (world height), z across. The whole carriage slews about its origin. Head frame: the
 * same axes with its origin on the pipe the jaws grip, at the boom reach from the carriage.
 *
 * Motion (the stage 7 roughneck study): the carriage, slew and boom finish by L.roughneckTravelEnd of
 * s.roughneck with the jaws open, and s.roughneckGrip (0 open, 1 closed) then closes them. On the way to
 * the mousehole the slew finishes early and the boom extends late.
 *
 * Groups (parts in one group move as one): carriage, head, left and right (both wrench jaws and the
 * spinner arm of that side, which open and close together), one group per spinner roller mark (it
 * turns with s.roughneckSpin), and the hoses. Prims marked joint 'pin' are centred on a cylinder pin and
 * prims marked joint 'fitting' on a hose end; the checks read both from the drawn primitives.
 */
const MZ = L.mousehole[2];
export const RN = {
  slew: Math.atan2(MZ, L.roughneckWorkX), far: Math.hypot(MZ, L.roughneckWorkX),
  travelEnd: L.roughneckTravelEnd, slewEnd: L.roughneckSlewEnd, carEnd: L.roughneckCarEnd, reachStart: L.roughneckReachStart,
  joint: L.toolJointOD / 2, body: L.pipeOD / 2, open: L.roughneckJawOpen,
  lowerY: L.roughneckLowerY, upperY: L.roughneckUpperY, spinY: L.roughneckSpinY, roller: L.roughneckRollerR, rollerX: L.roughneckRollerX,
};
/** Parts every roughneck shape must have (the checks fail if one is missing). */
export const ROUGHNECK_REQUIRED_KINDS = ['frame', 'boom', 'barrel', 'rod', 'mount', 'jaw', 'die', 'spinner', 'roller', 'mark', 'hose'];

const clamp = (v) => Math.min(1, Math.max(0, v)), lerp = (a, b, k) => a + (b - a) * k, smooth = (k) => k * k * (3 - 2 * k);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = V(0, 1, 0);

/** Jaw grip for a roughneck travel value: 0 until the end of travel, closing to 1 at the well or mousehole. */
export function roughneckGripFor(travel) { return smooth(clamp((travel - RN.travelEnd) / (1 - RN.travelEnd))); }

export function roughneckPose(s) {
  const k = clamp(s.roughneck / RN.travelEnd), sw = clamp((s.roughneckSwing || 0) / RN.travelEnd);
  const share = k > 0 ? Math.min(1, sw / k) : 0;                 // 0 to the well, 1 to the mousehole
  const car = lerp(L.roughneckParkX, L.roughneckWorkX, Math.min(1, k / lerp(1, RN.carEnd, share)));
  const reach = lerp(L.roughneckReach, RN.far, smooth(clamp((sw - RN.reachStart) / (1 - RN.reachStart))));
  return { grip: s.roughneckGrip, car, th: RN.slew * smooth(clamp(sw / RN.slewEnd)), reach, spin: s.roughneckSpin };
}

export function roughneckShape(s) {
  const p = roughneckPose(s), parts = [], cylinders = [];
  const e = V(Math.cos(p.th), 0, -Math.sin(p.th)), w = V(Math.sin(p.th), 0, Math.cos(p.th));
  const C = (x, y, z = 0) => V(p.car, y, 0).addScaledVector(e, x).addScaledVector(w, z);        // carriage frame
  const H = (x, y, z = 0) => C(x - p.reach, y, z);                                               // head frame
  const box = (c, half, x = {}) => ({ type: 'box', centre: c, axes: [e.clone(), Y.clone(), w.clone()], half, ...x });
  const rod = (a, b, r, x = {}) => ({ type: 'rod', a, b, r, ...x });
  const add = (name, kind, group, mat, prims, x = {}) => parts.push({ name, kind, group, mat, prims, ...x });
  const steel = { mat: 'steel' }, dark = { mat: 'dark' };
  const pinZ = (c, half) => rod(c.clone().addScaledVector(w, -half), c.clone().addScaledVector(w, half), 0.014, { mat: 'steel', joint: 'pin' });   // cross pin along z
  const pinY = (c, half) => rod(c.clone().add(V(0, -half, 0)), c.clone().add(V(0, half, 0)), 0.012, { mat: 'steel', joint: 'pin' });             // pin along y
  const fit = (c, x = {}) => box(c, [0.02, 0.02, 0.02], { mat: 'steel', joint: 'fitting', ...x });
  const B = (o, x = {}) => box(C(o.at[0], o.at[1]), [...o.half], x);
  const out = RN.open * (1 - p.grip);

  /* ---- carriage: base on the track, post, slew bearing, outer boom, boom cylinder barrel ---- */
  const post = L.roughneckPost, ob = L.roughneckBoomOuter, bc = L.roughneckBoomCyl;
  const postTop = post.at[1] + post.half[1], boomUnder = ob.at[1] - ob.half[1];
  add('base', 'frame', 'carriage', 'yellow', [B(L.roughneckBase),
    ...[-1, 1].map((q) => box(C(post.at[0], post.at[1] - post.half[1] + 0.1, q * (post.half[2] + 0.015)), [0.12, 0.1, 0.015]))]);   // gussets up the post
  add('post', 'frame', 'carriage', 'yellow', [B(post)]);
  add('bearing', 'frame', 'carriage', 'dark', [rod(C(post.at[0], postTop - 0.02), C(post.at[0], boomUnder + 0.02), L.roughneckBearingR)]);
  add('boomOuter', 'boom', 'carriage', 'yellow', [B(ob),
    box(C(ob.at[0] - ob.half[0] + 0.05, ob.at[1]), [0.05, ob.half[1] + 0.015, ob.half[2] + 0.015], dark),          // collar at the mouth
    ...[-1, 1].map((q) => box(C(ob.at[0], ob.at[1], q * (ob.half[2] + 0.008)), [ob.half[0] - 0.12, 0.03, 0.008]))]);   // side stiffeners
  const footPin = C(bc.foot, bc.y), headPin = H(bc.head, bc.y);
  add('boomFoot', 'mount', 'carriage', 'yellow', [
    ...[-1, 1].map((q) => box(C(bc.foot, (ob.at[1] + ob.half[1] + bc.y + 0.04) / 2, q * 0.06), [0.045, (bc.y + 0.04 - ob.at[1] - ob.half[1]) / 2 + 0.005, 0.008])),
    pinZ(footPin, 0.075)]);
  add('boomBarrel', 'barrel', 'carriage', 'dark', [rod(footPin.clone(), C(bc.mouth, bc.y), bc.barrelR)]);
  add('valve', 'frame', 'carriage', 'dark', [box(C(post.at[0] + 0.05, postTop - 0.09, post.half[2] + 0.04), [0.06, 0.08, 0.04]),
    fit(C(post.at[0] + 0.05, postTop + 0.01, post.half[2] + 0.04))]);

  /* ---- head: inner boom, boom rod and its mount, back plate, wrench frame sides and jaw barrels ---- */
  const ib = L.roughneckBoomInner, hd = L.roughneckHead, ws = L.roughneckWrenchSide, jc = L.roughneckJawCyl;
  add('boomInner', 'boom', 'head', 'yellow', [box(H(ib.at[0], ib.at[1]), [...ib.half])]);
  add('boomHead', 'mount', 'head', 'yellow', [
    ...[-1, 1].map((q) => box(H(bc.head, (ib.at[1] + ib.half[1] + bc.y + 0.035) / 2, q * 0.04), [0.04, (bc.y + 0.035 - ib.at[1] - ib.half[1]) / 2 + 0.005, 0.008])),
    pinZ(headPin, 0.055)]);
  add('boomRod', 'rod', 'head', 'steel', [rod(headPin.clone().addScaledVector(e, bc.rodLen), headPin.clone(), bc.rodR)]);
  const back = hd.at[0] + hd.half[0], front = hd.at[0] - hd.half[0];
  const hoseTop = H(back + 0.02, 9.6, 0.36);
  add('headFrame', 'frame', 'head', 'yellow', [box(H(hd.at[0], hd.at[1]), [...hd.half]),
    ...[9.15, 9.5].map((y) => box(H(back + 0.015, y), [0.015, 0.03, hd.half[2] - 0.04])),                         // ribs on the back
    fit(hoseTop), ...[RN.lowerY, RN.upperY].map(([y0, y1]) => fit(H(front - 0.02, (y0 + y1) / 2, 0.30)))]);
  cylinders.push({ name: 'boom', barrel: 'boomBarrel', rod: 'boomRod', foot: 'boomFoot', end: 'boomHead' });

  /* ---- wrenches: each jaw with a bright die, pushed by a cylinder across the wrench frame ---- */
  const dieT = L.roughneckDie, carT = L.roughneckJawCarrier, arc = L.roughneckJawArc;
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, h = (y1 - y0) / 2, r = RN.joint;
    for (const q of [-1, 1]) {
      const d = w.clone().multiplyScalar(q), id = `${n}${q < 0 ? 'L' : 'R'}`, side = q < 0 ? 'left' : 'right';
      const ring = (c, a, profile) => ({ type: 'ring', centre: c, u: d.clone(), v: V().crossVectors(Y, d), n: Y.clone(), a0: -a, a1: a, profile });
      add(`${id}Side`, 'frame', 'head', 'yellow', [box(H(ws.x, y, q * ws.z), [ws.half, h, ws.t])]);
      const foot = H(0, y, q * jc.foot);
      add(`${id}Foot`, 'mount', 'head', 'dark', [box(foot.clone(), [0.035, 0.035, ws.z - ws.t - jc.foot]), pinY(foot, 0.05)]);
      add(`${id}Barrel`, 'barrel', 'head', 'dark', [rod(foot.clone(), H(0, y, q * jc.mouth), jc.barrelR)]);
      const c = H(0, 0, q * out), pz = r + jc.pin + out, pin = H(0, y, q * pz);
      const blockZ = r + dieT + carT - 0.009, blockHalf = 0.0175;
      add(`${id}Jaw`, 'jaw', side, 'dark', [
        ring(c, arc, [[r + dieT, y0], [r + dieT + carT, y0], [r + dieT + carT, y1], [r + dieT, y1]]),
        box(H(0, y, q * (blockZ + blockHalf + out)), [0.075, h, blockHalf]),
        box(pin.clone(), [0.03, 0.035, 0.02]), pinY(pin, 0.05),
        ...(q > 0 ? [fit(H(0.095, y, q * (blockZ + blockHalf + out)))] : [])]);
      add(`${id}Die`, 'die', side, 'steel', [ring(c.clone(), arc - 0.1, [[r, y0 + 0.015], [r + dieT + 0.001, y0 + 0.015], [r + dieT + 0.001, y1 - 0.015], [r, y1 - 0.015]])]);
      add(`${id}Rod`, 'rod', side, 'steel', [rod(H(0, y, q * (pz + jc.rodLen)), pin.clone(), jc.rodR)]);
      cylinders.push({ name: id, barrel: `${id}Barrel`, rod: `${id}Rod`, foot: `${id}Foot`, end: `${id}Jaw` });
    }
  }

  /* ---- spinner: two powered rollers each side on axles between an upper and lower arm ---- */
  const [s0, s1] = RN.spinY, R = RN.body + RN.roller;
  for (const q of [-1, 1]) {
    const S = q < 0 ? 'L' : 'R', side = q < 0 ? 'left' : 'right', c = R + out;
    const axes = [-RN.rollerX, RN.rollerX].map((x) => ({ x, z: q * (Math.sqrt(R * R - x * x) + out) }));
    add(`spin${S}Arm`, 'spinner', side, 'dark', [
      ...[s1 + 0.04, s0 - 0.04].map((y) => box(H(0.16, y, q * (c + 0.03)), [0.23, 0.025, 0.05])),
      ...axes.flatMap(({ x, z }) => [rod(H(x, s0 - 0.065, z), H(x, s1 + 0.065, z), 0.016), rod(H(x, s1 + 0.065, z), H(x, s1 + 0.175, z), 0.035)])]);   // axles and motors
    axes.forEach(({ x, z }, i) => {
      const AB = i ? 'B' : 'A';
      add(`spin${S}${AB}`, 'roller', side, 'roller', [rod(H(x, s0, z), H(x, s1, z), RN.roller)]);
      // a stripe each side of the roller, set into its surface, turning with the spin
      const stripes = [0, Math.PI].map((a0) => {
        const a = p.spin + a0, rad = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
        const tan = V().crossVectors(Y, rad);
        return { type: 'box', centre: H(x, (s0 + s1) / 2, z).addScaledVector(rad, RN.roller - 0.0062), axes: [rad, Y.clone(), tan], half: [0.0058, (s1 - s0) / 2 - 0.004, 0.008] };
      });
      add(`mark${S}${AB}`, 'mark', `mark${S}${AB}`, 'mark', stripes);
    });
  }

  /* ---- hoses: along the boom to the head, and from the head to each right hand jaw ---- */
  const hose = (name, h0, h1, d0, d1, r) => {
    const cv = new THREE.CubicBezierCurve3(h0, h0.clone().add(d0), h1.clone().add(d1), h1), qs = cv.getPoints(16);
    add(name, 'hose', 'hose', 'hose', qs.slice(1).map((b, i) => rod(qs[i], b, r)), { ends: [h0.clone(), h1.clone()] });
  };
  const [sagWell, sagFar] = L.roughneckBoomHoseSag;
  const sag = lerp(sagWell, sagFar, (p.reach - L.roughneckReach) / (RN.far - L.roughneckReach));
  hose('boomHose', C(post.at[0] + 0.05, postTop + 0.01, post.half[2] + 0.04), hoseTop, V(0, sag, 0).addScaledVector(w, 0.12), V(0, 0.25, 0).addScaledVector(e, 0.25), 0.018);
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, z1 = RN.joint + dieT + carT - 0.009 + 0.0175 + out;
    hose(`${n}JawHose`, H(front - 0.02, y, 0.30), H(0.095, y, z1), V(0, 0.1, 0).addScaledVector(e, -0.06), V(0, 0.08, 0).addScaledVector(e, 0.1), 0.01);
  }
  return { parts, cylinders, pose: p };
}
