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
  const RD = L.roughneckDetail;
  const pinZ = (c, half) => rod(c.clone().addScaledVector(w, -half), c.clone().addScaledVector(w, half), RD.pinR, { mat: 'steel', joint: 'pin' });   // cross pin along z
  const pinY = (c, half) => rod(c.clone().add(V(0, -half, 0)), c.clone().add(V(0, half, 0)), RD.pinYR, { mat: 'steel', joint: 'pin' });             // pin along y
  const fit = (c, x = {}) => box(c, [RD.fitHalf, RD.fitHalf, RD.fitHalf], { mat: 'steel', joint: 'fitting', ...x });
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
  const pg = RD.postGusset;
  add('base', 'frame', 'carriage', 'yellow', [B(L.roughneckBase),
    ...[-1, 1].map((q) => box(C(post.at[0], post.at[1] - post.half[1] + pg[1], q * (post.half[2] + pg[2])), [...pg]))]);   // gussets up the post
  add('post', 'frame', 'carriage', 'yellow', [B(post)]);
  // slewing ring: a wide outer race on the post top, a narrower turning race under the boom, the
  // seal line between them and a ring of bolt heads on the outer race
  const bx = post.at[0], bb = RD.bearingBolt;
  add('bearing', 'frame', 'carriage', 'grey', [
    rod(C(bx, sb.lower[0]), C(bx, sb.lower[1]), sb.lowerR),
    rod(C(bx, sb.upper[0]), C(bx, sb.upper[1]), sb.upperR),
    rod(C(bx, sb.lower[1] - RD.bearingCoreOver), C(bx, sb.upper[0] + RD.bearingCoreOver), sb.coreR, { mat: 'steel' }),
    ...Array.from({ length: sb.bolts }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / sb.bolts; return stud(C(bx + sb.boltR * Math.cos(a), sb.lower[1] + bb.up, sb.boltR * Math.sin(a)), Y, bb.len, bb.r); })]);
  const bcol = RD.boomCollar, bst = RD.boomStiffener;
  add('boomOuter', 'boom', 'carriage', 'yellow', [B(ob),
    box(C(ob.at[0] - ob.half[0] + bcol.half, ob.at[1]), [bcol.half, ob.half[1] + bcol.pad, ob.half[2] + bcol.pad], grey),          // collar at the mouth
    ...[-1, 1].map((q) => box(C(ob.at[0], ob.at[1], q * (ob.half[2] + bst.t)), [ob.half[0] - bst.inset, bst.half, bst.t]))]);   // side stiffeners
  const footPin = C(bc.foot, bc.y), headPin = H(bc.head, bc.y);
  // clevis plates either side of an eye, pin through both with a head each side
  const cv = RD.clevis;
  const clevis = (pin, plateZ, plateT, under, eyeR, eyeHalf, mat) => [
    // plates stop just above the pin, so the eye between them shows over their tops
    ...[-1, 1].map((q) => box(pin.clone().add(V(0, (under - pin.y) / 2 + cv.over / 2, 0)).addScaledVector(w, q * plateZ), [cv.half, (pin.y + cv.over - under) / 2, plateT], { mat })),
    pinZ(pin, plateZ + plateT + cv.pinOver),
    ...[-1, 1].map((q) => stud(pin.clone().addScaledVector(w, q * (plateZ + plateT + cv.headLen / 2)), w, cv.headLen, cv.headR)),
  ];
  const eye = (pin, r, half, mat) => ({ type: 'ring', centre: pin.clone(), u: e.clone(), v: Y.clone(), n: w.clone(), a0: 0, a1: 2 * Math.PI, profile: [[RD.eyeBore, -half], [r, -half], [r, half], [RD.eyeBore, half]], mat });
  add('boomFoot', 'mount', 'carriage', 'yellow', clevis(footPin, RD.footClevis.z, RD.footClevis.t, ob.at[1] + ob.half[1], 0, 0, 'yellow'));
  add('boomBarrel', 'barrel', 'carriage', 'grey', [rod(footPin.clone(), C(bc.mouth, bc.y), bc.barrelR),
    eye(footPin, RD.footEye.r, RD.footEye.half, 'grey'),
    rod(C(bc.mouth + RD.gland.len, bc.y), C(bc.mouth, bc.y), bc.barrelR + RD.gland.pad)]);                                            // gland at the mouth
  // valve block bolted to a plate on the post side, on a shelf bracket, its hose fitting on top
  const vf = RD.valveFit, vs = RD.valveShelf, vbt = RD.valveBolt, vsp = RD.valveSpool;
  const vz = post.half[2] + 2 * vb.plate[2], vy = postTop - vb.drop, valveFit = C(vb.x, vy + vf.up, vz + 2 * vb.half[2] + vf.out);
  add('valve', 'frame', 'carriage', 'grey', [box(C(vb.x, vy, vz + vb.half[2]), [...vb.half]),
    box(C(vb.x, vy, post.half[2] + vb.plate[2]), [...vb.plate], { mat: 'yellow' }),
    box(C(vb.x, vy - vb.half[1] - vs.t, post.half[2] + vs.d), [vb.half[0], vs.t, vs.d], { mat: 'yellow' }),           // shelf under the block
    ...[-1, 1].flatMap((a) => [-1, 1].map((b) => stud(C(vb.x + a * (vb.plate[0] - vbt.inset), vy + b * (vb.plate[1] - vbt.inset), vz + vbt.out), w, vbt.len, vbt.r))),
    ...[-1, 0, 1].map((a) => stud(C(vb.x + a * vsp.pitch, vy - vsp.down, vz + 2 * vb.half[2] + vsp.len / 2), w, vsp.len, vsp.r)),         // spool caps on the face
    fit(valveFit)]);

  /* ---- head: inner boom and its flange, boom rod and clevis, the fabricated head frame ---- */
  const ib = L.roughneckBoomInner, hf = L.roughneckHeadFrame, ws = L.roughneckWrenchSide, jc = L.roughneckJawCyl, bf = L.roughneckBoomFlange, sl = L.roughneckSpinSlide;
  const ibTop = ib.at[1] + ib.half[1], fg = RD.flangeGusset, fc = RD.flangeCheek, fb = RD.flangeBolt;
  add('boomInner', 'boom', 'head', 'yellow', [box(H(ib.at[0], ib.at[1]), [...ib.half]),
    // flange plate on the back of the head frame, gussets from it along the top and sides of the boom
    box(H((bf.x[0] + bf.x[1]) / 2, ib.at[1]), [(bf.x[1] - bf.x[0]) / 2, bf.half[0], bf.half[1]]),
    ...[-1, 1].map((q) => plateW(H(bf.x[1] + fg.x, ibTop + fg.up, q * fg.z), -Math.PI / 4, [...fg.half])),   // gussets on top, either side of the rod clevis
    plateW(H(bf.x[1] + fg.x, ib.at[1] - ib.half[1] - fg.up), Math.PI / 4, [fg.half[0], fg.half[1], fg.underT]),                    // and under the boom
    ...[-1, 1].map((q) => box(H(bf.x[1] + fc.x, ib.at[1], q * (ib.half[2] + fc.t)), [fc.x, ib.half[1] - fc.t, fc.t])),
    ...[-1, 0, 1].flatMap((a) => [-1, 1].map((b) => stud(H(bf.x[1] + fb.out, ib.at[1] + a * (bf.half[0] - fb.inset), b * (bf.half[1] - fb.inset)), e, fb.len, fb.r)))]);   // six bolt heads
  add('boomHead', 'mount', 'head', 'yellow', clevis(headPin, RD.headClevis.z, RD.headClevis.t, ibTop, 0, 0, 'yellow'));
  add('boomRod', 'rod', 'head', 'steel', [rod(headPin.clone().addScaledVector(e, bc.rodLen), headPin.clone(), bc.rodR),
    eye(headPin, RD.rodEye.r, RD.rodEye.half, 'steel')]);
  const front = hf.x[0], back = hf.x[1], fx = (front + back) / 2, fd = (back - front) / 2;
  const [hy0, hy1] = hf.y, hym = (hy0 + hy1) / 2, hh = (hy1 - hy0) / 2, fl = hf.flange;
  const hoseTop = H(back + RD.fitHalf, hf.hoseTopY, hf.postZ);
  const frame = [], sw = RD.stileWeb, fbt = RD.frameBolt, fgs = RD.frameGusset, rb = RD.railBlock;
  for (const q of [-1, 1]) {
    const [z0, z1] = hf.stileZ, zm = q * (z0 + z1) / 2, zh = (z1 - z0) / 2;
    frame.push(box(H(fx, hym, q * (z1 - sw)), [fd, hh, sw]));                                     // stile web, outside
    for (const x of [front + fl, back - fl]) frame.push(box(H(x, hym, zm), [fl, hh, zh]));               // stile flanges
    frame.push(box(H(fx, hym, q * hf.postZ), [fd, hh, hf.postHalf]));                                    // inner post
  }
  for (const y of hf.girtY) {
    frame.push(box(H(fx, y, 0), [fd - fl, hf.girtHalf, hf.stileZ[1] - 2 * sw]));                          // girt between the stiles
    for (const q of [-1, 1]) for (const z of [hf.postZ, (hf.stileZ[0] + hf.stileZ[1]) / 2]) {
      // bolt heads on the front at each joint, above and below the girt
      for (const b of [-1, 1]) frame.push(stud(H(front - fbt.len / 2, y + b * (hf.girtHalf - fbt.inset), q * z), e, fbt.len, fbt.r));
    }
  }
  // corner gussets in the windows between girts, posts and stiles (on the back face)
  for (let i = 0; i + 1 < hf.girtY.length; i++) {
    const y0 = hf.girtY[i] + hf.girtHalf, y1 = hf.girtY[i + 1] - hf.girtHalf;
    for (const q of [-1, 1]) for (const [yc, s] of [[y0, 1], [y1, -1]]) {
      const zc = q * (hf.stileZ[0] - fgs.in), t = s * q * Math.PI / 4;
      frame.push({ type: 'box', centre: H(back - fgs.back, yc + s * fgs.in, zc), axes: [e.clone(), Y.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t)), w.clone().multiplyScalar(Math.cos(t)).addScaledVector(Y, -Math.sin(t))], half: [...fgs.half] });
    }
  }
  // spinner slide: two guide rails across the front on stand-off blocks at the stiles and posts
  for (const y of sl.y) {
    frame.push(rod(H(sl.x, y, -sl.half), H(sl.x, y, sl.half), sl.r, { mat: 'steel' }));
    for (const z of [-hf.postZ, hf.postZ, -sl.half + rb.in, sl.half - rb.in]) frame.push(box(H((sl.x + front) / 2, y, z), [(front - sl.x) / 2 + rb.over, rb.half[0], rb.half[1]]));
  }
  add('headFrame', 'frame', 'head', 'yellow', [...frame,
    fit(hoseTop), ...[RN.lowerY, RN.upperY].map(([y0, y1]) => fit(H(front - RD.fitHalf, (y0 + y1) / 2, hf.postZ)))]);
  cylinders.push({ name: 'boom', tool: 'arm', barrel: 'boomBarrel', rod: 'boomRod', foot: 'boomFoot', end: 'boomHead' });

  /* ---- wrenches: each jaw with a bright die, pushed by a cylinder across the wrench frame ---- */
  const dieT = L.roughneckDie, carT = L.roughneckJawCarrier, arc = L.roughneckJawArc;
  const jf = RD.jawFoot, jg = RD.jawGland, jb = RD.jawBlock, dt = RD.dieTrim;
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, h = (y1 - y0) / 2, r = RN.joint;
    for (const q of [-1, 1]) {
      const d = w.clone().multiplyScalar(q), id = `${n}${q < 0 ? 'L' : 'R'}`, side = q < 0 ? 'left' : 'right';
      const ring = (c, a, profile) => ({ type: 'ring', centre: c, u: d.clone(), v: V().crossVectors(Y, d), n: Y.clone(), a0: -a, a1: a, profile });
      add(`${id}Side`, 'frame', 'head', 'yellow', [box(H(ws.x, y, q * ws.z), [ws.half, h, ws.t])]);
      const foot = H(0, y, q * jc.foot);
      add(`${id}Foot`, 'mount', 'head', 'grey', [box(foot.clone(), [jf.half, jf.half, ws.z - ws.t - jc.foot]), pinY(foot, jf.pinHalf),
        ...[-1, 1].map((b) => stud(foot.clone().add(V(0, b * jf.headY, 0)), Y, jf.headLen, jf.headR))]);   // pin heads
      add(`${id}Barrel`, 'barrel', 'head', 'grey', [rod(foot.clone(), H(0, y, q * jc.mouth), jc.barrelR),
        rod(H(0, y, q * (jc.mouth + jg.len)), H(0, y, q * jc.mouth), jc.barrelR + jg.pad)]);   // gland at the mouth
      const c = H(0, 0, q * out), pz = r + jc.pin + out, pin = H(0, y, q * pz);
      const blockZ = r + dieT + carT - jb.in, blockHalf = jb.half[1];
      add(`${id}Jaw`, 'jaw', side, 'grey', [
        ring(c, arc, [[r + dieT, y0], [r + dieT + carT, y0], [r + dieT + carT, y1], [r + dieT, y1]]),
        box(H(0, y, q * (blockZ + blockHalf + out)), [jb.half[0], h, blockHalf]),
        box(pin.clone(), [...RD.jawPinBlock]), pinY(pin, jf.pinHalf),
        ...(q > 0 ? [fit(H(RD.jawFitX, y, q * (blockZ + blockHalf + out)))] : [])]);
      add(`${id}Die`, 'die', side, 'steel', [ring(c.clone(), arc - dt.arc, [[r, y0 + dt.y], [r + dieT + dt.proud, y0 + dt.y], [r + dieT + dt.proud, y1 - dt.y], [r, y1 - dt.y]])]);
      add(`${id}Rod`, 'rod', side, 'steel', [rod(H(0, y, q * (pz + jc.rodLen)), pin.clone(), jc.rodR)]);
      cylinders.push({ name: id, tool: 'jaws', barrel: `${id}Barrel`, rod: `${id}Rod`, foot: `${id}Foot`, end: `${id}Jaw` });
    }
  }

  /* ---- spinner: two powered rollers each side on axles between an upper and lower arm ---- */
  const [s0, s1] = RN.spinY, R = RN.body + RN.roller, sa = RD.spinArm, sc = RD.spinCarrier, ax = RD.spinAxle, st = RD.stripe;
  for (const q of [-1, 1]) {
    const S = q < 0 ? 'L' : 'R', side = q < 0 ? 'left' : 'right', c = R + out;
    const axes = [-RN.rollerX, RN.rollerX].map((x) => ({ x, z: q * (Math.sqrt(R * R - x * x) + out) }));
    // arms from the rollers back to a carrier plate that rides the two guide rails on sleeves, so the
    // arm is held by the head frame through its whole travel
    const az = q * (c + sa.out), [cx0, cx1] = sl.carrierX, ch = sl.carrierHalf;
    add(`spin${S}Arm`, 'spinner', side, 'grey', [
      ...[s1 + sa.past, s0 - sa.past].map((y) => box(H((cx0 - sa.back) / 2, y, az), [(cx0 + sa.back) / 2, sa.half[0], sa.half[1]])),
      box(H(cx0 + sc.t, (s0 + s1) / 2, az), [sc.t, (s1 - s0) / 2 + sc.pad, ch]),
      ...sl.y.flatMap((y) => [rod(H(sl.x, y, az - ch), H(sl.x, y, az + ch), sl.r + sc.sleevePad), box(H((cx0 + 2 * sc.t + sl.x) / 2, y, az), [(sl.x - cx0 - 2 * sc.t) / 2 + sc.armOver, sc.armHalf, ch - sc.armIn])]),
      ...axes.flatMap(({ x, z }) => [rod(H(x, s0 - ax.past, z), H(x, s1 + ax.past, z), ax.r), rod(H(x, s1 + ax.past, z), H(x, s1 + ax.motorTop, z), ax.motorR)])]);   // axles and motors
    axes.forEach(({ x, z }, i) => {
      const AB = i ? 'B' : 'A';
      add(`spin${S}${AB}`, 'roller', side, 'roller', [rod(H(x, s0, z), H(x, s1, z), RN.roller)]);
      // a stripe each side of the roller, standing just proud of its surface so it never fights it for depth.
      // Positive spin turns the pipe to the right (clockwise from above), so the rollers turn to the left
      const stripes = [0, Math.PI].map((a0) => {
        const a = a0 - p.spin, rad = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
        const tan = V().crossVectors(Y, rad);
        return { type: 'box', centre: H(x, (s0 + s1) / 2, z).addScaledVector(rad, RN.roller + L.roughneckMarkProud - st.half), axes: [rad, Y.clone(), tan], half: [st.half, (s1 - s0) / 2 - st.trim, st.half] };
      });
      add(`mark${S}${AB}`, 'mark', `mark${S}${AB}`, 'mark', stripes);
    });
  }

  /* ---- hoses: along the boom to the head, and from the head to each right hand jaw ---- */
  const hose = (name, tool, h0, h1, d0, d1, r) => {
    const cv = new THREE.CubicBezierCurve3(h0, h0.clone().add(d0), h1.clone().add(d1), h1), qs = cv.getPoints(RD.hoseSegs);
    add(name, 'hose', 'hose', 'hose', qs.slice(1).map((b, i) => rod(qs[i], b, r)), { tool, ends: [h0.clone(), h1.clone()] });
  };
  const [sagWell, sagFar] = L.roughneckBoomHoseSag, bh = RD.boomHose, jh = RD.jawHose;
  const sag = lerp(sagWell, sagFar, (p.reach - L.roughneckReach) / (RN.far - L.roughneckReach));
  hose('boomHose', 'arm', valveFit, hoseTop, V(0, sag, 0).addScaledVector(w, bh.side), V(0, bh.up, 0).addScaledVector(e, bh.back), bh.r);
  for (const [n, [y0, y1]] of [['lower', RN.lowerY], ['upper', RN.upperY]]) {
    const y = (y0 + y1) / 2, z1 = RN.joint + dieT + carT - jb.in + jb.half[1] + out;
    hose(`${n}JawHose`, 'jaws', H(front - RD.fitHalf, y, hf.postZ), H(RD.jawFitX, y, z1), V(0, jh.up0, 0).addScaledVector(e, -jh.back0), V(0, jh.up1, 0).addScaledVector(e, jh.back1), jh.r);
  }
  return { parts, cylinders, pose: p };
}
