import * as THREE from 'three';
import { MATERIALS } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { UNIT_BOX, BeamBatch, addTrussBay, ringNodes, box, cylZ, makeRailing, beamBetween, v3 } from '../geometry.js';
import { mergeStatic } from '../merge.js';
import { fingerboardGeometry } from '../structure.js';

const CROWN_LIGHT_R = 0.18;      // m, obstruction light on its corner pole
/** Centre of the obstruction light: on a pole at a corner of the crown walkway. Lit by src/site/dayNight.js. */
export const CROWN_LIGHT = { r: CROWN_LIGHT_R, x: LAYOUT.mastTopHalfX + 0.4, y: LAYOUT.mastTopY + 2.62, z: LAYOUT.mastHalfZ + 0.2 };

export const ROPE_SEAT = 0.06;   // m from a sheave's rim to the centre of the rope in its groove

/** Wire rope along an arc in the X-Y plane round a sheave centre, from angle a0 to a1 (radians from +X). */
export function ropeArc(c, r, a0, a1) {
  const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 0.16));
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return v3(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, c.z);
  });
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.02, 6), MATERIALS.wireRope);
  m.castShadow = m.receiveShadow = true;      // the same as the parts round it, so they share a draw call
  return m;
}

/**
 * Lattice drilling mast: four tapering corner legs, horizontal rings at every
 * bay, X-bracing on each face (the V-door face open up to mastFrontOpenTopY so
 * racked stands swing through it, lower side bays open for floor access), crown
 * block, top-drive guide rails, racking board and fingerboard on the V-door side,
 * cable tray and crown platform.
 *
 * Returns { group, bracing, crownSheaveY, fastSheave, deadSheave, topY, guideRails }
 */
export function buildMast() {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'Mast';

  const bracing = new THREE.Group();   // toggled by "show structural bracing"
  bracing.name = 'MastBracing';

  const legs = new BeamBatch(MATERIALS.mastSteel, 'box');
  const horiz = new BeamBatch(MATERIALS.mastSteel, 'cyl');
  const diag = new BeamBatch(MATERIALS.mastSteelDark, 'cyl');
  const batches = { legs, horiz, diag };

  const bayH = (L.mastTopY - L.mastBaseY) / L.mastBays;
  const halfXAt = (i) => THREE.MathUtils.lerp(L.mastBaseHalfX, L.mastTopHalfX, i / L.mastBays);
  const rings = [];
  for (let i = 0; i <= L.mastBays; i++) rings.push(ringNodes(0, L.mastBaseY + i * bayH, 0, halfXAt(i), L.mastHalfZ));
  // ring faces run node f to f + 1 (ringNodes): face 0 is at -mastHalfZ, face 2 at +mastHalfZ. The open
  // face is the one the fingerboard hangs from, and the knee braces leave out the V-door (catwalk) face.
  const openFace = L.fingerboardFaceZ >= 0 ? 2 : 0;
  const vDoorFace = L.catwalkZ0 >= 0 ? 2 : 0;

  for (let i = 0; i < L.mastBays; i++) {
    const bottom = rings[i];
    const top = rings[i + 1];
    // Faces: 0 = -Z, 1 = +X, 2 = +Z, 3 = -X; the open face is on the fingerboard side (openFace)
    // The V-door face is open (no bracing, no ring member) up to mastFrontOpenTopY so racked
    // stands can be swung between well centre and the fingerboard in front of the mast.
    const frontOpen = top[0].y <= L.mastFrontOpenTopY + 1e-6;
    const faces = [true, i >= 1, true, i >= 1];
    faces[openFace] = !frontOpen;
    const crownBay = i === L.mastBays - 1;
    const horizR = crownBay ? 0.11 : 0.085;
    addTrussBay(batches, bottom, top, {
      legR: 0.22,
      horizR,
      diagR: crownBay ? 0.08 : 0.065,
      faces,
      topRing: false,
    });
    for (let f = 0; f < 4; f++) {
      if (f === openFace && frontOpen && top[0].y < L.mastFrontOpenTopY - 1e-6) continue;   // keep the ring at the top of the opening
      horiz.add(top[f], top[(f + 1) % 4], horizR);
    }
    // mid-bay horizontal on braced faces (lattice panel points)
    const midY = bottom[0].y + bayH / 2;
    const hx = (halfXAt(i) + halfXAt(i + 1)) / 2;
    const mid = ringNodes(0, midY, 0, hx, L.mastHalfZ);
    for (let f = 0; f < 4; f++) if (faces[f]) horiz.add(mid[f], mid[(f + 1) % 4], 0.05);
  }
  // base ring at floor level
  for (let i = 0; i < 4; i++) horiz.add(rings[0][i], rings[0][(i + 1) % 4], 0.12);

  /* ---- Reinforcement at the drill floor connection: heavy leg boots + knee braces ---- */
  for (const n of rings[0]) {
    group.add(box(0.75, 0.6, 0.75, MATERIALS.subSteel, n.x, n.y + 0.3, n.z));
  }
  const kneeR = 0.07;
  for (let f = 0; f < 4; f++) {
    if (f === vDoorFace) continue; // V-door side
    const a = rings[0][f];
    const b = rings[0][(f + 1) % 4];
    const up = v3(0, 2.2, 0);
    diag.add(a.clone().lerp(b, 0.25), a.clone().add(up), kneeR);
    diag.add(a.clone().lerp(b, 0.75), b.clone().add(up), kneeR);
  }

  /* ---- Crown reinforcement: water-table grillage beams (the reeved lines pass between them) ---- */
  const topRing = rings[L.mastBays];
  for (const z of [-1.15, 1.15]) horiz.add(new THREE.Vector3(topRing[0].x, topRing[0].y, z), new THREE.Vector3(topRing[1].x, topRing[1].y, z), 0.12);
  const belowTop = rings[L.mastBays - 1];
  for (let f = 0; f < 4; f++) {
    const a = belowTop[f].clone().lerp(belowTop[(f + 1) % 4], 0.5);
    const b = topRing[f].clone().lerp(topRing[(f + 1) % 4], 0.5);
    horiz.add(a, b, 0.06);
  }

  /* ---- Top-drive guide rails (parallel to the mast centreline) ---- */
  const guideRails = new BeamBatch(MATERIALS.mastSteelDark, 'box');
  const railBottom = L.mastBaseY + 1.0;
  const railTop = L.crownUndersideY - 0.3;
  for (const sx of [-1, 1]) {
    const x = sx * L.guideRailX;
    guideRails.add(v3(x, railBottom, L.guideRailZ), v3(x, railTop, L.guideRailZ), 0.08);
    // brackets from the back face of the rail to the rear mast face at every ring
    for (let i = 1; i < L.mastBays; i++) {
      const y = rings[i][0].y;
      guideRails.add(v3(x, y, L.guideRailZ - 0.08), v3(x, y, -L.mastHalfZ), 0.05);
    }
  }
  // rail stop at bottom
  for (const sx of [-1, 1]) group.add(box(0.5, 0.3, 0.5, MATERIALS.safetyYellow, sx * L.guideRailX, railBottom - 0.15, L.guideRailZ));

  /* ---- Cable tray + service lines along the rear -X leg ---- */
  const trayA = v3(-halfXAt(0) - 0.45, L.mastBaseY + 1.0, -2.0);
  const trayB = v3(-halfXAt(9) - 0.45, L.mastBaseY + 9 * bayH, -2.0);
  group.add(beamBetween(trayA, trayB, 0.16, MATERIALS.galvanised, 'box'));
  // three painted steel conduits clipped to the tray: grey, so they read as separate lines and are never taken for the rotary hose
  const lines = new BeamBatch(MATERIALS.conduitGrey, 'cyl');
  for (let k = 0; k < 3; k++) {
    const off = v3(-0.1 - k * 0.09, 0, 0.22);
    lines.add(trayA.clone().add(off), trayB.clone().add(off), 0.03);
  }
  group.add(lines.build({ castShadow: false }));

  /* ---- Build structural batches ---- */
  group.add(legs.build());
  group.add(horiz.build());
  bracing.add(diag.build());
  group.add(bracing);
  group.add(guideRails.build());

  /* ---- Crown block: sits ON the water table at the mast top ---- */
  const crown = new THREE.Group();
  crown.name = 'CrownBlock';
  const topHalfX = halfXAt(L.mastBays);
  const wtY = L.mastTopY;                    // water-table top
  const crownBeamY = wtY + 0.2;              // crown skid beams 0.4 deep sitting on the water table
  // skid beams spanning X (outboard of the line runs) and Z, plus outriggers for the fast/dead sheaves
  for (const z of [-1.15, 1.15]) crown.add(box(topHalfX * 2 + 1.1, 0.4, 0.3, MATERIALS.subSteel, 0, crownBeamY, z));   // ends just inside the walkway railing
  for (const x of [-topHalfX + 0.3, topHalfX - 0.3]) crown.add(box(0.3, 0.4, L.mastHalfZ * 2, MATERIALS.subSteel, x, crownBeamY, 0));
  const sheaveR = 0.75;
  const sheaveY = crownBeamY + 0.2 + 0.25 + sheaveR;
  // bearing pedestals and common axle (axle along Z, sheaves in the X-Y plane)
  for (const z of [-1.0, 1.0]) crown.add(box(0.6, sheaveY - crownBeamY, 0.3, MATERIALS.subSteelLight, 0, (crownBeamY + sheaveY) / 2, z));
  crown.add(cylZ(0.1, 2.3, MATERIALS.galvanised, 12, 0, sheaveY, 0));
  const sheaveZs = [-0.6, -0.3, 0, 0.3, 0.6];
  const sheaveGeom = new THREE.CylinderGeometry(sheaveR, sheaveR, 0.16, 28);
  const grooveGeom = new THREE.TorusGeometry(sheaveR, 0.05, 8, 28);
  for (const z of sheaveZs) {
    const s = new THREE.Mesh(sheaveGeom, MATERIALS.galvanised);
    s.rotation.x = Math.PI / 2;
    s.position.set(0, sheaveY, z);
    s.castShadow = true;
    crown.add(s);
    const g = new THREE.Mesh(grooveGeom, MATERIALS.topDriveDark);
    g.position.set(0, sheaveY, z);
    crown.add(g);
  }
  // sheave guard (open frame over the cluster)
  for (const sx of [-1, 1]) crown.add(box(0.06, 0.06, 1.8, MATERIALS.safetyYellow, sx * 0.9, sheaveY + sheaveR + 0.25, 0));
  for (const z of [-0.9, 0.9]) for (const sx of [-1, 1]) crown.add(box(0.06, sheaveY + sheaveR + 0.25 - crownBeamY, 0.06, MATERIALS.safetyYellow, sx * 0.9, (crownBeamY + sheaveY + sheaveR + 0.25) / 2, z));

  // fast-line sheave (drawworks side, -X) and deadline sheave (+X), cantilevered outboard of the mast
  const fsR = 0.55;
  const fsRopeR = fsR + ROPE_SEAT;
  const fastSheave = v3(-(topHalfX + 0.25), crownBeamY + 0.2 + 0.15 + fsR, LAYOUT.drawworksPos[2]);
  const deadSheave = v3(topHalfX + 0.25, crownBeamY + 0.2 + 0.15 + fsR, 0.95);
  for (const p of [fastSheave, deadSheave]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(fsR, fsR, 0.16, 24), MATERIALS.galvanised);
    s.rotation.x = Math.PI / 2;
    s.position.copy(p);
    s.castShadow = true;
    crown.add(s);
    const groove = new THREE.Mesh(new THREE.TorusGeometry(fsR, 0.05, 8, 24), MATERIALS.topDriveDark);
    groove.position.copy(p);
    crown.add(groove);
    for (const dz of [-0.17, 0.17]) crown.add(box(0.3, p.y - crownBeamY, 0.06, MATERIALS.subSteelLight, p.x, (crownBeamY + p.y) / 2, p.z + dz));
    crown.add(cylZ(0.06, 0.45, MATERIALS.galvanised, 10, p.x, p.y, p.z));
    crown.add(box(0.5, 0.3, 0.6, MATERIALS.subSteel, p.x, crownBeamY, p.z));
  }
  // where the fast line and deadline touch their sheaves, so each one is straight all the way down:
  // the fast line crosses from the +X side of the drum to the -X side of its sheave
  const toSheave = [fastSheave.x - LAYOUT.drawworksPos[0] - LAYOUT.drumLocal[0], fastSheave.y - LAYOUT.drawworksPos[1] - LAYOUT.drumLocal[1]];
  const fastA = Math.atan2(toSheave[1], toSheave[0]) - Math.acos((LAYOUT.drumRopeR + fsRopeR) / Math.hypot(...toSheave));
  const fastLineTop = v3(fastSheave.x - Math.cos(fastA) * fsRopeR, fastSheave.y - Math.sin(fastA) * fsRopeR, fastSheave.z);
  const toAnchor = [LAYOUT.deadlineAnchor[0] - deadSheave.x, LAYOUT.deadlineAnchor[1] - deadSheave.y];
  const deadA = Math.atan2(toAnchor[1], toAnchor[0]) + Math.acos(fsRopeR / Math.hypot(...toAnchor));
  const deadLineTop = v3(deadSheave.x + Math.cos(deadA) * fsRopeR, deadSheave.y + Math.sin(deadA) * fsRopeR, deadSheave.z);
  // Drilling line over the cluster: half a turn in each groove, and a little more, because the runs down
  // to the block (src/rig/topDrive.js) lean in slightly and leave the sheave just below axle height.
  const ropeR = sheaveR + ROPE_SEAT;
  const past = 0.041;        // rad; the runs leave 0.040 below the axle with the block at the top of its travel
  for (const z of sheaveZs) crown.add(ropeArc(v3(0, sheaveY, z), ropeR, -past, Math.PI + past));
  // fast line and deadline: up the outboard side, over the sheave, then straight to the end sheave of
  // the cluster, touching both wheels where the straight part leaves them
  for (const [p, end, sx] of [[fastSheave, sheaveZs[0], -1], [deadSheave, sheaveZs[4], 1]]) {
    const dx = Math.abs(p.x), dy = sheaveY - p.y;
    const a = Math.atan2(dy, dx) + Math.PI / 2 + Math.asin((ropeR - fsRopeR) / Math.hypot(dx, dy));   // measured on the fast line side
    const on = (c, r, z) => v3(c.x - sx * Math.cos(a) * r, c.y + Math.sin(a) * r, z);
    crown.add(ropeArc(p, fsRopeR, sx < 0 ? Math.PI + fastA : deadA, sx < 0 ? a : Math.PI - a));
    crown.add(beamBetween(on(p, fsRopeR, p.z), on(v3(0, sheaveY, end), ropeR, end), 0.02, MATERIALS.wireRope));
  }
  group.add(crown);

  /* ---- Water-table walkway around the crown (centre open for the reeved lines) with railing ---- */
  const platY = wtY + 0.1;      // clear of the water-table steel, which stands 0.12 above the mast top
  const px = topHalfX + 0.6;
  const pz = L.mastHalfZ + 0.4;
  const walkW = 0.9;
  for (const sz of [-1, 1]) {
    const w = box(px * 2, 0.06, walkW, MATERIALS.grating, 0, platY, sz * (pz - walkW / 2));
    w.castShadow = false;
    group.add(w);
  }
  for (const sx of [-1, 1]) {
    const w = box(walkW, 0.06, pz * 2 - walkW * 2, MATERIALS.grating, sx * (px - walkW / 2), platY, 0);
    w.castShadow = false;
    group.add(w);
  }
  // the fast line and deadline sheaves reach past the walkway edge, so the railing steps out round each
  // of them on a small steel frame, outside the rope. Each bay is floored, with an edged slot for the rope
  const outX = px + 0.6, outZ = 0.4;
  const stepOut = (sx, z, dir) => [v3(sx * px, platY, z - dir * outZ), v3(sx * outX, platY, z - dir * outZ), v3(sx * outX, platY, z + dir * outZ), v3(sx * px, platY, z + dir * outZ)];
  for (const [sx, z] of [[-1, fastSheave.z], [1, deadSheave.z]]) {
    for (const dz of [-outZ, outZ]) group.add(box(outX - px + 0.1, 0.1, 0.08, MATERIALS.subSteel, (sx * (outX + px)) / 2, platY - 0.04, z + dz));
    group.add(box(0.08, 0.1, outZ * 2 + 0.08, MATERIALS.subSteel, sx * outX, platY - 0.04, z));
    // distance out to the rope where it passes the floor
    const top = sx < 0 ? fastLineTop : deadLineTop;
    const ropeX = Math.abs(top.x) + (top.y - platY) * Math.tan(Math.abs(sx < 0 ? fastA : deadA));
    const s = 0.1;              // half the slot
    const floor = (x0, x1, z0, z1) => {
      const w = box(x1 - x0, 0.06, z1 - z0, MATERIALS.grating, (sx * (x0 + x1)) / 2, platY, z + (z0 + z1) / 2);
      w.castShadow = false;
      group.add(w);
    };
    floor(px, ropeX - s, -outZ, outZ);
    floor(ropeX + s, outX, -outZ, outZ);
    floor(ropeX - s, ropeX + s, -outZ, -s);
    floor(ropeX - s, ropeX + s, s, outZ);
    for (const d of [-s - 0.01, s + 0.01]) {
      group.add(box(0.02, 0.1, s * 2 + 0.04, MATERIALS.safetyYellow, sx * (ropeX + d), platY + 0.08, z));
      group.add(box(s * 2, 0.1, 0.02, MATERIALS.safetyYellow, sx * ropeX, platY + 0.08, z + d));
    }
  }
  group.add(makeRailing([v3(-px, platY, -pz), v3(px, platY, -pz), ...stepOut(1, deadSheave.z, 1), v3(px, platY, pz), v3(-px, platY, pz), ...stepOut(-1, fastSheave.z, -1)], { closed: true, postSpacing: 1.3 }));
  // pole for the obstruction light; the lamp itself flashes, so src/site/dayNight.js draws it
  const lamp = CROWN_LIGHT;
  group.add(beamBetween(v3(lamp.x, platY, lamp.z), v3(lamp.x, lamp.y - lamp.r * 0.8, lamp.z), 0.04, MATERIALS.galvanised));

  /* ---- Racking board and fingerboard, cantilevered off the face the stands rack against ---- */
  // the same numbers the clearance check measures (src/structure.js)
  const board = fingerboardGeometry();
  const mbY = L.monkeyBoardY;
  const mb = new THREE.Group();
  mb.name = 'RackingBoard';
  // Every part below is an axis-aligned box from src/structure.js, drawn as one instanced box per material.
  const boxBatch = (list, mat) => {
    const m = new THREE.InstancedMesh(UNIT_BOX, mat, list.length);
    const p = new THREE.Vector3(), sc = new THREE.Vector3(), q = new THREE.Quaternion(), mx = new THREE.Matrix4();
    list.forEach(([a, b], i) => {
      p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      sc.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      m.setMatrixAt(i, mx.compose(p, q, sc));
    });
    m.castShadow = m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  };
  // fingers: dark galvanised box sections with a short safety yellow tip at the lane, latches beside each stand
  const steelPart = board.fingers.map(([a, b], i) => {
    const t = board.fingerTips[i];
    return a[0] < 0 ? [a, [t[0][0], b[1], b[2]]] : [[t[1][0], a[1], a[2]], b];
  });
  mb.add(boxBatch(steelPart, MATERIALS.fingerSteel));
  mb.add(boxBatch(board.fingerTips, MATERIALS.safetyYellow));
  mb.add(boxBatch(board.latches, MATERIALS.safetyYellowDark));
  mb.add(boxBatch(board.backbones, MATERIALS.fingerSteel));
  // girders off the leg end plates, gussets, brace plates and the walkway frame
  // the plates bolted to the white legs (end plates, gussets, brace foot plates) are darker steel so they read as plates
  const onLeg = new Set(board.legPlates);
  mb.add(boxBatch(board.frame.filter((f) => !onLeg.has(f)), MATERIALS.mastSteelDark));
  mb.add(boxBatch(board.legPlates, MATERIALS.boardPlateSteel));
  // walkway: open grating of real bearing and cross bars inside the edge frame, so it reads see-through
  const [g0, g1] = board.grating;
  const [bw, bd] = L.gratingBar;
  const bars = [];
  for (let x = g0[0]; x <= g1[0] + 1e-6; x += L.gratingPitch) bars.push([[x - bw / 2, g0[1], g0[2]], [x + bw / 2, g1[1], g1[2]]]);
  for (let z = g0[2]; z <= g1[2] + 1e-6; z += L.gratingCrossPitch) bars.push([[g0[0], g1[1] - 0.012, z - 0.004], [g1[0], g1[1], z + 0.004]]);
  mb.add(boxBatch(bars, MATERIALS.galvanised));
  const dk = board.deck;
  const [walk0, walk1] = L.boardWalkZ;
  mb.add(makeRailing([v3(-dk.x, dk.top, walk0), v3(-dk.x, dk.top, walk1), v3(dk.x, dk.top, walk1), v3(dk.x, dk.top, walk0)], { postSpacing: 1.2, height: 1.1 - (dk.top - mbY) }));
  // knee braces from the leg node below up to plates under the girders
  for (const [a, b, r] of board.braces) mb.add(beamBetween(v3(...a), v3(...b), r, MATERIALS.mastSteelDark));
  group.add(mb);

  /* ---- Ladder up the -X face (inside the legs) ---- */
  const ladder = new BeamBatch(MATERIALS.galvanised, 'cyl');
  const lx0 = -halfXAt(0) + 0.3;
  const lx1 = -halfXAt(L.mastBays) + 0.3;
  for (const dz of [-0.2, 0.2]) ladder.add(v3(lx0, L.mastBaseY + 0.6, -2.0 + dz), v3(lx1, L.mastTopY, -2.0 + dz), 0.02);
  const nR = Math.floor((L.mastTopY - L.mastBaseY) / 0.3);
  for (let i = 1; i < nR; i++) {
    const f = i / nR;
    const x = THREE.MathUtils.lerp(lx0, lx1, f);
    const y = THREE.MathUtils.lerp(L.mastBaseY + 0.6, L.mastTopY, f);
    ladder.add(v3(x, y, -2.2), v3(x, y, -1.8), 0.015);
  }
  group.add(ladder.build({ castShadow: false }));

  // Nothing on the mast moves. The bracing (panel toggle) and the crown (start-up checks
  // measure it) keep their own parts.
  mergeStatic(group, { owners: [bracing, crown] });

  return {
    group,
    bracing,
    crown,
    crownSheaveY: sheaveY,
    crownSheaveR: sheaveR,
    crownRopeR: ropeR,
    crownSheaveZs: sheaveZs,
    fastSheave,
    deadSheave,
    // rope tangent points on the outboard side of the fast/dead sheaves (lines run down outside the mast faces)
    fastLineTop,
    deadLineTop,
    topY: topRing[0].y,
    guideRailBottomY: railBottom,
    guideRailTopY: railTop,
    serviceLoopAnchor: v3(-halfXAt(5) + 0.4, L.mastBaseY + 5 * bayH, -1.9),
  };
}
