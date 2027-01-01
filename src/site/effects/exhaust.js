import * as THREE from 'three';

/*
 * Diesel exhaust from the generator stacks and the truck exhaust stacks.
 *
 * The rig is electric (the power house feeds the drawworks, top drive and mud pumps), so the
 * generators carry the load of everything the rig does. Their load is worked out from the rig state:
 * a small house load, the mud pumps by flow, the top drive by RPM, and the drawworks while the block
 * lifts the string.
 *
 * A diesel plume is densest at the outlet and thins as it rises and spreads. At a steady load it is
 * a thin haze, a little thicker the higher the load. When the load steps up the governor opens the
 * fuel rack before the turbo catches up, which shows as a short dark burst; that burst is the only
 * dark smoke.
 *
 * The three sets are not copies: each stack has its own exit speed, puff rhythm, tint and share of
 * the load, from a fixed seed.
 *
 * Truck: the stack puffs harder as it pulls away and settles to a thin haze while it stands.
 */

// exhaust stack outlet on each generator container, relative to the container's centre on the ground
// (the stack and rain cap drawn in src/rig/auxiliary.js: x -4.5, z 0.6, cap top 6.05 m above the base)
const GEN_STACK = new THREE.Vector3(-4.5, 6.07, 0.6);
// truck exhaust stack top in the truck's own frame (src/site/vehicles.js truckBase: x 1.0, top 3.9 m, z 2.1)
const TRUCK_STACK = new THREE.Vector3(1.0, 3.95, 2.1);

const HAZE = new THREE.Color(0.6, 0.61, 0.64);     // pale grey-blue haze at a steady load
const LOADED = new THREE.Color(0.42, 0.41, 0.4);   // a little greyer at a high steady load
const PUFF = new THREE.Color(0.075, 0.07, 0.065);  // the dark burst when the load steps up

/** Generator load 0..1 from the rig state and the block speed (m/s, + up). Pure: the checks call it too. */
export function generatorLoad(s, hoistSpeed, L) {
  let load = 0.12;                                                     // lights, cabins, mud agitators
  load += 0.45 * Math.min(1, Math.max(0, s.flow) / L.drillingFlow);    // mud pumps
  load += 0.12 * Math.min(1, Math.max(0, s.rpm) / 150);                // top drive rotation
  const hanging = (s.connected || s.stringInElevator) && s.slips < 0.5;
  if (hoistSpeed > 0.05) load += hanging ? 0.4 * Math.min(1, hoistSpeed / 1.0) : 0.08;   // drawworks lifting the string, or the empty block
  return Math.min(1, load);
}

/**
 * Opacity of a puff of this plume at a steady load k (0..1), at the outlet. The pool's fade over the
 * puff's life then thins it as it rises (pool.js, kind 'smoke': fastest near the outlet).
 */
export const steadyAlpha = (k) => 0.16 + 0.12 * k;

export function createExhaust({ rig, pools, rnd, state, phone, L }) {
  const smoke = pools.smoke;
  const stacks = L.generatorZs.map((z) => new THREE.Vector3(L.generatorX + GEN_STACK.x, GEN_STACK.y, z + GEN_STACK.z));
  // each set its own character, from the effects' seeded generator
  const sets = stacks.map(() => ({
    share: 0.85 + rnd() * 0.3,          // share of the load (sets are not perfectly balanced)
    exit: 0.85 + rnd() * 0.35,          // exit speed
    tint: rnd() * 0.08 - 0.04,          // a little warmer or cooler grey
    phase: rnd() * Math.PI * 2,         // puff rhythm
    rhythm: 0.7 + rnd() * 0.6,          // Hz
    lag: 0.6 + rnd() * 0.5,             // 1/s, how fast its governor follows the load
    load: 0,
    puff: 0,
  }));
  const col = new THREE.Color();
  const _p = new THREE.Vector3();
  const rate = phone ? 0.55 : 1;
  let load = 0;
  const carry = new Float32Array(stacks.length + 1);
  let lastV = 0;

  function plume(i, x, y, z, k, dark, dt, perSecond, exitSpeed, warm, dirX = 0, dirZ = 0) {
    carry[i] += perSecond * dt * rate;
    while (carry[i] >= 1) {
      carry[i] -= 1;
      col.copy(HAZE).lerp(LOADED, k * 0.6).lerp(PUFF, dark);
      col.r += warm; col.b -= warm;
      const up = exitSpeed * (0.85 + rnd() * 0.3);
      smoke.emit(x + (rnd() - 0.5) * 0.1, y, z + (rnd() - 0.5) * 0.1,
        dirX + (rnd() - 0.5) * 0.3, up, dirZ + (rnd() - 0.5) * 0.3, {
          life: 3.2 + rnd() * 2 + k * 1 + dark * 2,
          size: 0.42 + k * 0.12 + dark * 0.3,
          grow: 6 + rnd() * 3 + dark * 2,
          alpha: steadyAlpha(k) + 0.65 * dark,
          color: col,
          drag: 0.55 + rnd() * 0.2,
          lift: 0.25 + k * 0.3 + dark * 0.3,
          floor: 0.05,
        });
    }
  }

  function update(dt, s) {
    const want = generatorLoad(s, state.hoistSpeed, L);
    load += (want - load) * Math.min(1, dt * 0.8);
    state.load = load;
    for (let i = 0; i < stacks.length; i++) {
      const p = stacks[i], m = sets[i];
      const w = Math.min(1, want * m.share);
      // a step up in load: the governor opens before the turbo catches up
      // (the gap between the load asked for and what the engine gives; nil at a steady load)
      const gap = w - m.load;
      if (gap > 0.04) m.puff = Math.max(m.puff, Math.min(1, (gap - 0.04) * 6));
      m.load += (w - m.load) * Math.min(1, dt * m.lag);
      m.puff *= Math.exp(-dt * 1.4);
      // a slight engine rhythm in the rate, so the plume is not a steady tube
      const beat = 1 + 0.25 * Math.sin(state.time * m.rhythm * Math.PI * 2 + m.phase);
      plume(i, p.x, p.y, p.z, m.load, m.puff, dt, (10 + 18 * m.load + 20 * m.puff) * beat, (2.2 + 3 * m.load + 2 * m.puff) * m.exit, m.tint);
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
      const pull = Math.min(1, Math.max(0, accel) * 0.9);
      const k = Math.min(1, 0.1 + a.v * 0.02);
      // the stack's own motion carries the puff with the truck for a moment
      plume(stacks.length, _p.x, _p.y, _p.z, k, pull * 0.8, dt, 5 + 24 * (k + pull), 1.5 + 3 * k, 0, sin * a.v * 0.6, cos * a.v * 0.6);
    } else lastV = 0;
  }

  function clear() {
    carry.fill(0);
    for (const m of sets) { m.puff = 0; m.load = 0; }
  }

  /**
   * The rig state jumped (Reset, a state load, a mode change, the Live link): drop the burst and the
   * load the engines were carrying, and start each set at the steady load the new state asks for, so
   * neither a burst nor a ramp follows. The plume already in the air drifts away as usual.
   */
  function settle(s, hoistSpeed = 0) {
    const want = generatorLoad(s, hoistSpeed, L);
    load = want;
    state.load = load;
    for (const m of sets) { m.puff = 0; m.load = Math.min(1, want * m.share); }
  }

  return { name: 'exhaust', update, clear, settle, stacks, sets, get load() { return load; } };
}
