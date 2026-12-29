/*
 * Astronomy for the night sky: pure functions, no three.js, so the checks run them in Node.
 * The per-frame functions write into arrays they are given and allocate nothing.
 *
 * Frames
 *   Equatorial J2000: x to the March equinox, z to the north celestial pole (the star table).
 *   World (the model): east = +X, up = +Y, north = -Z. This is the only right-handed compass that
 *   keeps the model's sun rising at +X and setting at -X, as src/site/dayNight.js has it. A
 *   direction at altitude h and azimuth A (from north through east) is
 *   (sin A cos h, sin h, -cos A cos h).
 *
 * Accuracy against the USNO almanac and JPL Horizons (scripts/sky-check.mjs): stars about 0.01
 * degrees (precession to date; nutation, aberration and refraction left out), moon about 0.05
 * degrees (the largest terms of the lunar series, seen from the site), sun about 0.01 degrees.
 */
export const SITE = Object.freeze({
  lat: -23.65,          // degrees, south is negative
  lon: 146.64,          // degrees, east is positive
  utcOffset: 10,        // hours; Queensland keeps Australian Eastern Standard Time all year
});

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const TT_MINUS_UT = 69.2 / 86400;   // days, near enough for 2020 to 2030
const wrap360 = (a) => ((a % 360) + 360) % 360;

/** Julian day of a JavaScript Date (UTC). */
export const julianDay = (date) => date.getTime() / 86400000 + 2440587.5;

/** Julian day at 00:00 site time (AEST) on a site calendar date (m is 1..12). */
export const siteMidnightJd = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 - SITE.utcOffset / 24;

/** Greenwich mean sidereal time in degrees (IAU 1982, UT1 taken as UTC). */
export function gmstDeg(jd) {
  const t = (jd - 2451545) / 36525;
  return wrap360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t - (t * t * t) / 38710000);
}

/* ---- 3x3 matrices as flat row-major arrays of 9 ---- */
export function mul3(a, b, out) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3], a4 = a[4], a5 = a[5], a6 = a[6], a7 = a[7], a8 = a[8];
  const b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3], b4 = b[4], b5 = b[5], b6 = b[6], b7 = b[7], b8 = b[8];
  out[0] = a0 * b0 + a1 * b3 + a2 * b6; out[1] = a0 * b1 + a1 * b4 + a2 * b7; out[2] = a0 * b2 + a1 * b5 + a2 * b8;
  out[3] = a3 * b0 + a4 * b3 + a5 * b6; out[4] = a3 * b1 + a4 * b4 + a5 * b7; out[5] = a3 * b2 + a4 * b5 + a5 * b8;
  out[6] = a6 * b0 + a7 * b3 + a8 * b6; out[7] = a6 * b1 + a7 * b4 + a8 * b7; out[8] = a6 * b2 + a7 * b5 + a8 * b8;
  return out;
}
export function apply3(m, v, out) {
  const x = v[0], y = v[1], z = v[2];
  out[0] = m[0] * x + m[1] * y + m[2] * z;
  out[1] = m[3] * x + m[4] * y + m[5] * z;
  out[2] = m[6] * x + m[7] * y + m[8] * z;
  return out;
}
/** Transpose times vector: the inverse rotation. */
export function applyT3(m, v, out) {
  const x = v[0], y = v[1], z = v[2];
  out[0] = m[0] * x + m[3] * y + m[6] * z;
  out[1] = m[1] * x + m[4] * y + m[7] * z;
  out[2] = m[2] * x + m[5] * y + m[8] * z;
  return out;
}
export const det3 = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

/** Precession matrix, mean equator J2000 to mean equator of date (IAU 1976 angles). */
export function precessionMatrix(jdTT, out) {
  const t = (jdTT - 2451545) / 36525;
  const as = D2R / 3600;
  const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * as;
  const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * as;
  const th = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * as;
  const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(th), st = Math.sin(th);
  out[0] = cZ * ct * cz - sZ * sz; out[1] = -cZ * ct * sz - sZ * cz; out[2] = -cZ * st;
  out[3] = sZ * ct * cz + cZ * sz; out[4] = -sZ * ct * sz + cZ * cz; out[5] = -sZ * st;
  out[6] = st * cz; out[7] = -st * sz; out[8] = ct;
  return out;
}

/**
 * Equatorial of date to world, for local sidereal time (degrees) and latitude.
 *   east  = y cosL - x sinL
 *   north = z cos(lat) - sin(lat) (x cosL + y sinL)
 *   up    = z sin(lat) + cos(lat) (x cosL + y sinL)
 *   world = (east, up, -north)
 */
export function horizonMatrix(lstDeg, latDeg, out) {
  const L = lstDeg * D2R, p = latDeg * D2R;
  const cL = Math.cos(L), sL = Math.sin(L), cp = Math.cos(p), sp = Math.sin(p);
  out[0] = -sL; out[1] = cL; out[2] = 0;
  out[3] = cp * cL; out[4] = cp * sL; out[5] = sp;
  out[6] = sp * cL; out[7] = sp * sL; out[8] = -cp;
  return out;
}

/** Galactic (IAU 1958, in its J2000 form) from equatorial J2000. */
export const EQ_TO_GAL = Object.freeze([
  -0.0548755604, -0.8734370902, -0.4838350155,
  0.4941094279, -0.4448296300, 0.7469822445,
  -0.8676661490, -0.1980763734, 0.4559837762,
]);

const _P = new Array(9), _H = new Array(9);

/** Equatorial J2000 to world at Julian day jd (UT), for the site or another place. */
export function skyMatrix(jd, out = new Array(9), lat = SITE.lat, lon = SITE.lon) {
  precessionMatrix(jd + TT_MINUS_UT, _P);
  horizonMatrix(gmstDeg(jd) + lon, lat, _H);
  return mul3(_H, _P, out);
}

export function radec(raDeg, decDeg, out = new Array(3)) {
  const a = raDeg * D2R, d = decDeg * D2R;
  out[0] = Math.cos(d) * Math.cos(a); out[1] = Math.cos(d) * Math.sin(a); out[2] = Math.sin(d);
  return out;
}

/** World direction to { alt, az } in degrees, azimuth from north through east. */
export function worldToAltAz(w) {
  const n = Math.hypot(w[0], w[1], w[2]);
  return { alt: Math.asin(w[1] / n) * R2D, az: wrap360(Math.atan2(w[0], -w[2]) * R2D) };
}
export function altAzToWorld(altDeg, azDeg) {
  const h = altDeg * D2R, a = azDeg * D2R;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)];
}

/* ---- Sun and Moon, geocentric, mean equator and equinox of date, km ---- */
function eclipticToEquatorial(lonDeg, latDeg, t, km, out) {
  const eps = (23.439291 - 0.0130042 * t) * D2R;
  const l = lonDeg * D2R, b = latDeg * D2R;
  const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
  out[0] = km * x; out[1] = km * (y * Math.cos(eps) - z * Math.sin(eps)); out[2] = km * (y * Math.sin(eps) + z * Math.cos(eps));
  return out;
}

/** Geocentric sun position in km (equatorial of date). Meeus, Astronomical Algorithms chapter 25. */
export function sunVector(jd, out = new Array(3)) {
  const t = (jd + TT_MINUS_UT - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * t;
  const M = (357.52911 + 35999.05029 * t) * D2R;
  const C = (1.914602 - 0.004817 * t) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const e = 0.016708634 - 0.000042037 * t;
  const au = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(M + C * D2R));
  const omega = (125.04 - 1934.136 * t) * D2R;
  return eclipticToEquatorial(L0 + C - 0.00569 - 0.00478 * Math.sin(omega), 0, t, au * 149597870.7, out);
}

// The largest terms of the lunar series in Meeus, Astronomical Algorithms chapter 47.
// [D, M, M', F, longitude sine coefficient (degrees), distance cosine coefficient (km)]
const MOON_LR = [
  [0, 0, 1, 0, 6.288774, -20905.355], [2, 0, -1, 0, 1.274027, -3699.111], [2, 0, 0, 0, 0.658314, -2955.968],
  [0, 0, 2, 0, 0.213618, -569.925], [0, 1, 0, 0, -0.185116, 48.888], [0, 0, 0, 2, -0.114332, -3.149],
  [2, 0, -2, 0, 0.058793, 246.158], [2, -1, -1, 0, 0.057066, -152.138], [2, 0, 1, 0, 0.053322, -170.733],
  [2, -1, 0, 0, 0.045758, -204.586], [0, 1, -1, 0, -0.040923, -129.620], [1, 0, 0, 0, -0.034720, 108.743],
  [0, 1, 1, 0, -0.030383, 104.755], [2, 0, 0, -2, 0.015327, 10.321], [0, 0, 1, 2, -0.012528, 0],
  [0, 0, 1, -2, 0.010980, 79.661], [4, 0, -1, 0, 0.010675, -34.782], [0, 0, 3, 0, 0.010034, -23.210],
  [4, 0, -2, 0, 0.008548, -21.636], [2, 1, -1, 0, -0.007888, 24.208], [2, 1, 0, 0, -0.006766, 30.824],
  [1, 0, -1, 0, -0.005163, -8.379], [1, 1, 0, 0, 0.004987, -16.675], [2, -1, 1, 0, 0.004036, -12.831],
  [2, 0, 2, 0, 0.003994, -10.445], [4, 0, 0, 0, 0.003861, -11.650], [2, 0, -3, 0, 0.003665, 14.403],
  [0, 1, -2, 0, -0.002689, -7.003], [2, 0, -1, 2, -0.002602, 0], [2, -1, -2, 0, 0.002390, 10.056],
];
// [D, M, M', F, latitude sine coefficient (degrees)]
const MOON_B = [
  [0, 0, 0, 1, 5.128122], [0, 0, 1, 1, 0.280602], [0, 0, 1, -1, 0.277693], [2, 0, 0, -1, 0.173237],
  [2, 0, -1, 1, 0.055413], [2, 0, -1, -1, 0.046271], [2, 0, 0, 1, 0.032573], [0, 0, 2, 1, 0.017198],
  [2, 0, 1, -1, 0.009266], [0, 0, 2, -1, 0.008822], [2, -1, 0, -1, 0.008216], [2, 0, -2, -1, 0.004324],
  [2, 0, 1, 1, 0.004200], [2, 1, 0, -1, -0.003359], [2, -1, -1, 1, 0.002463],
];

/** Geocentric moon position in km (equatorial of date). */
export function moonVector(jd, out = new Array(3)) {
  const t = (jd + TT_MINUS_UT - 2451545) / 36525;
  const Lp = 218.3164477 + 481267.88123421 * t;
  const D = (297.8501921 + 445267.1114034 * t) * D2R;
  const M = (357.5291092 + 35999.0502909 * t) * D2R;
  const Mp = (134.9633964 + 477198.8675055 * t) * D2R;
  const F = (93.272095 + 483202.0175233 * t) * D2R;
  const E = 1 - 0.002516 * t;
  let lon = Lp, km = 385000.56, lat = 0;
  for (let i = 0; i < MOON_LR.length; i++) {
    const r = MOON_LR[i];
    const arg = r[0] * D + r[1] * M + r[2] * Mp + r[3] * F;
    const e = r[1] !== 0 ? E : 1;
    lon += r[4] * e * Math.sin(arg);
    km += r[5] * e * Math.cos(arg);
  }
  for (let i = 0; i < MOON_B.length; i++) {
    const r = MOON_B[i];
    lat += r[4] * (r[1] !== 0 ? E : 1) * Math.sin(r[0] * D + r[1] * M + r[2] * Mp + r[3] * F);
  }
  const omega = (125.04452 - 1934.136261 * t) * D2R;
  return eclipticToEquatorial(lon - 0.00478 * Math.sin(omega), lat, t, km, out);
}

const _s = new Array(3), _m = new Array(3), _o = new Array(3), _v = new Array(3);
const unitInto = (v, out) => { const n = Math.hypot(v[0], v[1], v[2]); out[0] = v[0] / n; out[1] = v[1] / n; out[2] = v[2] / n; return out; };

/**
 * Sun and moon as the site sees them at Julian day jd, written into `out`:
 *   sun, moon   world unit vectors, seen from the site (not the Earth's centre)
 *   moonLight   world unit vector from the moon toward the sun, for the lit side
 *   illuminated fraction of the moon's disc lit, 0..1
 */
export function sunAndMoon(jd, out = { sun: [0, 0, 0], moon: [0, 0, 0], moonLight: [0, 0, 0], illuminated: 0 }, lat = SITE.lat, lon = SITE.lon) {
  horizonMatrix(gmstDeg(jd) + lon, lat, _H);
  sunVector(jd, _s);
  moonVector(jd, _m);
  const lst = (gmstDeg(jd) + lon) * D2R, p = lat * D2R, re = 6378.14;
  _o[0] = re * Math.cos(p) * Math.cos(lst); _o[1] = re * Math.cos(p) * Math.sin(lst); _o[2] = re * Math.sin(p);
  _v[0] = _m[0] - _o[0]; _v[1] = _m[1] - _o[1]; _v[2] = _m[2] - _o[2];
  apply3(_H, unitInto(_v, _v), out.moon);
  _v[0] = _s[0] - _o[0]; _v[1] = _s[1] - _o[1]; _v[2] = _s[2] - _o[2];
  apply3(_H, unitInto(_v, _v), out.sun);
  // moon to sun, and moon to Earth's centre, for the phase
  _v[0] = _s[0] - _m[0]; _v[1] = _s[1] - _m[1]; _v[2] = _s[2] - _m[2];
  unitInto(_v, _v);
  const mk = Math.hypot(_m[0], _m[1], _m[2]);
  const cosI = -(_v[0] * _m[0] + _v[1] * _m[1] + _v[2] * _m[2]) / mk;
  out.illuminated = (1 + cosI) / 2;
  apply3(_H, _v, out.moonLight);
  return out;
}
