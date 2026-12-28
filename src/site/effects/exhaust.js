import * as THREE from 'three';

/*
 * Diesel exhaust from the generator stacks and the truck exhaust stacks.
 *
 * The rig is electric (the power house feeds the drawworks, top drive and mud pumps), so the
 * generators carry the load of everything the rig does. Their load is worked out from the rig state:
 * a small house load, the mud pumps by flow, the top drive by RPM, and the drawworks while the block
 * lifts the string. Under load the plume is thicker, darker and faster; at idle it is a thin pale
 * haze. When the load steps up the governor lags, which shows as one brief darker puff.
 *
 * Trucks: the active truck's stack puffs harder as it pulls away and settles to a thin haze while it
 * stands unloading.
 */

// exhaust stack outlet on each generator container, relative to the container's centre on the ground
// (the stack and rain cap drawn in src/rig/auxiliary.js: x -4.5, z 0.6, cap top 6.05 m above the base)
const GEN_STACK = new THREE.Vector3(-4.5, 6.07, 0.6);
// truck exhaust stack top in the truck's own frame (src/site/vehicles.js truckBase: x 1.0, top 3.9 m, z 2.1)
const TRUCK_STACK = new THREE.Vector3(1.0, 3.95, 2.1);

const IDLE = new THREE.Color(0.66, 0.67, 0.7);     // pale grey-blue haze at light load
const LOADED = new THREE.Color(0.22, 0.21, 0.2);   // dark grey under heavy load
const PUFF = new THREE.Color(0.1, 0.095, 0.09);    // the brief dark puff when the load steps up

/** Generator load 0..1 from the rig state and the block speed (m/s, + up). Pure: the checks call it too. */
export function generatorLoad(s, hoistSpeed, L) {
  let load = 0.12;                                                     // lights, cabins, mud agitators
  load += 0.45 * Math.min(1, Math.max(0, s.flow) / L.drillingFlow);    // mud pumps
  load += 0.12 * Math.min(1, Math.max(0, s.rpm) / 150);                // top drive rotation
  const hanging = (s.connected || s.stringInElevator) && s.slips < 0.5;
  if (hoistSpeed > 0.05) load += hanging ? 0.4 * Math.min(1, hoistSpeed / 1.0) : 0.08;   // drawworks lifting the string, or the empty block
  return Math.min(1, load);
}

export function createExhaust({ rig, pools, rnd, state, phone, L }) {
  const smoke = pools.smoke;
  const stacks = L.generatorZs.map((z) => new THREE.Vector3(L.generatorX + GEN_STACK.x, GEN_STACK.y, z + GEN_STACK.z));
  const col = new THREE.Color();
  const _p = new THREE.Vector3();
  const rate = phone ? 0.55 : 1;
  let load = 0;          // smoothed: the engine takes a second or two to pick up
  let puff = 0;          // 0..1, decays: dark puff after a load step
  const carry = new Float32Array(stacks.length + 1);
  let lastV = 0;

  function plume(i, x, y, z, k, dark, dt, perSecond, exitSpeed, dirX = 0, dirZ = 0) {
    carry[i] += perSecond * dt * rate;
    while (carry[i] >= 1) {
      carry[i] -= 1;
      col.copy(IDLE).lerp(LOADED, k).lerp(PUFF, dark);
      const up = exitSpeed * (0.85 + rnd() * 0.3);
      smoke.emit(x + (rnd() - 0.5) * 0.12, y, z + (rnd() - 0.5) * 0.12,
        dirX + (rnd() - 0.5) * 0.4, up, dirZ + (rnd() - 0.5) * 0.4, {
          life: 3.2 + rnd() * 2 + k * 1.5,
          size: 0.7 + k * 0.35,
          grow: 5 + rnd() * 3,
          alpha: 0.2 + 0.42 * k + 0.3 * dark,
          color: col,
          drag: 0.55 + rnd() * 0.2,
          lift: 0.3 + k * 0.4,
          floor: 0.05,
        });
    }
  }

  function update(dt, s) {
    const want = generatorLoad(s, state.hoistSpeed, L);
    if (want > load + 0.15) puff = Math.min(1, puff + (want - load));
    load += (want - load) * Math.min(1, dt * 0.8);
    puff *= Math.exp(-dt * 1.6);
    state.load = load;
    // all three sets share the load; the plume rate, darkness and exit speed follow it
    for (let i = 0; i < stacks.length; i++) {
      const p = stacks[i];
      plume(i, p.x, p.y, p.z, load, puff, dt, 8 + 26 * load, 2 + 3.5 * load);
    }

    // the truck on site, if any
    const a = rig.traffic && rig.traffic.state.active;
    if (a && a.truck.group.visible) {
      const g = a.truck.group;
      // the truck's frame as src/site/vehicles.js places it (its matrix may not be updated yet this frame)
      const sin = Math.sin(a.heading), cos = Math.cos(a.heading);
      _p.set(g.position.x + cos * TRUCK_STACK.x + sin * TRUCK_STACK.z, g.position.y + TRUCK_STACK.y, g.position.z - sin * TRUCK_STACK.x + cos * TRUCK_STACK.z);
      const accel = (a.v - lastV) / dt;
      lastV = a.v;
      const k = Math.min(1, 0.1 + Math.max(0, accel) * 0.9 + a.v * 0.02);
      // the stack's own motion carries the puff with the truck for a moment
      plume(stacks.length, _p.x, _p.y, _p.z, k, 0, dt, 5 + 24 * k, 1.5 + 3 * k, sin * a.v * 0.6, cos * a.v * 0.6);
    } else lastV = 0;
  }

  function clear() { carry.fill(0); puff = 0; }

  return { name: 'exhaust', update, clear, stacks, get load() { return load; } };
}
