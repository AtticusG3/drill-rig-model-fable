import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';

/**
 * Power slips, their bowl and lift cylinders as plain primitives (same types as elevatorShape.js,
 * plus rod: { type, a, b, r }). Pure: no meshes, no browser APIs. Each segment slides up the bowl
 * taper, so it lifts and spreads in one straight line, and its cylinder lies parallel to that line.
 * Joints the checks read from the drawn primitives: prims marked joint 'pin' are centred on a
 * cylinder pin (the rod end block on each crosshead, the cross pin in each barrel mount) and prims
 * marked joint 'fitting' are centred on a hose end (on the first crosshead and on the bowl flange).
 */
export const SLIPS = {
  taperDeg: L.slipsTaperDeg, pipeR: L.slipsPipeR, toe: L.slipsToe, setTop: L.slipsSetTop, height: L.slipsHeight, lift: L.slipsLift,
  halfArc: L.slipsHalfArc, mids: L.slipsMids, handleDrop: L.slipsHandleDrop, slotHalf: L.slipsSlotHalf, wellHalf: L.slipsWellHalf,
  bowlBottom: L.slipsBowlBottom, bowlOuter: L.slipsBowlOuter, flangeOuter: L.slipsFlangeOuter, armHalf: L.slipsArmHalf,
  cylR: L.slipsCylR, mountSide: L.slipsMountSide, barrelR: L.slipsBarrelR, rodR: L.slipsRodR, barrelLen: L.slipsBarrelLen, rodLen: L.slipsRodLen,
  headY: L.slipsHeadY, riserIn: L.slipsRiserIn, riserHalf: L.slipsRiserHalf, crossHalf: L.slipsCrossHalf, headHalf: L.slipsHeadHalf,
  hoseFitOut: L.slipsHoseFitOut, hoseFitHalf: L.slipsHoseFitHalf, hoseBase: L.slipsHoseBase, hoseBaseHalf: L.slipsHoseBaseHalf,
  hoseRise: L.slipsHoseRise, hoseReach: L.slipsHoseReach, hoseSag: L.slipsHoseSag, hoseR: L.slipsHoseR,
};
/** Parts every slips shape must have (the checks fail if one is missing). */
export const SLIPS_REQUIRED_KINDS = ['segment', 'die', 'handle', 'arm', 'rod', 'barrel', 'mount', 'bowl', 'hose'];
const G = SLIPS, D = Math.PI / 180, T = Math.tan(G.taperDeg * D), Y = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const bottom = G.setTop - G.height;
export const backR = (y) => G.pipeR + G.toe + T * (y - bottom);
const rod = (a, b, r) => ({ type: 'rod', a, b, r });

export function slipsShape(s) {
  const k = 1 - Math.min(1, Math.max(0, s.slips)), up = G.lift * k, out = T * up, parts = [];
  G.mids.forEach((deg, i) => {
    const a = deg * D, e = V(Math.cos(a), 0, Math.sin(a)), w = V(-Math.sin(a), 0, Math.cos(a));
    const at = (r, y, t = 0) => V(0, y, 0).addScaledVector(e, r).addScaledVector(w, t);
    const ring = (c, half, profile) => ({ type: 'ring', centre: c, u: e.clone(), v: w.clone(), n: Y.clone(), a0: -half * D, a1: half * D, profile });
    const bt = G.setTop - G.handleDrop, c = at(out, up), group = `segment${i}`;
    const die = G.pipeR + 0.014;
    parts.push({ name: `segment${i}`, kind: 'segment', group, prims: [ring(c, G.halfArc, [[die, bottom], [backR(bottom), bottom], [backR(bt), bt], [die, bt]])] });
    parts.push({ name: `die${i}`, kind: 'die', group, prims: [ring(c.clone(), G.halfArc - 1, [[G.pipeR, bottom + 0.02], [die, bottom + 0.02], [die, bt - 0.01], [G.pipeR, bt - 0.01]])] });
    const hr = out + 0.112, hy = G.setTop - 0.009 + up;
    parts.push({ name: `handle${i}`, kind: 'handle', group, prims: [-1, 1].flatMap((q) => [
      rod(at(hr, hy, q * 0.05), at(hr, hy, q * 0.105), 0.009), rod(at(hr, hy, q * 0.05), at(hr, bt + up - 0.005, q * 0.05), 0.009), rod(at(hr, hy, q * 0.105), at(hr, bt + up - 0.005, q * 0.105), 0.009)]) });
    // arm out through the bowl slot, a riser up from its outer end and a crosshead out to the rod
    // end pin, so the rod works above the table where it can be seen
    const ay = G.setTop - G.armHalf[1] - 0.002 + up, r0 = backR(bt) - 0.03 + out, r1 = G.cylR - G.riserIn + 0.02 + out;
    const pin = at(G.cylR + out, G.headY + up), setPin = at(G.cylR, G.headY), rr = G.cylR - G.riserIn + out;
    parts.push({ name: `arm${i}`, kind: 'arm', group, prims: [
      { type: 'box', centre: at((r0 + r1) / 2, ay), axes: [e.clone(), Y.clone(), w.clone()], half: [(r1 - r0) / 2, G.armHalf[1], G.armHalf[0]] },
      { type: 'box', centre: at(rr, (ay + pin.y) / 2), axes: [e.clone(), Y.clone(), w.clone()], half: [G.riserHalf, (pin.y - ay) / 2 + G.armHalf[1] - 0.002, G.armHalf[0]] },
      { type: 'box', centre: at(rr + G.riserIn / 2, pin.y), axes: [e.clone(), Y.clone(), w.clone()], half: [G.riserIn / 2, G.crossHalf, G.armHalf[0]] },
      { type: 'box', centre: pin.clone(), axes: [e.clone(), Y.clone(), w.clone()], half: [...G.headHalf], joint: 'pin' }] });
    const dir = V(0, 1, 0).addScaledVector(e, T).normalize();
    const base = setPin.clone().addScaledVector(dir, -G.barrelLen - 0.03);
    parts.push({ name: `rod${i}`, kind: 'rod', group, prims: [rod(pin.clone().addScaledVector(dir, -G.rodLen), pin.clone(), G.rodR)] });
    parts.push({ name: `barrel${i}`, kind: 'barrel', group: 'fixed', prims: [rod(base, base.clone().addScaledVector(dir, G.barrelLen), G.barrelR)] });
    // barrel mount: a cross pin through the barrel foot, carried by two straps from the bowl flange
    const strapR = Math.hypot(base.x, base.z), side = G.mountSide, flangeLow = L.rotaryTopY - 0.04;
    const strapTop = Math.sqrt(strapR * strapR + side * side) < G.flangeOuter ? flangeLow : base.y;
    parts.push({ name: `mount${i}`, kind: 'mount', group: 'fixed', prims: [
      { type: 'box', centre: base.clone(), axes: [e.clone(), Y.clone(), w.clone()], half: [0.018, 0.018, side + 0.012], joint: 'pin' },
      ...[-1, 1].map((q) => ({ type: 'box', centre: at(strapR, (strapTop + base.y - 0.03) / 2, q * side), axes: [e.clone(), Y.clone(), w.clone()], half: [0.03, (strapTop - base.y + 0.03) / 2, 0.012] }))] });
  });
  // fixed bowl: three tapered pads between the arm slots, on a flange with a well for each cylinder
  for (let i = 0; i < 3; i++) {
    const a = (G.mids[i] + 60) * D, u = V(Math.cos(a), 0, Math.sin(a)), v = V(-Math.sin(a), 0, Math.cos(a)), o = V(0, 0, 0), top = L.rotaryTopY;
    const pad = (half, profile) => ({ type: 'ring', centre: o.clone(), u: u.clone(), v: v.clone(), n: Y.clone(), a0: -half * D, a1: half * D, profile });
    parts.push({ name: `bowl${i}`, kind: 'bowl', group: 'fixed', prims: [
      pad(60 - G.slotHalf, [[backR(G.bowlBottom), G.bowlBottom], [G.bowlOuter - 0.05, G.bowlBottom], [G.bowlOuter, top - 0.2], [G.bowlOuter, top], [backR(top), top]]),
      pad(60 - G.wellHalf, [[G.bowlOuter - 0.005, top - 0.04], [G.flangeOuter, top - 0.04], [G.flangeOuter, top], [G.bowlOuter - 0.005, top]])] });
  }
  // hose above the table: a fitting block on the bowl flange to a fitting on the first crosshead
  const arm = parts.find((q) => q.name === 'arm0'), a = G.mids[0] * D, e = V(Math.cos(a), 0, Math.sin(a)), w = V(-Math.sin(a), 0, Math.cos(a));
  const head = arm.prims.find((q) => q.joint === 'pin');
  const h1 = head.centre.clone().addScaledVector(w, G.hoseFitOut), fh = G.hoseFitHalf;
  arm.prims.push({ type: 'box', centre: h1.clone(), axes: [e.clone(), Y.clone(), w.clone()], half: [fh, fh, fh], joint: 'fitting' });
  const h0 = V(0, L.rotaryTopY + G.hoseBase[2], 0).addScaledVector(e, G.hoseBase[0]).addScaledVector(w, G.hoseBase[1]);
  const bowl = parts.find((q) => q.kind === 'bowl' && Math.abs(Math.atan2(h0.z, h0.x) - Math.atan2(q.prims[1].u.z, q.prims[1].u.x)) < Math.PI / 3);
  bowl.prims.push({ type: 'box', centre: h0.clone(), axes: [e.clone(), Y.clone(), w.clone()], half: [...G.hoseBaseHalf], joint: 'fitting' });
  const pts = [];
  const curve = new THREE.CubicBezierCurve3(h0, h0.clone().add(V(0, G.hoseRise, 0)), h1.clone().addScaledVector(w, G.hoseReach).add(V(0, G.hoseSag * (1 - k), 0)), h1);
  for (let n = 0; n <= 16; n++) pts.push(curve.getPoint(n / 16));
  parts.push({ name: 'hose', kind: 'hose', group: 'hose', ends: [h0.clone(), h1.clone()], prims: pts.slice(1).map((p, i) => rod(pts[i], p, G.hoseR)) });
  return { parts };
}
