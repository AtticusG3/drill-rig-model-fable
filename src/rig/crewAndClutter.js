import * as THREE from 'three';
import { registerMaterial } from '../materials.js';
import { LAYOUT } from '../layout.js';
import { box, cyl, beamBetween, v3 } from '../geometry.js';
import { mergeStatic } from '../merge.js';

/*
 * Procedural hi-vis PPE crew figures and working site clutter (Spec 0002 V13).
 *
 * All geometry is generated purely in code from Three.js primitives. Every
 * material is a registered plain-painted MeshStandardMaterial so mergeStatic()
 * packs all crew and clutter parts into a single MergedPaint mesh (2 draw calls
 * including the shadow pass) while preserving per-part bounding boxes in
 * userData.mergedParts for collectBoxes(), buildPadMask(), and routeClearance().
 */

const paint = (color, roughness = 0.65, metalness = 0.05) =>
  registerMaterial(new THREE.MeshStandardMaterial({ color, roughness, metalness }));

const M = {
  // PPE & crew
  hiVisYellow: paint(0xdaf518, 0.55, 0.05),
  hiVisOrange: paint(0xff6612, 0.55, 0.05),
  reflective: paint(0xf0f5fa, 0.22, 0.72),
  trousers: paint(0x1f2d42, 0.88, 0.0),
  boots: paint(0x281c14, 0.82, 0.05),
  gloves: paint(0xd4a448, 0.82, 0.0),
  skin: paint(0xc99672, 0.75, 0.0),
  glasses: paint(0x141b22, 0.15, 0.4),
  hatWhite: paint(0xf2f2ec, 0.35, 0.05),
  hatYellow: paint(0xf2b705, 0.35, 0.05),
  hatRed: paint(0xd42828, 0.35, 0.05),
  hatGreen: paint(0x2a8f4c, 0.35, 0.05),
  harnessWeb: paint(0x1c2026, 0.85, 0.0),
  harnessYellow: paint(0xf0b400, 0.72, 0.05),
  steelBright: paint(0xb2bac0, 0.32, 0.85),
  clipboard: paint(0x7d5836, 0.85, 0.0),
  paper: paint(0xedeae0, 0.9, 0.0),

  // Working site clutter
  hoseYellow: paint(0xdba818, 0.85, 0.0),
  hoseGreen: paint(0x2a6e3f, 0.85, 0.0),
  cableBlack: paint(0x181a1c, 0.92, 0.0),
  protectorYellow: paint(0xf2b705, 0.62, 0.05),
  protectorBlack: paint(0x202328, 0.88, 0.0),
  drumBlue: paint(0x1e5c9a, 0.46, 0.35),
  drumRed: paint(0xa82820, 0.46, 0.35),
  drumGreen: paint(0x2d6a4f, 0.46, 0.35),
  drumGrey: paint(0x5c646c, 0.5, 0.35),
  timber: paint(0x9a7a52, 0.92, 0.0),
  coneOrange: paint(0xff5400, 0.45, 0.05),
  coneBase: paint(0x1a1c1e, 0.9, 0.0),
  extRed: paint(0xc82222, 0.4, 0.2),
  brass: paint(0xc8a032, 0.35, 0.8),
  woodHandle: paint(0x8c6239, 0.88, 0.0),
  rackSteel: paint(0x50565d, 0.65, 0.3),
};

const HAT_MAT = { white: M.hatWhite, yellow: M.hatYellow, red: M.hatRed, green: M.hatGreen };

function meshOf(geom, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geom, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Add a limb segment (cylinder) from point a to point b in local crew coordinates. */
function addLimb(parent, a, b, r, mat) {
  parent.add(beamBetween(a, b, r, mat, 'cyl'));
}

/* ------------------------------------------------------------------ */
/*  Procedural Crew Figure Builder                                     */
/* ------------------------------------------------------------------ */
/**
 * Builds a 1.78 m posed crew figure in full PPE (boots, trousers with
 * reflective ankle bands, hi-vis shirt with reflective torso/sleeve stripes,
 * gloves, safety glasses, hard hat, optional full-body harness & lanyard).
 * Local frame: origin at ground/deck level under feet, facing +Z.
 */
function buildCrewFigure(spec) {
  const g = new THREE.Group();
  g.position.fromArray(spec.pos);
  g.rotation.y = spec.yaw || 0;

  const shirtMat = M[spec.shirt] || M.hiVisYellow;
  const hatMat = HAT_MAT[spec.hat] || M.hatYellow;
  const seated = spec.pose === 'seated';

  // Vertical anchor for pelvis / torso
  const hipY = seated ? 0.52 : 0.92;
  const torsoH = 0.48;
  const shoulderY = hipY + torsoH - 0.06;
  const headY = hipY + torsoH + 0.16;

  /* ---- Boots & legs ---- */
  if (seated) {
    for (const sx of [-1, 1]) {
      const lx = sx * 0.11;
      // boot resting on cabin floor forward of seat
      g.add(box(0.11, 0.10, 0.24, M.boots, lx, 0.05, 0.38));
      // calf (vertical)
      addLimb(g, v3(lx, 0.09, 0.34), v3(lx, 0.48, 0.34), 0.062, M.trousers);
      // reflective ankle band
      g.add(cyl(0.066, 0.066, 0.045, M.reflective, 10, lx, 0.22, 0.34));
      // thigh (horizontal from hip to knee)
      addLimb(g, v3(lx, hipY, -0.02), v3(lx, 0.48, 0.34), 0.072, M.trousers);
    }
  } else {
    for (const sx of [-1, 1]) {
      const lx = sx * 0.11;
      const footZ = sx > 0 ? 0.04 : -0.03;
      // work boot
      g.add(box(0.11, 0.11, 0.25, M.boots, lx, 0.055, footZ + 0.04));
      // lower + upper leg
      addLimb(g, v3(lx, 0.10, footZ), v3(lx, 0.50, footZ * 0.4), 0.062, M.trousers);
      addLimb(g, v3(lx, 0.50, footZ * 0.4), v3(lx, hipY, 0), 0.074, M.trousers);
      // reflective trouser stripe
      g.add(cyl(0.067, 0.067, 0.05, M.reflective, 10, lx, 0.28, footZ * 0.7));
    }
  }

  /* ---- Pelvis, belt & hi-vis torso ---- */
  g.add(box(0.35, 0.14, 0.22, M.trousers, 0, hipY, 0));
  g.add(box(0.37, 0.045, 0.235, M.harnessWeb, 0, hipY + 0.06, 0));              // work belt
  g.add(box(0.40, torsoH, 0.23, shirtMat, 0, hipY + torsoH / 2 + 0.03, 0));    // hi-vis shirt/vest
  // horizontal reflective stripes (waist + chest) and vertical shoulder stripes
  g.add(box(0.415, 0.055, 0.245, M.reflective, 0, hipY + 0.14, 0));
  g.add(box(0.415, 0.055, 0.245, M.reflective, 0, hipY + 0.30, 0));
  for (const sx of [-1, 1]) {
    g.add(box(0.055, 0.22, 0.245, M.reflective, sx * 0.11, hipY + 0.39, 0));
  }

  /* ---- Arms, reflective cuffs & gloves (posed by role) ---- */
  const poseArms = (lElbow, lHand, rElbow, rHand) => {
    const lSh = v3(-0.24, shoulderY, 0);
    const rSh = v3(0.24, shoulderY, 0);
    addLimb(g, lSh, lElbow, 0.056, shirtMat);
    addLimb(g, lElbow, lHand, 0.048, shirtMat);
    addLimb(g, rSh, rElbow, 0.056, shirtMat);
    addLimb(g, rElbow, rHand, 0.048, shirtMat);
    // reflective sleeve bands near wrists
    const lCuff = lElbow.clone().lerp(lHand, 0.72);
    const rCuff = rElbow.clone().lerp(rHand, 0.72);
    g.add(meshOf(new THREE.SphereGeometry(0.053, 8, 6), M.reflective, lCuff.x, lCuff.y, lCuff.z));
    g.add(meshOf(new THREE.SphereGeometry(0.053, 8, 6), M.reflective, rCuff.x, rCuff.y, rCuff.z));
    // gloved hands
    g.add(box(0.08, 0.08, 0.10, M.gloves, lHand.x, lHand.y, lHand.z));
    g.add(box(0.08, 0.08, 0.10, M.gloves, rHand.x, rHand.y, rHand.z));
  };

  if (spec.pose === 'seated') {
    // Driller hands on console joysticks
    poseArms(v3(-0.27, shoulderY - 0.18, 0.16), v3(-0.18, shoulderY - 0.16, 0.44),
      v3(0.27, shoulderY - 0.18, 0.16), v3(0.18, shoulderY - 0.16, 0.44));
  } else if (spec.pose === 'signaling') {
    // Floorhand right arm raised signaling, left hand resting at side
    poseArms(v3(-0.29, shoulderY - 0.24, 0.05), v3(-0.26, shoulderY - 0.46, 0.12),
      v3(0.32, shoulderY + 0.06, 0.12), v3(0.26, shoulderY + 0.34, 0.22));
  } else if (spec.pose === 'clipboard') {
    // Mud engineer / supervisor holding clipboard in left hand, right hand taking notes
    const lHand = v3(-0.12, shoulderY - 0.22, 0.28);
    poseArms(v3(-0.28, shoulderY - 0.22, 0.12), lHand,
      v3(0.28, shoulderY - 0.22, 0.12), v3(0.06, shoulderY - 0.20, 0.30));
    const board = box(0.24, 0.32, 0.025, M.clipboard, lHand.x + 0.04, lHand.y + 0.02, lHand.z + 0.04);
    board.rotation.x = -0.65;
    g.add(board);
    const sheet = box(0.20, 0.27, 0.01, M.paper, lHand.x + 0.04, lHand.y + 0.032, lHand.z + 0.052);
    sheet.rotation.x = -0.65;
    g.add(sheet);
  } else if (spec.pose === 'harnessed') {
    // Derrickman ready stance facing fingerboard
    poseArms(v3(-0.28, shoulderY - 0.20, 0.14), v3(-0.20, shoulderY - 0.22, 0.36),
      v3(0.28, shoulderY - 0.20, 0.14), v3(0.20, shoulderY - 0.22, 0.36));
  } else {
    // standingWatch: alert working stance
    poseArms(v3(-0.29, shoulderY - 0.24, 0.06), v3(-0.24, shoulderY - 0.45, 0.14),
      v3(0.29, shoulderY - 0.22, 0.08), v3(0.22, shoulderY - 0.36, 0.22));
  }

  /* ---- Neck, head, safety glasses & hard hat ---- */
  g.add(cyl(0.055, 0.06, 0.09, M.skin, 10, 0, hipY + torsoH + 0.05, 0));
  g.add(meshOf(new THREE.SphereGeometry(0.105, 12, 10), M.skin, 0, headY, 0));
  // wrap-around tinted safety glasses
  g.add(box(0.18, 0.048, 0.06, M.glasses, 0, headY + 0.01, 0.082));
  // hard hat dome, brim/peak and crown ridge
  const hatBaseY = headY + 0.045;
  g.add(meshOf(new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), hatMat, 0, hatBaseY, 0));
  g.add(cyl(0.142, 0.152, 0.018, hatMat, 14, 0, hatBaseY + 0.005, 0.015));
  g.add(box(0.16, 0.016, 0.075, hatMat, 0, hatBaseY + 0.004, 0.14));            // front peak
  g.add(box(0.035, 0.032, 0.21, hatMat, 0, hatBaseY + 0.115, 0));               // crown ridge

  /* ---- Safety harness & lanyard (derrickman on monkey board) ---- */
  if (spec.harness) {
    for (const sx of [-1, 1]) {
      // shoulder & torso webbing straps
      g.add(box(0.045, torsoH + 0.04, 0.255, M.harnessWeb, sx * 0.14, hipY + torsoH / 2 + 0.03, 0));
      // thigh leg loops
      g.add(cyl(0.082, 0.082, 0.05, M.harnessYellow, 10, sx * 0.11, hipY - 0.14, 0));
    }
    // chest strap + buckle
    g.add(box(0.425, 0.05, 0.255, M.harnessYellow, 0, hipY + 0.34, 0));
    // dorsal D-ring on upper back
    const dRingLocal = v3(0, hipY + 0.37, -0.14);
    g.add(box(0.08, 0.08, 0.04, M.steelBright, dRingLocal.x, dRingLocal.y, dRingLocal.z));

    if (spec.lanyonAnchor || spec.lanyardAnchor) {
      const anchorWorld = v3(...(spec.lanyardAnchor || spec.lanyonAnchor));
      // convert world anchor into local crew space so beamBetween stays inside g
      const localAnchor = anchorWorld.clone().sub(g.position).applyAxisAngle(v3(0, 1, 0), -(spec.yaw || 0));
      const mid = dRingLocal.clone().lerp(localAnchor, 0.5);
      mid.y -= 0.16;                                                            // natural lanyard sag
      addLimb(g, dRingLocal, mid, 0.014, M.harnessYellow);
      addLimb(g, mid, localAnchor, 0.014, M.harnessYellow);
      // snap hook at rail anchor
      g.add(box(0.05, 0.07, 0.05, M.steelBright, localAnchor.x, localAnchor.y, localAnchor.z));
    }
  }

  return g;
}

/* ------------------------------------------------------------------ */
/*  Procedural Working Site Clutter Builders                           */
/* ------------------------------------------------------------------ */

/** Coiled washdown hose resting flat on the floor/pad with a brass spray nozzle. */
function buildCoiledHose({ pos, yaw = 0, color = 'hoseYellow', radius = 0.40 }) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.rotation.y = yaw;
  const hoseMat = M[color] || M.hoseYellow;
  const tubeR = 0.026;
  // three stacked concentric torus coils
  for (let i = 0; i < 3; i++) {
    const r = radius - i * 0.055;
    const t = meshOf(new THREE.TorusGeometry(r, tubeR, 8, 22), hoseMat, 0, tubeR + i * (tubeR * 1.65), 0);
    t.rotation.x = Math.PI / 2;
    g.add(t);
  }
  // short tail lead + brass spray nozzle
  g.add(cyl(tubeR, tubeR, 0.34, hoseMat, 8, radius + 0.12, tubeR, 0.14));
  const tail = g.children[g.children.length - 1];
  tail.rotation.z = Math.PI / 2;
  tail.rotation.y = 0.35;
  const nozzle = cyl(0.018, 0.032, 0.14, M.brass, 8, radius + 0.32, tubeR + 0.01, 0.07);
  nozzle.rotation.z = Math.PI / 2;
  nozzle.rotation.y = 0.35;
  g.add(nozzle);
  return g;
}

/** Ground cable bundle with sloped high-visibility yellow/black cable protector ramps. */
function buildCableRun({ points, protectors = [] }) {
  const g = new THREE.Group();
  const pts = points.map((p) => v3(...p));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-4) continue;
    const perp = v3(-dir.z / len, 0, dir.x / len);
    // pair of heavy power/data cables lying on the pad
    for (const off of [-0.045, 0.045]) {
      const p0 = a.clone().addScaledVector(perp, off).setY(a.y + 0.025);
      const p1 = b.clone().addScaledVector(perp, off).setY(b.y + 0.025);
      g.add(beamBetween(p0, p1, 0.024, M.cableBlack, 'cyl'));
    }
  }
  // high-visibility cable protector ramps placed along total run length
  const segLens = [];
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = pts[i].distanceTo(pts[i + 1]);
    segLens.push(l);
    totalLen += l;
  }
  for (const frac of protectors) {
    let target = frac * totalLen;
    let si = 0;
    while (si < segLens.length - 1 && target > segLens[si]) { target -= segLens[si]; si++; }
    const a = pts[si], b = pts[si + 1];
    const t = segLens[si] > 1e-4 ? target / segLens[si] : 0;
    const p = a.clone().lerp(b, t);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const ramp = new THREE.Group();
    ramp.position.set(p.x, p.y, p.z);
    ramp.rotation.y = yaw;
    // black rubber base + yellow hi-vis lid with black traction ribs
    ramp.add(box(0.48, 0.055, 1.05, M.protectorBlack, 0, 0.028, 0));
    ramp.add(box(0.32, 0.025, 1.02, M.protectorYellow, 0, 0.064, 0));
    for (const dz of [-0.36, 0, 0.36]) {
      ramp.add(box(0.34, 0.012, 0.08, M.protectorBlack, 0, 0.078, dz));
    }
    g.add(ramp);
  }
  return g;
}

/** Single timber pallet (1.2 m x 0.14 m x 1.2 m) with stringers and slatted top boards. */
function buildTimberPallet(yBase = 0) {
  const g = new THREE.Group();
  // three stringers
  for (const sx of [-0.52, 0, 0.52]) {
    g.add(box(0.09, 0.10, 1.2, M.timber, sx, yBase + 0.05, 0));
  }
  // five slatted top deck boards
  for (let i = -2; i <= 2; i++) {
    g.add(box(1.2, 0.035, 0.16, M.timber, 0, yBase + 0.118, i * 0.24));
  }
  return g;
}

/** 200 L steel chemical drum (r=0.29 m, h=0.88 m) with rolling hoops and top bungs. */
function buildDrum(mat, x, yBase, z) {
  const g = new THREE.Group();
  const h = 0.88, r = 0.29;
  g.add(cyl(r, r, h, mat, 14, x, yBase + h / 2, z));
  // two rolling hoops + top/bottom chimes
  for (const hy of [0.02, 0.30, 0.58, h - 0.02]) {
    g.add(cyl(r + 0.014, r + 0.014, 0.028, mat, 14, x, yBase + hy, z));
  }
  // bung caps on drum lid
  g.add(cyl(0.032, 0.032, 0.025, M.steelBright, 8, x + 0.12, yBase + h + 0.012, z + 0.06));
  g.add(cyl(0.022, 0.022, 0.025, M.steelBright, 8, x - 0.11, yBase + h + 0.012, z - 0.05));
  return g;
}

/** Pallet loaded with 2–4 200 L chemical drums. */
function buildDrumPallet({ pos, yaw = 0, drums = ['drumBlue', 'drumBlue'] }) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.rotation.y = yaw;
  g.add(buildTimberPallet(0));
  const offsets = [[-0.30, -0.30], [0.30, -0.30], [-0.30, 0.30], [0.30, 0.30]];
  drums.forEach((key, i) => {
    const [dx, dz] = offsets[i % offsets.length];
    g.add(buildDrum(M[key] || M.drumBlue, dx, 0.135, dz));
  });
  return g;
}

/** Stack of empty timber pallets. */
function buildPalletStack({ pos, yaw = 0, count = 3 }) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.rotation.y = yaw;
  for (let i = 0; i < count; i++) {
    const p = buildTimberPallet(i * 0.142);
    p.rotation.y = (i % 2 === 0 ? 0.02 : -0.025);
    g.add(p);
  }
  return g;
}

/** Orange safety cone (0.70 m tall) with weighted black base and two reflective white bands. */
function buildSafetyCone(pos) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.add(box(0.36, 0.045, 0.36, M.coneBase, 0, 0.0225, 0));
  g.add(cyl(0.045, 0.145, 0.66, M.coneOrange, 12, 0, 0.37, 0));
  // two reflective white collar bands
  g.add(cyl(0.075, 0.092, 0.11, M.reflective, 12, 0, 0.48, 0));
  g.add(cyl(0.108, 0.122, 0.085, M.reflective, 12, 0, 0.27, 0));
  return g;
}

/** Dry-chemical fire extinguisher with brass valve, handle and black discharge hose/horn. */
function buildFireExtinguisher({ pos, yaw = 0 }) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.rotation.y = yaw;
  g.add(cyl(0.095, 0.095, 0.56, M.extRed, 12, 0, 0.28, 0));
  g.add(meshOf(new THREE.SphereGeometry(0.095, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.extRed, 0, 0.56, 0));
  g.add(cyl(0.028, 0.032, 0.07, M.brass, 8, 0, 0.66, 0));
  g.add(box(0.14, 0.025, 0.03, M.coneBase, 0.04, 0.70, 0));                   // squeeze lever
  g.add(cyl(0.016, 0.016, 0.38, M.cableBlack, 8, -0.105, 0.46, 0));           // hose
  g.add(cyl(0.022, 0.036, 0.11, M.coneBase, 8, -0.105, 0.24, 0));             // horn nozzle
  return g;
}

/** Drill floor spare gear / hand-tool rack or floor tool cluster near existing tool boxes. */
function buildToolRack({ pos, yaw = 0, kind = 'rack' }) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  g.rotation.y = yaw;
  if (kind === 'rack') {
    // steel vertical tool rack frame
    g.add(box(1.15, 0.05, 0.48, M.rackSteel, 0, 0.025, 0));
    for (const sx of [-0.52, 0.52]) {
      g.add(box(0.05, 1.15, 0.05, M.rackSteel, sx, 0.6, -0.16));
    }
    g.add(box(1.12, 0.06, 0.06, M.rackSteel, 0, 0.95, -0.16));
    g.add(box(1.12, 0.06, 0.06, M.rackSteel, 0, 0.48, -0.16));
    // sledgehammer leaning in rack
    g.add(cyl(0.02, 0.02, 0.92, M.woodHandle, 8, -0.32, 0.48, 0));
    g.add(box(0.09, 0.09, 0.20, M.rackSteel, -0.32, 0.92, 0));
    // heavy pipe wrenches (red handles + bright jaws)
    for (const [wx, h] of [[-0.08, 0.85], [0.14, 0.72]]) {
      g.add(box(0.045, h, 0.025, M.extRed, wx, h / 2 + 0.04, 0.02));
      g.add(box(0.11, 0.13, 0.04, M.steelBright, wx + 0.02, h + 0.06, 0.02));
    }
    // steel pry bar
    g.add(cyl(0.016, 0.016, 1.15, M.steelBright, 8, 0.36, 0.6, 0));
  } else {
    // spare gear cluster: pipe-dope grease bucket + wrench + oil can
    g.add(cyl(0.16, 0.145, 0.34, M.drumBlue, 12, -0.22, 0.17, 0));
    g.add(cyl(0.168, 0.168, 0.03, M.coneBase, 12, -0.22, 0.35, 0));
    // red jerry / lube can
    g.add(box(0.24, 0.36, 0.16, M.extRed, 0.16, 0.18, 0.04));
    g.add(box(0.14, 0.04, 0.04, M.extRed, 0.16, 0.38, 0.04));
    // pipe wrench lying on deck beside bucket
    const wr = box(0.55, 0.035, 0.055, M.extRed, 0.02, 0.02, 0.26);
    wr.rotation.y = 0.28;
    g.add(wr);
    const jaw = box(0.12, 0.045, 0.11, M.steelBright, 0.28, 0.025, 0.18);
    jaw.rotation.y = 0.28;
    g.add(jaw);
  }
  return g;
}

/* ------------------------------------------------------------------ */
/*  Public builder                                                     */
/* ------------------------------------------------------------------ */
export function buildCrewAndClutter() {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'CrewAndClutter';

  // Crew figures
  for (const spec of L.crew) {
    group.add(buildCrewFigure(spec));
  }

  // Working site clutter
  const C = L.clutter;
  for (const h of C.hoses) group.add(buildCoiledHose(h));
  for (const r of C.cableRuns) group.add(buildCableRun(r));
  for (const dp of C.drumPallets) group.add(buildDrumPallet(dp));
  for (const ps of C.palletStacks) group.add(buildPalletStack(ps));
  for (const pos of C.cones) group.add(buildSafetyCone(pos));
  for (const ex of C.extinguishers) group.add(buildFireExtinguisher(ex));
  for (const tr of C.toolRacks) group.add(buildToolRack(tr));

  // Merge all static crew & clutter geometry into a single MergedPaint draw call
  const stats = mergeStatic(group);

  return { group, stats };
}
