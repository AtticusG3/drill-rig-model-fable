import * as THREE from 'three';
import { insidePad, nearRoad, terrainHeight, roadCenterX, GATE_Z, ROAD_END_Z } from '../terrain.js';

/*
 * Wind dust. Gusts lift fine red dust off bare ground: low, wide, soft sheets that run with the wind
 * and fade at the ground instead of being cut by it (see the soft floor in pool.js).
 *
 *   - Lifting starts above a threshold wind speed and grows with the gust, so calm spells raise
 *     nothing and a strong gust sends a sheet across the pad edge and the road.
 *   - Sources: bare earth round the pad and the access road. None on the gravel pad itself, which
 *     the water truck keeps down.
 *   - The truck dust in src/site/vehicles.js stays where it is (the particles.emit interface is
 *     kept). The truck on site also throws a soft low skirt into this pool, lit like the rest.
 */

const EARTH = new THREE.Color(0.62, 0.36, 0.22);     // red earth, linear
const GRAVEL = new THREE.Color(0.6, 0.5, 0.4);
const ROAD = new THREE.Color(0.66, 0.42, 0.28);
const LIFT_FROM = 2.8;      // m/s: below this the wind lifts nothing (model value)

export function createDust({ rig, pools, rnd, state, phone, L }) {
  const dust = pools.dust;
  const rate = phone ? 0.5 : 1;
  let carry = 0, carryTruck = 0;
  const counts = { wind: 0, truck: 0 };      // particles raised, for the checks
  const half = { x: L.siteX / 2, z: L.siteZ / 2 };

  /** A random point on bare ground within reach of the camera's usual views: a ring round the pad, or the road. */
  function source(out) {
    const r = rnd();
    if (r < 0.25) {
      // the access road outside the gate
      const z = GATE_Z + 4 + rnd() * 140;
      out.x = roadCenterX(z) + (rnd() - 0.5) * 8;
      out.z = z;
      out.kind = 2;
      return out;
    }
    // a ring 2 to 45 m outside the pad edge, upwind side weighted so the dust crosses the pad
    const side = rnd() * 4 | 0;
    const t = rnd() * 2 - 1;
    const d = 1 + rnd() * rnd() * 30;
    if (side === 0) { out.x = t * (half.x + d); out.z = half.z + d; }
    else if (side === 1) { out.x = t * (half.x + d); out.z = -half.z - d; }
    else if (side === 2) { out.x = half.x + d; out.z = t * (half.z + d); }
    else { out.x = -half.x - d; out.z = t * (half.z + d); }
    out.kind = insidePad(out.x, out.z, 0) ? 1 : 0;
    return out;
  }
  const _s = { x: 0, z: 0, kind: 0 };

  function update(dt) {
    // gust strength over the threshold
    const over = Math.max(0, state.windSpeed - LIFT_FROM);
    carry += Math.min(1.6, over) * 70 * dt * rate;
    while (carry >= 1) {
      carry -= 1;
      source(_s);
      if (_s.kind === 1) continue;                                  // the pad is gravel, watered by the truck: no wind dust on it
      if (nearRoad(_s.x, _s.z, 0) && _s.z < GATE_Z) continue;     // the pad road is gravel
      if (_s.z > ROAD_END_Z) continue;
      const y0 = terrainHeight(_s.x, _s.z);
      const col = _s.kind === 2 ? ROAD : _s.kind === 1 ? GRAVEL : EARTH;
      const w = state.wind;
      // counted only when the pool takes it (a full pool refuses rather than write over a live puff)
      const slot = dust.emit(_s.x, y0 + 0.25 + rnd() * 0.3, _s.z,
        w.x * (0.4 + rnd() * 0.3), 0.15 + rnd() * 0.35, w.z * (0.4 + rnd() * 0.3), {
          life: 5 + rnd() * 4,
          size: 2.2 + rnd() * 1.8,
          grow: 2 + rnd() * 1.5,
          alpha: 0.12 + Math.min(1.6, over) * 0.1,
          color: col,
          drag: 0.6,
          lift: 0.12 + rnd() * 0.18,
          floor: y0,
        });
      if (slot >= 0) counts.wind++;
    }

    // soft low skirt behind the truck's wheels, on the road and the pad
    const a = rig.traffic && rig.traffic.state.active;
    if (a && a.truck.group.visible && a.v > 1) {
      const g = a.truck.group;
      const sin = Math.sin(a.heading), cos = Math.cos(a.heading);
      const onPad = insidePad(g.position.x, g.position.z, 0);
      carryTruck += a.v * (onPad ? 0.6 : 1.4) * dt * rate;
      while (carryTruck >= 1) {
        carryTruck -= 1;
        const lx = (rnd() - 0.5) * 2.6, lz = -4 - rnd() * 2;
        const x = g.position.x + cos * lx + sin * lz, z = g.position.z - sin * lx + cos * lz;
        const y0 = terrainHeight(x, z);
        const w = state.wind;
        const slot = dust.emit(x, y0 + 0.3, z, w.x * 0.5 + sin * a.v * 0.25, 0.3 + rnd() * 0.4, w.z * 0.5 + cos * a.v * 0.25, {
          life: 4 + rnd() * 3, size: 1.4 + rnd(), grow: 3, alpha: onPad ? 0.08 : 0.14,
          color: onPad ? GRAVEL : ROAD, drag: 0.5, lift: 0.15, floor: y0,
        });
        if (slot >= 0) counts.truck++;
      }
    }
  }

  function clear() { carry = 0; carryTruck = 0; }
  return { name: 'dust', update, clear, LIFT_FROM, counts };
}
