import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, loft, blob, blade, setCoat, band, smooth01, clamp, lerp, resetPose } from './skin.js';
import { fixed, EYE } from './cattle.js';

/*
 * Red kangaroos and emus: the two big native animals the owner named. Both are bipedal and drawn as
 * instanced skinned meshes like the cattle, a near and a far version each.
 *
 * Red kangaroo (Osphranter rufus): a big male stands about 1.5 to 1.8 m tall when upright, a female
 * about 1.1 m. Males are red-brown with a pale belly and a black and white mark either side of the
 * muzzle; inland females are often coloured like the males, or blue-grey. They rest in the shade by
 * day and graze at dawn and dusk. At grazing speed they move on all fours with the tail as a fifth
 * leg ("pentapedal"); faster, they hop with the hind feet together, the tail held out behind as a
 * counterweight, at about 2 hops a second whatever the speed: a faster hop is a longer one.
 *
 * Emu (Dromaius novaehollandiae): 1.5 to 1.9 m tall, shaggy grey-brown feathers hanging from a
 * rounded body, a long neck with blue-grey skin showing through, long grey legs. Walking strides
 * are about 1 m, running strides up to 2.75 m at up to 13 m/s.
 *
 * Local +Z is forward, +X the animal's left, origin on the ground. Scale 1 is an adult male.
 */

const paint = (m1 = 0, m2 = 0, m3 = 0, m4 = 0) => [m1, m2, m3, m4, 0, 0];
const _r = new THREE.Matrix4(), _s = new THREE.Matrix4();

/* ================================ red kangaroo ================================ */

const K = {
  pelvis: [0, 0.62, -0.05],
  chest: [0, 0.82, 0.12],
  neck: [0, 1.13, 0.2],
  head: [0, 1.32, 0.24],
  ear: [0.04, 1.4, 0.18],
  arm: [0.1, 0.98, 0.26],
  forearm: [0.11, 0.8, 0.32],
  thigh: [0.13, 0.6, 0.0],
  shin: [0.13, 0.34, 0.2],
  foot: [0.12, 0.1, -0.12],
  tail: [[0, 0.5, -0.24], [0, 0.32, -0.6], [0, 0.12, -1.0]],
};

export const ROO_SKELETON = new Skeleton([
  { name: 'pelvis', parent: null, pivot: K.pelvis },
  { name: 'chest', parent: 'pelvis', pivot: K.chest },
  { name: 'neck', parent: 'chest', pivot: K.neck },
  { name: 'head', parent: 'neck', pivot: K.head },
  { name: 'earL', parent: 'head', pivot: K.ear },
  { name: 'earR', parent: 'head', pivot: [-K.ear[0], K.ear[1], K.ear[2]] },
  { name: 'armL', parent: 'chest', pivot: K.arm },
  { name: 'armR', parent: 'chest', pivot: [-K.arm[0], K.arm[1], K.arm[2]] },
  { name: 'foreL', parent: 'armL', pivot: K.forearm },
  { name: 'foreR', parent: 'armR', pivot: [-K.forearm[0], K.forearm[1], K.forearm[2]] },
  { name: 'thighL', parent: 'pelvis', pivot: K.thigh },
  { name: 'thighR', parent: 'pelvis', pivot: [-K.thigh[0], K.thigh[1], K.thigh[2]] },
  { name: 'shinL', parent: 'thighL', pivot: K.shin },
  { name: 'shinR', parent: 'thighR', pivot: [-K.shin[0], K.shin[1], K.shin[2]] },
  { name: 'footL', parent: 'shinL', pivot: K.foot },
  { name: 'footR', parent: 'shinR', pivot: [-K.foot[0], K.foot[1], K.foot[2]] },
  { name: 'tail1', parent: 'pelvis', pivot: K.tail[0] },
  { name: 'tail2', parent: 'tail1', pivot: K.tail[1] },
  { name: 'tail3', parent: 'tail2', pivot: K.tail[2] },
]);

function rooGeometry(far) {
  const B = ROO_SKELETON.index;
  const S = new PartSet();
  const seg = far ? 7 : 14;
  // pale belly and inner limbs (mask 2), dark points on ears, paws and feet (mask 1)
  const belly = (x, y, z) => paint(0, 0.85 * band(z, 0.04, 0.16) * (1 - band(Math.abs(x), 0.05, 0.14)));
  // pear-shaped body: deep haunches, narrow shoulders, leaning forward of the hips, running on up
  // into the neck as one tube. Its rings follow the pelvis, chest and neck bones and blend between
  // them across each joint, so the outline stays smooth however the body bends.
  const body = ring([
    { c: [0, 0.4, -0.2], rx: 0.1, ry: 0.08, cap: 0.6 },
    { c: [0, 0.48, -0.12], rx: 0.18, ry: 0.17 },
    { c: [0, 0.62, -0.05], rx: 0.2, ry: 0.19 },
    { c: [0, 0.75, 0.035], rx: 0.172, ry: 0.153 },
    { c: [0, 0.88, 0.11], rx: 0.14, ry: 0.13 },
    { c: [0, 1.0, 0.16], rx: 0.118, ry: 0.113 },
    { c: [0, 1.1, 0.19], rx: 0.1, ry: 0.1 },
    { c: [0, 1.2, 0.215], rx: 0.084, ry: 0.088 },
    { c: [0, 1.31, 0.24], rx: 0.07, ry: 0.075, cap: 0.3 },
  ]);
  const bodyBones = (y) => (y < 0.7 ? [B.pelvis, 0, B.pelvis] : y < 0.95 ? [B.chest, smooth01((y - 0.7) / 0.25), B.pelvis]
    : [B.neck, smooth01((y - 0.95) / 0.36), B.chest]);
  // the pale belly runs on up the front of the chest and narrows into the throat, with no edge
  const front = (x, y, z) => {
    const r = body.at(y);
    const f = band((z - r.c[2]) / r.ry, 0.35, 0.8) * (1 - band(Math.abs(x) / r.rx, 0.3, 0.75));
    return lerp(0.85, 0.6, band(y, 1.0, 1.3)) * f;
  };
  const bodyPaint = (x, y, z) => paint(0, lerp(belly(x, y, z)[1], front(x, y, z), band(y, 0.66, 0.86)));
  const tubes = [{ name: 'body', start: S.pos.length / 3, rings: body.rings.length, seg: seg + 2 }];
  S.add(loft(body.rings, seg + 2, { up: [0, 0, 1] }), B.pelvis, bodyPaint, (i) => bodyBones(body.y(i, seg + 2)));
  // head: deer-like, with a square muzzle
  S.add(loft([
    { c: [0, 1.34, 0.18], rx: 0.06, ry: 0.06, ryd: 0.06, cap: 0.6 },
    { c: [0, 1.35, 0.26], rx: 0.065, ry: 0.06, ryd: 0.06 },
    { c: [0, 1.33, 0.35], rx: 0.045, ry: 0.04, ryd: 0.05 },
    { c: [0, 1.31, 0.41], rx: 0.04, ry: 0.035, ryd: 0.04, n: 2.6, cap: 0.4 },
  ], far ? 6 : 10), B.head, (x, y, z) => paint(
    0.8 * band(z, 0.39, 0.42),
    0,
    // the white and black whisker mark beside the muzzle (masks 3 and 4)
    band(z, 0.31, 0.33) * (1 - band(z, 0.37, 0.39)) * band(Math.abs(x), 0.03, 0.04) * (1 - band(y, 1.32, 1.34)),
    band(z, 0.33, 0.35) * (1 - band(z, 0.39, 0.41)) * band(Math.abs(x), 0.03, 0.04) * band(y, 1.315, 1.33),
  ));
  if (!far) for (const sx of [-1, 1]) S.add(blob([sx * 0.052, 1.37, 0.3], [0.014, 0.014, 0.016], 6, 4), B.head, () => fixed(EYE));
  // long upright ears
  for (const [sx, bone] of [[1, B.earL], [-1, B.earR]]) {
    const o = [sx * K.ear[0], K.ear[1], K.ear[2]];
    S.add(blade([[-0.04, 0], [-0.042, 0.06], [0, 0.13], [0.042, 0.06], [0.04, 0]], 0.014, (u, v, n) => [o[0] + sx * (u + v * 0.25), o[1] + v, o[2] + n + 0.02]), bone, (x, y) => paint(band(y, 1.47, 1.53)));
  }
  // short arms with dark paws
  for (const [sx, a, f] of [[1, B.armL, B.foreL], [-1, B.armR, B.foreR]]) {
    S.add(loft([{ c: [sx * K.arm[0], K.arm[1], K.arm[2]], rx: 0.04, ry: 0.045 }, { c: [sx * K.forearm[0], K.forearm[1], K.forearm[2]], rx: 0.032, ry: 0.035 }], far ? 5 : 7, { up: [0, 0, 1] }), a, belly);
    S.add(loft([{ c: [sx * K.forearm[0], K.forearm[1], K.forearm[2]], rx: 0.03, ry: 0.032 }, { c: [sx * 0.11, 0.66, 0.36], rx: 0.024, ry: 0.024 }, { c: [sx * 0.11, 0.6, 0.38], rx: 0.026, ry: 0.02, cap: 0.6 }], far ? 5 : 7, { up: [0, 0, 1] }), f, (x, y) => paint(1 - band(y, 0.64, 0.7)));
  }
  // hind legs: big thigh, long shin, very long foot flat on the ground
  for (const [sx, th, sh, ft] of [[1, B.thighL, B.shinL, B.footL], [-1, B.thighR, B.shinR, B.footR]]) {
    S.add(blob([sx * 0.13, 0.5, 0.03], [0.1, 0.2, 0.15], far ? 7 : 10, far ? 5 : 8), th, belly);
    S.add(loft([
      { c: [sx * K.shin[0], K.shin[1] + 0.04, K.shin[2] - 0.02], rx: 0.055, ry: 0.06 },
      { c: [sx * 0.125, 0.22, 0.05], rx: 0.04, ry: 0.04 },
      { c: [sx * K.foot[0], K.foot[1] + 0.02, K.foot[2] + 0.02], rx: 0.035, ry: 0.035 },
    ], far ? 5 : 8, { up: [0, 0, 1] }), sh, belly);
    S.add(loft([
      { c: [sx * K.foot[0], K.foot[1], K.foot[2]], rx: 0.04, ry: 0.05, ryd: 0.03 },
      { c: [sx * 0.12, 0.05, 0.05], rx: 0.035, ry: 0.03, ryd: 0.025 },
      { c: [sx * 0.12, 0.03, 0.2], rx: 0.03, ry: 0.02, ryd: 0.02 },
      { c: [sx * 0.12, 0.025, 0.28], rx: 0.02, ry: 0.015, ryd: 0.015, cap: 0.6 },
    ], far ? 5 : 8), ft, () => paint(0.7));
  }
  // thick tapering tail, about as long as the body, resting on the ground behind. It grows out of
  // the rump at nearly the rump's width and follows the pelvis and the three tail bones, blended
  // across each joint, as one tube.
  const tail = ring([
    { c: [0, 0.6, -0.12], rx: 0.16, ry: 0.16 },
    { c: [0, 0.54, -0.22], rx: 0.145, ry: 0.14 },
    { c: [0, 0.47, -0.33], rx: 0.12, ry: 0.11 },
    { c: [0, 0.4, -0.46], rx: 0.092, ry: 0.085 },
    { c: K.tail[1], rx: 0.07, ry: 0.064 },
    { c: [0, 0.2, -0.8], rx: 0.055, ry: 0.05 },
    { c: K.tail[2], rx: 0.04, ry: 0.035 },
    { c: [0, 0.07, -1.18], rx: 0.026, ry: 0.023 },
    { c: [0, 0.04, -1.32], rx: 0.012, ry: 0.012, cap: 1 },
  ]);
  const tailBones = (z) => (z > -0.11 ? [B.pelvis, 0, B.pelvis] : z > -0.45 ? [B.tail1, smooth01((-0.11 - z) / 0.34), B.pelvis]
    : z > -0.47 ? [B.tail1, 0, B.tail1] : z > -0.75 ? [B.tail2, smooth01((-0.47 - z) / 0.28), B.tail1]
      : z > -0.85 ? [B.tail2, 0, B.tail2] : z > -1.15 ? [B.tail3, smooth01((-0.85 - z) / 0.3), B.tail2] : [B.tail3, 0, B.tail3]);
  tubes.push({ name: 'tail', start: S.pos.length / 3, rings: tail.rings.length, seg: far ? 6 : 10 });
  S.add(loft(tail.rings, far ? 6 : 10, { up: [0, 1, 0] }), B.tail1, (x, y, z) => paint(0.6 * band(-z, 1.2, 1.3)), (i) => tailBones(tail.z(i, far ? 6 : 10)));
  const g = S.build();
  g.userData.tubes = tubes;          // where the blended tubes are, for the checks
  return g;
}

/**
 * Rings for one blended tube, each key ring with `split - 1` rings added on the way to the next, and lookups for
 * loft vertex i (the ring it lies on, cap points on their end ring) and the ring at a height y.
 */
function ring(keys, split = 3) {
  const rings = [];
  keys.forEach((k, i) => {
    rings.push(k);
    const n = keys[i + 1];
    if (!n) return;
    for (let q = 1; q < split; q++) {
      const t = q / split;
      rings.push({ c: k.c.map((v, j) => lerp(v, n.c[j], t)), rx: lerp(k.rx, n.rx, t), ry: lerp(k.ry, n.ry, t) });
    }
  });
  rings.forEach((r) => { delete r.cap; });
  rings[0].cap = keys[0].cap;
  rings[rings.length - 1].cap = keys[keys.length - 1].cap;
  const N = rings.length;
  const of = (i, seg) => (i < N * seg ? Math.floor(i / seg) : i === N * seg ? 0 : N - 1);
  return {
    rings,
    y: (i, seg) => rings[of(i, seg)].c[1],
    z: (i, seg) => rings[of(i, seg)].c[2],
    /** Centre and radii at height y, between the rings either side (the body runs upward). */
    at(y) {
      let k = 0;
      while (k < N - 2 && rings[k + 1].c[1] < y) k++;
      const a = rings[k], b = rings[k + 1], t = clamp((y - a.c[1]) / (b.c[1] - a.c[1]), 0, 1);
      return { c: a.c.map((v, j) => lerp(v, b.c[j], t)), rx: lerp(a.rx, b.rx, t), ry: lerp(a.ry, b.ry, t) };
    },
  };
}

/** Coats: base, points, pale belly, white whisker mark, black whisker mark. */
export const ROO_COATS = {
  male: [[0x9a4a2a, [0x3a2a24, 0.9], [0xe0d2bc, 1], [0xf0ece4, 1], [0x1a1614, 1]], [0xa65a32, [0x3a2a24, 0.9], [0xe4d6c0, 1], [0xf0ece4, 1], [0x1a1614, 1]]],
  female: [[0x8a7468, [0x2e2a2a, 0.9], [0xd8d2c8, 1], [0xf0ece4, 1], [0x1a1614, 1]], [0x9c5a3a, [0x3a2a24, 0.9], [0xe0d2bc, 1], [0xf0ece4, 1], [0x1a1614, 1]]],
};
export const rooCoat = (c) => setCoat(null, c[0], c[1], c[2], c[3], c[4]);

/*
 * Pose a kangaroo. `it.mode`: 'rest' (sitting back on the tail, upright), 'graze' (crouched on all
 * fours, head down), 'crawl' (the slow five-legged walk while grazing), 'hop'. `it.cyc` runs one per
 * hop or per crawl step; `it.alert` stands it up tall to look about.
 */
function poseRoo(it, pose, root) {
  resetPose(pose);
  const P = pose;
  const hop = it.mode === 'hop' ? 1 : 0;
  const crawl = it.mode === 'crawl' ? 1 : 0;
  const graze = it.mode === 'graze' || crawl ? 1 : 0;
  const up = it.alert || 0;
  const c = it.cyc - Math.floor(it.cyc);
  // the bind pose is standing on flat feet; poses bend from there and keep the feet flat on the
  // ground while they carry weight
  const flatFeet = (toe = 0) => { for (const side of ['L', 'R']) P[`foot${side}`].rx = -(P.pelvis.rx + P[`thigh${side}`].rx + P[`shin${side}`].rx) + toe; };
  it.flight = 0;
  let tail = true;
  if (hop) {
    // a hop: land and crouch, push off with both feet (the first 40% of the cycle), then fly with
    // the feet swinging forward under the body. The body is held forward, tail out behind.
    const v = it.speed / it.scale;
    const ground = c < 0.4;
    const s = ground ? c / 0.4 : (c - 0.4) / 0.6;
    const air = ground ? 0 : Math.sin(Math.PI * s);
    const crouch = ground ? Math.sin(Math.PI * s) : 0;
    P.pelvis.rx = 0.95 + (ground ? 0.12 * (1 - s) - 0.1 * s : -0.1 * air);
    P.chest.rx = 0.2;
    P.neck.rx = -1.0;
    P.head.rx = -0.1;
    // feet planted forward at landing, swept back by push-off, trailing behind in flight, then
    // swung forward just before landing
    // (sweep is how far ahead of the hip the foot is carried, in radians of thigh swing)
    const sweep = ground ? lerp(0.35, -0.6, s) : s < 0.6 ? -0.6 - 0.25 * Math.sin(Math.PI * s / 0.6) : lerp(-0.6, 0.35, smooth01((s - 0.6) / 0.4));
    for (const side of ['L', 'R']) {
      P[`thigh${side}`].rx = -1.5 - 0.9 * sweep - 0.2 * crouch;
      P[`shin${side}`].rx = 0.55 + 0.35 * crouch - 0.25 * air;
      P[`arm${side}`].rx = -0.5;
      P[`fore${side}`].rx = -0.8;
    }
    // on the ground the feet stay flat and roll onto the toes as they push off; in the air they trail
    flatFeet(ground ? 0.9 * s * s : 0.9 - 0.9 * smooth01(s));
    P.tail1.rx = -0.85 + 0.1 * Math.sin(c * Math.PI * 2);
    P.tail2.rx = 0.18 - 0.06 * Math.sin(c * Math.PI * 2 - 0.5);
    P.tail3.rx = 0.12;
    it.flight = Math.min(0.75, 0.012 * v * v + 0.02 * v) * air;
    tail = false;
  } else if (graze) {
    // crouched forward on the fore paws with the tail along the ground; the crawl swings the body
    // forward between the paws and the tail, then brings both hind feet up together
    const swingB = crawl ? Math.sin(c * Math.PI * 2) : 0;
    P.pelvis.rx = 0.85 + 0.12 * swingB;
    P.pelvis.oz = 0.05 * swingB;
    P.chest.rx = 0.4;
    P.neck.rx = 0.25 - 0.6 * (it.look || 0);
    P.head.rx = 0.5 - 0.6 * (it.look || 0);
    for (const side of ['L', 'R']) {
      P[`thigh${side}`].rx = -1.2 + 0.2 * swingB;
      P[`shin${side}`].rx = 1.05;
    }
    flatFeet();
  } else {
    // sitting back on the tail and the long feet; `up` stands it tall on its toes to look about
    P.pelvis.rx = 0.12 - 0.12 * up;
    P.chest.rx = 0.0;
    P.neck.rx = -0.1;
    P.head.rx = 0.1;
    for (const side of ['L', 'R']) {
      P[`thigh${side}`].rx = -0.25 + 0.2 * up;
      P[`shin${side}`].rx = 0.3 - 0.2 * up;
      P[`arm${side}`].rx = -0.2;
      P[`fore${side}`].rx = -0.6 - 0.3 * up;
    }
    flatFeet(0.35 * up);
  }
  P.head.ry = it.headYaw || 0;
  P.neck.ry = (it.headYaw || 0) * 0.5;
  // ears turn independently, like radar
  P.earL.ry = 0.5 * Math.sin((it.t || 0) * 0.7 + it.phase0);
  P.earR.ry = -0.5 * Math.sin((it.t || 0) * 0.6 + it.phase0 * 2);
  // stand the pose on its feet, then let the fore paws and tail down onto the same ground
  P.pelvis.oy -= lowestPoint(ROO_SKELETON, P, ROO_CONTACTS, ['footL', 'footR']);
  if (graze) for (const side of ['L', 'R']) reachGround(P, `arm${side}`, [`fore${side}`], -1.6, 0.6);
  if (tail) reachGround(P, 'tail1', ['tail3', 'tail2'], -1.2, 1.2);
  P.pelvis.oy += it.flight;
  root.makeTranslation(it.px, it.py, it.pz).multiply(_r.makeRotationY(it.heading)).multiply(_s.makeScale(it.scale, it.scale, it.scale));
}

/** Turn one bone between lo and hi until the lowest of the named contact bones just meets the ground. */
function reachGround(P, bone, contacts, lo, hi) {
  const q = P[bone];
  const at = (a) => { q.rx = a; return lowestPoint(ROO_SKELETON, P, ROO_CONTACTS, contacts); };
  // lo and hi in either order: find the end that goes lower, then search towards the other
  let down = at(lo) < at(hi) ? lo : hi, upA = down === lo ? hi : lo;
  if (at(down) > 0) { q.rx = down; return; }      // cannot reach: leave it as low as it goes
  if (at(upA) < 0) { q.rx = upA; return; }
  for (let i = 0; i < 12; i++) { const m = (down + upA) / 2; if (at(m) > 0) upA = m; else down = m; }
  q.rx = down;
}

/* ================================ emu ================================ */

const E = {
  body: [0, 1.05, 0],
  neck: [0, 1.15, 0.28],
  neck2: [0, 1.45, 0.35],
  head: [0, 1.72, 0.36],
  thigh: [0.1, 1.0, 0.0],
  shin: [0.1, 0.62, -0.12],
  foot: [0.1, 0.06, 0.05],
};

export const EMU_SKELETON = new Skeleton([
  { name: 'body', parent: null, pivot: E.body },
  { name: 'neck', parent: 'body', pivot: E.neck },
  { name: 'neck2', parent: 'neck', pivot: E.neck2 },
  { name: 'head', parent: 'neck2', pivot: E.head },
  { name: 'thighL', parent: 'body', pivot: E.thigh },
  { name: 'thighR', parent: 'body', pivot: [-E.thigh[0], E.thigh[1], E.thigh[2]] },
  { name: 'shinL', parent: 'thighL', pivot: E.shin },
  { name: 'shinR', parent: 'thighR', pivot: [-E.shin[0], E.shin[1], E.shin[2]] },
  { name: 'footL', parent: 'shinL', pivot: E.foot },
  { name: 'footR', parent: 'shinR', pivot: [-E.foot[0], E.foot[1], E.foot[2]] },
]);

function emuGeometry(far) {
  const B = EMU_SKELETON.index;
  const S = new PartSet();
  const seg = far ? 8 : 16;
  // shaggy feathers: a dark tip pattern (mask 1) and lighter undersides (mask 2), both broken up
  const shag = (x, y, z) => {
    const n = Math.sin(x * 61 + z * 37) * Math.sin(y * 53 - x * 29) * 0.5 + 0.5;
    return paint(0.55 * n * band(y, 0.85, 1.25), 0.35 * (1 - band(y, 0.72, 0.95)));
  };
  // the body: a rounded haystack of feathers hanging lower at the back and sides
  S.add(blob([0, 1.02, -0.12], [0.27, 0.25, 0.62], far ? 10 : 18, far ? 7 : 12, (v, u) => {
    if (u.y < 0) v.y *= 1.3 + 0.35 * Math.max(0, -u.z);       // skirt of feathers, longest at the rear
    v.y -= 0.16 * Math.max(0, -u.z) * Math.max(0, u.y);       // slopes down to the rear
    v.x *= 1 - 0.25 * Math.max(0, u.z);                       // narrower at the breast
    v.y += 0.04 * Math.sin(u.x * 14 + u.z * 9) * Math.max(0, -u.y);   // ragged hem
  }), B.body, shag);
  // neck: two bones, thin, blue-grey skin showing through sparse dark feathers
  S.add(loft([
    { c: [0, 1.12, 0.24], rx: 0.07, ry: 0.07 },
    { c: [0, 1.3, 0.3], rx: 0.05, ry: 0.05 },
    { c: [0, 1.47, 0.35], rx: 0.042, ry: 0.042 },
  ], seg, { up: [0, 0, 1] }), B.neck, (x, y) => paint(0.5, 0, 0.6 * band(y, 1.25, 1.45)));
  S.add(loft([
    { c: [0, 1.45, 0.35], rx: 0.042, ry: 0.042 },
    { c: [0, 1.6, 0.36], rx: 0.038, ry: 0.04 },
    { c: [0, 1.72, 0.36], rx: 0.04, ry: 0.042, cap: 0.4 },
  ], seg, { up: [0, 0, 1] }), B.neck2, (x, y) => paint(0.35, 0, 0.75));
  // head: small, flat-crowned, with a short broad bill
  S.add(blob([0, 1.75, 0.4], [0.055, 0.058, 0.085], far ? 6 : 10, far ? 5 : 7), B.head, () => paint(0.8));
  S.add(loft([{ c: [0, 1.74, 0.45], rx: 0.024, ry: 0.016 }, { c: [0, 1.73, 0.52], rx: 0.018, ry: 0.01, cap: 0.8 }], far ? 5 : 7), B.head, () => fixed(0x2a2622));
  if (!far) for (const sx of [-1, 1]) S.add(blob([sx * 0.038, 1.765, 0.43], [0.012, 0.014, 0.014], 6, 4), B.head, () => fixed(0x3a2414));
  // legs: feathered thigh hidden in the skirt, then a long bare grey shank and three-toed foot
  for (const [sx, th, sh, ft] of [[1, B.thighL, B.shinL, B.footL], [-1, B.thighR, B.shinR, B.footR]]) {
    S.add(loft([{ c: [sx * E.thigh[0], E.thigh[1], E.thigh[2]], rx: 0.08, ry: 0.09 }, { c: [sx * 0.1, 0.8, -0.06], rx: 0.07, ry: 0.075 }, { c: [sx * E.shin[0], E.shin[1] + 0.03, E.shin[2]], rx: 0.055, ry: 0.06 }], far ? 5 : 8, { up: [0, 0, 1] }), th, shag);
    S.add(loft([
      { c: [sx * E.shin[0], E.shin[1], E.shin[2]], rx: 0.05, ry: 0.055 },
      { c: [sx * 0.1, 0.4, -0.04], rx: 0.034, ry: 0.036 },
      { c: [sx * E.foot[0], E.foot[1] + 0.02, E.foot[2]], rx: 0.026, ry: 0.03 },
    ], far ? 5 : 8, { up: [0, 0, 1] }), sh, () => paint(0, 0, 0, 1));
    for (const a of [-0.35, 0, 0.35]) {
      const dx = Math.sin(a) * 0.14, dz = Math.cos(a) * 0.14;
      S.add(loft([{ c: [sx * E.foot[0], E.foot[1], E.foot[2]], rx: 0.022, ry: 0.02 }, { c: [sx * E.foot[0] + dx * 0.5, 0.025, E.foot[2] + dz * 0.5], rx: 0.016, ry: 0.012 }, { c: [sx * E.foot[0] + dx, 0.012, E.foot[2] + dz], rx: 0.009, ry: 0.007, cap: 1 }], far ? 4 : 6), ft, () => paint(0, 0, 0, 1));
    }
  }
  return S.build();
}

/** Emu coats: base, feather tips, light underside, neck skin, legs. */
export const EMU_COATS = [
  [0x6a5a48, [0x2a221c, 1], [0x9a8a74, 1], [0x6e8494, 1], [0x5a5856, 1]],
  [0x5e4e3e, [0x221c18, 1], [0x8a7a66, 1], [0x6a7e8e, 1], [0x52504e, 1]],
  [0x75634e, [0x2e2620, 1], [0xa08e76, 1], [0x728898, 1], [0x5e5c5a, 1]],
];
export const emuCoat = (c) => setCoat(null, c[0], c[1], c[2], c[3], c[4]);

/**
 * Pose an emu. `it.cyc` counts strides. The two legs alternate; the body bobs twice a stride and the
 * neck pumps forward with each step. `it.peck` lowers the head to feed.
 */
function poseEmu(it, pose, root) {
  resetPose(pose);
  const P = pose;
  const v = it.speed / it.scale;
  const moving = band(v, 0.05, 0.3);
  const run = band(v, 2.5, 5);
  const c = it.cyc - Math.floor(it.cyc);
  const duty = lerp(0.62, 0.4, run);
  const amp = lerp(0.38, 0.62, run) * moving;
  for (const [side, off] of [['L', 0], ['R', 0.5]]) {
    const s = (c + off) % 1;
    let a, k;
    if (s < duty) { a = amp * (-1 + (2 * s) / duty); k = 0; }
    else { const u = (s - duty) / (1 - duty); a = amp * (1 - 2 * smooth01(u)); k = Math.sin(Math.PI * u); }
    // the thigh swings, the "backward knee" (really the ankle) folds forward in the swing
    // stance: the leg sweeps back from the hip; swing: the ankle folds up behind and the foot
    // comes through tucked, then reaches forward for the next step
    P[`thigh${side}`].rx = a * 0.6 - k * 0.15;
    P[`shin${side}`].rx = a * 0.4 - k * lerp(0.7, 0.9, run);
    P[`foot${side}`].rx = k * lerp(1.3, 1.7, run) - a * 0.2;
    P[`shin${side}`].sy = 1 + (1 / Math.cos(a) - 1) * (1 - k);
  }
  const bob = Math.sin(c * Math.PI * 4);
  P.body.oy = (0.025 + 0.05 * run) * bob * moving - 0.04 * run;
  P.body.rx = 0.05 + 0.12 * run;
  // neck carriage: upright when walking, forward and low when running, pumping with each step
  const peck = it.peck || 0;
  // feeding: the body tips forward and sinks as the legs bend, and the long neck reaches down
  P.body.rx += 0.6 * peck;
  P.body.oy -= 0.24 * peck;
  for (const side of ['L', 'R']) { P[`thigh${side}`].rx += 0.25 * peck; P[`shin${side}`].rx -= 0.75 * peck; P[`foot${side}`].rx += 0.5 * peck - 0.6 * peck; }
  P.neck.rx = 0.15 + 0.5 * run + 0.06 * bob * moving + 1.5 * peck;
  P.neck2.rx = -0.25 + 0.2 * run - 0.04 * bob * moving + 0.6 * peck;
  P.head.rx = 0.15 - 0.4 * run + 0.3 * peck;
  P.head.ry = it.headYaw || 0;
  root.makeTranslation(it.px, it.py, it.pz).multiply(_r.makeRotationY(it.heading)).multiply(_s.makeScale(it.scale, it.scale, it.scale));
}


let geoms = null;
function geometries() {
  if (!geoms) geoms = { roo: [rooGeometry(false), rooGeometry(true)], emu: [emuGeometry(false), emuGeometry(true)] };
  return geoms;
}

export function buildKangaroos(rows) {
  const g = geometries();
  return new SkinnedKind({ name: 'Kangaroos', skeleton: ROO_SKELETON, near: g.roo[0], far: g.roo[1], rows, nearDistance: 60, reach: 2.2, poser: poseRoo });
}
export function buildEmus(rows) {
  const g = geometries();
  return new SkinnedKind({ name: 'Emus', skeleton: EMU_SKELETON, near: g.emu[0], far: g.emu[1], rows, nearDistance: 60, reach: 1.6, poser: poseEmu });
}

/** Points that touch the ground: [bone, x, y, z] in the bind pose. */
const ROO_CONTACTS = [
  ['footL', 0.12, 0.012, 0.28], ['footR', -0.12, 0.012, 0.28], ['footL', 0.12, 0.012, -0.12], ['footR', -0.12, 0.012, -0.12],
  ['foreL', 0.11, 0.59, 0.38], ['foreR', -0.11, 0.59, 0.38], ['tail3', 0, 0.035, -1.3], ['tail2', 0, 0.12, -1.0],
];
const ROO_HOP_CONTACTS = ['footL', 'footR'];

/**
 * Lowest height of a set of contact points in a pose, with the root at the origin. `only` limits it
 * to the points on the named bones (a hop lands on the feet, never the tail).
 */
const _pm = [], _pv = new THREE.Vector3(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _ps = new THREE.Vector3(), _pl = new THREE.Matrix4(), _pp = new THREE.Vector3();
function lowestPoint(sk, pose, contacts, only) {
  for (let i = 0; i < sk.n; i++) {
    const b = sk.bones[i], q = pose[i], par = sk.parent[i];
    const pv = par < 0 ? null : sk.bones[par].pivot;
    _pq.setFromEuler(_pe.set(q.rx, q.ry, q.rz));
    _pp.set(b.pivot[0] - (pv ? pv[0] : 0) + q.ox, b.pivot[1] - (pv ? pv[1] : 0) + q.oy, b.pivot[2] - (pv ? pv[2] : 0) + q.oz);
    _pl.compose(_pp, _pq, _ps.set(q.sx, q.sy, q.sz));
    if (!_pm[i]) _pm[i] = new THREE.Matrix4();
    if (par < 0) _pm[i].copy(_pl); else _pm[i].multiplyMatrices(_pm[par], _pl);
  }
  let lo = Infinity;
  for (const [bone, x, y, z] of contacts) {
    if (only && !only.includes(bone)) continue;
    const i = sk.index[bone], b = sk.bones[i];
    _pv.set(x - b.pivot[0], y - b.pivot[1], z - b.pivot[2]).applyMatrix4(_pm[i]);
    lo = Math.min(lo, _pv.y);
  }
  return lo;
}

/* Hop and stride lengths, so the feet keep pace with the ground. */
export const HOP_RATE = 2.1;             // hops a second, nearly constant across speeds
export const emuStride = (v) => lerp(1.0, 2.75, clamp((v - 1.2) / 10, 0, 1));
export { K as ROO_PIVOTS, E as EMU_PIVOTS };
