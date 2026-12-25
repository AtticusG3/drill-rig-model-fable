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
import { fingerboardGeometry, standpipeClamps, standpipeOutlet, mastHalfXAtY } from '../../src/structure.js';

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
 * What src/layout.js predicts for the branch, per rule: `count` boxes, and `points`, each a centre
 * (x, y, z) that some box of the rule must contain (within `tol` m). Points are taken from the same
 * numbers the view builds from (src/layout.js and src/structure.js), never from a built scene.
 */
function predictions(L) {
  const STAND = L.pipeJointLength * L.standJoints;
  const nJoints = Math.max(1, Math.round(STAND / L.pipeJointLength));
  const slots = [];
  for (const z of L.setbackZs) for (const x of L.setbackXs) slots.push([x, z]);
  // a racked stand: body, a box and a pin tool joint per joint, and the pin nose (src/geometry.js makeTubular)
  const standPoints = slots.flatMap(([x, z]) => [
    [x, L.setbackY + STAND / 2, z],                                             // body centre
    ...Array.from({ length: nJoints }, (_, j) => [x, L.setbackY + STAND - j * L.pipeJointLength - 0.21, z]),   // box tool joints
  ]);
  const board = fingerboardGeometry();
  const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const out = standpipeOutlet();
  const xs = L.setbackXs.map(Math.abs), zs = L.setbackZs;
  const padX = (Math.min(...xs) - 0.2 + Math.max(...xs) + 0.2) / 2, padZ = (Math.min(...zs) + Math.max(...zs)) / 2;
  return {
    'setback stands': { count: slots.length * (2 * nJoints + 2), points: standPoints, tol: 0.01 },
    'setback pads': { count: 2, points: [[-padX, L.floorY + 0.025, padZ], [padX, L.floorY + 0.025, padZ]], tol: 0.01 },
    'racking board and fingerboard': { points: [...board.fingers.map(([a, b]) => mid(a, b)), ...board.beams.map(([a, b]) => mid(a, b)), [0, board.deck.y, (board.deck.z0 + board.deck.z1) / 2]], tol: 0.05 },
    'standpipe clamps': { count: standpipeClamps().length, points: standpipeClamps().map(([a, b]) => mid(a, b)), tol: 0.05 },
    'standpipe, manifold and gooseneck': { points: [[L.standpipeX, (L.standpipeTopY + 7) / 2, L.standpipeZ]], tol: 0.05 },
    'rotary hose': { count: 1, points: [[out[0], out[1] - 1, out[2]]], tol: 0.3, contain: true },
  };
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
  const HEADER_Y = 1.2, GROUND_RUN_X = -5.5, GROUND_RUN_Z = 0.6;   // discharge ground run (src/rig/mudSystem.js)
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
  const P = predictions(L);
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
    { name: 'discharge ground run to the standpipe', owner: /^MudSystem$/, main: groundRun(M.standpipeX), branch: groundRun(L.standpipeX) },
    { name: 'rotary hose', owner: /^MudSystem\/RotaryHose$/, main: R([M.standpipeX - 0.5, M.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [M.hoseInlet[2] - 0.5, M.standpipeZ + 0.5]), branch: R([L.standpipeX - 0.5, L.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [L.standpipeZ - 0.5, L.hoseInlet[2] + 0.5]), expect: P['rotary hose'] },
    { name: 'top drive hose inlet', owner: /^Rig\/HoistingAssembly\/TopDrive$/, main: inlet(M.hoseInlet), branch: inlet(L.hoseInlet) },
    { name: 'mousehole collar (stand building)', owner: /^Rig\/Substructure$/, main: mousehole, branch: mousehole },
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
  }
  return fails;
}
