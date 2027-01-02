import * as THREE from 'three';

/*
 * Night layers for the sky dome shader in src/environment.js: the Milky Way and the moon.
 * The stars themselves are a separate point layer (src/sky/nightSky.js).
 *
 * The dome is a fixed sphere round the well, so directions for these layers come from the camera
 * (vWorld - cameraPosition), not the dome's own normal: the orbit camera can stand 500 m from the
 * centre and the dome normal would then be up to 30 degrees off.
 *
 * Inputs the dome shader already has: night (0 by day, 1 at full dark), glow (dusk), moonDir.
 * src/sky/nightSky.js sets the uniforms below every time the site clock moves.
 */
const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK.needsUpdate = true;

export function skyNightUniforms() {
  return {
    mwMap: { value: BLACK },
    mwStrength: { value: 0 },                    // 0 leaves the Milky Way off (the reflection bake)
    worldToGal: { value: new THREE.Matrix3() },  // world direction to galactic
    moonLight: { value: new THREE.Vector3(0, 1, 0) },   // from the moon toward the sun, world
    moonIllum: { value: 0 },                     // lit fraction of the disc
    moonWash: { value: 0 },                      // how much the moon brightens the sky, 0..1
    moonRadius: { value: 0.0050 },               // radians; the real moon is 0.0045
  };
}

export const SKY_NIGHT_VERTEX = 'varying vec3 vWorld;';
export const SKY_NIGHT_VERTEX_MAIN = 'vWorld = (modelMatrix * vec4(position, 1.0)).xyz;';

export const SKY_CLOUD_GLSL = /* glsl */ `
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.5; float s = 0.0;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
        return s;
      }
      vec2 cloudUv(vec3 d, vec2 w, float t) { return d.xz / (d.y + 0.14) * 1.5 - w * t * 0.012; }
      float cloudCover(vec2 uv, float dy, float amount) {
        return smoothstep(1.0 - amount, 1.0 - amount + 0.26, fbm(uv)) * smoothstep(0.015, 0.2, dy) * 0.92;
      }
`;

export const SKY_EXTINCTION_GLSL = /* glsl */ `
      float skyExtinctionMag(float vy) {
        float alt = max(vy, 0.0);
        float airmass = 1.0 / (alt + 0.025 * exp(-11.0 * alt));
        return 0.16 * min(airmass - 1.0, 4.0);
      }
`;

export const SKY_NIGHT_GLSL = /* glsl */ `
      uniform sampler2D mwMap; uniform float mwStrength; uniform mat3 worldToGal;
      uniform vec3 moonLight; uniform float moonIllum; uniform float moonWash; uniform float moonRadius;
      varying vec3 vWorld;
      float skyHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 23758.5453); }
      float skyNoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x), mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      ${SKY_EXTINCTION_GLSL}
      /** Milky Way and moon for view direction v (unit, world), under cloud cover 0..1. */
      vec3 nightSky(vec3 col, vec3 v, float cover) {
        float up = smoothstep(-0.004, 0.03, v.y);
        // extinction: the same as the stars in src/sky/nightSky.js, 0.16 magnitudes per airmass and
        // no more dimming past 5 airmasses (0.921 turns magnitudes into a natural exponent)
        float ext = exp(-0.921 * skyExtinctionMag(v.y));
        float cm = dot(v, moonDir);
        float nearMoon = exp(-(1.0 - cm) / 0.03);
        float dim = (1.0 - 0.7 * moonWash) * (1.0 - 0.9 * moonWash * nearMoon);
        if (night > 0.001 && mwStrength > 0.0) {
          vec3 g = worldToGal * v;
          vec2 uv = vec2(fract(0.5 - atan(g.y, g.x) * 0.15915494), 0.5 + asin(clamp(g.z, -1.0, 1.0)) * 0.31830989);
          vec3 mw = texture2D(mwMap, uv).rgb;
          // the eye sees the Milky Way nearly grey; raise the contrast so the dust lanes read
          float lum = dot(mw, vec3(0.3, 0.5, 0.2));
          mw = mix(vec3(lum), mw, 0.55) * sqrt(lum) * 1.6;
          col += mw * mwStrength * night * (1.0 - cover) * ext * up * dim;
        }
        // the moon shows from dusk to dawn, not at midday
        float vis = max(night, glow) * up;
        if (vis > 0.001 && cm > 0.999) {
          vec3 o = v - moonDir * cm;
          float r = length(o) / moonRadius;
          float disc = 1.0 - smoothstep(0.9, 1.0, r);
          if (disc > 0.0) {
            float z = sqrt(max(0.0, 1.0 - r * r));
            vec3 n = o / moonRadius - moonDir * z;          // surface normal, toward the viewer
            vec3 e1 = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)) + vec3(1e-4));
            vec3 e2 = cross(e1, moonDir);
            vec2 q = vec2(dot(o, e1), dot(o, e2)) / moonRadius;
            float maria = 0.62 + 0.38 * smoothstep(0.35, 0.7, skyNoise(q * 2.2 + 3.1) * 0.65 + skyNoise(q * 5.3 + 1.7) * 0.35);
            float lit = smoothstep(-0.03, 0.1, dot(n, moonLight)) * maria * (0.72 + 0.28 * z);
            vec3 mc = vec3(1.0, 0.97, 0.9) * (lit * 1.8 + 0.005);   // the 0.005 is earthshine
            col = mix(col, mc, disc * vis * (1.0 - cover * 0.85));
          }
        }
        // moonlight brightens the whole sky a little, more near the moon
        col += vec3(0.010, 0.014, 0.024) * moonWash * night * up;
        col += vec3(0.75, 0.82, 1.0) * moonIllum * vis * (1.0 - cover * 0.6) * (pow(max(cm, 0.0), 3000.0) * 0.2 + nearMoon * 0.02 * night);
        return col;
      }
`;
