/*
 * Ground of the country around the pad: one mesh, finest near the pad and coarser towards the
 * horizon, coloured per vertex from the land model in land.js. The material keeps the shared earth
 * texture for fine grain but uses only its brightness, so the vertex colours set the hue, and adds
 * world-space noise so no tile repeat shows.
 */
import * as THREE from 'three';
import { registerMaterial, MATERIALS, makeNoiseTexture } from '../../materials.js';
import { terrainHeight } from '../terrain.js';
import { landInfo, soilTint } from './land.js';
import { fbm, vnoise } from './noise.js';

const GROUND_HALF = 1200;          // m, the ground reaches this far each way from the well
const INNER_HALF = 200;                    // m, 4 m cells out to here
const INNER_STEP = 4;                      // m
const OUTER_CELLS = 48;                    // cells each side from INNER_HALF to GROUND_HALF

/** Grid line positions along one axis: 2 m cells near the pad, growing steadily outwards. */
function axisLines() {
  const inner = [];
  for (let v = -INNER_HALF; v <= INNER_HALF + 1e-6; v += INNER_STEP) inner.push(v);
  // geometric growth from INNER_STEP so the cell size has no jump at INNER_HALF
  const span = GROUND_HALF - INNER_HALF;
  let r = 1.05;
  for (let k = 0; k < 60; k++) {
    const sum = (INNER_STEP * r * (Math.pow(r, OUTER_CELLS) - 1)) / (r - 1);
    r *= Math.pow(span / sum, 1 / OUTER_CELLS / 2);
  }
  const outer = [];
  let v = INNER_HALF;
  let step = INNER_STEP;
  for (let k = 0; k < OUTER_CELLS; k++) {
    step *= r;
    v += step;
    outer.push(k === OUTER_CELLS - 1 ? GROUND_HALF : v);
  }
  return [...outer.map((o) => -o).reverse(), ...inner, ...outer];
}

/* sRGB colours read from the owner's reference photos (notes in docs/country.md) */
const C = (hex) => new THREE.Color(hex);
const SOIL_RED = C(0xae5c3a);         // muted dusty red-orange soil
const SOIL_TAUPE = C(0x915940);       // duller red-brown seen across the paddocks
const SAND = C(0xe0b590);             // pale sandy wash
const LATERITE = C(0xb2552e);         // exposed rust-orange bank
const UNDERCUT = C(0x7a3a22);         // shaded, crumbling bank
const GRAVEL = C(0x5c372a);           // dark ironstone gibber lag
const SCALD = C(0xd8bfa0);            // pale sun-baked claypan scald
const STRAW = C(0xb3976b);            // dry spinifex / grass seen from a distance
const GREEN = C(0x7d804c);            // muted olive-gold grass seen from a distance
const CREEK_BED = C(0xab8e74);        // brown to pinkish-tan creek bed
const LAWN = C(0x6f7f3f);             // watered lawn round the houses
const YARD = C(0xa8775a);             // trampled yards and shed apron
const CREEK_BANK = C(0x6e4a34);       // bare crumbling bank faces, leaf litter, shade

const _a = new THREE.Color();
const _b = new THREE.Color();

/** Ground colour at a point, linear RGB written into `out`; also returns landInfo for surface masks. */
function groundColour(x, z, out) {
  const L = landInfo(x, z);
  const tint = soilTint(x, z);
  out.copy(SOIL_RED).lerp(SOIL_TAUPE, THREE.MathUtils.smoothstep(tint, 0.28, 0.76) * 0.85);
  // fine mottle so no two square metres match
  const mott = fbm(x, z, 9, 7, 2);
  out.offsetHSL(0, (mott - 0.5) * 0.08, (mott - 0.5) * 0.06);
  // grass cover from a distance: dry straw and muted olive over the red soil
  _a.copy(STRAW).lerp(GREEN, L.green * 0.48);
  out.lerp(_a, L.cover * 0.34);
  out.lerp(GRAVEL, L.gravel * 0.85);
  out.lerp(SCALD, L.scald * 0.88);
  // washouts: crumbling laterite banks with a shaded undercut, pale sand in the bottom
  if (L.wash > 0.02) {
    const bank = THREE.MathUtils.smoothstep(L.wash, 0.05, 0.45) * (1 - THREE.MathUtils.smoothstep(L.wash, 0.6, 0.85));
    const bed = THREE.MathUtils.smoothstep(L.wash, 0.6, 0.9);
    _b.copy(LATERITE).lerp(UNDERCUT, vnoise(x / 2.5, z / 2.5, 9) * 0.6);
    out.lerp(_b, bank * 0.85);
    out.lerp(SAND, bed * 0.9);
  }
  out.lerp(CREEK_BANK, L.creekBank * 0.8);
  out.lerp(CREEK_BED, L.creekBed);
  // station: watered lawn round the houses, bare trampled yards and shed apron. Tracks and the dam
  // are draped over this ground (tracks.js, station.js), not painted into it.
  out.lerp(LAWN, L.lawn * 0.8);
  out.lerp(YARD, L.bare * 0.75);
  // the old earth multiplied its texture by vertex colours of 0.76 to 1.0; match its brightness so
  // the country is no brighter than before, by day or by night (spec 0002, V9)
  out.multiplyScalar(0.86);
  return L;
}

/** Earth material: shared earth texture for grain (brightness only), world noise against repeats, and per-surface roughness. */
function makeEarthMaterial() {
  const m = new THREE.MeshStandardMaterial({
    map: MATERIALS.earth.map, roughness: 1, metalness: 0, vertexColors: true,
    bumpMap: makeNoiseTexture({ base: '#808080', variation: 120, repeat: 90, seed: 2105 }), bumpScale: 0.5,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSurface;\nvarying vec3 vCountryPos;\nvarying vec2 vEarthSurface;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCountryPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvEarthSurface = aSurface;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCountryPos;
varying vec2 vEarthSurface;
float cHash(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 15731.743); }
float cNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec3 tex = texture2D(map, vMapUv).rgb;
  float lum = dot(tex, vec3(0.299, 0.587, 0.114));
  // the earth texture's mean brightness in linear light is about 0.18
  float grain = clamp(1.0 + (lum - 0.18) * 2.2, 0.7, 1.3);
  vec2 wp = vCountryPos.xz;
  float n = cNoise(wp * 0.31) * 0.55 + cNoise(wp * 1.3 + 7.0) * 0.3 + cNoise(wp * 4.1 - 3.0) * 0.15;
  float fadeN = 1.0 - smoothstep(60.0, 420.0, length(vCountryPos - cameraPosition));
  float scaldM = clamp(vEarthSurface.x, 0.0, 1.0);
  float gibberM = clamp(vEarthSurface.y, 0.0, 1.0);
  // Subtle fine stone speckle on ironstone gibber lag and smoother pale crust on claypan scalds
  float pebble = cNoise(wp * 2.9 + 13.0) * 0.6 + cNoise(wp * 7.3 - 5.0) * 0.4;
  float detail = mix(grain * (0.84 + 0.32 * n), 0.94 + 0.12 * n, scaldM * 0.7);
  detail *= mix(1.0, 0.82 + 0.34 * pebble, gibberM * 0.85);
  diffuseColor.rgb *= mix(1.0, detail, fadeN);
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  {
    vec2 wpR = vCountryPos.xz;
    float rNoise = cNoise(wpR * 0.45 + 19.0) * 0.6 + cNoise(wpR * 2.4 - 11.0) * 0.4;
    float scaldR = clamp(vEarthSurface.x, 0.0, 1.0);
    float gibberR = clamp(vEarthSurface.y, 0.0, 1.0);
    // Dusty red soil is matte (~0.95-1.0); baked claypan scalds catch subtle smoother sheen (~0.78-0.88);
    // desert-varnished ironstone gibber pebbles have mottled micro-sheen (~0.80-0.92).
    float baseRough = clamp(0.95 + 0.05 * rNoise, 0.94, 1.0);
    float clayRough = 0.78 + 0.10 * rNoise;
    float stoneRough = 0.80 + 0.12 * rNoise;
    roughnessFactor = mix(baseRough, clayRough, scaldR);
    roughnessFactor = mix(roughnessFactor, stoneRough, gibberR * 0.85);
  }`);
  };
  m.customProgramCacheKey = () => 'country-earth-2';
  return registerMaterial(m);
}

/** The ground mesh. */
export function buildGround() {
  const lines = axisLines();
  const n = lines.length;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const surface = new Float32Array(n * n * 2);
  const c = new THREE.Color();
  let k = 0;
  for (let j = 0; j < n; j++) {
    const z = lines[j];
    for (let i = 0; i < n; i++) {
      const x = lines[i];
      pos[k * 3] = x;
      pos[k * 3 + 1] = terrainHeight(x, z);
      pos[k * 3 + 2] = z;
      const L = groundColour(x, z, c);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
      surface[k * 2] = L.scald;
      surface[k * 2 + 1] = L.gravel;
      // same texture scale as before: the plane was 1800 m with uv 0..1 and repeat 80
      uv[k * 2] = (x + 900) / 1800;
      uv[k * 2 + 1] = (z + 900) / 1800;
      k++;
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let q = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const d = a + n;
      const e = d + 1;
      // alternate the diagonal so long straight creases do not line up
      if ((i + j) & 1) idx.set([a, d, b, b, d, e], q);
      else idx.set([a, d, e, a, e, b], q);
      q += 6;
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setAttribute('aSurface', new THREE.BufferAttribute(surface, 2));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  const ground = new THREE.Mesh(geom, makeEarthMaterial());
  ground.name = 'CountryGround';
  ground.receiveShadow = true;
  ground.position.y = -0.02;
  return ground;
}
