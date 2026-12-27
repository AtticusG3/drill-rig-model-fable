import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';

/**
 * Power slips, their bowl and lift cylinders as plain primitives (same types as elevatorShape.js,
 * plus rod: { type, a, b, r }). Pure: no meshes, no browser APIs. Each segment slides up the bowl
 * taper, so it lifts and spreads in one straight line, and its cylinder lies parallel to that line.
 */
export const SLIPS = {
  taperDeg: L.slipsTaperDeg, pipeR: L.slipsPipeR, toe: L.slipsToe, setTop: L.slipsSetTop, height: L.slipsHeight, lift: L.slipsLift,
  halfArc: L.slipsHalfArc, mids: L.slipsMids, handleDrop: L.slipsHandleDrop, slotHalf: L.slipsSlotHalf, wellHalf: L.slipsWellHalf,
  bowlBottom: L.slipsBowlBottom, bowlOuter: L.slipsBowlOuter, flangeOuter: L.slipsFlangeOuter, armHalf: L.slipsArmHalf,
  cylR: L.slipsCylR, barrelR: L.slipsBarrelR, rodR: L.slipsRodR, barrelLen: L.slipsBarrelLen, rodLen: L.slipsRodLen, pinDrop: L.slipsPinDrop,
};
/** Parts every slips shape must have (the checks fail if one is missing). */
export const SLIPS_REQUIRED_KINDS = ['segment', 'die', 'handle', 'arm', 'rod', 'barrel', 'bowl', 'hose'];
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
    // arm through the bowl slot to the rod end pin
    const ay = G.setTop - G.armHalf[1] - 0.002 + up, r0 = backR(bt) - 0.03 + out, r1 = G.cylR + 0.03 + out;
    parts.push({ name: `arm${i}`, kind: 'arm', group, prims: [{ type: 'box', centre: at((r0 + r1) / 2, ay), axes: [e.clone(), Y.clone(), w.clone()], half: [(r1 - r0) / 2, G.armHalf[1], G.armHalf[0]] }] });
    const dir = V(0, 1, 0).addScaledVector(e, T).normalize();
    const pin = at(G.cylR + out, ay - G.pinDrop), setPin = at(G.cylR, G.setTop - G.armHalf[1] - 0.002 - G.pinDrop);
    const base = setPin.clone().addScaledVector(dir, -G.barrelLen - 0.03);
    parts.push({ name: `rod${i}`, kind: 'rod', group, prims: [rod(pin.clone().addScaledVector(dir, -G.rodLen), pin, G.rodR)], pin });
    parts.push({ name: `barrel${i}`, kind: 'barrel', group: 'fixed', prims: [rod(base, base.clone().addScaledVector(dir, G.barrelLen), G.barrelR)], pin: base });
  });
  // fixed bowl: three tapered pads between the arm slots, on a flange with a well for each cylinder
  for (let i = 0; i < 3; i++) {
    const a = (G.mids[i] + 60) * D, u = V(Math.cos(a), 0, Math.sin(a)), v = V(-Math.sin(a), 0, Math.cos(a)), o = V(0, 0, 0), top = L.rotaryTopY;
    const pad = (half, profile) => ({ type: 'ring', centre: o.clone(), u: u.clone(), v: v.clone(), n: Y.clone(), a0: -half * D, a1: half * D, profile });
    parts.push({ name: `bowl${i}`, kind: 'bowl', group: 'fixed', prims: [
      pad(60 - G.slotHalf, [[backR(G.bowlBottom), G.bowlBottom], [G.bowlOuter - 0.05, G.bowlBottom], [G.bowlOuter, top - 0.2], [G.bowlOuter, top], [backR(top), top]]),
      pad(60 - G.wellHalf, [[G.bowlOuter - 0.005, top - 0.04], [G.flangeOuter, top - 0.04], [G.flangeOuter, top], [G.bowlOuter - 0.005, top]])] });
  }
  // hydraulic line from a fitting under the flange to the first arm
  const arm = parts.find((q) => q.name === 'arm0').prims[0], a = G.mids[0] * D, e = V(Math.cos(a), 0, Math.sin(a)), w = V(-Math.sin(a), 0, Math.cos(a));
  const h1 = arm.centre.clone().addScaledVector(e, arm.half[0] - 0.02).addScaledVector(w, G.armHalf[0]);
  const h0 = V(0, L.rotaryTopY - 0.12, 0).addScaledVector(e, 0.47).addScaledVector(w, 0.11);
  const sag = 0.10 + 0.05 * (1 - k), pts = [];
  const curve = new THREE.CubicBezierCurve3(h0, h0.clone().add(V(0, -sag, 0)), h1.clone().addScaledVector(w, 0.07).add(V(0, -sag, 0)), h1);
  for (let i = 0; i <= 16; i++) pts.push(curve.getPoint(i / 16));
  parts.push({ name: 'hose', kind: 'hose', group: 'hose', ends: [h0, h1], prims: pts.slice(1).map((p, i) => rod(pts[i], p, 0.012)) });
  return { parts };
}
