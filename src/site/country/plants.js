/*
 * Trees, shrubs, grass, termite mounds, rocks and fallen branches across the country, instanced.
 * Species and sizes come from docs/country.md. Each kind is one instanced mesh per shape variant,
 * near and far copies split by the pad-shadow rule (NEAR_SHADOW_MARGIN in environment.js), and the
 * far copies of trees use simpler shapes. Placement is seeded, clumped by noise and thicker along the
 * creek.
 */
import * as THREE from 'three';
import { registerMaterial } from '../../materials.js';
import { mulberry32, terrainHeight, insidePad, nearRoad, STOCK_BORE } from '../terrain.js';
import { landWoodland, landGravel, landGravelFromWash, landMound, landRock, landGrass, landGreen, creekOffset, creekZ, creekSection } from './land.js';
import { trackDistance } from './tracks.js';
import { stationMask, STATION, rectField, stationPoint } from './layout.js';
import { STATION_TREES } from './station.js';
import { fbm, vnoise } from './noise.js';
import { eucalypt, deadTree, bottleTree, shrub, pricklyPear, termiteMound, rock, fallenBranch, lowDetail } from './shapes.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/**
 * The strip of horse paddock the Melbourne Cup race runs down (seasonal/days/melbourne-cup.js: lanes
 * x 69 to 74.7, z 21 to -71), with room either side for a horse. Batches.add drops anything here after
 * its random draws, so clearing the strip moves no other plant.
 */
const onRaceLanes = (x, z) => x > 66 && x < 78 && z > -75 && z < 25;

/** Plants keep off the pad, road, stock bore and tracks. */
function keepClear(x, z, margin) {
  if (insidePad(x, z, margin)) return true;
  if (nearRoad(x, z, 3 + margin * 0.25)) return true;
  if (Math.hypot(x - STOCK_BORE.x - 5, z - STOCK_BORE.z) < 14 + margin * 0.3) return true;
  if (trackDistance(x, z, 3).d < 3) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/*  Species. h: height range m. Placement weights by ground.          */
/* ------------------------------------------------------------------ */
// Colours are sRGB, read from the owner's photos and checked against the descriptions in the sources.
const IRONBARK = { bark: 0x2f2a26, upper: 0x3a3430, base: 0x262220, leaf: 0x8e9a6c, open: 0.6, crown: 0.4, slender: 1.1 };      // Eucalyptus melanophloia: near-black furrowed bark, silvery grey-green crown
const POPLAR_BOX = { bark: 0x77706a, upper: 0x9c978f, base: 0x625b54, leaf: 0x768c48, open: 0.3, crown: 0.55, clumps: 18 };      // Eucalyptus populnea: grey fibrous box bark, glossy bright green crown
const CREEK_GUM = { bark: 0xd8d4ca, upper: 0xe2dfd6, base: 0x8a7e6e, leaf: 0x7a9068, open: 0.55, crown: 0.6, lean: 0.22, slender: 1.25, clumps: 16 };   // Eucalyptus camaldulensis: smooth white to grey, multi-stemmed, leaning

/** Build a shape at full detail for near copies, or in its simple distant version. */
const lod = (make) => (low) => (low ? lowDetail(make) : make());

/**
 * Kinds with their shape variants. Each variant costs a draw call (two near the pad, where it
 * also casts a shadow), so kinds have one or two, and instance scale, turn, lean and colour do the
 * rest. Termite mounds are reshaped per instance in the vertex shader, so no two are alike.
 */
function kinds() {
  return {
    ironbark: { variants: [lod(() => eucalypt(701, { ...IRONBARK, lean: 0.08 })), lod(() => eucalypt(704, { ...IRONBARK, lean: 0.14, clumps: 4 }))], h: [7, 16], shadow: true },
    poplarBox: { variants: [lod(() => eucalypt(722, { ...POPLAR_BOX, lean: 0.09 }))], h: [7, 14], shadow: true },
    creekGum: { variants: [lod(() => eucalypt(741, { ...CREEK_GUM, stems: 3 })), lod(() => eucalypt(742, { ...CREEK_GUM, stems: 1, lean: 0.3 }))], h: [12, 20], shadow: true },
    deadTree: { variants: [lod(() => deadTree(761)), lod(() => deadTree(763))], h: [5, 13], shadow: true },
    bottleTree: { variants: [lod(() => bottleTree(771))], h: [8, 14], shadow: true },
    sapling: {
      variants: [
        lod(() => shrub(780, { leaf: 0x8fa070, clumps: 2, wide: 0.6 })),                     // eucalypt regrowth, sage; tinted per instance
        lod(() => shrub(781, { leaf: 0x3d5230, clumps: 7, wide: 0.5, stem: 0x3a3028, low: 0.2 })),   // dark bushy sapling, cypress pine like
      ],
      h: [1.2, 4.5], shadow: true,
    },
    wattle: { variants: [lod(() => shrub(791, { leaf: 0x7d8c58, clumps: 8, wide: 0.95, stem: 0x4b4239, flowers: 0xe8c22c, low: 0.15 }))], h: [0.8, 2.2], shadow: true },
    pear: { variants: [lod(() => pricklyPear(811))], h: [1.0, 2.6], shadow: true },
    // variants 0 and 1 for mounds over 0.45 m; 2 and 3 are the same shapes in low detail for the
    // small ones, which are most of them and never need the full detail
    mound: { variants: [lod(() => termiteMound(820)), lod(() => termiteMound(822)), () => lowDetail(() => termiteMound(820)), () => lowDetail(() => termiteMound(822))], farAs: [2, 3, 2, 3], shadow: true },
    rock: { variants: [() => rock(841)], shadow: true },
    branch: { variants: [() => fallenBranch(851)], shadow: true },
  };
}

/* ------------------------------------------------------------------ */
/*  Batches                                                            */
/* ------------------------------------------------------------------ */
/**
 * Instances of one kind, gathered as (variant, near or far) buckets, then built into instanced
 * meshes. Near instances are within `nearMargin` of the pad edge and cast shadows; far ones do not
 * and use the low detail shape.
 */
class Batches {
  constructor(name, kind, material, nearMargin, shadowKind) {
    this.name = name;
    this.kind = kind;
    this.material = material;
    this.nearMargin = nearMargin;
    this.shadowKind = shadowKind;
    this.items = [];
  }
  add(variant, x, y, z, rotY, sx, sy, sz, colour, tilt = 0, tiltDir = 0) {
    if (onRaceLanes(x, z)) return;
    let v = variant % this.kind.variants.length;
    // far copies are always low detail, so a kind with its own low-detail variants (farAs) folds them together
    if (this.kind.farAs && !insidePad(x, z, this.nearMargin)) v = this.kind.farAs[v];
    this.items.push({ variant: v, x, y, z, rotY, sx, sy, sz, colour: colour.clone(), tilt, tiltDir });
  }
  build() {
    const out = [];
    const nv = this.kind.variants.length;
    for (const near of [true, false]) {
      for (let v = 0; v < nv; v++) {
        const list = this.items.filter((it) => it.variant === v && insidePad(it.x, it.z, this.nearMargin) === near);
        if (!list.length) continue;
        const geom = this.kind.variants[v](!near);
        const mesh = new THREE.InstancedMesh(geom, this.material, list.length);
        list.forEach((it, i) => {
          _e.set(Math.cos(it.tiltDir) * it.tilt, it.rotY, Math.sin(it.tiltDir) * it.tilt, 'YXZ');
          _q.setFromEuler(_e);
          mesh.setMatrixAt(i, _m.compose(_p.set(it.x, it.y, it.z), _q, _s.set(it.sx, it.sy, it.sz)));
          mesh.setColorAt(i, it.colour);
        });
        mesh.castShadow = near && this.kind.shadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.name = `${this.name}${near ? 'Near' : 'Far'}${v}`;
        mesh.userData.shadowKind = this.shadowKind;
        mesh.userData.nearShadow = near && this.kind.shadow;
        mesh.computeBoundingSphere();
        out.push(mesh);
      }
    }
    return out;
  }
}

/**
 * Termite mound material. The vertex shader pushes each mound's surface in and out with noise
 * seeded by the instance's position, and bends its tip, so every mound in the scatter has its own
 * ribs, lumps and lean. Flat shading takes the normal from the moved surface.
 */
function makeMoundMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
float mHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float mNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mHash(i), mHash(i + vec3(1, 0, 0)), f.x), mix(mHash(i + vec3(0, 1, 0)), mHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(mHash(i + vec3(0, 0, 1)), mHash(i + vec3(1, 0, 1)), f.x), mix(mHash(i + vec3(0, 1, 1)), mHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
#ifdef USE_INSTANCING
  vec3 seed = instanceMatrix[3].xyz * 0.73;
  // world height of this mound: tall mounds get relatively bigger lumps and knobs
  float tall = clamp(length(instanceMatrix[1].xyz) / 1.2, 0.0, 1.0);
  vec3 P = position;
  float tt = clamp(P.y, 0.0, 1.0);
  float ribN = 3.0 + floor(mHash(seed) * 4.0);
  float ribP = mHash(seed + 3.1) * 6.28;
  float amp = 0.45 + 0.5 * tall;
  // displacement as a function of the undeformed position, sampled again either side for the normal
  #define MDISP(V) (1.0 + amp * (mNoise((V) * vec3(3.4, 2.4, 3.4) + seed) - 0.5) + 0.14 * (mNoise((V) * 10.0 + seed.zxy) - 0.5) + 0.12 * sin(atan((V).z, (V).x) * ribN + ribP + (V).y * 5.0))
  float k0 = MDISP(P);
  float kY = MDISP(P + vec3(0.0, 0.04, 0.0));
  float kA = MDISP(P + vec3(-P.z, 0.0, P.x) * 0.08);
  // radial and vertical slope of the displacement tilt the lathe normal
  float rr = max(length(P.xz), 0.02);
  vec3 radial = vec3(P.x, 0.0, P.z) / rr;
  vec3 tangent = vec3(-radial.z, 0.0, radial.x);
  objectNormal = normalize(objectNormal + vec3(0.0, -(kY - k0) / 0.04 * rr, 0.0) - tangent * (kA - k0) / 0.08);
  float mK = k0;
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  transformed.xz *= mK;
  // some stand squat, some tall; the tip sags towards one side on a bent column
  transformed.y *= 0.8 + 0.4 * mHash(seed + 7.7);
  vec2 bend = vec2(mHash(seed + 1.3) - 0.5, mHash(seed + 2.9) - 0.5) * 0.6;
  transformed.xz += bend * tt * tt;
#endif`);
  };
  m.customProgramCacheKey = () => 'country-mound-3';
  return m;
}

/* ------------------------------------------------------------------ */
export function buildPlants({ nearMargin, grassMaterial, grassGeometry }) {
  const K = kinds();
  const rnd = mulberry32(5150);
  const woodMat = registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
  const leafMat = registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  const moundMat = registerMaterial(makeMoundMaterial());
  const rockMat = registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }));

  // Trees mix bark and leaf in one geometry and use the flat shaded leaf material. The shadow
  // kinds are the ones the far-shadow check in scripts/site-smoke.mjs counts: dead trees are bare
  // trunks and limbs, so they report as tree trunks.
  const batch = {};
  for (const k of ['ironbark', 'poplarBox', 'creekGum', 'bottleTree']) batch[k] = new Batches(`Tree_${k}`, K[k], leafMat, nearMargin, 'TreeCanopy');
  batch.deadTree = new Batches('Tree_deadTree', K.deadTree, woodMat, nearMargin, 'TreeTrunks');
  for (const k of ['sapling', 'wattle', 'pear']) batch[k] = new Batches(`Shrub_${k}`, K[k], leafMat, nearMargin, 'Scrub');
  batch.mound = new Batches('TermiteMound', K.mound, moundMat, nearMargin, 'TermiteMounds');
  batch.rock = new Batches('Rock', K.rock, rockMat, nearMargin, 'Rocks');
  batch.branch = new Batches('FallenBranch', K.branch, woodMat, nearMargin, 'Rocks');

  const treeSpots = [];
  const white = new THREE.Color(1, 1, 1);
  // trees a shade darker and greyer than their vertex colours, as eucalypt crowns read in strong sun
  const leafTone = new THREE.Color(0.84, 0.84, 0.82);

  /**
   * Sample a candidate point in a ring around the pad. pow 0.5 gives an even spread over the
   * area; higher values keep more candidates near the pad, where the camera mostly is.
   */
  const ring = (rMin, rMax, pow) => {
    const r = Math.sqrt(rMin * rMin + Math.pow(rnd(), pow / 0.5) * (rMax * rMax - rMin * rMin));
    const a = rnd() * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };

  // Woodland density: open and irregular, clumped in streaks along the drainage grain, thickest
  // along the creek, thinned on scalds, washouts and the station's cleared paddocks.
  const woodland = (x, z, L) => {
    const streak = fbm((x - z) * 0.5, x + z, 95, 301, 3);
    const clumps = fbm(x, z, 38, 302, 2);
    let d = 0.08 + 0.9 * Math.max(0, streak - 0.42) * 2.1 * (0.6 + clumps * 0.7);
    d += L.creekNear * 0.6;
    d *= 1 - L.scald * 0.85;
    d *= 1 - L.creekBed;
    // cleared house paddock and the paddocks around the station read open from the air
    const cleared = rectField(x, z, STATION, -160, 260, -180, 200, 60) * 0.75;
    d *= 1 - cleared;
    return d;
  };

  /* ---- trees ---- */
  const TREE_TRIES = 9000;
  for (let i = 0; i < TREE_TRIES; i++) {
    const [x, z] = ring(70, 1000, 0.65);
    if (keepClear(x, z, 14)) continue;
    if (stationMask(x, z) > 0.2) continue;
    const accept = rnd();
    // woodland <= 1.50506 + creekNear * 0.6, so d * 0.24 <= 0.5053 (<= 0.3613 when off >= 45)
    if (accept > 0.5053) continue;
    const off = Math.abs(creekOffset(x, z));
    if (off >= 45 && accept > 0.3613) continue;
    const L = landWoodland(x, z, off);
    const d = woodland(x, z, L);
    if (accept > d * 0.24) continue;
    let kind;
    const pick = rnd();
    if (off < 22) kind = pick < 0.5 ? 'creekGum' : pick < 0.8 ? 'poplarBox' : 'deadTree';
    else if (landGravel(x, z, L.wash, L.scald) > 0.4) kind = pick < 0.82 ? 'ironbark' : 'deadTree';
    else kind = pick < 0.52 ? 'ironbark' : pick < 0.82 ? 'poplarBox' : pick < 0.95 ? 'deadTree' : 'bottleTree';
    // bottle trees are a scattered few, not a stand
    if (kind === 'bottleTree' && rnd() < 0.55) kind = 'ironbark';
    const [h0, h1] = K[kind].h;
    const h = h0 + Math.pow(rnd(), 1.3) * (h1 - h0);
    const wide = kind === 'bottleTree' ? 0.95 + rnd() * 0.3 : 0.85 + rnd() * 0.4;
    const y = terrainHeight(x, z, L);
    _c.copy(leafTone).offsetHSL((rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.12);
    const lean = kind === 'creekGum' ? 0.05 + rnd() * 0.12 : rnd() * 0.05;
    batch[kind].add(Math.floor(rnd() * 8), x, y - 0.05, z, rnd() * Math.PI * 2, h * wide, h, h * wide, _c, lean, rnd() * 6.28);
    treeSpots.push([x, z]);
    // a thin sapling or two often grows by a tree
    if (rnd() < 0.35) {
      const a = rnd() * 6.28;
      const r = 3 + rnd() * 5;
      const sx = x + Math.cos(a) * r;
      const sz = z + Math.sin(a) * r;
      if (!keepClear(sx, sz, 10)) {
        const sh = 1.5 + rnd() * 3;
        batch.sapling.add(Math.floor(rnd() * 3), sx, terrainHeight(sx, sz) - 0.03, sz, rnd() * 6.28, sh * 0.8, sh, sh * 0.8, _c.copy(white).offsetHSL(0, 0, (rnd() - 0.5) * 0.15));
      }
    }
  }

  /* ---- creek: a tight ribbon of smooth white gums only a few trees deep, leaning over the bed ---- */
  for (let x = -1000; x < 1000; x += 5 + rnd() * 9) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.35) continue;
      const s = creekSection(x);
      const off = side * (s.top + 0.5 + Math.pow(rnd(), 1.6) * 14);
      const cz = creekZ(x);
      const z = cz + off;
      const xx = x + (rnd() - 0.5) * 4;
      if (keepClear(xx, z, 14) || stationMask(xx, z) > 0.2) continue;
      const kind = rnd() < 0.82 ? 'creekGum' : rnd() < 0.5 ? 'poplarBox' : 'deadTree';
      const [h0, h1] = K[kind].h;
      const h = h0 + rnd() * (h1 - h0);
      _c.copy(white).offsetHSL(0, 0, (rnd() - 0.5) * 0.1);
      // lean out over the bed
      const toward = Math.atan2(-side, 0) + (rnd() - 0.5) * 0.8;
      batch[kind].add(Math.floor(rnd() * 8), xx, terrainHeight(xx, z) - 0.05, z, rnd() * 6.28, h, h, h, _c, 0.06 + rnd() * 0.14, toward);
      treeSpots.push([xx, z]);
    }
  }

  /* ---- station trees: windbreak, shade trees round the houses ---- */
  for (const [e, n, spread, count] of STATION_TREES) {
    for (let i = 0; i < count; i++) {
      const a = rnd() * 6.28;
      const r = Math.sqrt(rnd()) * spread;
      const { x, z } = stationPoint(e + Math.cos(a) * r, n + Math.sin(a) * r);
      const kind = rnd() < 0.6 ? 'poplarBox' : 'creekGum';
      const h = 9 + rnd() * 7;
      _c.copy(white).offsetHSL(0, 0, (rnd() - 0.5) * 0.1);
      batch[kind].add(Math.floor(rnd() * 8), x, terrainHeight(x, z) - 0.05, z, rnd() * 6.28, h, h, h, _c, rnd() * 0.06, rnd() * 6.28);
    }
  }

  /* ---- shrubs: saplings, wattle, prickly pear ---- */
  for (let i = 0; i < 9000; i++) {
    const [x, z] = ring(62, 800, 0.9);
    if (keepClear(x, z, 14)) continue;
    if (stationMask(x, z) > 0.5) continue;
    const accept = rnd();
    // (0.2 + woodland * 0.8) * 0.3 <= 0.5653 (<= 0.4213 when off >= 45)
    if (accept > 0.5653) continue;
    const off = Math.abs(creekOffset(x, z));
    if (off >= 45 && accept > 0.4213) continue;
    const L = landWoodland(x, z, off);
    const d = 0.2 + woodland(x, z, L) * 0.8;
    if (accept > d * 0.3) continue;
    const pick = rnd();
    let kind = pick < 0.62 ? 'sapling' : pick < 0.9 ? 'wattle' : 'pear';
    // the wattle grows in drifts along verges and woodland edges, so let it gather where noise says
    if (kind === 'wattle' && vnoise(x / 60, z / 60, 303) < 0.45) kind = 'sapling';
    const [h0, h1] = K[kind].h;
    const h = h0 + rnd() * (h1 - h0);
    const w = kind === 'wattle' ? 0.95 + rnd() * 0.3 : 0.8 + rnd() * 0.4;
    // saplings vary from sage to fresh green to dark through instance tint
    if (kind === 'sapling') _c.setHSL(0.18 + rnd() * 0.12, 0.25 + rnd() * 0.3, 0.42 + rnd() * 0.25);
    else _c.copy(white).offsetHSL((rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * 0.14);
    batch[kind].add(Math.floor(rnd() * 8), x, terrainHeight(x, z, L) - 0.03, z, rnd() * 6.28, h * w, h, h * w, _c);
  }
  // wattle drifts beside the tracks, as in the station photos
  for (let i = 0; i < 1800; i++) {
    const [x, z] = ring(70, 700, 0.6);
    const td = trackDistance(x, z, 10).d;
    if (td < 3.5 || td > 9) continue;
    if (keepClear(x, z, 8) || stationMask(x, z) > 0.3) continue;
    if (vnoise(x / 40, z / 40, 304) < 0.55) continue;
    const h = 0.8 + rnd() * 1.1;
    const w = 0.95 + rnd() * 0.35;
    batch.wattle.add(Math.floor(rnd() * 8), x, terrainHeight(x, z) - 0.03, z, rnd() * 6.28, h * w, h, h * w, _c.copy(white).offsetHSL(0, 0, (rnd() - 0.5) * 0.14));
  }

  /* ---- termite mounds: most under 0.3 m, a few larger, 2 m very rare; uneven scatter ---- */
  const moundHeights = [];
  for (let i = 0; i < 30000 && moundHeights.length < 1100; i++) {
    const [x, z] = ring(58, 480, 1.4);
    if (keepClear(x, z, 4)) continue;
    if (stationMask(x, z) > 0.3) continue;
    const L = landMound(x, z);
    if (L.creekBed > 0.1 || L.wash > 0.4) continue;
    // uneven: patches of many, wide stretches of none
    const patch = fbm(x, z, 55, 305, 3);
    if (rnd() > Math.max(0, patch - 0.38) * 3.0) continue;
    const u = rnd();
    const h = u < 0.78 ? 0.08 + rnd() * 0.22 : u < 0.965 ? 0.3 + rnd() * 0.6 : u < 0.995 ? 0.9 + rnd() * 0.6 : 1.5 + rnd() * 0.5;
    const r = h < 0.3 ? 0.55 + rnd() * 0.5 : 0.42 + rnd() * 0.3;
    const gravel = landGravelFromWash(x, z, L.wash);
    // matte red-brown to orange-brown, sometimes darker where the soil is ironstone
    _c.setHSL(0.045 + rnd() * 0.02, 0.5 + rnd() * 0.12, 0.33 + rnd() * 0.08 - gravel * 0.06, THREE.SRGBColorSpace);
    batch.mound.add((h > 0.45 ? 0 : 2) + Math.floor(rnd() * 2), x, terrainHeight(x, z, L) - 0.02, z, rnd() * 6.28, h * r * (0.85 + rnd() * 0.3), h, h * r * (0.85 + rnd() * 0.3), _c, rnd() * 0.08, rnd() * 6.28);
    moundHeights.push(h);
  }

  /* ---- rocks: ironstone gravel lumps on gravel ground and in washouts, sandstone in the creek ---- */
  let rocks = 0;   // counts rocks dropped from the race lanes too, so the draws after this loop stay the same
  for (let i = 0; i < 9000 && rocks < 340; i++) {
    const [x, z] = ring(60, 500, 1.2);
    if (keepClear(x, z, 4)) continue;
    const accept = rnd();
    const off = Math.abs(creekOffset(x, z));
    // outside the creek, creekBed is 0 and gravel <= 1 - wash, so w <= 0.82
    if (off >= 20 && accept > 0.82 + 1e-12) continue;
    const L = landRock(x, z, off);
    const w = L.gravel * 0.8 + L.wash * 0.6 + L.creekBed * 0.5 + 0.02;
    if (accept > w) continue;
    rocks++;
    const sc = 0.08 + Math.pow(rnd(), 2.6) * 0.5;
    const ironstone = L.creekBed < 0.3;
    if (ironstone) _c.setHSL(0.03 + rnd() * 0.02, 0.45, 0.2 + rnd() * 0.1, THREE.SRGBColorSpace);
    else _c.setHSL(0.07 + rnd() * 0.02, 0.25, 0.5 + rnd() * 0.12, THREE.SRGBColorSpace);
    batch.rock.add(Math.floor(rnd() * 8), x, terrainHeight(x, z, L) + sc * 0.1, z, rnd() * 6.28, sc, sc, sc * (0.7 + rnd() * 0.6), _c, rnd() * 0.3, rnd() * 6.28);
  }

  /* ---- pale fallen branches, under trees and in the creek ---- */
  for (const [tx, tz] of treeSpots) {
    if (rnd() > 0.45) continue;
    const a = rnd() * 6.28;
    const r = 2 + rnd() * 7;
    const x = tx + Math.cos(a) * r;
    const z = tz + Math.sin(a) * r;
    if (keepClear(x, z, 4)) continue;
    const len = 1.5 + rnd() * 4;
    batch.branch.add(Math.floor(rnd() * 8), x, terrainHeight(x, z), z, rnd() * 6.28, len, len * 0.9, len, _c.copy(white).offsetHSL(0, 0, (rnd() - 0.5) * 0.1));
  }

  /* ---- grass: separate green and straw tussocks, patchy on eroded ground ---- */
  const grass = { near: [], far: [] };
  const straw = new THREE.Color(0xd4bf8e);
  const greenC = new THREE.Color(0xa0ad62);
  const greenDark = new THREE.Color(0x6f8a45);
  for (let i = 0; i < 90000 && grass.near.length + grass.far.length < 8000; i++) {
    const [x, z] = ring(57, 460, 1.3);
    if (keepClear(x, z, 2)) continue;
    // fade out with distance rather than stopping at a line
    const far = THREE.MathUtils.smoothstep(Math.hypot(x, z), 300, 460);
    const scale = 1 - far;
    const accept = rnd();
    // upper bound before any noise: cover <= 1 and creekBank <= 1
    if (accept > 1.25 * scale + 1e-12) continue;
    const off = Math.abs(creekOffset(x, z));
    // outside the creek, creekBank is 0 so probability <= 0.95 * (1 - far)
    if (off >= 20 && accept > 0.95 * scale + 1e-12) continue;
    const L = landGrass(x, z, off);
    if (accept > (L.cover * 0.95 + L.creekBank * 0.3) * scale) continue;
    const green = landGreen(x, z, L.creekNear, L.wash);
    const isGreen = rnd() < 0.18 + green * 0.55;
    _c.copy(isGreen ? (rnd() < 0.5 ? greenC : greenDark) : straw).offsetHSL((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.14);
    // tussocks are knee-high where the cover is thick, short and thin on eroded ground
    const sc = (0.35 + rnd() * 0.45) * (0.55 + L.cover * 0.75);
    const item = { x, y: terrainHeight(x, z, L) - 0.03, z, r: rnd() * Math.PI, sx: sc * 1.4, sy: sc * (1.2 + rnd() * 0.5), c: _c.clone() };
    (insidePad(x, z, nearMargin) ? grass.near : grass.far).push(item);
  }
  const grassMeshes = [];
  for (const [list, label] of [[grass.near, 'Near'], [grass.far, 'Far']]) {
    const m = new THREE.InstancedMesh(grassGeometry, grassMaterial, Math.max(1, list.length));
    m.count = list.length;
    list.forEach((it, i) => {
      _q.setFromEuler(_e.set(0, it.r, 0));
      m.setMatrixAt(i, _m.compose(_p.set(it.x, it.y, it.z), _q, _s.set(it.sx, it.sy, it.sx)));
      m.setColorAt(i, it.c);
    });
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = `Grass${label}`;
    grassMeshes.push(m);
  }

  const meshes = [];
  for (const b of Object.values(batch)) meshes.push(...b.build());
  meshes.push(...grassMeshes);
  const counts = Object.fromEntries(Object.entries(batch).map(([k, b]) => [k, b.items.length]));
  counts.grass = grass.near.length + grass.far.length;
  return { meshes, treeSpots, counts, moundHeights };
}
