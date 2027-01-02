import * as THREE from 'three';

/*
 * Photo-scanned texture sets for the site finishes (stage 5, spec 0002).
 *
 * Files are KTX2 (Basis Universal) in public/textures/<tier>/, built by
 * scripts/textures/build_textures.py from CC0 sources listed in docs/textures.md. Phones load the
 * half-size tier. Every set is bound to a shared uniform from the start, holding a 1x1 placeholder
 * of the set's mean colour, so shaders compile once and nothing recompiles when the real textures
 * arrive. The page renders its first frame immediately and swaps textures in place as they stream
 * in (callers needing full texture completion can await whenFinishTexturesReady).
 *
 * Sets: <name>-albedo (sRGB colour), optional <name>-nr (linear: R,G normal X,Y; B roughness;
 * A occlusion — omitted for earth, which only uses albedo), and wear-pack (linear: R grime,
 * G rust mask, B chip height, A rust luminance).
 */

/** Mean linear colour, roughness and occlusion of each albedo and nr set, measured from the built files. */
export const SET_MEANS = {
  gravel: { albedo: [0.1325, 0.05, 0.0281], nr: [0.5, 0.5, 0.737, 0.626] },
  earth: { albedo: [0.2189, 0.1009, 0.0608] },
  timber: { albedo: [0.2319, 0.1639, 0.1005], nr: [0.5, 0.5, 0.67, 0.892] },
  plate: { albedo: [0.1644, 0.1313, 0.0972], nr: [0.5, 0.5, 0.555, 0.923] },
};
const WEAR_MEAN = [0.5, 0.06, 0.5, 0.5];

const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function placeholder(rgba, srgb) {
  const px = new Uint8Array(rgba.map((v, i) => Math.round(255 * (srgb && i < 3 ? toSrgb(v) : v))));
  const t = new THREE.DataTexture(px, 1, 1, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Finish shader quality: phones get the lighter variant (see src/finish/shader.js). */
export const FINISH_QUALITY = { lite: false };

/** Shared sampler uniforms, one object per texture, handed to every finished material. */
export const FINISH_TEXTURES = {};
for (const [name, m] of Object.entries(SET_MEANS)) {
  FINISH_TEXTURES[`${name}Albedo`] = { value: placeholder([...m.albedo, 1], true) };
  if (m.nr) FINISH_TEXTURES[`${name}Nr`] = { value: placeholder(m.nr, false) };
}
FINISH_TEXTURES.wear = { value: placeholder(WEAR_MEAN, false) };

/**
 * Value-noise table for the finish shader: 256 x 256 seeded random bytes that tile. R is the table,
 * G is R read 37 texels right and 17 down, so a 3D value noise is one linear-filtered fetch (two
 * z slices side by side) instead of eight hashes. Made here, nothing to download. A data texture,
 * not a canvas: the stage 4 seed check counts canvas textures.
 */
export const NOISE_SIZE = 256;
function makeNoiseTable() {
  const N = NOISE_SIZE, r = new Uint8Array(N * N), px = new Uint8Array(N * N * 4);
  let s = 0x5eed1234;
  for (let k = 0; k < r.length; k++) {
    // mulberry32, own seed: nothing else in the scene draws from it
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    r[k] = ((t ^ (t >>> 14)) >>> 0) >>> 24;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x;
    px[k * 4] = r[k];
    px[k * 4 + 1] = r[((y + 17) % N) * N + ((x + 37) % N)];
    px[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.name = 'finish:noise';
  t.needsUpdate = true;
  return t;
}
FINISH_TEXTURES.noise = { value: makeNoiseTable() };

const ALBEDO_FILES = Object.keys(SET_MEANS).map((n) => [`${n}Albedo`, `${n}-albedo.ktx2`]);
const DETAIL_FILES = [
  ...Object.entries(SET_MEANS).filter(([, m]) => m.nr).map(([n]) => [`${n}Nr`, `${n}-nr.ktx2`]),
  ['wear', 'wear-pack.ktx2'],
];

let ready = null;

/**
 * Start loading the texture tier for this device. Resolves once every file is bound (or failed:
 * a failed file keeps its placeholder and is reported in the console). Call once, after the
 * renderer exists.
 */
export function loadFinishTextures(renderer, { phone = false, base = (import.meta.env && import.meta.env.BASE_URL) || './' } = {}) {
  if (ready) return ready;
  const tier = phone ? 'phone' : 'desktop';
  FINISH_QUALITY.lite = phone;
  /* anisotropic filtering where it shows: the colour sets keep it (gravel and deck plate seen at a
     low angle go to mush without it), the normal and roughness sets take less, and the wear pack,
     which only places grime and rust masks, takes none. Timed in a software-rendered browser, the
     wear pack's filtering alone was 14% of a close view's frame time (it is read up to four times
     on every rig pixel), and all of it about 25% */
  const maxA = renderer.capabilities.getMaxAnisotropy();
  const anisoFor = (key) => Math.min(maxA, key === 'wear' ? 1 : /Nr$/.test(key) ? (phone ? 1 : 2) : (phone ? 2 : 4));
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const workers = Math.max(1, Math.min(phone ? 2 : 4, cores));
  ready = import('./ktx2.js').then(({ makeKtx2Loader }) => {
    const loader = makeKtx2Loader(renderer, workers);
    const loadOne = ([key, file]) => loader.loadAsync(`${base}textures/${tier}/${file}`).then((tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = anisoFor(key);
      tex.name = `finish:${tier}/${file}`;
      const old = FINISH_TEXTURES[key].value;
      FINISH_TEXTURES[key].value = tex;
      old.dispose();
    }).catch((e) => console.warn(`finish texture ${file} not loaded, using its flat placeholder:`, e && e.message ? e.message : e));
    // Stream the 4 lightweight albedo maps first, then the normal, roughness and wear maps.
    return Promise.all(ALBEDO_FILES.map(loadOne))
      .then(() => Promise.all(DETAIL_FILES.map(loadOne)))
      .then(() => {
        loader.dispose();
        return { tier };
      });
  }).catch((e) => {
    console.warn('finish textures not loaded, using flat placeholders:', e && e.message ? e.message : e);
    return { tier: 'placeholder' };
  });
  return ready;
}

/** Resolves when the textures are bound, or after `ms`, whichever is first. */
export function whenFinishTexturesReady(ms = 15000) {
  if (!ready) return Promise.resolve({ tier: 'placeholder' });
  return Promise.race([ready, new Promise((r) => setTimeout(() => r({ tier: 'timeout' }), ms))]);
}
