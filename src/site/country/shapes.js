/*
 * Shapes for the country, built in code. Each returns a BufferGeometry with a `color` attribute
 * (linear RGB) so one plant mixes bark and leaf in a single draw, and instance colour can tint it.
 * Every shape is made from a seed, so the few variants of each kind are not copies of each other.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../terrain.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// Low detail for the far copies of each plant: fewer sides on limbs, plainer leaf clumps.
let LOW = false;
/** Build a shape in its simple distant version. */
export function lowDetail(fn) {
  const was = LOW;
  LOW = true;
  try { return fn(); } finally { LOW = was; }
}

/** Paint every vertex of a geometry one colour (sRGB hex), with optional per-vertex jitter. */
function paint(g, hex, jitter = 0, rnd = null) {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = jitter && rnd ? 1 + (rnd() - 0.5) * jitter : 1;
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Position only and indexed, so a shape can be pushed about without its faces coming apart. */
function prep(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  return g.index ? g : mergeVertices(g, 1e-5);
}

/** Keep position, normal and colour only, and give every shape an index, so any mix of shapes merges. */
function clean(g, keepUv = false) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const keep = keepUv ? ['position', 'normal', 'color', 'uv'] : ['position', 'normal', 'color'];
  for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  if (!g.index) {
    const n = g.attributes.position.count;
    const ix = new Uint32Array(n);
    for (let i = 0; i < n; i++) ix[i] = i;
    g.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  return g;
}

function merge(parts) {
  const g = mergeGeometries(parts.map((p) => clean(p, false)), false);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

function mergeLeaf(parts) {
  const g = mergeGeometries(parts.map((p) => clean(p, true)), false);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** A tapered limb from a to b, radii ra and rb. */
function limb(a, b, ra, rb, hex, segs = 5) {
  const len = a.distanceTo(b);
  const g = prep(new THREE.CylinderGeometry(rb, ra, len, LOW ? Math.min(segs, 3) : segs, 1, true));
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(UP, _v.subVectors(b, a).normalize());
  g.applyMatrix4(_m.compose(a, _q, _s.set(1, 1, 1)));
  g.computeVertexNormals();
  return paint(g, hex);
}

/** A lumpy leaf clump: an icosahedron with its vertices pushed in and out. */
function clump(c, rx, ry, rz, hex, rnd, detail = 1) {
  const g = prep(new THREE.IcosahedronGeometry(1, LOW ? 0 : detail));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const k = 0.72 + rnd() * 0.5;
    p.setXYZ(i, _v.x * rx * k, _v.y * ry * k, _v.z * rz * k);
  }
  g.translate(c.x, c.y, c.z);
  g.computeVertexNormals();
  return paint(g, hex, 0.22, rnd);
}

/**
 * Crown lobe of crossed, tilted leaf-cluster cards with spherical outward normals from `c`.
 * Each quad emits both windings so FrontSide rendering keeps the outward normal unflipped on
 * both sides, avoiding hard lighting seams between intersecting cards.
 * `cells` lists 2x2 atlas quadrant indices (0..3) to sample from the procedural leaf-card texture.
 */
const _eCard = new THREE.Euler();
const _pCard = new THREE.Vector3();
const _nCard = new THREE.Vector3();
const _colCard = new THREE.Color();
function leafCluster(c, rx, ry, rz, hex, rnd, { cells = [0, 1], cards = 4 } = {}) {
  const nCards = LOW ? Math.max(2, Math.ceil(cards * 0.55)) : cards;
  const pos = [];
  const nrm = [];
  const uvs = [];
  const col = [];
  const ix = [];
  _colCard.set(hex);

  // Local quad corners (unit width & height centered at origin)
  const corners = [
    [-0.5, -0.5, 0],
    [0.5, -0.5, 0],
    [0.5, 0.5, 0],
    [-0.5, 0.5, 0],
  ];

  const baseYaw = rnd() * Math.PI * 2;
  for (let k = 0; k < nCards; k++) {
    const yaw = baseYaw + (k / nCards) * Math.PI + (rnd() - 0.5) * 0.45;
    // Mix upright drooping cards with tilted/angled crown-top cards so elevated views look full
    const isCap = k === nCards - 1 && nCards >= 3;
    const pitch = isCap ? (0.65 + rnd() * 0.45) * (rnd() < 0.5 ? 1 : -1) : (rnd() - 0.5) * 0.65;
    const roll = (rnd() - 0.5) * 0.45;
    _eCard.set(pitch, yaw, roll, 'YXZ');
    _q.setFromEuler(_eCard);

    const spread = 0.22;
    const ox = (rnd() - 0.5) * rx * spread;
    const oy = (rnd() - 0.5) * ry * spread;
    const oz = (rnd() - 0.5) * rz * spread;
    const w = rx * (1.85 + rnd() * 0.45);
    const h = ry * (1.85 + rnd() * 0.45);

    const cell = cells[Math.floor(rnd() * cells.length)];
    const u0 = (cell & 1) ? 0.51 : 0.01;
    const u1 = (cell & 1) ? 0.99 : 0.49;
    const v0 = (cell & 2) ? 0.01 : 0.51;
    const v1 = (cell & 2) ? 0.49 : 0.99;
    const flipU = rnd() < 0.5;
    const ua = flipU ? u1 : u0;
    const ub = flipU ? u0 : u1;
    const cardUvs = [[ua, v0], [ub, v0], [ub, v1], [ua, v1]];

    const cardJitter = 0.9 + rnd() * 0.2;
    const vBase = pos.length / 3;
    for (let j = 0; j < 4; j++) {
      _pCard.set(corners[j][0] * w, corners[j][1] * h, 0).applyQuaternion(_q);
      _pCard.x += c.x + ox;
      _pCard.y += c.y + oy;
      _pCard.z += c.z + oz;
      pos.push(_pCard.x, _pCard.y, _pCard.z);

      // Spherical outward normal from the lobe centre, blended slightly upward for sky bounce
      _nCard.set(
        (_pCard.x - c.x) / Math.max(rx, 0.01),
        (_pCard.y - c.y) / Math.max(ry, 0.01) + 0.28,
        (_pCard.z - c.z) / Math.max(rz, 0.01),
      ).normalize();
      nrm.push(_nCard.x, _nCard.y, _nCard.z);

      uvs.push(cardUvs[j][0], cardUvs[j][1]);

      // Subtle canopy AO: underside vertices slightly darker than sunlit top vertices
      const yFrac = THREE.MathUtils.clamp((_pCard.y - (c.y - ry)) / Math.max(ry * 2, 0.01), 0, 1);
      const shade = cardJitter * (0.76 + 0.3 * yFrac);
      col.push(_colCard.r * shade, _colCard.g * shade, _colCard.b * shade);
    }
    // Emit both windings so FrontSide renders both sides with the same spherical outward normal
    ix.push(
      vBase, vBase + 1, vBase + 2,
      vBase, vBase + 2, vBase + 3,
      vBase, vBase + 2, vBase + 1,
      vBase, vBase + 3, vBase + 2,
    );
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(ix);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Trees. Unit height 1 m, scaled per instance.                       */
/* ------------------------------------------------------------------ */

/**
 * Eucalypt: trunk with a lean and a fork, open clumped crown held high.
 * Returns { wood, leaf } so trunks/limbs stay opaque and foliage uses alpha-tested leaf cards.
 * bark: trunk colour, upper: upper limb colour (smooth gums are white above a rough base),
 * leaf: crown colour, open: 0 dense to 1 sparse.
 */
export function eucalypt(seed, { bark, upper = bark, base = bark, leaf, clumps = 16, open = 0.5, lean = 0.08, slender = 1, crown = 0.42, stems = 1, cells = [0, 1] }) {
  const rnd = mulberry32(seed);
  const woodParts = [];
  const leafParts = [];
  const tips = [];
  for (let s = 0; s < stems; s++) {
    const ox = stems > 1 ? (rnd() - 0.5) * 0.06 : 0;
    const oz = stems > 1 ? (rnd() - 0.5) * 0.06 : 0;
    const ln = lean * (stems > 1 ? 1.6 : 1);
    const a = new THREE.Vector3(ox, -0.05, oz);
    const fork = new THREE.Vector3(ox + (rnd() - 0.5) * ln, 0.5 + rnd() * 0.1, oz + (rnd() - 0.5) * ln);
    const r0 = (0.024 / slender) * (stems > 1 ? 0.75 : 1);
    woodParts.push(limb(a, new THREE.Vector3().lerpVectors(a, fork, 0.35), r0 * 1.15, r0, base, 6));
    woodParts.push(limb(new THREE.Vector3().lerpVectors(a, fork, 0.35), fork, r0, r0 * 0.8, bark, 6));
    // three or four main limbs, each with a side branch
    const nl = 3 + Math.floor(rnd() * 2);
    for (let i = 0; i < nl; i++) {
      const ang = (i / nl) * Math.PI * 2 + rnd();
      const tip = new THREE.Vector3(fork.x + Math.cos(ang) * (0.1 + rnd() * 0.14) * (1 + crown), 0.8 + rnd() * 0.17, fork.z + Math.sin(ang) * (0.1 + rnd() * 0.14) * (1 + crown));
      woodParts.push(limb(fork, tip, r0 * 0.7, r0 * 0.3, upper, 5));
      tips.push(tip);
      const mid = new THREE.Vector3().lerpVectors(fork, tip, 0.5);
      const a2 = ang + (rnd() < 0.5 ? 0.9 : -0.9);
      const side = new THREE.Vector3(mid.x + Math.cos(a2) * 0.12 * (1 + crown), mid.y + 0.1 + rnd() * 0.08, mid.z + Math.sin(a2) * 0.12 * (1 + crown));
      woodParts.push(limb(mid, side, r0 * 0.35, r0 * 0.18, upper, 4));
      tips.push(side);
    }
  }
  // Leaf clusters hang at the ends of the limbs and along their outer half, open between, so the
  // sky shows through the crown as it does in a eucalypt.
  const top = new THREE.Vector3(0, 0, 0);
  // far copies: fewer clusters, each slightly larger, so the crown keeps its silhouette
  const nc = LOW ? Math.ceil(clumps / 2) : clumps;
  const grow = LOW ? 1.25 : 1;
  for (let i = 0; i < nc; i++) {
    const tip = tips[(LOW ? i * 2 : i) % tips.length];
    const along = 0.55 + rnd() * 0.5;
    top.set(tip.x * along + (rnd() - 0.5) * 0.09, tip.y * (0.86 + along * 0.14) + (rnd() - 0.5) * 0.08 - 0.02, tip.z * along + (rnd() - 0.5) * 0.09);
    const s = (0.068 + rnd() * 0.058) * (1.1 - open * 0.35) * (1 + crown * 0.5) * grow;
    // drooping eucalypt clusters: slightly taller than wide to hang downward from branch tips
    leafParts.push(leafCluster(top, s, s * (0.9 + rnd() * 0.35), s, leaf, rnd, { cells, cards: 4 }));
  }
  return { wood: merge(woodParts), leaf: mergeLeaf(leafParts) };
}

/** Dead tree: bleached silver-grey, forked, upward-reaching bare limbs. Unit height. */
export function deadTree(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  const grey = 0xc9c3b8;
  const a = new THREE.Vector3(0, -0.05, 0);
  const fork = new THREE.Vector3((rnd() - 0.5) * 0.1, 0.45 + rnd() * 0.12, (rnd() - 0.5) * 0.1);
  parts.push(limb(a, fork, 0.03, 0.022, 0xb8b1a6, 6));
  const tips = [];
  const nl = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < nl; i++) {
    const ang = (i / nl) * Math.PI * 2 + rnd() * 0.8;
    const tip = new THREE.Vector3(fork.x + Math.cos(ang) * (0.08 + rnd() * 0.16), 0.75 + rnd() * 0.25, fork.z + Math.sin(ang) * (0.08 + rnd() * 0.16));
    parts.push(limb(fork, tip, 0.016, 0.005, grey, 4));
    tips.push(tip);
  }
  for (const t of tips) {
    if (rnd() < 0.4) continue;
    const mid = new THREE.Vector3().lerpVectors(fork, t, 0.6);
    const tw = new THREE.Vector3(mid.x + (rnd() - 0.5) * 0.18, mid.y + 0.1 + rnd() * 0.1, mid.z + (rnd() - 0.5) * 0.18);
    parts.push(limb(mid, tw, 0.008, 0.003, grey, 3));
  }
  return merge(parts);
}

/** Queensland bottle tree (Brachychiton rupestris): swollen bottle trunk, short crown of narrow leaves. */
export function bottleTree(seed) {
  const rnd = mulberry32(seed);
  const woodParts = [];
  const leafParts = [];
  // the trunk: a lathe with the bulge low and a narrow neck, widest about 0.4 of the way up the trunk
  const pts = [];
  const H = 0.55;
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const bulge = Math.sin(Math.PI * Math.min(1, t * 1.25)) * 0.13 * (1 - t * 0.35);
    pts.push(new THREE.Vector2(0.03 + bulge + (t < 0.08 ? 0.02 : 0), t * H - 0.03));
  }
  const trunk = prep(new THREE.LatheGeometry(pts, 9));
  trunk.computeVertexNormals();
  woodParts.push(paint(trunk, 0x8f8a80, 0.1, rnd));
  // The limbs start inside the neck, below the trunk's top edge, and a low dome closes the top,
  // so no sky shows between trunk and crown.
  const top = pts[pts.length - 1];
  const cap = prep(new THREE.SphereGeometry(top.x, 9, 2, 0, Math.PI * 2, 0, Math.PI / 2));
  cap.translate(0, top.y, 0);
  cap.computeVertexNormals();
  woodParts.push(paint(cap, 0x8f8a80));
  const fork = new THREE.Vector3(0, top.y - 0.03, 0);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + rnd() * 0.6;
    const tip = new THREE.Vector3(Math.cos(ang) * (0.14 + rnd() * 0.1), 0.74 + rnd() * 0.12, Math.sin(ang) * (0.14 + rnd() * 0.1));
    woodParts.push(limb(fork, tip, 0.022, 0.008, 0x857f74, 5));
    leafParts.push(leafCluster(tip.clone().add(_v.set(0, 0.06, 0)), 0.16, 0.13, 0.16, 0x6f8240, rnd, { cells: [2], cards: 4 }));
  }
  leafParts.push(leafCluster(new THREE.Vector3(0, 0.88, 0), 0.21, 0.14, 0.21, 0x6a7c3c, rnd, { cells: [2], cards: 5 }));
  return { wood: merge(woodParts), leaf: mergeLeaf(leafParts) };
}

/**
 * Shrub or sapling: a few thin stems with leaf-card clusters along them, low clusters for a bushy
 * shrub, high ones for a sapling. Unit height. `flowers` adds small golden spikes over the outside
 * of the leaves, as on Acacia leptostachya in flower.
 */
export function shrub(seed, { stem = 0x4a3f38, leaf, clumps = 3, wide = 1, flowers = null, low = 0.5, cells = [3] }) {
  const rnd = mulberry32(seed);
  const woodParts = [];
  const leafParts = [];
  const ns = 2 + Math.floor(rnd() * 3);
  const tips = [];
  for (let i = 0; i < ns; i++) {
    const tip = new THREE.Vector3((rnd() - 0.5) * 0.5 * wide, 0.6 + rnd() * 0.3, (rnd() - 0.5) * 0.5 * wide);
    // stems stop short of the top cluster, so none pokes out through the leaves
    const end = new THREE.Vector3().copy(tip).multiplyScalar(0.82);
    woodParts.push(limb(new THREE.Vector3((rnd() - 0.5) * 0.05, -0.03, (rnd() - 0.5) * 0.05), end, 0.018, 0.008, stem, 4));
    tips.push(tip);
  }
  const nc = LOW ? Math.ceil(clumps / 2) : clumps;
  for (let i = 0; i < nc; i++) {
    // clusters sit along the stems, from `low` of the height up to the tip
    const tip = tips[i % tips.length];
    const f = low + rnd() * (1 - low);
    const c = new THREE.Vector3(tip.x * f + (rnd() - 0.5) * 0.12, tip.y * f + 0.04, tip.z * f + (rnd() - 0.5) * 0.12);
    const s = (0.17 + rnd() * 0.1) * (0.8 + 0.4 * f) * (LOW ? 1.2 : 1);
    leafParts.push(leafCluster(c, s * wide, s * (0.95 + rnd() * 0.2), s * wide, leaf, rnd, { cells, cards: 4 }));
    if (flowers) {
      for (let k = 0; k < (LOW ? 4 : 22); k++) {
        const a = rnd() * Math.PI * 2;
        const b = (rnd() - 0.3) * 1.2;
        const p = new THREE.Vector3(c.x + Math.cos(a) * Math.cos(b) * s * wide * 0.92, c.y + Math.sin(b) * s * 0.8, c.z + Math.sin(a) * Math.cos(b) * s * wide * 0.92);
        // a short spike, 2 to 4 cm long on a 1.5 m bush once scaled
        const fl = prep(new THREE.OctahedronGeometry(LOW ? 0.03 : 0.013 + rnd() * 0.008, 0));
        fl.scale(1, 1.8, 1);
        fl.translate(p.x, p.y, p.z);
        fl.computeVertexNormals();
        woodParts.push(paint(fl, flowers, 0.15, rnd));
      }
    }
  }
  return { wood: merge(woodParts), leaf: mergeLeaf(leafParts) };
}

/** Tree pear (Opuntia): a short woody trunk and flat oval pads held at angles. Unit height. */
export function pricklyPear(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  parts.push(limb(new THREE.Vector3(0, -0.03, 0), new THREE.Vector3((rnd() - 0.5) * 0.05, 0.42, 0), 0.07, 0.05, 0x7b7560, 6));
  const pad = (c, ang, tilt, s) => {
    const g = LOW ? new THREE.SphereGeometry(1, 5, 3) : new THREE.SphereGeometry(1, 7, 5);
    g.scale(0.13 * s, 0.17 * s, 0.035 * s);
    g.rotateZ(tilt);
    g.rotateY(ang);
    g.translate(c.x, c.y, c.z);
    return paint(g, rnd() < 0.3 ? 0x7f9450 : 0x6d8446, 0.12, rnd);
  };
  const seeds = [new THREE.Vector3(0, 0.45, 0)];
  for (let i = 0; i < (LOW ? 7 : 12); i++) {
    const from = seeds[Math.floor(rnd() * seeds.length)];
    const ang = rnd() * Math.PI * 2;
    const c = new THREE.Vector3(from.x + Math.cos(ang) * 0.12, from.y + 0.08 + rnd() * 0.1, from.z + Math.sin(ang) * 0.12);
    if (c.y > 1) continue;
    parts.push(pad(c, ang, (rnd() - 0.5) * 0.9, 0.85 + rnd() * 0.4));
    seeds.push(c);
  }
  return merge(parts);
}

/**
 * Termite mound: an irregular red stalagmite. Kinds: single knobbly column, leaning column,
 * multi-peaked lump. Each spire is a lathe whose radius swells and pinches up its height (lumps),
 * with a flared base and a blunt or rounded tip. Unit height, scaled per instance; the mound
 * material reshapes every instance again, so no two match.
 */
export function termiteMound(seed) {
  const rnd = mulberry32(seed);
  const kind = seed % 3;
  const parts = [];
  const spire = (cx, cz, h, r, leanX, leanZ) => {
    const pts = [];
    const N = LOW ? 5 : 14;
    const bulges = 2 + Math.floor(rnd() * 3);
    const ph = rnd() * 6.28;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      // taper with a broad shoulder, then a rounded top; lumps swell and pinch the column
      let prof = r * Math.pow(1 - Math.pow(t, 2.2), 0.6);
      prof *= 1 + 0.22 * Math.sin(t * Math.PI * bulges + ph) * (1 - t * 0.5);
      prof *= 1 + 0.75 * Math.max(0, 0.14 - t) / 0.14;        // flared base
      pts.push(new THREE.Vector2(Math.max(0.02 * r, prof), t * h));
    }
    const g = prep(new THREE.LatheGeometry(pts, LOW ? 6 : 12));
    const p = g.attributes.position;
    const ribs = 3 + Math.floor(rnd() * 3);
    const rph = rnd() * 6;
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      const t = _v.y / h;
      const ang = Math.atan2(_v.z, _v.x);
      const k = 1 + 0.16 * Math.sin(ang * ribs + rph + t * 3) + (rnd() - 0.5) * 0.22;
      p.setXYZ(i, _v.x * k + leanX * t * t * h + cx, _v.y - 0.03, _v.z * k + leanZ * t * t * h + cz);
    }
    g.computeVertexNormals();
    return g;
  };
  if (kind === 0) {
    parts.push(spire(0, 0, 1, 0.3 + rnd() * 0.08, (rnd() - 0.5) * 0.12, (rnd() - 0.5) * 0.12));
  } else if (kind === 1) {
    parts.push(spire(0, 0, 1, 0.22 + rnd() * 0.05, 0.2 + rnd() * 0.12, (rnd() - 0.5) * 0.12));
  } else {
    parts.push(spire(0, 0, 0.8 + rnd() * 0.2, 0.34, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.1));
    const np = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < np; i++) {
      const a = (i / np) * 6.28 + rnd();
      parts.push(spire(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.45 + rnd() * 0.4, 0.2 + rnd() * 0.06, Math.cos(a) * 0.15, Math.sin(a) * 0.15));
    }
  }
  return merge(parts.map((g) => paint(g, 0xffffff, 0.18, rnd)));
}

/** Rock: an angular, flattened lump of ironstone or sandstone. */
export function rock(seed) {
  const rnd = mulberry32(seed);
  const g = prep(new THREE.DodecahedronGeometry(1, 0));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const k = 0.75 + rnd() * 0.45;
    p.setXYZ(i, _v.x * k, _v.y * k * 0.55, _v.z * k * (0.8 + rnd() * 0.3));
  }
  // faceted: normals per face, as broken stone
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return merge([paint(ng, 0xffffff, 0.1, rnd)]);
}

/** Fallen branch: a pale grey limb lying on the ground with a side shoot. Unit length along x. */
export function fallenBranch(seed) {
  const rnd = mulberry32(seed);
  const a = new THREE.Vector3(-0.5, 0.03, 0);
  const b = new THREE.Vector3(0.5, 0.02, (rnd() - 0.5) * 0.15);
  const m = new THREE.Vector3().lerpVectors(a, b, 0.55);
  const s = new THREE.Vector3(m.x + 0.2, 0.06, m.z + (rnd() < 0.5 ? 0.18 : -0.18));
  return merge([limb(a, b, 0.035, 0.015, 0xbdb7aa, 5), limb(m, s, 0.014, 0.005, 0xb5afa2, 4)]);
}

export { paint, merge, limb, clump };
