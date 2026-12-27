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
 * prims marked joint 'fitting' on a hose end; the checks read both from the drawn primitives. Each
 * cylinder and hose names the tool it serves: 'arm' (the boom) or 'jaws'.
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
  const pinZ = (c, half) => rod(c.clone().addScaledVector(w, -half), c.clone().addScaledVector(w, half), 0.014, { mat: 'steel', joint: 'pin' });   // cross pin along z
  const pinY = (c, half) => rod(c.clone().add(V(0, -half, 0)), c.clone().add(V(0, half, 0)), 0.012, { mat: 'steel', joint: 'pin' });             // pin along y
  const fit = (c, x = {}) => box(c, [0.02, 0.02, 0.02], { mat: 'steel', joint: 'fitting', ...x });
  const B = (o, x = {}) => box(C(o.at[0], o.at[1]), [...o.half], x);
  const out = RN.open * (1 - p.grip);

  /* ---- carriage: base on the track, post, slew bearing, outer boom, boom cylinder barrel ---- */
  const post = L.roughneckPost, ob = L.roughneckBoomOuter, bc = L.roughneckBoomCyl, sb = L.roughneckBearing, vb = L.roughneckValve;
  const postTop = post.at[1] + post.half[1];
  const grey = { mat: 'grey' };
  // a short round bar along y, x or z (bolt heads, pin heads)
  const stud = (c, dir, len, r, mat = 'steel') => rod(c.clone().addScaledVector(dir, -len / 2), c.clone().addScaledVector(dir, len / 2), r, { mat });
  // a plate turned by angle t about the across (w) axis: gussets
  const plateW = (c, t, half, x = {}) => ({ type: 'box', centre: c, axes: [e.clone().multiplyScalar(Math.cos(t)).addScaledVector(Y, Math.sin(t)), e.clone().multiplyScalar(-Math.sin(t)).addScaledVector(Y, Math.cos(t)), w.clone()], half, ...x });
  add('base', 'frame', 'carriage', 'yellow', [B(L.roughneckBase),
    ...[-1, 1].map((q) => box(C(post.at[0], post.at[1] - post.half[1] + 0.1, q * (post.half[2] + 0.015)), [0.12, 0.1, 0.015]))]);   // gussets up the post
  add('post', 'frame', 'carriage', 'yellow', [B(post)]);
  // slewing ring: a wide outer race on the post top, a narrower turning race under the boom, the
  // seal line between them and a ring of bolt heads on the outer race
  const bx = post.at[0];
  add('bearing', 'frame', 'carriage', 'grey', [
    rod(C(bx, sb.lower[0]), C(bx, sb.lower[1]), sb.lowerR),
    rod(C(bx, sb.upper[0]), C(bx, sb.upper[1]), sb.upperR),
    rod(C(bx, sb.lower[1] - 0.001), C(bx, sb.upper[0] + 0.001), sb.coreR, { mat: 'steel' }),
    ...Array.from({ length: sb.bolts }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / sb.bolts; return stud(C(bx + sb.boltR * Math.cos(a), sb.lower[1] + 0.005, sb.boltR * Math.sin(a)), Y, 0.012, 0.009); })]);
  add('boomOuter', 'boom', 'carriage', 'yellow', [B(ob),
    box(C(ob.at[0] - ob.half[0] + 0.05, ob.at[1]), [0.05, ob.half[1] + 0.015, ob.half[2] + 0.015], grey),          // collar at the mouth
    ...[-1, 1].map((q) => box(C(ob.at[0], ob.at[1], q * (ob.half[2] + 0.008)), [ob.half[0] - 0.12, 0.03, 0.008]))]);   // side stiffeners
  const footPin = C(bc.foot, bc.y), headPin = H(bc.head, bc.y);
  // clevis plates either side of an eye, pin through both with a head each side
  const clevis = (pin, plateZ, plateT, under, eyeR, eyeHalf, mat) => [
    // plates stop just above the pin, so the eye between them shows over their tops
    ...[-1, 1].map((q) => box(pin.clone().add(V(0, (under - pin.y) / 2 + 0.01, 0)).addScaledVector(w, q * plateZ), [0.05, (pin.y + 0.02 - under) / 2, plateT], { mat })),
    pinZ(pin, plateZ + plateT + 0.012),
    ...[-1, 1].map((q) => stud(pin.clone().addScaledVector(w, q * (plateZ + plateT + 0.006)), w, 0.012, 0.024)),
  ];
  const eye = (pin, r, half, mat) => ({ type: 'ring', centre: pin.clone(), u: e.clone(), v: Y.clone(), n: w.clone(), a0: 0, a1: 2 * Math.PI, profile: [[0.015, -half], [r, -half], [r, half], [0.015, half]], mat });
  add('boomFoot', 'mount', 'carriage', 'yellow', clevis(footPin, 0.07, 0.012, ob.at[1] + ob.half[1], 0, 0, 'yellow'));
  add('boomBarrel', 'barrel', 'carriage', 'grey', [rod(footPin.clone(), C(bc.mouth, bc.y), bc.barrelR),
    eye(footPin, 0.058, 0.05, 'grey'),
    rod(C(bc.mouth + 0.03, bc.y), C(bc.mouth, bc.y), bc.barrelR + 0.012)]);                                            // gland at the mouth
  // valve block bolted to a plate on the post side, on a shelf bracket, its hose fitting on top
  const vz = post.half[2] + 2 * vb.plate[2], vy = postTop - vb.drop, valveFit = C(vb.x, vy + 0.03, vz + 2 * vb.half[2] + 0.02);
  add('valve', 'frame', 'carriage', 'grey', [box(C(vb.x, vy, vz + vb.half[2]), [...vb.half]),
    box(C(vb.x, vy, post.half[2] + vb.plate[2]), [...vb.plate], { mat: 'yellow' }),
    box(C(vb.x, vy - vb.half[1] - 0.01, post.half[2] + 0.045), [vb.half[0], 0.01, 0.045], { mat: 'yellow' }),           // shelf under the block
    ...[-1, 1].flatMap((a) => [-1, 1].map((b) => stud(C(vb.x + a * (vb.plate[0] - 0.015), vy + b * (vb.plate[1] - 0.015), vz + 0.004), w, 0.008, 0.008))),
    ...[-1, 0, 1].map((a) => stud(C(vb.x + a * 0.035, vy - 0.02, vz + 2 * vb.half[2] + 0.006), w, 0.012, 0.011)),         // spool caps on the face
    fit(valveFit)]);

  /* ---- head: inner boom and its flange, boom rod and clevis, the fabricated head frame ---- */
  const ib = L.roughneckBoomInner, hf = L.roughneckHeadFrame, ws = L.roughneckWrenchSide, jc = L.roughneckJawCyl, bf = L.roughneckBoomFlange, sl = L.roughneckSpinSlide;
  const ibTop = ib.at[1] + ib.half[1];
  add('boomInner', 'boom', 'head', 'yellow', [box(H(ib.at[0], ib.at[1]), [...ib.half]),
    // flange plate on the back of the head frame, gussets from it along the top and sides of the boom
    box(H((bf.x[0] + bf.x[1]) / 2, ib.at[1]), [(bf.x[1] - bf.x[0]) / 2, bf.half[0], bf.half[1]]),
    ...[-1, 1].map((q) => plateW(H(bf.x[1] + 0.055, ibTop + 0.045, q * 0.06), -Math.PI / 4, [0.08, 0.006, 0.01])),   // gussets on top, either side of the rod clevis
    plateW(H(bf.x[1] + 0.055, ib.at[1] - ib.half[1] - 0.045), Math.PI / 4, [0.08, 0.006, 0.012]),                    // and under the boom
    ...[-1, 1].map((q) => box(H(bf.x[1] + 0.05, ib.at[1], q * (ib.half[2] + 0.01)), [0.05, ib.half[1] - 0.01, 0.01])),
    ...[-1, 0, 1].flatMap((a) => [-1, 1].map((b) => stud(H(bf.x[1] + 0.007, ib.at[1] + a * (bf.half[0] - 0.025), b * (bf.half[1] - 0.025)), e, 0.014, 0.014)))]);   // six bolt heads
  add('boomHead', 'mount', 'head', 'yellow', clevis(headPin, 0.045, 0.012, ibTop, 0, 0, 'yellow'));
  add('boomRod', 'rod', 'head', 'steel', [rod(headPin.clone().addScaledVector(e, bc.rodLen), headPin.clone(), bc.rodR),
    eye(headPin, 0.05, 0.03, 'steel')]);
  const front = hf.x[0], back = hf.x[1], fx = (front + back) / 2, fd = (back - front) / 2;
  const [hy0, hy1] = hf.y, hym = (hy0 + hy1) / 2, hh = (hy1 - hy0) / 2, fl = hf.flange;
  const hoseTop = H(back + 0.02, 9.6, hf.postZ);
  const frame = [];
  for (const q of [-1, 1]) {
    const [z0, z1] = hf.stileZ, zm = q * (z0 + z1) / 2, zh = (z1 - z0) / 2;
    frame.push(box(H(fx, hym, q * (z1 - 0.008)), [fd, hh, 0.008]));                                     // stile web, outside
    for (const x of [front + fl, back - fl]) frame.push(box(H(x, hym, zm), [fl, hh, zh]));               // stile flanges
    frame.push(box(H(fx, hym, q * hf.postZ), [fd, hh, hf.postHalf]));                                    // inner post
  }
  for (const y of hf.girtY) {
    frame.push(box(H(fx, y, 0), [fd - fl, hf.girtHalf, hf.stileZ[1] - 0.016]));                          // girt between the stiles
    for (const q of [-1, 1]) for (const z of [hf.postZ, (hf.stileZ[0] + hf.stileZ[1]) / 2]) {
      // bolt heads on the front at each joint, above and below the girt
      for (const b of [-1, 1]) frame.push(stud(H(front - 0.005, y + b * (hf.girtHalf - 0.012), q * z), e, 0.01, 0.009));
    }
  }
  // corner gussets in the windows between girts, posts and stiles (on the back face)
  for (let i = 0; i + 1 < hf.girtY.length; i++) {
    const y0 = hf.girtY[i] + hf.girtHalf, y1 = hf.girtY[i + 1] - hf.girtHalf;
    for (const q of [-1, 1]) for (const [yc, s] of [[y0, 1], [y1, -1]]) {
      const zc = q * (hf.stileZ[0] - 0.035), t = s * q * Math.PI / 4;
      frame.push({ type: 'box', centre: H(back - 0.01, yc + s * 0.035, zc), axes: [e.clone(), Y.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t)), w.clone().multiplyScalar(Math.cos(t)).addScaledVector(Y, -Math.sin(t))], half: [0.008, 0.012, 0.05] });
    }
  }
  // spinner slide: two guide rails across the front on stand-off blocks at the stiles and posts
  for (const y of sl.y) {
    frame.push(rod(H(sl.x, y, -sl.half), H(sl.x, y, sl.half), sl.r, { mat: 'steel' }));
    for (const z of [-hf.postZ, hf.postZ, -sl.half + 0.02, sl.half - 0.02]) frame.push(box(H((sl.x + front) / 2, y, z), [(front - sl.x) / 2 + 0.002, 0.025, 0.02]));
  }
  add('headFrame', 'frame', 'head', 'yellow', [...frame,
    fit(hoseTop), ...[RN.lowerY, RN.upperY].map(([y0, y1]) => fit(H(front - 0.02, (y0 + y1) / 2, hf.postZ)))]);
  cylinders.push({ name: 'boom', tool: 'arm', barrel: 'boomBarrel', rod: 'boomRod', foot: 'boomFoot', end: 'boomHead' });

  /* ---- wrenches: each jaw with a bright die, pushed by a cylinder across the wrench frame ---- */
  const dieT = L.roughneckDie, carT = L.roughneckJawCarrier, arc = L.roughneckJawArc;
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, h = (y1 - y0) / 2, r = RN.joint;
    for (const q of [-1, 1]) {
      const d = w.clone().multiplyScalar(q), id = `${n}${q < 0 ? 'L' : 'R'}`, side = q < 0 ? 'left' : 'right';
      const ring = (c, a, profile) => ({ type: 'ring', centre: c, u: d.clone(), v: V().crossVectors(Y, d), n: Y.clone(), a0: -a, a1: a, profile });
      add(`${id}Side`, 'frame', 'head', 'yellow', [box(H(ws.x, y, q * ws.z), [ws.half, h, ws.t])]);
      const foot = H(0, y, q * jc.foot);
      add(`${id}Foot`, 'mount', 'head', 'grey', [box(foot.clone(), [0.035, 0.035, ws.z - ws.t - jc.foot]), pinY(foot, 0.05),
        ...[-1, 1].map((b) => stud(foot.clone().add(V(0, b * 0.055, 0)), Y, 0.012, 0.02))]);   // pin heads
      add(`${id}Barrel`, 'barrel', 'head', 'grey', [rod(foot.clone(), H(0, y, q * jc.mouth), jc.barrelR),
        rod(H(0, y, q * (jc.mouth + 0.025)), H(0, y, q * jc.mouth), jc.barrelR + 0.01)]);   // gland at the mouth
      const c = H(0, 0, q * out), pz = r + jc.pin + out, pin = H(0, y, q * pz);
      const blockZ = r + dieT + carT - 0.009, blockHalf = 0.0175;
      add(`${id}Jaw`, 'jaw', side, 'grey', [
        ring(c, arc, [[r + dieT, y0], [r + dieT + carT, y0], [r + dieT + carT, y1], [r + dieT, y1]]),
        box(H(0, y, q * (blockZ + blockHalf + out)), [0.075, h, blockHalf]),
        box(pin.clone(), [0.03, 0.035, 0.02]), pinY(pin, 0.05),
        ...(q > 0 ? [fit(H(0.095, y, q * (blockZ + blockHalf + out)))] : [])]);
      add(`${id}Die`, 'die', side, 'steel', [ring(c.clone(), arc - 0.1, [[r, y0 + 0.015], [r + dieT + 0.001, y0 + 0.015], [r + dieT + 0.001, y1 - 0.015], [r, y1 - 0.015]])]);
      add(`${id}Rod`, 'rod', side, 'steel', [rod(H(0, y, q * (pz + jc.rodLen)), pin.clone(), jc.rodR)]);
      cylinders.push({ name: id, tool: 'jaws', barrel: `${id}Barrel`, rod: `${id}Rod`, foot: `${id}Foot`, end: `${id}Jaw` });
    }
  }

  /* ---- spinner: two powered rollers each side on axles between an upper and lower arm ---- */
  const [s0, s1] = RN.spinY, R = RN.body + RN.roller;
  for (const q of [-1, 1]) {
    const S = q < 0 ? 'L' : 'R', side = q < 0 ? 'left' : 'right', c = R + out;
    const axes = [-RN.rollerX, RN.rollerX].map((x) => ({ x, z: q * (Math.sqrt(R * R - x * x) + out) }));
    // arms from the rollers back to a carrier plate that rides the two guide rails on sleeves, so the
    // arm is held by the head frame through its whole travel
    const az = q * (c + 0.03), [cx0, cx1] = sl.carrierX, ch = sl.carrierHalf;
    add(`spin${S}Arm`, 'spinner', side, 'grey', [
      ...[s1 + 0.04, s0 - 0.04].map((y) => box(H((cx0 - 0.07) / 2, y, az), [(cx0 + 0.07) / 2, 0.025, 0.05])),
      box(H(cx0 + 0.0125, (s0 + s1) / 2, az), [0.0125, (s1 - s0) / 2 + 0.065, ch]),
      ...sl.y.flatMap((y) => [rod(H(sl.x, y, az - ch), H(sl.x, y, az + ch), sl.r + 0.011), box(H((cx0 + 0.025 + sl.x) / 2, y, az), [(sl.x - cx0 - 0.025) / 2 + 0.002, 0.018, ch - 0.01])]),
      ...axes.flatMap(({ x, z }) => [rod(H(x, s0 - 0.065, z), H(x, s1 + 0.065, z), 0.016), rod(H(x, s1 + 0.065, z), H(x, s1 + 0.175, z), 0.035)])]);   // axles and motors
    axes.forEach(({ x, z }, i) => {
      const AB = i ? 'B' : 'A';
      add(`spin${S}${AB}`, 'roller', side, 'roller', [rod(H(x, s0, z), H(x, s1, z), RN.roller)]);
      // a stripe each side of the roller, standing just proud of its surface so it never fights it for depth
      const stripes = [0, Math.PI].map((a0) => {
        const a = p.spin + a0, rad = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
        const tan = V().crossVectors(Y, rad);
        return { type: 'box', centre: H(x, (s0 + s1) / 2, z).addScaledVector(rad, RN.roller + L.roughneckMarkProud - 0.006), axes: [rad, Y.clone(), tan], half: [0.006, (s1 - s0) / 2 - 0.004, 0.006] };
      });
      add(`mark${S}${AB}`, 'mark', `mark${S}${AB}`, 'mark', stripes);
    });
  }

  /* ---- hoses: along the boom to the head, and from the head to each right hand jaw ---- */
  const hose = (name, tool, h0, h1, d0, d1, r) => {
    const cv = new THREE.CubicBezierCurve3(h0, h0.clone().add(d0), h1.clone().add(d1), h1), qs = cv.getPoints(16);
    add(name, 'hose', 'hose', 'hose', qs.slice(1).map((b, i) => rod(qs[i], b, r)), { tool, ends: [h0.clone(), h1.clone()] });
  };
  const [sagWell, sagFar] = L.roughneckBoomHoseSag;
  const sag = lerp(sagWell, sagFar, (p.reach - L.roughneckReach) / (RN.far - L.roughneckReach));
  hose('boomHose', 'arm', valveFit, hoseTop, V(0, sag, 0).addScaledVector(w, 0.12), V(0, 0.25, 0).addScaledVector(e, 0.25), 0.018);
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, z1 = RN.joint + dieT + carT - 0.009 + 0.0175 + out;
    hose(`${n}JawHose`, 'jaws', H(front - 0.02, y, hf.postZ), H(0.095, y, z1), V(0, 0.1, 0).addScaledVector(e, -0.06), V(0, 0.08, 0).addScaledVector(e, 0.1), 0.01);
  }
  return { parts, cylinders, pose: p };
}
