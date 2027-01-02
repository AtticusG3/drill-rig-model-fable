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
  // them across each joint, so the outline stays smooth however the body bends. The haunch is
  // narrower across than it is deep, as a red kangaroo's is.
  const body = ring([
    { c: [0, 0.4, -0.2], rx: 0.08, ry: 0.08, cap: 0.6 },
    { c: [0, 0.48, -0.12], rx: 0.145, ry: 0.17 },
    { c: [0, 0.62, -0.05], rx: 0.16, ry: 0.19 },
    { c: [0, 0.75, 0.035], rx: 0.15, ry: 0.153 },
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
  // short arms: one tube from inside the chest to a small flat paw, so the shoulder grows out of the
  // chest instead of standing on it as a capped end, the elbow bends as a blend of the upper arm and
  // forearm instead of a crease between two capped pieces, and the forearm narrows to a wrist. Pale
  // only on the inner and front faces (the belly colour had covered the whole arm); dark paws.
  const ARM = [
    { c: [0.04, 1.0, 0.2], rx: 0.045, ry: 0.05, bone: 'chest' },       // buried in the chest
    { c: [0.085, 0.985, 0.25], rx: 0.042, ry: 0.046, bone: 'arm', mix: ['chest', 0.5] },
    { c: [0.105, 0.9, 0.29], rx: 0.036, ry: 0.04, bone: 'arm' },
    { c: [0.11, 0.81, 0.318], rx: 0.036, ry: 0.039, bone: 'arm', mix: ['fore', 0.5] },   // elbow
    { c: [0.11, 0.74, 0.338], rx: 0.029, ry: 0.031, bone: 'fore' },
    { c: [0.11, 0.67, 0.356], rx: 0.02, ry: 0.02, bone: 'fore' },      // wrist
    { c: [0.11, 0.635, 0.37], rx: 0.032, ry: 0.016, bone: 'fore' },    // small flat paw
    { c: [0.11, 0.605, 0.382], rx: 0.03, ry: 0.012, bone: 'fore', cap: 0.35 },
  ];
  const armSeg = far ? 5 : 7;
  for (const [sx, L] of [[1, 'L'], [-1, 'R']]) {
    const bone = (n) => B[`${n}${L}`] ?? B[n];
    const ringOf = (i) => Math.min(ARM.length - 1, Math.floor(i / armSeg));
    const armPaint = (x, y, z) => {
      const dark = 1 - band(y, 0.64, 0.7);
      const zc = 0.26 + (0.98 - y) * 0.33;
      const pale = 0.75 * Math.max(1 - band(Math.abs(x), 0.085, 0.11), band(z - zc, 0.005, 0.03));
      return paint(dark, pale * (1 - dark));
    };
    S.add(loft(ARM.map((r) => ({ ...r, c: [sx * r.c[0], r.c[1], r.c[2]] })), armSeg, { up: [0, 0, 1], capStart: false }), bone('arm'), armPaint, (i) => {
      const r = ARM[ringOf(i)];
      return r.mix ? [bone(r.mix[0]), r.mix[1], bone(r.bone)] : [bone(r.bone), 0, bone(r.bone)];
    });
  }
  // hind legs: big thigh, long shin, very long foot flat on the ground. The thigh's outer side runs
  // flush with the haunch (standing proud of it, it showed as a hump on the haunch in the crouch),
  // and its top, where it meets the body, follows the pelvis part of
  // the way, so the join stretches instead of opening a notch and a flap when the thigh swings.
  for (const [sx, th, sh, ft] of [[1, B.thighL, B.shinL, B.footL], [-1, B.thighR, B.shinR, B.footR]]) {
    S.add(blob([sx * 0.065, 0.5, 0.03], [0.09, 0.2, 0.15], far ? 7 : 10, far ? 5 : 8), th, belly, (i, x, y) => [B.pelvis, 0.6 * smooth01((y - 0.52) / 0.18)]);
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
  // the rump and follows the pelvis and the three tail bones, blended across each joint, as one
  // tube. Its root starts low and a little narrower than the rump (it started 0.16 m round at the
  // top of the rump and stood 20 mm above the back line as a separate hump when crouching).
  const tail = ring([
    { c: [0, 0.56, -0.1], rx: 0.11, ry: 0.1 },
    { c: [0, 0.5, -0.2], rx: 0.13, ry: 0.11 },
    { c: [0, 0.45, -0.32], rx: 0.115, ry: 0.1 },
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
  const P = pose;
  const hop = it.mode === 'hop';
  const graze = it.mode === 'graze' || it.mode === 'crawl';
  const lie = !hop && !graze ? smooth01(it.lie || 0) : 0;
  // the grounded body pose depends only on a few inputs; keep the ones already worked out (the
  // searches that put it on the ground are the costly part), so a resting mob costs little a frame
  let key = null;
  if (!hop) {
    const q = (v, n) => Math.round((v || 0) * n);
    key = `${it.mode},${q(lie, 100)},${it.side || 1},${it.lieVariant || 0},${q(it.doze, 50)},${q(it.alert, 50)},${q(it.look, 20)},${it.mode === 'crawl' ? q(it.cyc - Math.floor(it.cyc), 48) % 48 : 0}`;
  }
  const hit = key && _poseCache.get(key);
  if (hit) {
    for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) P[i][k] = hit[i][k];
    it.flight = 0;
  } else {
    poseRooBody(it, P);
    if (key) {
      P.pelvis.oy -= Math.min(0, lowestVertex(P, null, true));
      if (_poseCache.size > 4000) _poseCache.clear();
      const c = ROO_SKELETON.pose();
      for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) c[i][k] = P[i][k];
      _poseCache.set(key, c);
    }
  }
  // the head turns to look about (less when lying), and the ears turn independently, like radar
  P.head.ry += (it.headYaw || 0) * (1 - lie);
  P.neck.ry += (it.headYaw || 0) * 0.5 * (1 - lie);
  P.earL.ry = 0.5 * Math.sin((it.t || 0) * 0.7 + it.phase0);
  P.earR.ry = -0.5 * Math.sin((it.t || 0) * 0.6 + it.phase0 * 2);
  // dozing, both ears laid back along the neck
  const dz = lie * clamp(it.doze || 0, 0, 1);
  // laid back: in the crouched rest the head is pitched nose down, so the ears turn back the other
  // way (round the head's own across axis) to lie flat along the neck rather than point forward
  const ed = LIE_SHAPE.crouch ? -1.6 : 1;
  P.earL.rx += 0.9 * dz * ed; P.earR.rx += 0.75 * dz * ed;
  P.pelvis.oy += it.flight;
  blendFrom(it, P, it.mode, lie, Boolean(hit));
  root.makeTranslation(it.px, it.py, it.pz).multiply(_r.makeRotationY(it.heading));
  // it sits, lies and hops along the slope under it (at most a couple of degrees where they go)
  root.multiply(_r.makeRotationX(it.pitch || 0)).multiply(_r.makeRotationZ(it.roll || 0));
  root.multiply(_s.makeScale(it.scale, it.scale, it.scale));
}
const _poseCache = new Map();

/** The body pose of a kangaroo, standing, sitting, lying or hopping, put on flat ground. */
/** Chest, neck and head turns while hopping (the bend up from the body to the head). */
export const HOP_NECK = { chest: -0.15, neck: -0.65, head: -0.1 };

function poseRooBody(it, pose) {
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
    // the head held up off the forward-leaning body: the bend shared between the chest and the
    // neck, so the neck curves up out of the shoulders rather than kinking at one joint
    P.chest.rx = HOP_NECK.chest;
    P.neck.rx = HOP_NECK.neck;
    P.head.rx = HOP_NECK.head;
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
  const lie = !hop && !graze ? smooth01(it.lie || 0) : 0;
  if (lie > 0) {
    // lying up in the heat: it sinks forward and down into the low crouch on its belly and haunches,
    // the hind legs keeping their feet under it until late, then folding forward
    // the sitting tail, laid on the ground as it would be sitting, to blend the lying tail from
    const sitTail = [P.tail1.rx, P.tail1.ry, P.tail1.rz];
    {
      const oy = P.pelvis.oy;
      P.pelvis.oy -= lowestVertex(P, FEET);
      reachGround(P, 'tail1', ['tail3', 'tail2'], -1.2, 1.2);
      sitTail[0] = P.tail1.rx; sitTail[1] = P.tail1.ry; sitTail[2] = P.tail1.rz;
      P.pelvis.oy = oy;
    }
    liePose(LIE, it.side || 1, it, Math.round(smooth01((lie - 0.3) / 0.7) * 100) / 100);
    const legs = smooth01((lie - 0.45) / 0.55);
    for (let i = 0; i < ROO_SKELETON.n; i++) { const w = ROO_LEGS.includes(i) ? legs : lie; for (const k of FIELDS) P[i][k] = lerp(P[i][k], LIE[i][k], w); }
    // down onto the haunch and flank, the underneath hind foot and the fore paws onto the ground,
    // nothing below it, and last the tail laid back along the ground
    const s = it.side || 1, D = s > 0 ? 'L' : 'R', B = ROO_SKELETON.index;
    P.pelvis.oy -= LIE_SHAPE.crouch ? lowestVertex(P, NOT_TAIL) : lerp(lowestVertex(P, NOT_TAIL), lowestVertex(P, [B.pelvis, B[`thigh${D}`]]), lie);
    // each reach grows with the lie, so the pose leaves sitting smoothly
    // the underneath foot and both fore paws onto the ground: turns found once on the finished
    // lying shape and eased in, so getting down and up stays smooth
    const reach = LIE_SHAPE.crouch || LIE_SHAPE.legs[(it.lieVariant || 0) % LIE_SHAPE.legs.length].aim ? [] : lieReach(s, it.doze || 0, it.lieVariant || 0), k = smooth01((lie - 0.5) / 0.5);
    for (const [bone, d, axis] of reach) P[bone][axis] += d * k;
    P.pelvis.oy -= Math.min(0, lowestVertex(P, NOT_TAIL));
    tailAlongGround(P, s, lie, sitTail, s * LIE_SHAPE.legs[(it.lieVariant || 0) % LIE_SHAPE.legs.length].tailCurve);      // a little more to the side as it rolls
    // the drawn body down onto the ground (its haunch, flank or feet), and the tail laid again on
    // the ground at that height, so neither props the other up
    {
      const bodyLow = lowestVertex(P, NOT_TAIL, true);
      if (lie > 0.5 && bodyLow > 0.002) {
        P.pelvis.oy -= bodyLow;
        tailAlongGround(P, s, lie, sitTail, s * LIE_SHAPE.legs[(it.lieVariant || 0) % LIE_SHAPE.legs.length].tailCurve);
      }
    }
    // the laid-out legs and arms: any foot or paw lower than the haunch and flank props the body up
    // off the ground; tip it up at its parent joint until it rests level with them, then let the
    // body down
    if (lie > 0.5 && LIE_SHAPE.legs[(it.lieVariant || 0) % LIE_SHAPE.legs.length].aim) {
      settleLie(P, s, lie);
      // the tail laid again at the body's new height, eased in with the same weight as the settle
      const w = smooth01((lie - 0.5) / 0.5);
      const was = TAIL.map((i) => [P[i].rx, P[i].ry, P[i].rz]);
      tailAlongGround(P, s, lie, sitTail, s * LIE_SHAPE.legs[(it.lieVariant || 0) % LIE_SHAPE.legs.length].tailCurve);
      TAIL.forEach((i, j) => {
        _sq.setFromEuler(_se.set(was[j][0], was[j][1], was[j][2], 'XYZ'));
        _sq2.setFromEuler(_se.set(P[i].rx, P[i].ry, P[i].rz, 'XYZ'));
        _se.setFromQuaternion(_sq.slerp(_sq2, w), 'XYZ');
        P[i].rx = _se.x; P[i].ry = _se.y; P[i].rz = _se.z;
      });
      // while it eases in, a tail dipping into the ground is lifted at its root rather than lifting
      // the whole body off the ground
      if (lowestVertex(P, TAIL, true) < 0) {
        const q0 = [P.tail1.rx, P.tail1.ry, P.tail1.rz];
        lowestPoint(ROO_SKELETON, P, [], null);
        const fw = _sa.setFromMatrixPosition(_pm[ROO_SKELETON.index.chest]).sub(_sp.setFromMatrixPosition(_pm[ROO_SKELETON.index.pelvis])).setY(0).normalize();
        const across = new THREE.Vector3(fw.z, 0, -fw.x);
        const h = (a) => { turnWorld(P, 'tail1', q0, across, a); return lowestVertex(P, TAIL, true); };
        const way = h(0.1) > h(-0.1) ? 1 : -1;
        let lo = 0, hi = 0.8;
        if (h(way * hi) < 0) h(way * hi);
        else { for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (h(way * m) < 0) lo = m; else hi = m; } h(way * hi); }
      }
      const tl = lowestVertex(P, TAIL, true);
      if (tl < 0) P.pelvis.oy -= tl;
    }
  } else {
    // stand the pose on its feet, then let the fore paws and tail down onto the same ground
    P.pelvis.oy -= lowestVertex(P, FEET);
    if (graze) {
      // crouched forward, the belly would touch down before the feet: ease the body up off the
      // ground by pitching it a little less, keeping the feet flat
      const base = P.pelvis.rx;
      const oy0 = P.pelvis.oy + lowestVertex(P, FEET);
      const clear = (d) => { P.pelvis.rx = base - d; flatFeet(); P.pelvis.oy = oy0; P.pelvis.oy -= lowestVertex(P, FEET, false, false, true); return lowestVertex(P, BELLY, false, false, true); };
      if (clear(0) < 0.01) {
        let lo = 0, hi = 0.5;
        if (clear(hi) < 0.01) lo = hi;
        else for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (clear(m) < 0.01) lo = m; else hi = m; }
        clear(lo === 0.5 ? lo : hi);
      }
      // the fore paws then reach the ground again from the eased body. The shoulder swings the arm
      // through an arc, so the paw is lowest part way through it, not at an end of the range: the
      // arm turns from that lowest point, always the same way, until the paw meets the ground, and
      // stays at the lowest point when the ground is out of reach. The turn then follows the crawl
      // smoothly from one cached step to the next, with no swing out to the end of the range.
      for (const side of ['L', 'R']) reachArc(P, `arm${side}`, [`fore${side}`], -1.6, 0.6);
    }
    if (tail) reachGround(P, 'tail1', ['tail3', 'tail2'], -1.2, 1.2);
    // hopping, the fore paws swing up out of the ground rather than through it
    if (hop) for (const side of ['L', 'R']) if (lowestVertex(P, [ROO_SKELETON.index[`fore${side}`]]) + it.flight < 0.01) {
      const a0 = P[`arm${side}`].rx;
      reachGround(P, `arm${side}`, [`fore${side}`], a0, a0 - 1.2);
      P[`arm${side}`].rx -= 0.02;
    }
    // nothing else below the feet: a body that would go into the ground lifts the whole pose
    if (!hop) P.pelvis.oy -= Math.min(0, lowestVertex(P));
  }
}

const FIELDS = ['rx', 'ry', 'rz', 'ox', 'oy', 'oz', 'sx', 'sy', 'sz'];
const LIE = ROO_SKELETON.pose();
const FEET = ['footL', 'footR'].map((n) => ROO_SKELETON.index[n]);
const HEAD_EARS = ['head', 'earL', 'earR'].map((n) => ROO_SKELETON.index[n]);
const BELLY = ['pelvis', 'chest', 'thighL', 'thighR', 'shinL', 'shinR'].map((n) => ROO_SKELETON.index[n]);
const TAIL = ['tail1', 'tail2', 'tail3'].map((n) => ROO_SKELETON.index[n]);
const NOT_FOOT = ROO_SKELETON.bones.map((b, i) => i).filter((i) => !/^(foot|shin|tail)/.test(ROO_SKELETON.bones[i].name));
const NOT_TAIL = ROO_SKELETON.bones.map((b, i) => i).filter((i) => !/^tail/.test(ROO_SKELETON.bones[i].name));
const ROO_LEGS = ['thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'].map((n) => ROO_SKELETON.index[n]);

/*
 * Resting by day: a low crouched rest on the haunches, as red kangaroos rest up in the shade when
 * they are not lying out on their side. The body is let down forward until the belly is on the
 * ground, both long feet flat under it, the forearms folded down with the paws on the ground in
 * front of the chest, the tail along the ground behind and the head up. Dozing, the neck and head
 * go down and the ears lie back. (A pose lying out on the side was tried and dropped for now: the
 * rig could not show it so it read as a kangaroo on its side, see the project notes.) Three shapes,
 * one per animal, differ in how far the legs fold, how far out they splay and how the tail curves.
 */
export const LIE_SHAPE = {
  crouch: true,
  pitch: 0.9,               // body let down forward from the sit onto the belly
  roll: 0,                  // no roll onto the side (used only by the side lying build below)
  chestBack: 0, neckBack: 0,
  neck: -0.55, head: 0.35,  // head up, the neck rising from the low shoulders
  dozeNeck: 0.55,           // dozing, the neck and head let down in front
  dozeChest: 0.05,
  arm: 0.05, fore: -1.35,   // forearms folded down, paws on the ground in front of the chest
  dozeFore: -1.5,
  legs: [
    // head up and turned a little, tail curving well round to one side
    { thigh: -1.4, shin: 1.0, out: 0.05, upper: 0, tailCurve: 0.6, neck: -0.85, head: 0.55, turn: 0.35 },
    // head low and forward, legs splayed a little wider, tail nearly straight
    { thigh: -1.3, shin: 0.9, out: 0.1, upper: 0, tailCurve: -0.15, neck: 0.05, head: 0.05, turn: -0.15 },
    // folded tighter, head mid height turned well round the other way, tail curving the other way
    { thigh: -1.5, shin: 1.1, out: 0.03, upper: 0, tailCurve: -0.7, neck: -0.4, head: 0.3, turn: -0.9 },
  ],
};
const _lieCache = new Map();
const _dozeRest = new Map();
const _sp = new THREE.Vector3(), _sa = new THREE.Vector3(), _sq = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _se = new THREE.Euler(), _wq = [], _rq = [];
function liePose(P, side, it, rollK = 1) {
  // the lying shape with the head up and with it down, cached, mixed by how sleepy it is
  const doze = clamp(it.doze || 0, 0, 1);
  const get = (d) => {
    const key = `${side},${d},${rollK},${it.lieVariant || 0}`;
    let c = _lieCache.get(key);
    if (!c) {
      if (_lieCache.size > 2400) _lieCache.clear();
      c = ROO_SKELETON.pose();
      buildLie(c, side, d, rollK, it.lieVariant || 0);
      _lieCache.set(key, c);
    }
    return c;
  };
  const a = get(0), b = get(1);
  for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) P[i][k] = lerp(a[i][k], b[i][k], doze);
}
/** Turns of the underneath shin and both arms that bring the foot and paws onto the ground when lying. */
const _reachCache = new Map();
function lieReach(side, doze, variant = 0) {
  const get = (d) => {
    const key = `${side},${d},${variant}`;
    let r = _reachCache.get(key);
    if (r) return r;
    const P = ROO_SKELETON.pose();
    buildLie(P, side, d, 1, variant);
    const D = side > 0 ? 'L' : 'R', U = side > 0 ? 'R' : 'L', B = ROO_SKELETON.index;
    P.pelvis.oy -= lowestVertex(P, [B.pelvis, B[`thigh${D}`]]);
    r = [];
    // the underneath leg is lifted at the hip (about the body's own long axis) until its foot rests
    // on the ground with the flank, rather than propping the body up; then the paws reach down
    for (const [bone, part, span, axis] of [[`thigh${D}`, `foot${D}`, 0.8, 'rz'], [`arm${D}`, `fore${D}`, 0.8, 'rx'], [`arm${U}`, `fore${U}`, 0.8, 'rx']]) {
      const a0 = P[bone][axis];
      if (bone.startsWith('thigh')) {
        // the foot only needs to come up level with the flank: lift until it is no lower than that
        const ids = [B[part]], body = [B.pelvis, B[`thigh${D}`]];
        const at = (a) => { P[bone][axis] = a; const f = lowestVertex(P, ids), b = lowestVertex(P, NOT_FOOT); return f - b; };
        const way = at(a0 + 0.1) > at(a0 - 0.1) ? 1 : -1;
        if (at(a0) < 0) {
          let lo = 0, hi = span;
          if (at(a0 + way * hi) < 0) lo = hi;
          else for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (at(a0 + way * m) < 0) lo = m; else hi = m; }
          at(a0 + way * hi);
        } else at(a0);
        void body;
      } else reachGround(P, bone, [part], a0 - span, a0 + span, axis);
      r.push([bone, P[bone][axis] - a0, axis]);
    }
    _reachCache.set(key, r);
    return r;
  };
  const a = get(0), b = get(1), t = clamp(doze, 0, 1);
  return a.map(([bone, d, axis], i) => [bone, lerp(d, b[i][1], t), axis]);
}

/** The upper thigh's turn about the spine for a lying shape (see buildLie step 3), worked out once. */
const _legTurn = new Map();
function legTurns(side, doze, variant) {
  const key = `${side},${doze},${variant}`;
  if (_legTurn.has(key)) return _legTurn.get(key);
  _legTurn.set(key, 0);                            // while it is worked out, build without the turn
  const P = ROO_SKELETON.pose();
  buildLie(P, side, doze, 1, variant);
  const sk = ROO_SKELETON, U = side > 0 ? 'R' : 'L', D = side > 0 ? 'L' : 'R';
  lowestPoint(sk, P, [], null);
  const q0 = [P[`thigh${U}`].rx, P[`thigh${U}`].ry, P[`thigh${U}`].rz];
  const axis = _sp.clone();
  const ground = lowestVertex(P, [sk.index.pelvis, sk.index[`thigh${D}`]]);
  const feet = [sk.index[`foot${U}`], sk.index[`shin${U}`]];
  const bump = (a) => { turnWorld(P, `thigh${U}`, q0, axis, a); return highestVertex(P, [sk.index[`thigh${U}`]]) - highestVertex(P, [sk.index.pelvis, sk.index.chest]); };
  const drop = (a) => { turnWorld(P, `thigh${U}`, q0, axis, a); return lowestVertex(P, feet) - ground; };
  // the way that lowers the foot
  const way = drop(0.1) < drop(-0.1) ? 1 : -1;
  const solve = (f, target) => { if (f(0) <= target) return 0; let lo = 0, hi = 0.9; if (f(way * hi) > target) return hi; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (f(way * m) > target) lo = m; else hi = m; } return hi; };
  // letting the foot down lifts the haunch a little (they turn about the same hip): take the
  // foot's turn, but stop short if the haunch would rise more than 15 mm above the back
  const tf = solve(drop, 0.06);
  let t = tf;
  if (bump(way * tf) > 0.015) { let lo = 0, hi = tf; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (bump(way * m) > 0.015) hi = m; else lo = m; } t = lo; }
  t *= way;
  _legTurn.set(key, t);
  return t;
}

function buildLie(P, side, doze, rollK, variant = 0) {
  resetPose(P);
  const L = LIE_SHAPE, s = side, D = s > 0 ? 'L' : 'R', U = s > 0 ? 'R' : 'L';
  // 1. lying on its front, every bone turned only about its own x (in the plane of the body)
  P.pelvis.rx = L.pitch;
  P.chest.rx = -0.2 + 0.25 * doze;
  P.neck.rx = lerp(L.neck, L.dozeNeck, doze);
  P.head.rx = lerp(L.head, 0.25, doze);
  const V = L.legs[variant % L.legs.length];
  for (const leg of ['L', 'R']) {
    const up = leg === U ? 1 : 0;
    const th = V.thigh - 0.12 * up, sh = V.shin;
    P[`thigh${leg}`].rx = th;                                     // the upper leg a little ahead
    P[`shin${leg}`].rx = sh;
    P[`foot${leg}`].rx = -(L.pitch + th + sh) - 0.1;              // foot on forward, sole down
    // out towards the belly side (the down side after the roll)
    P[`thigh${leg}`].rz = s * (V.out + V.upper * up);
  }
  // the underneath elbow down under the chest with the forearm forward; the upper arm hangs loose
  P[`arm${D}`].rx = 0.25; P[`fore${D}`].rx = -1.45;
  P[`arm${U}`].rx = -0.3; P[`fore${U}`].rx = -0.6;
  P.tail1.rx = -0.9;
  if (L.crouch) {
    // the crouched rest: both arms folded alike against the chest, paws down in front, and the
    // dozing head let down on the neck's own bend (no roll, no side turns)
    for (const leg of ['L', 'R']) { P[`arm${leg}`].rx = L.arm; P[`fore${leg}`].rx = lerp(L.fore, L.dozeFore ?? L.fore, doze); P[`thigh${leg}`].rz = s * V.out * (leg === 'L' ? 1 : -1); }
    if (doze > 0) P.chest.rx = -0.2 + (L.dozeChest ?? 0.25) * doze;
    // each shape holds its head its own way: higher or lower, and turned a little to one side
    P.neck.rx = lerp(V.neck ?? L.neck, L.dozeNeck, doze);
    P.head.rx = lerp(V.head ?? L.head, 0.25, doze);
    P.neck.ry = s * (V.turn || 0) * 0.6 * (1 - doze);
    P.head.ry = s * (V.turn || 0) * 0.4 * (1 - doze);
    return;
  }
  // 2. roll it over about the line of the spine in the world, the whole of the hindquarters and
  //    less of the forequarters, so it props itself up on the elbow with the head upright
  const sk = ROO_SKELETON, n = sk.n;
  for (let i = 0; i < n; i++) {
    const q = P[i], par = sk.parent[i];
    _wq[i] = (_wq[i] || new THREE.Quaternion()).setFromEuler(_se.set(q.rx, q.ry, q.rz));
    if (par >= 0) _wq[i].premultiply(_wq[par]);
  }
  lowestPoint(sk, P, [], null);
  _sa.setFromMatrixPosition(_pm[sk.index.pelvis]);
  _sp.setFromMatrixPosition(_pm[sk.index.chest]).sub(_sa).setY(0).normalize();
  // dozing, the forequarters roll most of the way down with the rest and the head goes down
  const fore = 1 - L.chestBack * (1 - 0.9 * doze), head = fore - L.neckBack * (1 - doze);
  const share = (name) => (/^(chest|arm|fore)/.test(name) ? fore : /^(neck|head|ear)/.test(name) ? head : 1);
  const roll = -s * L.roll * rollK;
  for (let i = 0; i < n; i++) {
    _rq[i] = (_rq[i] || new THREE.Quaternion()).setFromAxisAngle(_sp, roll * share(sk.bones[i].name)).multiply(_wq[i]);
    const par = sk.parent[i];
    _sq.copy(_rq[i]);
    if (par >= 0) _sq.premultiply(_sq2.copy(_rq[par]).invert());
    _se.setFromQuaternion(_sq, 'XYZ');
    P[i].rx = _se.x; P[i].ry = _se.y; P[i].rz = _se.z;
  }
  // 3a. the upper leg let down about the spine onto the lower one (its foot 6 cm off the ground),
  //     keeping its haunch within 15 mm of the line of the back (more stands out as a bump). Found
  //     once on the fully rolled body and eased in with the roll, so lying down and getting up stay
  //     smooth.
  const spine = _sp.clone();
  if (V.aim) { layLegs(P, side, V, rollK, spine); _sp.copy(spine); }
  const turns = V.aim ? 0 : legTurns(side, doze, variant);
  const qU = [P[`thigh${U}`].rx, P[`thigh${U}`].ry, P[`thigh${U}`].rz];
  turnWorld(P, `thigh${U}`, qU, spine, turns * smooth01(rollK));
  _sp.copy(spine);
  // 3b. both long feet laid level along the ground, keeping the way each points (layLegs has
  //     already laid them for the variants it poses)
  for (const leg of V.aim ? [] : ['L', 'R']) {
    const name = `foot${leg}`, i = sk.index[name], x = leg === 'L' ? 0.12 : -0.12;
    const heel = sk.bones[i].pivot, toe = [x, 0.025, 0.28];
    lowestPoint(sk, P, [], null);
    const h = _ab.set(heel[0], heel[1], heel[2]).applyMatrix4(_pm[i]).clone();
    const t = _ab.set(toe[0], toe[1], toe[2]).applyMatrix4(_pm[i]);
    t.sub(h);
    const flat = _ts.copy(t).setY(0);
    if (flat.lengthSq() > 1e-6) aimBone(P, name, t.lerp(flat, smooth01(rollK)), toe);      // eased in with the roll
  }
  // 4. dozing, the neck and head are let down forward until the chin nearly rests on the ground
  //    (aimed in the world, after the roll; it lies 0.06 m up to leave room for the skin)
  if (doze > 0) {
    const ground = lowestVertex(P, [sk.index.pelvis, sk.index[`thigh${D}`]]);
    lowestPoint(sk, P, [], null);
    _ab.setFromMatrixPosition(_pm[sk.index.neck]);
    const fwd = _sp;                                  // the line of the spine, flat
    const h = (a) => { aimBone(P, 'neck', _td.set(fwd.x * Math.cos(a), -Math.sin(a), fwd.z * Math.cos(a))); return lowestVertex(P, [sk.index.head]) - ground; };
    // the neck's own line before the aim, as an angle below level, and the angle that rests the chin:
    // eased from one to the other with the roll, so the head goes down smoothly as it lies down
    const q0 = [P.neck.rx, P.neck.ry, P.neck.rz];
    // the resting angle is found once, on the fully rolled body, and kept
    const rkey = `${side},${variant}`;
    let rest = _dozeRest.get(rkey);
    if (rest === undefined) {
      if (rollK < 1) {
        buildLie(ROO_SKELETON.pose(), side, 1, 1, variant);
        rest = _dozeRest.get(rkey);
      } else {
        let up = -0.4, dn = 1.2;
        if (h(up) > 0.06) {
          for (let i = 0; i < 12; i++) { const m = (up + dn) / 2; if (h(m) > 0.06) up = m; else dn = m; }
        }
        rest = up;
        _dozeRest.set(rkey, rest);
      }
    }
    P.neck.rx = q0[0]; P.neck.ry = q0[1]; P.neck.rz = q0[2];
    lowestPoint(sk, P, [], null);
    const c = _ab.setFromMatrixPosition(_pm[sk.index.neck]).clone(), hd = _ts.setFromMatrixPosition(_pm[sk.index.head]);
    const start = Math.atan2(c.y - hd.y, Math.hypot(hd.x - c.x, hd.z - c.z));
    h(lerp(start, rest, smooth01(rollK)));
  }
}

/**
 * Lay the tail out behind a lying kangaroo: turn the root of the tail so the whole tail runs back
 * and a little out to the side, sloping down just enough for the tip to meet the ground.
 */
const _td = new THREE.Vector3(), _ts = new THREE.Vector3(), _tq2 = new THREE.Quaternion(), _tb = new THREE.Vector3(0, -0.38, -0.76).normalize(), _tq = new THREE.Quaternion(), _tm = new THREE.Matrix4(), _te = new THREE.Euler();
function tailAlongGround(P, side, lie, from, curve = 0) {
  const q = P.tail1;
  // the sitting tail's line in the world, so the aim starts where the sitting tail lies
  q.rx = from[0]; q.ry = from[1]; q.rz = from[2];
  lowestPoint(ROO_SKELETON, P, [], null, ROO_ANCESTORS[ROO_SKELETON.index.pelvis]);
  _tq.setFromRotationMatrix(_tm.extractRotation(_pm[ROO_SKELETON.index.pelvis]));
  _ts.copy(_tb).applyEuler(_te.set(from[0], from[1], from[2], 'XYZ')).applyQuaternion(_tq);
  const yaw0 = Math.atan2(_ts.x, -_ts.z);
  _tq.invert();
  const set = (a) => {
    // run back down to the ground, turning from the sitting tail's line to a little out to the side
    const yaw = lerp(yaw0, side * 0.245, smooth01(lie));
    _td.set(Math.sin(yaw) * Math.cos(a), -Math.sin(a), -Math.cos(yaw) * Math.cos(a)).applyQuaternion(_tq);
    _te.setFromQuaternion(_tq2.setFromUnitVectors(_tb, _td), 'XYZ');
    q.rx = _te.x; q.ry = _te.y; q.rz = _te.z;
    return lowestVertex(P, TAIL, false, false, true);
  };
  let lo = -0.6, hi = 1.2;
  if (set(lo) <= 0) return;
  if (set(hi) > 0) return;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (set(m) > 0) lo = m; else hi = m; }
  set(hi);
  // lying, the tail lies down along the ground for most of its length instead of running on as a
  // straight ramp from the rump: the root slopes down to the ground, the middle and tip lie along it
  // and curve a little to one side (a different curve for each animal). Each part is aimed along a
  // direction in the world, so the roll of the body does not twist the bend.
  if (lie <= 0.01) return;
  const k = smooth01((lie - 0.3) / 0.7);
  if (k <= 0) return;
  const yaw0b = lerp(yaw0, side * 0.245, smooth01(lie));
  const dir = (yaw, down) => _td.set(Math.sin(yaw) * Math.cos(down), -Math.sin(down), -Math.cos(yaw) * Math.cos(down));
  // each part in turn, root to tip: sloped so its far end (the next joint, or the tip) rests on the
  // ground, its centre the tail's own radius there above it
  const sk = ROO_SKELETON;
  const before = ['tail1', 'tail2', 'tail3'].map((n) => [P[n].rx, P[n].ry, P[n].rz]);
  // each part in turn, root to tip, aimed so its far end's centre sits its own radius above the
  // ground: the root comes down off the rump, the rest lies along the ground (level, never climbing),
  // curving a little to one side. Then, if the drawn skin of that part still dips into the ground
  // (its rings are wider than the far model's), the part is raised just enough.
  const ends = { tail1: [K.tail[1], 0.075], tail2: [K.tail[2], 0.045], tail3: [[0, 0.04, -1.32], 0.016] };
  for (const [name, turn] of [['tail1', 0], ['tail2', 0.55], ['tail3', 1.2]]) {
    const i = sk.index[name], a = sk.bones[i].pivot, [b, r] = ends[name];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    lowestPoint(sk, P, [], null, ROO_ANCESTORS[i]);
    const y0 = _pv.setFromMatrixPosition(_pm[i]).y;
    const down = Math.asin(clamp((y0 - r) / L, -0.05, 0.99)), yaw = yaw0b + turn * curve * k;
    const own = [i];
    const h = (x) => { aimBone(P, name, dir(yaw, x)); return lowestVertex(P, own, true, false, true); };
    if (h(down) < 0) {
      let up = down - 0.4, dn = down;
      if (h(up) < 0) { h(up); continue; }
      for (let n = 0; n < 12; n++) { const m = (up + dn) / 2; if (h(m) < 0) dn = m; else up = m; }
      h(up);
    }
  }
  // eased in from the tail as it was (sitting, or the straight lying tail) as the kangaroo lies down
  if (k < 1) {
    ['tail1', 'tail2', 'tail3'].forEach((n, j) => {
      _sq.setFromEuler(_se.set(before[j][0], before[j][1], before[j][2], 'XYZ'));
      _sq2.setFromEuler(_se.set(P[n].rx, P[n].ry, P[n].rz, 'XYZ'));
      _se.setFromQuaternion(_sq.slerp(_sq2, k), 'XYZ');
      P[n].rx = _se.x; P[n].ry = _se.y; P[n].rz = _se.z;
    });
    // and kept out of the ground while it eases in
    if (lowestVertex(P, TAIL, false, false, true) < 0) {
      // lift the root about the line across the body until the tail is clear, whichever way that is
      const q0 = [P.tail1.rx, P.tail1.ry, P.tail1.rz];
      lowestPoint(sk, P, [], null, ROO_ANCESTORS[sk.index.pelvis]);
      const across = _ts.set(_sp.z, 0, -_sp.x);
      const h = (a) => { turnWorld(P, 'tail1', q0, across, a); return lowestVertex(P, TAIL, false, false, true); };
      const way = h(0.1) > h(-0.1) ? 1 : -1;
      let lo = 0, hi = 0.8;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (h(way * m) < 0) lo = m; else hi = m; }
      h(way * hi);
    }
  }
}

/*
 * The hind legs of a lying kangaroo laid out bone by bone, as in photos of red kangaroos resting on
 * their side: both legs out on the belly side, the thigh forward to a knee near the ground, the shin
 * back down to the hock and the long foot flat forward along the ground; the upper leg's knee higher
 * and further forward and its foot beside the lower one, so the two are staggered and each part
 * shows. `V.aim` gives each bone's direction as [forward, out to the belly side, up] in the frame of
 * the lying body; eased in from the rolled pose with the roll.
 */
const _lf = new THREE.Vector3(), _lo = new THREE.Vector3(), _ld = new THREE.Vector3(), _lq = new THREE.Quaternion(), _lq2 = new THREE.Quaternion();
function layLegs(P, side, V, rollK, spine) {
  const sk = ROO_SKELETON, D = side > 0 ? 'L' : 'R', U = side > 0 ? 'R' : 'L';
  const k = smooth01(rollK);
  if (k <= 0) return;
  lowestPoint(sk, P, [], null);
  // forward: the spine, flat; out: the belly's way, flat (bind belly is +z on the pelvis)
  _lf.copy(spine).setY(0).normalize();
  _lo.set(0, 0, 1).transformDirection(_pm[sk.index.pelvis]).setY(0);
  _lo.addScaledVector(_lf, -_lo.dot(_lf)).normalize();
  for (const [leg, a] of [[D, V.aim.down], [U, V.aim.up]]) {
    const sx = leg === 'L' ? 1 : -1;
    const parts = [['thigh', a.thigh, null], ['shin', a.shin, null], ['foot', a.foot, [sx * 0.12, 0.025, 0.28]]];
    // and the arms: the underneath forearm planted along the ground under the chest, the upper one
    // resting forward in front of it (they were left at the sitting angles, as two stiff pegs)
    if (a.arm) parts.push(['arm', a.arm, null], ['fore', a.fore, [sx * 0.11, 0.6, 0.38]]);
    for (const [part, dir, end] of parts) {
      const name = `${part}${leg}`;
      const q0 = [P[name].rx, P[name].ry, P[name].rz];
      const aimAt = (dz) => {
        _ld.set(0, 0, 0).addScaledVector(_lf, dir[0]).addScaledVector(_lo, dir[1]).add(_lv.set(0, dz, 0)).normalize();
        aimBone(P, name, _ld, end);
        // the thigh is a broad flat mass: turned about its own length so its thin side faces the
        // ground (the aim alone leaves it twisted, and then its broad side stands down under the
        // flank and props the whole body up off the ground)
        if (part === 'thigh') flatTwist(P, name, _ld);
      };
      aimAt(dir[2]);
      if (k < 1) {
        _lq.setFromEuler(_se.set(q0[0], q0[1], q0[2], 'XYZ'));
        _lq2.setFromEuler(_se.set(P[name].rx, P[name].ry, P[name].rz, 'XYZ'));
        _se.setFromQuaternion(_lq.slerp(_lq2, k), 'XYZ');
        P[name].rx = _se.x; P[name].ry = _se.y; P[name].rz = _se.z;
      }
    }
  }
}
const _lv = new THREE.Vector3();
/** See poseRooBody: lift any foot or paw that props a lying body up, then let the body down onto the ground. */
function settleLie(P, side, lie) {
  const sk = ROO_SKELETON, B = sk.index, D = side > 0 ? 'L' : 'R', U = side > 0 ? 'R' : 'L';
  const flankBones = [B.pelvis, B[`thigh${D}`]];
  const w = smooth01((lie - 0.5) / 0.5);
  // turned about the line of the body (forward, flat), which on a body rolled onto its side lifts a
  // limb straight up off the ground; the joint's own bend barely moves it once rolled
  lowestPoint(sk, P, [], null, ROO_ANCESTORS[B.chest]);
  const fwd = _sa.setFromMatrixPosition(_pm[B.chest]).sub(_sp.setFromMatrixPosition(_pm[B.pelvis])).setY(0).normalize().clone();
  for (let pass = 0; pass < 2; pass++) {
    const flank = lowestVertex(P, flankBones, true, false, true);
    for (const [bone, tip, lift] of [[`shin${D}`, [B[`foot${D}`], B[`shin${D}`]], 0.004], [`arm${D}`, [B[`fore${D}`], B[`arm${D}`]], 0.004],
      [`shin${U}`, [B[`foot${U}`], B[`shin${U}`]], 0.004], [`arm${U}`, [B[`fore${U}`], B[`arm${U}`]], 0.004],
      // dozing, the chest goes down further and the elbow itself can prop it: lift that arm at the
      // shoulder about the body line too
      [`arm${D}`, [B[`arm${D}`], B[`fore${D}`]], 0.004]]) {
      const want = flank + lift * w;
      const q0 = [P[bone].rx, P[bone].ry, P[bone].rz];
      const gap = (a) => { turnWorld(P, bone, q0, fwd, a); return lowestVertex(P, tip, true, false, true) - want; };
      if (gap(0) >= 0) { gap(0); continue; }
      const way = gap(0.1) > gap(-0.1) ? 1 : -1;
      // a small turn only: a large one swings the limb up over the body (the upper shin stood up
      // above the back)
      let lo = 0, hi = 0.6;
      if (gap(way * hi) < 0) { gap(way * hi * w); continue; }
      for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (gap(way * m) < 0) lo = m; else hi = m; }
      // eased in as it lies down, so the limb moves smoothly instead of jumping when this starts
      gap(way * hi * w);
    }
    P.pelvis.oy -= lowestVertex(P, NOT_TAIL, true);
  }
}
/** Turn bone `name` about its own length `a` (world) until its local x (across) is as near upright as it goes. */
const _fx = new THREE.Vector3(), _ft = new THREE.Vector3(), _fa = new THREE.Vector3(), _fm = new THREE.Matrix4();
function flatTwist(P, name, a) {
  const sk = ROO_SKELETON, i = sk.index[name];
  lowestPoint(sk, P, [], null);
  _fa.copy(a).normalize();
  _fx.set(1, 0, 0).transformDirection(_fm.extractRotation(_pm[i]));
  _fx.addScaledVector(_fa, -_fx.dot(_fa));
  _ft.set(0, 1, 0).addScaledVector(_fa, -_fa.y);
  if (_fx.lengthSq() < 1e-8 || _ft.lengthSq() < 1e-8) return;
  _fx.normalize(); _ft.normalize();
  if (_fx.dot(_ft) < 0) _ft.negate();                  // the thin side either way up
  const ang = Math.atan2(_lv.crossVectors(_fx, _ft).dot(_fa), _fx.dot(_ft));
  turnWorld(P, name, [P[name].rx, P[name].ry, P[name].rz], _fa.clone(), ang);
}

/** Set bone `name` to its Euler q0, then turned by `angle` about world axis `axis`. */
const _tw = new THREE.Quaternion(), _tw2 = new THREE.Quaternion(), _tw3 = new THREE.Quaternion();
function turnWorld(P, name, q0, axis, angle) {
  const sk = ROO_SKELETON, i = sk.index[name], par = sk.parent[i];
  P[name].rx = q0[0]; P[name].ry = q0[1]; P[name].rz = q0[2];
  lowestPoint(sk, P, [], null, ROO_ANCESTORS[par]);
  _tw.setFromRotationMatrix(_am.extractRotation(_pm[par]));          // parent's world turn
  _tw2.setFromEuler(_ae.set(q0[0], q0[1], q0[2], 'XYZ'));
  _tw3.setFromAxisAngle(axis, angle).multiply(_tw).multiply(_tw2);    // new world turn of the bone
  _tw3.premultiply(_tw.invert());
  _ae.setFromQuaternion(_tw3, 'XYZ');
  P[name].rx = _ae.x; P[name].ry = _ae.y; P[name].rz = _ae.z;
}

/** Turn one bone so its length (pivot to its child's pivot in the bind pose) runs along world direction d. */
const _ab = new THREE.Vector3(), _aq = new THREE.Quaternion(), _aq2 = new THREE.Quaternion(), _ae = new THREE.Euler(), _am = new THREE.Matrix4();
function aimBone(P, name, d, end = null) {
  const sk = ROO_SKELETON, i = sk.index[name], par = sk.parent[i];
  const child = sk.parent.indexOf(i);
  const a = sk.bones[i].pivot, b = end || (child >= 0 ? sk.bones[child].pivot : [0, 0.04, -1.32]);
  _ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  lowestPoint(sk, P, [], null, ROO_ANCESTORS[par]);
  _aq.setFromRotationMatrix(_am.extractRotation(_pm[par]));
  _aq2.setFromUnitVectors(_ab, _td.copy(d).normalize());
  _aq.invert().multiply(_aq2);
  _ae.setFromQuaternion(_aq, 'XYZ');
  P[name].rx = _ae.x; P[name].ry = _ae.y; P[name].rz = _ae.z;
}

/*
 * When a kangaroo changes from one gait or pose to another it moves into the new one over half a
 * second from wherever it was, kept on the ground, rather than jumping.
 */
const BLEND_S = 0.5;
// sitting up and crouching forward onto the fore paws (or back) is the biggest change of shape
// between modes, the hind legs folding right under: over half a second the legs would move about
// 0.17 m a frame at the middle of it, so that change takes a full second
const BLEND_FEED_S = 1.0;
const feedRest = (a, b) => (a === 'rest' && (b === 'graze' || b === 'crawl')) || (b === 'rest' && (a === 'graze' || a === 'crawl'));
function blendFrom(it, P, key, lie, cached = false) {
  const t = it.t || 0;
  if (!it.shown) { it.shown = ROO_SKELETON.pose(); it.from = ROO_SKELETON.pose(); it.poseKey = key; it.blendAt = -1e9; it.shownAt = -1e9; it.blendS = BLEND_S; }
  if (it.poseKey !== key) {
    // blend only from a pose that was on screen a moment ago; one posed long ago (the kangaroo was
    // out of view, and nothing poses it then) was never seen, so it takes the new pose at once
    const fresh = t >= it.shownAt && t - it.shownAt <= 0.5;
    for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) it.from[i][k] = it.shown[i][k];
    it.blendS = feedRest(it.poseKey, key) ? BLEND_FEED_S : BLEND_S;
    it.poseKey = key;
    it.blendAt = fresh ? t : -1e9;
  }
  it.shownAt = t;
  const w = smooth01((t - it.blendAt) / (it.blendS || BLEND_S));
  if (w < 1) {
    for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) P[i][k] = lerp(it.from[i][k], P[i][k], w);
    // a grounded pose stays down on the ground while it changes
    if (!(it.flight > 0)) P.pelvis.oy -= lowestVertex(P);
  }
  // last, against the drawn model: nothing goes into the ground. Cached poses are pre-lifted before
  // storing in _poseCache, so when not blending only lying/dozing head turns need a head+ears check.
  if (w < 1 || !cached) {
    P.pelvis.oy -= Math.min(0, lowestVertex(P, null, true));
  } else if (lie > 0 && (it.doze || 0) > 0) {
    P.pelvis.oy -= Math.min(0, lowestVertex(P, HEAD_EARS, true));
  }
  for (let i = 0; i < ROO_SKELETON.n; i++) for (const k of FIELDS) it.shown[i][k] = P[i][k];
}

/** Turn one bone between lo and hi until the lowest of the named contact bones just meets the ground. */
function reachGround(P, bone, contacts, lo, hi, axis = 'rx') {
  const q = P[bone];
  // contacts by vertex: the lowest point of the named bones' own skin, not a few marked points
  const ids = contacts.map((n) => ROO_SKELETON.index[n]);
  const at = (a) => { q[axis] = a; return lowestVertex(P, ids, false, false, true); };
  // lo and hi in either order: find the end that goes lower, then search towards the other
  let down = at(lo) < at(hi) ? lo : hi, upA = down === lo ? hi : lo;
  if (at(down) > 0) { q[axis] = down; return; }      // cannot reach: leave it as low as it goes
  if (at(upA) < 0) { q[axis] = upA; return; }
  for (let i = 0; i < 12; i++) { const m = (down + upA) / 2; if (at(m) > 0) upA = m; else down = m; }
  q[axis] = down;
}

/**
 * The grazing and crawling arms. A limb swings through an arc, so its lowest point is usually
 * inside the range, not at an end. Find that lowest turn; if the paw cannot reach the ground even
 * there, leave it there (as low as it goes). Otherwise turn from it towards `hi` (always the same
 * side) until the paw just meets the ground. The result depends only on the pose and changes
 * smoothly with it: as the ground comes into reach, the meeting turn starts from the lowest turn.
 * Returns the paw's height above the ground afterwards (0 when it touches).
 */
function reachArc(P, bone, contacts, lo, hi, axis = 'rx') {
  const q = P[bone];
  const ids = contacts.map((n) => ROO_SKELETON.index[n]);
  const at = (a) => { q[axis] = a; return lowestVertex(P, ids, false, false, true); };
  // coarse scan, then golden section around the lowest sample
  const n = 22, step = (hi - lo) / n;
  let bi = 0, bh = Infinity;
  for (let i = 0; i <= n; i++) { const h = at(lo + step * i); if (h < bh) { bh = h; bi = i; } }
  let a = lo + step * Math.max(0, bi - 1), b = lo + step * Math.min(n, bi + 1);
  const gr = 0.381966;
  let c = a + gr * (b - a), d = b - gr * (b - a), hc = at(c), hd = at(d);
  for (let i = 0; i < 18; i++) {
    if (hc < hd) { b = d; d = c; hd = hc; c = a + gr * (b - a); hc = at(c); }
    else { a = c; c = d; hc = hd; d = b - gr * (b - a); hd = at(d); }
  }
  const aMin = (a + b) / 2, hMin = at(aMin);
  if (hMin >= 0) { q[axis] = aMin; return hMin; }
  if (at(hi) < 0) { q[axis] = hi; return 0; }
  let inside = aMin, out = hi;
  for (let i = 0; i < 14; i++) { const m = (inside + out) / 2; if (at(m) > 0) out = m; else inside = m; }
  q[axis] = inside;
  return 0;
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

/**
 * The far kangaroo's vertices, grouped by the bone that carries most of each, for finding the lowest
 * point of a pose or of some of its bones. The far model has the same outline in fewer vertices
 * (it is what the eye sees beyond a few tens of metres), which keeps the searches cheap; the last
 * lift onto the ground uses the near model, so the drawn kangaroo never sinks.
 */
let ROO_VERTS = null;
let ROO_PROXIES = null;
let ROO_MASKS = null;
let ROO_PROXY_MASKS = null;
const ROO_ANCESTORS = ROO_SKELETON.bones.map((_, i) => {
  let m = 0;
  for (let k = i; k >= 0; k = ROO_SKELETON.parent[k]) m |= 1 << k;
  return m;
});
const PROXY_DIRS = (() => {
  const dirs = [], seen = new Set();
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
    if (!dx && !dy && !dz) continue;
    const L = Math.hypot(dx, dy, dz);
    const nx = dx / L, ny = dy / L, nz = dz / L;
    const k = `${nx.toFixed(4)},${ny.toFixed(4)},${nz.toFixed(4)}`;
    if (!seen.has(k)) { seen.add(k); dirs.push([nx, ny, nz]); }
  }
  return dirs;
})();
function rooVerts(g) {
  const sk = ROO_SKELETON;
  const p = g.attributes.position, b = g.attributes.aBone, w = g.attributes.aBlend;
  const by = sk.bones.map(() => []);
  const masks = new Int32Array(sk.n);
  for (let i = 0; i < p.count; i++) {
    const b0 = Math.round(b.getX(i)), b1 = w ? Math.round(w.getX(i)) : b0, wt = w ? w.getY(i) : 0;
    const owner = wt > 0.5 ? b1 : b0;
    const pv0 = sk.bones[b0].pivot, pv1 = sk.bones[b1].pivot;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    by[owner].push(b0, b1, wt, x - pv0[0], y - pv0[1], z - pv0[2], x - pv1[0], y - pv1[1], z - pv1[2]);
    masks[owner] |= ROO_ANCESTORS[b0] | (wt > 0 ? ROO_ANCESTORS[b1] : 0);
  }
  return { verts: by.map((a) => Float32Array.from(a)), masks };
}
function rooProxies(verts) {
  const sk = ROO_SKELETON;
  const proxies = [];
  const masks = new Int32Array(sk.n);
  for (let bi = 0; bi < sk.n; bi++) {
    const V = verts[bi];
    const picked = new Set();
    for (let d = 0; d < PROXY_DIRS.length; d++) {
      const [nx, ny, nz] = PROXY_DIRS[d];
      let best = -1, bestDot = -Infinity;
      for (let o = 0; o < V.length; o += 9) {
        const pv0 = sk.bones[V[o]].pivot;
        const dot = nx * (V[o + 3] + pv0[0]) + ny * (V[o + 4] + pv0[1]) + nz * (V[o + 5] + pv0[2]);
        if (dot > bestDot) { bestDot = dot; best = o; }
      }
      if (best >= 0) picked.add(best);
    }
    const out = new Float32Array(picked.size * 9);
    let k = 0;
    for (const o of picked) {
      for (let j = 0; j < 9; j++) out[k + j] = V[o + j];
      masks[bi] |= ROO_ANCESTORS[V[o]] | (V[o + 2] > 0 ? ROO_ANCESTORS[V[o + 1]] : 0);
      k += 9;
    }
    proxies.push(out);
  }
  return { verts: proxies, masks };
}
const ALL_BONES = ROO_SKELETON.bones.map((b, i) => i);
/** The highest point of some bones' skin (far model), as lowestVertex. */
function highestVertex(P, bones) {
  return -lowestVertex(P, bones, false, true);
}
function lowestVertex(P, bones = null, exact = false, flip = false, proxy = false) {
  if (!ROO_VERTS) {
    const g = geometries().roo;
    const far = rooVerts(g[1]), near = rooVerts(g[0]);
    const farP = rooProxies(far.verts), nearP = rooProxies(near.verts);
    ROO_VERTS = [far.verts, near.verts];
    ROO_MASKS = [far.masks, near.masks];
    ROO_PROXIES = [farP.verts, nearP.verts];
    ROO_PROXY_MASKS = [farP.masks, nearP.masks];
  }
  const idx = exact ? 1 : 0;
  const by = proxy ? ROO_PROXIES[idx] : ROO_VERTS[idx];
  let mask = -1;
  if (bones) {
    const mTable = proxy ? ROO_PROXY_MASKS[idx] : ROO_MASKS[idx];
    mask = 0;
    for (let j = 0; j < bones.length; j++) mask |= mTable[bones[j]];
  }
  lowestPoint(ROO_SKELETON, P, [], null, mask);          // fills only the needed bone matrices
  let lo = Infinity;
  const list = bones || ALL_BONES;
  for (let j = 0; j < list.length; j++) {
    const V = by[list[j]];
    for (let o = 0; o < V.length; o += 9) {
      const e0 = _pm[V[o]].elements;
      let y = e0[1] * V[o + 3] + e0[5] * V[o + 4] + e0[9] * V[o + 5] + e0[13];
      const w = V[o + 2];
      if (w > 0) {
        const e1 = _pm[V[o + 1]].elements;
        const y1 = e1[1] * V[o + 6] + e1[5] * V[o + 7] + e1[9] * V[o + 8] + e1[13];
        y += (y1 - y) * w;
      }
      const yy = flip ? -y : y;
      if (yy < lo) lo = yy;
    }
  }
  return lo;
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
function lowestPoint(sk, pose, contacts, only, mask = -1) {
  for (let i = 0; i < sk.n; i++) {
    if (mask !== -1 && !(mask & (1 << i))) continue;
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
