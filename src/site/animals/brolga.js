import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, loft, blade, blob, setCoat, band, lerp, clamp, smooth01, resetPose } from './skin.js';
import { terrainHeight, insidePad, mulberry32 } from '../terrain.js';

/*
 * Brolga (Antigone rubicunda), the pair that feeds below the stock bore. The crane has its own
 * skeleton, poser and walk here; the other birds keep the shared body plan in birds.js.
 *
 * What a brolga looks like, with sources:
 *   - Standing height 1.3 m (NSW threatened species profile), "to 1.4 m" (Ozcranes, Australian
 *     Crane Network), length 100 to 125 cm bill to tail (BirdLife Australia via Birdfact).
 *     Drawn: crown 1.33 m with the neck upright, 1.22 m in the relaxed S, 1.2 m bill to tail in
 *     flight with the neck out. Birds vary 0.92 to 1.08 of that.
 *   - Wingspan 200 to 230 cm (Birdfact), "nearly 2.5 m" (NSW), "to 2.4 m" (Ozcranes). Drawn 2.1 m.
 *   - Pale silvery grey; bare red skin on the head from the bill round the nape, stopping at the
 *     top of the neck; a bare grey-green crown; a small feathered grey ear patch; a dark dewlap
 *     (pouch) under the chin; orange to yellow eye; long grey-black legs (BirdLife Australia,
 *     NSW profile, Ozcranes Brolga FAQ 1, Birdfact).
 *   - Drooping tertial feathers over the tail, the crane "bustle", and black primaries that show
 *     in flight (Johnsgard, Cranes of the World, 1983, chapter 2; field guide plates).
 *   - Walking and running are "a humanlike movement, at rates of from less than one to more than
 *     three steps per second"; cranes fly with the legs "held back in direct line with the body"
 *     (Johnsgard, Cranes of the World, chapter 2).
 *   - Normal walking step of a sandhill crane, a crane of the same size: 39 cm (34 to 43)
 *     (Blue Jay, Sandhill crane studies on Banks Island). Drawn: 0.38 m at 0.45 m/s, 1.2 steps a second.
 *   - Whooping cranes walking for food went 0.30 to 2.64 m/s and kept the head still more than
 *     half the time when walking slowly (Kinloch, Cronin and Olsen 2005, Head stabilization in
 *     whooping cranes); walking head-bobs follow the stepping cycle (Cronin, Kinloch and Olsen 2007).
 *     Drawn: feeding walks at 0.35 to 0.55 m/s; the head holds, then moves on, once a step.
 *   - Brolgas feed mainly on sedge tubers dug from the mud with the bill (Birdfact), so feeding
 *     brings the bill to the ground and jabs.
 *   - Cranes take off with a running start into the wind, then lift with the wings (Status Survey
 *     and Conservation Action Plan, The Cranes, IUCN, section 1.3; Johnsgard).
 *
 * Assumed (no published figure found): segment lengths of the leg (tibiotarsus 0.35 m,
 * tarsometatarsus 0.35 m, toes 0.09 to 0.11 m), neck 0.52 m, bill 0.15 m; a walking duty factor of
 * 0.62 falling to 0.38 in the take-off run; take-off run to 2.6 m/s; cruising 9 m/s; turn rates of
 * 1 rad/s on the ground and 0.35 rad/s in the air (a bank of about 18 degrees).
 *
 * Units are metres at scale 1, origin on the ground between the feet, +Z forward, +X the left side.
 */

const paint = (m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0, m6 = 0) => [m1, m2, m3, m4, 0, 0, m5, m6];
const fixed = (hex) => [0, 0, 0, 0, hex, 1];
const LEG = 0x2c2b2a, BILL = 0x4f4e46, EYE = 0xd8861c, DEWLAP = 0x27272a;

/* ---------------- dimensions ---------------- */

const V = (a) => new THREE.Vector3(...a);
const BODY_PIVOT = [0, 0.8, 0];
const BODY_C = [0, 0.82, -0.04], BODY_R = [0.13, 0.145, 0.3];
const NECK_BASE = [0, 0.88, 0.19];
const NECK_DIR = new THREE.Vector3(0, Math.cos(0.35), Math.sin(0.35));     // 20 degrees forward of upright
const NECK_LEN = 0.52;
const NECK_JOINTS = [0, 0.175, 0.345, NECK_LEN];
const along = (s) => [NECK_BASE[0] + NECK_DIR.x * s, NECK_BASE[1] + NECK_DIR.y * s, NECK_BASE[2] + NECK_DIR.z * s];
const HEAD = along(NECK_LEN);
const BILL_TIP = [HEAD[0], HEAD[1] - 0.012, HEAD[2] + 0.235];
const SHOULDER = [0.085, 0.905, 0.12];
const WING_IN = 0.42, WING_OUT = 0.5;
const WRIST = [SHOULDER[0] + WING_IN, SHOULDER[1], SHOULDER[2]];
const KNEE = [0.075, 0.72, 0.02], HOCK = [0.075, 0.36, -0.07], ANKLE = [0.075, 0.055, 0];
export const ANKLE_HEIGHT = ANKLE[1];
const L1 = V(KNEE).distanceTo(V(HOCK)), L2 = V(HOCK).distanceTo(V(ANKLE));
const TAIL = [0, 0.88, -0.22];
const mirror = (p) => [-p[0], p[1], p[2]];

export const BROLGA_SKELETON = new Skeleton([
  { name: 'body', parent: null, pivot: BODY_PIVOT },
  { name: 'n1', parent: 'body', pivot: NECK_BASE },
  { name: 'n2', parent: 'n1', pivot: along(NECK_JOINTS[1]) },
  { name: 'n3', parent: 'n2', pivot: along(NECK_JOINTS[2]) },
  { name: 'head', parent: 'n3', pivot: HEAD },
  { name: 'tail', parent: 'body', pivot: TAIL },
  { name: 'wingL', parent: 'body', pivot: SHOULDER },
  { name: 'wingR', parent: 'body', pivot: mirror(SHOULDER) },
  // the hands hang from the body, not the arms, so the arm's fold scale never squashes them
  { name: 'tipL', parent: 'body', pivot: WRIST },
  { name: 'tipR', parent: 'body', pivot: mirror(WRIST) },
  { name: 'thighL', parent: 'body', pivot: KNEE },
  { name: 'thighR', parent: 'body', pivot: mirror(KNEE) },
  { name: 'shinL', parent: 'thighL', pivot: HOCK },
  { name: 'shinR', parent: 'thighR', pivot: mirror(HOCK) },
  { name: 'footL', parent: 'shinL', pivot: ANKLE },
  { name: 'footR', parent: 'shinR', pivot: mirror(ANKLE) },
]);

/* ---------------- geometry ---------------- */

/**
 * The neck is one tube from inside the body to under the head. Each vertex follows the bone of its
 * stretch of neck, blended with the next bone across each joint, so the tube bends smoothly and
 * its base stays fused to the body in every pose.
 */
function neckBlend(B) {
  const bones = [B.body, B.n1, B.n2, B.n3, B.head];
  const base = V(NECK_BASE);
  const w = [0.1, 0.06, 0.05, 0.035];
  return (i, x, y, z) => {
    const s = (x - base.x) * NECK_DIR.x + (y - base.y) * NECK_DIR.y + (z - base.z) * NECK_DIR.z;
    for (let j = 0; j < NECK_JOINTS.length; j++) {
      const sj = NECK_JOINTS[j];
      if (s < sj - w[j]) return [bones[j], 0, bones[j]];
      if (s <= sj + w[j]) return [bones[j + 1], smooth01((s - (sj - w[j])) / (2 * w[j])), bones[j]];
    }
    return [B.head, 0, B.head];
  };
}

function brolgaGeometry(far) {
  const B = BROLGA_SKELETON.index;
  const S = new PartSet();
  const seg = far ? 7 : 12;
  // body: a long egg, deepest at the breast, the back nearly level, narrowing to the rump
  S.add(blob(BODY_C, BODY_R, far ? 10 : 18, far ? 7 : 12, (v, u) => {
    v.x *= 1 - 0.2 * Math.max(0, -u.z) - 0.12 * Math.max(0, u.z) * Math.max(0, -u.y);
    v.y *= 1 - 0.18 * Math.max(0, -u.z);
    v.y += 0.02 * Math.max(0, u.z) - 0.015 * Math.max(0, -u.z) * Math.max(0, -u.y);
  }), B.body, (x, y) => paint(0, 0.7 * (1 - band(y, 0.72, 0.8))));
  // neck: thick at the base, slim under the head
  const rs = [-0.08, -0.03, 0.02, 0.07, 0.12, 0.175, 0.23, 0.29, 0.345, 0.4, 0.45, 0.5, 0.545];
  const rad = (s) => lerp(0.06, 0.027, smooth01((s + 0.02) / 0.5)) + 0.012 * (1 - band(s, -0.05, 0.08));
  S.add(loft(rs.filter((s, k) => !far || k % 2 === 0 || k === rs.length - 1).map((s) => ({ c: along(s), rx: rad(s), ry: rad(s) * 1.12, cap: 0.3 })), seg, { up: [0, 0, 1] }),
    B.n1, () => paint(0, 0, 0, 0, 0, 0), neckBlend(B));
  // head: slim, flat crown; bare red skin round the back and sides, grey-green crown on top,
  // a small grey feathered patch over the ear, dark dewlap under the chin
  const hc = [HEAD[0], HEAD[1] + 0.012, HEAD[2] + 0.035];
  S.add(blob(hc, [0.031, 0.036, 0.066], far ? 8 : 14, far ? 6 : 10, (v, u) => { if (u.y > 0) v.y *= 0.85; v.x *= 1 - 0.25 * Math.max(0, u.z); }), B.head, (x, y, z) => {
    const dy = y - hc[1], dz = z - hc[2];
    const crown = band(dy, 0.012, 0.022) * band(dz, -0.045, -0.025);
    const ear = band(Math.abs(x), 0.018, 0.024) * band(dz, -0.03, -0.022) * (1 - band(dz, -0.002, 0.006)) * (1 - band(Math.abs(dy), 0.008, 0.014));
    return paint((1 - crown) * (1 - ear), 0, 0, 0, crown, ear);
  });
  S.add(loft([
    { c: [HEAD[0], HEAD[1] + 0.006, HEAD[2] + 0.088], rx: 0.013, ry: 0.016 },
    { c: [HEAD[0], HEAD[1] - 0.002, HEAD[2] + 0.165], rx: 0.0075, ry: 0.009 },
    { c: [BILL_TIP[0], BILL_TIP[1] + 0.002, BILL_TIP[2] - 0.004], rx: 0.0022, ry: 0.0026, cap: 1 },
  ], far ? 5 : 8), B.head, () => fixed(BILL));
  S.add(blob([HEAD[0], HEAD[1] - 0.032, HEAD[2] + 0.045], [0.012, 0.024, 0.03], far ? 6 : 8, far ? 4 : 6), B.head, () => fixed(DEWLAP));
  if (!far) for (const sx of [-1, 1]) S.add(blob([sx * 0.026, HEAD[1] + 0.02, HEAD[2] + 0.058], [0.007, 0.008, 0.008], 6, 4), B.head, () => fixed(EYE));
  // tail: a short fan, hidden under the bustle: the long tertials droop over it as one soft mass
  S.add(blade([[-0.05, 0], [-0.055, -0.1], [0, -0.12], [0.055, -0.1], [0.05, 0]], 0.012,
    (u, v, n) => [u, TAIL[1] - 0.03 + n + v * 0.3, TAIL[2] + v]), B.tail, () => paint(0, 0, 0, 1));
  // the bustle: the long tertials, one soft mass from the middle of the back over the rump and
  // tail, hanging down behind almost to the thighs
  S.add(loft([
    { c: [0, 0.93, -0.02], rx: 0.09, ry: 0.045 },
    { c: [0, 0.95, -0.16], rx: 0.125, ry: 0.07 },
    { c: [0, 0.89, -0.3], rx: 0.125, ry: 0.08 },
    { c: [0, 0.78, -0.38], rx: 0.1, ry: 0.065 },
    { c: [0, 0.67, -0.4], rx: 0.065, ry: 0.04 },
    { c: [0, 0.6, -0.385], rx: 0.03, ry: 0.02, cap: 0.8 },
  ], far ? 7 : 12, { up: [0, Math.SQRT1_2, Math.SQRT1_2] }), B.tail, (x, y) => paint(0, 0, 0, 1 - 0.5 * (1 - band(y, 0.62, 0.74))));
  // wings, drawn spread: the arm (grey secondaries, darker at the trailing edge) and the hand
  // (grey coverts at the front, black primaries behind and at the fingered tip). Folded, only the
  // black tips show, under the bustle.
  for (const [sx, w, tp] of [[1, B.wingL, B.tipL], [-1, B.wingR, B.tipR]]) {
    S.add(blade([[0, 0.045], [WING_IN, 0.035], [WING_IN, -0.27], [WING_IN * 0.5, -0.3], [0, -0.31]], 0.014,
      (u, v, n) => [sx * (SHOULDER[0] + u), SHOULDER[1] + n, SHOULDER[2] + v]), w, (x, y, z) => paint(0, 0, 0.55 * band(SHOULDER[2] - z, 0.12, 0.2)));
    S.add(blade([[0, 0.035], [0.28, 0.02], [0.46, -0.03], [WING_OUT, -0.09], [0.45, -0.15], [0.3, -0.21], [0, -0.27]], 0.012,
      (u, v, n) => [sx * (WRIST[0] + u), WRIST[1] + n, WRIST[2] + v]), tp, (x, y, z) => paint(0, 0, Math.max(band(Math.abs(x) - WRIST[0], 0.26, 0.38), 0.8 * band(WRIST[2] - z, 0.1, 0.2))));
  }
  // legs: feathered top of the drumstick, bare dark skin below, the backward "knee" (the ankle
  // joint), the long tarsus, three front toes and a small raised hind toe
  for (const [sx, th, sh, ft] of [[1, B.thighL, B.shinL, B.footL], [-1, B.thighR, B.shinR, B.footR]]) {
    const K = [sx * KNEE[0], KNEE[1], KNEE[2]], H = [sx * HOCK[0], HOCK[1], HOCK[2]], A = [sx * ANKLE[0], ANKLE[1], ANKLE[2]];
    const mix = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
    const featherY = lerp(K[1], H[1], 0.42);
    const ls = far ? 5 : 8;
    S.add(loft([
      { c: K, rx: 0.034, ry: 0.036 }, { c: mix(K, H, 0.3), rx: 0.026, ry: 0.03 }, { c: mix(K, H, 0.45), rx: 0.017, ry: 0.019 },
      { c: mix(K, H, 0.75), rx: 0.0135, ry: 0.015 }, { c: H, rx: 0.015, ry: 0.016 },
    ], ls, { up: [0, 0, 1] }), th, (x, y) => (y > featherY ? paint(0, 0.5) : fixed(LEG)));
    S.add(blob(H, [0.017, 0.019, 0.019], far ? 5 : 7, far ? 4 : 5), sh, () => fixed(LEG));
    S.add(loft([{ c: H, rx: 0.0135, ry: 0.015 }, { c: mix(H, A, 0.5), rx: 0.011, ry: 0.0125 }, { c: [A[0], A[1] + 0.008, A[2]], rx: 0.013, ry: 0.014 }], ls, { up: [0, 0, 1] }), sh, () => fixed(LEG));
    S.add(blob([A[0], 0.027, 0.008], [0.019, 0.017, 0.024], far ? 5 : 7, far ? 4 : 5), ft, () => fixed(LEG));
    const toes = far ? [[0, 0.105]] : [[-0.42, 0.09], [0, 0.105], [0.42, 0.09]];
    for (const [a, len] of toes) {
      const dx = sx * Math.sin(a) * len, dz = Math.cos(a) * len;
      S.add(loft([
        { c: [A[0], 0.022, 0.012], rx: 0.0105, ry: 0.009 },
        { c: [A[0] + dx * 0.55, 0.0115, 0.012 + dz * 0.55], rx: 0.008, ry: 0.0065 },
        { c: [A[0] + dx, 0.0068, 0.012 + dz], rx: 0.0052, ry: 0.0042, cap: 0.6 },
      ], far ? 4 : 6), ft, () => fixed(LEG));
    }
    if (!far) S.add(loft([{ c: [A[0], 0.03, -0.004], rx: 0.0065, ry: 0.006 }, { c: [A[0], 0.032, -0.038], rx: 0.004, ry: 0.0035, cap: 0.6 }], 5), ft, () => fixed(LEG));
  }
  return S.build();
}

/** Coat: base, red head skin, pale underparts, black flight feathers, tertials, crown, ear patch. */
export function brolgaCoat(k = 0) {
  const t = k * 0.04;
  return setCoat(null, new THREE.Color(0xa4aaaf).offsetHSL(0, 0, t).getHex(), [0xb8342b, 1], [0xb3b8bc, 1], [0x35383b, 1], [0x868c91, 1], [0x9ca390, 1], [0x8f969b, 1]);
}

/* ---------------- poser ---------------- */

// neck bends (rx of n1, n2, n3, positive forward and down) and the head's pitch from level. The
// relaxed neck is an S; alert it straightens up but keeps a little of the S; feeding, with the body
// tipped forward, it reaches forward and down in one curve to put the bill on the ground ahead of
// the toes.
export const NECK = {
  alert: [-0.08, -0.22, 0.14, 0.05],
  relax: [0.42, -0.72, 0.2, 0.12],
  feed: [1.55, 0.3, 0.3, 1.35],
  air: [1.3, 0.02, -0.04, 0.08],
};
const _e = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion();
const _qB = new THREE.Quaternion(), _qBi = new THREE.Quaternion(), _qS = new THREE.Quaternion();
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3(), _vd = new THREE.Vector3(), _ve = new THREE.Vector3(), _vK = new THREE.Vector3();
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _r = new THREE.Matrix4(), _s = new THREE.Matrix4();
const setRot = (q, p) => { _e.setFromQuaternion(q, 'XYZ'); p.rx = _e.x; p.ry = _e.y; p.rz = _e.z; };

/** Rotation taking the pair (long axis a0, chord axis c0) onto (a1, c1). */
function rotPairs(a0, c0, a1, c1, out) {
  const basis = (a, c, m) => {
    const x = _va.copy(a).normalize();
    const z = _vb.copy(c).addScaledVector(x, -c.dot(x)).normalize();
    const y = _vc.crossVectors(z, x);
    return m.makeBasis(x, y, z);
  };
  basis(a0, c0, _m1);
  basis(a1, c1, _m2);
  return out.setFromRotationMatrix(_m3.multiplyMatrices(_m2, _m1.transpose()));
}

// folded wings, in the body's frame. The arm folds short and back inside the flank; the hand (grey
// coverts, black primaries behind) lies back along the outside of the flank, its leading edge tipped
// in over the back and its black tip under the bustle, so the side of a standing bird is grey from
// the shoulder to the tail as in photographs.
const FOLD = [1, -1].map((sx) => {
  const inner = rotPairs(V([sx, 0, 0]), V([0, 0, 1]), V([sx * 0.05, -0.15, -1]), V([0, 1, 0]), new THREE.Quaternion());
  // the hand's span runs back along the flank and converges a little toward the tail; its chord
  // stands up the side of the body, leaning in at the bottom to follow the curve of the belly
  const tip = rotPairs(V([sx, 0, 0]), V([0, 0, 1]), V([-sx * 0.1, 0.03, -1]), V([sx * 0.3, 1, 0]), new THREE.Quaternion());
  const wrist = V([sx * 0.09, 0.93, 0.12]);
  return { inner, tip, wrist, scale: [0.3, 0.6, 0.5], tipScale: [0.78, 0.55] };
});

const _fk = BROLGA_SKELETON.bones.map(() => new THREE.Matrix4());
const _loc = new THREE.Matrix4(), _pp = new THREE.Vector3(), _ps = new THREE.Vector3();
/** World matrices of the body and neck chain for a pose (as SkinnedKind.writeRow), root given. */
function fkNeck(pose, root) {
  const sk = BROLGA_SKELETON;
  for (const name of ['body', 'n1', 'n2', 'n3', 'head']) {
    const i = sk.index[name], b = sk.bones[i], q = pose[i], par = sk.parent[i];
    const pv = par < 0 ? null : sk.bones[par].pivot;
    _qa.setFromEuler(_e.set(q.rx, q.ry, q.rz));
    _pp.set(b.pivot[0] - (pv ? pv[0] : 0) + q.ox, b.pivot[1] - (pv ? pv[1] : 0) + q.oy, b.pivot[2] - (pv ? pv[2] : 0) + q.oz);
    _loc.compose(_pp, _qa, _ps.set(q.sx, q.sy, q.sz));
    _fk[i].multiplyMatrices(par < 0 ? root : _fk[par], _loc);
  }
  return _fk[sk.index.head];
}
const _tip = new THREE.Vector3();
function billTip(pose, root) {
  const m = fkNeck(pose, root);
  return _tip.set(BILL_TIP[0] - HEAD[0], BILL_TIP[1] - HEAD[1], BILL_TIP[2] - HEAD[2]).applyMatrix4(m);
}

function neckFor(it, P, f) {
  const a = [0, 0, 0, 0];
  const bob = it.bob || 0;
  const feed = smooth01(it.feed || 0), look = smooth01(it.look || 0), airN = smooth01(it.airNeck || 0);      // eased in and out
  for (let k = 0; k < 4; k++) {
    let v = lerp(NECK.relax[k], NECK.alert[k], look);
    if (k === 0) v += 0.14 * (it.walkW || 0) + bob;
    if (k === 1) v -= 0.5 * bob;
    v = lerp(v, lerp(NECK.relax[k], NECK.feed[k], f), feed);
    a[k] = lerp(v, NECK.air[k], airN);
  }
  P.n1.rx = a[0]; P.n2.rx = a[1]; P.n3.rx = a[2];
  P.head.rx = a[3] - (P.body.rx + a[0] + a[1] + a[2]);
  P.head.ry = it.headYaw || 0;
  P.n3.ry = 0.5 * (it.headYaw || 0);
}

/**
 * Pose a brolga from its item: body attitude, neck blend, wings, then the legs reach each foot's
 * point on the ground by two-bone IK, so a planted foot stays exactly where it was put down.
 */
export function poseBrolga(it, pose, root) {
  resetPose(pose);
  const P = pose;
  P.body.rx = it.pitch || 0;
  P.body.rz = it.roll || 0;
  P.body.oy = -(it.drop || 0);
  root.makeTranslation(it.px, it.py, it.pz).multiply(_r.makeRotationY(it.heading)).multiply(_s.makeScale(it.scale, it.scale, it.scale));

  // neck: when feeding, find how far down the bill reaches the ground (plus the jab) and pose to it
  let f = 1;
  if ((it.feed || 0) > 0.001) {
    const save = it.feed;
    it.feed = 1;
    let lo = 0, hi = 1.15;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      neckFor(it, P, mid);
      const tip = billTip(P, root);
      if (tip.y > terrainHeight(tip.x, tip.z) + (it.dig || 0)) lo = mid; else hi = mid;
    }
    f = (lo + hi) / 2;
    it.feed = save;
  }
  neckFor(it, P, f);
  // the bustle lies back along the body in flight, and hangs down as the body tips forward to feed
  P.tail.rx = -0.45 * (it.airNeck || 0) * (it.open || 0) - 0.55 * smooth01(it.feed || 0);

  // wings: folded to spread, then the beat on top
  const open = it.open || 0;
  const ph = (it.flap || 0) - Math.floor(it.flap || 0);
  const flapping = open * (1 - (it.glideNow || 0));
  const down = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;
  const arm = lerp(0.08, lerp(0.62, -0.5, smooth01(down)), flapping) + (it.dihedral || 0);
  const hand = lerp(0.04, lerp(0.38, -0.22, ph < 0.6 ? ph / 0.6 : 1 - (ph - 0.6) / 0.4), flapping);
  [['wingL', 'tipL', 1, 0], ['wingR', 'tipR', -1, 1]].forEach(([w, t, sx, i]) => {
    const F = FOLD[i];
    _qa.setFromAxisAngle(_va.set(0, 0, 1), sx * arm);                 // spread arm with the beat
    _qb.copy(F.inner).slerp(_qa, open);
    setRot(_qb, P[w]);
    P[w].sx = lerp(F.scale[0], 1, open); P[w].sy = lerp(F.scale[1], 1, open); P[w].sz = lerp(F.scale[2], 1, open);
    // the hand: spread, it hangs off the arm's end; folded, it lies along the flank
    const wb = sx > 0 ? WRIST : mirror(WRIST), sb = sx > 0 ? SHOULDER : mirror(SHOULDER);
    _vd.set(wb[0] - sb[0], wb[1] - sb[1], wb[2] - sb[2]).applyQuaternion(_qa).add(_ve.set(...sb));
    _vd.lerp(F.wrist, 1 - open);
    P[t].ox = _vd.x - wb[0]; P[t].oy = _vd.y - wb[1]; P[t].oz = _vd.z - wb[2];
    // the hand sweeps back and in on the upstroke, as a crane's does, and reaches out on the downstroke
    const sweep = 0.55 * flapping * (ph < 0.55 ? 0 : Math.sin(Math.PI * (ph - 0.55) / 0.45));
    _qc.setFromAxisAngle(_vb.set(0, 0, 1), sx * hand).premultiply(_qa);
    _qc.multiply(_qS.setFromAxisAngle(_vb.set(0, 1, 0), sx * sweep));
    _qd.copy(F.tip).slerp(_qc, open);
    setRot(_qd, P[t]);
    P[t].sx = lerp(F.tipScale[0], 1, open); P[t].sz = lerp(F.tipScale[1], 1, open);
  });

  // legs
  _qB.setFromEuler(_e.set(P.body.rx, 0, P.body.rz));
  _qBi.copy(_qB).invert();
  const ch = Math.cos(it.heading), sh = Math.sin(it.heading);
  const air = it.air || 0;
  [['thighL', 'shinL', 'footL', 1, 0], ['thighR', 'shinR', 'footR', -1, 1]].forEach(([tn, sn, fn, sx, i]) => {
    const foot = it.feet[i];
    const K = _vK.set(sx * KNEE[0], KNEE[1], KNEE[2]);
    // the foot's ankle point in the root's frame, then in the body's
    const gx = foot.x - it.px, gz = foot.z - it.pz;
    const A = _vb.set((gx * ch - gz * sh) / it.scale, (foot.y - it.py) / it.scale + ANKLE[1], (gx * sh + gz * ch) / it.scale);
    A.sub(_vc.set(BODY_PIVOT[0], BODY_PIVOT[1] + P.body.oy, BODY_PIVOT[2])).applyQuaternion(_qBi).add(_vc.set(...BODY_PIVOT));
    // legs trailing straight back in flight
    A.lerp(_vc.set(sx * 0.07, KNEE[1] - 0.14, KNEE[2] - 0.72), air);
    // the femur, hidden in the body feathers, swings the knee fore and aft toward the foot and down
    // a little, which gives the leg the reach a walking stride needs
    const shift = clamp((A.z - K.z) * 0.5, -0.11, 0.11) * (1 - air);
    const sink = 0.03 * Math.abs(shift) / 0.11 * (1 - air);
    K.z += shift; K.y -= sink;
    P[tn].oz = shift; P[tn].oy = -sink;
    const D = _vc.subVectors(A, K);
    const d = clamp(D.length(), Math.abs(L1 - L2) + 0.02, L1 + L2 - 1e-4);
    D.normalize();
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    // the hock (the backward "knee") always bends back; as the legs trail it bends up behind the
    // body too. The bend is kept square to the leg from the back, so it never turns through the leg.
    const bend = _vd.set(0, 0.35 * air, -1);
    bend.addScaledVector(D, -bend.dot(D));
    if (bend.lengthSq() < 1e-6) bend.set(0, 1, 0).addScaledVector(D, -D.y);
    bend.normalize();
    const J = _ve.copy(K).addScaledVector(D, a).addScaledVector(bend, h);
    const Aend = _vb.copy(K).addScaledVector(D, d);
    // tibiotarsus, then tarsus in its parent's frame, then the toes flat (or pointed back in flight)
    const b1 = _va.set(sx * (HOCK[0] - KNEE[0]), HOCK[1] - KNEE[1], HOCK[2] - KNEE[2]).normalize();
    const q1 = _qa.setFromUnitVectors(b1, _vc.subVectors(J, K).normalize());
    setRot(q1, P[tn]);
    const b2 = _va.set(sx * (ANKLE[0] - HOCK[0]), ANKLE[1] - HOCK[1], ANKLE[2] - HOCK[2]).normalize();
    const w2 = Aend.sub(J).normalize().applyQuaternion(_qc.copy(q1).invert());
    const q2 = _qb.setFromUnitVectors(b2, w2);
    setRot(q2, P[sn]);
    // toes: level with the ground, turned by the foot's yaw, curled in the swing
    _qd.setFromEuler(_e.set((foot.curl || 0) * 0.9, wrap((foot.yaw ?? it.heading) - it.heading), 0)).premultiply(_qBi);
    const q3 = _qc.copy(q1).multiply(q2).invert().multiply(_qd);
    _qd.setFromAxisAngle(_vd.set(1, 0, 0), 1.29);
    q3.slerp(_qd, air);
    setRot(q3, P[fn]);
  });
}

const geoms = {};
export function brolgaGeometries() {
  if (!geoms.near) { geoms.near = brolgaGeometry(false); geoms.far = brolgaGeometry(true); }
  return geoms;
}
export function buildBrolgaKind(rows, { nearDistance = 60 } = {}) {
  const g = brolgaGeometries();
  return new SkinnedKind({ name: 'Birds crane', skeleton: BROLGA_SKELETON, near: g.near, far: g.far, rows, nearDistance, castShadow: true, reach: 1.6, roughness: 0.9, poser: poseBrolga });
}

/* ---------------- life: walk, feed, fly ---------------- */

export const BROLGA_STEP = 1 / 60;          // fixed time step: the same walk at any frame rate
const TRACK = 0.07;                          // half the distance between the feet, m
const WALK_RATE = 1.0, WALK_ACCEL = 3;       // ground turn rate rad/s and its change rad/s^2
const AIR_RATE = 0.35, AIR_ACCEL = 0.5;
const LIFT_OFF = 2.6, CRUISE = 9;
/**
 * Step length in metres at scale 1 for a speed in m/s: 0.38 m at 0.45 m/s (a walking crane's step is
 * about 39 cm), up to 0.75 m in the take-off run, where the legs' reach stops it growing.
 */
export const brolgaStep = (v) => clamp(0.22 + 0.36 * v, 0.22, 0.75);
const dutyAt = (v) => lerp(0.62, 0.38, smooth01((v - 1.2) / 1.3));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (x, want, rate) => x + clamp(want - x, -rate, rate);
const land = (x, z) => terrainHeight(x, z);

/** Final approach: height in metres for the distance left to the touchdown point. */
export const glideHeight = (s) => 20 * Math.pow(clamp(s, 0, 100) / 100, 1.4);
const glideSpeed = (s) => 2.2 + 6.8 * smooth01(s / 70);

const FIELDS = ['px', 'py', 'pz', 'pitch', 'roll', 'drop', 'look', 'walkW', 'feed', 'dig', 'airNeck', 'air', 'open', 'flap', 'glideNow', 'headYaw', 'bob'];

/**
 * The pair. `items` are the two SkinnedKind items; `centre` is the middle of their feeding ground
 * and `into` the unit (x, z) direction into the wind they take off and land along. Each bird keeps
 * to its own round patch, either side of the wind line, so they never walk into each other and
 * their runs and approaches are parallel. Everything random comes from the pair's own stream.
 */
export function brolgaPair(items, { centre, into, seed = 6161, patch = 4 }) {
  const rnd = mulberry32(seed);
  const perp = { x: into.z, z: -into.x };
  const birds = items.map((it, i) => {
    const side = i === 0 ? 1 : -1;
    const home = { x: centre.x + perp.x * side * 4.75, z: centre.z + perp.z * side * 4.75 };
    const s = {
      i, it, home, x: home.x, z: home.z, h: 0, heading: Math.atan2(into.x, into.z) + (rnd() - 0.5) * 2, w: 0, v: 0, vy: 0,
      mode: 'stand', timer: 1 + rnd() * 3, modeT: 0, target: { x: home.x, z: home.z }, walkSpeed: 0.45,
      ph: 0.4, feet: [], state: {},
      look: 0, walkW: 0, feed: 0, dig: 0.02, airNeck: 0, air: 0, open: 0, flap: rnd(), glideNow: 0, headYaw: 0, pitch: 0, roll: 0, drop: 0, bob: 0,
      scanPh: rnd() * 6.3, digPh: rnd(), flying: false, circleR: 68 + i * 9, alt: 22 + i * 1.5, grounded: true,
    };
    it.scale = it.scale || 1;
    for (let k = 0; k < 2; k++) {
      const f = { st: 'plant', x: 0, y: 0, z: 0, fx: 0, fz: 0, curl: 0, wy: 0, fwy: 0, cl: new THREE.Vector3() };
      s.feet.push(f);
    }
    placeFeet(s);
    return s;
  });
  const pair = { wantFly: false, flyTimer: 60 + rnd() * 90, airTimer: 0, clockN: null, prev: null, cur: null };

  function homeFoot(s, k, out) {
    const sd = k === 0 ? 1 : -1, sc = s.it.scale;
    const ch = Math.cos(s.heading), sh = Math.sin(s.heading);
    out.x = s.x + ch * sd * TRACK * sc; out.z = s.z - sh * sd * TRACK * sc;
    return out;
  }
  function placeFeet(s) {
    for (let k = 0; k < 2; k++) { const f = s.feet[k]; homeFoot(s, k, f); f.y = land(f.x, f.z); f.st = 'plant'; f.wy = s.heading; }
  }

  /* ---- the walk ---- */
  const stepping = (s) => s.feet.some((f) => f.st === 'swing');
  function gait(s, dt) {
    const sc = s.it.scale;
    const v = s.v / sc;
    const duty = dutyAt(v), swing = 1 - duty;
    const stride = 2 * brolgaStep(v);
    let rate = v > 0.02 ? v / stride : 0;
    // turning on the spot: the feet step round at a slow, steady rate
    if (Math.abs(s.w) > 0.08) rate = Math.max(rate, 0.5 + 0.6 * Math.abs(s.w));
    const err = Math.max(...s.feet.map((f, k) => { const h = homeFoot(s, k, {}); return Math.hypot(f.x - h.x, f.z - h.z); }));
    const inDouble = (p) => { const q0 = p % 1, q1 = (p - 0.5 + 1) % 1; return q0 >= swing && q1 >= swing; };
    if (rate === 0 && (stepping(s) || err > 0.07 * sc || !inDouble(s.ph))) rate = 0.7;
    if (rate === 0) return;
    // a planted foot out of the hip's easy reach (slowing down, speeding up, a new heading) brings
    // the next step sooner, so it lifts before the leg runs out of reach
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    let back = 0;
    for (const f of s.feet) if (f.st === 'plant') {
      const a = ((f.x - s.x) * fx + (f.z - s.z) * fz) / sc;
      const sd = f === s.feet[0] ? 1 : -1;
      const lat = Math.abs(((f.x - s.x) * fz - (f.z - s.z) * fx) / sc - sd * TRACK);
      back = Math.max(back, -a - 0.26, a - 0.34, lat - 0.12);
    }
    if (back > 0) rate = Math.max(rate, 0.6) * (1 + 14 * back);
    rate = Math.min(rate, 2.4);          // at most 0.04 of a stride a step, so a foot never jumps
    const before = s.ph;
    s.ph = (s.ph + rate * dt) % 1;
    const lift = lerp(0.1, 0.15, smooth01((v - 1) / 1.5)) * sc;
    for (let k = 0; k < 2; k++) {
      const f = s.feet[k], off = k === 0 ? 0 : 0.5;
      const q = (s.ph - off + 1) % 1, q0 = (before - off + 1) % 1;
      if (f.st === 'plant' && q < swing && (q0 >= swing || q0 > q)) { f.st = 'swing'; f.fx = f.x; f.fz = f.z; f.fy = f.y; f.fwy = f.wy; }
      if (f.st !== 'swing') continue;
      // a swing runs from q = 0 (just after this foot's phase wraps) up to `swing`
      if (q >= swing) {
        const t = swingTarget(s, k, 0, duty, stride, rate);
        f.x = t.x; f.z = t.z; f.y = land(f.x, f.z); f.st = 'plant'; f.curl = 0; f.wy = t.hd;
        continue;
      }
      // the foot peels up first, travels, then sets straight down: no scuff along the ground
      const u = q / swing;
      const t = swingTarget(s, k, (swing - q) / rate, duty, stride, rate);
      const e = smooth01((u - 0.1) / 0.8);
      f.x = lerp(f.fx, t.x, e); f.z = lerp(f.fz, t.z, e);
      f.y = land(f.x, f.z) + lift * Math.pow(Math.sin(Math.PI * u), 0.7);
      f.curl = Math.pow(Math.sin(Math.PI * u), 2);
      f.wy = f.fwy + wrap(t.hd - f.fwy) * e;
    }
  }
  const _t = { x: 0, z: 0, hd: 0 };
  /**
   * Where a foot in the air will be put down, tRem seconds from now: under the body's path at that
   * moment, half the ground it will travel in the coming stance ahead of the hip, so the hip passes
   * over it at mid-stance. Speeding up (the take-off run) is allowed for, or the foot would be left
   * behind out of reach.
   */
  function swingTarget(s, k, tRem, duty, stride, rate) {
    const sc = s.it.scale, acc = s.acc || 0;
    // ground covered in time T from speed v at the current acceleration, stopping at zero speed
    const cover = (v, T) => { const te = acc < 0 ? Math.min(T, v / -acc) : T; return Math.max(0, v * te + 0.5 * acc * te * te); };
    const hd = s.heading + s.w * tRem;
    const travel = cover(s.v, tRem);
    const vL = Math.max(0, s.v + acc * tRem);
    const mid = s.heading + s.w * tRem * 0.5;
    const px = s.x + Math.sin(mid) * travel, pz = s.z + Math.cos(mid) * travel;
    const T = rate > 0 ? duty / rate : 0;
    const lead = vL > 0.02 ? 0.5 * cover(vL, T) * Math.min(1, vL / sc / 0.05) : 0;
    const sd = k === 0 ? 1 : -1;
    _t.x = px + Math.sin(hd) * lead + Math.cos(hd) * sd * TRACK * sc;
    _t.z = pz + Math.cos(hd) * lead - Math.sin(hd) * sd * TRACK * sc;
    _t.hd = hd;
    return _t;
  }

  function steer(s, dt, want, rate, accel) {
    const err = wrap(want - s.heading);
    // on the ground, turning on the spot is slower than turning while walking on
    const r = s.grounded && s.v < 0.15 * s.it.scale ? Math.min(rate, 0.6) : rate;
    s.w = toward(s.w, clamp(2.2 * err, -r, r), accel * dt);
    s.heading = wrap(s.heading + s.w * dt);
    return err;
  }
  function move(s, dt) {
    s.x += Math.sin(s.heading) * s.v * dt;
    s.z += Math.cos(s.heading) * s.v * dt;
  }

  function pickTarget(s) {
    for (let k = 0; k < 12; k++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * patch;
      const x = s.home.x + Math.cos(a) * r, z = s.home.z + Math.sin(a) * r;
      if (Math.hypot(x - s.x, z - s.z) > 1.2) { s.target.x = x; s.target.z = z; return; }
    }
    s.target.x = s.home.x; s.target.z = s.home.z;
  }
  function nextGround(s) {
    const r = rnd();
    if (s.mode === 'walk') { s.mode = r < 0.65 ? 'feed' : 'stand'; }
    else if (s.mode === 'feed') { s.mode = r < 0.6 ? 'walk' : 'stand'; }
    else s.mode = r < 0.55 ? 'feed' : 'walk';
    s.modeT = 0;
    s.timer = s.mode === 'feed' ? 5 + rnd() * 9 : 2 + rnd() * 4;
    if (s.mode === 'walk') { pickTarget(s); s.walkSpeed = 0.35 + rnd() * 0.2; }
  }

  /* ---- one bird, one fixed step ---- */
  function stepBird(s, dt) {
    const sc = s.it.scale;
    s.modeT += dt;
    let wantLook = 0, wantWalk = 0, wantFeed = 0, wantAirNeck = 0, wantAir = 0, wantOpen = 0, wantPitch = 0, wantDrop = 0, wantGlide = 0;
    const L = s.leader;
    if (s.grounded) {
      if (pair.wantFly && !s.flying && s.mode !== 'runout') { s.flying = true; s.mode = 'prep'; s.modeT = 0; }
      switch (s.mode) {
        case 'stand': {
          s.v = toward(s.v, 0, 0.8 * dt); steer(s, dt, s.heading, WALK_RATE, WALK_ACCEL);
          wantLook = 0.5 + 0.5 * Math.sin(s.scanPh * 0.3);
          if ((s.timer -= dt) <= 0 && !stepping(s) && s.v < 0.02) nextGround(s);
          break;
        }
        case 'feed': {
          s.v = toward(s.v, 0, 0.8 * dt); steer(s, dt, s.heading, WALK_RATE, WALK_ACCEL);
          s.timer -= dt;
          // head down while the timer runs, then up again before moving on
          wantFeed = s.timer > 0 && s.v < 0.05 && !stepping(s) ? 1 : 0;
          if (s.timer <= 0 && s.feed < 0.05) nextGround(s);
          break;
        }
        case 'walk': {
          const dx = s.target.x - s.x, dz = s.target.z - s.z, dist = Math.hypot(dx, dz);
          wantWalk = 1; wantLook = 0.25;
          if (s.feed > 0.3) { s.v = toward(s.v, 0, 0.8 * dt); break; }        // head up before walking on
          const err = steer(s, dt, dist > 0.15 ? Math.atan2(dx, dz) : s.heading, WALK_RATE, WALK_ACCEL);
          const vWant = dist < 0.12 ? 0 : Math.min(s.walkSpeed * sc * clamp(1 - Math.abs(err) / 0.9, 0, 1), Math.sqrt(2 * 0.5 * Math.max(0, dist - 0.08)));
          s.v = toward(s.v, vWant, (vWant > s.v ? 0.6 : 0.9) * dt);
          if (dist < 0.12 && s.v < 0.02 && !stepping(s)) nextGround(s);
          if (s.modeT > 30) nextGround(s);
          break;
        }
        case 'prep': {
          wantLook = 0.6;
          s.v = toward(s.v, 0, 0.9 * dt);
          const err = steer(s, dt, Math.atan2(into.x, into.z), WALK_RATE, WALK_ACCEL);
          const ready = Math.abs(err) < 0.06 && Math.abs(s.w) < 0.08 && s.v < 0.03 && s.feed < 0.05 && !stepping(s);
          // ready: the wings start to open and the neck to stretch before the first stride
          if (ready) { wantOpen = 0.5; wantAirNeck = 0.3; }
          const go = (s.i === 0 ? ready : ready && L.mode !== 'prep' && L.modeT > 0.8) && s.open > 0.3;
          if (go) { s.mode = 'run'; s.modeT = 0; }
          break;
        }
        case 'run': {
          steer(s, dt, Math.atan2(into.x, into.z), WALK_RATE, WALK_ACCEL);
          s.v = toward(s.v, LIFT_OFF * sc + 0.01, 1.3 * dt);
          wantOpen = 1; wantAirNeck = lerp(0.3, 1, smooth01(s.modeT / 1.2)); wantPitch = 0.16; wantDrop = 0.06 * smooth01(s.v / sc / 1.5);
          if (s.v >= LIFT_OFF * sc) {
            s.grounded = false; s.mode = 'climb'; s.modeT = 0;
            for (const f of s.feet) { f.st = 'carry'; toLocal(s, f, f.cl); f.curl = 0; }
          }
          break;
        }
        case 'runout': {
          s.v = toward(s.v, 0, 1.8 * dt); steer(s, dt, s.heading, WALK_RATE, WALK_ACCEL);
          wantOpen = s.v > 1.0 * sc || s.modeT < 0.6 ? 1 : 0; wantAirNeck = s.v > 1.2 * sc ? 0.6 : 0; wantPitch = -0.05; wantDrop = 0.04 * (1 - smooth01(s.modeT / 0.8));
          wantGlide = 0;
          if (s.v < 0.01 && !stepping(s) && s.open < 0.02 && s.airNeck < 0.05) { s.mode = 'stand'; s.timer = 2 + rnd() * 3; s.modeT = 0; s.flying = false; }
          break;
        }
      }
      if (s.mode === 'run' || s.mode === 'runout') wantGlide = 0;
      s.acc = (s.v - (s.vPrev ?? s.v)) / dt;
      s.vPrev = s.v;
      move(s, dt);
      s.h = 0; s.vy = 0;
      gait(s, dt);
    } else {
      // in the air: climb, circle the feeding ground, come back along the wind line and land
      let wantHeading = s.heading, wantV = CRUISE * sc, wantH = s.alt;
      wantAirNeck = 1; wantAir = 1; wantOpen = 1;
      const cx = centre.x, cz = centre.z;
      if (s.mode === 'climb' || s.mode === 'circle') {
        if (s.mode === 'climb' && s.h > 12) { s.mode = 'circle'; s.modeT = 0; }
        if (s.mode === 'climb') wantHeading = Math.atan2(into.x, into.z);
        else {
          const a = Math.atan2(s.z - cz, s.x - cx) + 0.55;
          wantHeading = Math.atan2(cx + Math.cos(a) * s.circleR - s.x, cz + Math.sin(a) * s.circleR - s.z);
        }
        wantGlide = Math.sin(s.modeT * 0.5 + s.i) > 0.35 && s.mode === 'circle' ? 1 : 0;
        if (s.mode === 'circle' && pair.airTimer <= 0) { s.mode = 'approach'; s.modeT = 0; }
      }
      const lx = s.home.x - into.x * 2, lz = s.home.z - into.z * 2;        // touchdown point
      if (s.mode === 'approach') {
        // to a gate 170 m out on the wind line, then turn in to the final
        const far = Math.hypot(s.x - (lx - into.x * 100), s.z - (lz - into.z * 100));
        const gx = lx - into.x * 170, gz = lz - into.z * 170;
        const dG = Math.hypot(gx - s.x, gz - s.z);
        if (dG < 35 || (far < 40 && Math.abs(wrap(s.heading - Math.atan2(into.x, into.z))) < 0.5)) s.aimG = false;
        if (s.aimG !== false) wantHeading = Math.atan2(gx - s.x, gz - s.z);
        else wantHeading = Math.atan2(lx - into.x * 100 - s.x, lz - into.z * 100 - s.z);
        if (s.aimG === false && (far < 12 || (far < 40 && Math.abs(wrap(s.heading - Math.atan2(into.x, into.z))) < 0.35))) { s.mode = 'final'; s.modeT = 0; }
        wantH = 20 + s.i;
        wantGlide = 1;
      }
      if (s.mode === 'final') {
        const rx = lx - s.x, rz = lz - s.z;
        const along = rx * into.x + rz * into.z;          // distance left to touchdown
        // aim a little past the touchdown point, so the line is met gently; the last metres straight
        wantHeading = along > 6 ? Math.atan2(rx + into.x * 6, rz + into.z * 6) : Math.atan2(into.x, into.z);
        wantV = glideSpeed(along) * sc;
        wantH = glideHeight(along);
        wantGlide = s.v > 5 * sc ? 1 : 0;
        wantAir = smooth01((s.h - 1.6) / 3.5);          // legs down and forward well before touchdown
        wantAirNeck = 0.5 + 0.5 * smooth01((s.h - 1) / 4);
        wantPitch = -0.22 * (1 - smooth01(s.h / 3));
        // the feet come down under the body, the left a little ahead to take the weight as the
        // run-out begins (half the ground it will cover in its first stance), the right under the
        // hip, and reach the ground as the body does; the toes open out flat ready to land
        const reach = 1 - smooth01((s.h - 1) / 5);
        const vv = s.v / sc, T = dutyAt(vv) * 2 * brolgaStep(vv) / Math.max(vv, 0.3);
        const ahead = [Math.min(0.16, 0.5 * vv * T), 0.02];
        for (let k = 0; k < 2; k++) {
          const f = s.feet[k], sd = k === 0 ? 1 : -1;
          f.cl.x = lerp(f.cl.x, sd * TRACK, reach * Math.min(1, dt * 2));
          f.cl.y = lerp(f.cl.y, 0, reach * Math.min(1, dt * 2));
          f.cl.z = lerp(f.cl.z, ahead[k], reach * Math.min(1, dt * 2));
          if (s.h < 0.6) f.cl.y = Math.min(f.cl.y, 0.6 * s.h / sc);
          f.curl = lerp(f.curl, 0, reach * Math.min(1, dt * 3));
          if (s.h < 0.3) f.curl = Math.min(f.curl, s.h);
        }
        if (s.h <= 1e-3 && along < 10) {
          s.h = 0; s.vy = 0; s.grounded = true; s.mode = 'runout'; s.modeT = 0;
          pair.wantFly = false;          // the outing is over once one of them is down
          // each foot is put down where it was last carried (its position in the last drawn state),
          // so the planted foot does not move between that state and this one
          for (const f of s.feet) { f.y = land(f.x, f.z); f.st = 'plant'; f.curl = 0; f.wy = s.heading; }
          // the left foot takes the weight as the stance begins; the right is already stepping through
          const sw = 1 - dutyAt(s.v / sc);
          s.ph = sw + 0.01;
          const r = s.feet[1]; r.st = 'swing'; r.fx = r.x; r.fz = r.z; r.fy = r.y; r.fwy = r.wy;
        }
      }
      if (s.grounded) { stepBird.after(s, dt, { wantLook, wantWalk, wantFeed, wantAirNeck: 0.5, wantAir: 0, wantOpen: 1, wantPitch, wantDrop, wantGlide: 0 }); return; }
      // carried feet: after take-off they come up off the ground and in under the body over about
      // half a second, where the trailing blend (it.air) then takes them back
      if (s.mode !== 'final') for (let k = 0; k < 2; k++) {
        const f = s.feet[k], sd = k === 0 ? 1 : -1, r = Math.min(1, dt * 3);
        f.cl.x = lerp(f.cl.x, sd * TRACK, r); f.cl.y = lerp(f.cl.y, 0.05, r); f.cl.z = lerp(f.cl.z, 0, r);
        f.curl = lerp(f.curl, 1, r);
      }
      const guard = insidePad(s.x, s.z, 20) ? 6 : 1.2;
      if (s.mode !== 'final') wantH = Math.max(wantH, guard);
      steer(s, dt, wantHeading, AIR_RATE, AIR_ACCEL);
      s.v = toward(s.v, wantV, 1.5 * dt);
      const vyWant = s.mode === 'final' ? clamp((wantH - s.h) * 1.6, -2.5, 1) : clamp((wantH - s.h) * 0.5, -2, 2);
      s.vy = toward(s.vy, vyWant, 1.5 * dt);
      s.h = Math.max(0, s.h + s.vy * dt);
      move(s, dt);
      s.roll = toward(s.roll, clamp(-s.w * s.v / 9.8, -0.5, 0.5), 1.5 * dt);
      wantPitch = wantPitch || clamp(-Math.atan2(s.vy, Math.max(s.v, 0.5)), -0.5, 0.5) * 0.6;
    }
    stepBird.after(s, dt, { wantLook, wantWalk, wantFeed, wantAirNeck, wantAir, wantOpen, wantPitch, wantDrop, wantGlide });
  }
  stepBird.after = (s, dt, w) => {
    // the pose blends follow their targets through a second-order ease (speed as well as value), so
    // they start and stop gently and a change of mode never jerks the neck or wings
    const ease = (key, want, time) => {
      const vk = `${key}V`, k = 4 / time;
      const a = k * k * (want - s[key]) - 2 * k * (s[vk] || 0);
      s[vk] = (s[vk] || 0) + a * dt;
      s[key] += s[vk] * dt;
    };
    ease('look', w.wantLook, 1.2);
    s.walkW = toward(s.walkW, w.wantWalk * clamp(s.v / s.it.scale / 0.3, 0, 1), dt / 0.6);
    ease('feed', w.wantFeed, 0.9);
    s.feed = clamp(s.feed, 0, 1);
    s.airNeck = toward(s.airNeck, w.wantAirNeck, dt / 0.9);
    s.air = toward(s.air, w.wantAir, dt / 1.4);          // legs swing back over 1.4 s, down over the same
    s.open = toward(s.open, w.wantOpen, dt / (w.wantOpen > s.open ? 0.5 : 1.1));
    s.glideNow = toward(s.glideNow, w.wantGlide, dt / 0.35);
    s.pitch = toward(s.pitch, w.wantPitch + 0.6 * s.feed, dt * 0.8);
    s.drop = toward(s.drop, w.wantDrop + 0.05 * s.feed + 0.02 * s.walkW, dt * 0.2);
    if (s.grounded) s.roll = toward(s.roll, 0, dt);
    // beats: faster in the take-off run and the landing flare
    const beat = s.grounded ? 2.6 : s.mode === 'final' ? 2.5 : 2.2;
    s.flap += dt * beat * Math.max(s.open, 0.001) * (1 - 0.7 * s.glideNow);
    s.scanPh += dt;
    s.headYaw = 0.45 * Math.sin(s.scanPh * 0.9) * s.look * (1 - s.walkW) * (1 - s.feed);
    s.digPh += dt * 1.5;
    const jab = s.digPh - Math.floor(s.digPh);
    s.dig = 0.028 * smooth01(Math.abs(jab * 2 - 1) * 1.2) - 0.004;
    // head holds still, then moves on, once a step (only at a walk)
    const stepPh = (s.ph * 2) % 1;
    const saw = stepPh < 0.7 ? stepPh / 0.7 : 1 - smooth01((stepPh - 0.7) / 0.3);
    s.bob = -0.1 * (saw - 0.5) * s.walkW * (1 - smooth01((s.v / s.it.scale - 1) / 0.8));
  };

  function toLocal(s, f, out) {
    const sc = s.it.scale, gx = f.x - s.x, gz = f.z - s.z, ch = Math.cos(s.heading), sh = Math.sin(s.heading);
    out.set((gx * ch - gz * sh) / sc, (f.y - (land(s.x, s.z) + s.h)) / sc, (gx * sh + gz * ch) / sc);
  }
  function fromLocal(s, l, f) {
    const sc = s.it.scale, ch = Math.cos(s.heading), sh = Math.sin(s.heading);
    f.x = s.x + (l.x * ch + l.z * sh) * sc;
    f.z = s.z + (-l.x * sh + l.z * ch) * sc;
    f.y = land(s.x, s.z) + s.h + l.y * sc;
  }

  function snapshot(out) {
    let k = 0;
    for (const s of birds) {
      const y = land(s.x, s.z) + s.h;
      const vals = [s.x, y, s.z, s.pitch, s.roll, s.drop, s.look, s.walkW, s.feed, s.dig, s.airNeck, s.air, s.open, s.flap, s.glideNow, s.headYaw, s.bob];
      for (const v of vals) out[k++] = v;
      out[k++] = s.heading;
      for (const f of s.feet) {
        if (f.st === 'carry') { fromLocal(s, f.cl, f); f.wy = s.heading; }
        out[k++] = f.x; out[k++] = f.y; out[k++] = f.z; out[k++] = f.curl; out[k++] = f.wy; out[k++] = f.st === 'plant' ? 1 : 0;
      }
    }
    return out;
  }
  function apply(a, b, t) {
    let k = 0;
    for (const s of birds) {
      const it = s.it;
      for (const name of FIELDS) { it[name] = lerp(a[k], b[k], t); k++; }
      it.heading = a[k] + wrap(b[k] - a[k]) * t; k++;
      it.planted = it.planted || [false, false];
      it.feet.forEach((f, j) => {
        f.x = lerp(a[k], b[k], t); f.y = lerp(a[k + 1], b[k + 1], t); f.z = lerp(a[k + 2], b[k + 2], t); f.curl = lerp(a[k + 3], b[k + 3], t); f.yaw = a[k + 4] + wrap(b[k + 4] - a[k + 4]) * t;
        // a foot shown planted is planted in both states it is drawn between, so it stands still
        it.planted[j] = a[k + 5] > 0.5 && b[k + 5] > 0.5;
        k += 6;
      });
      it.perch = s.grounded ? 1 : 0;
      it.mode = s.mode;
      it.hidden = false;
    }
  }
  for (const s of birds) { s.it.feet = [{}, {}]; s.leader = birds[0]; }

  function step(dt) {
    if (!pair.wantFly) {
      pair.flyTimer -= dt;
      if (pair.flyTimer <= 0 && birds.every((s) => s.grounded && s.mode !== 'runout')) {
        // now and then, about three times a site day (600 s), they fly off together
        if (rnd() < 0.85) { pair.wantFly = true; pair.airTimer = 30 + rnd() * 25; }
        pair.flyTimer = 80 + rnd() * 100;
      }
    } else if (birds.every((s) => !s.grounded)) pair.airTimer -= dt;
    for (const s of birds) stepBird(s, dt);
  }

  const N = FIELDS.length + 1 + 12;
  pair.prev = new Float64Array(N * birds.length); pair.cur = new Float64Array(N * birds.length);
  snapshot(pair.cur); pair.prev.set(pair.cur);
  apply(pair.cur, pair.cur, 0);

  /**
   * Advance to site time t in fixed steps, and show the state between the last two steps. The
   * steps fall on whole multiples of BROLGA_STEP of site time, so the same site time gives the same
   * state at any frame rate. The first call, or a jump in the site clock (the time set by hand, or
   * a long pause), starts the count again from there without stepping through the gap.
   */
  function update(t) {
    const n = Math.floor(t / BROLGA_STEP + 1e-6);
    // the first call counts from the start of site time (0 on every site), so runs at different
    // frame rates stand on the same steps; after that, a jump backwards or of more than half a
    // second starts the count again from the new time
    if (pair.clockN === null) pair.clockN = Math.max(0, Math.min(0, n));
    else if (n < pair.clockN || n - pair.clockN > 30) pair.clockN = n;
    if (n < 0) return apply(pair.cur, pair.cur, 0);
    while (pair.clockN < n) {
      pair.prev.set(pair.cur);
      step(BROLGA_STEP);
      snapshot(pair.cur);
      pair.clockN++;
    }
    apply(pair.prev, pair.cur, clamp(t / BROLGA_STEP - n, 0, 1));
  }
  return { birds, update, pair, force: () => { pair.flyTimer = 0; } };
}
