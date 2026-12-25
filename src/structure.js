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
 * Fingers run along X from the side rails to the centre lane, one either side of every stand row.
 * Returns { fingers: [[a, b]], fingerR, beams: [[a, b, r]], boxes: [[min, max]], fingerY }.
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
  const fingers = [];
  for (const z of rowZ) for (const sx of [-1, 1]) fingers.push([[sx * rx, fy, z], [sx * L.fingerTipX, fy, z]]);
  const legX = mastHalfXAtY(mbY);
  const supportY = L.mastBaseY + Math.floor((mbY - L.mastBaseY) / bayH) * bayH;
  const beams = [];
  for (const sx of [-1, 1]) {
    beams.push([[sx * legX, fy, faceZ], [sx * rx, fy, faceZ], 0.06]);                          // side rail off the mast leg
    beams.push([[sx * rx, fy, faceZ], [sx * rx, fy, walk1], 0.06]);                            // side rail out to the walkway
    beams.push([[sx * rx, mbY - 0.05, walk1 - out * 0.1], [sx * mastHalfXAtY(supportY), supportY, faceZ], 0.05]);   // knee brace
  }
  const zLo = Math.min(walk0, walk1);
  const zHi = Math.max(walk0, walk1);
  const boxes = [
    [[-rx, mbY - 0.04, zLo], [rx, mbY + 0.04, zHi]],                                           // walkway deck
    [[-rx - 0.03, mbY, walk1 - 0.03], [rx + 0.03, mbY + 1.1, walk1 + 0.03]],                   // outer railing
    ...[-1, 1].map((sx) => [[sx * rx - 0.03, mbY, zLo], [sx * rx + 0.03, mbY + 1.1, zHi]]),     // end railings
  ];
  return { fingers, fingerR: L.fingerR, beams, boxes, fingerY: fy, deck: { x: rx, z0: zLo, z1: zHi, y: mbY } };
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
