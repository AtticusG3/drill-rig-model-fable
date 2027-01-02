import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { FINISH_TEXTURES, FINISH_QUALITY, NOISE_SIZE } from './textures.js';

/*
 * Site finishes (stage 5, spec 0002): photo textures, dust, worn paint, rust, mud, oil and grease,
 * added to the standard material by one shader patch.
 *
 * Every finished material shares FINISH_HOOK, so every finished material compiles to the same
 * program family and nothing recompiles at run time. The pad and its edge bank (KIND.pad) compile
 * with FINISH_PAD and hold only the pad's code; every other part leaves the pad's code out. What a surface gets is set by four numbers:
 *
 *   wear  0..1  chipped paint and bright worn edges
 *   rust  0..1  rust spots and streaks running down vertical faces
 *   dirt  0..1  red dust on the lowest metre and on top faces, and grime
 *   kind        see KIND below
 *
 * A material carries them in material.userData.finish (a uniform). Parts that src/merge.js bakes
 * into one painted mesh carry them per vertex (attribute `finish`), so the merge still makes one
 * mesh per owner and the draw calls do not change.
 *
 * Mud, oil and grease follow where they are on a working rig, from fixed places in LAYOUT: wet
 * mud on the drill floor round the rotary and down the substructure, splashed shakers and mud
 * tanks, oil under the pumps, generators and drawworks, grease on the top drive rails, sheaves
 * and wire rope, and thread dope on tool joints. Wet surfaces are smooth and shine; dust is matt.
 *
 * Patterns use the part's own scaled coordinates, so they stay put on moving parts. Height and
 * zones use world position. The pad, mats and deck plate take their colour from the photo sets.
 */

export const KIND = { paint: 0, bare: 1, rubber: 2, rope: 3, mineral: 4, mudFluid: 5, pad: 6, mats: 7, plate: 8, joint: 9, earth: 10, none: 15 };

/** No finish: the part looks as it did before stage 5 (wildlife, calendar props, anything unlisted). */
export const NO_FINISH = [0, 0, 0, KIND.none];

/** A finish: [wear, rust, dirt, kind]. */
export const finish = (wear, rust, dirt, kind = KIND.paint) => [wear, rust, dirt, kind];
export const DEFAULT_FINISH = finish(0.4, 0.35, 0.75, KIND.paint);

/** Encode a finish for the uniform and the per-vertex attribute alike (kind / 16). */
export function encodeFinish(f, out = new THREE.Vector4()) {
  return out.set(f[0], f[1], f[2], f[3] / 16);
}

const n = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** How far the pad mesh in src/environment.js runs past the pad edge, m (terrain is flat to 6 m). */
export const PAD_BLEND = L.padBlend;

const tankX = L.mudTankX, tl = L.mudTankLength, tw = L.mudTankWidth, th = L.mudTankHeight;
const tankZ0 = Math.min(...L.mudTankZs) - tw / 2, tankZ1 = Math.max(...L.mudTankZs) + tw / 2;
const pumpX0 = Math.min(...L.mudPumpXs) - 1.9, pumpX1 = Math.max(...L.mudPumpXs) + 1.9;
const genZ0 = Math.min(...L.generatorZs) - 1.7, genZ1 = Math.max(...L.generatorZs) + 1.7;
const [dwX, dwY, dwZ] = L.drawworksPos;

const GLSL_COMMON = /* glsl */ `
uniform sampler2D finGravelA;
uniform sampler2D finGravelN;
uniform sampler2D finEarthA;
uniform sampler2D finTimberA;
uniform sampler2D finTimberN;
uniform sampler2D finPlateA;
uniform sampler2D finPlateN;
uniform sampler2D finWear;
uniform sampler2D finNoiseT;
uniform sampler2D finPadMask;
uniform vec4 finPadMaskRect;
varying vec3 vFinPos;
varying vec3 vFinN;
varying vec3 vFinLocal;
varying vec3 vFinLocalN;
varying vec2 vFinUv;
varying vec4 vFinP;

// dry red dust is lighter than the dark paints it lies on, so dark tanks look dusty, not murky
const vec3 FIN_DUST = vec3(0.47, 0.2, 0.09);
// drilling mud here is made from the local red clay: a dark wet red-brown, not black like oil
const vec3 FIN_MUD_WET = vec3(0.062, 0.03, 0.016);
const vec3 FIN_MUD_DRY = vec3(0.16, 0.085, 0.045);
// fresh mud on the drill floor: red clay about as light as the deck plate but far more saturated, so
// it reads by colour as a coat of mud, and neither as shade (cool) nor as dust (pale)
const vec3 FIN_MUD_FRESH = vec3(0.115, 0.042, 0.019);
const vec3 FIN_OIL = vec3(0.018, 0.015, 0.012);
const vec3 FIN_GREASE = vec3(0.028, 0.022, 0.015);
const vec3 FIN_STEEL = vec3(0.075, 0.068, 0.06);
const vec3 FIN_RUST = vec3(0.20, 0.065, 0.022);
const vec3 FIN_GRAVEL_TINT = vec3(${n(0.36 / 0.1325)}, ${n(0.19 / 0.05)}, ${n(0.105 / 0.0281)});
const vec3 FIN_EARTH_TINT = vec3(${n(0.45 / 0.2189)}, ${n(0.105 / 0.1009)}, ${n(0.036 / 0.0608)});
const vec3 FIN_TIMBER_TINT = vec3(${n(0.15 / 0.2319)}, ${n(0.135 / 0.1639)}, ${n(0.115 / 0.1005)});
const vec3 FIN_PLATE_TINT = vec3(${n(0.115 / 0.1644)}, ${n(0.112 / 0.1313)}, ${n(0.108 / 0.0972)});

float finHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
/* value noise from the seeded 256 x 256 table in src/finish/textures.js: one filtered fetch, where
   the hashed version took eight hashes and seven mixes. The smoothstep goes into the lookup point,
   so the filter's own blend gives the same smooth noise. G is the next z slice, so 3D noise is the
   two channels mixed by z. The table tiles every 256 units, far beyond any pattern's reach */
float finNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  vec2 rg = textureLod(finNoiseT, (i.xy + vec2(37.0, 17.0) * i.z + f.xy + 0.5) / ${n(NOISE_SIZE)}, 0.0).rg;
  return mix(rg.x, rg.y, f.z);
}
/* 2D noise as the old finNoise(vec3(p, 0.5)) was: the mean of two slices, so it keeps the same
   narrower spread round 0.5 that every threshold below was tuned on */
float finNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 rg = textureLod(finNoiseT, (i + f + 0.5) / ${n(NOISE_SIZE)}, 0.0).rg;
  return (rg.x + rg.y) * 0.5;
}
/* the red earth: photo set sampled twice to hide the repeat, with the colour patches of
   patchNoise() in src/site/terrain.js, so the pad's outer edge and the ground match exactly */
vec3 finGround(vec2 w);
vec3 finEarth(vec2 w, vec2 dx, vec2 dy) {
  vec2 w2 = mat2(0.6, 0.8, -0.8, 0.6) * w + vec2(41.0, 17.0);
  #ifdef FINISH_LITE
  vec3 e = textureGrad(finEarthA, w / 3.0, dx / 3.0, dy / 3.0).rgb;
  #else
  float pick = smoothstep(0.35, 0.65, finNoise2(w * 0.07 + 9.0));
  vec3 e = mix(textureGrad(finEarthA, w / 3.0, dx / 3.0, dy / 3.0).rgb, textureGrad(finEarthA, w2 / 4.3, dx / 4.3, dy / 4.3).rgb, pick);
  #endif
  float detail = dot(e, vec3(0.2126, 0.7152, 0.0722)) / ${n(0.2126 * 0.2189 + 0.7152 * 0.1009 + 0.0722 * 0.0608)};
  return finGround(w) * mix(1.0, detail, 0.75) * (0.92 + 0.16 * finNoise2(w * 0.045 + 7.0));
}
/* the ground beyond the pad as src/environment.js draws it today (canvas noise #b45a34 under the
   same colour patches), so the outer edge of the pad mesh meets it without a line */
vec3 finGround(vec2 w) {
  float a = sin(w.x * 0.013 + 1.7) * cos(w.y * 0.011 - 0.4);
  float b = sin(w.x * 0.037 - w.y * 0.029 + 2.1) * 0.5;
  float c = cos(w.x * 0.071 + w.y * 0.083) * 0.25;
  float p = clamp(0.5 + (a + b + c) * 0.36, 0.0, 1.0);
  return vec3(0.456, 0.102, 0.034) * mix(vec3(1.0, 0.97, 0.94), vec3(0.76, 0.68, 0.62), p);
}
/* distance from p to the segment a..b */
float finSegD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float finBoxSd(vec2 p, vec2 lo, vec2 hi) {
  vec2 c = (lo + hi) * 0.5, e = (hi - lo) * 0.5;
  vec2 d = abs(p - c) - e;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
/* tangent-space normal (x right along u, y along v) on a surface whose u, v run along world tu, tv */
vec3 finNormal(vec4 nr, vec3 nrm, vec3 tu, vec3 tv, float k) {
  vec2 xy = (nr.xy * 2.0 - 1.0) * k;
  return normalize(nrm + tu * xy.x + tv * xy.y);
}

struct FinOut { vec3 color; float alpha; float rough; float roughW; float metal; float metalW; vec3 n; float nW; float ao; };

FinOut finishSurface(vec3 base) {
  FinOut o;
  o.color = base; o.alpha = 1.0; o.rough = 1.0; o.roughW = 0.0; o.metal = 0.0; o.metalW = 0.0; o.n = vec3(0.0, 1.0, 0.0); o.nW = 0.0; o.ao = 1.0;
  vec3 P = vFinPos;
  vec3 N = normalize(vFinN);
  #ifdef DOUBLE_SIDED
    N *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
  o.n = N;
  float kind = floor(vFinP.w * 16.0 + 0.5);
  float wearK = vFinP.x, rustK = vFinP.y, dirtK = vFinP.z;
  // every derivative is taken here, outside branches, where it is defined for the whole quad
  vec3 dpx = dFdx(P), dpy = dFdy(P);
  vec2 dPx = dpx.xz, dPy = dpy.xz;
  vec2 uvF = vFinUv;
  vec2 dux = dFdx(uvF), duy = dFdy(uvF);
  float curv = length(fwidth(N)) / max(length(fwidth(P)), 1e-5);
  vec3 Q = vFinLocal;
  vec3 NL = normalize(vFinLocalN);
  vec3 an = abs(NL);
  vec2 tuv = an.y > max(an.x, an.z) ? Q.xz : (an.x > an.z ? Q.zy : Q.xy);
  vec2 tdx = dFdx(tuv), tdy = dFdy(tuv);
  vec2 suv = vec2(an.x > an.z ? Q.z : Q.x, Q.y * 0.16);
  vec2 sdx = dFdx(suv), sdy = dFdy(suv);
  vec2 muv = (P.xz - finPadMaskRect.xy) / finPadMaskRect.zw;
  vec2 mdx = dPx / finPadMaskRect.zw, mdy = dPy / finPadMaskRect.zw;
  if (kind > 14.5) return o;

  /* ---------------- the pad: gravel, worn tracks, stains, a ragged blend into red earth ----------------
     The pad and its edge bank compile as their own program (FINISH_PAD), and everything else
     without the pad's code: a software renderer runs both sides of a branch, so each part paid for
     the other's code (timed at about 14% of a close view). */
  if (kind > 9.5 && kind < 10.5) {
    o.color = finEarth(P.xz, dPx, dPy);
    o.rough = 1.0; o.roughW = 1.0; o.metal = 0.0; o.metalW = 1.0;
    return o;
  }
  #ifdef FINISH_PAD
  {
    vec2 w = P.xz;
    float mac = finNoise2(w * 0.045) * 0.6 + finNoise2(w * 0.17) * 0.4;
    // two samples at different scale and angle, blended by noise, so the tile repeat does not show
    vec2 w2 = mat2(0.8, -0.6, 0.6, 0.8) * w + vec2(13.7, 5.3);
    #ifdef FINISH_LITE
    float pick = 0.0;
    #else
    float pick = smoothstep(0.45, 0.55, finNoise2(w * 0.11 + 3.1));
    #endif
    vec2 ga = w / 2.0, gb = w2 / 2.9;
    // each sample only where it shows: the blend between them is a narrow band
    vec3 gcol = vec3(0.0);
    vec4 gnr = vec4(0.0);
    if (pick < 1.0) { gcol = textureGrad(finGravelA, ga, dPx / 2.0, dPy / 2.0).rgb; gnr = textureGrad(finGravelN, ga, dPx / 2.0, dPy / 2.0); }
    if (pick > 0.0) {
      gcol = mix(gcol, textureGrad(finGravelA, gb, dPx / 2.9, dPy / 2.9).rgb, pick);
      gnr = mix(gnr, textureGrad(finGravelN, gb, dPx / 2.9, dPy / 2.9), pick);
    }
    gcol = pow(gcol / ${n(0.075)}, vec3(1.25)) * ${n(0.075)} * vec3(${n(Math.pow(0.1325 / 0.075, -0.25))}, ${n(Math.pow(0.05 / 0.075, -0.25))}, ${n(Math.pow(0.0281 / 0.075, -0.25))});
    gcol *= FIN_GRAVEL_TINT * (0.82 + 0.36 * mac);
    // distance outside the pad rectangle, made ragged
    float sd = finBoxSd(w, vec2(${n(-L.siteX / 2)}, ${n(-L.siteZ / 2)}), vec2(${n(L.siteX / 2)}, ${n(L.siteZ / 2)}));
    // the edge wanders by up to 4 m over 10 to 20 m, so no straight run is longer than about 10 m.
    // |rag| is at most 4.6 m, so more than 13 m inside the edge neither term below can see it
    float rag = 0.0;
    if (sd > -13.0) rag = (finNoise2(w * 0.07) - 0.5) * 6.0 + (finNoise2(w * 0.23 + 1.3) - 0.5) * 2.4 + (finNoise2(w * 0.9 + 5.0) - 0.5) * 0.8;
    float toEarth = smoothstep(-1.5, 1.5, sd - 1.0 + rag);
    // red dust blown onto the pad in drifts and near its edge
    float drift = smoothstep(0.55, 0.85, finNoise2(w * 0.06 + 11.0)) * 0.35 + smoothstep(-8.0, 0.0, sd + rag) * 0.45;
    vec3 col = gcol;
    // the red earth only where it shows: two photo samples and two noises saved over most of the pad
    if (max(drift, toEarth) > 0.0) {
      vec3 ecol = finEarth(w, dPx, dPy);
      col = mix(col, ecol * 1.08, drift);
      col = mix(col, ecol, toEarth);
    }
    // the windrow: raised or sloped surface only (stays opaque and gets crest/toe shading below)
    float bank = smoothstep(0.03, 0.25, P.y) + smoothstep(0.985, 0.94, N.y);
    // noise-feathered alpha fade over at least padFeatherMin (3 m nominal) into vertex-colored CountryGround,
    // with a meshEdge safety ramp that reaches 0 before padBlend so the rectangular plane never clips visibly
    float meshEdge = max(abs(w.x) - ${n(L.siteX / 2)}, abs(w.y) - ${n(L.siteZ / 2)});
    float edgeClip = 1.0 - smoothstep(${n(L.padBlend - L.padFeatherMin)}, ${n(L.padBlend - 0.15)}, meshEdge);
    float padFade = smoothstep(-0.5, ${n(-0.5 + Math.max(L.padFeatherMin, 3.0))}, sd + rag);
    o.alpha = bank > 0.0 ? 1.0 : (1.0 - padFade) * edgeClip;
    float rough = mix(mix(0.82, 0.98, gnr.z), 0.97, toEarth);
    // working wear from the mask: tyre tracks, wet mud, oil, contact shade
    vec4 mk = textureGrad(finPadMask, muv, mdx, mdy);
    // each wear layer only where the mask has it: most of the pad has none of them
    float fine = 0.5;
    #ifdef FINISH_LITE
    if (mk.g + bank > 0.0) fine = finNoise2(w * 1.3);
    #else
    if (mk.g + bank > 0.0) fine = finNoise2(w * 1.3) * 0.5 + finNoise2(w * 4.1) * 0.5;
    #endif
    if (mk.r > 0.0) {
      float trk = mk.r * (0.75 + 0.5 * finNoise2(w * vec2(0.6, 2.4)));
      col = mix(col, col * vec3(0.66, 0.62, 0.6) + vec3(0.012, 0.006, 0.003), clamp(trk, 0.0, 1.0));
      rough = mix(rough, 0.86, trk);
    }
    float wet = smoothstep(0.25, 0.75, mk.g * (0.65 + 0.7 * fine));
    if (mk.g > 0.0) {
      /* wet mud on the pad: red clay slurry, a deep saturated red-brown that is lighter than shade and
         much warmer, with a darker wetter core and a satin sheen, so it reads as mud from the
         Overview and not as shadow. A thin dried rim, paler than the gravel, marks its edge */
      float core = smoothstep(0.55, 0.95, mk.g * (0.7 + 0.6 * fine));
      vec3 slurry = mix(vec3(0.16, 0.055, 0.024), vec3(0.085, 0.03, 0.014), core) * (0.88 + 0.24 * fine);
      float rim = smoothstep(0.08, 0.25, mk.g * (0.65 + 0.7 * fine)) * (1.0 - wet);
      col = mix(col, col * vec3(1.12, 1.02, 0.95) + vec3(0.015, 0.008, 0.004), rim * 0.6);
      col = mix(col, slurry, wet * 0.95);
      rough = mix(rough, 0.3 + 0.12 * fine - 0.12 * core, wet);
    }
    if (mk.b > 0.0) {
      // oil: a black, glossy core with a sharp edge, inside a wider ring of soaked, darkened dust.
      // The soaked ring is a warm dark chocolate and the core warm black, so neither reads as the cool
      // blue shade the skids cast
      float oilN = mk.b * (0.7 + 0.6 * finNoise2(w * 0.9 + 4.0));
      float soak = smoothstep(0.05, 0.3, oilN);
      col = mix(col, col * vec3(0.5, 0.38, 0.3), soak * 0.85);
      float oil = smoothstep(0.28, 0.42, oilN);
      col = mix(col, vec3(0.03, 0.02, 0.012) + col * 0.04, oil * 0.95);
      // satin, not mirror: a mirror finish shows the blue sky and reads as water from above
      rough = mix(rough, 0.34, oil);
    }
    col *= 1.0 - mk.a * 0.7;
    o.ao = (1.0 - mk.a * 0.75) * mix(gnr.a * 0.6 + 0.4, 1.0, max(wet, toEarth));
    col *= mix(mix(0.85, 1.0, gnr.a), 1.0, max(wet, toEarth));
    o.color = col;
    o.rough = rough; o.roughW = 1.0; o.metal = 0.0; o.metalW = 1.0;
    float nk = (1.0 - wet * 0.85) * (1.0 - toEarth * 0.5);
    // the surface's own normal, so the pad windrow (src/site/padWindrow.js) keeps its slopes; on the flat pad it is straight up
    o.n = finNormal(gnr, N, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0), 0.9 * nk); o.nW = 1.0;
    // the windrow: loose stones and fines roll to the toe, so the slopes are a little darker and
    // coarser than its crest, which bakes pale in the sun. Only where the surface is raised or sloped
    o.color *= mix(1.0, mix(0.86, 1.14, smoothstep(0.15, ${n(L.padShoulderHeight[1] * 0.85)}, P.y)) * (0.9 + 0.2 * fine), clamp(bank, 0.0, 1.0));
    return o;
  }
  #else

  /* ---------------- everything else ---------------- */
  vec4 wr = textureGrad(finWear, tuv, tdx, tdy);
  float grime = wr.r, rustM = wr.g, chips = wr.b, rustL = wr.a;
  // the large-scale grime and the chips away from edges share one fetch (R and B of the same texel)
  vec4 wrL = textureGrad(finWear, tuv * 0.27 + 0.49, tdx * 0.27, tdy * 0.27);
  float chipsL = wrL.b;
  vec3 col = base;
  float rough = 0.5, roughW = 0.0, metal = 0.0, metalW = 0.0;

  // height above the ground the part stands on (the drill floor inside its footprint)
  bool onFloor = abs(P.x) < ${n(L.floorX / 2 + 0.3)} && abs(P.z) < ${n(L.floorZ / 2 + 0.3)} && P.y > ${n(L.floorY - 0.12)};
  float h = P.y - (onFloor ? ${n(L.floorY)} : 0.0);

  /* surfaces with their own photo set: rig mats (timber), deck plate */
  if (kind > 6.5 && kind < 7.5) {
    vec3 an2 = abs(N);
    bool isTop = an2.y > 0.5;
    vec2 puv = isTop ? P.zx : (an2.x > an2.z ? P.zy : P.xy);
    vec2 pdx = (isTop ? dpx.zx : (an2.x > an2.z ? dpx.zy : dpx.xy)) / 2.25;
    vec2 pdy = (isTop ? dpy.zx : (an2.x > an2.z ? dpy.zy : dpy.xy)) / 2.25;
    vec4 tc = textureGrad(finTimberA, puv / 2.25, pdx, pdy);
    vec4 tn = textureGrad(finTimberN, puv / 2.25, pdx, pdy);
    float cell = finHash(floor(vec3(P.x / 2.45 + 0.5, 0.0, P.z / 8.1 + 0.5)) + 3.0);
    col = tc.rgb * FIN_TIMBER_TINT * (0.8 + 0.4 * cell) * mix(0.8, 1.0, tn.a);
    float smear = smoothstep(0.45, 0.8, finNoise(P * 0.55) * 0.7 + finNoise(P * 2.1) * 0.3);
    col = mix(col, FIN_MUD_DRY * (0.8 + 0.4 * grime), smear * 0.55);
    vec4 mk = textureGrad(finPadMask, muv, mdx, mdy);
    // wet mud lies on the mats round the rig and along the catwalk: the same red clay slurry as on
    // the pad (most of the mud near the rig is on the mats), darker in its wettest core, satin
    float mwN = mk.g * (0.7 + 0.6 * finNoise(P * 0.9));
    float mwet = smoothstep(0.2, 0.6, mwN);
    float mcore = smoothstep(0.55, 0.95, mwN);
    col = mix(col, mix(vec3(0.16, 0.055, 0.024), vec3(0.085, 0.03, 0.014), mcore) * (0.85 + 0.3 * grime), mwet * 0.92);
    col *= 1.0 - mk.a * 0.45;
    rough = mix(mix(0.8, 0.95, tn.z), 0.32 - 0.1 * mcore, mwet); roughW = 1.0; metal = 0.0; metalW = 1.0;
    if (an2.y > 0.5) { o.n = finNormal(tn, N, vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0), 0.8); o.nW = 1.0; }
    dirtK = 0.5;
  } else if (kind > 7.5 && kind < 8.5) {
    // the scan has about 50 lugs across; at 2 m a tile each lug is 4 cm, as on real tread plate
    vec2 puv = P.xz / 2.0;
    vec4 pc = textureGrad(finPlateA, puv, dPx / 2.0, dPy / 2.0);
    vec4 pn = textureGrad(finPlateN, puv, dPx / 2.0, dPy / 2.0);
    col = pc.rgb * FIN_PLATE_TINT * mix(0.75, 1.0, pn.a) * (0.85 + 0.3 * grime);
    rough = mix(0.35, 0.8, pn.z); roughW = 1.0; metal = 0.55; metalW = 1.0;
    if (N.y > 0.5) { o.n = finNormal(pn, N, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0), 1.0); o.nW = 1.0; }
    if (onFloor && h < 0.3 && N.y > 0.5) {
      /* drill floor: boots wear the paint and grime off the lugs along the routes the crew walks
         (stairs, V-door and driller's side to the rotary, and round the rotary itself), and carry
         mud out along them; oily grime gathers round the machines */
      vec2 w = P.xz;
      float wob = (finNoise(P * 0.9 + 3.0) - 0.5) * 0.3;
      // distances to the drawworks skid, the roughneck track and the foot of each mast leg
      float sdW = finBoxSd(w - vec2(${n(dwX)}, ${n(dwZ)}), vec2(-1.8, -1.3), vec2(1.8, 1.3));
      float sdR = finBoxSd(w, vec2(1.4, -0.75), vec2(5.4, 0.75));
      float sdL = length(abs(w) - vec2(${n(L.mastBaseHalfX)}, ${n(L.mastHalfZ)})) - 0.55;
      /* the routes the crew walks, as narrow lines: both stairs (+X at the back, -X at the front) in
         to the rotary, the driller's side (cabin at -X), the setback either side of the V-door lane,
         the V-door lane itself, and a ring round the rotary */
      float dPath = min(min(finSegD(w, vec2(1.6, -0.9), vec2(7.6, -4.5)), finSegD(w, vec2(-1.6, 0.9), vec2(-7.6, 4.5))),
                        min(finSegD(w, vec2(0.0, 2.0), vec2(0.0, 6.0)), finSegD(w, vec2(-1.7, 0.5), vec2(-4.6, 1.6))));
      dPath = min(dPath, min(finSegD(vec2(abs(w.x), w.y), vec2(0.9, 1.5), vec2(1.35, 2.75)), abs(length(w) - 1.9)));
      /* narrow (a boot or two wide) and broken into worn stretches with plainer plate between, so they
         read as wear on the raised tread and not as a pale wash */
      float walk = (1.0 - smoothstep(0.12, 0.3, dPath + wob)) * smoothstep(0.32, 0.55, finNoise(P * 1.4 + 7.0)) * (0.75 + 0.25 * finNoise(P * 3.1));
      // only the raised lugs are rubbed bright; the valleys keep their grime. Where a lug is smaller
      // than a pixel, about half of what a pixel covers is lug top
      float lugFar = smoothstep(0.012, 0.035, max(length(dpx), length(dpy)));
      float lug = mix(smoothstep(0.5, 0.75, pn.a), 0.45, lugFar);
      // rubbed steel: brighter than the grimed plate but well short of white, and no brighter than
      // bare steel in this light, so it reads as wear and not as haze
      vec3 bright = min(col * 1.9 + 0.012, vec3(0.2, 0.193, 0.182)) * (0.85 + 0.3 * grime);
      col = mix(col, bright, walk * lug);
      // boots also keep the valleys clear of dust, which shows the darker steel there
      col *= 1.0 - walk * (1.0 - lug) * 0.25;
      /* off the paths the deck is grimed dark brown: dried mud and oil worked into the plate, so the
         bright paths read against it from the Drill Floor preset. Patchy over a metre or two */
      float nearKit = max(1.0 - smoothstep(0.0, 2.5, min(min(sdW, sdR), sdL)), smoothstep(${n(L.floorX / 2 - 2.0)}, ${n(L.floorX / 2)}, max(abs(w.x), abs(w.y) * ${n(L.floorX / L.floorZ)})));
      float offPath = (1.0 - walk) * smoothstep(0.34, 0.6, finNoise(P * 0.4 + 8.0) * 0.7 + nearKit * 0.45);
      col = mix(col, col * vec3(0.4, 0.33, 0.28), offPath * 0.85);
      // bare steel, but rubbed matt: a polished finish mirrored the sky and read as blue patches
      rough = mix(rough, 0.48, walk * lug); metal = mix(metal, 0.25, walk * lug);
      // dried mud trodden out from the rotary along the same routes
      float trod = walk * (1.0 - smoothstep(2.6, 7.5, length(w))) * smoothstep(0.4, 0.65, finNoise(P * 2.4) * 0.7 + finNoise(P * 8.0) * 0.3);
      col = mix(col, FIN_MUD_DRY * (0.8 + 0.4 * grime), trod * (1.0 - lug * 0.5) * 0.9);
      rough = mix(rough, 0.85, trod);
      // oily grime round the drawworks skid, along the roughneck track, and at the foot of each mast
      // leg, where grease and mud run down the leg and pool on the deck
      float oily = max(max(1.0 - smoothstep(0.2, 1.5, sdW + wob), 1.0 - smoothstep(0.1, 1.1, sdR + wob)), 1.0 - smoothstep(0.1, 1.5, sdL + wob));
      if (oily > 0.0) oily *= smoothstep(0.25, 0.5, finNoise(P * 1.7) * 0.6 + finNoise(P * 6.0) * 0.4);
      col = mix(col, FIN_GREASE * 1.3 + col * 0.08, oily * 0.92);
      rough = mix(rough, 0.25, oily); metal = mix(metal, 0.2, oily);
    }
  }

  // grime mottling breaks up every flat colour, at two scales so it reads as stains, not speckle.
  // Small kit on the drill floor is less than a tile of the large scale, which turned into a soft
  // blur over the whole box, so it keeps mostly the fine scale and gets crisp rust below instead.
  float grimeL = wrL.r;
  float bigK = (onFloor && h < 1.4) ? 0.25 : 1.0;
  col *= 1.0 + ((grime - 0.5) * 0.25 + (grimeL - 0.5) * 0.6 * bigK) * dirtK;

  /* worn paint: chips and bright rubbed edges, from the distance to the face's edge (its uv) */
  vec3 fn = cross(dpx, dpy);
  float fl = length(fn);
  float ed = 1e3;
  float faceMin = 0.0;
  vec3 outward = vec3(0.0);
  float px = max(length(dpx), length(dpy));
  #ifdef FINISH_LITE
  if (false) {
  #else
  if ((kind < 1.5 || kind > 8.5) && fl > 1e-12) {
  #endif
    fn /= fl;
    vec2 uv = uvF;
    float D = dot(dpx, cross(dpy, fn));
    if (abs(D) > 1e-14) {
      vec3 gu = (dux.x * cross(dpy, fn) + duy.x * cross(fn, dpx)) / D;
      vec3 gv = (dux.y * cross(dpy, fn) + duy.y * cross(fn, dpx)) / D;
      float lu = length(gu), lv = length(gv);
      faceMin = min(1.0 / max(lu, 1e-4), 1.0 / max(lv, 1e-4));
      // only flat faces with 0..1 uv have edges here: round parts wrap their uv, and shapes
      // such as extruded decks carry uv in metres
      // (a cylinder's v still ends at its rims, which are real edges)
      bool unit = all(greaterThanEqual(uv, vec2(-0.001))) && all(lessThanEqual(uv, vec2(1.001)));
      float du = (unit && curv < 0.35 && lu > 1e-4) ? min(uv.x, 1.0 - uv.x) / lu : 1e3;
      float dv = (unit && lv > 1e-4) ? min(uv.y, 1.0 - uv.y) / lv : 1e3;
      if (du < dv) { ed = du; outward = (uv.x < 0.5 ? -1.0 : 1.0) * gu / lu; }
      else if (dv < 1e3) { ed = dv; outward = (uv.y < 0.5 ? -1.0 : 1.0) * gv / lv; }
    }
  }
  if (kind < 0.5) {
    float w = 0.018 + 0.05 * chips;
    float aa = clamp(w * 1.5 / max(px, 1e-4), 0.0, 1.0);
    float edgeT = 1.0 - smoothstep(0.0, w, ed);
    // the noise moves the sum by at most 0.2, so below 0.42 there is no chip whatever it is
    float chipS = chips * 0.55 + edgeT * 0.75;
    float chip = 0.0;
    if (wearK > 0.0 && chipS > 0.42) chip = smoothstep(0.62, 0.78, chipS + finNoise(Q * 9.0) * 0.2) * wearK * aa;
    // a few chips away from edges too, where the paint was knocked
    if (wearK > 0.0 && chipsL > 0.7) chip = max(chip, smoothstep(0.7, 0.82, chipsL) * smoothstep(0.55, 0.75, finNoise(Q * 0.9)) * wearK * 0.8);
    vec3 under = mix(FIN_STEEL, FIN_RUST * (0.6 + 0.8 * rustL), clamp(rustK * 1.2 + rustM, 0.0, 1.0));
    col = mix(col, under, chip);
    rough = mix(rough, 0.55, chip); roughW = max(roughW, chip); metal = mix(metal, 0.35, chip); metalW = max(metalW, chip);
    // rubbed edges show lighter paint before they chip
    col = mix(col, min(col * 1.35 + 0.03, vec3(1.0)), edgeT * aa * (1.0 - chip) * wearK * 0.8);
    // sun-faded, chalky paint, strongest on faces turned to the sky and patchy over metres, so it
    // still reads from the overview where the chips are too small to see
    float fadeP = wearK > 0.0 ? 0.65 + 0.7 * finNoise(P * 0.21 + 3.0) : 0.0;
    float fade = wearK * (0.22 + 0.26 * max(N.y, 0.0)) * fadeP;
    // faded paint goes chalky and takes on the red dust, not grey
    col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))) * vec3(1.3, 1.12, 1.0) + vec3(0.03, 0.015, 0.008), fade);
    // rust spots and streaks running down from them on vertical faces
    float vert = 1.0 - smoothstep(0.35, 0.7, abs(N.y));
    float streak = textureGrad(finWear, suv, sdx, sdy).g;
    float rustA = clamp(rustM * 1.4 + streak * 1.6 * vert, 0.0, 1.0) * rustK;
    if (rustA > 0.0) rustA *= smoothstep(0.25, 0.6, finNoise(Q * 0.45));
    col = mix(col, FIN_RUST * (0.55 + 0.9 * rustL), rustA * 0.85);
    // broad rust staining that runs down from top edges and seams, wide enough to see from afar
    float rustB = 0.0;
    if (vert * rustK > 0.0) {
      float runs = smoothstep(0.5, 0.78, finNoise(vec3(Q.x * 1.3 + Q.z * 1.3, Q.y * 0.12, 7.0))) * vert;
      if (runs > 0.0) rustB = runs * rustK * (0.45 + 0.55 * finNoise(P * 0.3 + 1.0));
    }
    col = mix(col, col * vec3(0.6, 0.38, 0.26) + FIN_RUST * 0.55, rustB * 0.8);
    rough = mix(rough, 0.8, rustB); roughW = max(roughW, rustB);
    rough = mix(rough, 0.85, rustA); roughW = max(roughW, rustA);
    // faces at least 0.3 m across only: handrails, posts and gauges stay clean enough to read
    #ifdef FINISH_LITE
    if (false) {
    #else
    if (onFloor && h < 1.4 && rustK > 0.25 && faceMin > 0.3 && curv < 0.35) {
    #endif
      /* painted kit standing on the drill floor (tool boxes, skids, the roughneck base): rust with
         a crisp edge, where it really starts. It creeps up from the foot, where mud and wash water
         stand, grows out of chipped corners and edges, and runs down in narrow tears below them.
         The edge is held to about a pixel, so it stays sharp at every distance. */
      float aaR = clamp(px * 2.5, 0.015, 0.12);
      float foot = 1.0 - smoothstep(0.0, 0.08, h - 0.05 - 0.22 * finNoise(Q * vec3(4.0, 0.6, 4.0)) - 0.12 * chips);
      float edgeR = 1.0 - smoothstep(0.0, w * 2.6, ed);
      float pit = (rustM * 0.9 + chips * 0.4 + edgeR * 0.5 + foot * 0.75) * (0.65 + 0.7 * finNoise(Q * 6.5));
      float sharpR = smoothstep(0.6 - aaR, 0.6 + aaR, pit);
      float tear = smoothstep(0.5 - aaR, 0.5 + aaR, textureGrad(finWear, vec2(suv.x * 2.3, suv.y), sdx * vec2(2.3, 1.0), sdy * vec2(2.3, 1.0)).g * 2.2 * vert) * smoothstep(0.55, 0.7, finNoise(vec3(Q.x * 2.0 + Q.z * 2.0, 0.0, 3.0)));
      float rc = max(sharpR, tear * 0.8) * clamp(rustK * 1.4, 0.0, 1.0);
      col = mix(col, FIN_RUST * (0.5 + 0.9 * rustL) * (0.8 + 0.4 * chips), rc);
      rough = mix(rough, 0.88, rc); roughW = max(roughW, rc); metal = mix(metal, 0.1, rc); metalW = max(metalW, rc);
    }
  }
  // bevel: bend the normal over the last few centimetres of a box edge so edges catch the light
  if (ed < 0.06 && (kind < 1.5)) {
    float bw = 0.03;
    float bend = (1.0 - smoothstep(0.0, bw, ed)) * clamp(bw * 2.5 / max(px, 1e-4), 0.0, 1.0);
    o.n = normalize(N + outward * bend * 1.1); o.nW = 1.0;
  }

  /* kinds */
  if (kind > 2.5 && kind < 3.5) {               // wire rope: greased
    col = FIN_GREASE * (0.8 + 0.5 * grime); rough = 0.3; roughW = 1.0; metal = 0.4; metalW = 1.0; dirtK *= 0.25;
  } else if (kind > 4.5 && kind < 5.5) {        // open mud surface in tanks and the sump
    float rip = finNoise(Q * 3.0) * 0.6 + finNoise(Q * 11.0) * 0.4;
    col = FIN_MUD_WET * (0.85 + 0.5 * rip) + vec3(0.02, 0.012, 0.006) * smoothstep(0.6, 0.9, grime);
    rough = 0.07 + 0.1 * rip; roughW = 1.0; metal = 0.0; metalW = 1.0; dirtK = 0.0;
  } else if (kind > 8.5) {                      // tool joints: thread dope at the ends
    float dope = (1.0 - smoothstep(0.03, 0.12, ed)) * smoothstep(0.3, 0.6, finNoise(Q * 14.0) * 0.5 + 0.5);
    col = mix(col, vec3(0.10, 0.085, 0.06), dope * 0.85);
    rough = mix(rough, 0.32, dope); roughW = max(roughW, dope);
  }

  /* red dust: a thick band on the lowest metre or two (kicked up by wind and trucks), lying on top
     faces, and a thin coat over everything. The band's top edge wanders over metres, so it reads
     as a dust line from the overview; the fine noise only breaks it up close. Matt. */
  float dbig = finNoise(P * 0.32 + 5.0);
  float low = 1.0 - smoothstep(0.0, 1.7, h + (dbig - 0.5) * 0.9);
  low *= onFloor ? 0.45 : 1.0;
  float top = smoothstep(0.55, 0.95, N.y);
  #ifdef FINISH_LITE
  float dn = finNoise(Q * 1.9);
  #else
  float dn = finNoise(Q * 1.9) * 0.6 + finNoise(Q * 6.3) * 0.4;
  #endif
  float dust = clamp(low * 1.05 + top * (0.38 + 0.25 * dbig) + 0.1, 0.0, 1.0);
  dust = smoothstep(0.12, 0.8, dust * (0.55 + dn * 0.8)) * dirtK;
  if (kind > 7.5 && kind < 8.5) dust *= 0.3;      // deck plate: boots keep the walkways clear
  if (kind > 6.5 && kind < 7.5) dust *= 0.35;     // mats: their own dried mud is enough
  if (kind > 1.5 && kind < 2.5) dust *= 0.8;

  /* mud: wet round the rotary, down the substructure, on shakers and mud tanks */
  float rr = length(P.xz);
  float mud = 0.0;
  float floorMud = 0.0;
  if (P.y > ${n(L.floorY - 0.15)} && P.y < ${n(L.floorY + 1.6)}) floorMud = 1.0;
  // |ragF| is under 0.9, so past 5.1 m from the well, or above knee height, there is no mud to draw
  if (floorMud > 0.5 && rr < 5.6 && P.y < ${n(L.floorY + 0.85)}) {
    // a wet film round the rotary with a ragged, fairly sharp edge, up to knee height on parts in it
    float hf = P.y - ${n(L.floorY)};
    float ragF = (finNoise(P * 1.3) - 0.5) * 1.3 + (finNoise(P * 4.6) - 0.5) * 0.45;
    // the film reaches further towards the V-door (+Z), where stands come in wet and drain
    float rrF = length(vec2(P.x, P.z > 0.0 ? P.z * 0.72 : P.z));
    float film = 1.0 - smoothstep(2.9, 3.15, rrF + ragF * 0.8);
    float lowF = 1.0 - smoothstep(0.12, 0.85, hf);
    // splashes thrown out when a connection is broken: small sharp spots, thinning with distance
    float sw = clamp(px * 3.0, 0.025, 0.2);
    float sn = finNoise(P * 5.5) * 0.75 + finNoise(P * 1.2 + 2.0) * 0.35;
    float drops = smoothstep(0.76 - sw, 0.76 + sw, sn) * (1.0 - smoothstep(2.6, 4.6, rr + ragF));
    mud = max(film * 0.95, drops * 0.85) * lowF;
  } else if (P.y < ${n(L.floorY - 0.15)} && rr < 4.2) {
    float run = smoothstep(0.5, 0.72, finNoise(vec3(P.x * 3.2, P.y * 0.3, P.z * 3.2)) * 0.8 + finNoise(P * 5.0) * 0.2);
    mud = run * (1.0 - smoothstep(2.2, 3.6, rr)) * 0.95;
    mud = max(mud, (1.0 - smoothstep(0.0, 0.5, h)) * (1.0 - smoothstep(2.5, 4.2, rr)));
  }
  vec2 tz = vec2(${n(tankX - tl / 2 - 0.6)}, ${n(tankX + tl / 2 + 0.6)});
  float inShaker = step(tz.x, P.x) * step(P.x, tz.y) * step(${n(L.shakerTankZ - tw / 2 - 0.8)}, P.z) * step(P.z, ${n(L.shakerTankZ + tw / 2 + 0.8)});
  float inTanks = step(tz.x, P.x) * step(P.x, tz.y) * step(${n(tankZ0 - 0.6)}, P.z) * step(P.z, ${n(tankZ1 + 0.6)});
  if (inShaker + inTanks > 0.5) {
    float splat = smoothstep(0.5, 0.75, finNoise(P * 2.6) * 0.65 + finNoise(P * 9.0) * 0.35);
    float upper = smoothstep(${n(th - 1.6)}, ${n(th + 0.2)}, P.y);
    float topM = smoothstep(0.5, 0.9, N.y) * step(${n(th - 0.3)}, P.y);
    float streaks = (1.0 - smoothstep(0.35, 0.7, abs(N.y))) * smoothstep(0.55, 0.8, finNoise(vec3(P.x * 2.5 + P.z * 2.5, P.y * 0.25, 0.0)));
    float s = inShaker > 0.5 ? max(splat * 0.95 * smoothstep(${n(th - 2.2)}, ${n(th)}, P.y), streaks * 0.8) : max(max(topM * splat, streaks * upper * 0.7), splat * upper * 0.35);
    mud = max(mud, s);
  }
  mud = clamp(mud, 0.0, 1.0);

  /* oil under the pumps, generators and drawworks */
  float oil = 0.0;
  float sdP = finBoxSd(P.xz, vec2(${n(pumpX0)}, ${n(L.mudPumpZ - 4.2)}), vec2(${n(pumpX1)}, ${n(L.mudPumpZ + 4.2)}));
  float sdG = finBoxSd(P.xz, vec2(${n(L.generatorX - 6.3)}, ${n(genZ0)}), vec2(${n(L.generatorX + 6.3)}, ${n(genZ1)}));
  float sdD = finBoxSd(P.xz - vec2(${n(dwX)}, ${n(dwZ)}), vec2(-2.2, -2.0), vec2(2.2, 2.0));
  float onPadLow = 1.0 - smoothstep(0.1, 0.9, h);
  oil = max((1.0 - smoothstep(0.0, 1.2, sdP)) * onPadLow, (1.0 - smoothstep(0.0, 1.0, sdG)) * onPadLow);
  if (onFloor) oil = max(oil, (1.0 - smoothstep(0.0, 1.4, sdD)) * (1.0 - smoothstep(0.0, 0.7, h)));
  if (oil > 0.0) oil *= smoothstep(0.3, 0.6, finNoise(P * 1.2) * 0.7 + finNoise(P * 4.0) * 0.3);

  /* grease: top drive guide rails, crown and block sheaves */
  float grease = 0.0;
  vec2 rl = vec2(abs(P.x) - ${n(L.guideRailX)}, P.z - (${n(L.guideRailZ)}));
  if (P.y > ${n(L.floorY + 0.8)} && P.y < ${n(L.crownUndersideY)}) grease = (1.0 - smoothstep(0.1, 0.2, length(rl))) * 0.9;
  if (kind > 0.5 && kind < 1.5 && abs(P.x) < 1.6 && abs(P.z) < 1.6 && P.y > ${n(L.crownUndersideY - 1.5)}) grease = max(grease, 0.8 * smoothstep(0.3, 0.6, finNoise(Q * 6.0)));
  /* the mast: grease flung off the crown sheaves runs down the members under them, the guide rails
     carry a greasy band either side where the top drive dolly rides, and the members that frame the
     block's path and the setback lane are rubbed and grimed by the block, pipe and hoses. Red dust
     settles on top of every horizontal member. All placed by position (the mast is one merged
     mesh per material), so nothing here costs a draw call */
  float mastZone = 0.0;
  // from the floor up: the bottom metre of the legs takes the mud thrown up from the floor
  if (P.y > ${n(L.floorY + 0.05)} && P.y < ${n(L.mastTopY + 3.0)} && abs(P.x) < ${n(L.mastBaseHalfX + 0.6)} && abs(P.z) < ${n(L.mastHalfZ + 0.6)}) {
    mastZone = 1.0;
    float fromTop = ${n(L.crownUndersideY)} - P.y;
    // drips: narrow runs under the sheave line, longest near the crown, fading over 12 m
    float under = (1.0 - smoothstep(0.0, 12.0, fromTop)) * (1.0 - smoothstep(1.2, 2.6, length(P.xz - vec2(0.0, -0.2))));
    if (under > 0.0) {
      float runN = finNoise(vec3(P.x * 7.0 + P.z * 7.0, P.y * 0.35, 1.7));
      grease = max(grease, smoothstep(0.58, 0.66, runN) * under * 0.85);
    }
    // guide rail faces where the dolly rollers run: a dark greasy band down the whole rail
    float railBand = (1.0 - smoothstep(0.16, 0.42, length(rl))) * step(${n(L.floorY + 1.0)}, P.y);
    if (railBand > 0.0) grease = max(grease, railBand * (0.85 + 0.15 * finNoise(P * vec3(3.0, 0.3, 3.0))));
  }
  /* rubbed and grimed by the travelling block, pipe and hoses: the lower mast members round the
     well centre lane, and the V-door face where stands swing in and out */
  float lane = 0.0;
  if (mastZone > 0.5) {
    float nearWell = 1.0 - smoothstep(1.9, 3.0, length(P.xz));
    float vdoor = (1.0 - smoothstep(0.0, 0.7, abs(P.z - ${n(L.mastHalfZ)}))) * (1.0 - smoothstep(${n(L.floorY + 2.0)}, ${n(L.monkeyBoardY + 2.0)}, P.y)) * (1.0 - smoothstep(1.6, 3.4, abs(P.x)));
    lane = max(nearWell, vdoor * 0.8) * step(${n(L.floorY + 1.2)}, P.y);
    if (lane > 0.0) lane *= smoothstep(0.35, 0.65, finNoise(Q * 2.2) * 0.6 + finNoise(Q * 7.5) * 0.4);
  }
  /* grease and black grime on the drill floor machines, where parts turn or slide: the rotary
     housing and bushing, the drawworks drum ends, bearings and brake, and the roughneck's carriage,
     track and jaws. Only parts down in the machines, not the rails or anything at eye height */
  if (onFloor && kind < 1.5 && h < 2.4) {
    float rot = (1.0 - smoothstep(1.3, 1.75, rr)) * (1.0 - smoothstep(0.3, 0.9, h));
    float sdDw = finBoxSd(P.xz - vec2(${n(dwX)}, ${n(dwZ)}), vec2(-1.7, -2.2), vec2(1.7, 1.25));
    float dw = (1.0 - smoothstep(-0.1, 0.25, sdDw)) * (1.0 - smoothstep(1.2, 2.2, h)) * (0.55 + 0.45 * (1.0 - smoothstep(0.0, 0.25, abs(abs(P.z - ${n(dwZ)}) - 0.85))));
    float sdRn = finBoxSd(P.xz, vec2(1.2, -0.8), vec2(5.6, 0.8));
    float rn = (1.0 - smoothstep(-0.1, 0.2, sdRn)) * (1.0 - smoothstep(0.5, 1.6, h));
    vec2 legF = abs(P.xz) - vec2(${n(L.mastBaseHalfX)}, ${n(L.mastHalfZ)});
    float boot = (1.0 - smoothstep(0.5, 1.0, length(legF))) * (1.0 - smoothstep(0.12, 0.45, h));
    float mach = max(max(rot * 0.9, max(dw * 0.8, rn * 0.75)), boot * 0.8);
    // larger patches, and heavier towards the foot of each part, where it runs down and collects
    if (mach > 0.0) grease = max(grease, mach * smoothstep(0.42, 0.62, finNoise(Q * 2.2) * 0.7 + finNoise(Q * 7.0) * 0.3 + (1.0 - smoothstep(0.05, 0.6, h)) * 0.35));
  }
  if (grease > 0.0) grease *= 0.7 + 0.3 * finNoise(Q * 8.0);

  // apply: dust first, then the wet and oily layers over it
  float dry = 1.0 - max(max(mud, oil), grease);
  dust *= dry;
  col = mix(col, FIN_DUST * (0.85 + 0.3 * grime) * (0.85 + 0.3 * dn), dust * 0.82);
  rough = mix(rough, 0.95, dust); roughW = max(roughW, dust); metal = mix(metal, 0.0, dust); metalW = max(metalW, dust);
  vec3 mudCol = mix(FIN_MUD_WET, mix(FIN_MUD_FRESH * vec3(0.9, 0.95, 1.0), FIN_MUD_WET * 1.3, 1.0 - smoothstep(1.2, 2.4, rr)), floorMud);
  col = mix(col, mudCol * (0.8 + 0.4 * dn), mud * 0.95);
  // wet clay on the open deck is satin, not a mirror: at a mirror finish it showed the sky and
  // read as blue-grey patches rather than mud
  rough = mix(rough, mix(0.05 + 0.1 * dn, 0.42 + 0.12 * dn, floorMud), mud); roughW = max(roughW, mud); metal = mix(metal, 0.0, mud); metalW = max(metalW, mud);
  col = mix(col, FIN_OIL + col * 0.15, oil * 0.82);
  rough = mix(rough, 0.32, oil); roughW = max(roughW, oil);
  col = mix(col, FIN_GREASE, grease);
  rough = mix(rough, 0.25, grease); roughW = max(roughW, grease);
  if (mastZone > 0.5 && kind < 1.5) {
    /* mast: the white paint goes a dusty warm grey over the whole height, as red dust and exhaust
       film settle on it; more on the lower bays, which the floor work splashes. Every horizontal
       member carries a line of red dust on top, which is what reads from the overview. Kept off
       the yellow and red marked parts: only light, unsaturated paint (the white mast) takes it */
    float sat = max(base.r, max(base.g, base.b)) - min(base.r, min(base.g, base.b));
    float light = smoothstep(0.3, 0.5, dot(base, vec3(0.3, 0.59, 0.11))) * (1.0 - smoothstep(0.08, 0.2, sat));
    float hm = P.y - ${n(L.floorY)};
    // the film, runs and dust as before, from 1.2 m up; below that only the mud on the legs
    float upper = step(1.2, hm);
    light *= mix(1.0 - smoothstep(0.45, 0.7, length(abs(P.xz) - vec2(${n(L.mastBaseHalfX)}, ${n(L.mastHalfZ)}))), 1.0, upper);
    if (light > 0.0) {
    // the white paint sits high in the tone curve, so a light film hardly shows in sun: the film has
    // to take the paint well down, to a dusty grey-beige, to read at all
    // the film is patchy bay by bay (noise over about 6 m of height), so the mast is not one even grey
    float bayN = finNoise(vec3(P.x * 0.15, P.y * 0.17, P.z * 0.15) + 2.0);
    float film = (0.58 + 0.3 * (1.0 - smoothstep(2.0, 20.0, hm))) * (0.45 + 1.0 * bayN);
    float vertM = 1.0 - smoothstep(0.3, 0.6, abs(N.y));
    // narrow runs of grime down the legs from every node, where rain carries the dust
    float tears = smoothstep(0.62, 0.7, finNoise(vec3(Q.x * 9.0 + Q.z * 9.0, Q.y * 0.4, 5.0))) * vertM;
    col = mix(col, col * vec3(0.46, 0.4, 0.34) + vec3(0.006, 0.003, 0.001), clamp(film + tears * 0.35, 0.0, 1.0) * light * upper * (1.0 - grease));
    /* rust runs: orange-brown streaks down the vertical faces below every ring of the mast, where
       water stands in the joints and the paint has cracked. Ring every ${n((L.mastTopY - L.mastBaseY) / L.mastBays)} m; a run is longest just
       under the joint and fades over about 2.5 m. Wide and saturated enough to show as rust-coloured
       flecks on the legs from the opening view, where a leg is about 3 pixels wide */
    float belowRing = (1.0 - fract((P.y - ${n(L.mastBaseY)}) / ${n((L.mastTopY - L.mastBaseY) / L.mastBays)})) * ${n((L.mastTopY - L.mastBaseY) / L.mastBays)};
    // each run's length is its own (noise along the leg), from about 1 to 3 m
    float runN = finNoise(vec3(Q.x * 3.4 + Q.z * 3.4, 0.0, 9.0));
    // and it fades in over the first 0.4 m under the joint, so it does not start with a hard line
    float runLen = (1.0 - smoothstep(0.1, 1.2 + 2.0 * runN, belowRing)) * smoothstep(0.0, 0.4, belowRing);
    float rustRun = 0.0;
    if (runLen * vertM * upper > 0.0) rustRun = smoothstep(0.5, 0.58, finNoise(vec3(Q.x * 3.4 + Q.z * 3.4, Q.y * 0.15, 9.0))) * runLen * vertM;
    col = mix(col, FIN_RUST * (1.25 + 0.6 * dn) + vec3(0.03, 0.008, 0.0), rustRun * 0.9 * light * (1.0 - grease));
    rough = mix(rough, 0.85, rustRun * light); roughW = max(roughW, rustRun * light);
    /* below the crown: the top bays are black and brown with grease flung off the sheaves and with
       rust, as on every working mast, so the top of the mast reads darker than its middle */
    float fromCrown = ${n(L.crownUndersideY)} - P.y;
    float crownG = (1.0 - smoothstep(2.0, 11.0, fromCrown)) * step(-3.0, fromCrown);
    if (crownG > 0.0) {
      float cg = crownG * (0.6 + 0.4 * finNoise(vec3(Q.x * 3.0 + Q.z * 3.0, Q.y * 0.5, 4.0)));
      col = mix(col, mix(FIN_GREASE * 1.6, FIN_RUST * 0.7, 0.15 + 0.25 * dn), cg * 0.9 * light);
      rough = mix(rough, 0.35, cg * light); roughW = max(roughW, cg * light);
    }
    /* the foot of the legs: red mud and dust thrown up from the floor, up to about 2.5 m with a
       ragged top, heaviest on the lowest metre */
    // only on the legs (within 0.7 m of a corner line), not the pipes, braces and kit between them
    float onLeg = 1.0 - smoothstep(0.45, 0.7, length(abs(P.xz) - vec2(${n(L.mastBaseHalfX)}, ${n(L.mastHalfZ)})));
    float footM = 0.0;
    if (onLeg > 0.0 && hm < 2.2) {
      float splash = smoothstep(0.35, 0.6, finNoise(Q * vec3(3.0, 1.2, 3.0) + 6.0));
      // solid up to about a metre (ragged top), splashes above that to about two metres
      float solid = 1.0 - smoothstep(0.7, 1.1, hm + (finNoise(vec3(Q.x * 1.7 + Q.z * 1.7, 0.0, 6.0)) - 0.5) * 0.6);
      footM = max(solid, splash * (1.0 - smoothstep(1.2, 2.1, hm))) * onLeg;
    }
    col = mix(col, mix(FIN_MUD_DRY * 0.9, FIN_MUD_WET * 1.6, smoothstep(0.7, 1.0, footM)) * (0.85 + 0.3 * dn), footM * 0.9 * light);
    rough = mix(rough, 0.75, footM * light); roughW = max(roughW, footM * light);
    float topDust = smoothstep(0.35, 0.8, N.y) * (0.55 + 0.45 * finNoise(Q * 4.0)) * upper;
    col = mix(col, FIN_DUST * (0.9 + 0.2 * dn), topDust * 0.85 * light * (1.0 - grease));
    rough = mix(rough, 0.9, topDust * light); roughW = max(roughW, topDust * light);
    // black grime where the block, pipe and hoses rub the members (mast paint only: the top drive
    // and other yellow kit in the same space keep their own finish)
    float rub = lane * light * (1.0 - grease);
    col = mix(col, FIN_GREASE * 2.2 + col * 0.15, rub * 0.8);
    rough = mix(rough, 0.4, rub); roughW = max(roughW, rub);
    }
  }

  // ground occlusion: the sky is hidden from the lowest part of anything standing on the pad
  o.ao = mix(0.55, 1.0, smoothstep(0.0, 0.9, h));
  o.color = col; o.rough = rough; o.roughW = roughW; o.metal = metal; o.metalW = metalW;
  return o;
  #endif
}
`;

const VERT_PARS = /* glsl */ `
varying vec3 vFinPos;
varying vec3 vFinN;
varying vec3 vFinLocal;
varying vec3 vFinLocalN;
varying vec2 vFinUv;
varying vec4 vFinP;
#ifdef FINISH_VERTEX
  attribute vec4 finish;
#else
  uniform vec4 finishParams;
#endif
`;

const VERT_MAIN = /* glsl */ `
  {
    mat4 finM = modelMatrix;
    #ifdef USE_INSTANCING
      finM = modelMatrix * instanceMatrix;
    #endif
    #ifdef USE_BATCHING
      finM = finM * batchingMatrix;
    #endif
    vFinPos = (finM * vec4(transformed, 1.0)).xyz;
    vec3 finS = vec3(length(finM[0].xyz), length(finM[1].xyz), length(finM[2].xyz));
    vFinLocal = transformed * finS;
    vFinLocalN = objectNormal / max(finS, vec3(1e-6));
    vFinUv = uv;
    vFinN = inverseTransformDirection(transformedNormal, viewMatrix);
    #ifdef FINISH_VERTEX
      vFinP = finish;
    #else
      vFinP = finishParams;
    #endif
  }
`;

let padMaskUniforms = null;
/** The pad mask (src/finish/padMask.js) and its world rectangle [x0, z0, width, depth]. */
export const PAD_MASK = {
  map: { value: (() => {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    t.needsUpdate = true;
    return t;
  })() },
  rect: { value: new THREE.Vector4(-1, -1, 2, 2) },
};
padMaskUniforms = PAD_MASK;

function patch(shader, perVertex) {
  Object.assign(shader.uniforms, {
    finGravelA: FINISH_TEXTURES.gravelAlbedo, finGravelN: FINISH_TEXTURES.gravelNr,
    finEarthA: FINISH_TEXTURES.earthAlbedo,
    finTimberA: FINISH_TEXTURES.timberAlbedo, finTimberN: FINISH_TEXTURES.timberNr,
    finPlateA: FINISH_TEXTURES.plateAlbedo, finPlateN: FINISH_TEXTURES.plateNr,
    finWear: FINISH_TEXTURES.wear, finNoiseT: FINISH_TEXTURES.noise,
    finPadMask: padMaskUniforms.map, finPadMaskRect: padMaskUniforms.rect,
  });
  if (perVertex) shader.defines = { ...(shader.defines || {}), FINISH_VERTEX: '' };
  if (FINISH_QUALITY.lite) shader.defines = { ...(shader.defines || {}), FINISH_LITE: '' };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_MAIN}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL_COMMON}`)
    .replace('#include <color_fragment>', '#include <color_fragment>\n\tFinOut fin = finishSurface(diffuseColor.rgb);\n\tdiffuseColor.rgb = fin.color;\n\tdiffuseColor.a *= fin.alpha;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, fin.rough, fin.roughW);\n\tmetalnessFactor = mix(metalnessFactor, fin.metal, fin.metalW);')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tif (fin.nW > 0.0) normal = normalize((viewMatrix * vec4(fin.n, 0.0)).xyz);')
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= fin.ao;\n\treflectedLight.indirectSpecular *= mix(1.0, fin.ao, 0.7);');
}

/**
 * Phones get a lighter shader (FINISH_LITE): one gravel and earth sample instead of two, one
 * noise octave for the pad's fine wear and the dust, no worn-edge or bevel work and no crisp rust
 * on the floor kit (its edges and fine noise are too small to see on a phone screen). Set before the first frame (src/finish/textures.js does it).
 */
export { FINISH_QUALITY };

/** The one onBeforeCompile shared by every material finished from a uniform. src/merge.js tests for it. */
export function FINISH_HOOK(shader) {
  shader.uniforms.finishParams = this.userData.finishUniform;
  patch(shader, false);
  if (isPad(this)) shader.defines = { ...(shader.defines || {}), FINISH_PAD: '' };
}
const isPad = (m) => !!(m.userData.finish && m.userData.finish[3] === KIND.pad);

/** onBeforeCompile for src/merge.js's shared painted material: finish per vertex. */
export function patchMergedFinish(shader) {
  patch(shader, true);
}

/** Give a material a finish. Safe to call again with a new finish (no recompile). */
export function setFinish(material, f) {
  if (!material.isMeshStandardMaterial) return material;
  material.userData.finish = f;
  // parts without uv read the middle of the face, away from its edges
  material.defaultAttributeValues = { ...(material.defaultAttributeValues || {}), uv: [0.5, 0.5] };
  if (!material.userData.finishUniform) material.userData.finishUniform = { value: new THREE.Vector4() };
  const wasPad = material.userData.finishPad;
  material.userData.finishPad = isPad(material);
  encodeFinish(f, material.userData.finishUniform.value);
  // moving to or from the pad's program is the one change that needs a recompile
  if (wasPad !== undefined && wasPad !== material.userData.finishPad) material.needsUpdate = true;
  if (material.onBeforeCompile !== FINISH_HOOK) {
    material.onBeforeCompile = FINISH_HOOK;
    material.customProgramCacheKey = finishCacheKey;
    material.needsUpdate = true;
  }
  return material;
}
function finishCacheKey() {
  return (FINISH_QUALITY.lite ? 'finish-u-lite' : 'finish-u') + (isPad(this) ? '-pad' : '');
}

/** True when the material carries the shared finish hook (and nothing else in onBeforeCompile). */
export const hasFinishHook = (m) => m.onBeforeCompile === FINISH_HOOK;

