/*
 * Ground of the country around the pad: one mesh, finest near the pad and coarser towards the
 * horizon, coloured per vertex from the land model in land.js. The material keeps the shared earth
 * texture for fine grain but uses only its brightness, so the vertex colours set the hue, and adds
 * world-space noise so no tile repeat shows.
 */
import * as THREE from 'three';
import { registerMaterial, MATERIALS, makeNoiseTexture } from '../../materials.js';
import { IS_TOUCH } from '../../scene.js';
import { FINISH_TEXTURES, NOISE_SIZE } from '../../finish/textures.js';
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
const SOIL_RED = C(0xb85a33);         // general red-orange soil (as the old earth, which matched the photos)
const SOIL_TAUPE = C(0x9c5a3c);       // duller red-brown seen across the paddocks
const SAND = C(0xe0b590);             // pale sandy wash
const LATERITE = C(0xb2552e);         // exposed rust-orange bank
const UNDERCUT = C(0x7a3a22);         // shaded, crumbling bank
const GRAVEL = C(0x7e4430);           // dark ironstone gravel lag
const SCALD = C(0xc89670);            // pale buff scald
const STRAW = C(0xa88a5c);            // dry grass seen from a distance
const GREEN = C(0x7f7f48);            // green-gold grass seen from a distance
const CREEK_BED = C(0xab8e74);        // brown to pinkish-tan creek bed
const LAWN = C(0x6f7f3f);             // watered lawn round the houses
const YARD = C(0xa8775a);             // trampled yards and shed apron
const CREEK_BANK = C(0x6e4a34);       // bare crumbling bank faces, leaf litter, shade

const _a = new THREE.Color();
const _b = new THREE.Color();

/** Ground colour at a point, linear RGB written into `out`. */
function groundColour(x, z, out) {
  const L = landInfo(x, z);
  const tint = soilTint(x, z);
  out.copy(SOIL_RED).lerp(SOIL_TAUPE, THREE.MathUtils.smoothstep(tint, 0.3, 0.75) * 0.8);
  // fine mottle so no two square metres match
  const mott = fbm(x, z, 9, 7, 2);
  out.offsetHSL(0, (mott - 0.5) * 0.08, (mott - 0.5) * 0.06);
  // grass cover from a distance: straw and green-gold over the red
  _a.copy(STRAW).lerp(GREEN, L.green * 0.7);
  out.lerp(_a, L.cover * 0.3);
  out.lerp(GRAVEL, L.gravel * 0.75);
  out.lerp(SCALD, L.scald * 0.7);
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
  return out;
}

/** Earth material: shared earth texture for grain (brightness only), world noise against repeats. */
function makeEarthMaterial() {
  // procedural noise maps do not need 8x anisotropic filtering: bumpMap is sampled 3x per pixel
  // by dHdxy_fwd() and earth.map is only used by CountryGround (matches finish/textures.js tiers)
  const earthMap = MATERIALS.earth.map;
  if (earthMap) earthMap.anisotropy = IS_TOUCH ? 1 : 2;
  const bumpMap = makeNoiseTexture({ base: '#808080', variation: 120, repeat: 90, seed: 2105 });
  bumpMap.anisotropy = 1;
  const m = new THREE.MeshStandardMaterial({
    map: earthMap, roughness: 1, metalness: 0, vertexColors: true,
    bumpMap, bumpScale: 0.5,
  });
  const invNoise = (1 / NOISE_SIZE).toFixed(8);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCountryNoise = FINISH_TEXTURES.noise;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCountryPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCountryPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uCountryNoise;
varying vec3 vCountryPos;`)
      .replace('#include <map_fragment>', `
float countryDist = length(vCountryPos - cameraPosition);
#ifdef USE_MAP
  float fadeN = 1.0 - smoothstep(60.0, 420.0, countryDist);
  if (fadeN > 0.001) {
    vec3 tex = texture2D(map, vMapUv).rgb;
    float lum = dot(tex, vec3(0.299, 0.587, 0.114));
    // the earth texture's mean brightness in linear light is about 0.18
    float grain = clamp(1.0 + (lum - 0.18) * 2.2, 0.7, 1.3);
    vec2 wp = vCountryPos.xz;
    float n = texture2D(uCountryNoise, wp * ${(0.31 / NOISE_SIZE).toFixed(8)}).r * 0.55
            + texture2D(uCountryNoise, (wp * 1.3 + 7.0) * ${invNoise}).r * 0.3
            + texture2D(uCountryNoise, (wp * 4.1 - 3.0) * ${invNoise}).r * 0.15;
    diffuseColor.rgb *= mix(1.0, grain * (0.84 + 0.32 * n), fadeN);
  }
#endif`)
      .replace('#include <normal_fragment_maps>', `
#ifdef USE_BUMPMAP
  // bump texels are ~3.9 cm wide and mipmap to flat grey past ~90 m; fade out and skip dHdxy_fwd()
  float bumpFade = 1.0 - smoothstep(90.0, 160.0, countryDist);
  if (bumpFade > 0.001) {
    normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd() * bumpFade, faceDirection );
  }
#endif`);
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
  const c = new THREE.Color();
  let k = 0;
  for (let j = 0; j < n; j++) {
    const z = lines[j];
    for (let i = 0; i < n; i++) {
      const x = lines[i];
      pos[k * 3] = x;
      pos[k * 3 + 1] = terrainHeight(x, z);
      pos[k * 3 + 2] = z;
      groundColour(x, z, c);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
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
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  const ground = new THREE.Mesh(geom, makeEarthMaterial());
  ground.name = 'CountryGround';
  ground.receiveShadow = true;
  ground.position.y = -0.02;
  return ground;
}
