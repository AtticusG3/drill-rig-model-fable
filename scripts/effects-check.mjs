// Rig effects check (exhaust, dust, mud, vapour). Runs the whole site in Node with no browser:
//   one-way   the rig state, the trucks and the animals are identical on every tick of a scripted
//             session (Drilling, Trip out, Trip in, Build stands, Idle, Live) with the effects not
//             built, built and on, and switched off and on part way. A planted fault, an effect that
//             nudges one rig state value by 1e-9, must be caught on the tick it happens, so the
//             comparison is shown to be able to fail on every run
//   exhaust   the generator plume follows the load: thin at idle, thicker while pumping and while
//             the block lifts the string; the stacks are read from the layout
//   dust      wind dust rises only in gusts over the lift speed, off bare ground and the road, never
//             on the pad's working area; every dust particle and every shared particle (trucks,
//             animals, eggs) rests on the ground under it and fades toward it, so none is cut by
//             the ground or sinks under a rise
//   mud       mud shows on the screens and tanks, the header sheet and the strands into the tank only
//             while returns flow; cuttings are many small chips; drips only while wet pipe
//             is pulled or a connection is broken out on a trip, in Live only while the feed reports
//             pumping, and every mud position is read from the layout
//   plume     an exhaust puff is densest at the outlet and thins as it rises; the three sets differ;
//             a steady load gives a thin haze and dark bursts only follow a step up in load
//   drips     drops at the rotary at least 3 px across from the Drill Floor view, at most 12 a second
//   budget    at most 6 extra draw calls at any tick, none in the shadow pass; particle counts stay
//             within the pools; switching the effects off empties every pool at once
// It does not render anything: look at the effects in a browser before you merge them.
//   node scripts/effects-check.mjs
import * as THREE from 'three';
import { buildRigScene } from './lib/rig-scene.mjs';
import { Report } from './lib/stage7-harness.mjs';
import { RigFeed } from './lib/rig-feed.mjs';
import { createRigEffects } from '../src/site/effects/index.js';
import { generatorLoad, steadyAlpha } from '../src/site/effects/exhaust.js';
import * as POOL from '../src/site/effects/pool.js';
const { EffectPool, createEffectLight } = POOL;
const STREAK_W = POOL.STREAK_W ?? 1;   // a tree without streaks: every mud particle is as wide as it is long
import { windSpeed } from '../src/site/effects/index.js';
import { ParticleSystem } from '../src/site/particles.js';
import { insidePad, terrainHeight } from '../src/site/terrain.js';
import { LAYOUT as L } from '../src/layout.js';
import { floodlightHeads } from '../src/rig/auxiliary.js';

const DT = 1 / 30;
const MAX_CALLS = 6;
const report = new Report('rig effects checks');
// exact values: the simulation is deterministic, so any change at all is a difference
const r4 = (v) => v;

// mode, seconds, and what the site does: the same session in every run
const SCRIPT = [['drilling', 150], ['hoisting', 240, 'water'], ['tripIn', 150], ['pipe', 120, 'fuel'], ['idle', 30], ['live', 90], ['drilling', 60]];

// Shared resettable 3D rig fixture reused across all sessions and fxRun cases (avoids rebuilding the scene 19+ times)
const sharedRig = buildRigScene();
const STATE_KEYS = Object.keys(sharedRig.animator.state);
const OBJ_KEYS = STATE_KEYS.filter((k) => {
  const v = sharedRig.animator.state[k];
  return v === null || typeof v === 'object';
});
const PRIM_KEYS = STATE_KEYS.filter((k) => !OBJ_KEYS.includes(k));
const HERD_LEN = sharedRig.wildlife.herds.reduce((n, h) => n + h.animals.length, 0);

function cloneObjField(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice();
  if (v.top && v.axis) {
    return {
      len: v.len, spin: v.spin, attach: v.attach, latched: v.latched, slot: v.slot, rackIndex: v.rackIndex,
      tx: v.top.x, ty: v.top.y, tz: v.top.z, ax: v.axis.x, ay: v.axis.y, az: v.axis.z,
    };
  }
  if (v.axis) return { ax: v.axis.x, ay: v.axis.y, az: v.axis.z };
  return structuredClone(v);
}

function sameObjField(snap, v) {
  if (snap === v) return true;
  if (snap === null || v === null || typeof snap !== 'object' || typeof v !== 'object') return false;
  if (Array.isArray(snap)) {
    if (!Array.isArray(v) || snap.length !== v.length) return false;
    for (let i = 0; i < snap.length; i++) if (snap[i] !== v[i]) return false;
    return true;
  }
  if (v.top && v.axis) {
    return snap.len === v.len && snap.spin === v.spin && snap.attach === v.attach && snap.latched === v.latched
      && snap.slot === v.slot && snap.rackIndex === v.rackIndex
      && snap.tx === v.top.x && snap.ty === v.top.y && snap.tz === v.top.z
      && snap.ax === v.axis.x && snap.ay === v.axis.y && snap.az === v.axis.z;
  }
  if (v.axis) return snap.ax === v.axis.x && snap.ay === v.axis.y && snap.az === v.axis.z;
  return JSON.stringify(snap) === JSON.stringify(v);
}

/** Capture every rig state value, plus the truck and the animals, without JSON.stringify or SHA1. */
function captureTick(rig) {
  const s = rig.animator.state;
  const prims = new Array(PRIM_KEYS.length);
  for (let i = 0; i < PRIM_KEYS.length; i++) prims[i] = s[PRIM_KEYS[i]];
  const objs = new Array(OBJ_KEYS.length);
  for (let i = 0; i < OBJ_KEYS.length; i++) objs[i] = cloneObjField(s[OBJ_KEYS[i]]);
  const t = rig.traffic.state;
  const a = t.active;
  const road = a ? [a.truck.name, r4(a.s), r4(a.v), r4(a.heading), a.stopIdx] : null;
  const herdsX = new Float64Array(HERD_LEN);
  const herdsZ = new Float64Array(HERD_LEN);
  const herdsS = new Array(HERD_LEN);
  let idx = 0;
  for (const h of rig.wildlife.herds) {
    for (const x of h.animals) {
      herdsX[idx] = r4(x.x);
      herdsZ[idx] = r4(x.z);
      herdsS[idx] = x.state;
      idx++;
    }
  }
  return { prims, objs, mode: rig.animator.mode, road, status: t.status, trips: t.trips, herdsX, herdsZ, herdsS };
}

/** Exact IEEE-754 comparison of live rig state against a captured baseline tick (catches 1e-9 nudges). */
function matchesTick(base, rig) {
  const s = rig.animator.state;
  const prims = base.prims;
  for (let i = 0; i < PRIM_KEYS.length; i++) {
    const a = prims[i], b = s[PRIM_KEYS[i]];
    if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) return false;
  }
  const objs = base.objs;
  for (let i = 0; i < OBJ_KEYS.length; i++) {
    if (!sameObjField(objs[i], s[OBJ_KEYS[i]])) return false;
  }
  if (base.mode !== rig.animator.mode) return false;
  const t = rig.traffic.state;
  if (base.status !== t.status || base.trips !== t.trips) return false;
  const a = t.active;
  if (base.road === null) { if (a !== null) return false; }
  else {
    if (a === null) return false;
    if (base.road[0] !== a.truck.name || base.road[1] !== r4(a.s) || base.road[2] !== r4(a.v) || base.road[3] !== r4(a.heading) || base.road[4] !== a.stopIdx) return false;
  }
  const hx = base.herdsX, hz = base.herdsZ, hs = base.herdsS;
  let idx = 0;
  for (const h of rig.wildlife.herds) {
    for (const x of h.animals) {
      if (hx[idx] !== r4(x.x) || hz[idx] !== r4(x.z) || hs[idx] !== x.state) return false;
      idx++;
    }
  }
  return true;
}

/**
 * One session. `effects`: 'none' (not built), 'on', 'toggle' (off for a spell part way) or
 * 'fault' (on, with a planted part that writes to the rig state once). `each(rig, fx, tick)` runs after every tick.
 */
function session(effects, each, { baseline = null, stopOnDiff = false } = {}) {
  const rig = sharedRig.reset({ withWildlife: true, withTraffic: true });
  rig.dayNight.setTime(13);      // early afternoon: the wind gusts over the dust lift speed and drops below it
  rig.dayNight.state.auto = false;
  const feed = new RigFeed({ program: 'drilling', seed: 11 });
  let fx = null;
  if (effects !== 'none') {
    fx = createRigEffects(rig, { particles: rig.particles });
    rig.scene.add(fx.group);
    if (effects === 'fault') {
      let done = false;
      fx.parts.push({ name: 'planted fault', update(dt, s) { if (!done && fx.state.time > 200) { s.flow += 1e-9; done = true; } } });
    }
  }
  const snaps = baseline ? null : [];
  let firstDiffTick = -1;
  let tick = 0, now = 0, next = 0, stopped = false;
  for (const [mode, seconds, truck] of SCRIPT) {
    if (stopped) break;
    rig.animator.setMode(mode);
    if (truck) rig.traffic.call(truck, rig.site.time);
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      // the receive clock is the scene's own clock (scripts/lib/rig-scene.mjs counts it from 0 by the tick)
      now = tick * DT * 1000;
      if (mode === 'live') {
        feed.step(DT);
        if (next < now) next = now;
        if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); rig.animator.live.validator.ingest(JSON.stringify(m), now); }
      }
      if (effects === 'toggle' && tick === 2400) fx.setEnabled(false);
      if (effects === 'toggle' && tick === 4200) fx.setEnabled(true);
      rig.stepSim(DT, { withWildlife: true, applyView: false });
      if (fx) fx.update(DT);
      if (baseline) {
        if (firstDiffTick === -1 && (tick >= baseline.length || !matchesTick(baseline[tick], rig))) {
          firstDiffTick = tick;
          if (stopOnDiff) { stopped = true; break; }
        }
      } else {
        snaps.push(captureTick(rig));
      }
      if (each) each(rig, fx, tick);
      tick++;
    }
  }
  if (fx) rig.scene.remove(fx.group);
  return { rig, fx, snaps, tickCount: tick, firstDiff: firstDiffTick };
}

/* ---------------- one-way link ---------------- */
const base = session('none');
const mudSeen = { joint: 0, chipLum: 0, chipLumN: 0, chipFallSamples: 0, dripMaxW: 0, dripMinStretch: Infinity, dripMaxLen: 0, dripSizes: new Set(), dripWin: [], dripTotal: 0, dripPeak: 0, chipSamples: 0, chipsMin: 1e9, bigChips: 0, meshLate: 0, flowTicks: 0, shownWhileFlowing: 0, shownLongAfterStop: 0, dripTicks: 0, dripOutOfTurn: 0, liveTicks: 0, liveFlowTicks: 0, liveWrong: 0, sinceFlow: 1e9, sinceBreak: 1e9, drips: 0 };
const exhaustSeen = { steady: 0, lastWant: -1, steadyPuff: 0, stepPuffs: 0, watch: 0, lastAct: '' };
const dustSeen = { wind: 0, truck: 0, inGust: 0, calm: 0, onPad: 0, below: 0 };
let maxCalls = 0, shadowCasters = 0, maxLive = 0, overCap = 0, finite = true;
const loadBy = {};
const on = session('on', (rig, fx, tick) => {
  let calls = 0;
  fx.group.traverse((o) => {
    if (o.isPoints || o.isMesh) {
      if (o.visible) calls++;
      if (o.castShadow) shadowCasters++;
    }
  });
  maxCalls = Math.max(maxCalls, calls);
  maxLive = Math.max(maxLive, fx.live());
  for (const p of Object.values(fx.pools)) {
    if (p.live > p.capacity) overCap++;
    if (tick % 30 === 0) for (let i = 0; i < p.pos.length; i++) if (!Number.isFinite(p.pos[i])) { finite = false; break; }
  }
  const dp = fx.pools.dust;
  const dc = fx.parts[1].counts;
  const raised = dc.wind - dustSeen.wind;
  const skirt = dc.truck - dustSeen.truck;      // the truck's skirt is raised after the wind dust on each tick
  dustSeen.wind = dc.wind;
  dustSeen.truck = dc.truck;
  if (raised > 0) {
    if (fx.state.windSpeed > fx.parts[1].LIFT_FROM) dustSeen.inGust += raised; else dustSeen.calm += raised;
    // the wind dust just raised: the newest slots before the skirt's (the pool keeps the slot of each
    // recent emit in `order`; an older pool without it took slots in ring order from its cursor)
    for (let k = skirt + 1; k <= skirt + raised; k++) {
      const i = dp.order ? dp.order[((dp.emitted - k) % dp.capacity + dp.capacity) % dp.capacity] : (dp.cursor - k + dp.capacity) % dp.capacity;
      if (insidePad(dp.pos[i * 3], dp.pos[i * 3 + 2], 0)) dustSeen.onPad++;
    }
  }
  if (tick % 15 === 0) for (let i = 0; i < dp.capacity; i++) {
    if (dp.life[i] > 0 && dp.pos[i * 3 + 1] < dp.floor[i] - 1e-6) dustSeen.below++;
  }
  {
    const s = rig.animator.state;
    const mp = fx.parts[2];
    const flowing = s.pumpsOn && s.flow > 0 && s.returnsTo === 'active';
    const shown = mp.surfaces.visible;
    mudSeen.sinceFlow = flowing ? 0 : mudSeen.sinceFlow + DT;
    if (flowing) { mudSeen.flowTicks++; if (shown) mudSeen.shownWhileFlowing++; }
    if (shown && mudSeen.sinceFlow > 8) mudSeen.shownLongAfterStop++;
    // drips at the rotary, read from the mud pool itself, not from the effect's own counters: a drip
    // is a falling particle (gravity on) born this tick within 0.2 m of the well axis, above the rotary,
    // with almost no sideways speed (splashes and the joint spill fly outwards; the wet film on the
    // pipe wall has no gravity: it slides with the pipe and does not fall). Real width: a round drop is
    // as wide as its size; a streak (shape 2) is STREAK_W of its size. Stretch: length over width
    let dripped = 0;
    {
      const pool = fx.pools.mud;
      for (let i = 0; i < pool.capacity; i++) {
        if (pool.life[i] <= 0 || pool.span[i] - pool.life[i] > DT + 1e-6) continue;
        const x = pool.pos[i * 3], y = pool.pos[i * 3 + 1], z = pool.pos[i * 3 + 2];
        const side = Math.hypot(pool.vel[i * 3], pool.vel[i * 3 + 2]);
        if (Math.hypot(x, z) > 0.2 || y <= L.rotaryTopY + 0.05 || side > 0.1 || pool.gravity[i] <= 0 || Math.abs(pool.shape[i] - 1) < 0.01) continue;
        dripped++;
        const streak = Math.abs(pool.shape[i] - 2) < 0.01;
        const grown = pool.size[i] * (1 + pool.grow[i]);         // the size it grows to over its life
        const w = streak ? grown * STREAK_W : grown;
        mudSeen.dripMaxW = Math.max(mudSeen.dripMaxW, w);
        mudSeen.dripMinStretch = Math.min(mudSeen.dripMinStretch, streak ? 1 / STREAK_W : 1);
        mudSeen.dripMaxLen = Math.max(mudSeen.dripMaxLen, grown);
        mudSeen.dripSizes.add(Math.round(pool.size[i] * 1000));
      }
    }
    mudSeen.dripWin.push(dripped); if (mudSeen.dripWin.length > 30) mudSeen.dripTotal -= mudSeen.dripWin.shift();
    mudSeen.dripTotal += dripped; mudSeen.dripPeak = Math.max(mudSeen.dripPeak, mudSeen.dripTotal);
    const spilt = mp.counts.joint - mudSeen.joint;
    mudSeen.joint = mp.counts.joint;
    // cuttings: count the chips and their sizes while returns flow
    if (flowing && mp.flow > 0.9 && tick % 30 === 0) {
      const mp2 = fx.pools.mud;
      let chips = 0, big = 0, lum = 0, falling = 0;
      for (let i = 0; i < mp2.capacity; i++) if (mp2.life[i] > 0 && Math.abs(mp2.shape[i] - 1) < 0.01) {
        chips++; if (mp2.size[i] > 0.07) big++;
        lum += 0.2126 * mp2.col[i * 3] + 0.7152 * mp2.col[i * 3 + 1] + 0.0722 * mp2.col[i * 3 + 2];
        if (mp2.gravity[i] > 0) falling++;          // on the deck chips have no gravity; off the lip they fall
      }
      mudSeen.chipSamples++; mudSeen.chipsMin = Math.min(mudSeen.chipsMin, chips); mudSeen.bigChips += big;
      mudSeen.chipLum += lum; mudSeen.chipLumN += chips; mudSeen.chipFallSamples += falling > 0 ? 1 : 0;
    }
    // with no returns for more than 8 s, no mud part may draw: surfaces, sheet and strands share one mesh
    if (mudSeen.sinceFlow > 8 && mp.surfaces.visible) mudSeen.meshLate++;
    if (s.label === 'Iron roughneck breaks out and spins out the connection' || s.label === 'Iron roughneck breaks out and spins out the lower connection') mudSeen.sinceBreak = 0;
    else mudSeen.sinceBreak += DT;
    const wetPull = s.stringInElevator && !s.connected && s.slips < 0.5 && fx.state.hoistSpeed > 0.05;
    if (dripped > 0) { mudSeen.dripTicks++; if (!wetPull) mudSeen.dripOutOfTurn++; }
    if (spilt > 0 && mudSeen.sinceBreak > 3.05) mudSeen.dripOutOfTurn++;
    if (rig.animator.mode === 'live') {
      mudSeen.liveTicks++;
      const fed = !!(rig.animator.live.snap && rig.animator.live.snap.pumpsOn);
      if (fed) mudSeen.liveFlowTicks++;
      // with the feed not reporting pumping for over 8 s, nothing may show
      mudSeen.liveQuiet = fed ? 0 : (mudSeen.liveQuiet || 0) + DT;
      if (shown && mudSeen.liveQuiet > 8) mudSeen.liveWrong++;
    }
  }
  {
    const ex = fx.parts[0], s = rig.animator.state;
    const want = generatorLoad(s, fx.state.hoistSpeed, L);
    exhaustSeen.steady = Math.abs(want - exhaustSeen.lastWant) < 1e-6 ? exhaustSeen.steady + DT : 0;
    if (exhaustSeen.steady > 20 && ex.sets.some((m) => m.puff > 0.05)) exhaustSeen.steadyPuff++;
    if (s.activity === 'pumpsUp' && exhaustSeen.lastAct !== 'pumpsUp') exhaustSeen.watch = 4;
    if (exhaustSeen.watch > 0) { exhaustSeen.watch -= DT; if (ex.sets.some((m) => m.puff > 0.2)) { exhaustSeen.stepPuffs++; exhaustSeen.watch = 0; } }
    exhaustSeen.lastWant = want; exhaustSeen.lastAct = s.activity;
  }
  const act = rig.animator.mode === 'idle' && !rig.animator.busy ? 'idleMode' : rig.animator.state.activity;
  (loadBy[act] ||= []).push(fx.state.load);
}, { baseline: base.snaps });
const toggle = session('toggle', null, { baseline: base.snaps });
const fault = session('fault', null, { baseline: base.snaps, stopOnDiff: true });
const dOn = on.firstDiff;
const dToggle = toggle.firstDiff;
const dFault = fault.firstDiff;
const faultTick = Math.round(200 / DT);
report.check('FX-1', `rig state, trucks and animals identical on every tick with the effects not built and on (${base.tickCount} ticks, every mode, Live included)`,
  dOn === -1 && base.tickCount === on.tickCount && base.tickCount > 20000, dOn === -1 ? `${base.tickCount} ticks compared` : `first difference at tick ${dOn}`);
report.check('FX-2', 'identical again with the effects switched off for a minute part way and back on',
  dToggle === -1 && toggle.tickCount === base.tickCount, dToggle === -1 ? 'no difference' : `first difference at tick ${dToggle}`);
report.check('FX-3', 'the comparison can fail: a planted effect that adds 1e-9 L/min to the flow once is caught on that tick',
  dFault !== -1 && Math.abs(dFault - faultTick) <= 1, `planted at tick ${faultTick}, caught at tick ${dFault}`);
base.snaps.length = 0;

/* ---------------- budget ---------------- */
report.check('FX-4', `at most ${MAX_CALLS} extra draw calls on any tick, none cast a shadow`, maxCalls <= MAX_CALLS && shadowCasters === 0, `${maxCalls} at most, ${shadowCasters} shadow casters`);
const caps = Object.values(on.fx.pools).map((p) => `${p.points.name} ${p.capacity}`).join(', ');
report.check('FX-5', 'particles stay within their pools and every position is finite', overCap === 0 && finite && maxLive > 0, `${maxLive} alive at most (pools: ${caps})`);
{
  on.fx.setEnabled(false);
  on.fx.update(DT);
  const left = on.fx.live();
  let shown = 0;
  on.fx.group.traverse((o) => { if ((o.isPoints || o.isMesh) && o.visible) shown++; });
  report.check('FX-6', 'switching the effects off empties every pool at once and draws nothing', left === 0 && shown === 0, `${left} particles, ${shown} visible parts`);
}

/* ---------------- exhaust ---------------- */
{
  const mean = (a) => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const idle = mean((loadBy.idleMode || []).slice(-300)), drill = mean(loadBy.drilling), pull = mean(loadBy.pulling), flowCheck = mean(loadBy.flowCheck);
  report.check('FX-7', 'generator load is low in Idle and in a flow check (pumps off, string still), high drilling, and raised pulling a stand with the pumps off',
    idle < 0.2 && flowCheck < 0.2 && drill > 0.5 && pull > flowCheck + 0.25, `mean load last 10 s of Idle ${idle.toFixed(2)}, flow check ${flowCheck.toFixed(2)}, drilling ${drill.toFixed(2)}, pulling ${pull.toFixed(2)}`);
  // the load rule by itself: pure, reads only the state
  const s = { flow: 0, rpm: 0, connected: true, stringInElevator: false, slips: 1 };
  const frozen = JSON.stringify(s);
  const a = generatorLoad(s, 0, L), b = generatorLoad({ ...s, flow: L.drillingFlow }, 0, L), c = generatorLoad({ ...s, slips: 0 }, 1, L);
  report.check('FX-8', 'load rule: pumps and hoisting each raise it, and it never writes to the state', b > a + 0.3 && c > a + 0.3 && JSON.stringify(s) === frozen, `idle ${a.toFixed(2)}, pumping ${b.toFixed(2)}, hoisting ${c.toFixed(2)}`);
  // stacks come from the layout, not typed in
  const ok = on.fx.parts[0].stacks.length === L.generatorZs.length && on.fx.parts[0].stacks.every((p, i) => Math.abs(p.z - (L.generatorZs[i] + 0.6)) < 1e-9 && Math.abs(p.x - (L.generatorX - 4.5)) < 1e-9);
  report.check('FX-9', 'one exhaust plume per generator, at the stack read from the layout', ok, on.fx.parts[0].stacks.map((p) => `(${p.x}, ${p.z})`).join(' '));
}

/* ---------------- exhaust plume shape ---------------- */
{
  // FX-19: one puff in the smoke pool is densest at the outlet and thins as it rises and spreads
  const pool = new EffectPool(8, 'smoke', createEffectLight(), { value: 1000 }, 'probe');
  const c = new THREE.Color(0.6, 0.6, 0.6);
  pool.emit(0, 6, 0, 0, 3, 0, { life: 4, size: 0.5, grow: 7, alpha: 0.3, color: c, drag: 0.6, lift: 0.4 });
  const at = [];
  for (let t = 0; t <= 4; t += DT) { pool.update(DT); if (pool.life[0] > 0) at.push([pool.pos[1] - 6, pool.alpha[0] * pool.size[0] * pool.size[0], pool.alpha[0]]); }
  // column opacity along the plume: alpha per unit area stays highest near the outlet; peak in the first tenth of the life
  const peak = at.reduce((b, x, i) => (x[2] > at[b][2] ? i : b), 0);
  const early = at[Math.floor(at.length * 0.1)][2], mid = at[Math.floor(at.length * 0.5)][2], late = at[Math.floor(at.length * 0.85)][2];
  report.check('FX-19', 'an exhaust puff is most opaque within its first tenth of a life (near the outlet) and thins as it rises', peak < at.length * 0.1 && early > mid && mid > late,
    `peak at ${(100 * peak / at.length).toFixed(0)}% of its life, opacity ${early.toFixed(3)} at 10%, ${mid.toFixed(3)} at 50%, ${late.toFixed(3)} at 85%`);
  // FX-20: the three sets differ, and at a steady load the plume is a thin haze; the dark burst comes only with a step up
  const ex = on.fx.parts[0];
  const sets = ex.sets.map((m) => [m.share, m.exit, m.tint, m.rhythm].map((v) => v.toFixed(3)).join(','));
  report.check('FX-20', 'the three generator plumes are not copies: each has its own share of the load, exit speed, tint and rhythm', new Set(sets).size === sets.length && sets.length === 3, sets.join(' | '));
  report.check('FX-21', 'steady-load plume opacity at the outlet is a thin haze: under 0.3 at any steady load', steadyAlpha(0) < 0.3 && steadyAlpha(1) < 0.3, `${steadyAlpha(0).toFixed(2)} at idle, ${steadyAlpha(1).toFixed(2)} at full load`);
  report.check('FX-22', 'dark bursts only follow a step up in load: none after 20 s at a steady load, and a burst within 4 s of pumps coming up',
    exhaustSeen.steadyPuff === 0 && exhaustSeen.stepPuffs > 0, `${exhaustSeen.steadyPuff} ticks dark at a steady load, ${exhaustSeen.stepPuffs} pump starts with a burst`);
}

/* ---------------- dust ---------------- */
{
  let lo = Infinity, hi = 0;
  for (let t = 0; t < 600; t += 0.5) for (const h of [7, 15]) { const w = windSpeed(t, h); lo = Math.min(lo, w); hi = Math.max(hi, w); }
  const lift = on.fx.parts[1].LIFT_FROM;
  report.check('FX-10', 'wind dust rises in gusts over the lift speed and not in the calm between them, and never on the pad',
    dustSeen.inGust > 50 && dustSeen.calm === 0 && dustSeen.onPad === 0 && lo < lift && hi > lift,
    `${dustSeen.inGust} raised in gusts, ${dustSeen.calm} in calm, ${dustSeen.onPad} started on the pad; wind ${lo.toFixed(1)} to ${hi.toFixed(1)} m/s, lifts above ${lift} m/s`);
  report.check('FX-11', 'no dust particle ever sits below the ground under it', dustSeen.below === 0, `${dustSeen.below} below`);
  // shared particles (trucks, animals, eggs): floor is the ground where they were emitted, off the pad too
  const ps = new ParticleSystem(50);
  const spots = [[0, 0], [120, 40], [-150, -90], [24, 300], [200, -200]];
  const c = new THREE.Color(1, 1, 1);
  let bad = 0, rise = 0;
  for (const [x, z] of spots) {
    const g = terrainHeight(x, z);
    const i = ps.cursor;
    ps.emit(x, g + 0.3, z, 0, -3, 0, { life: 3, color: c });
    rise = Math.max(rise, Math.abs(g));
    if (ps.floor[i] !== Math.fround(g)) bad++;
  }
  for (let k = 0; k < 60; k++) ps.update(DT);
  let sunk = 0;
  for (let k = 0; k < spots.length; k++) if (ps.pos[k * 3 + 1] < terrainHeight(spots[k][0], spots[k][1]) + 0.05 - 1e-6) sunk++;
  report.check('FX-12', 'shared particles keep the ground height where they were emitted and rest on it, on the pad and off it', bad === 0 && sunk === 0 && rise > 0.2,
    `${bad} wrong floors, ${sunk} sunk, ground up to ${rise.toFixed(2)} m off zero at the test spots`);
}

/* ---------------- mud ---------------- */
{
  // FX-13: in the 'on' session, mud surfaces show and spill flows only on ticks with returns
  // flowing (pumps on, flow > 0, returns to the active system), fading within a few seconds
  // after the pumps stop. Mud drops only while pumps on or wet pipe is pulled or a joint was
  // just broken out.
  const m = mudSeen;
  report.check('FX-13', 'mud shows on the screens and tanks only while returns flow, and is gone within 8 s of the pumps stopping',
    m.flowTicks > 1000 && m.shownWhileFlowing > 0.95 * m.flowTicks && m.shownLongAfterStop === 0,
    `${m.flowTicks} ticks with returns, mud shown on ${m.shownWhileFlowing}; shown more than 8 s after the pumps stopped on ${m.shownLongAfterStop}`);
  report.check('FX-14', 'drips at the rotary only while wet pipe is pulled, or for 3 s after a connection is broken out on a trip',
    m.dripTicks > 0 && m.dripOutOfTurn === 0, `${m.dripTicks} ticks dripping, ${m.dripOutOfTurn} out of turn`);
  report.check('FX-15', 'in Live, mud flows only while the feed reports pumping', m.liveTicks > 0 && m.liveWrong === 0 && m.liveFlowTicks > 0,
    `${m.liveTicks} Live ticks, ${m.liveFlowTicks} with the feed pumping, ${m.liveWrong} showing mud without it`);
  report.check('FX-17', 'cuttings are many small chips at full returns: at least 100 at every sample, none over 7 cm',
    m.chipSamples > 100 && m.chipsMin >= 100 && m.bigChips === 0, `${m.chipSamples} samples, fewest ${m.chipsMin} chips, ${m.bigChips} over 7 cm`);
  report.check('FX-18', 'no mud surface, sheet or strand draws more than 8 s after returns stop', m.meshLate === 0 && m.flowTicks > 0, `${m.meshLate} ticks drawn late`);
  {
    // cuttings come off the screen coated in mud: dark, near the mud's own colour (wet mud is 0.10 in
    // linear luminance, the old dry chips about 0.18), and they keep dropping off the discharge lip
    const lum = m.chipLum / Math.max(1, m.chipLumN);
    report.check('FX-24', 'cuttings on the screens are mud coated, mean linear luminance under 0.12, and some fall off the lip in at least 80% of samples at full returns',
      m.chipLumN > 0 && lum < 0.12 && m.chipFallSamples >= 0.8 * m.chipSamples,
      `mean chip luminance ${lum.toFixed(3)} over ${m.chipLumN} chip samples; chips falling off the lip in ${m.chipFallSamples} of ${m.chipSamples} samples`);
  }
  {
    // true to life: a run of mud off the pipe is a thin streak, not a ball. The old FX-23 asked for
    // drops at least 3 px across from the Drill Floor preset; that requirement was dropped (it made
    // the drops as wide as the pipe), so this check now bounds real width, shape and rate instead
    const sizes = mudSeen.dripSizes.size;
    report.check('FX-23', 'drips at the rotary are true to life: no wider than 2 cm, stretched along the fall (length at least 3 times width), varied in size, at most 8 a second',
      m.dripTicks > 0 && m.dripMaxW <= 0.02 && m.dripMinStretch >= 3 && sizes >= 5 && m.dripPeak <= 8,
      `widest ${(m.dripMaxW * 100).toFixed(1)} cm, least stretched ${m.dripMinStretch.toFixed(1)}:1, longest ${(m.dripMaxLen * 100).toFixed(1)} cm, ${sizes} sizes, most in any second ${m.dripPeak}`);
  }
  // positions come from the layout through rig.mud.effectPoints
  const P = on.rig.mud.effectPoints;
  const posOk = P.tankTops.length === L.mudTankZs.length + 1 && P.tankTops.slice(1).every((t, i) => t.z === L.mudTankZs[i] && t.x === L.mudTankX)
    && P.screens.every((sc) => Math.abs(sc.z - (L.shakerTankZ - 0.1)) < 1e-9);
  report.check('FX-16', 'mud surfaces and spill points are read from the layout', posOk, `${P.screens.length} screens at z ${P.screens.map((s) => s.z).join(', ')}, ${P.tankTops.length} tank tops`);
}

/* ---------------- direction, where things end up, pools, false bursts ---------------- */
/**
 * A short run of the site with the effects on. `phone` and `reduced` as the browser sets them, `dt` the
 * frame step (0.1 s is the browser's clamp), `simSpeed` the panel setting. `each(rig, fx, tick)` after
 * every tick. Every pool's emit is watched: an emit that takes a slot still holding a live particle is
 * counted as overwritten (the slot it takes is read the way the pool itself chooses it).
 */
function fxRun({ phone = false, dt = DT, seconds = 60, mode = 'drilling', reduced = false, simSpeed = 1, hours = 13, before, each } = {}) {
  const rig = sharedRig.reset({ withWildlife: false, withTraffic: false });
  rig.dayNight.setTime(hours);
  rig.dayNight.state.auto = false;
  rig.animator.simSpeed = simSpeed;
  const fx = createRigEffects(rig, { particles: rig.particles, phone, reducedMotion: () => reduced });
  rig.scene.add(fx.group);
  const watch = {};
  for (const [name, p] of Object.entries(fx.pools)) {
    const w = watch[name] = { emits: 0, overwritten: 0, refused: 0, counting: false };
    const orig = p.emit.bind(p);
    p.emit = (...a) => {
      const next = p.free ? (p.nFree > 0 ? p.free[p.nFree - 1] : -1) : p.cursor;
      const wasLive = next >= 0 && p.life[next] > 0;
      const r0 = p.refused || 0;
      const i = orig(...a);
      if (w.counting) {
        w.emits++;
        if ((p.refused || 0) > r0) w.refused++;
        else if (i === next && wasLive) w.overwritten++;
      }
      return i;
    };
  }
  if (before) before(rig, fx);
  if (mode) rig.animator.setMode(mode);
  const n = Math.round(seconds / dt);
  for (let tick = 0; tick < n; tick++) {
    rig.stepSim(dt, { withWildlife: false, applyView: false });
    fx.update(dt);
    if (each) each(rig, fx, tick, watch);
  }
  rig.scene.remove(fx.group);
  return { rig, fx, watch };
}

const isChip = (p, i) => p.life[i] > 0 && Math.abs(p.shape[i] - 1) < 0.01;
{
  // FX-25 to FX-27: about 90 s at full returns, every chip and every mud drop followed tick by tick
  const seen = { deck: 0, uphill: 0, inTank: 0, lying: 0, lyingOut: 0, binSamples: 0, binSamplesWith: 0, gouts: 0, goutsOff: 0, ended: 0, endedInTank: 0 };
  let P = null, tanks = null, binsOk = false, fullFor = 0;
  const prevLife = [];
  fxRun({
    seconds: 150,
    each(rig, fx, tick) {
      const mp = fx.pools.mud;
      if (!P) {
        P = rig.mud.effectPoints;
        // tank footprints and rims (the static mud surface is 6 cm over the rim)
        tanks = P.tankTops.map((t) => ({ x0: t.x - t.length / 2 - 0.1, x1: t.x + t.length / 2 + 0.1, z0: t.z - t.width / 2 - 0.1, z1: t.z + t.width / 2 + 0.1, top: t.y - 0.06 }));
        binsOk = Array.isArray(P.bins) && P.bins.length === P.screens.length;
        for (let i = 0; i < mp.capacity; i++) prevLife.push(0);
      }
      if (fx.parts[2].flow < 0.95) { fullFor = 0; for (let i = 0; i < mp.capacity; i++) prevLife[i] = mp.life[i]; return; }
      fullFor += DT;
      const inTank = (x, y, z, above) => tanks.some((t) => x > t.x0 && x < t.x1 && z > t.z0 && z < t.z1 && y < t.top + above);
      // inside a bin's walls, below its rim or on the heap where it mounds over the rim
      const inBin = (x, y, z) => binsOk && P.bins.some((b) => Math.abs(x - b.x) < b.width / 2 - b.wall && Math.abs(z - b.z) < b.depth / 2 - b.wall && y > 0 && y < Math.max(b.height, b.heap ? b.heap.peak + 0.05 : 0));
      let lyingInBins = 0;
      for (let i = 0; i < mp.capacity; i++) {
        const j = i * 3;
        const x = mp.pos[j], y = mp.pos[j + 1], z = mp.pos[j + 2];
        if (isChip(mp, i)) {
          // on a screen deck: no gravity, above the basket, inside its footprint
          const sc = P.screens.find((s) => Math.abs(x - s.x) < s.length / 2 + 0.05 && Math.abs(z - s.z) < s.width / 2 + 0.35 && y > s.y + 0.15);
          if (sc && mp.gravity[i] === 0) {
            seen.deck++;
            // down the slope toward the discharge end at -Z: moving -Z and down
            if (!(mp.vel[j + 2] < 0 && mp.vel[j + 1] < 0)) seen.uphill++;
          }
          if (inTank(x, y, z, 0.15)) seen.inTank++;
          // at rest (no gravity, not moving): every one must be lying in a bin
          if (mp.gravity[i] === 0 && mp.vel[j] === 0 && mp.vel[j + 1] === 0 && mp.vel[j + 2] === 0) {
            seen.lying++;
            if (inBin(x, y, z)) lyingInBins++; else seen.lyingOut++;
          }
        }
        // a particle that ended this tick: the pool leaves a landed drop where it crossed its floor
        if (prevLife[i] > 0 && mp.life[i] <= 0) {
          if (Math.abs(mp.shape[i] - 1) < 0.01) {
            seen.ended++;
            if (inTank(x, y, z, 0.15)) seen.endedInTank++;
          } else if (Math.abs(mp.shape[i]) < 0.01 && z < P.possumBelly.z && z > P.possumBelly.z - 2.5 && y > 2) {
            // a gout off the header weir: it must come down on a screen deck (liquid goes on to the tank through it)
            seen.gouts++;
            if (!P.screens.some((s) => Math.abs(x - s.x) < s.length / 2 + 0.05 && Math.abs(z - s.z) < s.width / 2 + 0.1)) seen.goutsOff++;
          }
        }
        prevLife[i] = mp.life[i];
      }
      // sampled once the first chips have had time to reach the bins (the route is under 12 s)
      if (tick % 15 === 0 && fullFor > 12) { seen.binSamples++; if (lyingInBins >= 10) seen.binSamplesWith++; }
    },
  });
  report.check('FX-25', 'cuttings on the screens move down the slope to the discharge lip (toward -Z and down), every chip on a deck at full returns',
    seen.deck > 10000 && seen.uphill === 0, `${seen.deck} deck chip samples, ${seen.uphill} not moving down the slope`);
  report.check('FX-26', 'cuttings leave the mud system: none ever inside a tank footprint below 15 cm over the rim, none ends there, every chip at rest lies in a cuttings bin, and from 12 s into full returns chips lie in the bins at 95% of samples',
    binsOk && seen.inTank === 0 && seen.endedInTank === 0 && seen.lying > 0 && seen.lyingOut === 0 && seen.binSamples > 50 && seen.binSamplesWith >= 0.95 * seen.binSamples,
    `${binsOk ? P.bins.length : 0} bins; ${seen.inTank} chip samples and ${seen.endedInTank} of ${seen.ended} chip ends inside a tank; ${seen.lying} at rest, ${seen.lyingOut} of them outside a bin; at least 10 lying in the bins at ${seen.binSamplesWith} of ${seen.binSamples} samples`);
  // the liquid: strands fall from under each screen to the shaker tank's mud, and the gouts land on the screens
  const surf = on.fx.parts[2].surfaces.geometry;
  const pos = surf.getAttribute('position'), flow = surf.getAttribute('aFlow');
  const P0 = on.rig.mud.effectPoints, t0 = P0.tankTops[0];
  let strands = 0, strandsOff = 0;
  for (let v = 0; v < pos.count; v++) {
    if (Math.abs(flow.getX(v) - 3) > 0.01 || flow.getY(v) < 0.99) continue;     // the bottom ends of the strands
    strands++;
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    const intoTank = Math.abs(x - t0.x) < t0.length / 2 && Math.abs(z - t0.z) < t0.width / 2 && Math.abs(y - (t0.y + 0.01)) < 0.02;
    const underScreen = P0.screens.some((s) => Math.abs(x - s.x) < s.length / 2 && Math.abs(z - s.z) < s.width / 2);
    if (!intoTank || !underScreen) strandsOff++;
  }
  report.check('FX-27', 'liquid falls through the screens into the shaker tank: every strand ends on the tank\'s mud under its screen, and every gout off the weir lands on a screen',
    strands > 0 && strandsOff === 0 && seen.gouts > 50 && seen.goutsOff === 0, `${strands} strand ends, ${strandsOff} elsewhere; ${seen.gouts} gouts, ${seen.goutsOff} off the screens`);
}
{
  // FX-28: at full returns no emit ever takes a slot holding a live particle, and refusals are at or near zero
  const rows = [];
  let ok = true;
  for (const phone of [false, true]) for (const dt of [DT, 0.1]) {
    let fullTicks = 0;
    const r = fxRun({ phone, dt, seconds: 110, each(rig, fx, tick, watch) {
      const full = fx.parts[2].flow > 0.95;
      if (full) fullTicks++;
      for (const w of Object.values(watch)) w.counting = full;
    } });
    const route = r.fx.parts[2].routeStats;
    const parts = Object.entries(r.watch).map(([n, w]) => {
      const bad = w.overwritten > 0 || w.refused > Math.max(1, 0.001 * w.emits);
      if (bad) ok = false;
      return `${n} ${w.emits} emits ${w.overwritten} over live ${w.refused} refused`;
    });
    if (!route || route.refused > 0) ok = false;
    if (fullTicks * dt < 30) ok = false;
    rows.push(`${phone ? 'phone' : 'desktop'} dt ${dt.toFixed(3)} (${(fullTicks * dt).toFixed(0)} s full): ${parts.join(', ')}; route ${route ? `${route.peak} of ${route.cap}, ${route.refused} refused` : 'none'}`);
  }
  report.check('FX-28', 'at full returns, desktop and phone, 1/30 s and 0.1 s steps: no particle written over a live one in any pool, refusals at most 0.1% of emits, none in the cuttings route',
    ok, rows.join('\n      '));
}
{
  // FX-29: Reset from a low block in Idle is not hoisting: no dark burst
  let puff = 0, after = -1;
  fxRun({ mode: 'idle', seconds: 75, each(rig, fx, tick) {
    if (tick === 150) rig.animator.setHoistTarget(Math.max(12, rig.animator.state.q - 8));
    if (tick === 1800) { rig.animator.reset(); after = 0; }
    if (after >= 0) { after++; puff = Math.max(puff, ...fx.parts[0].sets.map((m) => m.puff)); }
  } });
  report.check('FX-29', 'Reset from a low block in Idle: no dark burst, every set\'s puff at most 0.05 over the next 6 s', after > 150 && puff <= 0.05, `largest puff ${puff.toFixed(3)} after the reset`);
}
{
  // FX-30: a state load and mode changes are not hoisting: no dark burst, no block jump read as travel.
  // The saved state is a rig in Idle with the block at its start height, so loading it lifts a low block in one go
  const saved = (() => { const r = sharedRig.reset({ withWildlife: false, withTraffic: false }); r.animator.setMode('idle'); for (let i = 0; i < 90; i++) r.stepSim(DT, { withWildlife: false, applyView: false }); return structuredClone(r.animator.state); })();
  const res = [];
  let ok = true;
  // a state load from a low block in Idle
  {
    let puff = 0, after = -1, readMax = 0;
    fxRun({ mode: 'idle', seconds: 75, each(rig, fx, tick) {
      if (tick === 150) rig.animator.setHoistTarget(Math.max(12, rig.animator.state.q - 8));
      if (tick === 1800) { rig.animator.loadState(saved); after = 0; }
      if (after >= 0 && after < 180) { after++; puff = Math.max(puff, ...fx.parts[0].sets.map((m) => m.puff)); readMax = Math.max(readMax, Math.abs(fx.state.hoistSpeed)); }
    } });
    if (!(puff <= 0.05 && readMax < 4)) ok = false;
    res.push(`state load: puff ${puff.toFixed(3)}, block speed read ${readMax.toFixed(2)} m/s`);
  }
  // Idle with a low block, then each built-in mode: in the first 0.5 s nothing has changed the load yet
  for (const m of ['drilling', 'hoisting', 'tripIn', 'pipe']) {
    let puff = 0, after = -1;
    fxRun({ mode: 'idle', seconds: 62, each(rig, fx, tick) {
      if (tick === 150) rig.animator.setHoistTarget(Math.max(12, rig.animator.state.q - 8));
      if (tick === 1800) { rig.animator.setMode(m); after = 0; }
      if (after >= 0 && after < 15) { after++; puff = Math.max(puff, ...fx.parts[0].sets.map((mm) => mm.puff)); }
    } });
    if (!(puff <= 0.05)) ok = false;
    res.push(`${m}: puff ${puff.toFixed(3)}`);
  }
  // the Live hand-back: a trip on the feed, then a built-in mode. Handing back can lift the block to the
  // string top in one go; the frame it happens and the two after it must show no burst
  {
    const feed = new RigFeed({ program: 'trip', seed: 5 });
    let jumpAt = -1, puff = 0, jumpBy = 0, lastQ = null, wasAttached = false;
    fxRun({ mode: 'live', seconds: 75, each(rig, fx, tick) {
      const an = rig.animator, s = an.state;
      if (an.mode === 'live') { feed.step(DT); if (tick % 6 === 0) { const smp = feed.sample(); smp.ts = 1.7e12 + Math.round(tick * 1000 * DT); an.live.validator.ingest(JSON.stringify(smp), tick * 1000 * DT); } }
      const attached = !!(an.live && an.live.attached);
      if (wasAttached && !attached && jumpAt < 0) { jumpAt = tick; jumpBy = s.q - lastQ; }
      if (jumpAt >= 0 && tick <= jumpAt + 2) puff = Math.max(puff, ...fx.parts[0].sets.map((mm) => mm.puff));
      wasAttached = attached; lastQ = s.q;
      if (tick === 1800) an.setMode('drilling');
    } });
    if (!(jumpAt > 0 && puff <= 0.05)) ok = false;
    res.push(`Live hand-back: block moved ${jumpBy.toFixed(2)} m on the hand-back frame, puff ${puff.toFixed(3)}`);
  }
  report.check('FX-30', 'a state load, a change to each built-in mode and the Live hand-back from a low block are not hoisting: puff at most 0.05 (6 s after the load, 0.5 s after a mode change, the hand-back frame and two after)', ok, res.join('; '));
}
{
  // FX-31: real hoisting still raises the load at the highest sim speed setting, with no travel discarded
  const loads = { pulling: [], idle: [] };
  let fastest = 0, discarded = 0;
  const r = fxRun({ mode: 'hoisting', simSpeed: 4, seconds: 240, each(rig, fx) {
    const s = rig.animator.state;
    if (s.activity === 'pulling') loads.pulling.push(fx.state.load);
    if (s.activity === 'flowCheck') loads.idle.push(fx.state.load);
    fastest = Math.max(fastest, Math.abs(fx.state.hoistSpeed));
  } });
  discarded = r.fx.jumps ? r.fx.jumps.fast : 0;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const pull = Math.max(...loads.pulling, 0), check = mean(loads.idle);
  report.check('FX-31', 'at sim speed 4 real hoisting still raises the load: block travel over 5 m/s is read as travel, the load pulling a stand rises at least 0.25 over the flow check, and no real travel is discarded as a jump',
    fastest > 5 && pull > check + 0.25 && discarded === 0, `fastest block travel read ${fastest.toFixed(2)} m/s; load pulling up to ${pull.toFixed(2)}, flow check ${check.toFixed(2)}; ${discarded} frames discarded as too fast`);
}
{
  // FX-32: a dark burst never follows a drop in load; FX-33: reduced motion stills the screens
  let wrong = 0, drops = 0;
  const pre = [];
  fxRun({ mode: 'hoisting', seconds: 240, each(rig, fx) {
    const ex = fx.parts[0];
    const want = generatorLoad(rig.animator.state, fx.state.hoistSpeed, L);
    ex.sets.forEach((m, i) => {
      if (pre[i]) {
        // this tick's ask was under what the set was giving: its puff may only decay
        if (Math.min(1, want * m.share) < pre[i].load - 0.04) { drops++; if (m.puff > pre[i].puff + 1e-6) wrong++; }
      }
      pre[i] = { load: m.load, puff: m.puff };
    });
  } });
  report.check('FX-32', 'no dark burst on a drop in load: on every tick a set is asked for less than it gives, its puff does not rise', drops > 100 && wrong === 0, `${drops} set ticks with the load dropping, ${wrong} with the puff rising`);
  let buzz = -1;
  const r = fxRun({ reduced: true, seconds: 30, each(rig, fx) { buzz = fx.parts[2].surfaces.material.uniforms.uBuzz.value; } });
  // the screen part of the surface shader: every term moving at a time factor of 2 or more must be on a
  // line the buzz multiplies (uBuzz is 0 under reduced motion)
  const src = r.fx.parts[2].surfaces.material.fragmentShader;
  const screen = src.slice(src.indexOf('kind < 1.5'), src.indexOf('kind < 2.5'));
  const fast = [], loose = [];
  for (const line of screen.split('\n')) for (const mm of line.matchAll(/uTime \* ([0-9.]+)/g)) {
    if (Number(mm[1]) < 2) continue;
    fast.push(mm[0]);
    if (!line.includes('uBuzz')) loose.push(mm[0]);
  }
  report.check('FX-33', 'reduced motion: the screens do not buzz (uBuzz 0) and every fast screen term (time factor 2 or more) is stopped with the buzz',
    buzz === 0 && fast.length > 0 && loose.length === 0, `uBuzz ${buzz}; ${fast.length} fast terms, not stopped: ${loose.join(', ') || 'none'}`);
}
{
  // FX-34: no glow in the smoke at night. The checks cannot render, so this reads the smoke shader's
  // light: every term added to it must be one of the scene's lights (sun, sky or floodlights, each a
  // uniform the controller sets from the day and night), never a fixed colour; at night the sun term
  // is nil and the floodlights reach only low smoke. Then the night light itself: sun off, sky dark
  const light = createEffectLight();
  const pool = new EffectPool(4, 'smoke', light, { value: 1 }, 'probe');
  const vs = pool.material.vertexShader;
  const adds = [...vs.matchAll(/light \+= ([^;]+);/g)].map((mm) => mm[1]);
  const fixed = adds.filter((a) => /vec3\s*\(/.test(a) || !/uSunCol|uLampCol|uAmb/.test(a));
  const mults = [...vs.matchAll(/light \*= ([^;]+);/g)].map((mm) => mm[1]).filter((a) => /vec3\s*\(/.test(a));
  const rig = sharedRig.reset({ withWildlife: false, withTraffic: false });
  rig.dayNight.setTime(1); rig.dayNight.state.auto = false;
  for (let i = 0; i < 30; i++) rig.stepSim(DT, { withWildlife: false, applyView: false });
  const fx = createRigEffects(rig, { particles: rig.particles });
  fx.update(DT);
  const L2 = fx.light;
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const warmNight = lum(L2.uSunCol.value) > 0.01 || lum(L2.uAmb.value) > 0.05 || L2.uNight.value < 0.9;
  report.check('FX-34', 'no glow in the smoke at night: the smoke shader adds only the scene\'s lights (no fixed colour), and at 01:00 the sun is off, the sky light dark and the night darkening on',
    adds.length >= 2 && fixed.length === 0 && mults.length === 0 && !warmNight,
    `${adds.length} light terms, fixed colours: ${[...fixed, ...mults].join(' | ') || 'none'}; at 01:00 sun ${lum(L2.uSunCol.value).toFixed(3)}, sky ${lum(L2.uAmb.value).toFixed(3)}, night ${L2.uNight.value.toFixed(2)}`);
}
{
  // FX-35: turning Show mud system off at full returns clears every mud particle and surface at once
  let before = 0, after = -1, surf = true, hidAt = -1;
  fxRun({ seconds: 40, each(rig, fx, tick) {
    if (hidAt < 0 && fx.parts[2].flow > 0.95 && fx.pools.mud.live > 300) { before = fx.pools.mud.live; rig.mud.group.visible = false; hidAt = tick; return; }
    if (hidAt >= 0 && tick === hidAt + 1) { after = fx.pools.mud.live; surf = fx.parts[2].surfaces.visible; }
  } });
  report.check('FX-35', 'Show mud system turned off at full returns: on the next tick no mud particle is left and the mud surfaces are hidden', hidAt > 0 && before > 300 && after === 0 && !surf,
    `${before} mud particles when hidden, ${after} on the next tick, surfaces ${surf ? 'shown' : 'hidden'}`);
}
{
  // FX-36: no two different surfaces share the top of a mud tank at the same height, or they flicker
  // against each other (z-fighting). Samples a 10 cm grid over every tank top, takes the highest level
  // up-facing surface at each point, and counts points where another colour or material is within 3 mm
  const rig = buildRigScene();
  const group = rig.mud.group;
  group.updateWorldMatrix(true, true);
  const tops = rig.mud.effectPoints.tankTops, STEP = 0.1;
  const grids = tops.map((t) => ({ t, x0: t.x - t.length / 2, z0: t.z - t.width / 2, nx: Math.round(t.length / STEP), nz: Math.round(t.width / STEP), cells: new Map() }));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const side = (p, q, x, z) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible) return;
    const g = o.geometry, pos = g.getAttribute('position'), col = g.getAttribute('color'), idx = g.index;
    const n = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k += 3) {
      const v = [k, k + 1, k + 2].map((i) => (idx ? idx.getX(i) : i));
      a.fromBufferAttribute(pos, v[0]).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, v[1]).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, v[2]).applyMatrix4(o.matrixWorld);
      if (a.y < L.mudTankHeight - 0.5 || Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) > 1e-4) continue;
      if ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) <= 1e-9) continue;      // not facing up
      const key = col ? `${o.id} ${col.getX(v[0]).toFixed(3)} ${col.getY(v[0]).toFixed(3)} ${col.getZ(v[0]).toFixed(3)}` : `${o.id}`;
      for (const G of grids) {
        const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - G.x0) / STEP)), i1 = Math.min(G.nx - 1, Math.floor((Math.max(a.x, b.x, c.x) - G.x0) / STEP));
        const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - G.z0) / STEP)), j1 = Math.min(G.nz - 1, Math.floor((Math.max(a.z, b.z, c.z) - G.z0) / STEP));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const x = G.x0 + (i + 0.5) * STEP, z = G.z0 + (j + 0.5) * STEP;
          const s = [side(a, b, x, z), side(b, c, x, z), side(c, a, x, z)];
          if (!(s.every((q) => q <= 0) || s.every((q) => q >= 0))) continue;
          const id = i * G.nz + j;
          if (!G.cells.has(id)) G.cells.set(id, []);
          G.cells.get(id).push([a.y, key]);
        }
      }
    }
  });
  const rows = grids.map((G) => {
    let shared = 0, bare = 0;
    for (const [id, list] of G.cells) {
      const top = Math.max(...list.map((q) => q[0]));
      // inside the 10 cm rim the top must be mud or walkway, never the tank's own top showing through a hole
      const x = G.x0 + (Math.floor(id / G.nz) + 0.5) * STEP, z = G.z0 + ((id % G.nz) + 0.5) * STEP;
      const inside = Math.abs(x - G.t.x) < G.t.length / 2 - 0.12 && z > G.z0 + 0.12 && z < G.z0 + G.t.width - 0.02;
      if (inside && top < L.mudTankHeight + 0.055) bare++;
      if (new Set(list.filter((q) => top - q[0] < 0.003).map((q) => q[1])).size > 1) shared++;
    }
    return { z: G.t.z, covered: G.cells.size, all: G.nx * G.nz, shared, bare };
  });
  report.check('FX-36', 'nothing flickers on top of the mud tanks: every tank top is covered by mud or walkway with no hole, and no two different level surfaces there are within 3 mm in height',
    rows.length === L.mudTankZs.length + 1 && rows.every((r) => r.covered === r.all && r.shared === 0 && r.bare === 0),
    rows.map((r) => `tank z ${r.z}: ${r.covered} of ${r.all} points covered, ${(r.shared * STEP * STEP).toFixed(2)} m2 shared, ${(r.bare * STEP * STEP).toFixed(2)} m2 bare tank top`).join('; '));
}
{
  // FX-37: every floodlight head is held: bracket base on the lamp bar, both arms against the housing, a
  // pivot pin through each arm into the housing, and the arms down to the base. Each part is measured in
  // its own lamp's frame (tower yaw and fan taken out), where the widths and the bracket heights are exact
  const rig = buildRigScene();
  rig.aux.group.updateWorldMatrix(true, true);
  const parts = [];
  rig.aux.group.traverse((o) => {
    const mp = o.isMesh && o.userData.mergedParts;
    if (mp) mp.boxes.forEach((b, i) => parts.push({ b, m: new THREE.Matrix4().fromArray(mp.matrices, i * 16).premultiply(o.matrixWorld), s: b.getSize(new THREE.Vector3()) }));
  });
  const like = (p, w, h, d) => Math.abs(p.s.x - w) < 0.002 && Math.abs(p.s.y - h) < 0.002 && Math.abs(p.s.z - d) < 0.002;
  const TOUCH = 0.001;
  const heads = floodlightHeads(), loose = [];
  heads.forEach((head, n) => {
    const inv = new THREE.Matrix4().makeTranslation(head.position.x, head.position.y, head.position.z)
      .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(head.direction.x, head.direction.z))).invert();
    const near = (w, h, d, reach) => parts.filter((p) => like(p, w, h, d))
      .map((p) => p.b.clone().applyMatrix4(inv.clone().multiply(p.m)))
      .filter((q) => { const c = q.getCenter(new THREE.Vector3()); return Math.hypot(c.x, c.z) < reach && Math.abs(c.y) < 1; });
    const housing = near(0.62, 0.44, 0.1, 0.2), base = near(0.68, 0.02, 0.06, 0.2), arms = near(0.02, 0.36, 0.06, 0.38), pins = near(0.05, 0.07, 0.07, 0.38), bar = near(3.0, 0.14, 0.14, 1.3);
    if (housing.length !== 1 || base.length !== 1 || arms.length !== 2 || pins.length !== 2 || bar.length !== 1) {
      loose.push(`lamp ${n}: found ${housing.length} housing, ${base.length} base, ${arms.length} arms, ${pins.length} pins, ${bar.length} bar`);
      return;
    }
    const gap = (p, q) => Math.max(p.min.x - q.max.x, q.min.x - p.max.x, p.min.y - q.max.y, q.min.y - p.max.y);
    const gaps = { 'base to bar': base[0].min.y - bar[0].max.y };
    for (const a of arms) {
      gaps['arm to housing'] = Math.max(gaps['arm to housing'] ?? -1, gap(a, housing[0]));
      gaps['arm to base'] = Math.max(gaps['arm to base'] ?? -1, gap(a, base[0]));
      gaps['pin to arm'] = Math.max(gaps['pin to arm'] ?? -1, Math.min(...pins.map((p) => gap(p, a))));
    }
    for (const p of pins) gaps['pin to housing'] = Math.max(gaps['pin to housing'] ?? -1, gap(p, housing[0]));
    for (const [k, v] of Object.entries(gaps)) if (v > TOUCH) loose.push(`lamp ${n} ${k} ${(v * 1000).toFixed(0)} mm`);
  });
  report.check('FX-37', 'every floodlight head is held: bracket base on the lamp bar, arms against the housing and down to the base, pins through both',
    heads.length === 16 && loose.length === 0, `${heads.length} lamps; loose: ${loose.slice(0, 6).join('; ') || 'none'}`);

  // FX-38: the lamp glare and the insects show only while the floodlights are on
  const seen = {};
  for (const hour of [11, 22]) {
    rig.dayNight.setTime(hour); rig.dayNight.state.auto = false;
    for (let i = 0; i < 30; i++) rig.step(DT);
    seen[hour] = ['LampGlow', 'LampInsects'].map((name) => rig.scene.getObjectByName(name)?.visible);
  }
  report.check('FX-38', 'the lamp glare and the insects are hidden at 11:00 and shown at 22:00',
    seen[11].every((v) => v === false) && seen[22].every((v) => v === true), `glare, insects at 11:00 ${seen[11].join(', ')}; at 22:00 ${seen[22].join(', ')}`);
}

process.exit(report.print() ? 1 : 0);
