import * as THREE from 'three';
import { LAYOUT as L } from '../../layout.js';
import { WIND, mulberry32 } from '../terrain.js';
import { sunDirection } from '../dayNight.js';
import { EffectPool, createEffectLight, LAMP_COUNT } from './pool.js';
import { createExhaust } from './exhaust.js';
import { createDust } from './dust.js';
import { createMud, mudPoolSize } from './mud.js';

/*
 * Rig effects: diesel exhaust, wind dust, flowing mud and vapour, driven by what the rig is doing.
 *
 * One-way link: the effects read the rig state, the layout, the trucks and the light, and never
 * write to any of them. Rig state is identical on every tick with the effects on or off
 * (scripts/effects-check.mjs). Every random number comes from the effects' own seeded generator.
 *
 * Draw calls: one per pool with live particles (smoke, dust, mud) plus the moving tank surface
 * while mud flows: four at most, none in the shadow pass.
 */

/** Wind speed in m/s at site time t: the tumbleweed gusts, building through the day. */
export function windSpeed(t, hours) {
  const gust = 1 + 0.45 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 1.3);
  const day = 0.75 + 0.5 * Math.max(0, Math.sin(((hours - 9) / 12) * Math.PI));   // strongest mid afternoon
  return 2.4 * Math.max(0.35, gust) * day;
}

/**
 * Fastest on-screen block speed at sim speed 1, m/s: the Live feed's limit (src/telemetry/liveDriver.js).
 * Every built-in move is slower: the empty elevator 3 m/s on screen, manual hoist 3 m/s.
 */
export const MAX_BLOCK_SPEED = 5;

/**
 * @param {object} rig the rig object from src/main.js (read only)
 * @param {object} opts
 * @param {object} opts.particles the shared ParticleSystem: its point size scale is reused
 * @param {() => boolean} [opts.reducedMotion] the visitor's reduced motion setting
 * @param {boolean} [opts.phone] lighter rates on phones
 */
export function createRigEffects(rig, { particles, reducedMotion = () => false, phone = false } = {}) {
  const group = new THREE.Group();
  group.name = 'RigEffects';
  const light = createEffectLight();
  const uScale = particles.material.uniforms.uScale;
  const pools = {
    smoke: new EffectPool(phone ? 420 : 700, 'smoke', light, uScale, 'EffectSmoke'),
    // wind dust at the strongest gust is about 112 puffs a second (half on phones) living 5 to 9 s, and
    // the truck's skirt adds up to about 20 a second: the old 450 (260) filled in strong gusts
    dust: new EffectPool(phone ? 420 : 820, 'dust', light, uScale, 'EffectDust'),
    // sized from the chip rate and the cuttings route, so every chip on its way has a slot
    mud: new EffectPool(mudPoolSize(rig.mud.effectPoints, phone), 'mud', light, uScale, 'EffectMud'),
  };
  for (const p of Object.values(pools)) group.add(p.points);
  const poolList = Object.values(pools);

  const rnd = mulberry32(5150);
  const state = {
    enabled: true,
    wind: new THREE.Vector3(),
    windSpeed: 0,
    load: 0,                 // generator load 0..1
    mudFlow: 0,              // returns shown, 0..1
    hoistSpeed: 0,           // m/s of block travel this frame
    time: 0,
  };
  const ctx = { rig, pools, rnd, state, phone, reducedMotion, L, light, group };
  const parts = [createExhaust(ctx), createDust(ctx), createMud(ctx)];

  const sunDir = new THREE.Vector3();
  const lowSun = new THREE.Color(1.0, 0.55, 0.3);
  const highSun = new THREE.Color(1.0, 0.94, 0.85);
  const skyDay = new THREE.Color(0.42, 0.45, 0.5);
  const skyNight = new THREE.Color(0.012, 0.015, 0.025);
  const lampCol = new THREE.Color(0.95, 0.97, 1.0);
  const _v = new THREE.Vector3();
  let lastQ = null;
  // what the last frame saw, to tell a jump of the rig state from real travel (see blockTravel)
  let lastSetback = null, lastMode = null, lastAttached = null;
  const jumps = { reset: 0, mode: 0, live: 0, fast: 0 };    // counted, for the checks

  /**
   * Block travel this frame, m/s of wall time, + up. A jump of the rig state is not travel. Reset, a
   * state load, a mode change, and taking over from or handing back to the Live feed can each move the
   * block in one go, by any amount (Reset lifts a low block to its start height; the hand-back lifts it
   * to the string top in the slips). They are found by what changed, not by speed, because a small
   * jump would pass any speed limit:
   *   - Reset and a state load replace the rig state (the controller builds or clones a fresh one, so
   *     its setback array is a new object)
   *   - a mode change changes animator.mode
   *   - the Live link changes animator.live.attached
   * That frame does not read the jump as travel, and the exhaust is settled to the new state: the
   * burst dropped, and the generator load set to what the new state asks for, so neither a burst nor
   * a ramp follows. Reset and a load start the block still (no travel); a mode change and the Live
   * link carry the travel of the frame before, so a hoist going on through the change carries on with
   * no step in the load. The rig state and its timing are not touched.
   * As a last guard, any other move faster than the block can go is read as the frame before's travel.
   * The limit follows the sim speed setting: the fastest on-screen block speed (MAX_BLOCK_SPEED) times
   * the setting, with a quarter of margin. Real travel is at most 3 m/s times the setting for the
   * built-in moves (12 m/s at speed 4) and 5 m/s in Live (which ignores the setting), so it is never cut off.
   */
  function blockTravel(s, dt) {
    const an = rig.animator;
    const attached = !!(an.live && an.live.attached);
    let jump = null;
    if (lastQ !== null) {
      if (s.setback !== lastSetback) jump = 'reset';
      else if (attached !== lastAttached) jump = 'live';
      else if (an.mode !== lastMode) jump = 'mode';
    }
    const prev = state.hoistSpeed;
    const raw = lastQ === null ? 0 : (s.q - lastQ) / dt;
    lastQ = s.q; lastSetback = s.setback; lastMode = an.mode; lastAttached = attached;
    if (jump) { jumps[jump]++; return { v: jump === 'reset' ? 0 : prev, jump: true }; }
    // the setting itself, not the running activity's share of it: a frame of several ticks can start
    // in Idle (real time) and end in a moving step at the full setting
    if (Math.abs(raw) > MAX_BLOCK_SPEED * Math.max(1, an.simSpeed || 1) * 1.25) { jumps.fast++; return { v: prev, jump: false }; }
    return { v: raw, jump: false };
  }

  // the sun's direction in view space for the shaded mud drops, per camera, with no allocation
  // the light is set just before the pools draw, so a held frame or a time change with no update
  // still shows the right light; once per rendered frame, however many pools draw
  let litFrame = -1;
  const viewSun = (r, s, cam) => {
    if (r.info.render.frame !== litFrame) { litFrame = r.info.render.frame; setLight(); }
    light.uSunView.value.copy(sunDir).transformDirection(cam.matrixWorldInverse);
  };

  function setLight() {
    const dn = rig.dayNight ? rig.dayNight.state : { time: 11, daylight: 1, lights: 0, elevation: 50 };
    sunDirection(dn.time, sunDir);
    const e = dn.elevation;
    const sunUp = THREE.MathUtils.smoothstep(e, -3, 12);
    light.uSunDir.value.copy(sunDir);
    light.uSunCol.value.copy(lowSun).lerp(highSun, THREE.MathUtils.smoothstep(e, 0, 25)).multiplyScalar(0.95 * sunUp);
    light.uAmb.value.copy(skyNight).lerp(skyDay, dn.daylight);
    light.uNight.value = 1 - THREE.MathUtils.smoothstep(dn.daylight, 0.05, 0.5);
    const spots = rig.dayNight && rig.dayNight.spots ? rig.dayNight.spots : [];
    for (let i = 0; i < LAMP_COUNT; i++) {
      if (spots[i]) light.uLampPos.value[i].copy(spots[i].position);
      else light.uLampPos.value[i].set(0, -1000, 0);
    }
    light.uLampCol.value.copy(lampCol).multiplyScalar(0.3 * dn.lights);
    // the sky's own colours, read from the sky dome, for the wet reflections
    const sky = rig.env && rig.env.skyMat && rig.env.skyMat.uniforms;
    if (sky && sky.zenith && sky.horizon) { light.uSkyZen.value.copy(sky.zenith.value); light.uSkyHor.value.copy(sky.horizon.value); }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    const s = rig.animator.state;
    state.time += dt;
    const hours = rig.dayNight ? rig.dayNight.state.time : 11;
    state.windSpeed = windSpeed(rig.site ? rig.site.time : state.time, hours);
    state.wind.copy(WIND).multiplyScalar(state.windSpeed);
    // block travel, read from the hoist position: lifting the string is the heaviest load
    const travel = blockTravel(s, dt);
    state.hoistSpeed = travel.v;
    // Reset, a state load, a mode change or the Live link: the exhaust starts from the new state, settled
    if (travel.jump) for (const part of parts) if (part.settle) part.settle(s, travel.v);
    for (const p of poolList) p.wind.copy(state.wind);
    setLight();
    if (state.enabled) for (const part of parts) part.update(dt, s);
    for (const p of poolList) p.update(dt);
  }

  function setEnabled(on) {
    state.enabled = on;
    if (!on) {
      for (const p of Object.values(pools)) p.clear();
      for (const part of parts) if (part.clear) part.clear();
    }
  }

  /** Particles alive in every pool. */
  const live = () => Object.values(pools).reduce((n, p) => n + p.live, 0);

  // every effect mesh sets the shared light before it draws (the pools and the mud surfaces)
  group.traverse((o) => { if (o.isPoints || o.isMesh) o.onBeforeRender = viewSun; });
  setLight();
  return { group, update, setEnabled, state, pools, parts, light, live, jumps, _v };
}
