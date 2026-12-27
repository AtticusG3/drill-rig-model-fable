// Moved-equipment comparison for the stage 4 S4-10 start-up check (replaces the collectBoxes
// comparison with main, which stage 7's layout change supersedes). Pure: numbers only, no page and
// no scene, so it runs in Node on any box list and in the stage 4 check on the built pages.
//
// 1. matchBoxes pairs main's boxes with the branch's within 0.01 m.
// 2. Every box that differs from main must belong to a rule of equipment stage 7 moved on purpose
//    (owner path and a tight region from src/layout.js), as before.
// 3. New in fix round 1, for each rule: the branch's boxes in the rule's region and owner are counted
//    and compared with what src/layout.js predicts (counts and positions, never copied from a built
//    scene), and main's boxes that are unchanged on main and the branch may not vanish: a main box
//    inside a rule's region that is not moved by that rule must still be on the branch.
import { LAYOUT } from '../../src/layout.js';
import { fingerboardGeometry, standpipeClamps, standpipeOutlet, mastHalfXAtY, gooseneckElbow, hoseFixedEndFittings, topDriveInletMount } from '../../src/structure.js';
import { hoseSag } from '../../src/hoseSag.js';
import { slipsShape } from '../../src/sim/slipsShape.js';
import { roughneckShape } from '../../src/sim/roughneckShape.js';
import { elevatorShape } from '../../src/sim/elevatorShape.js';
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
 * the hoses as one chain each, so the box count of each is predicted from the shape itself (groups
 * and materials), not read from a built scene. Materials per part come from the same table the view
 * uses: the shape's own mat field for the roughneck, the part kind for the slips, elevator and
 * hydraulics. Counts are for the reset state, the state the start-up check is taken in.
 */
function groupMaterialCount(shape, matOf, skip = () => false) {
  const keys = new Set();
  for (const part of shape.parts) {
    if (skip(part)) continue;
    for (const pr of part.prims) keys.add(`${part.group || part.name}|${matOf(part, pr)}`);
  }
  return keys.size;
}
function b1Predictions(L) {
  const s0 = { q: L.qReset, linkTilt: 0, elevator: 0, elevatorUp: [0, 1, 0], handlerYaw: Math.PI, slips: 0, roughneck: 0, roughneckSwing: 0, roughneckGrip: 0, roughneckSpin: 0 };
  const hose = (p) => p.kind === 'hose';
  // slips: the view's SLIPS_MAT by kind (src/rig/floorEquipment.js), copied here as material names
  // only: segment yellow, arm dark, die, rod and handle bright steel, an arm's hose fitting bright steel
  const SLIPS_MAT = { segment: 'tdYellow', arm: 'dark', die: 'steel', rod: 'steel', handle: 'steel', barrel: 'subLight', bowl: 'sub', mount: 'sub' };
  const slips = groupMaterialCount(slipsShape(s0), (part, pr) => (pr.joint === 'fitting' && part.kind === 'arm' ? 'steel' : SLIPS_MAT[part.kind] || 'dark'), hose);
  const roughneck = groupMaterialCount(roughneckShape(s0), (part, pr) => pr.mat || part.mat, hose) + 1;   // + the hose chain
  // hydraulics: the view's HYD_MAT by kind (src/rig/topDrive.js): mount and bracket share safety yellow
  const HYD_MAT = { barrel: 'dark', rod: 'steel', mount: 'yellow', bracket: 'yellow' };
  const hyd = groupMaterialCount(hydraulicsShape(s0), (part) => HYD_MAT[part.kind] || 'dark', hose) + 1;   // + the hose chain
  return { slips, roughneck, hydraulics: hyd, elevator: elevatorShape(s0).parts.length };
}

export function movedOnPurposeRules() {
  const L = LAYOUT, M = MAIN_LAYOUT;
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
  const B1 = b1Predictions(L);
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
    // stage 7 part B1 (B1-08). Regions: the parts' whole travel about the well centre, the roughneck
    // track or the hoist at reset, with 0.1 m to spare.
    // power slips: main's four box segments in the rotary, the branch's segments, dies, handles,
    // arms, cylinders, bowl and hose from src/sim/slipsShape.js
    { name: 'B1 power slips, bowl, cylinders and hose', owner: /^Rig\/FloorEquipment\/PowerSlips(\/.*)?$/,
      main: R([-L.rotaryRadius, L.rotaryRadius], [L.rotaryTopY - 0.1, L.rotaryTopY + 0.75], [-L.rotaryRadius, L.rotaryRadius]),
      branch: R([-L.rotaryRadius, L.rotaryRadius], [L.floorY - 0.4, L.rotaryTopY + 0.45], [-L.rotaryRadius, L.rotaryRadius]),
      expect: { count: B1.slips + 1, points: [[0, L.rotaryTopY, 0]], tol: 0.7, contain: true } },   // + the hose chain
    // main's open rotary bushing: replaced by the slips bowl (drawn with the slips)
    { name: 'B1 rotary bushing replaced by the slips bowl', owner: /^Rig\/Substructure\/RotaryTable$/,
      main: R([-L.rotaryRadius, L.rotaryRadius], [L.rotaryTopY - 0.2, L.rotaryTopY + 0.15], [-L.rotaryRadius, L.rotaryRadius]), branch: null },
    // iron roughneck: main's box carriage and head, the branch's machine from src/sim/roughneckShape.js
    { name: 'B1 iron roughneck', owner: /^Rig\/FloorEquipment\/IronRoughneck(\/.*)?$/,
      main: R([L.roughneckWorkX - L.roughneckReach - 0.7, L.roughneckParkX + 0.8], [L.floorY, L.floorY + 1.7], [-0.75, 0.75]),
      branch: R([L.roughneckParkX - L.roughneckReach - 0.8, L.roughneckParkX + 0.7], [L.floorY, L.floorY + 2.1], [-0.75, 0.75]),
      expect: { count: B1.roughneck, points: [[L.roughneckParkX, L.floorY + 0.5, 0]], tol: 0.6, contain: true } },
    // elevator and links: main's tube elevator and links, the branch's from src/sim/elevatorShape.js
    { name: 'B1 elevator and links', owner: /^Rig\/ElevatorLinks(\/Elevator(\/.*)?|\/ElevatorLink(Left|Right))?$/,
      main: R([-1.0, 1.0], [q - 2.4, q + 1.1], [-0.6, 0.6]), branch: R([-1.0, 1.0], [q - 2.4, q + 1.1], [-0.6, 0.6]),
      expect: { count: 12, points: [[0, q + L.linkPivotLocal - L.linkLength, 0]], tol: 0.4, contain: true } },
    // elevator door and link tilt hydraulics, new: src/sim/hydraulicsShape.js
    { name: 'B1 elevator door and link tilt hydraulics', owner: /^Rig\/ElevatorLinks\/Hydraulics(\/.*)?$/,
      main: null, branch: R([-1.0, 1.0], [q - 2.4, q + 1.3], [-0.6, 0.6]),
      expect: { count: B1.hydraulics, points: [], tol: 0 } },
    // main's link ear blocks and tilt cylinders on the top drive body, and its backup wrench: moved to
    // the pipe handler (which turns with handlerYaw), and the tilt cylinders replaced by the hydraulics
    { name: 'B1 link ears and tilt cylinders off the top drive body', owner: /^Rig\/HoistingAssembly\/TopDrive$/,
      main: R([-0.95, 0.95], [q + 0.6, q + 1.7], [-0.2, 1.1]), branch: null },
    { name: 'B1 pipe handler link ears, pins and webs', owner: /^Rig\/HoistingAssembly\/PipeHandler$/,
      main: null, branch: R([-L.linkPivotX - 0.12, L.linkPivotX + 0.12], [q + L.linkPivotLocal - 0.1, q + L.linkPivotLocal + 0.3], [-0.15, 0.15]),
      expect: { count: 8, points: [-1, 1].map((sx) => [sx * L.linkPivotX, q + L.linkPivotLocal, 0]), tol: 0.05, contain: true } },
  ];
}

const insideRegion = (r, box) => r && box[0] >= r.x[0] && box[3] <= r.x[1] && box[1] >= r.y[0] && box[4] <= r.y[1] && box[2] >= r.z[0] && box[5] <= r.z[1];
export function movedOnPurpose(rules, side, box, owner) {
  return rules.find((r) => r.owner.test(owner) && insideRegion(r[side], box) && !(side === 'main' && r.notMovedOnMain && r.notMovedOnMain(box)))?.name ?? null;
}

/**
 * Per-rule layout comparison on the branch (fix round 1). For each rule with a prediction: the branch
 * boxes with the rule's owner inside its region are counted against the predicted count, and every
 * predicted point must lie inside one of them (or, with `contain`, the box must contain the point).
 * Returns a list of failures.
 */
export function movedEquipmentFails(rules, branch) {
  const fails = [];
  const n = branch.owners.length;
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
