import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, loft, blob, blade, setCoat, legSwing, GAITS, band, clamp, lerp, smooth01, resetPose } from './skin.js';

/*
 * Cattle: smooth lofted bodies on a rig of bones, drawn as one instanced mesh per kind (a near and
 * a far version). Breed differences (hump, dewlap, ears, horns, leg length, colour)
 * are bone scales and coat colours per animal, so all four cattle breeds share one draw call.
 *
 * Sizes are for an adult cow at scale 1, from the sources in
 * notes/animals/report.md. Local +Z is forward, +X is the animal's left, origin on the ground.
 */

const HOOF = 0x2b2522;
const EYE = 0x120e0c;
const HORN = 0xd6cbb2;
const HORN_TIP = 0x3a3028;

/* ================================ cattle ================================ */

const C = {
  body: [0, 1.0, 0],
  hump: [0, 1.12, 0.44],
  neck: [0, 0.95, 0.55],
  head: [0, 1.22, 1.13],
  ear: [0.15, 1.24, 1.13],
  horn: [0.08, 1.3, 1.09],
  dewlap: [0, 0.8, 0.8],
  udder: [0, 0.62, -0.55],
  tail: [[0, 1.24, -0.95], [0, 0.98, -1.0], [0, 0.56, -1.0]],
  fore: { x: 0.165, top: [0.8, 0.5], knee: [0.42, 0.53], fetlock: [0.13, 0.54] },
  hind: { x: 0.2, top: [0.98, -0.58], hock: [0.5, -0.84], fetlock: [0.13, -0.78] },
};

const LEG_NAMES = ['LF', 'RF', 'LH', 'RH'];

function quadBones(P, extra) {
  const b = [{ name: 'body', parent: null, pivot: P.body }];
  for (const e of extra) b.push(e);
  for (const leg of LEG_NAMES) {
    const fore = leg[1] === 'F';
    const sx = leg[0] === 'L' ? 1 : -1;
    const L = fore ? P.fore : P.hind;
    const top = L.top, mid = fore ? L.knee : L.hock;
    b.push({ name: `${leg}u`, parent: 'body', pivot: [sx * L.x, top[0], top[1]] });
    b.push({ name: `${leg}l`, parent: `${leg}u`, pivot: [sx * L.x, mid[0], mid[1]] });
    b.push({ name: `${leg}f`, parent: `${leg}l`, pivot: [sx * L.x, L.fetlock[0], L.fetlock[1]] });
  }
  return b;
}

export const CATTLE_SKELETON = new Skeleton(quadBones(C, [
  { name: 'hump', parent: 'body', pivot: C.hump },
  { name: 'udder', parent: 'body', pivot: C.udder },
  { name: 'sheath', parent: 'body', pivot: [0, 0.6, 0.06] },
  { name: 'neck', parent: 'body', pivot: C.neck },
  { name: 'dewlap', parent: 'neck', pivot: C.dewlap },
  { name: 'head', parent: 'neck', pivot: C.head },
  { name: 'earL', parent: 'head', pivot: C.ear },
  { name: 'earR', parent: 'head', pivot: [-C.ear[0], C.ear[1], C.ear[2]] },
  { name: 'hornL', parent: 'head', pivot: C.horn },
  { name: 'hornR', parent: 'head', pivot: [-C.horn[0], C.horn[1], C.horn[2]] },
  { name: 'tail1', parent: 'body', pivot: C.tail[0] },
  { name: 'tail2', parent: 'tail1', pivot: C.tail[1] },
  { name: 'tail3', parent: 'tail2', pivot: C.tail[2] },
]));

/** Mask helpers: coat colours 1 to 3 are dark points, light underline and muzzle (or tail switch). */
const coatPaint = (dark, light, accent = 0) => [dark, light, accent, 0, 0, 0];
const fixed = (hex) => [0, 0, 0, 0, hex, 1];

function cattleGeometry(far) {
  const sk = CATTLE_SKELETON;
  const B = sk.index;
  const S = new PartSet();
  const seg = far ? 8 : 16;
  const lseg = far ? 5 : 9;

  // torso: pin bones to point of shoulder, deep through the heart, with a rounded rump
  const torso = [
    { c: [0, 1.13, -0.97], rx: 0.16, ry: 0.06, ryd: 0.26, n: 2.8, cap: 0.6 },
    { c: [0, 1.14, -0.93], rx: 0.24, ry: 0.1, ryd: 0.36, n: 3.0 },
    { c: [0, 1.12, -0.84], rx: 0.3, ry: 0.15, ryd: 0.42, n: 3.0 },
    { c: [0, 1.08, -0.68], rx: 0.34, ry: 0.22, ryd: 0.45, n: 2.8 },
    { c: [0, 1.03, -0.46], rx: 0.35, ry: 0.28, ryd: 0.45, n: 2.5 },
    { c: [0, 1.0, -0.2], rx: 0.36, ry: 0.31, ryd: 0.48, n: 2.3 },
    { c: [0, 0.98, 0.08], rx: 0.37, ry: 0.33, ryd: 0.52, n: 2.2 },
    { c: [0, 0.98, 0.3], rx: 0.35, ry: 0.33, ryd: 0.56, n: 2.2 },
    { c: [0, 0.98, 0.5], rx: 0.3, ry: 0.32, ryd: 0.55, n: 2.1 },
    { c: [0, 0.95, 0.64], rx: 0.25, ry: 0.28, ryd: 0.48 },
    { c: [0, 0.9, 0.72], rx: 0.18, ry: 0.22, ryd: 0.36, cap: 0.5 },
  ];
  const torsoPaint = (x, y, z) => coatPaint(
    0.6 * band(z, 0.2, 0.6) * band(y, 1.0, 1.28) + 0.35 * band(-z, 0.6, 0.95) * band(y, 1.05, 1.25),
    0.85 * (1 - band(y, 0.55, 0.78)) * (1 - 0.5 * band(Math.abs(x), 0.15, 0.3)),
  );
  S.add(loft(far ? torso.filter((_, i) => i % 2 === 0 || i === torso.length - 1) : torso, seg), B.body, torsoPaint);
  if (!far) {
    S.add(blob([0, 1.24, -0.9], [0.07, 0.05, 0.08], 8, 6), B.body, torsoPaint);                    // tailhead
    for (const sx of [-1, 1]) S.add(blob([sx * 0.24, 1.2, -0.56], [0.08, 0.05, 0.09], 8, 6), B.body, torsoPaint);   // hooks
  }
  // hump over the withers: a low bell sunk into the back, so it rises out of the topline rather
  // than sitting on it, leaning back a little at the top as a zebu hump does
  S.add(blob([0, 1.12, 0.44], [0.2, 0.26, 0.28], far ? 8 : 14, far ? 6 : 10, (v, u) => {
    const r = Math.hypot(u.x, u.z);
    if (u.y > 0) v.y *= 0.35 + 0.65 * Math.pow(Math.max(0, 1 - r * r), 0.7);
    v.z -= Math.max(0, u.y) * 0.1;
  }), B.hump, (x, y) => coatPaint(0.8 * band(y, 1.22, 1.38), 0));
  S.add(blob([0, 0.6, -0.55], [0.11, 0.09, 0.14], far ? 6 : 8, 6), B.udder, () => coatPaint(0, 0.6));
  // sheath of a bull, or the navel flap of a zebu cow: loose skin under the belly
  S.add(loft([
    { c: [0, 0.6, 0.06], rx: 0.07, ry: 0.03, ryd: 0.02 },
    { c: [0, 0.55, 0.0], rx: 0.065, ry: 0.04, ryd: 0.05 },
    { c: [0, 0.5, -0.12], rx: 0.055, ry: 0.04, ryd: 0.06 },
    { c: [0, 0.5, -0.24], rx: 0.04, ry: 0.03, ryd: 0.04, cap: 0.8 },
  ], far ? 5 : 8), B.sheath, () => coatPaint(0, 0.4));

  // neck: a deep base buried in the shoulders, so the top line runs on from the withers to the poll
  S.add(loft([
    { c: [0, 0.98, 0.38], rx: 0.27, ry: 0.32, ryd: 0.4 },
    { c: [0, 1.0, 0.6], rx: 0.235, ry: 0.28, ryd: 0.34 },
    { c: [0, 1.05, 0.78], rx: 0.19, ry: 0.22, ryd: 0.27 },
    { c: [0, 1.11, 0.94], rx: 0.155, ry: 0.17, ryd: 0.2 },
    { c: [0, 1.17, 1.06], rx: 0.13, ry: 0.13, ryd: 0.15 },
    { c: [0, 1.21, 1.13], rx: 0.12, ry: 0.11, ryd: 0.12, cap: 0.2 },
  ], seg), B.neck, (x, y) => coatPaint(0.7 * band(y, 1.05, 1.28), 0.5 * (1 - band(y, 0.8, 1.0))));
  // dewlap: a thin curtain of loose skin from the throat to the brisket, hanging below the neck
  S.add(loft([
    { c: [0, 1.0, 1.08], rx: 0.03, ry: 0.04, ryd: 0.02 },
    { c: [0, 0.93, 0.99], rx: 0.04, ry: 0.05, ryd: 0.08 },
    { c: [0, 0.84, 0.88], rx: 0.045, ry: 0.06, ryd: 0.13 },
    { c: [0, 0.74, 0.77], rx: 0.05, ry: 0.06, ryd: 0.14 },
    { c: [0, 0.64, 0.67], rx: 0.07, ry: 0.06, ryd: 0.09 },
    { c: [0, 0.56, 0.58], rx: 0.1, ry: 0.05, ryd: 0.03, cap: 0.3 },
  ], far ? 6 : 12), B.dewlap, () => coatPaint(0, 0.1));

  // head: a broad poll and forehead tapering to a wide, square muzzle, carried nose-down
  const head = [
    { c: [0, 1.3, 1.08], rx: 0.14, ry: 0.07, ryd: 0.13, n: 2.6, cap: 0.6 },
    { c: [0, 1.24, 1.15], rx: 0.165, ry: 0.1, ryd: 0.18, n: 2.5 },
    { c: [0, 1.15, 1.22], rx: 0.15, ry: 0.095, ryd: 0.17 },
    { c: [0, 1.06, 1.28], rx: 0.125, ry: 0.08, ryd: 0.13 },
    { c: [0, 0.98, 1.33], rx: 0.12, ry: 0.075, ryd: 0.1, n: 2.4 },
    { c: [0, 0.91, 1.37], rx: 0.13, ry: 0.075, ryd: 0.09, n: 2.8 },
    { c: [0, 0.87, 1.39], rx: 0.125, ry: 0.062, ryd: 0.07, n: 2.8, cap: 0.4 },
  ];
  S.add(loft(head, far ? 7 : 12), B.head, (x, y) => coatPaint(0.35 * band(y, 1.1, 1.26), 0, 0.85 * (1 - band(y, 0.92, 1.0))));
  if (!far) {
    for (const sx of [-1, 1]) {
      S.add(blob([sx * 0.15, 1.16, 1.22], [0.027, 0.025, 0.03], 7, 5), B.head, () => fixed(EYE));
      S.add(blob([sx * 0.055, 0.89, 1.445], [0.024, 0.02, 0.012], 6, 4), B.head, () => fixed(0x1a1412));     // nostrils
    }
  }

  // ears: a flat cupped leaf out to the side; bones droop and scale them per breed
  for (const [sx, bone] of [[1, B.earL], [-1, B.earR]]) {
    const o = sx > 0 ? C.ear : [-C.ear[0], C.ear[1], C.ear[2]];
    // a long, cupped leaf: its opening faces forward and a little down
    S.add(blade([[0, -0.045], [0.06, -0.07], [0.15, -0.072], [0.22, -0.045], [0.25, 0], [0.22, 0.04], [0.14, 0.064], [0.05, 0.052], [0, 0.04]], 0.024,
      (u, v, n) => [o[0] + sx * (u - 0.5 * u * u), o[1] - n + v * 0.25 - 0.9 * u * u, o[2] + v * 0.9 + u * 0.1]), bone, () => coatPaint(0.2, 0));
  }
  // horns, scaled to nothing on polled animals
  if (!far) for (const [sx, bone] of [[1, B.hornL], [-1, B.hornR]]) {
    const h = C.horn;
    S.add(loft([
      { c: [sx * h[0], h[1], h[2]], rx: 0.035, ry: 0.035 },
      { c: [sx * 0.15, h[1] + 0.03, h[2] - 0.01], rx: 0.028, ry: 0.028 },
      { c: [sx * 0.2, h[1] + 0.1, h[2] - 0.03], rx: 0.02, ry: 0.02 },
      { c: [sx * 0.21, h[1] + 0.17, h[2] - 0.06], rx: 0.01, ry: 0.01, cap: 1 },
    ], 6, { up: [0, 0, 1] }), bone, (x, y) => fixed(y > h[1] + 0.12 ? HORN_TIP : HORN));
  }

  // tail with a switch
  S.add(loft([{ c: C.tail[0], rx: 0.05, ry: 0.05 }, { c: [0, 1.15, -0.99], rx: 0.04, ry: 0.04 }, { c: C.tail[1], rx: 0.032, ry: 0.032 }], far ? 5 : 7, { up: [0, 0, 1] }), B.tail1, () => coatPaint(0, 0));
  S.add(loft([{ c: C.tail[1], rx: 0.03, ry: 0.03 }, { c: C.tail[2], rx: 0.024, ry: 0.024 }], far ? 5 : 7, { up: [0, 0, 1] }), B.tail2, () => coatPaint(0, 0));
  S.add(loft([{ c: C.tail[2], rx: 0.03, ry: 0.03 }, { c: [0, 0.44, -1.005], rx: 0.06, ry: 0.055 }, { c: [0, 0.28, -1.01], rx: 0.025, ry: 0.025, cap: 1 }], far ? 5 : 7, { up: [0, 0, 1] }), B.tail3, (x, y) => coatPaint(band(-y, -0.6, -0.48), 0));

  addLegs(S, sk, C, lseg, {
    foreUpper: [[0.95, 0.12, 0.15, 0.13], [0.78, 0.11, 0.13, 0.11], [0.63, 0.088, 0.095, 0.08], [0.5, 0.064, 0.066, 0.06], [0.42, 0.06, 0.062, 0.06]],
    hindUpper: [[1.08, -0.6, 0.16, 0.22, 0.22], [0.9, -0.62, 0.15, 0.2, 0.2], [0.74, -0.7, 0.11, 0.12, 0.13], [0.6, -0.79, 0.07, 0.07, 0.085], [0.5, -0.84, 0.058, 0.06, 0.068]],
    cannon: [0.06, 0.052, 0.052, 0.056],
    hoof: HOOF, hoofTop: 0.075, hoofR: [0.07, 0.085],
    legPaint: (x, y) => coatPaint(0.25 * (1 - band(y, 0.1, 0.4)), 0.5 * (1 - band(y, 0.3, 0.7))),
  });
  return S.build();
}

/**
 * Upper leg, cannon and foot on each corner. Fore upper rings: [y, rx, ry front, ry back] down the
 * leg at the shoulder's z; hind upper rings: [y, z, rx, ry front, ry back].
 */
function addLegs(S, sk, P, lseg, o) {
  const B = sk.index;
  for (const leg of LEG_NAMES) {
    const fore = leg[1] === 'F';
    const sx = leg[0] === 'L' ? 1 : -1;
    const L = fore ? P.fore : P.hind;
    const x = sx * L.x;
    const mid = fore ? L.knee : L.hock;
    const paint = o.legPaint;
    const upper = fore
      ? o.foreUpper.map(([y, rx, rf, rb], i) => ({ c: [x, y, lerp(L.top[1], mid[1], i / (o.foreUpper.length - 1))], rx, ry: rf, ryd: rb }))
      : o.hindUpper.map(([y, z, rx, rf, rb]) => ({ c: [x, y, z], rx, ry: rf, ryd: rb }));
    // the path runs downward, where the loft's "up" side faces forward (+z)
    S.add(loft(upper, lseg, { up: [0, 0, 1] }), B[`${leg}u`], paint);
    const [c0, c1, c2, c3] = o.cannon;
    S.add(loft([
      { c: [x, mid[0] + 0.03, mid[1]], rx: c0, ry: c0 },
      { c: [x, lerp(mid[0], L.fetlock[0], 0.4), lerp(mid[1], L.fetlock[1], 0.4)], rx: c1, ry: c1 * 1.1 },
      { c: [x, L.fetlock[0] + 0.03, L.fetlock[1]], rx: c2, ry: c2 * 1.1 },
      { c: [x, L.fetlock[0], L.fetlock[1]], rx: c3, ry: c3 * 1.15 },
    ], lseg, { up: [0, 0, 1] }), B[`${leg}l`], paint);
    const f = L.fetlock;
    const [hr, hd] = o.hoofR;
    S.add(loft([
      { c: [x, f[0] + 0.01, f[1]], rx: c3, ry: c3 * 1.1 },
      { c: [x, o.hoofTop + 0.005, f[1] + 0.02], rx: hr * 0.8, ry: hd * 0.8 },
      { c: [x, o.hoofTop - 0.005, f[1] + 0.025], rx: hr * 0.95, ry: hd },
      { c: [x, 0.012, f[1] + 0.04], rx: hr, ry: hd * 1.1, ryd: hd * 0.7, cap: 0.15 },
    ], lseg, { up: [0, 0, 1] }), B[`${leg}f`], (px, py) => (py < o.hoofTop ? fixed(o.hoof) : paint(px, py)));
  }
}

/* -------- breeds -------- */

/*
 * hump: bone scale of the hump (1 rises about 0.07 m over the withers, 0.67 is level with them);
 * navel: size of the navel flap on cows; dewlap:
 * scale of the dewlap; ear: [length scale, droop in radians]; horned: share of animals with horns;
 * lift: extra leg length in metres; scale: body size of a cow; coats: [base, dark, light, muzzle]
 * with [colour, strength] for dark and light.
 */
export const BREEDS = {
  droughtmaster: {
    hump: 0.85, dewlap: 1.0, ear: [0.95, 0.6], horned: 0.15, lift: 0.02, scale: 1, navel: 0.5,
    coats: [
      [0x8a4626, [0x5a2412, 0.45], [0xb5743f, 0.7], 0xd8c6b2],
      [0x9c5a30, [0x6e3218, 0.4], [0xc08850, 0.7], 0xd8c6b2],
      [0x6e2f18, [0x3f1a0d, 0.45], [0x9a5a34, 0.6], 0xcbb6a0],
    ],
  },
  brahman: {
    hump: 1.25, dewlap: 1.3, ear: [1.4, 1.3], horned: 0.45, lift: 0.12, scale: 0.95, navel: 1,
    coats: [
      [0xc4c2bb, [0x6a6b67, 0.35], [0xdedad2, 0.7], 0x1e1d20],
      [0xd7d3ca, [0x8a847d, 0.4], [0xe6e2da, 0.6], 0x1e1d20],
      [0x8a3b1f, [0x4e1e10, 0.5], [0xa85a35, 0.4], 0x2a201c],
    ],
  },
  santa: {
    hump: 0.7, dewlap: 1.05, ear: [0.95, 0.35], horned: 0.1, lift: 0.0, scale: 1.03, navel: 0.5,
    coats: [
      [0x7a2e14, [0x5a2010, 0.3], [0x8f3c1e, 0.35], 0xa8664a],
      [0x873618, [0x5e2412, 0.3], [0x9a4422, 0.35], 0xb07258],
    ],
  },
  brangus: {
    hump: 0.7, dewlap: 0.75, ear: [0.8, 0.25], horned: 0, lift: -0.03, scale: 0.98, navel: 0.3,
    coats: [
      [0x1c1c21, [0x0d0d10, 0.4], [0x2c2b30, 0.3], 0x141416],
      [0x1a1a1f, [0x0d0d10, 0.4], [0x2a2a2e, 0.3], 0x141416],
      [0x5e2414, [0x3c160c, 0.4], [0x6e2e1a, 0.3], 0x3a2620],
    ],
  },
};

/* ================================ kinds and posing ================================ */

let geoms = null;
function geometries() {
  if (!geoms) geoms = { cattle: [cattleGeometry(false), cattleGeometry(true)] };
  return geoms;
}

const _r = new THREE.Matrix4(), _sc = new THREE.Matrix4();

/** Root transform: on the ground at (px, py, pz), turned to `heading`, pitched to the slope, at `scale`. */
function placeRoot(root, it) {
  root.makeTranslation(it.px, it.py, it.pz);
  root.multiply(_r.makeRotationY(it.heading));
  if (it.pitch) root.multiply(_r.makeRotationX(it.pitch));
  root.multiply(_sc.makeScale(it.scale, it.scale, it.scale));
}

/** One leg's swing, fold and foot from a gait. `hind` legs fold the other way at the hock. */
function poseLeg(pose, leg, s, gait, amp, lift, hind, reach) {
  const u = pose[`${leg}u`], l = pose[`${leg}l`], f = pose[`${leg}f`];
  u.rx = s.a;
  // on the ground the leg reaches a little further at each end of the stride, so the hoof stays
  // down instead of lifting as a rigid leg would: `reach` is the hip-to-hoof vector [down, forward]
  const stretch = reach[0] / (reach[0] * Math.cos(s.a) + reach[1] * Math.sin(s.a));
  u.sy = 1 + (clamp(stretch, 0.92, 1.12) - 1) * (1 - s.k);
  if (hind) { l.rx = -s.k * lift * 0.7; f.rx = s.k * lift * 0.6 - s.a * 0.4 * (1 - s.k); }
  else { l.rx = s.k * lift; f.rx = s.k * lift * 0.5 - s.a * (1 - s.k); }
}

/**
 * Pose a walking, trotting, cantering or galloping quadruped. Each leg sweeps back through the
 * stance at the angle that carries the body one stride per cycle, so the feet do not slide:
 * sin(amp) = stride * duty / (2 * leg length), up to 0.5 rad; a faster gait covers the rest in the
 * air. `legs` is [fore, hind], each the hip-to-hoof vector [down, forward] in metres at scale 1.
 */
function poseGait(it, pose, cfg, legs) {
  const v = it.speed / it.scale;
  const gait = gaitFor(cfg, v);
  const G = GAITS[gait];
  const moving = band(v, 0.02, 0.1);
  const stride = strideAt(cfg, v);
  const lift = cfg.lift[gait] * moving;
  const cyc = it.cyc;
  for (let i = 0; i < 4; i++) {
    const L = legs[i > 1 ? 1 : 0];
    // swing the leg through no more than about 18 degrees each way at the walk and 25 faster; a longer stride is
    // taken by the body travelling while the foot is in the air
    const amp = Math.min(gait === 'walk' ? 0.32 : 0.45, Math.asin(Math.min(0.9, (stride * G.duty) / (2 * L[0])))) * moving;
    const s = legSwing(cyc + G.offs[i], G.duty, amp);
    poseLeg(pose, LEG_NAMES[i], s, gait, amp, lift, i > 1, L);
  }
  const body = pose.body;
  const two = Math.sin(cyc * Math.PI * 4);
  if (gait === 'walk') { body.oy = -0.012 * moving * two; body.rz = 0.025 * moving * Math.sin(cyc * Math.PI * 2); body.rx = 0; }
  else if (gait === 'trot') { body.oy = 0.03 * two; body.rz = 0; body.rx = 0; }
  else {
    // canter and gallop rock the body on each stride: nose up as the fore feet leave the ground
    const rock = Math.sin(cyc * Math.PI * 2 + 0.6);
    body.rx = (gait === 'gallop' ? 0.06 : 0.08) * rock;
    body.oy = (gait === 'gallop' ? 0.08 : 0.06) * Math.max(0, Math.sin(cyc * Math.PI * 2 - 0.3));
    body.rz = 0;
  }
  return { gait, moving, two, cyc };
}

const gaitFor = (cfg, v) => (v < cfg.trotAt ? 'walk' : v < cfg.canterAt ? 'trot' : v < cfg.gallopAt ? 'canter' : 'gallop');

/** Stride length in metres at scale 1 for a speed (also at scale 1). Slow steps are short ones. */
function strideAt(cfg, v) {
  const L = cfg.stride;
  const g = gaitFor(cfg, v);
  if (g === 'walk') return clamp(v * 1.6, L.walk * 0.4, L.walk);
  if (g === 'gallop') return lerp(L.gallop, L.gallop * 1.2, clamp((v - cfg.gallopAt) / 6, 0, 1));
  return L[g];
}

/** Ear flick and tail swish: the tail switches at flies in bursts, the ears flick now and then. */
function earsAndTail(it, pose, t, drop, earLen, ear) {
  const p = it.tailPhase;
  const burst = Math.max(0, Math.sin(t * 0.45 + p * 3) - 0.55) * 2.2;
  const swish = Math.sin(t * 6.5 + p) * burst;
  pose.tail1.rz = swish * 0.3;
  pose.tail2.rz = swish * 0.35 + Math.sin(t * 6.5 + p - 0.9) * burst * 0.2;
  const flickL = Math.min(1, Math.max(0, Math.sin(t * 0.37 + p * 5) - 0.93) * 12);
  const flickR = Math.min(1, Math.max(0, Math.sin(t * 0.31 + p * 7 + 1) - 0.93) * 12);
  pose.earL.rz = -drop + Math.sin(t * 14) * 0.18 * flickL * ear;
  pose.earR.rz = drop - Math.sin(t * 14 + 1) * 0.18 * flickR * ear;
  pose.earL.ry = 0.2 * flickL;
  pose.earR.ry = -0.2 * flickR;
  pose.earL.sx = pose.earR.sx = earLen;
  pose.earL.sy = pose.earR.sy = pose.earL.sz = pose.earR.sz = 0.5 + earLen * 0.5;
}

const CATTLE_GAIT = {
  trotAt: 1.7, canterAt: 3.2, gallopAt: 7,
  stride: { walk: 1.1, trot: 2.0, canter: 2.8, gallop: 4.2 },
  lift: { walk: 0.9, trot: 1.2, canter: 1.3, gallop: 1.4 },
};
/** Hip-to-hoof vectors [down, forward] for the fore and hind legs of a rig, with the legs lengthened by `lift`. */
export const legReach = (P, lift = 0) => [[P.fore.top[0] + lift, P.fore.fetlock[1] - P.fore.top[1]], [P.hind.top[0] + lift, P.hind.fetlock[1] - P.hind.top[1]]];

/** Gait settings by kind; other kinds register theirs here. */
export const KIND_GAITS = { cattle: CATTLE_GAIT };

/** Stride length in metres for a kind at a speed in m/s and a body scale. */
export function strideLength(kind, v, scale = 1) {
  return strideAt(KIND_GAITS[kind], v / scale) * scale;
}

/*
 * Neck angle that puts the muzzle on the grass, for a head bent `phi` below the neck: solved in the
 * side view from the bind pose (neck pivot, poll, muzzle), with the body raised by `lift`.
 */
const MUZZLE = [0, 0.84, 1.42];
const NECK_TO_POLL = Math.hypot(C.head[1] - C.neck[1], C.head[2] - C.neck[2]);
const NECK_A = Math.atan2(C.head[1] - C.neck[1], C.head[2] - C.neck[2]);
const POLL_TO_MUZZLE = Math.hypot(MUZZLE[1] - C.head[1], MUZZLE[2] - C.head[2]);
const HEAD_A = Math.atan2(MUZZLE[1] - C.head[1], MUZZLE[2] - C.head[2]);
export function grazeNeck(phi, lift, ground = 0.06) {
  const y0 = C.neck[1] + lift;
  const muzzleY = (th) => y0 + NECK_TO_POLL * Math.sin(NECK_A - th) + POLL_TO_MUZZLE * Math.sin(HEAD_A - th - phi);
  let lo = 0, hi = 1.6;
  if (muzzleY(hi) > ground) return hi;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (muzzleY(m) > ground) lo = m; else hi = m; }
  return hi;
}

function poseCattle(it, pose, root, t) {
  resetPose(pose);
  const br = it.breed;
  const lift = br.lift * (it.bull ? 1.05 : 1);
  const lie = smooth01(it.rest || 0);
  const g = poseGait(it, pose, CATTLE_GAIT, legReach(C, lift));
  // longer legs for Brahman: stretch the legs and raise the body to match
  for (const leg of LEG_NAMES) {
    const top = (leg[1] === 'F' ? C.fore.top[0] : C.hind.top[0]);
    pose[`${leg}u`].sy *= (top + lift) / top;
  }
  pose.body.oy += lift;
  // the hump: the bone scales it about a pivot below the topline, so 0.67 just fills the withers
  const hump = 0.67 + (br.hump - 0.67) * it.humpK;
  pose.hump.sy = hump;
  pose.hump.sz = 0.55 + 0.45 * hump;
  pose.hump.sx = 0.7 + 0.3 * hump;
  pose.dewlap.sy = pose.dewlap.sz = br.dewlap * (it.bull ? 1.15 : 1);
  pose.udder.sx = pose.udder.sy = pose.udder.sz = it.bull || it.calf ? 0.001 : 1;
  const sheath = it.calf ? 0.001 : it.bull ? 1.1 : 0.45 * br.navel + 0.001;
  pose.sheath.sx = pose.sheath.sy = pose.sheath.sz = sheath;
  const horns = it.horned ? 1 : 0.001;
  pose.hornL.sx = pose.hornL.sy = pose.hornL.sz = pose.hornR.sx = pose.hornR.sy = pose.hornR.sz = horns;
  // head carriage: down to the grass when grazing, level and nodding when walking
  const reach = grazeNeck(it.headPitch, lift + (it.calf ? 0.06 : 0));
  pose.neck.rx = lerp(it.neckPitch, reach, it.graze || 0);
  pose.head.rx = it.headPitch;
  pose.head.ry = it.headYaw;
  pose.neck.ry = it.headYaw * 0.4;
  pose.dewlap.rx = -it.neckPitch * 0.25;
  if (g.moving > 0.1) pose.neck.rx += 0.05 * g.two * g.moving;
  earsAndTail(it, pose, t, br.ear[1], br.ear[0], 1);
  // a calf has a bigger head and longer legs for its size
  if (it.calf) {
    pose.head.sx = pose.head.sy = pose.head.sz = 1.3;
    for (const leg of LEG_NAMES) pose[`${leg}u`].sy *= 1.12;
    pose.body.oy += 0.08;
    pose.body.sz = 0.88;
    pose.neck.rx -= 0.15;
  }
  if (it.bull) { pose.neck.sx = 1.18; pose.neck.sy = 1.12; }
  if (lie > 0) restCattle(pose, lie, it, lift);
  placeRoot(root, it);
}

/**
 * Lying on the brisket with the fore legs folded under, one hind leg tucked and the other out to
 * the side. Lying down and getting up both pass through a nose-down stage, so the pitch peaks half
 * way: fore knees first on the way down, hind end first on the way up.
 */
function restCattle(pose, k, it, lift) {
  // the fore end leads on the way down and follows on the way up: as k falls, `back` reaches 0 first
  const front = smooth01(k * 1.6), back = smooth01(k * 1.6 - 0.6);
  const drop = 0.37 + lift;                 // the belly settles on the ground
  const dF = front * drop, dB = back * drop;
  const body = pose.body;
  body.oy = lerp(body.oy, lift, Math.max(front, back)) - (dF + dB) / 2;
  body.rx = lerp(body.rx, 0, Math.max(front, back)) + (dF - dB) / 1.1;    // nose down while kneeling
  body.rz = 0.06 * back * it.side;
  // fore legs: knees to the ground, cannons folded back under the brisket
  for (const leg of ['LF', 'RF']) {
    pose[`${leg}u`].rx = lerp(pose[`${leg}u`].rx, 0.05 - body.rx, front);
    pose[`${leg}l`].rx = lerp(pose[`${leg}l`].rx, 1.62, front);
    pose[`${leg}f`].rx = lerp(pose[`${leg}f`].rx, 0.35, front);
    pose[`${leg}u`].sy = lerp(pose[`${leg}u`].sy, 1, front);
  }
  // hind legs stay planted while the front kneels, then fold: hock back on the ground, cannon
  // forward under the belly; the upper one lies a little out to the side
  const tuck = it.side > 0 ? 'RH' : 'LH', out = it.side > 0 ? 'LH' : 'RH';
  for (const [leg, splay] of [[tuck, -0.1], [out, 0.12]]) {
    pose[`${leg}u`].rx = lerp(pose[`${leg}u`].rx - body.rx, 0.2, back);
    pose[`${leg}l`].rx = lerp(pose[`${leg}l`].rx, -1.62, back);
    pose[`${leg}f`].rx = lerp(pose[`${leg}f`].rx, -0.1, back);
    pose[`${leg}u`].rz = splay * it.side * back;
    pose[`${leg}u`].sy = lerp(pose[`${leg}u`].sy, 1.12, back);
  }
  // tail laid out behind on the ground; head up, chewing the cud
  pose.tail1.rx = 0.1 * back;
  pose.tail1.rz += 0.35 * it.side * back;
  pose.tail2.rx = 0.15 * back;
  pose.tail3.rx = 1.3 * back;
  pose.neck.rx = lerp(pose.neck.rx, -0.1, k);
  pose.head.rx = lerp(pose.head.rx, 0.15, k);
}

/** The instanced cattle kind. `clock` gives the time for ear and tail motion. */
export function buildCattle(rows, clock) {
  const g = geometries();
  const cattle = new SkinnedKind({
    name: 'Cattle', skeleton: CATTLE_SKELETON, near: g.cattle[0], far: g.cattle[1], rows, nearDistance: 70, reach: 2.6,
    poser: (it, pose, root) => poseCattle(it, pose, root, clock.t),
  });
  return cattle;
}

/** Coat for one animal of a breed, picked by `pick` in 0..1. */
export function cattleCoat(breed, pick) {
  const c = breed.coats[Math.min(breed.coats.length - 1, Math.floor(pick * breed.coats.length))];
  return setCoat(null, c[0], c[1], c[2], c[3]);
}

export { geometries as cattleGeometries, poseCattle, quadBones, addLegs, poseGait, earsAndTail, placeRoot, coatPaint, fixed, LEG_NAMES, EYE, C as CATTLE_PIVOTS };
