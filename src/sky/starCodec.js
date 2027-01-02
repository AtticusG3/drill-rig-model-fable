/*
 * Packed star table: shared by the build script (packStars, Node) and the page (unpackStars).
 *
 * Each star has six bytes: right ascension 16 bits, declination 16 bits (equinox J2000, epoch
 * EPOCH), visual magnitude 8 bits and B-V colour index 8 bits.
 *
 * Layout, planar so gzip finds the runs: all RA low bytes, all RA high bytes, all Dec low bytes, all
 * Dec high bytes, all magnitude bytes, all colour bytes. Stars are sorted by declination, so the Dec
 * high bytes come in long runs.
 *   RA  : 0..65535 over 0..360 degrees (0.0055 degree steps)
 *   Dec : 0..65535 over -90..+90 degrees (0.0027 degree steps)
 *   mag : (mag - MAG_MIN) / 0.04, 0..255
 *   B-V : (ci + 0.5) / 0.03, 0..255 (-0.5 to 7.15; real stars sit in -0.4..2.0)
 */
export const MAG_LIMIT = 5.5;        // naked-eye limit beside a floodlit rig; a dark site reaches 6.5
export const MAG_MIN = -2;
export const EPOCH = 2025;
const FIELDS = 6;

const toB64 = (u8) => {
  if (typeof globalThis.Buffer !== 'undefined') return globalThis.Buffer.from(u8).toString('base64');
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
};

/** Node only: stars [{ ra, dec (degrees), mag, ci }] to { b64, order } (order = the stars as packed). */
export function packStars(stars) {
  const order = stars.slice().sort((a, b) => a.dec - b.dec || a.ra - b.ra);
  const n = order.length;
  const u8 = new Uint8Array(n * FIELDS);
  order.forEach((s, i) => {
    const ra = Math.round((s.ra / 360) * 65536) % 65536;
    const de = Math.max(0, Math.min(65535, Math.round(((s.dec + 90) / 180) * 65535)));
    const m = Math.max(0, Math.min(255, Math.round((s.mag - MAG_MIN) / 0.04)));
    const c = Math.max(0, Math.min(255, Math.round((s.ci + 0.5) / 0.03)));
    u8[i] = ra & 255; u8[n + i] = ra >> 8;
    u8[2 * n + i] = de & 255; u8[3 * n + i] = de >> 8;
    u8[4 * n + i] = m; u8[5 * n + i] = c;
  });
  return { b64: toB64(u8), order };
}

/** Packed string to { count, ra, dec (radians, Float32Array), mag, ci (Float32Array) }. */
export function unpackStars(b64) {
  const u8 = fromB64(b64);
  const n = u8.length / FIELDS;
  const ra = new Float32Array(n), dec = new Float32Array(n), mag = new Float32Array(n), ci = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ra[i] = ((u8[i] | (u8[n + i] << 8)) / 65536) * Math.PI * 2;
    dec[i] = (((u8[2 * n + i] | (u8[3 * n + i] << 8)) / 65535) * 180 - 90) * (Math.PI / 180);
    mag[i] = u8[4 * n + i] * 0.04 + MAG_MIN;
    ci[i] = u8[5 * n + i] * 0.03 - 0.5;
  }
  return { count: n, ra, dec, mag, ci };
}
