/*
 * Where the fictional station sits and the shared helpers for laying it out. The station follows
 * the general pattern of a central Queensland homestead (sheds at the hub, yards close by, houses
 * among trees and lawn, a round tank, a big muddy dam well away from the houses). It is not any
 * real property.
 */

// Hub of the homestead, world x and z in metres, and the turn of its local grid (radians).
// The New Year egg lets its distant fireworks off over this point
// (src/site/seasonal/days/newyear.js, HOMESTEAD), so the two must stay together.
export const STATION = { x: -640, z: -250, rot: 0.32 };
// Big muddy dam, to the north-east of the houses. hx and hz are half sizes.
export const DAM = { x: -468, z: -418, hx: 40, hz: 31, rot: 0.32 };

/** Station-local offset (e towards +x, n towards +z, so n runs south, on the station grid) to world x, z. */
export function stationPoint(e, n, base = STATION) {
  const c = Math.cos(base.rot);
  const s = Math.sin(base.rot);
  return { x: base.x + e * c - n * s, z: base.z + e * s + n * c };
}

/** World x, z to the station-local grid. */
function toLocal(x, z, base = STATION) {
  const dx = x - base.x;
  const dz = z - base.z;
  const c = Math.cos(base.rot);
  const s = Math.sin(base.rot);
  return { e: dx * c + dz * s, n: -dx * s + dz * c };
}

const sstep = (e0, e1, v) => {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** 1 inside a local rectangle (e0..e1, n0..n1), easing to 0 over `soft` metres outside it. */
export function rectField(x, z, base, e0, e1, n0, n1, soft) {
  const p = toLocal(x, z, base);
  const de = Math.max(e0 - p.e, p.e - e1, 0);
  const dn = Math.max(n0 - p.n, p.n - n1, 0);
  return 1 - sstep(0, soft, Math.hypot(de, dn));
}

/** 1 over the station's working ground and the dam, where the ground is graded flat. */
export function stationMask(x, z) {
  if (Math.abs(x - STATION.x) > 300 || Math.abs(z - STATION.z) > 300) return 0;
  return Math.max(rectField(x, z, STATION, -70, 170, -60, 170, 30), rectField(x, z, DAM, -DAM.hx - 20, DAM.hx + 20, -DAM.hz - 20, DAM.hz + 20, 25));
}
