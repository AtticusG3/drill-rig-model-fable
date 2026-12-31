import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, loft, blob, blade, setCoat, band, resetPose } from './skin.js';
import { quadBones, addLegs, poseGait, earsAndTail, placeRoot, fixed, LEG_NAMES, EYE, KIND_GAITS, legReach } from './cattle.js';

/*
 * Horses: the station's Australian Stock Horses in the paddock, and brumbies seen only in the
 * distance. One smooth body on a rig of bones, instanced, with a near and a far version.
 *
 * At scale 1 the horse stands 15 hands (1.52 m) at the withers, the middle of the breed's 14 to 16.2
 * hands. Chest depth is about 45% of the height, so the legs are long; the neck is about as long as
 * the body is deep and leaves the withers at about 45 degrees, and the head is carried near vertical.
 * Local +Z is forward, +X is the horse's left, origin on the ground.
 */

const HOOF = 0x3b3631;

const H = {
  body: [0, 1.15, 0],
  neck: [0, 1.3, 0.4],
  head: [0, 1.92, 1.06],
  ear: [0.06, 1.98, 1.04],
  tail: [[0, 1.36, -0.82], [0, 1.18, -0.88]],
  fore: { x: 0.14, top: [1.04, 0.5], knee: [0.5, 0.52], fetlock: [0.18, 0.52] },
  hind: { x: 0.16, top: [1.08, -0.44], hock: [0.54, -0.8], fetlock: [0.18, -0.77] },
};

export const HORSE_SKELETON = new Skeleton(quadBones(H, [
  { name: 'neck', parent: 'body', pivot: H.neck },
  { name: 'head', parent: 'neck', pivot: H.head },
  { name: 'earL', parent: 'head', pivot: H.ear },
  { name: 'earR', parent: 'head', pivot: [-H.ear[0], H.ear[1], H.ear[2]] },
  { name: 'tail1', parent: 'body', pivot: H.tail[0] },
  { name: 'tail2', parent: 'tail1', pivot: H.tail[1] },
]));

/*
 * Coat masks: 1 points (mane, tail, lower legs, muzzle), 2 white socks, 3 blaze or star, 4 dapple
 * or mealy shading. Coats below set the colour and strength of each.
 */
const paint = (m1 = 0, m2 = 0, m3 = 0, m4 = 0) => [m1, m2, m3, m4, 0, 0];

function horseGeometry(far) {
  const sk = HORSE_SKELETON;
  const B = sk.index;
  const S = new PartSet();
  const seg = far ? 8 : 16;
  const lseg = far ? 5 : 9;
  const bodyPaint = (x, y) => paint(0, 0, 0, 0.45 * (1 - band(y, 0.78, 0.98)));
  // barrel: short-coupled back, deep girth, sloping croup to a rounded quarter
  const torso = [
    { c: [0, 1.32, -0.82], rx: 0.13, ry: 0.06, ryd: 0.2, cap: 0.8 },
    { c: [0, 1.33, -0.77], rx: 0.21, ry: 0.1, ryd: 0.32, n: 2.2 },
    { c: [0, 1.31, -0.64], rx: 0.27, ry: 0.17, ryd: 0.4, n: 2.3 },
    { c: [0, 1.27, -0.44], rx: 0.29, ry: 0.22, ryd: 0.42, n: 2.2 },
    { c: [0, 1.22, -0.2], rx: 0.29, ry: 0.23, ryd: 0.44 },
    { c: [0, 1.2, 0.06], rx: 0.29, ry: 0.24, ryd: 0.49 },
    { c: [0, 1.21, 0.28], rx: 0.27, ry: 0.27, ryd: 0.52 },
    { c: [0, 1.22, 0.46], rx: 0.22, ry: 0.3, ryd: 0.5 },
    { c: [0, 1.18, 0.6], rx: 0.18, ry: 0.27, ryd: 0.42 },
    { c: [0, 1.12, 0.7], rx: 0.14, ry: 0.2, ryd: 0.3, cap: 0.5 },
  ];
  S.add(loft(far ? torso.filter((_, i) => i % 2 === 0 || i === torso.length - 1) : torso, seg), B.body, bodyPaint);
  if (!far) for (const sx of [-1, 1]) {
    // haunch and shoulder muscle, sunk into the barrel so only a soft swell shows
    S.add(blob([sx * 0.12, 1.12, -0.58], [0.17, 0.27, 0.22], 12, 9), B.body, bodyPaint);
    S.add(blob([sx * 0.12, 1.15, 0.42], [0.13, 0.24, 0.16], 10, 8), B.body, bodyPaint);
  }

  // neck: deep at the base, from the withers and the point of shoulder, thinning to the throat
  // latch, rising at about 40 degrees, with a slight arch along the crest
  S.add(loft([
    { c: [0, 1.25, 0.34], rx: 0.2, ry: 0.3, ryd: 0.36 },
    { c: [0, 1.34, 0.56], rx: 0.17, ry: 0.27, ryd: 0.3 },
    { c: [0, 1.5, 0.76], rx: 0.13, ry: 0.21, ryd: 0.2 },
    { c: [0, 1.68, 0.92], rx: 0.105, ry: 0.15, ryd: 0.13 },
    { c: [0, 1.84, 1.03], rx: 0.09, ry: 0.11, ryd: 0.1 },
    { c: [0, 1.92, 1.07], rx: 0.085, ry: 0.08, ryd: 0.09, cap: 0.3 },
  ], seg), B.neck, bodyPaint);
  // mane along the crest, from the withers to the poll, in the points colour
  S.add(loft([
    { c: [0, 1.5, 0.3], rx: 0.02, ry: 0.01, ryd: 0.02, cap: 1 },
    { c: [0, 1.55, 0.42], rx: 0.03, ry: 0.035, ryd: 0.02 },
    { c: [0, 1.62, 0.56], rx: 0.045, ry: 0.07, ryd: 0.02 },
    { c: [0, 1.76, 0.74], rx: 0.05, ry: 0.08, ryd: 0.02 },
    { c: [0, 1.9, 0.9], rx: 0.045, ry: 0.07, ryd: 0.02 },
    { c: [0, 2.01, 1.02], rx: 0.03, ry: 0.04, ryd: 0.02, cap: 0.6 },
  ], far ? 5 : 8), B.neck, () => paint(1));

  // head: broad forehead, straight face, deep jowl, small muzzle; carried about 50 degrees nose-down
  S.add(loft([
    { c: [0, 1.99, 1.03], rx: 0.08, ry: 0.05, ryd: 0.08, cap: 0.5 },
    { c: [0, 1.9, 1.1], rx: 0.11, ry: 0.07, ryd: 0.17 },
    { c: [0, 1.8, 1.16], rx: 0.105, ry: 0.07, ryd: 0.14 },
    { c: [0, 1.68, 1.23], rx: 0.075, ry: 0.06, ryd: 0.08 },
    { c: [0, 1.56, 1.29], rx: 0.068, ry: 0.055, ryd: 0.065 },
    { c: [0, 1.48, 1.33], rx: 0.075, ry: 0.06, ryd: 0.065 },
    { c: [0, 1.43, 1.35], rx: 0.07, ry: 0.05, ryd: 0.05, cap: 0.5 },
  ], far ? 7 : 12), B.head, (x, y, z) => paint(
    0.75 * (1 - band(y, 1.47, 1.56)),
    0,
    // blaze down the face: a narrow strip on the front of the head
    (1 - band(Math.abs(x), 0.012, 0.03)) * band(z - (1.03 + (1.99 - y) * 0.85), -0.02, 0.0) * band(y, 1.5, 1.6),
  ));
  if (!far) {
    S.add(loft([{ c: [0, 2.03, 1.02], rx: 0.03, ry: 0.02 }, { c: [0, 1.96, 1.1], rx: 0.04, ry: 0.02 }, { c: [0, 1.9, 1.14], rx: 0.02, ry: 0.012, cap: 0.8 }], 6), B.head, () => paint(1));   // forelock
    for (const sx of [-1, 1]) {
      S.add(blob([sx * 0.095, 1.84, 1.15], [0.02, 0.024, 0.026], 6, 5), B.head, () => fixed(EYE));
      S.add(blob([sx * 0.035, 1.45, 1.36], [0.016, 0.02, 0.01], 5, 4), B.head, () => fixed(0x161210));   // nostrils
    }
  }
  // ears: upright, pointed, open to the front
  for (const [sx, bone] of [[1, B.earL], [-1, B.earR]]) {
    const o = [sx * H.ear[0], H.ear[1], H.ear[2]];
    S.add(blade([[-0.035, 0], [-0.03, 0.07], [0, 0.15], [0.03, 0.07], [0.035, 0]], 0.022,
      (u, v, n) => [o[0] + sx * (u * 0.7 + v * 0.2), o[1] + v, o[2] + n + u * 0.25 - v * 0.08]), bone, () => paint(0.15));
  }
  // tail: the dock, then a long fall of hair to the hocks
  S.add(loft([{ c: H.tail[0], rx: 0.055, ry: 0.065 }, { c: [0, 1.28, -0.86], rx: 0.05, ry: 0.055 }, { c: H.tail[1], rx: 0.05, ry: 0.05 }], far ? 5 : 7, { up: [0, 0, 1] }), B.tail1, () => paint(1));
  S.add(loft([
    { c: H.tail[1], rx: 0.055, ry: 0.05 },
    { c: [0, 1.0, -0.92], rx: 0.075, ry: 0.05 },
    { c: [0, 0.78, -0.93], rx: 0.075, ry: 0.06 },
    { c: [0, 0.56, -0.92], rx: 0.075, ry: 0.045 },
    { c: [0, 0.44, -0.91], rx: 0.045, ry: 0.03, cap: 0.6 },
  ], far ? 5 : 9, { up: [0, 0, -1] }), B.tail2, () => paint(1));

  addLegs(S, sk, H, lseg, {
    foreUpper: [[1.08, 0.11, 0.14, 0.13], [0.92, 0.1, 0.11, 0.1], [0.75, 0.075, 0.08, 0.07], [0.58, 0.052, 0.054, 0.052], [0.5, 0.054, 0.058, 0.054]],
    hindUpper: [[1.12, -0.42, 0.13, 0.19, 0.17], [0.96, -0.48, 0.12, 0.16, 0.15], [0.82, -0.6, 0.085, 0.09, 0.1], [0.66, -0.74, 0.058, 0.06, 0.09], [0.55, -0.8, 0.05, 0.052, 0.07]],
    cannon: [0.046, 0.04, 0.042, 0.05],
    hoof: HOOF, hoofTop: 0.085, hoofR: [0.058, 0.068],
    // points below the knee and hock; white socks on the pasterns when the coat has them
    legPaint: (x, y) => paint(1 - band(y, 0.4, 0.58), 1 - band(y, 0.2, 0.32)),
  });
  return S.build();
}

/*
 * Australian Stock Horse coats. All colours are accepted by the breed society; bay, brown,
 * chestnut, black and grey are the common ones in a working mob.
 * base, points, socks, blaze, mealy shading underneath.
 */
const WHITE = 0xeee8dc;
export const STOCK_HORSE_COATS = [
  [0x6a3a22, [0x1c1512, 1], [WHITE, 0], [WHITE, 0.9], [0x7e4a2c, 0.4]],     // bay, star
  [0x8f4f28, [0x8a4e2a, 0.35], [WHITE, 1], [WHITE, 1], [0xa86a3e, 0.4]],    // chestnut, socks and blaze
  [0xa8a6a2, [0x5e5c58, 0.75], [WHITE, 0], [WHITE, 0], [0xc8c6c0, 0.5]],    // grey
  [0x2a2422, [0x141110, 1], [WHITE, 0.9], [WHITE, 0], [0x3a3230, 0.3]],     // black, socks
  [0x4a2a1a, [0x161110, 1], [WHITE, 0], [WHITE, 0.9], [0x5a3a26, 0.4]],     // brown
  [0x5e3420, [0x1c1512, 1], [WHITE, 1], [WHITE, 0], [0x7a4a2e, 0.4]],       // bay, socks
];
/* Brumbies: mostly bay, black and chestnut, often mealy (pangare) about the muzzle and belly. */
export const BRUMBY_COATS = [
  [0x5e3420, [0x1c1512, 1], [WHITE, 0], [WHITE, 0], [0xb08a60, 0.6]],
  [0x2a2422, [0x141110, 1], [WHITE, 0], [WHITE, 0], [0x3a3230, 0.3]],
  [0x8f4f28, [0x7a4424, 0.4], [WHITE, 0], [WHITE, 0], [0xc09060, 0.7]],
  [0x7a5a3a, [0x2a2018, 1], [WHITE, 0], [WHITE, 0], [0xb09878, 0.6]],
];
export const horseCoat = (c) => setCoat(null, c[0], c[1], c[2], c[3], c[4]);

/*
 * Gaits: walk 1.6 m/s with a 1.8 m stride, trot 3 to 4 m/s, canter 5 to 7, gallop from 8 with strides
 * of 5 to 7 m (Melbourne Cup races here run at about 11.5 m/s).
 */
const HORSE_GAIT = {
  trotAt: 2.2, canterAt: 4.6, gallopAt: 8.2,
  stride: { walk: 1.75, trot: 2.6, canter: 3.4, gallop: 5.6 },
  lift: { walk: 1.0, trot: 1.5, canter: 1.6, gallop: 1.8 },
};
KIND_GAITS.horse = HORSE_GAIT;
const HORSE_LEGS = legReach(H);

/** Neck pitch that brings a horse's muzzle to the grass (bind pose neck rises about 40 degrees). */
export const HORSE_GRAZE_NECK = 1.3;
/** Head pitch that, with the neck at HORSE_GRAZE_NECK, puts the muzzle on the grass ahead of the fore hooves. */
export const HORSE_GRAZE_HEAD = -0.7;

function poseHorse(it, pose, root, t) {
  resetPose(pose);
  const g = poseGait(it, pose, HORSE_GAIT, HORSE_LEGS);
  // grazing: one fore leg steps forward, the forehand dips and the neck reaches the grass
  const gr = it.graze || 0;
  if (gr > 0) {
    const fore = it.side > 0 ? 'LF' : 'RF', back = it.side > 0 ? 'RF' : 'LF';
    pose[`${fore}u`].rx -= 0.2 * gr; pose[`${fore}f`].rx += 0.2 * gr;
    pose[`${back}u`].rx += 0.12 * gr; pose[`${back}f`].rx -= 0.12 * gr;
    pose.body.rx += 0.05 * gr;
  }
  pose.neck.rx = it.neckPitch + (HORSE_GRAZE_NECK - it.neckPitch) * gr;
  pose.head.rx = it.headPitch + (HORSE_GRAZE_HEAD - it.headPitch) * gr;
  // the neck stretches out and down to reach the grass
  pose.neck.sy = pose.neck.sz = 1 + 0.12 * gr;
  pose.head.ry = it.headYaw;
  pose.neck.ry = it.headYaw * 0.5;
  // the head nods twice a stride at the walk, and swings with the stride at canter and gallop
  if (g.gait === 'walk' && g.moving > 0.1) pose.neck.rx += 0.05 * g.two * g.moving;
  if (g.gait === 'canter' || g.gait === 'gallop') pose.neck.rx += 0.1 * Math.sin(g.cyc * Math.PI * 2 + 0.6) + 0.15;
  earsAndTail(it, pose, t, 0, 1, 0.6);
  // ears up and turning; laid back at the gallop
  const fast = band(it.speed, 3, 9);
  pose.earL.rz = 0.1; pose.earR.rz = -0.1;
  pose.earL.ry = 0.3 * Math.sin(t * 0.3 + it.tailPhase);
  pose.earR.ry = -0.3 * Math.sin(t * 0.27 + it.tailPhase * 2);
  pose.earL.rx = pose.earR.rx = -0.6 * fast;
  pose.earL.sx = pose.earL.sy = pose.earL.sz = pose.earR.sx = pose.earR.sy = pose.earR.sz = 1;
  pose.tail1.rx = 0.55 * fast + 0.15 * band(it.speed, 0.8, 3);
  pose.tail2.rx = 0.3 * fast;
  // a resting horse cocks one hind leg: hip dropped, hoof on its toe
  if ((it.state === 'idle' || it.state === 'doze') && it.speed < 0.05) {
    const leg = it.side > 0 ? 'LH' : 'RH';
    pose[`${leg}u`].rx = -0.2; pose[`${leg}l`].rx = -0.45; pose[`${leg}f`].rx = 0.95; pose[`${leg}u`].sy = 0.9;
    pose[`${leg}u`].rz = 0.04 * it.side;
    pose.body.rz = -0.035 * it.side;
    pose.body.oy -= 0.02;
    pose.neck.rx += 0.35;
    pose.earL.rz += 0.5; pose.earR.rz -= 0.5;
  }
  placeRoot(root, it);
}

let geoms = null;
export function horseGeometries() {
  if (!geoms) geoms = [horseGeometry(false), horseGeometry(true)];
  return geoms;
}

/** The instanced horse kind: paddock horses near, brumbies far away. */
export function buildHorses(rows, clock) {
  const [near, far] = horseGeometries();
  return new SkinnedKind({
    name: 'Horses', skeleton: HORSE_SKELETON, near, far, rows, nearDistance: 70, reach: 3.2,
    poser: (it, pose, root) => poseHorse(it, pose, root, clock.t),
  });
}

export { H as HORSE_PIVOTS, LEG_NAMES };
