// Moved-equipment comparison for the stage 4 S4-10 start-up check (replaces the collectBoxes
// comparison with main, which stage 7's layout change supersedes). Pure: numbers only, no page and
// no scene, so it runs in Node on any box list and in the stage 4 check on the built pages.
//
// 1. matchBoxes pairs main's boxes with the branch's within 0.01 m.
// 2. Every box that differs from main must belong to a rule of equipment stage 7 moved on purpose
//    (owner path and a tight region from src/layout.js), as before.
// 3. New in fix round 1, for each rule: the branch's boxes in the rule's region and owner are counted
//    and compared with what src/layout.js predicts (counts, positions and, for the B1 tools, every
//    mesh box, never copied from a built scene). Main's side (job 5): a rule's main region must hold
//    exactly the boxes main's code drew for that equipment (mainExpect), and a rule for equipment the
//    branch removed may hold no main box that is still on the branch. With the moved-on-purpose row,
//    this is what keeps main's unchanged boxes from vanishing: one that vanished outside every rule is
//    a stray, and inside a rule it breaks that rule's main count.
import * as THREE from 'three';
import { LAYOUT } from '../../src/layout.js';
import { primMatrix, primFlip } from '../../src/rig/primMeshes.js';
import { fingerboardGeometry, standpipeClamps, standpipeOutlet, mastHalfXAtY, gooseneckElbow, hoseFixedEndFittings, topDriveInletMount } from '../../src/structure.js';
import { hoseSag } from '../../src/hoseSag.js';
import { slipsShape } from '../../src/sim/slipsShape.js';
import { roughneckShape } from '../../src/sim/roughneckShape.js';
import { elevatorShape, linkEnds, LINK_RADIUS } from '../../src/sim/elevatorShape.js';
import { hydraulicsShape } from '../../src/sim/hydraulicsShape.js';

/** Pairs boxes of A with boxes of B within `tol` on all six bounds. */
export function matchBoxes(A, B, tol = 0.01) {
  const cell = (x) => Math.floor(x / 0.05);
  const grid = new Map();
  const nb = B.length / 6, used = new Uint8Array(nb);
  for (let i = 0; i < nb; i++) {
    const k = `${cell(B[i * 6])},${cell(B[i * 6 + 2])}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  let unmatched = 0, worst = 0;
  const examples = [], unmatchedIdx = [];
  for (let i = 0; i < A.length / 6; i++) {
    const cx = cell(A[i * 6]), cz = cell(A[i * 6 + 2]);
    let hit = -1;
    for (let dx = -1; dx <= 1 && hit < 0; dx++) for (let dz = -1; dz <= 1 && hit < 0; dz++) {
      for (const j of grid.get(`${cx + dx},${cz + dz}`) || []) {
        if (used[j]) continue;
        let d = 0;
        for (let c = 0; c < 6; c++) d = Math.max(d, Math.abs(A[i * 6 + c] - B[j * 6 + c]));
        if (d <= tol) { hit = j; worst = Math.max(worst, d); break; }
      }
    }
    if (hit < 0) { unmatched++; unmatchedIdx.push(i); if (examples.length < 3) examples.push(A.slice(i * 6, i * 6 + 6).map((v) => +v.toFixed(3)).join(',')); } else used[hit] = 1;
  }
  const extraIdx = [];
  for (let j = 0; j < nb; j++) if (!used[j]) extraIdx.push(j);
  return { unmatched, extra: extraIdx.length, worst, examples, unmatchedIdx, extraIdx };
}

/*
 * Equipment stage 7 moved on purpose. A box of main's that the branch no longer has, or a branch box
 * main does not have, must belong to one of these: its owner (the names of its named ancestors,
 * scripts/lib/box-owners.mjs) must match and the box must lie inside that rule's region. Regions are
 * tight boxes in src/layout.js terms: the branch's from src/layout.js, main's from the values main's
 * src/layout.js had (MAIN_LAYOUT), with a 0.1 to 0.2 m margin for tube radii.
 */
export const MAIN_LAYOUT = {            // origin/main src/layout.js and src/rig, before stage 7
  setbackXs: [-1.1, -0.7, -0.3, 0.3, 0.7, 1.1], setbackZs: [-2.0, -2.35],
  boardZ: [-LAYOUT.mastHalfZ - 1.5, -1.75],     // racking board deck behind the rear face, fingers out to z -1.75
  standpipeX: -2.1, standpipeZ: 2.15,
  hoseInlet: [0.35, 5.0, 0.6],
};

/*
 * What src/layout.js predicts for the branch, per rule: `count` boxes, `points`, each a centre
 * (x, y, z) that some box of the rule must contain (within `tol` m), and (fix round 1, job 7) `parts`,
 * each a predicted box [[min], [max]] that one box of the rule, used once, must match on all six
 * bounds within `partTol` m. Everything is taken from the same numbers the view builds from
 * (src/layout.js and src/structure.js), never from a built scene.
 */
const HEADER_Y = 1.2, GROUND_RUN_X = -5.5, GROUND_RUN_Z = 0.6;   // discharge ground run (src/rig/mudSystem.js)
const aabb = (a, b) => [[0, 1, 2].map((i) => Math.min(a[i], b[i])), [0, 1, 2].map((i) => Math.max(a[i], b[i]))];
/**
 * Box of a beam of radius r from a to b as collectBoxes sees it: the corners of the unit member's
 * own bounding box (the unit cylinder spans -1 to 1 across, the unit box -0.5 to 0.5; src/geometry.js),
 * scaled r x length x r and turned from +Y onto a to b by the shortest rotation as beamMatrix does.
 */
function cylBox(a, b, r, shape = 'cyl') {
  const d = [0, 1, 2].map((i) => b[i] - a[i]);
  const len = Math.hypot(...d) || 1;
  const u = d.map((v) => v / len);
  let q = u[1] + 1 < 1e-6 ? [0, 0, 1, 0] : [u[2], 0, -u[0], u[1] + 1];
  const qn = Math.hypot(...q); q = q.map((v) => v / qn);
  const rot = (v) => {                     // v + 2w(qv x v) + 2 qv x (qv x v)
    const [x, y, z, w] = q;
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
  };
  const h = shape === 'box' ? r / 2 : r;
  const ring = [[h, h], [h, -h], [-h, h], [-h, -h]];
  const c = [0, 1, 2].map((i) => (a[i] + b[i]) / 2);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const [px, pz] of ring) for (const py of [-len / 2, len / 2]) {
    const p = rot([px, py, pz]);
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i] + p[i]); hi[i] = Math.max(hi[i], c[i] + p[i]); }
  }
  return [lo, hi];
}
const ballBox = (p, r) => [p.map((v) => v - r), p.map((v) => v + r)];

/*
 * Rotary hose box (fix round 2): the view draws the hose as a tube of radius r round the cubic Bezier
 * from `a` to `b` whose inner control points come from the shared sag rule (src/hoseSag.js), the same
 * call src/geometry.js Hose makes. Like the view, the curve is cut into `segments` pieces of equal arc
 * length (from a 200 step arc length table) and a ring is placed at each cut. A circle of radius r
 * square to the unit tangent t reaches r * sqrt(1 - t_i^2) along axis i, so the box is the ring
 * centres pushed out by that much. The drawn ring has 8 vertices, which sit inside this circle by at
 * most r (1 - cos 22.5 deg), under 0.008 m for the 0.1 m hose.
 */
function hoseBox(a, b, r, length, minSag, segments) {
  const { v1, v2 } = hoseSag({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] }, length, minSag);
  const at = (t) => { const s = 1 - t; return [0, 1, 2].map((i) => s * s * s * a[i] + 3 * s * s * t * v1[i] + 3 * s * t * t * v2[i] + t * t * t * b[i]); };
  const tan = (t) => { const s = 1 - t; return [0, 1, 2].map((i) => 3 * s * s * (v1[i] - a[i]) + 6 * s * t * (v2[i] - v1[i]) + 3 * t * t * (b[i] - v2[i])); };
  const DIV = 200, arc = [0];
  for (let k = 1; k <= DIV; k++) { const p = at((k - 1) / DIV), q = at(k / DIV); arc.push(arc[k - 1] + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])); }
  const tOf = (u) => {
    const target = u * arc[DIV];
    let k = 0;
    while (k < DIV - 1 && arc[k + 1] < target) k++;
    return (k + (target - arc[k]) / (arc[k + 1] - arc[k])) / DIV;
  };
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k <= segments; k++) {
    const t = tOf(k / segments), p = at(t), d = tan(t);
    const dl = Math.hypot(...d) || 1;
    for (let i = 0; i < 3; i++) {
      const reach = r * Math.sqrt(Math.max(0, 1 - (d[i] / dl) ** 2));
      lo[i] = Math.min(lo[i], p[i] - reach);
      hi[i] = Math.max(hi[i], p[i] + reach);
    }
  }
  return [lo, hi];
}
const ROTARY_HOSE_RADIUS = 0.1, ROTARY_HOSE_SEGMENTS = 48;   // as src/rig/mudSystem.js builds the rotary hose (new Hose(...))

/*
 * Mousehole (fix round 2) as src/rig/substructure.js builds it from L.mousehole and
 * L.mouseholeCollarTop: the scabbard sleeve (radius 0.2) from 0.15 m below the floor to the underside
 * of the collar, and the safety yellow collar (radius 0.24, 0.08 m deep) whose top is the collar top.
 * The scabbard pipe into the ground lies below the rule's region.
 */
function mouseholeParts(L) {
  const [mx, my, mz] = L.mousehole, ct = L.mouseholeCollarTop;
  const cylY = (r, y0, y1) => [[mx - r, y0, mz - r], [mx + r, y1, mz + r]];
  return [cylY(0.2, my - 0.15, my + ct - 0.04), cylY(0.24, my + ct - 0.08, my + ct)];
}

/*
 * Discharge ground run (fix round 2) inside its rule's region, as src/rig/mudSystem.js builds it: the
 * 0.12 m pipe at HEADER_Y along z = L.standpipeRiserZ from GROUND_RUN_X to the standpipe riser at
 * L.standpipeX, and the corner ball (1.05 x the pipe radius) at each end. The run's other legs and the
 * riser lie outside the region.
 */
function groundRunParts(L) {
  const a = [GROUND_RUN_X, HEADER_Y, L.standpipeRiserZ], b = [L.standpipeX, HEADER_Y, L.standpipeRiserZ];
  return [cylBox(a, b, 0.12), ballBox(a, 0.12 * 1.05), ballBox(b, 0.12 * 1.05)];
}

/*
 * Racking board and fingerboard as src/rig/mast.js builds them from fingerboardGeometry(): each finger
 * is a steel body from the side rail to its safety yellow tip plus the tip box, then latches,
 * backbones, the frame (girders, end plates, gussets, walkway frame, brace plates), the grating bars
 * at `gratingPitch` and `gratingCrossPitch` over the grating extent, the railing (posts every 1.2 m,
 * top and mid rails and toe boards, src/geometry.js makeRailing) and the two knee braces.
 */
function boardParts(L) {
  const board = fingerboardGeometry();
  const steel = board.fingers.map(([a, b], i) => {
    const t = board.fingerTips[i];
    return a[0] < 0 ? [a, [t[0][0], b[1], b[2]]] : [[t[1][0], a[1], a[2]], b];
  });
  const [g0, g1] = board.grating;
  const [bw] = L.gratingBar;
  const bars = [];
  for (let x = g0[0]; x <= g1[0] + 1e-6; x += L.gratingPitch) bars.push([[x - bw / 2, g0[1], g0[2]], [x + bw / 2, g1[1], g1[2]]]);
  for (let z = g0[2]; z <= g1[2] + 1e-6; z += L.gratingCrossPitch) bars.push([[g0[0], g1[1] - 0.012, z - 0.004], [g1[0], g1[1], z + 0.004]]);
  const dk = board.deck;
  const [walk0, walk1] = L.boardWalkZ;
  const pts = [[-dk.x, dk.top, walk0], [-dk.x, dk.top, walk1], [dk.x, dk.top, walk1], [dk.x, dk.top, walk0]];
  const height = 1.1 - (dk.top - L.monkeyBoardY);
  const rail = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(len / 1.2));
    for (let k = 0; k <= n; k++) {
      if (k === n && i < pts.length - 2) continue;
      const p = a.map((v, j) => v + (b[j] - a[j]) * k / n);
      rail.push(cylBox(p, [p[0], p[1] + height, p[2]], 0.025));                         // post
    }
    for (const f of [1, 0.5]) rail.push(cylBox([a[0], a[1] + height * f, a[2]], [b[0], b[1] + height * f, b[2]], 0.022));   // top and mid rail
    const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]);
    const c = [(a[0] + b[0]) / 2, a[1] + 0.075, (a[2] + b[2]) / 2];
    const h = alongX ? [len / 2, 0.075, 0.02] : [0.02, 0.075, len / 2];
    rail.push([c.map((v, j) => v - h[j]), c.map((v, j) => v + h[j])]);                    // toe board
  }
  const braces = board.braces.map(([a, b, r]) => cylBox(a, b, r));
  const groups = { 'finger bodies': steel, 'finger tips': board.fingerTips, latches: board.latches, backbones: board.backbones,
    'frame, end plates and gussets': board.frame, 'grating bars': bars, railing: rail, 'knee braces': braces };
  return groups;
}

/*
 * Standpipe column as src/rig/mudSystem.js builds it: the discharge riser, the jog under the deck and
 * the standpipe (0.12 m pipe run with a ball at each corner), the steel gooseneck elbow, the fixed
 * end fittings of the rotary hose and its safety cable (src/structure.js), the manifold on the floor
 * with its two valves, the flow arrows beside the standpipe and the standpipe clamps inside the column.
 */
function standpipeParts(L, region) {
  const x = L.standpipeX, z = L.standpipeZ, rz = L.standpipeRiserZ, jogY = L.floorY - L.standpipeRiserDrop;
  const run = [[x, HEADER_Y, rz], [x, jogY, rz], [x, jogY, z], [x, L.standpipeTopY, z]];
  const pipe = [];
  for (let i = 0; i < run.length - 1; i++) pipe.push(cylBox(run[i], run[i + 1], 0.12));
  for (const p of run.slice(0, -1)) pipe.push(ballBox(p, 0.12 * 1.05));               // corner balls, the first at the ground run corner
  const fit = hoseFixedEndFittings();
  const inside = ([a, b]) => a[0] >= region.x[0] && b[0] <= region.x[1] && a[1] >= region.y[0] && b[1] <= region.y[1] && a[2] >= region.z[0] && b[2] <= region.z[1];
  return {
    'riser, jog and standpipe': pipe,
    'gooseneck elbow': gooseneckElbow().map(([a, b, r]) => cylBox(a, b, r)),
    'fixed hose end fittings': fit.steel.map(([a, b, r]) => cylBox(a, b, r)),
    'fixed hose safety cable': fit.cable.map(([a, b, r]) => cylBox(a, b, r)),
    manifold: [[[x - 0.3, L.floorY, z - 0.25], [x + 0.3, L.floorY + 1.4, z + 0.25]],
      ...[0.4, 0.9].map((dy) => [[x + 0.36, L.floorY + dy - 0.18, z - 0.18], [x + 0.44, L.floorY + dy + 0.18, z + 0.18]])],
    'flow arrows': [12, 17, 22, 27].map((y) => [[x - 0.35 - 0.16, y - 0.225, z - 0.16], [x - 0.35 + 0.16, y + 0.225, z + 0.16]]),
    'standpipe clamps in the column': standpipeClamps().map(([a, b]) => cylBox(a, b, 0.05, 'box')).filter(inside),
  };
}

function predictions(L, regions) {
  const STAND = L.pipeJointLength * L.standJoints;
  const nJoints = Math.max(1, Math.round(STAND / L.pipeJointLength));
  const slots = [];
  for (const z of L.setbackZs) for (const x of L.setbackXs) slots.push([x, z]);
  // a racked stand: body, a box and a pin tool joint per joint, and the pin nose (src/geometry.js makeTubular)
  const standPoints = slots.flatMap(([x, z]) => [
    [x, L.setbackY + STAND / 2, z],                                             // body centre
    ...Array.from({ length: nJoints }, (_, j) => [x, L.setbackY + STAND - j * L.pipeJointLength - 0.21, z]),   // box tool joints
  ]);
  const out = standpipeOutlet();
  const xs = L.setbackXs.map(Math.abs), zs = L.setbackZs;
  const padX = (Math.min(...xs) - 0.2 + Math.max(...xs) + 0.2) / 2, padZ = (Math.min(...zs) + Math.max(...zs)) / 2;
  const groupsOf = (g) => ({ parts: Object.values(g).flat(), groups: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length])) });
  const board = groupsOf(boardParts(L));
  const column = groupsOf(standpipeParts(L, regions.column));
  return {
    'setback stands': { count: slots.length * (2 * nJoints + 2), points: standPoints, tol: 0.01 },
    'setback pads': { count: 2, points: [[-padX, L.floorY + 0.025, padZ], [padX, L.floorY + 0.025, padZ]], tol: 0.01 },
    // fix round 1, job 7: every part as built (count and box), not one centre per whole finger
    'racking board and fingerboard': { count: board.parts.length, parts: board.parts, groups: board.groups, partTol: 0.015, points: [], tol: 0.05 },
    'standpipe clamps': { count: standpipeClamps().length, points: standpipeClamps().map(([a, b]) => a.map((v, i) => (v + b[i]) / 2)), tol: 0.05 },
    'standpipe, manifold and gooseneck': { count: column.parts.length, parts: column.parts, groups: column.groups, partTol: 0.015, points: [[L.standpipeX, (L.standpipeTopY + 7) / 2, L.standpipeZ]], tol: 0.05 },
    // fix round 2: the whole hose box from the shared sag rule, its end points and radius (0.02 m on
    // all six sides), in place of one point inside the box with 0.3 m to spare; the point is kept
    'rotary hose': { count: 1, points: [[out[0], out[1] - 1, out[2]]], tol: 0.3, contain: true,
      parts: [hoseBox(out, L.hoseInlet.map((v, i) => v + (i === 1 ? L.qReset : 0)), ROTARY_HOSE_RADIUS, L.rotaryHoseLength, L.rotaryHoseMinSag, ROTARY_HOSE_SEGMENTS)],
      groups: { 'rotary hose': 1 }, partTol: 0.02 },
    // fix round 2: the scabbard sleeve and the safety yellow collar on top (src/rig/substructure.js)
    'mousehole collar (stand building)': { count: mouseholeParts(L).length, parts: mouseholeParts(L), groups: { 'scabbard sleeve': 1, 'yellow collar': 1 }, partTol: 0.015, points: [], tol: 0 },
    // fix round 2: the run along the centre panel to the riser and a ball at each corner (src/rig/mudSystem.js)
    'discharge ground run to the standpipe': { count: groundRunParts(L).length, parts: groundRunParts(L), groups: { 'ground run pipe': 1, 'corner balls': 2 }, partTol: 0.015, points: [], tol: 0 },
  };
}

/*
 * Stage 7 part B1 (contract B1-08): the floor tools and hydraulics drawn from the shared pure shapes.
 * The view draws one mesh per rigid group and material of each shape (src/rig/primMeshes.js), and
 * the hoses as one chain each, so each rule's boxes are predicted from the shape itself, not read
 * from a built scene. Materials per part come from the same tables the view uses: the shape's own mat
 * field for the roughneck, the part kind for the slips, elevator and hydraulics. Everything is for the
 * reset state, the state the start-up check is taken in.
 */

/*
 * Fix round 1 (M3): the box collectBoxes should see for each B1 mesh at reset, from the shared shapes.
 * A mesh holds the primitives of one group and material, built in the frame of the group's first
 * primitive (src/rig/primMeshes.js), and collectBoxes takes the mesh's own box and turns it into world
 * space, so the predicted box is: every drawn vertex of those primitives (box corners; rod end rings
 * of 12 sides, or 32 over 0.06 m; ring profiles at the lathe's angle steps), in the group frame, their
 * box, and its eight corners back in world space. Hoses are one chain in world space per tool. The
 * frame rule is the view's own (primMatrix); every position and size comes from the shape, so a box
 * the view moves, scales or misplaces fails, not only one that changes the count.
 */
function primVerts(pr) {
  if (pr.type === 'box') {
    const out = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out.push(pr.centre.clone().addScaledVector(pr.axes[0], a * pr.half[0]).addScaledVector(pr.axes[1], b * pr.half[1]).addScaledVector(pr.axes[2], c * pr.half[2]));
    return out;
  }
  if (pr.type === 'rod') {
    const sides = pr.r > 0.06 ? 32 : 12, m = primMatrix(pr, false, new THREE.Matrix4()), len = pr.a.distanceTo(pr.b), out = [];
    for (let i = 0; i < sides; i++) { const t = (i / sides) * 2 * Math.PI; for (const y of [-len / 2, len / 2]) out.push(new THREE.Vector3(pr.r * Math.sin(t), y, pr.r * Math.cos(t)).applyMatrix4(m)); }
    return out;
  }
  if (pr.type === 'ring') {
    const len = pr.a1 - pr.a0, segs = Math.max(8, Math.ceil(len / (Math.PI / 24))), out = [];
    for (let i = 0; i <= segs; i++) {
      const a = pr.a0 + (len * i) / segs, d = pr.u.clone().multiplyScalar(Math.cos(a)).addScaledVector(pr.v, Math.sin(a));
      for (const [r, h] of pr.profile) out.push(pr.centre.clone().addScaledVector(d, r).addScaledVector(pr.n, h));
    }
    return out;
  }
  throw new Error(`b1PartBoxes: no vertex rule for a ${pr.type} primitive`);
}
const worldBox = (pts) => { const b = new THREE.Box3(); for (const p of pts) b.expandByPoint(p); return [b.min.toArray(), b.max.toArray()]; };
function meshBoxes(shape, matOf) {
  const bins = new Map(), firsts = new Map(), hose = [];
  for (const part of shape.parts) {
    const g = part.group || part.name;
    if (part.kind === 'hose') { for (const pr of part.prims) hose.push(...primVerts(pr)); continue; }
    if (!firsts.has(g)) firsts.set(g, part.prims[0]);
    for (const pr of part.prims) {
      const key = `${g}|${matOf(part, pr)}`;
      if (!bins.has(key)) bins.set(key, { g, pts: [] });
      bins.get(key).pts.push(...primVerts(pr));
    }
  }
  const out = [];
  for (const [key, { g, pts }] of bins) {
    const f = firsts.get(g), m = primMatrix(f, primFlip(f), new THREE.Matrix4()), inv = m.clone().invert();
    const local = new THREE.Box3();
    for (const p of pts) local.expandByPoint(p.clone().applyMatrix4(inv));
    out.push([key, [local.clone().applyMatrix4(m).min.toArray(), local.applyMatrix4(m).max.toArray()]]);
  }
  if (hose.length) out.push(['hoses', worldBox(hose)]);
  return out;
}
const B1_RESET = (L) => ({ q: L.qReset, linkTilt: 0, elevator: 0, elevatorUp: [0, 1, 0], handlerYaw: Math.PI, slips: 0, roughneck: 0, roughneckSwing: 0, roughneckGrip: 0, roughneckSpin: 0 });
// the views' material tables (src/rig/floorEquipment.js, src/rig/topDrive.js), as names only
const SLIPS_MAT = { segment: 'tdYellow', arm: 'dark', die: 'steel', rod: 'steel', handle: 'steel', barrel: 'subLight', bowl: 'sub', mount: 'sub' };
const slipsMat = (part, pr) => (pr.joint === 'fitting' && part.kind === 'arm' ? 'steel' : SLIPS_MAT[part.kind] || 'dark');
const HYD_MAT = { barrel: 'barrel', rod: 'steel', mount: 'yellow', bracket: 'yellow' };
const hydMat = (part) => HYD_MAT[part.kind] || 'dark';
const ELEV_MAT = { body: 'yellow', door: 'yellow', ear: 'yellow', latch: 'yellow', hinge: 'yellow', eye: 'steel', grip: 'grip' };
const elevMat = (part, pr) => (pr.finish === 'steel' ? 'steel' : ELEV_MAT[part.kind] || 'dark');
const rnMat = (part, pr) => pr.mat || part.mat;
/** Predicted B1 mesh boxes at reset by rule: { owner, parts: [[name, [lo, hi]]] }. Exported for probes. */
export function b1PartBoxes(L = LAYOUT) {
  const s0 = B1_RESET(L);
  const ev = elevatorShape(s0);
  // the two link bars, drawn as unit cylinders scaled between linkEnds (src/rig/topDrive.js): cylBox
  // is that rule (10 sided unit cylinder, its corners); radius from the shared LINK_RADIUS
  const links = linkEnds(s0, ev.frame).map((e) => [`link ${e.sx < 0 ? 'left' : 'right'}`, cylBox(e.top.toArray(), e.bottom.toArray(), LINK_RADIUS)]);
  return {
    slips: { owner: /^Rig\/FloorEquipment\/PowerSlips(\/.*)?$/, parts: meshBoxes(slipsShape(s0), slipsMat) },
    roughneck: { owner: /^Rig\/FloorEquipment\/IronRoughneck(\/.*)?$/, parts: meshBoxes(roughneckShape(s0), rnMat) },
    elevator: { owner: /^Rig\/ElevatorLinks(\/Elevator(\/.*)?|\/ElevatorLink(Left|Right))?$/, parts: [...meshBoxes(ev, elevMat), ...links] },
    hydraulics: { owner: /^Rig\/ElevatorLinks\/Hydraulics(\/.*)?$/, parts: meshBoxes(hydraulicsShape(s0), hydMat) },
  };
}
const B1_PART_TOL = 0.005;   // m, each predicted B1 mesh box against a drawn one, on all six bounds

/*
 * What main (be17ff7, before stage 7 part B1) drew for each B1 rule, counted from main's own source:
 *  - slips: src/rig/floorEquipment.js, 3 segments of 3 boxes each (insert, die face, handle), in a
 *    region of its travel: radius lerp(0.62, 0.155, slips) plus each box's reach, from rotaryTopY + 0.1
 *    to rotaryTopY + 0.35 plus the box heights
 *  - roughneck: the same file, carriage (base, column, arm, slew ring, power pack: 5), head (back
 *    plate and two jaw boxes a side: 5) and two rollers with a mark each (4): 14 boxes; the two
 *    floor track boxes are owned by FloorEquipment, not IronRoughneck, so they are not counted
 *  - elevator: src/rig/topDrive.js, fixed half, gate half, latch block, two link ears and the body
 *    block (6) and the two link bars (2): 8 boxes
 *  - link ears and tilt cylinders on the top drive body: one ear block and one tilt cylinder a side: 4
 */
const MAIN_B1 = { slips: 9, roughneck: 14, elevator: 8, earsAndTiltCyls: 4 };

/*
 * Branch regions of each B1 rule: the box of everything the part's shape draws over its whole travel
 * (shape sampled at 41 steps of each motion it has), with 0.05 m to spare, at the reset hoist. Main's
 * regions follow main's code for the same motions. The rotary bushing region is that torus alone.
 */
function b1Regions(L) {
  const R = (lo, hi, pad) => ({ x: [lo[0] - pad, hi[0] + pad], y: [lo[1] - pad, hi[1] + pad], z: [lo[2] - pad, hi[2] + pad] });
  // each state's predicted mesh boxes (the same local box turned to world as collectBoxes sees), so
  // the region is the travel of the boxes the check compares, not just of the vertices
  const span = (states, shapeOf, matOf, pad = 0.05) => {
    const b = new THREE.Box3();
    for (const s of states) for (const [, [lo, hi]] of meshBoxes(shapeOf(s), matOf)) { b.expandByPoint(new THREE.Vector3(...lo)); b.expandByPoint(new THREE.Vector3(...hi)); }
    return R(b.min.toArray(), b.max.toArray(), pad);
  };
  const steps = Array.from({ length: 41 }, (_, i) => i / 40);
  const s0 = B1_RESET(L);
  const slips = span(steps.map((k) => ({ ...s0, slips: k })), slipsShape, slipsMat);
  const roughneck = span([0, 1].flatMap((sw) => steps.flatMap((k) => [0, 1].map((g) => ({ ...s0, roughneck: k, roughneckSwing: sw * k, roughneckGrip: g, roughneckSpin: 0 })))), roughneckShape, rnMat);
  // the elevator, links and hydraulics at reset hang from the hoist: at the reset q, both handler turns,
  // doors open to shut; the links tilt only with the block well away from reset, so they are vertical
  const yawStates = [0, Math.PI].flatMap((yaw) => steps.map((e) => ({ ...s0, elevator: e, handlerYaw: yaw })));
  const evAll = (s) => { const ev = elevatorShape(s); return { parts: [...ev.parts, ...linkEnds(s, ev.frame).map((e, i) => ({ name: `link${i}`, kind: 'link', prims: [{ type: 'rod', a: e.top, b: e.bottom, r: LINK_RADIUS }] }))] }; };
  const elevator = span(yawStates, evAll, elevMat);
  const hydraulics = span(yawStates, hydraulicsShape, hydMat);
  // main's slips: three box segments (largest 0.3 m deep, 0.42 m tall) on radius 0.155 to 0.62
  const mr = 0.62 + 0.3, mainSlips = R([-mr, L.rotaryTopY + 0.1 - 0.21, -mr], [mr, L.rotaryTopY + 0.35 + 0.28, mr], 0.05);
  // main's roughneck: carriage from work to park, head out to its reach, slewed to the mousehole
  const mainRoughneck = R([L.roughneckWorkX - L.roughneckReach - 0.5, L.floorY, -(L.mousehole[2] + 0.5)], [L.roughneckParkX + 0.7, L.floorY + 1.6, L.mousehole[2] + 0.5], 0.05);
  // main's elevator and links: tube elevator (ring 0.2 m, tube 0.075 m) and links from the ears at
  // linkPivotX to the elevator ears at 0.34 m, open or shut, at the reset hoist
  const q = L.qReset, seatY = q + L.linkPivotLocal - L.linkLength;
  const mainElevator = R([-L.linkPivotX - 0.1, seatY - 0.2, -0.5], [L.linkPivotX + 0.1, q + L.linkPivotLocal + 0.1, 0.5], 0.05);
  // main's open rotary bushing: torus of radius rotaryBoreRadius - 0.07 and tube 0.12, at rotaryTopY - 0.02
  const br = L.rotaryBoreRadius - 0.07 + 0.12, by = L.rotaryTopY - 0.02;
  const bushing = R([-br, by - 0.12, -br], [br, by + 0.12, br], 0.01);
  return { slips, roughneck, elevator, hydraulics, mainSlips, mainRoughneck, mainElevator, bushing };
}

export function movedOnPurposeRules() {
  const L = LAYOUT, M = MAIN_LAYOUT;
  const B1P = b1PartBoxes(L), B1R = b1Regions(L);
  // the pipe handler link ears as src/rig/topDrive.js builds them on the handler group (its origin on
  // the well centre at the hoist, turned by handlerYaw, pi at reset; every piece is symmetric about its
  // own centre, so the turn only mirrors x): per side two cheek boxes, a 12 sided pin along x
  // (geometry box: half length along x, +-r across), and a web box back to the handler ring
  const handlerEars = [-1, 1].flatMap((sx0) => {
    const sx = -sx0, q = L.qReset, [ct, ch, cd] = L.handlerEarCheek;
    const bx = (w, h, d, x, y, z) => [[x - w / 2, q + y - h / 2, z - d / 2], [x + w / 2, q + y + h / 2, z + d / 2]];
    const pinLen = 2 * L.handlerEarCheekX + ct + 0.03, r = L.handlerEarPinR;
    return [
      ...[-1, 1].map((k) => bx(ct, ch, cd, sx * L.linkPivotX + k * L.handlerEarCheekX, L.linkPivotLocal + L.handlerEarCheekUp, 0)),
      [[sx * L.linkPivotX - pinLen / 2, q + L.linkPivotLocal - r, -r], [sx * L.linkPivotX + pinLen / 2, q + L.linkPivotLocal + r, r]],
      bx(0.34, 0.12, cd, sx * (L.linkPivotX - 0.2), L.linkPivotLocal + L.handlerEarCheekUp + ch / 2 - 0.06, 0),
    ];
  });
  const STAND = L.pipeJointLength * L.standJoints;
  const halfX = mastHalfXAtY;
  const bayH = (L.mastTopY - L.mastBaseY) / L.mastBays;
  const supportY = L.mastBaseY + Math.floor((L.monkeyBoardY - L.mastBaseY) / bayH) * bayH;
  const span = (v, m) => [Math.min(...v) - m, Math.max(...v) + m];
  const R = (x, y, z) => ({ x, y, z });
  const q = L.qReset;
  const stands = (xs, zs) => R(span(xs, 0.15), [L.setbackY - 0.15, L.setbackY + STAND + 0.15], span(zs, 0.15));
  const pads = (xs, zs) => R(span(xs.map(Math.abs).flatMap((x) => [x, -x]), 0.3), [L.floorY - 0.01, L.floorY + 0.06], span(zs, 0.3));
  const column = (x, z, z2) => R([x - 0.55, x + 0.75], [HEADER_Y - 0.15, L.standpipeTopY + 0.6], [Math.min(z, z2) - 0.4, Math.max(z, z2) + 0.4]);
  const clamps = (x, z, z2) => R([-L.mastBaseHalfX, x + 0.15], [L.floorY, L.standpipeTopY], [Math.min(z, z2) - 0.1, Math.max(z, z2) + 0.1]);
  const groundRun = (x) => R([GROUND_RUN_X - 0.15, x + 0.15], [HEADER_Y - 0.15, HEADER_Y + 0.15], [GROUND_RUN_Z - 0.15, GROUND_RUN_Z + 0.15]);
  const inlet = (h) => R([h[0] - 0.5, h[0] + 0.5], [q + h[1] - 0.5, q + h[1] + 0.5], [h[2] - 0.5, h[2] + 0.5]);
  const mh = L.mousehole;
  const mousehole = R([mh[0] - 0.3, mh[0] + 0.3], [L.floorY - 0.2, L.floorY + 0.7], [mh[2] - 0.3, mh[2] + 0.3]);
  // fix round 1: main's mast ring members that stage 7 removed are only those on the V-door face below
  // the top of the opening (mastFrontOpenTopY), not the ring at its top; main's board region is only
  // the board and fingers behind the rear face, so the unchanged rear ring members are not in it
  const ringTopY = L.mastFrontOpenTopY;
  const P = predictions(L, { column: column(L.standpipeX, L.standpipeZ, GROUND_RUN_Z) });
  return [
    { name: 'setback stands', owner: /^Rig\/FloorEquipment\/Setback$/, main: stands(M.setbackXs, M.setbackZs), branch: stands(L.setbackXs, L.setbackZs), expect: P['setback stands'] },
    { name: 'setback pads', owner: /^Rig\/FloorEquipment$/, main: pads(M.setbackXs, M.setbackZs), branch: pads(L.setbackXs, L.setbackZs), expect: P['setback pads'] },
    { name: 'racking board and fingerboard', owner: /^Rig\/Mast(\/RackingBoard)?$/,
      main: R([-halfX(L.monkeyBoardY) - 0.1, halfX(L.monkeyBoardY) + 0.1], [supportY - 0.1, L.monkeyBoardY + 1.2], [M.boardZ[0] - 0.1, M.boardZ[1] + 0.1]),
      branch: R([-Math.max(L.fingerRailX, halfX(supportY)) - 0.1, Math.max(L.fingerRailX, halfX(supportY)) + 0.1], [supportY - 0.1, L.monkeyBoardY + 1.2], [L.fingerboardFaceZ - 0.1, L.boardWalkZ[1] + 0.1]),
      expect: P['racking board and fingerboard'],
      // main's rear-face mast ring members cross this region but are not part of the board
      notMovedOnMain: (b) => b[4] - b[1] < 0.2 && b[5] - b[2] < 0.2 && Math.abs((b[2] + b[5]) / 2 + L.mastHalfZ) < 0.1
        && b[3] - b[0] >= 2 * halfX((b[1] + b[4]) / 2) - 0.3 },     // a ring member spans the mast face, leg to leg
    // removed only: the branch has no bracing on this face below the top of the opening
    { name: 'mast V-door face bracing', owner: /^Rig\/Mast(\/MastBracing)?$/,
      main: R([-L.mastBaseHalfX - 0.1, L.mastBaseHalfX + 0.1], [L.mastBaseY - 0.1, ringTopY + 0.1], [L.mastHalfZ - 0.1, L.mastHalfZ + 0.1]), branch: null,
      // the ring member at the top of the opening is kept on the branch
      notMovedOnMain: (b) => b[4] - b[1] < 0.2 && Math.abs((b[1] + b[4]) / 2 - ringTopY) < 0.1 && b[3] - b[0] >= 2 * halfX(ringTopY) - 0.3 },
    { name: 'standpipe, manifold and gooseneck', owner: /^MudSystem(\/FlowIndicators)?$/, main: column(M.standpipeX, M.standpipeZ, GROUND_RUN_Z), branch: column(L.standpipeX, L.standpipeZ, GROUND_RUN_Z), expect: P['standpipe, manifold and gooseneck'] },
    { name: 'standpipe clamps', owner: /^MudSystem$/, main: clamps(M.standpipeX, M.standpipeZ, L.mastHalfZ - 0.1), branch: clamps(L.standpipeX, L.standpipeZ, L.standpipeZ), expect: P['standpipe clamps'] },
    { name: 'discharge ground run to the standpipe', owner: /^MudSystem$/, main: groundRun(M.standpipeX), branch: groundRun(L.standpipeX), expect: P['discharge ground run to the standpipe'] },
    { name: 'rotary hose', owner: /^MudSystem\/RotaryHose$/, main: R([M.standpipeX - 0.5, M.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [M.hoseInlet[2] - 0.5, M.standpipeZ + 0.5]), branch: R([L.standpipeX - 0.5, L.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [L.standpipeZ - 0.5, L.hoseInlet[2] + 0.5]), expect: P['rotary hose'] },
    { name: 'top drive hose inlet', owner: /^Rig\/HoistingAssembly\/TopDrive$/, main: inlet(M.hoseInlet), branch: inlet(L.hoseInlet) },
    { name: 'mousehole collar (stand building)', owner: /^Rig\/Substructure$/, main: mousehole, branch: mousehole, expect: P['mousehole collar (stand building)'] },
    // the steel gooseneck pipe, its flange collar at the swivel housing and the lug bracket that carry
    // the moved hose inlet (stage 7 part A, dee15b7). The collar box sits just past the inlet region
    // above (it was a stray box before job 4 too), so the whole mount gets its own region: the bounds of
    // the segments src/structure.js topDriveInletMount draws, padded by each radius and 0.05 m.
    // Branch only: main has no gooseneck pipe or bracket.
    { name: 'top drive hose inlet gooseneck pipe and bracket', owner: /^Rig\/HoistingAssembly\/TopDrive$/, main: null,
      branch: (() => {
        const m = topDriveInletMount(), segs = [...m.pipe, ...m.bracket];
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const [a, b, r] of segs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a[k] - r - 0.05, b[k] - r - 0.05); hi[k] = Math.max(hi[k], a[k] + r + 0.05, b[k] + r + 0.05); }
        return R([lo[0], hi[0]], [q + lo[1], q + hi[1]], [lo[2], hi[2]]);
      })() },
    // stage 7 part B1 (B1-08), fix round 1 (M3). Each branch region is the box of the part's whole
    // travel, from its shared shape sampled over that travel, with 0.05 m to spare; every rule counts
    // its boxes on both sides, and on the branch each predicted mesh box (b1PartBoxes) must be matched
    // within 0.005 m. Main's side counts what main's own code drew (MAIN_B1, with where each comes from).
    { name: 'B1 power slips, bowl, cylinders and hose', owner: /^Rig\/FloorEquipment\/PowerSlips(\/.*)?$/,
      main: B1R.mainSlips, branch: B1R.slips,
      mainExpect: { count: MAIN_B1.slips },
      expect: { count: B1P.slips.parts.length, parts: B1P.slips.parts.map(([, b]) => b), groups: Object.fromEntries(B1P.slips.parts.map(([k]) => [k, 1])), partTol: B1_PART_TOL, points: [], tol: 0 } },
    // main's open rotary bushing torus, replaced by the slips bowl (drawn with the slips). Only that
    // torus: its region is the torus's own box (radius rotaryBoreRadius - 0.07, tube 0.12, at
    // rotaryTopY - 0.02) with 0.01 m to spare, so main's housing, top ring and trim ring are not in it
    { name: 'B1 rotary bushing replaced by the slips bowl', owner: /^Rig\/Substructure\/RotaryTable$/,
      main: B1R.bushing, branch: null, mainExpect: { count: 1 } },
    // iron roughneck: main's box carriage and head, the branch's machine from src/sim/roughneckShape.js
    { name: 'B1 iron roughneck', owner: /^Rig\/FloorEquipment\/IronRoughneck(\/.*)?$/,
      main: B1R.mainRoughneck, branch: B1R.roughneck,
      mainExpect: { count: MAIN_B1.roughneck },
      expect: { count: B1P.roughneck.parts.length, parts: B1P.roughneck.parts.map(([, b]) => b), groups: Object.fromEntries(B1P.roughneck.parts.map(([k]) => [k, 1])), partTol: B1_PART_TOL, points: [], tol: 0 } },
    // elevator and links: main's tube elevator and links, the branch's from src/sim/elevatorShape.js
    { name: 'B1 elevator and links', owner: /^Rig\/ElevatorLinks(\/Elevator(\/.*)?|\/ElevatorLink(Left|Right))?$/,
      main: B1R.mainElevator, branch: B1R.elevator,
      mainExpect: { count: MAIN_B1.elevator },
      expect: { count: B1P.elevator.parts.length, parts: B1P.elevator.parts.map(([, b]) => b), groups: Object.fromEntries(B1P.elevator.parts.map(([k]) => [k, 1])), partTol: B1_PART_TOL, points: [], tol: 0 } },
    // elevator door and link tilt hydraulics, new: src/sim/hydraulicsShape.js
    { name: 'B1 elevator door and link tilt hydraulics', owner: /^Rig\/ElevatorLinks\/Hydraulics(\/.*)?$/,
      main: null, branch: B1R.hydraulics,
      expect: { count: B1P.hydraulics.parts.length, parts: B1P.hydraulics.parts.map(([, b]) => b), groups: Object.fromEntries(B1P.hydraulics.parts.map(([k]) => [k, 1])), partTol: B1_PART_TOL, points: [], tol: 0 } },
    // main's link ear blocks and tilt cylinders on the top drive body: moved to the pipe handler (which
    // turns with handlerYaw), and the tilt cylinders replaced by the hydraulics. Main drew one ear block
    // and one tilt cylinder each side (be17ff7 src/rig/topDrive.js), so 4 boxes
    { name: 'B1 link ears and tilt cylinders off the top drive body', owner: /^Rig\/HoistingAssembly\/TopDrive$/,
      main: R([-0.95, 0.95], [q + 0.6, q + 1.7], [-0.2, 1.1]), branch: null, mainExpect: { count: MAIN_B1.earsAndTiltCyls } },
    // the pipe handler's link ears from src/rig/topDrive.js: per side two cheeks, a pin and a web
    { name: 'B1 pipe handler link ears, pins and webs', owner: /^Rig\/HoistingAssembly\/PipeHandler$/,
      main: null, branch: R([-L.linkPivotX - 0.12, L.linkPivotX + 0.12], [q + L.linkPivotLocal - 0.1, q + L.linkPivotLocal + 0.3], [-0.15, 0.15]),
      expect: { count: handlerEars.length, parts: handlerEars, groups: { 'ear cheeks, pins and webs': handlerEars.length }, partTol: B1_PART_TOL, points: [], tol: 0 } },
  ];
}

const insideRegion = (r, box) => r && box[0] >= r.x[0] && box[3] <= r.x[1] && box[1] >= r.y[0] && box[4] <= r.y[1] && box[2] >= r.z[0] && box[5] <= r.z[1];
export function movedOnPurpose(rules, side, box, owner) {
  return rules.find((r) => r.owner.test(owner) && insideRegion(r[side], box) && !(side === 'main' && r.notMovedOnMain && r.notMovedOnMain(box)))?.name ?? null;
}

/**
 * Per-rule layout comparison (fix round 1). For each rule with a prediction: the branch boxes with the
 * rule's owner inside its region are counted against the predicted count, and every predicted point
 * must lie inside one of them (or, with `contain`, the box must contain the point), and every
 * predicted part must match one box on all six bounds. With `main` (main's owned boxes, fix round 1
 * of job 5) each rule with `mainExpect` also counts main's boxes in its main region, so a rule cannot
 * excuse main boxes it does not describe. `matched` is the set of main indices that matchBoxes paired
 * with a branch box (unchanged on main and the branch); a rule for equipment that is gone (`branch:
 * null`) may hold none of them, so its region covers only what was removed. A main box that vanished
 * outside every rule is already a failure of the moved-on-purpose row, so an unchanged main box can
 * only vanish inside a rule, and these two counts bound what a rule can excuse. Returns a list of
 * failures.
 */
export function movedEquipmentFails(rules, branch, main = null, matched = null) {
  const fails = [];
  const n = branch.owners.length;
  if (main) {
    const nm = main.owners.length;
    for (const r of rules) {
      if (!r.main) continue;
      const mine = [], kept = [];
      for (let i = 0; i < nm; i++) {
        const b = main.boxes.slice(i * 6, i * 6 + 6);
        if (!r.owner.test(main.owners[i]) || !insideRegion(r.main, b) || (r.notMovedOnMain && r.notMovedOnMain(b))) continue;
        mine.push(i);
        if (matched && matched.has(i)) kept.push(i);
      }
      if (r.mainExpect && r.mainExpect.count !== undefined && mine.length !== r.mainExpect.count) fails.push(`${r.name}: ${mine.length} of main's boxes in its main region, main's code drew ${r.mainExpect.count}`);
      // a rule for equipment that is gone on the branch (branch: null) excuses only main boxes that
      // vanished; a main box in its region that is still on the branch is not equipment it removed
      if (!r.branch && kept.length) fails.push(`${r.name}: ${kept.length} of main's boxes in its region are still on the branch unchanged, so the rule is wider than what it removed`);
    }
  }
  for (const r of rules) {
    if (!r.expect || !r.branch) continue;
    const mine = [];
    for (let i = 0; i < n; i++) {
      const b = branch.boxes.slice(i * 6, i * 6 + 6);
      if (r.owner.test(branch.owners[i]) && insideRegion(r.branch, b)) mine.push(b);
    }
    const e = r.expect;
    if (e.count !== undefined && mine.length !== e.count) fails.push(`${r.name}: ${mine.length} boxes, src/layout.js predicts ${e.count}`);
    let missing = 0;
    let example = '';
    for (const p of e.points) {
      const hit = mine.some((b) => p[0] >= b[0] - e.tol && p[0] <= b[3] + e.tol && p[1] >= b[1] - e.tol && p[1] <= b[4] + e.tol && p[2] >= b[2] - e.tol && p[2] <= b[5] + e.tol
        && (e.contain || Math.abs((b[0] + b[3]) / 2 - p[0]) <= e.tol && Math.abs((b[2] + b[5]) / 2 - p[2]) <= e.tol));
      if (!hit) { missing++; if (!example) example = p.map((v) => v.toFixed(2)).join(','); }
    }
    if (missing) fails.push(`${r.name}: ${missing} of ${e.points.length} predicted positions have no box (e.g. ${example})`);
    if (e.parts) {
      // each predicted part must match one box of the rule (each box used once) on all six bounds
      const used = new Uint8Array(mine.length);
      let off = 0, gi = 0, miss = 0, ex = '';
      const names = Object.entries(e.groups || {});
      const missByGroup = {};
      e.parts.forEach(([a, b], k) => {
        while (gi < names.length && k >= off + names[gi][1]) { off += names[gi][1]; gi++; }
        const j = mine.findIndex((m, i) => !used[i] && Math.max(...[0, 1, 2].map((c) => Math.max(Math.abs(m[c] - a[c]), Math.abs(m[c + 3] - b[c])))) <= e.partTol);
        if (j >= 0) { used[j] = 1; return; }
        miss++;
        const g = names[gi]?.[0] ?? 'part';
        missByGroup[g] = (missByGroup[g] || 0) + 1;
        if (!ex) ex = `${g} at ${a.map((v, c) => ((v + b[c]) / 2).toFixed(2)).join(',')}`;
      });
      if (miss) fails.push(`${r.name}: ${miss} of ${e.parts.length} predicted parts have no matching box (${Object.entries(missByGroup).map(([g, n]) => `${g} ${n}`).join(', ')}; e.g. ${ex})`);
    }
  }
  return fails;
}
