import * as THREE from 'three';
import { SITE, skyMatrix, sunAndMoon, siteMidnightJd, EQ_TO_GAL } from './astro.js';
import { unpackStars } from './starCodec.js';
import { STAR_DATA } from './starData.js';

/*
 * The real night sky over the site: catalogue stars as one point layer (one draw call), and the
 * Milky Way and moon drawn inside the existing sky dome shader (no extra draw calls).
 *
 * Time: the site clock (src/site/dayNight.js, hours of Australian Eastern Standard Time) on a
 * calendar day. The day starts as today's date at the site, or ?sky_date=YYYY-MM-DD, and moves on
 * one day each time the automatic day and night cycle passes midnight.
 *
 * Compass: north is -Z, east is +X (see src/sky/astro.js).
 */
const STAR_RADIUS = 2300;          // m from the camera; inside the camera's far plane (2500)
const DOME_RADIUS = 1000;          // the sky dome in src/environment.js
const altOf = (w) => THREE.MathUtils.radToDeg(Math.asin(w[1]));
const azOf = (w) => (THREE.MathUtils.radToDeg(Math.atan2(w[0], -w[2])) + 360) % 360;
const MW_TEXTURE = new URL('./milkyway.jpg', import.meta.url).href;

/** B-V colour index to a linear RGB tint (Ballesteros 2012 temperature, then a black body fit). */
function starTint(bv, out) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const k = t / 100;
  // Tanner Helland's black body fit, in sRGB, taken to linear
  let r = k <= 66 ? 255 : 329.698727446 * Math.pow(k - 60, -0.1332047592);
  let g = k <= 66 ? 99.4708025861 * Math.log(k) - 161.1195681661 : 288.1221695283 * Math.pow(k - 60, -0.0755148492);
  let b = k >= 66 ? 255 : k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  const c = (v) => { v = Math.min(255, Math.max(0, v)) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  r = c(r); g = c(g); b = c(b);
  // the eye sees star colours weakly: keep about 70% of the saturation
  const m = Math.max(r, g, b);
  r = 0.3 + 0.7 * (r / m); g = 0.3 + 0.7 * (g / m); b = 0.3 + 0.7 * (b / m);
  const n = Math.max(r, g, b);
  out[0] = r / n; out[1] = g / n; out[2] = b / n;
  return out;
}

const STAR_VERTEX = /* glsl */ `
  attribute float aMag;
  attribute vec3 aTint;
  uniform mat3 eqToWorld;
  uniform float uLimit;          // naked-eye limiting magnitude for the whole sky now
  uniform float uMoonWash;
  uniform vec3 uMoonDir;
  uniform float uNight;
  uniform float uPixelRatio;
  uniform float time; uniform vec2 wind; uniform float cloudAmount;
  varying vec3 vColor;
  varying float vSigma;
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
  void main() {
    vec3 v = normalize(eqToWorld * position);
    // the dome point behind this star, for the same painted clouds the dome shows
    float b = dot(cameraPosition, v);
    float c = dot(cameraPosition, cameraPosition) - ${DOME_RADIUS.toFixed(1)} * ${DOME_RADIUS.toFixed(1)};
    vec3 d = normalize(cameraPosition + v * (-b + sqrt(max(b * b - c, 0.0))));
    float cover = 0.0;
    if (d.y > 0.015) {
      vec2 uv = d.xz / (d.y + 0.14) * 1.5 - wind * time * 0.012;
      cover = smoothstep(1.0 - cloudAmount, 1.0 - cloudAmount + 0.26, fbm(uv)) * smoothstep(0.015, 0.2, d.y) * 0.92;
    }
    // extinction: 0.16 magnitudes per airmass, for clear dry inland air. The dimming stops growing at
    // 5 airmasses (about 11 deg up). Real air dims lower stars further, but the overview camera only
    // frames the lowest 18 deg or so of sky, and the full dimming leaves the bottom of it empty.
    float alt = max(v.y, 0.0);
    float airmass = 1.0 / (alt + 0.025 * exp(-11.0 * alt));
    float m = aMag + 0.16 * min(airmass - 1.0, 4.0);
    // the moon brightens the sky most close to it
    float nearMoon = exp(-(1.0 - dot(v, uMoonDir)) / 0.03);
    float lim = uLimit - 2.2 * uMoonWash * nearMoon;
    float clear = 1.0 - cover;
    // a short fade at the limit: a long one leaves the faint stars, which are most of them, too dim to see
    float vis = smoothstep(lim + 0.25, lim - 0.2, m) * clear * clear * step(0.0, v.y) * uNight;
    // brightness: half the real magnitude scale (a display cannot show 100 to 1), so a first
    // magnitude star is 6 times a fifth magnitude one; the brightest also spread wider
    // the core stops at 0.9 so bright stars keep their colour; brighter ones grow wider instead
    float peak = vis * min(0.9, pow(10.0, -0.25 * (m - 1.2)));
    vSigma = max(0.62, (0.5 + max(0.0, 2.2 - m) * 0.38) * uPixelRatio);
    vColor = aTint * peak;
    vec4 wp = vec4(cameraPosition + v * ${STAR_RADIUS.toFixed(1)}, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
    gl_PointSize = peak > 0.004 ? ceil(vSigma * 6.0) : 0.0;
  }`;

const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vSigma;
  void main() {
    // a gaussian of at least 0.62 px: the same total light wherever the star falls on the pixel
    // grid, so small stars stay sharp without crawling as the sky turns
    float r = length(gl_PointCoord - 0.5) * ceil(vSigma * 6.0);
    float a = exp(-0.5 * r * r / (vSigma * vSigma));
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor * a, 1.0);
    #include <colorspace_fragment>
  }`;

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {THREE.ShaderMaterial} o.skyMat   the visible sky dome (its Milky Way and moon uniforms)
 * @param {string} [o.search]               location.search, for ?sky_date
 */
export function createNightSky({ scene, skyMat, search = '' }) {
  const S = unpackStars(STAR_DATA);
  const pos = new Float32Array(S.count * 3), mag = new Float32Array(S.count), tint = new Float32Array(S.count * 3);
  const t3 = [0, 0, 0];
  for (let i = 0; i < S.count; i++) {
    const cd = Math.cos(S.dec[i]);
    pos[i * 3] = cd * Math.cos(S.ra[i]); pos[i * 3 + 1] = cd * Math.sin(S.ra[i]); pos[i * 3 + 2] = Math.sin(S.dec[i]);
    mag[i] = S.mag[i];
    starTint(S.ci[i], t3);
    tint.set(t3, i * 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
  geom.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(), STAR_RADIUS);
  const su = skyMat.uniforms;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      eqToWorld: { value: new THREE.Matrix3() },
      uLimit: { value: 5.5 },
      uMoonWash: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uNight: { value: 0 },
      uPixelRatio: { value: 1 },
      time: su.time, wind: su.wind, cloudAmount: su.cloudAmount,   // shared with the dome
    },
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    toneMapped: false,
  });
  const points = new THREE.Points(geom, mat);
  points.name = 'NightSkyStars';
  points.frustumCulled = false;
  points.renderOrder = -9;
  points.onBeforeRender = (renderer) => { mat.uniforms.uPixelRatio.value = renderer.getPixelRatio(); };
  scene.add(points);

  /* ---- Milky Way: Gaia EDR3 all-sky map, fetched on demand once dusk or night begins ---- */
  const mw = { texture: null, ready: null };
  let lastLights = 0;
  function loadMilkyWay() {
    if (mw.ready) return mw.ready;
    if (typeof window === 'undefined' || typeof window.Image !== 'function') return null;
    mw.ready = new THREE.TextureLoader().loadAsync(MW_TEXTURE).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;                  // mip levels would show a line at the seam
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      mw.texture = tex;
      su.mwMap.value = tex;
      su.mwStrength.value = 0.085 * (1 - 0.3 * lastLights);
      return tex;
    }).catch(() => null);
    return mw.ready;
  }

  /* ---- calendar day ---- */
  const now = new Date(Date.now() + SITE.utcOffset * 3600000);   // site calendar date
  const day = { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
  const q = new URLSearchParams(search || '');
  const sd = q.get('sky_date');
  if (sd && /^\d{4}-\d{2}-\d{2}$/.test(sd)) {
    const [Y, M, D] = sd.split('-').map(Number);
    const t = new Date(Date.UTC(Y, M - 1, D));
    if (t.getUTCFullYear() === Y && t.getUTCMonth() === M - 1 && t.getUTCDate() === D) Object.assign(day, { y: Y, m: M, d: D });
  }
  const state = { ...day, jd: 0, hours: 0, moonAlt: 0, moonAz: 0, moonIllum: 0, sunAlt: 0, sunAz: 0, limit: 5.5 };
  let dayJd = siteMidnightJd(day.y, day.m, day.d);

  const M = new Array(9), G = new Array(9), sm = { sun: [0, 0, 0], moon: [0, 0, 0], moonLight: [0, 0, 0], illuminated: 0 };
  const moonDir = new THREE.Vector3();
  const out = { moonDir, moonIllum: 0, moonAlt: 0, moonWash: 0 };
  const smooth = THREE.MathUtils.smoothstep;

  /** Set the calendar day (m is 1..12). */
  function setDate(y, m, d) {
    Object.assign(state, { y, m, d });
    dayJd = siteMidnightJd(y, m, d);
  }
  /** Move to the next calendar day (the automatic cycle passed midnight). */
  function nextDay() {
    const t = new Date(Date.UTC(state.y, state.m - 1, state.d + 1));
    setDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }

  /**
   * Turn the sky to the site clock. `light` is from src/site/dayNight.js: night (0 by day, 1 dark),
   * elevation (the model sun, degrees) and lights (rig floodlights on, 0..1).
   */
  function update(hours, { night, elevation, lights }) {
    const jd = dayJd + hours / 24;
    state.jd = jd; state.hours = hours;
    skyMatrix(jd, M);
    sunAndMoon(jd, sm);
    const e = mat.uniforms.eqToWorld.value.elements;   // column-major
    e[0] = M[0]; e[1] = M[3]; e[2] = M[6]; e[3] = M[1]; e[4] = M[4]; e[5] = M[7]; e[6] = M[2]; e[7] = M[5]; e[8] = M[8];
    // world to galactic = EQ_TO_GAL * transpose(M)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) G[i * 3 + j] = EQ_TO_GAL[i * 3] * M[j * 3] + EQ_TO_GAL[i * 3 + 1] * M[j * 3 + 1] + EQ_TO_GAL[i * 3 + 2] * M[j * 3 + 2];
    su.worldToGal.value.set(G[0], G[1], G[2], G[3], G[4], G[5], G[6], G[7], G[8]);

    moonDir.set(sm.moon[0], sm.moon[1], sm.moon[2]);
    const moonAlt = altOf(sm.moon);
    state.moonAlt = moonAlt; state.moonAz = azOf(sm.moon); state.moonIllum = sm.illuminated;
    state.sunAlt = altOf(sm.sun); state.sunAz = azOf(sm.sun);
    const wash = sm.illuminated * sm.illuminated * smooth(moonAlt, -1, 12);

    // limiting magnitude: twilight from the model sun (it sets the sky colour), then the rig's
    // floodlights, then the moon. The dark-sky limit is 6.3 so that the whole catalogue (to 5.5) still
    // shows low down, where the air dims it by up to 0.64. A high full moon brings it down to 4.2
    const twilight = THREE.MathUtils.lerp(0.5, 6.3, smooth(-elevation, 4, 17));
    const limit = Math.min(twilight, 6.3 - 0.1 * lights) - 2.1 * wash;
    state.limit = limit;
    const u = mat.uniforms;
    u.uLimit.value = limit;
    u.uMoonWash.value = wash;
    u.uMoonDir.value.copy(moonDir);
    u.uNight.value = smooth(-elevation, 2, 9);

    su.moonLight.value.set(sm.moonLight[0], sm.moonLight[1], sm.moonLight[2]);
    su.moonIllum.value = sm.illuminated;
    su.moonWash.value = wash;
    lastLights = lights;
    if (!mw.ready && (night > 0.001 || elevation < 0)) loadMilkyWay();
    su.mwStrength.value = mw.texture ? 0.085 * (1 - 0.3 * lights) : 0;
    out.moonWash = wash;
    out.moonIllum = sm.illuminated;
    out.moonAlt = moonAlt;
    return out;
  }

  return { points, state, update, setDate, nextDay, milkyWay: mw, starCount: S.count };
}
