import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, loft, blade, setCoat, band, lerp, resetPose } from './skin.js';
import { fixed } from './cattle.js';

/*
 * Birds of the western Queensland country, drawn as one instanced kind per body plan so a whole
 * flock is a single draw call. Sizes are body length and wingspan in metres:
 *
 *   budgerigar           0.18, 0.30   green, yellow face; flocks of tens to hundreds, fast and twisting
 *   cockatiel            0.32, 0.50   grey, white wing patch, yellow face and crest, orange cheek
 *   Bourke's parrot      0.19, 0.30   brown above, rosy pink belly, blue on the wings; dusk and dawn
 *   galah                0.35, 0.70   pink below, grey above; noisy flocks of tens
 *   sulphur-crested
 *     cockatoo           0.48, 1.00   white, yellow crest and wash under the wings
 *   red-tailed black
 *     cockatoo           0.60, 1.10   black, males with a red tail band; slow, deep, rowing beats
 *   black kite           0.55, 1.40   brown, forked tail; soaring on thermals by day
 *   brolga               1.10, 2.20   grey crane, red head; walks in pairs, flies with neck out
 *
 * A bird is a body loft, a head, a tail fan and two wings of two segments each. Parrots and
 * cockatoos share one shape scaled by species; the kite and the brolga have their own.
 * Local +Z is forward, +X the left wing, origin at the body's centre.
 */

// masks 1 to 4, then the fixed paint slot (unused here), then masks 5 and 6
const paint = (m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0, m6 = 0) => [m1, m2, m3, m4, 0, 0, m5, m6];

const BIRD_BONES = [
  { name: 'body', parent: null, pivot: [0, 0, 0] },
  { name: 'head', parent: 'body', pivot: [0, 0.03, 0.3] },
  { name: 'tail', parent: 'body', pivot: [0, 0, -0.3] },
  { name: 'wingL', parent: 'body', pivot: [0.06, 0.03, 0.05] },
  { name: 'wingR', parent: 'body', pivot: [-0.06, 0.03, 0.05] },
  { name: 'tipL', parent: 'wingL', pivot: [0.45, 0.03, 0.0] },
  { name: 'tipR', parent: 'wingR', pivot: [-0.45, 0.03, 0.0] },
  { name: 'legs', parent: 'body', pivot: [0, -0.06, 0.02] },
];
export const BIRD_SKELETON = new Skeleton(BIRD_BONES);

/*
 * Shape at unit length (beak to tail tip about 1). Body plan parameters:
 *   span: half wingspan; chord: wing width at the root; tail: tail length; neck: head distance
 *   fork: tail fork depth (kite); crest: crest height (cockatoos, cockatiel); legs: trailing legs (brolga)
 * Masks: 1 head and face, 2 underparts, 3 flight feathers, 4 tail, 5 crest or cheek, 6 patch on the inner wing.
 */
function birdGeometry(o, far) {
  const B = BIRD_SKELETON.index;
  const S = new PartSet();
  const seg = far ? 5 : 9;
  const under = (x, y) => paint(0, 1 - band(y, -0.02, 0.03));
  S.add(loft([
    { c: [0, 0, -0.26], rx: 0.03, ry: 0.025, cap: 0.6 },
    { c: [0, 0.0, -0.12], rx: 0.065 * o.girth, ry: 0.065 * o.girth },
    { c: [0, 0.01, 0.06], rx: 0.08 * o.girth, ry: 0.085 * o.girth },
    { c: [0, 0.02, 0.2], rx: 0.06 * o.girth, ry: 0.065 * o.girth },
  ], seg, { up: [0, 1, 0] }), B.body, under);
  // head and neck, then a short hooked beak (or a long one for the crane)
  const hz = 0.2 + o.neck;
  S.add(loft([
    { c: [0, 0.02, 0.18], rx: 0.045 * o.girth, ry: 0.05 * o.girth },
    { c: [0, 0.035, hz - 0.07 * o.head], rx: 0.045 * o.head, ry: 0.05 * o.head },
    { c: [0, 0.04, hz], rx: 0.05 * o.head, ry: 0.055 * o.head },
    { c: [0, 0.045, hz + 0.06 * o.head], rx: 0.04 * o.head, ry: 0.045 * o.head, cap: 0.4 },
  ], seg, { up: [0, 1, 0] }), B.head, (x, y, z) => paint(band(z, hz - 0.05 * o.head, hz), 0, 0, 0, o.cheek ? band(z, hz - 0.02, hz + 0.02) * band(Math.abs(x), 0.02, 0.04) : 0));
  S.add(loft([
    { c: [0, 0.035, hz + 0.05 * o.head], rx: 0.018 * o.head, ry: 0.022 * o.head },
    { c: [0, 0.02, hz + 0.05 * o.head + o.beak], rx: 0.004, ry: 0.006, cap: 1 },
  ], 5), B.head, () => fixed(o.beakColour));
  if (o.crest && !far) S.add(blade([[-0.012, 0], [-0.006, 0.6], [0, 1], [0.006, 0.6], [0.012, 0]], 0.004,
    (u, v, n) => [u, 0.07 * o.head + v * o.crest, hz - 0.01 - v * o.crest * 0.5 + n]), B.head, () => paint(0, 0, 0, 0, 1));
  // tail: a flat fan, forked for the kite
  S.add(blade([[-0.05, 0], [-0.07 * o.tailSpread, -o.tail], [0, -o.tail + o.fork], [0.07 * o.tailSpread, -o.tail], [0.05, 0]], 0.008,
    (u, v, n) => [u, n, -0.24 + v]), B.tail, () => paint(0, 0, 0, 1));
  // wings: inner and outer panels, swept back a little, thinner at the tip
  for (const [sx, w, tp] of [[1, B.wingL, B.tipL], [-1, B.wingR, B.tipR]]) {
    const c = o.chord, inner = o.span * 0.45, outer = o.span - inner;
    S.add(blade([[0, 0.06], [inner, 0.05], [inner, -c * 0.85], [0, -c]], 0.01,
      (u, v, n) => [sx * (0.06 + u), 0.03 + n, 0.05 + v]), w, (x) => paint(0, 0, 0, 0, 0, band(Math.abs(x), 0.14, 0.2) * (1 - band(Math.abs(x), 0.32, 0.38))));
    S.add(blade([[0, 0.05], [outer * 0.7, 0.02 - o.sweep * 0.5], [outer, -o.sweep], [outer * 0.8, -c * 0.5 - o.sweep], [0, -c * 0.85]], 0.008,
      (u, v, n) => [sx * (0.06 + inner + u), 0.03 + n, 0.05 + v]), tp, () => paint(0, 0, 1));
  }
  if (o.legs) for (const sx of [-1, 1]) {
    // legs trail straight back in flight; standing, the legs bone swings them down under the body
    S.add(loft([{ c: [sx * 0.03, -0.06, 0.02], rx: 0.012, ry: 0.012 }, { c: [sx * 0.03, -0.06, 0.02 - o.legs], rx: 0.008, ry: 0.008, cap: 1 }], far ? 3 : 5, { up: [0, 1, 0] }), B.legs, () => fixed(0x3a3632));
  }
  return S.build();
}

const SHAPES = {
  parrot: { girth: 1, head: 1.1, neck: 0.06, beak: 0.04, beakColour: 0x8a8a80, crest: 0, tail: 0.32, tailSpread: 0.6, fork: 0, span: 0.85, chord: 0.2, sweep: 0.12, legs: 0 },
  cockatoo: { cheek: 1, girth: 1.1, head: 1.25, neck: 0.06, beak: 0.05, beakColour: 0x3a3634, crest: 0.12, tail: 0.3, tailSpread: 0.9, fork: 0, span: 0.95, chord: 0.32, sweep: 0.05, legs: 0 },
  kite: { girth: 0.9, head: 0.95, neck: 0.04, beak: 0.04, beakColour: 0x2a2624, crest: 0, tail: 0.42, tailSpread: 1.2, fork: 0.045, span: 1.25, chord: 0.3, sweep: 0.05, legs: 0 },
  crane: { cheek: 0, girth: 0.75, head: 0.7, neck: 0.42, beak: 0.12, beakColour: 0x4a4640, crest: 0, tail: 0.14, tailSpread: 0.8, fork: 0, span: 1.0, chord: 0.24, sweep: 0.04, legs: 0.55 },
};

/*
 * Species: shape, body length in metres, coat (base, head, underparts, flight feathers, tail,
 * crest/cheek), wing beats a second, how much of the time it glides between beats, and flock size.
 * Colours are from field guide plates and photographs of wild birds.
 */
export const SPECIES = {
  budgerigar: { shape: 'parrot', length: 0.18, coat: [0x5aa83a, [0xe8d84a, 1], [0x7ac04a, 1], [0x2a3a22, 0.8], [0x2a5a7a, 1], [0xe8d84a, 0]], beat: 12, glide: 0.05 },
  cockatiel: { shape: 'cockatoo', length: 0.32, coat: [0x8a8a86, [0xe8d460, 1], [0x9a9a96, 1], [0x6a6a66, 0.6], [0x6a6a66, 1], [0xe08a3a, 1], [0xf4f2ec, 1]], beat: 7, glide: 0.1 },
  bourkes: { shape: 'parrot', length: 0.19, coat: [0x8a6a4a, [0x8a7060, 1], [0xe08aa0, 1], [0x5a6ab0, 0.8], [0x6a5a4a, 1], [0x5a6ab0, 0]], beat: 11, glide: 0.05 },
  galah: { shape: 'cockatoo', length: 0.35, coat: [0x9a9ea2, [0xe7a3b4, 1], [0xd8607a, 1], [0x8a8e92, 0.7], [0x8a8e92, 1], [0xf2c8d0, 1]], beat: 5, glide: 0.25 },
  sulphur: { shape: 'cockatoo', length: 0.48, coat: [0xf2f0ea, [0xf4f2ea, 1], [0xeee8cc, 1], [0xeee6c4, 0.6], [0xece6cc, 1], [0xf2c820, 1]], beat: 4, glide: 0.3 },
  blackCockatoo: { shape: 'cockatoo', length: 0.6, coat: [0x1a1818, [0x1e1c1c, 1], [0x1a1818, 1], [0x141212, 1], [0xa8281c, 0.6], [0x1a1818, 1]], beat: 2.6, glide: 0.1 },
  kite: { shape: 'kite', length: 0.55, coat: [0x5a4232, [0x8a7258, 1], [0x6a5040, 1], [0x2a201a, 1], [0x5a4434, 1], [0, 0]], beat: 2.5, glide: 0.92 },
  brolga: { shape: 'crane', length: 1.1, coat: [0x9aa0a6, [0xc0302a, 1], [0xa4aab0, 1], [0x4a4e52, 1], [0x8a9096, 1], [0, 0]], beat: 2.2, glide: 0.35 },
};
export const birdCoat = (sp) => setCoat(null, sp.coat[0], ...sp.coat.slice(1));


/**
 * Pose a bird in flight. `it.flap` counts wing beats; `it.glide` holds the wings out between beats
 * (0 flapping all the time, 1 soaring); `it.bank` rolls into turns; `it.perch` folds the wings.
 */
function poseBird(it, pose, root) {
  resetPose(pose);
  const P = pose;
  const ph = it.flap - Math.floor(it.flap);
  const flapping = it.perch ? 0 : 1 - it.glideNow;
  // a beat: the downstroke is longer than the upstroke; the hand lags the arm
  const down = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;
  const arm = lerp(0.12, lerp(0.8, -0.8, down), flapping) - (it.dihedral || 0);
  const hand = lerp(0.05, lerp(0.45, -0.25, ph < 0.6 ? ph / 0.6 : 1 - (ph - 0.6) / 0.4), flapping);
  P.wingL.rz = arm; P.wingR.rz = -arm;
  P.tipL.rz = hand; P.tipR.rz = -hand;
  P.legs.rx = it.perch ? -Math.PI / 2 + 0.05 : 0;
  if (it.perch) { P.wingL.ry = P.wingR.ry = 0; P.wingL.rz = -1.3; P.wingR.rz = 1.3; P.tipL.rz = -1.4; P.tipR.rz = 1.4; P.wingL.sx = P.wingR.sx = 0.55; }
  P.body.rz = it.bank || 0;
  P.body.rx = (it.climb || 0) - 0.05 * flapping * Math.sin(ph * Math.PI * 2);
  P.body.oy = 0.02 * flapping * Math.sin(ph * Math.PI * 2 + 1);
  P.tail.rx = -0.1 * (it.climb || 0);
  // standing: cranes carry the neck upright, other birds sit with the head a little raised
  P.head.rx = it.perch ? (it.uprightNeck ? -1.15 + 0.9 * (it.feed || 0) : -0.2) : 0.05;
  root.makeTranslation(it.px, it.py, it.pz).multiply(_r.makeRotationY(it.heading)).multiply(_s.makeScale(it.scale, it.scale, it.scale));
}
const _r = new THREE.Matrix4(), _s = new THREE.Matrix4();

const geomCache = {};
function shapeGeometry(name, extra = {}) {
  const key = name + JSON.stringify(extra);
  if (!geomCache[key]) { const o = { ...SHAPES[name], ...extra }; geomCache[key] = [birdGeometry(o, false), birdGeometry(o, true)]; }
  return geomCache[key];
}

/**
 * One instanced kind per body plan. Small birds never cast a sun shadow; their size makes it a
 * speck, and leaving them out keeps the shadow pass cheap.
 */
export function buildBirdKind(shape, rows, { castShadow = false, nearDistance = 40, extra = {} } = {}) {
  const [near, far] = shapeGeometry(shape, extra);
  return new SkinnedKind({ name: `Birds ${shape}`, skeleton: BIRD_SKELETON, near, far, rows, nearDistance, castShadow, reach: 1.4, roughness: 0.9, poser: poseBird });
}
