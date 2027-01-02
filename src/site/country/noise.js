/*
 * Seeded value noise for the country around the pad. Integer hashing, so the same seed gives the
 * same ground, plants and mounds on every load (no Math.random).
 */

function hash2(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * (3 - 2 * t);

/** Smooth value noise in 0..1 with a lattice of 1 unit. */
export function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Fractal value noise in 0..1. `scale` is the size in metres of the largest feature. */
export function fbm(x, z, scale, seed = 0, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1 / scale;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise(x * f + i * 17.3, z * f - i * 9.1, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

/** Noise stretched along the south-west to north-east grain of the drainage, as seen from the air. */
export function grainNoise(x, z, scale, seed = 0, octaves = 3) {
  const u = (x - z) * Math.SQRT1_2;       // along the grain
  const v = (x + z) * Math.SQRT1_2;       // across it
  return fbm(u * 0.35, v, scale, seed, octaves);
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (e0, e1, v) => {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
