// Fast Node unit checks for src/finish/padMask.js (buildPadMask and PAD_MASK uniform binding).
// Verifies deterministic RGBA output, 512x432 DataTexture properties, R/G/B/A channel stamping,
// obstacle box filtering, and PAD_MASK uniform replacement with old texture disposal.
// Exit code 1 on any failure.
import * as THREE from 'three';
import { buildPadMask, OIL_STAINS } from '../src/finish/padMask.js';
import { PAD_MASK } from '../src/finish/shader.js';

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });

const X0 = -64, Z0 = -54, W = 128, D = 108, RES = 0.25;
const NX = 512, NZ = 432;

/** Sample a single RGBA channel (0=R, 1=G, 2=B, 3=A) at world (x, z). */
function sample(data, x, z, ch) {
  const i = Math.min(NX - 1, Math.max(0, Math.floor((x - X0) / RES)));
  const j = Math.min(NZ - 1, Math.max(0, Math.floor((z - Z0) / RES)));
  return data[(j * NX + i) * 4 + ch];
}

/** Count non-zero texels in a channel. */
function countNonZero(data, ch) {
  let n = 0;
  for (let k = ch; k < data.length; k += 4) if (data[k] > 0) n++;
  return n;
}

// Sample truck route running across the east side of the pad
const sampleRoutes = {
  water: {
    samples: Array.from({ length: 15 }, (_, i) => new THREE.Vector3(18, 0, -20 + i * 3)),
  },
};

// Obstacle boxes: one valid ground box + four boxes that must be filtered out
const validBox = new THREE.Box3(new THREE.Vector3(-20, 0, -10), new THREE.Vector3(-16, 2.5, -6));      // center (-18, -8)
const elevatedBox = new THREE.Box3(new THREE.Vector3(30, 1.2, 20), new THREE.Vector3(34, 3.0, 24));    // min.y > 0.7
const flatBox = new THREE.Box3(new THREE.Vector3(30, -1.0, -20), new THREE.Vector3(34, 0.02, -16));    // max.y < 0.05
const tinyBox = new THREE.Box3(new THREE.Vector3(30, 0, 0), new THREE.Vector3(30.1, 1.0, 0.1));        // hx*hz = 0.0025 < 0.02
const oversizedBox = new THREE.Box3(new THREE.Vector3(-45, 0, 30), new THREE.Vector3(45, 2.0, 34));    // hx = 45 > 40

/* 1. Uniform replacement and old texture disposal */
const prevTex = PAD_MASK.map.value;
let disposedCount = 0;
const origDispose = prevTex.dispose.bind(prevTex);
prevTex.dispose = () => { disposedCount++; origDispose(); };

const tex1 = buildPadMask({ routes: sampleRoutes, boxes: [validBox, elevatedBox, flatBox, tinyBox, oversizedBox] });
check(
  'buildPadMask replaces PAD_MASK.map.value, sets rect to (-64, -54, 128, 108), and disposes old texture',
  disposedCount === 1
    && PAD_MASK.map.value === tex1
    && PAD_MASK.rect.value.x === X0 && PAD_MASK.rect.value.y === Z0
    && PAD_MASK.rect.value.z === W && PAD_MASK.rect.value.w === D,
  `disposed=${disposedCount}, rect=(${PAD_MASK.rect.value.toArray().join(',')})`,
);

/* 2. Exact 512 x 432 THREE.DataTexture dimensions and format */
const data1 = tex1.image.data;
check(
  'Returns a 512 x 432 RGBA THREE.DataTexture with expected filtering and name',
  tex1 instanceof THREE.DataTexture
    && tex1.image.width === NX && tex1.image.height === NZ
    && data1 instanceof Uint8Array && data1.length === NX * NZ * 4
    && tex1.format === THREE.RGBAFormat
    && tex1.colorSpace === THREE.NoColorSpace
    && tex1.magFilter === THREE.LinearFilter
    && tex1.minFilter === THREE.LinearMipmapLinearFilter
    && tex1.generateMipmaps === true
    && tex1.name === 'finish:padMask',
  `${tex1.image.width}x${tex1.image.height}, bytes=${data1.length}, name=${tex1.name}`,
);

/* 3. Deterministic RGBA output across repeated runs */
const tex2 = buildPadMask({ routes: sampleRoutes, boxes: [validBox, elevatedBox, flatBox, tinyBox, oversizedBox] });
const data2 = tex2.image.data;
let diffIdx = -1;
for (let i = 0; i < data1.length; i++) {
  if (data1[i] !== data2[i]) { diffIdx = i; break; }
}
check('Repeated buildPadMask calls produce byte-for-byte identical RGBA output', diffIdx === -1, diffIdx === -1 ? '' : `first diff at byte ${diffIdx}`);

/* 4. Non-zero stamping across all four channels (R, G, B, A) */
const rCount = countNonZero(data1, 0);
const gCount = countNonZero(data1, 1);
const bCount = countNonZero(data1, 2);
const aCount = countNonZero(data1, 3);
const rOnRoute = sample(data1, 18.98, 1, 0);   // wheel line off x=18
const rAtApron = sample(data1, 24, 40, 0);     // gate apron
const gAtCellar = sample(data1, 0, 0, 1);      // cellar
const gAtSump = sample(data1, 12, -20, 1);     // sump
const [ox, oz] = OIL_STAINS[0];
const bAtStain = sample(data1, ox, oz, 2);     // oil stain
const aAtValidBox = sample(data1, -18, -8, 3); // valid ground box center
check(
  'All four channels (R tyre, G mud, B oil, A contact shade) have non-zero stamped values',
  rCount > 0 && gCount > 0 && bCount > 0 && aCount > 0
    && rOnRoute > 0 && rAtApron > 0 && gAtCellar > 0 && gAtSump > 0 && bAtStain > 0 && aAtValidBox > 0,
  `counts R=${rCount} G=${gCount} B=${bCount} A=${aCount}; samples R(route)=${rOnRoute} G(cellar)=${gAtCellar} B(stain)=${bAtStain} A(box)=${aAtValidBox}`,
);

/* 5. Filtering of elevated, flat, tiny, and oversized obstacle boxes */
const aElevated = sample(data1, 32, 22, 3);
const aFlat = sample(data1, 32, -18, 3);
const aTiny = sample(data1, 30.05, 0.05, 3);
const aOversized = sample(data1, 0, 32, 3);
check(
  'Elevated, flat, tiny, and oversized boxes are filtered out of contact shade (A)',
  aElevated === 0 && aFlat === 0 && aTiny === 0 && aOversized === 0,
  `elevated=${aElevated}, flat=${aFlat}, tiny=${aTiny}, oversized=${aOversized}`,
);

/* 6. Empty routes / empty boxes baseline */
const texEmpty = buildPadMask({ routes: {}, boxes: [] });
const emptyData = texEmpty.image.data;
check(
  'Empty routes omit route tyre tracks and empty boxes produce zero A channel',
  sample(emptyData, 18.98, 1, 0) === 0 && countNonZero(emptyData, 3) === 0,
  `R(route)=${sample(emptyData, 18.98, 1, 0)}, A_nonZero=${countNonZero(emptyData, 3)}`,
);

let failed = 0;
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  if (!r.pass) failed++;
}
console.log(`\n${results.length - failed}/${results.length} pad mask checks passed.`);
if (failed > 0) process.exit(1);
