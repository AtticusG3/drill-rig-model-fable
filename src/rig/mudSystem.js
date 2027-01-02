import * as THREE from 'three';
import { MATERIALS } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { box, cyl, cylX, cylZ, makeSkid, makeRailing, makeLadder, makePipeRun, polylineCurve, Hose, sphere, beamBetween, BeamBatch, v3 } from '../geometry.js';
import { mergeStatic } from '../merge.js';
import { standpipeClamps, standpipeOutlet as gooseneckOutlet, gooseneckElbow, hoseFixedEndFittings } from '../structure.js';

/* ------------------------------------------------------------------ */
/*  Cuttings route: discharge lip, chute over the tank wall, bin       */
/* ------------------------------------------------------------------ */
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pc = new THREE.Vector3(), _pm = new THREE.Vector3();
/**
 * A six-sided solid from its eight corners in world space: bottom a b c d and top e f g h. Flat
 * shaded, with the same attributes as a box so it merges with boxes. Each face is turned on its own
 * to face away from the centre of the solid, so the corners may go round either way.
 */
function plate(corners, material) {
  const [a, b, c, d, e, f, g, h] = corners;
  const centre = new THREE.Vector3();
  for (const p of corners) centre.add(p);
  centre.multiplyScalar(1 / 8);
  const faces = [[a, d, c, b], [e, f, g, h], [a, b, f, e], [b, c, g, f], [c, d, h, g], [d, a, e, h]];
  const pos = [], nor = [], uv = [], idx = [];
  for (const face of faces) {
    _pa.subVectors(face[1], face[0]); _pb.subVectors(face[2], face[0]); _pc.crossVectors(_pa, _pb).normalize();
    _pm.copy(face[0]).add(face[1]).add(face[2]).add(face[3]).multiplyScalar(0.25).sub(centre);
    let q = face;
    if (_pc.dot(_pm) < 0) { q = [face[0], face[3], face[2], face[1]]; _pc.negate(); }
    const base = pos.length / 3;
    for (const p of q) { pos.push(p.x, p.y, p.z); nor.push(_pc.x, _pc.y, _pc.z); }
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  const m = new THREE.Mesh(geom, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Cuttings leave the active system. Each shaker walks them off the end of its screen deck over a short
 * discharge lip into a sloped galvanised chute, which carries them over the -Z wall of the shaker tank
 * and drops them into an open cuttings bin on the ground outside it. Usual practice on land rigs: the
 * cuttings go off the end of the deck into a chute, ditch, catch tank or skip beside the mud tanks,
 * never back into the tank (references in docs/effects.md).
 *
 * The -Z handrail has one gap per chute, only as wide as the chute, with a post at each side. The top
 * rail runs on over the gap, and a galvanised plate between the chute sides closes the gap from the top
 * of the sides up to the top rail. Below the sides the chute body itself fills the gap, down to 10 cm
 * over the toe board, so there is no opening a person could pass through: only the cuttings go through,
 * inside the chute. A strut each side carries the chute from the tank wall.
 *
 * Clear of the equaliser pipes (x tankX - 3.5 and tankX + 4.5, 0.8 m up) and their valves, of the next
 * tank (its +Z wall 5 m behind the shaker tank wall), and of every walkway, truck route and animal
 * area. The cuttings in each bin are a fixed shape: the heap does not grow.
 */
function buildCuttingsRoute(shakers, shakerXs, { tankX, tl, tw, th, sz }) {
  const tilt = -4 * Math.PI / 180;
  const railZ = sz - tw / 2;                         // the -Z tank wall and its handrail plane
  const T = 0.04;                                    // plate thickness
  const slope = 50 * Math.PI / 180;                  // chute floor, from the horizontal
  const LIP = 0.3;                                   // discharge lip plate past the end of the screen deck
  // the front of the vibrating basket reaches z sz - 1.065 (its top edge, leaning out with the 4 degree
  // tilt). The chute's back plate stands 6 cm clear of it, so the chute never touches the basket, and
  // the lip reaches 10 cm past the back plate (14 cm above its top), so the chips drop inside the chute
  const z0 = sz - 1.165, z1 = railZ - 1.1;           // top end and mouth
  const y0 = th + 0.62;                              // chute floor at the top end, under the lip
  const floorY = (z) => y0 - (z0 - z) * Math.tan(slope);
  const SIDE = 0.4;                                  // chute side height above the floor
  const W0 = 2.4, W1 = 1.0;                          // inside width at the top end (the basket width) and at the mouth
  // bins: the -X bin is moved toward +X to stay 0.36 m clear of the equaliser pipe at x tankX - 3.5
  const pipeX = tankX - 3.5, pipeR = 0.14;
  const BIN = { w: 1.3, d: 1.7, h: 1.0, wall: 0.05 };
  const binXs = shakerXs.map((x) => Math.max(x, pipeX + pipeR + 0.36 + BIN.w / 2));
  const chutes = [], bins = [];
  const gaps = [];
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  shakerXs.forEach((cx0, k) => {
    const cx1 = binXs[k];
    const centre = (z) => cx0 + (cx1 - cx0) * (z0 - z) / (z0 - z1);
    const half = (z) => (W0 + (W1 - W0) * (z0 - z) / (z0 - z1)) / 2;
    // discharge lip: a plate on the basket continuing the screen deck, in the basket's frame
    const lip = box(2.2, 0.03, LIP, MATERIALS.galvanised, 0, 0.275, -0.85 - LIP / 2);
    lip.position.applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt).add(new THREE.Vector3(cx0, th + 0.95, sz - 0.1));
    lip.rotation.x = tilt;
    shakers.add(lip);
    // floor: from the top end to the mouth, the full inside width plus the sides
    const e0 = half(z0) + T, e1 = half(z1) + T;
    shakers.add(plate([
      v(centre(z0) - e0, floorY(z0) - T, z0), v(centre(z0) + e0, floorY(z0) - T, z0), v(centre(z1) + e1, floorY(z1) - T, z1), v(centre(z1) - e1, floorY(z1) - T, z1),
      v(centre(z0) - e0, floorY(z0), z0), v(centre(z0) + e0, floorY(z0), z0), v(centre(z1) + e1, floorY(z1), z1), v(centre(z1) - e1, floorY(z1), z1),
    ], MATERIALS.galvanised));
    // sides, upright, following the taper
    for (const s of [-1, 1]) {
      const i0 = centre(z0) + s * half(z0), o0 = centre(z0) + s * (half(z0) + T);
      const i1 = centre(z1) + s * half(z1), o1 = centre(z1) + s * (half(z1) + T);
      shakers.add(plate([
        v(i0, floorY(z0) - T, z0), v(o0, floorY(z0) - T, z0), v(o1, floorY(z1) - T, z1), v(i1, floorY(z1) - T, z1),
        v(i0, floorY(z0) + SIDE, z0), v(o0, floorY(z0) + SIDE, z0), v(o1, floorY(z1) + SIDE, z1), v(i1, floorY(z1) + SIDE, z1),
      ], MATERIALS.galvanised));
    }
    // back plate at the top end, so nothing falls behind the chute
    shakers.add(box(2 * e0, SIDE + T, T, MATERIALS.galvanised, centre(z0), floorY(z0) - T + (SIDE + T) / 2, z0 + T / 2));
    // where the chute crosses the handrail plane
    const xa = centre(railZ) - half(railZ) - T, xb = centre(railZ) + half(railZ) + T;
    const topAtRail = floorY(railZ) + SIDE;
    gaps.push({ xa, xb, topAtRail, under: floorY(railZ) - T });
    // the plate that closes the gap above the chute, between its sides, up to the top rail
    shakers.add(box(xb - xa, th + 0.98 - topAtRail, T, MATERIALS.galvanised, (xa + xb) / 2, (topAtRail + th + 0.98) / 2, railZ));
    // the toe board runs on under the chute, so the only opening left is under 5 cm high
    shakers.add(box(xb - xa, 0.15, T, MATERIALS.safetyYellow, (xa + xb) / 2, th + 0.075, railZ));
    // a knee brace each side from the tank wall up to the chute floor near the mouth
    const zs = z1 + 0.2;
    for (const s of [-1, 1]) {
      const xs = centre(zs) + s * (half(zs) + T / 2);
      shakers.add(beamBetween(v(xs, floorY(zs) - T, zs), v(xs, th - 1.3, railZ - 0.03), 0.04, MATERIALS.galvanised, 'box'));
    }
    chutes.push({
      x0: cx0, x1: cx1, z0, z1, y0: floorY(z0), y1: floorY(z1), slope, halfWidth0: W0 / 2, halfWidth1: W1 / 2, side: SIDE, wall: T,
      lip: LIP,
      rail: { xa, xb, floorY: floorY(railZ), top: topAtRail },
    });
    // open cuttings bin on the ground, under the chute mouth; its near wall 0.2 m on the tank side of the mouth
    const { w, d, h, wall } = BIN;
    const bx = cx1, bz = z1 + 0.2 - d / 2;
    const bin = { x: bx, z: bz, width: w, depth: d, height: h, wall };
    shakers.add(box(w, wall, d, MATERIALS.tankGreenDark, bx, wall / 2, bz));
    for (const s of [-1, 1]) {
      shakers.add(box(wall, h, d, MATERIALS.tankGreenDark, bx + s * (w - wall) / 2, h / 2, bz));
      shakers.add(box(w - 2 * wall, h, wall, MATERIALS.tankGreenDark, bx, h / 2, bz + s * (d - wall) / 2));
    }
    // the cuttings in it: a level fill and one heap on it with sloping sides, its top under where the
    // stream lands, mounded a little over the rim as a box nearly due for emptying is. Wet cuttings
    // stand at up to 60 to 70 degrees; this heap has slumped to 30 to 55. A fixed shape: it does not grow
    const iw = w - 2 * wall, id = d - 2 * wall;
    const fill = wall + 0.5, peak = h + 0.15;
    shakers.add(box(iw, fill - wall, id, MATERIALS.mudBrown, bx, (wall + fill) / 2, bz));
    const topW = 0.4, topD = 0.5;
    const x0b = bx - iw / 2, x1b = bx + iw / 2, z0b = bz - id / 2, z1b = bz + id / 2;
    const pz = Math.max(z0b + topD / 2 + 0.2, Math.min(z1b - topD / 2 - 0.2, z1 - 0.32));
    shakers.add(plate([
      v(x0b, fill - 0.02, z0b), v(x1b, fill - 0.02, z0b), v(x1b, fill - 0.02, z1b), v(x0b, fill - 0.02, z1b),
      v(bx - topW / 2, peak, pz - topD / 2), v(bx + topW / 2, peak, pz - topD / 2), v(bx + topW / 2, peak, pz + topD / 2), v(bx - topW / 2, peak, pz + topD / 2),
    ], MATERIALS.mudBrown));
    bin.heap = { fill, peak, x0: x0b, x1: x1b, z0: z0b, z1: z1b, tx0: bx - topW / 2, tx1: bx + topW / 2, tz0: pz - topD / 2, tz1: pz + topD / 2 };
    bins.push(bin);
  });
  // -Z handrail in pieces between the gaps (a post at each side of each gap), then round the +X corner
  const P = 0.03;                                    // post set just outside the chute side
  const xs = [tankX - tl / 2];
  for (const g of gaps) xs.push(g.xa - P, g.xb + P);
  xs.push(tankX + tl / 2);
  for (let i = 0; i < xs.length; i += 2) {
    const pts = [v3(xs[i], th, railZ), v3(xs[i + 1], th, railZ)];
    if (i + 2 >= xs.length) pts.push(v3(tankX + tl / 2, th, sz + tw / 2));
    shakers.add(makeRailing(pts, { height: 1.0, postSpacing: 1.5 }));
  }
  // the top rail runs on over each gap
  for (const g of gaps) shakers.add(beamBetween(v3(g.xa - P, th + 1.0, railZ), v3(g.xb + P, th + 1.0, railZ), 0.022, MATERIALS.safetyYellow, 'cyl'));
  return { chutes, bins, rail: { z: railZ, top: th + 1.0, mid: th + 0.5, tankTop: th, gaps } };
}

/**
 * Drilling-fluid circulation: mud pumps (-X, -Z) -> discharge header ->
 * standpipe on the mast -> rotary hose -> top drive -> drill string ->
 * bell nipple -> flowline -> shale shakers -> mud tanks -> suction -> pumps.
 */
export function buildMudSystem(hoist, bop) {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'MudSystem';

  const tankX = L.mudTankX;
  const tl = L.mudTankLength;
  const tw = L.mudTankWidth;
  const th = L.mudTankHeight;

  /* ------------------------------------------------------------------ */
  /*  Shaker tank + shale shakers + flowline                             */
  /* ------------------------------------------------------------------ */
  const shakers = new THREE.Group();
  shakers.name = 'ShaleShakers';
  const sz = L.shakerTankZ;
  shakers.add(box(tl, th, tw, MATERIALS.tankGreenDark, tankX, th / 2, sz));
  shakers.add(box(tl - 0.2, 0.06, tw - 0.2, MATERIALS.mudBrown, tankX, th + 0.03, sz));  // mud surface
  // possum belly (distribution box) along the +Z edge, fed by the flowline
  shakers.add(box(7.5, 0.6, 0.6, MATERIALS.tankGreen, tankX - 0.2, th + 1.3, sz + tw / 2 - 0.1));
  const shakerXs = [tankX - 2.8, tankX + 2.4];
  for (const x of shakerXs) {
    const basket = new THREE.Group();
    basket.position.set(x, th + 0.95, sz - 0.1);
    basket.rotation.x = -4 * Math.PI / 180;                              // screens slope down toward -Z
    basket.add(box(2.4, 0.5, 1.9, MATERIALS.tankGreen, 0, 0, 0));
    basket.add(box(2.2, 0.04, 1.7, MATERIALS.galvanised, 0, 0.27, 0));   // screen deck
    for (const dz of [-0.45, 0.45]) basket.add(cylX(0.18, 0.5, MATERIALS.motorBlue, 16, 0, 0.5, dz));   // vibrator motors
    basket.add(box(0.5, 0.35, 1.2, MATERIALS.motorGrey, 0, 0.42, 0));
    shakers.add(basket);
    for (const sx of [-1, 1]) for (const dz of [-1, 1]) shakers.add(cyl(0.08, 0.08, 0.5, MATERIALS.galvanised, 8, x + sx * 1.0, th + 0.45, sz + dz * 0.8));  // springs/legs
  }
  // cuttings chutes and bins: the cuttings leave the active system over the -Z tank wall
  const cut = buildCuttingsRoute(shakers, shakerXs, { tankX, tl, tw, th, sz });
  shakers.add(makeLadder(tankX - tl / 2 - 0.3, 0.05, th + 0.2, sz, { rotationY: Math.PI / 2 }));
  group.add(shakers);

  // flowline from the bell nipple (slopes down toward the shakers)
  const flowPts = [bop.bellNippleOutlet.clone(), v3(0.5, 6.6, -0.6), v3(0.5, 4.8, sz + tw / 2 + 0.6), v3(0.5, 4.3, sz + tw / 2 - 0.1)];
  const flowline = makePipeRun(flowPts, 0.2, MATERIALS.pipeDarkGreen);
  flowline.name = 'Flowline';
  group.add(flowline);
  // flowline supports
  for (const [z, y] of [[-4, 6.0], [-9, 5.3]]) group.add(box(0.15, y, 0.15, MATERIALS.galvanised, 0.5, y / 2, z));

  /* ------------------------------------------------------------------ */
  /*  Mud tanks                                                          */
  /* ------------------------------------------------------------------ */
  const tanks = new THREE.Group();
  tanks.name = 'MudTanks';
  const tankCentres = [];
  L.mudTankZs.forEach((z, i) => {
    tanks.add(box(tl, th, tw, MATERIALS.tankGreen, tankX, th / 2, z));
    tankCentres.push(v3(tankX, th / 2, z));
    // fluid surface, from the -Z wall to the edge of the walkway: their tops are level, so they must not overlap
    tanks.add(box(tl - 0.2, 0.06, tw - 1.0, MATERIALS.mudBrown, tankX, th + 0.03, z - 0.4));
    // skid runners
    for (const dz of [-tw / 2 + 0.2, tw / 2 - 0.2]) tanks.add(box(tl, 0.25, 0.3, MATERIALS.subSteel, tankX, 0.125, z + dz));
    // top walkway along the +Z edge with handrail, and stiffener ribs on the side
    tanks.add(box(tl, 0.06, 0.9, MATERIALS.grating, tankX, th + 0.03, z + tw / 2 - 0.45));
    tanks.add(makeRailing([v3(tankX - tl / 2, th, z + tw / 2), v3(tankX + tl / 2, th, z + tw / 2)], { height: 1.0, postSpacing: 1.5 }));
    tanks.add(makeRailing([v3(tankX - tl / 2, th, z - tw / 2), v3(tankX + tl / 2, th, z - tw / 2)], { height: 1.0, postSpacing: 1.5, toeBoard: false }));
    for (let x = -tl / 2 + 1; x < tl / 2; x += 2) tanks.add(box(0.12, th - 0.2, 0.1, MATERIALS.tankGreenDark, tankX + x, th / 2, z - tw / 2 - 0.05));
    // access ladder at the +X end
    tanks.add(makeLadder(tankX + tl / 2 + 0.3, 0.05, th + 0.2, z, { rotationY: -Math.PI / 2 }));
    // agitators: motor + gearbox on top, shaft into the tank
    for (const ax of [tankX - 3, tankX + 3]) {
      tanks.add(box(0.7, 0.4, 0.7, MATERIALS.motorGrey, ax, th + 0.2, z - 0.4));
      tanks.add(cyl(0.3, 0.3, 0.7, MATERIALS.motorBlue, 20, ax, th + 0.75, z - 0.4));
      tanks.add(cyl(0.06, 0.06, th, MATERIALS.galvanised, 8, ax, th / 2, z - 0.4));
    }
    // cross-over walkway to the next tank
    if (i < L.mudTankZs.length - 1) {
      const zMid = (z + L.mudTankZs[i + 1]) / 2;
      tanks.add(box(1.2, 0.06, 1.1, MATERIALS.grating, tankX + 4, th + 0.03, zMid));
      tanks.add(box(1.2, 0.06, 1.1, MATERIALS.grating, tankX - 4, th + 0.03, zMid));
    }
  });
  // equaliser pipework between tanks (two lines at low level) and valves
  for (const x of [tankX - 3.5, tankX + 4.5]) {
    const pts = [];
    for (const z of L.mudTankZs) pts.push(v3(x, 0.8, z));
    pts.unshift(v3(x, 0.8, sz));
    tanks.add(makePipeRun(pts, 0.14, MATERIALS.pipeDarkGreen));
    for (let i = 0; i < L.mudTankZs.length; i++) {
      const z = (L.mudTankZs[i] + (i === 0 ? sz : L.mudTankZs[i - 1])) / 2;
      tanks.add(box(0.35, 0.35, 0.35, MATERIALS.safetyRed, x, 0.8, z));
      tanks.add(cyl(0.03, 0.03, 0.5, MATERIALS.galvanised, 6, x, 1.1, z));
    }
  }
  // solids control on the first tank: degasser, desander/desilter cones, centrifuge
  const sc = L.mudTankZs[0];
  tanks.add(cyl(0.6, 0.6, 2.4, MATERIALS.tankGreenDark, 24, tankX - 1.0, th + 1.2, sc - 0.5));
  tanks.add(cyl(0.2, 0.6, 0.4, MATERIALS.tankGreenDark, 24, tankX - 1.0, th + 2.6, sc - 0.5));
  tanks.add(cyl(0.08, 0.08, 1.2, MATERIALS.galvanised, 8, tankX - 1.0, th + 3.4, sc - 0.5));   // vent
  for (let i = 0; i < 4; i++) {
    const cx = tankX + 1.2 + i * 0.55;
    tanks.add(cyl(0.28, 0.06, 1.1, MATERIALS.safetyYellowDark, 14, cx, th + 1.05, sc - 0.6));
    tanks.add(cyl(0.28, 0.28, 0.3, MATERIALS.safetyYellowDark, 14, cx, th + 1.75, sc - 0.6));
  }
  tanks.add(box(2.6, 0.5, 0.4, MATERIALS.tankGreenDark, tankX + 2.0, th + 2.1, sc - 0.6));   // cone inlet manifold
  tanks.add(box(2.4, 1.2, 1.0, MATERIALS.motorGrey, tankX + 4.5, th + 0.6, sc - 0.6));       // centrifuge
  tanks.add(cylX(0.5, 1.4, MATERIALS.motorBlue, 20, tankX + 4.5, th + 0.95, sc - 0.6));
  group.add(tanks);

  // suction manifold along the -X ends of the tanks toward the pumps
  const suctionPts = [];
  for (const z of L.mudTankZs) suctionPts.push(v3(tankX - tl / 2 - 0.5, 0.7, z));
  const suctionHeader = makePipeRun([...suctionPts].reverse().concat([v3(tankX - tl / 2 - 0.5, 0.7, L.mudTankZs[0] + 1.5)]), 0.2, MATERIALS.pipeDarkGreen);
  group.add(suctionHeader);
  for (const z of L.mudTankZs) group.add(makePipeRun([v3(tankX - tl / 2 + 0.2, 0.7, z), v3(tankX - tl / 2 - 0.5, 0.7, z)], 0.2, MATERIALS.pipeDarkGreen));
  // suction line from manifold to pump row
  const pumpZ = L.mudPumpZ;
  const suctionLine = makePipeRun([v3(tankX - tl / 2 - 0.5, 0.7, pumpZ + 3.0), v3(L.mudPumpXs[0] + 2.5, 0.7, pumpZ + 3.0), v3(L.mudPumpXs[2] - 1.0, 0.7, pumpZ + 3.0)], 0.22, MATERIALS.pipeDarkGreen);
  group.add(suctionLine);

  /* ------------------------------------------------------------------ */
  /*  Triplex mud pumps                                                  */
  /* ------------------------------------------------------------------ */
  const pumps = new THREE.Group();
  pumps.name = 'MudPumps';
  const ponyRods = [];
  const pumpCentres = [];
  L.mudPumpXs.forEach((px, i) => {
    const p = new THREE.Group();
    p.position.set(px, 0.02, pumpZ);
    pumpCentres.push(v3(px, 1.5, pumpZ));
    const skid = makeSkid(7.6, 3.2, 0.4);
    skid.rotation.y = Math.PI / 2;
    p.add(skid);
    // power end (crankcase)
    p.add(box(2.6, 2.3, 3.4, MATERIALS.pumpRed, 0, 0.4 + 1.15, 0.2));
    p.add(box(2.8, 0.2, 3.6, MATERIALS.pumpRed, 0, 2.75, 0.2));
    p.add(cylX(0.35, 3.0, MATERIALS.motorGrey, 16, 0, 1.9, -1.4));                 // crankshaft end covers
    // fluid end with three cylinder modules, suction & discharge manifolds
    p.add(box(2.8, 1.5, 0.9, MATERIALS.pumpRed, 0, 1.55, 2.5));
    for (const cx of [-0.85, 0, 0.85]) {
      p.add(cylZ(0.3, 0.9, MATERIALS.motorGrey, 18, cx, 1.55, 3.2));                 // cylinder / valve pods
      p.add(cyl(0.22, 0.22, 0.5, MATERIALS.motorGrey, 14, cx, 2.5, 2.5));            // discharge valve covers
      p.add(cyl(0.22, 0.22, 0.5, MATERIALS.motorGrey, 14, cx, 0.65, 2.5));           // suction valve covers
      const rod = cylZ(0.07, 0.7, MATERIALS.drillCollar, 10, cx, 1.55, 2.0);         // pony rod between power and fluid end
      p.add(rod);
      ponyRods.push({ mesh: rod, phase: (cx + 0.85) / 0.85 * (Math.PI * 2 / 3) });
    }
    p.add(cylX(0.25, 3.4, MATERIALS.pipeDarkGreen, 16, 0, 0.65, 3.0));              // suction manifold
    p.add(cylX(0.14, 3.0, MATERIALS.bopDark, 16, 0, 2.5, 3.1));                      // discharge manifold
    p.add(sphere(0.5, MATERIALS.bopDark, 1.1, 3.1, 3.1));                             // pulsation dampener
    p.add(cyl(0.12, 0.12, 0.6, MATERIALS.bopDark, 10, 1.1, 2.7, 3.1));
    // drive: two AC motors on the rear with belt guard
    for (const mx of [-0.85, 0.85]) {
      p.add(cylZ(0.5, 1.8, MATERIALS.motorBlue, 24, mx, 1.0, -2.6));
      p.add(box(0.5, 0.35, 0.7, MATERIALS.motorGrey, mx, 1.65, -2.6));
    }
    p.add(box(2.6, 2.4, 0.4, MATERIALS.safetyYellowDark, 0, 1.6, -1.65));            // belt / coupling guard
    pumps.add(p);
    // suction branch from the suction line to each pump
    pumps.add(makePipeRun([v3(px + 1.7, 0.7, pumpZ + 3.0), v3(px + 1.7, 0.65, pumpZ + 3.0)], 0.2, MATERIALS.pipeDarkGreen));
  });
  group.add(pumps);

  /* ------------------------------------------------------------------ */
  /*  Discharge header -> standpipe -> gooseneck                        */
  /* ------------------------------------------------------------------ */
  const headerZ = pumpZ + 3.6;
  const headerY = 1.2;
  const spX = L.standpipeX;
  const spZ = L.standpipeZ;
  // each pump's riser to the header
  for (const px of L.mudPumpXs) {
    group.add(makePipeRun([v3(px + 1.1, 3.1, pumpZ + 3.1), v3(px + 1.1, 3.1, headerZ), v3(px + 1.1, headerY, headerZ)], 0.1, MATERIALS.bopDark));
  }
  // ground run passes under the substructure through the unbraced centre panel (z ~ 0.6),
  // then rises as the standpipe inside the mast on the drawworks face
  const dischargePts = [
    v3(L.mudPumpXs[2] + 1.1, headerY, headerZ),
    v3(-5.5, headerY, headerZ),
    v3(-5.5, headerY, L.standpipeRiserZ),
    v3(spX, headerY, L.standpipeRiserZ),
    v3(spX, L.floorY - L.standpipeRiserDrop, L.standpipeRiserZ),   // riser beside the BOP, clear of the kill line at z = 0
    v3(spX, L.floorY - L.standpipeRiserDrop, spZ),                 // jog under the deck beams to the standpipe line
    v3(spX, L.standpipeTopY, spZ),
    v3(...gooseneckOutlet()),              // gooseneck turns toward well centre, away from the guide dolly
  ];
  const discharge = makePipeRun(dischargePts.slice(0, -1), 0.12, MATERIALS.standpipeSteel);   // bare steel, so the standpipe reads apart from the hose
  discharge.name = 'DischargeLine';
  discharge.userData.points = dischargePts.map((p) => p.clone());
  group.add(discharge);
  // steel gooseneck elbow from the standpipe top over to the hose outlet, and the fixed end fittings
  // of the rotary hose (the same numbers the clearance check uses, src/structure.js)
  const steelBatch = new BeamBatch(MATERIALS.standpipeSteel, 'cyl');
  for (const [a, b, r] of gooseneckElbow()) steelBatch.add(v3(...a), v3(...b), r);
  group.add(steelBatch.build());
  const hoseEnd = hoseFixedEndFittings();
  const forged = new BeamBatch(MATERIALS.forgedSteel, 'cyl');
  for (const [a, b, r] of hoseEnd.steel) forged.add(v3(...a), v3(...b), r);
  group.add(forged.build());
  const cable = new BeamBatch(MATERIALS.wireRope, 'cyl');
  for (const [a, b, r] of hoseEnd.cable) cable.add(v3(...a), v3(...b), r);
  group.add(cable.build({ castShadow: false }));
  // pipe supports along the ground run
  for (let x = -24; x < -6; x += 4) group.add(box(0.15, headerY, 0.15, MATERIALS.galvanised, x, headerY / 2, headerZ));
  for (let z = -24; z < 0; z += 5) group.add(box(0.15, headerY, 0.15, MATERIALS.galvanised, -5.5, headerY / 2, z));
  // standpipe manifold on the drill floor with valves
  group.add(box(0.6, 1.4, 0.5, MATERIALS.bopDark, spX, L.floorY + 0.7, spZ));
  for (const dy of [0.4, 0.9]) group.add(cyl(0.18, 0.18, 0.08, MATERIALS.safetyRed, 16, spX + 0.4, L.floorY + dy, spZ).rotateZ(Math.PI / 2));
  // standpipe clamps straight out to the drawworks face of the mast (the same numbers the clearance check uses)
  for (const [a, b] of standpipeClamps()) group.add(beamBetween(v3(...a), v3(...b), 0.05, MATERIALS.galvanised, 'box'));

  const standpipeOutlet = dischargePts[dischargePts.length - 1].clone();
  const dischargeCurve = polylineCurve(dischargePts);
  const flowCurve = polylineCurve(flowPts);

  /* ------------------------------------------------------------------ */
  /*  Rotary hose (dynamic) between the gooseneck and the top drive      */
  /* ------------------------------------------------------------------ */
  const hose = new Hose(0.1, MATERIALS.rotaryHose, { segments: 48, hoseLength: L.rotaryHoseLength, minSag: L.rotaryHoseMinSag });
  hose.mesh.name = 'RotaryHose';
  group.add(hose.mesh);
  const _inlet = new THREE.Vector3();
  function updateHose(dt = 0) {
    hoist.getHoseInletWorld(_inlet);
    hose.update(standpipeOutlet, _inlet, dt);
  }
  updateHose();

  /* ------------------------------------------------------------------ */
  /*  Circulation indicators: particles + flow arrows                    */
  /* ------------------------------------------------------------------ */
  const indicators = new THREE.Group();
  indicators.name = 'FlowIndicators';
  const N_DISCHARGE = 70;
  const N_HOSE = 16;
  const N_FLOW = 14;
  const particles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 8, 6), MATERIALS.mudParticle, N_DISCHARGE + N_HOSE + N_FLOW);
  particles.frustumCulled = false;
  indicators.add(particles);
  const arrowGeom = new THREE.ConeGeometry(0.16, 0.45, 10);
  for (const y of [12, 17, 22, 27]) {
    const a = new THREE.Mesh(arrowGeom, MATERIALS.mudParticle);
    a.position.set(spX - 0.35, y, spZ);
    indicators.add(a);
  }
  for (const z of [-3, -7, -11]) {
    const a = new THREE.Mesh(arrowGeom, MATERIALS.mudParticle);
    a.position.set(0.95, 6.6 - (6.6 - 4.8) * ((-z - 0.6) / 12.2), z);
    a.rotation.x = -Math.PI / 2;
    indicators.add(a);
  }
  indicators.visible = false;
  group.add(indicators);

  // Pony rods and flow particles move and the flow indicators turn on and off. Tanks and
  // shakers are measured by the start-up checks. Everything stays inside MudSystem.
  mergeStatic(group, { owners: [tanks, shakers, indicators], keep: [particles, ...ponyRods.map((r) => r.mesh)] });

  const _m = new THREE.Matrix4();
  const _pt = new THREE.Vector3();
  let flowPhase = 0;
  function updateFlow(dt) {
    flowPhase = (flowPhase + dt * 0.08) % 1;
    let idx = 0;
    for (let i = 0; i < N_DISCHARGE; i++) {
      const u = (i / N_DISCHARGE + flowPhase) % 1;
      dischargeCurve.getPointAt(u, _pt);
      particles.setMatrixAt(idx++, _m.makeTranslation(_pt.x, _pt.y, _pt.z));
    }
    for (let i = 0; i < N_HOSE; i++) {
      const u = (i / N_HOSE + flowPhase * 3) % 1;
      hose.pointAt(u, _pt);
      particles.setMatrixAt(idx++, _m.makeTranslation(_pt.x, _pt.y, _pt.z));
    }
    for (let i = 0; i < N_FLOW; i++) {
      const u = (i / N_FLOW + flowPhase * 2) % 1;
      flowCurve.getPointAt(u, _pt);
      particles.setMatrixAt(idx++, _m.makeTranslation(_pt.x, _pt.y, _pt.z));
    }
    particles.instanceMatrix.needsUpdate = true;
  }

  let pumpPhase = 0;
  function updatePumps(dt, strokesPerSecond) {
    pumpPhase += dt * strokesPerSecond * Math.PI * 2;
    for (const r of ponyRods) r.mesh.position.z = 2.0 + Math.sin(pumpPhase + r.phase) * 0.18;
  }

  // where mud shows in the open, for the rig effects (src/site/effects/mud.js): read only
  const effectPoints = {
    flowlineOutlet: flowPts[flowPts.length - 1].clone(),
    possumBelly: { x: tankX - 0.2, y: th + 1.6, z: sz + tw / 2 - 0.1, length: 7.5, width: 0.6 },
    // screen deck: basket centre, deck height above it, size, and the basket's tilt about X
    // and how far the basket's underside is below its centre
    screens: shakerXs.map((x) => ({ x, y: th + 0.95, z: sz - 0.1, deck: 0.29, under: 0.25, length: 2.2, width: 1.7, tilt: -4 * Math.PI / 180 })),
    // tank tops (the static mud surface), and the width of the grating walkway along their +Z edge
    tankTops: [sz, ...L.mudTankZs].map((z, i) => ({ x: tankX, y: th + 0.06, z, length: tl - 0.2, width: tw - 0.2, walkway: i === 0 ? 0 : 0.9 })),
    agitators: L.mudTankZs.flatMap((z) => [tankX - 3, tankX + 3].map((x) => ({ x, z: z - 0.4 }))),
    // the cuttings route off each screen: the lip past the basket front, the chute and the bin
    chutes: cut.chutes,
    bins: cut.bins,
    // the -Z handrail of the shaker tank: its plane, the mid rail height and the tank top under it
    shakerRail: cut.rail,
  };

  return {
    group,
    effectPoints,
    tanks,
    pumps,
    shakers,
    hose,
    indicators,
    tankCentres,
    pumpCentres,
    standpipeOutlet,
    updateHose,
    updateFlow,
    updatePumps,
    setCirculating(on) {
      indicators.visible = on;
    },
  };
}
