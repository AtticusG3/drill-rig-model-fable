import { LAYOUT as L } from './layout.js';

/*
 * Plain geometry for fixed rig structure that both the view and the checks need: the fingerboard and
 * racking board, and the standpipe clamps. Numbers only (no meshes), so the clearance check measures
 * exactly what the view draws. Everything comes from src/layout.js.
 */

const bayH = (L.mastTopY - L.mastBaseY) / L.mastBays;
/** Mast half width in X at bay coordinate i (0 at the base, mastBays at the top). */
export const mastHalfXAt = (i) => L.mastBaseHalfX + (L.mastTopHalfX - L.mastBaseHalfX) * (i / L.mastBays);
/** Mast half width in X at height y. */
export const mastHalfXAtY = (y) => mastHalfXAt((y - L.mastBaseY) / bayH);

/**
 * Fingerboard and racking board on the mast face the stands rack against (`fingerboardFaceZ`).
 * Fingers are level steel box sections along X from the backbone at the side rail to the centre lane,
 * one either side of every stand row. Each bank of fingers joins a backbone beam at its outer end; the
 * backbones and the walkway sit on girders below deck level that end on the mast legs at end plates,
 * with knee braces from a leg node up to the girders. Nothing solid lies under the finger slots.
 * Every solid part is an axis-aligned box [[min], [max]] apart from the knee braces ([a, b, r]).
 * Returns { fingers, fingerTips, latches, backbones, frame, legPlates, grating, railings, braces, boxes, beams, fingerY, deck }:
 * `legPlates` lists the frame boxes bolted to the mast legs (end plates, gussets, brace foot plates).
 * `fingers` and `latches` make up the fingerboard; `boxes` (frame, grating, railings) and `beams`
 * (knee braces) make up the racking board.
 */
export function fingerboardGeometry() {
  const mbY = L.monkeyBoardY;
  const fy = mbY + 0.25;
  const faceZ = L.fingerboardFaceZ;
  const [walk0, walk1] = L.boardWalkZ;
  const rx = L.fingerRailX;
  const zs = L.setbackZs;
  const out = Math.sign(walk1 - walk0);          // direction away from the mast face, from the walkway order
  const rowZ = [zs[0] - out * L.fingerPitchZ / 2, ...zs.map((z) => z + out * L.fingerPitchZ / 2)];
  const hw = L.fingerW / 2, hd = L.fingerD / 2;
  const B = (x0, y0, z0, x1, y1, z1) => [[Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)]];
  const fingers = [], fingerTips = [], latches = [];
  for (const z of rowZ) {
    for (const sx of [-1, 1]) {
      fingers.push(B(sx * rx, fy - hd, z - hw, sx * L.fingerTipX, fy + hd, z + hw));
      fingerTips.push(B(sx * (L.fingerTipX + L.fingerTipLen), fy - hd, z - hw, sx * L.fingerTipX, fy + hd, z + hw));
    }
  }
  // a latch on top of the finger on the walkway side of every stand, inside the finger's own width
  const [lx, ly, lz] = L.fingerLatch;
  for (const z of zs) {
    const fz = z + out * L.fingerPitchZ / 2;
    for (const x of L.setbackXs) latches.push(B(x - lx / 2, fy + hd, fz - lz / 2, x + lx / 2, fy + hd + ly, fz + lz / 2));
  }
  const zLo = Math.min(walk0, walk1);
  const zHi = Math.max(walk0, walk1);
  const lastFinger = rowZ[rowZ.length - 1] + out * hw;
  const legX = mastHalfXAtY(mbY);
  const legFaceZ = faceZ + out * 0.11;            // outer face of the 0.22 m mast leg
  const deckBot = mbY - 0.06, deckTop = mbY + 0.04;
  const [gw, gd] = L.boardGirder;
  const bw = L.boardBackboneW;
  const frame = [], backbones = [], legPlates = [];
  for (const sx of [-1, 1]) {
    frame.push(B(sx * (legX - gw / 2), deckBot - gd, legFaceZ, sx * (legX + gw / 2), deckBot, walk1));        // girder from the leg out under the walkway
    backbones.push(B(sx * rx, deckBot, legFaceZ, sx * (rx + bw), fy + hd + 0.05, lastFinger + out * 0.02));     // backbone along the outer ends of the fingers
    frame.push(B(sx * (legX - 0.15), deckBot - gd - 0.1, legFaceZ, sx * (legX + 0.15), fy + hd + 0.1, legFaceZ + out * 0.03));   // end plate on the leg
    frame.push(B(sx * (legX - 0.01), deckBot - gd - 0.35, legFaceZ + out * 0.03, sx * (legX + 0.01), deckBot - gd, legFaceZ + out * 0.35));   // gusset under the girder
    legPlates.push(frame[frame.length - 2], frame[frame.length - 1]);
    frame.push(B(sx * (rx - 0.05), deckBot, zLo, sx * (rx + bw), deckTop, zHi));                                // walkway end frame, on the girder
  }
  frame.push(B(-rx - bw, deckBot, zLo, rx + bw, deckTop, zLo + out * 0.05));                                              // walkway edge frame, finger side
  frame.push(B(-rx - bw, deckBot, zHi - out * 0.05, rx + bw, deckTop, zHi));                                              // walkway edge frame, outer side
  const grating = B(-rx + 0.05, deckTop - L.gratingBar[1], zLo + 0.05, rx - 0.05, deckTop, zHi - 0.05);
  // knee braces from the leg node below the board up to the underside of the girders, with plates at both ends
  const supportY = L.mastBaseY + Math.floor((mbY - L.mastBaseY) / bayH) * bayH;
  const braces = [];
  const braceTopZ = walk1 - out * 0.3;
  for (const sx of [-1, 1]) {
    const footX = mastHalfXAtY(supportY);
    braces.push([[sx * footX, supportY, faceZ], [sx * legX, deckBot - gd, braceTopZ], L.boardKneeBraceR]);
    frame.push(B(sx * (footX - 0.1), supportY - 0.05, legFaceZ, sx * (footX + 0.09), supportY + 0.3, legFaceZ + out * 0.03));   // brace foot plate on the leg
    legPlates.push(frame[frame.length - 1]);
    frame.push(B(sx * (legX - 0.1), deckBot - gd - 0.03, braceTopZ - 0.15, sx * (legX + 0.1), deckBot - gd, braceTopZ + 0.15)); // brace head plate under the girder
  }
  const railings = [
    [[-rx - 0.03, mbY, walk1 - 0.03], [rx + 0.03, mbY + 1.1, walk1 + 0.03]],                    // outer railing
    ...[-1, 1].map((sx) => [[sx * rx - 0.03, mbY, zLo], [sx * rx + 0.03, mbY + 1.1, zHi]]),      // end railings
  ];
  const boxes = [...backbones, ...frame, grating, ...railings];
  return {
    fingers, fingerTips, latches, backbones, frame, legPlates, grating, railings, braces, boxes, beams: braces, fingerY: fy,
    deck: { x: rx, z0: zLo, z1: zHi, y: mbY, top: deckTop },
  };
}

/** Standpipe clamps, from the standpipe straight out to the drawworks face of the mast. Returns [[a, b]]. */
export function standpipeClamps() {
  const out = [];
  const x = L.standpipeX;
  const z = L.standpipeZ;
  const side = Math.sign(x) || -1;
  for (let y = L.floorY + L.standpipeClampStep; y < L.standpipeTopY; y += L.standpipeClampStep) {
    out.push([[x, y, z], [side * mastHalfXAtY(y) - side * 0.1, y, z]]);
  }
  return out;
}

/** Gooseneck outlet at the standpipe top, where the rotary hose starts. */
export function standpipeOutlet() {
  const g = L.standpipeGooseneck;
  return [L.standpipeX + g[0], L.standpipeTopY + g[1], L.standpipeZ + g[2]];
}

/*
 * Gooseneck elbow and rotary hose end fittings. Plain segments [a, b, r] (cylinders from a to b), so
 * the view draws and the clearance check measures the same parts. Sizes are the assumed values in
 * src/layout.js. The hose leaves both ends straight down (its sag rule hangs the inner control points
 * below both ends), so each coupling points down from its end point.
 */

/** Steel gooseneck elbow from the standpipe top, arching over and down to the hose outlet: [[a, b, r]]. */
export function gooseneckElbow(n = 6) {
  const p0 = [L.standpipeX, L.standpipeTopY, L.standpipeZ];
  const p3 = standpipeOutlet();
  const h = L.gooseneckRise * 4 / 3 + (p3[1] - p0[1]);   // handles: the arch peaks about gooseneckRise above the outlet
  const p1 = [p0[0], p0[1] + h, p0[2]];
  const p2 = [p3[0], p0[1] + h, p3[2]];
  const at = (t) => p0.map((_, i) => (1 - t) ** 3 * p0[i] + 3 * (1 - t) ** 2 * t * p1[i] + 3 * (1 - t) * t * t * p2[i] + t ** 3 * p3[i]);
  const out = [];
  for (let i = 0; i < n; i++) out.push([at(i / n), at((i + 1) / n), L.gooseneckR]);
  return out;
}

/**
 * Coupling, hammer union nut with three lugs, safety clamp and a slack two-part safety cable at one
 * hose end `e` ([x, y, z], the hose end point), the cable anchored at `anchor`. Returns
 * { steel, cable }, each a list of [a, b, r].
 */
export function hoseEndFittings(e, anchor, { onCoupling = false } = {}) {
  const [x, y, z] = e;
  const P = (dy, dx = 0, dz = 0) => [x + dx, y + dy, z + dz];
  const cl = L.hoseCouplingLen;
  const [ul, ur] = L.hoseUnion, [lr, lw] = L.hoseUnionLug, [kl, kr] = L.hoseClamp;
  const steel = [
    [P(0.02), P(-cl), L.hoseCouplingR],                              // coupling over the hose end
    [P(0.02), P(0.02 - ul), ur],                                     // hammer union nut at the fitting
  ];
  for (let k = 0; k < 3; k++) {                                      // three hammer lugs round the nut
    const c = Math.cos(k * 2 * Math.PI / 3), s = Math.sin(k * 2 * Math.PI / 3);
    steel.push([P(0.02 - ul / 2, c * (ur - 0.02), s * (ur - 0.02)), P(0.02 - ul / 2, c * (ur + lr), s * (ur + lr)), lw]);
  }
  // safety clamp band: on the hose just past the coupling, or (onCoupling) round the coupling below
  // the nut where the hose itself runs into the equipment
  const clampY = onCoupling ? 0.02 - ul - 0.1 : -cl - 0.06;
  steel.push([P(clampY + kl / 2), P(clampY - kl / 2), onCoupling ? L.hoseCouplingR + 0.015 : kr]);
  // slack cable from the clamp ear to the anchor, 0.08 m of sag at its middle
  const dx = anchor[0] - x, dz = anchor[2] - z, d = Math.hypot(dx, dz) || 1;
  const ear = P(clampY, dx / d * (kr + 0.02), dz / d * (kr + 0.02));
  const mid = ear.map((v, i) => (v + anchor[i]) / 2 - (i === 1 ? 0.08 : 0));
  const cable = [[ear, mid, L.hoseClampCableR], [mid, anchor, L.hoseClampCableR]];
  return { steel, cable };
}

/** Fittings at the gooseneck end of the rotary hose (fixed), in world terms: { steel, cable }. */
export function hoseFixedEndFittings() {
  const anchor = [L.standpipeX + 0.12, L.standpipeTopY - L.hoseClampAnchorDrop, L.standpipeZ];   // lug on the standpipe wall
  return hoseEndFittings(standpipeOutlet(), anchor);
}

/** Fittings at the top drive end of the rotary hose, local to the quill datum (they move with the hoist). */
export function hoseInletFittings() {
  // the hose runs down the side of the motor here, so the clamp goes round the coupling
  return hoseEndFittings(L.hoseInlet, L.hoseInletAnchor, { onCoupling: true });
}

/*
 * Steel gooseneck pipe and the lug bracket at the top drive inlet, local to the quill datum. The pipe
 * leaves the swivel housing level, runs out past the block becket, then arches over and comes down
 * into the hammer union at the inlet. The bracket is a bent steel bar from the motor casing that runs
 * behind the hose and carries the safety cable anchor lug. Plain segments [a, b, r] so the view draws
 * and the clearance check measures the same parts. Sizes are the assumed values in src/layout.js.
 */
/**
 * The pipe handler link ears, in the pipe handler's local frame (x across, y up from the quill datum):
 * for each side two forged cheeks, the pin across them and a web back to the handler ring. Boxes are
 * { box: [w, h, d], at: [x, y, z] }; the pin is { cylX: [r, length], at }. The view draws these and the
 * stage 4 moved-equipment rule predicts its boxes from them. Sizes are in src/layout.js.
 */
export function handlerEarParts() {
  const [ct, ch, cd] = L.handlerEarCheek, [ww, wh] = L.handlerEarWeb;
  const cheekY = L.linkPivotLocal + L.handlerEarCheekUp;
  const out = [];
  for (const sx of [-1, 1]) {
    const x = sx * L.linkPivotX;
    for (const k of [-1, 1]) out.push({ side: sx, kind: 'cheek', box: [ct, ch, cd], at: [x + k * L.handlerEarCheekX, cheekY, 0] });
    out.push({ side: sx, kind: 'pin', cylX: [L.handlerEarPinR, 2 * L.handlerEarCheekX + ct + L.handlerEarPinOverhang], at: [x, L.linkPivotLocal, 0] });
    out.push({ side: sx, kind: 'web', box: [ww, wh, cd], at: [sx * (L.linkPivotX - L.handlerEarWebIn), cheekY + ch / 2 - L.handlerEarWebDrop, 0] });
  }
  return out;
}

export function topDriveInletMount(n = 8) {
  const [ix, iy, iz] = L.hoseInlet;
  const d = Math.hypot(ix, iz), ux = ix / d, uz = iz / d;                  // outward toward the inlet
  const r0 = L.swivelHousingR - L.inletPipeInset;                                    // starts just inside the housing wall
  const p0 = [ux * r0, L.swivelHousingY, uz * r0];
  const p1 = [ux * (r0 + L.inletPipeReach), L.swivelHousingY, uz * (r0 + L.inletPipeReach)];
  const p3 = [ix, iy + L.inletUnionTop, iz];                                        // top of the hammer union nut
  const p2 = [ix, iy + L.inletUnionTop + L.inletPipeRise, iz];
  const at = (t) => p0.map((_, i) => (1 - t) ** 3 * p0[i] + 3 * (1 - t) ** 2 * t * p1[i] + 3 * (1 - t) * t * t * p2[i] + t ** 3 * p3[i]);
  const pipe = [];
  for (let i = 0; i < n; i++) pipe.push([at(i / n), at((i + 1) / n), L.inletPipeR]);
  // flange collar where the pipe leaves the housing
  pipe.push([p0, [ux * (r0 + L.inletCollarLength), p0[1], uz * (r0 + L.inletCollarLength)], L.inletPipeR + L.inletCollarOver]);
  const a = L.hoseInletAnchor;
  const bracket = [L.inletBracketStart, L.inletBracketCorner, a].reduce((out, p, i, all) => {
    if (i > 0) out.push([all[i - 1], p, L.inletBracketR]);
    return out;
  }, []);
  return { pipe, bracket };
}
