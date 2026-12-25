// Frame rate check (contract S7-10): the time factor stays true whatever the frame rate and the sim
// speed setting. Drives the rig through ModeController.frame, the route the panel's RigAnimator.update
// uses every rendered frame, at 60, 30 and 10 fps with sim speeds 0.25, 1 and 4. For every step of
// Trip out, Trip in, Build stands and Drilling, the factor the panel shows (state.timeFactor times the
// sim speed) must equal the factor measured against the wall clock within 5%:
//   Timed steps:  the table's real duration over the step's wall-clock duration.
//   Moving steps: the peak wall-clock speed over the real limit.
// A step is timed by summing the simulation ticks that carry its label, as reported by the
// controller's onTick hook. Also checks that Live reads the feed once per frame and stays real time.
// Fails on a mismatch over 5%, a missing factor, or a run with no readings. No browser needed.
import { makeRig, fmt, Report, L } from './lib/stage7-harness.mjs';
import { STEP_LABELS } from '../src/sim/stepLabels.js';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const rep = new Report('frame rate checks');
const TOL = 0.05;
const FPS = [60, 30, 10];
const SPEEDS = [0.25, 1, 4];
const SHOE = 800;
const DRILL_FLOW = 2300;                                         // L/min
const LIMIT = { open: 0.30, cased: 0.60, empty: 1.0, rop: 20 / 3600 };  // m/s real
const MANUAL_HOIST = 3.0;                                       // m/s real, manual hoist speed (held in the test)
const MAX_SIM = { hoisting: 1500, tripIn: 1500, pipe: 900, drilling: 900 };  // simulated seconds per run
const table = L.activities || {};
const keyOf = new Map(Object.entries(STEP_LABELS).map(([k, e]) => [e.text, k]));

function tableReal(act, key, dFlow) {
  const row = table[act] || {};
  const r = typeof row.real === 'object' && row.real !== null ? row.real[key] : row.real;
  if (typeof r !== 'number') return undefined;
  return row.scale === 'flow' ? r * Math.abs(dFlow) / DRILL_FLOW : r;
}
function realLimit(row, bit) {
  if (row.limit === 'empty') return LIMIT.empty;
  if (row.limit === 'rop') return LIMIT.rop;
  if (row.limit === 'string') return bit > SHOE ? LIMIT.open : LIMIT.cased;
  return NaN;
}

/** Run one mode through frame() at a frame rate and sim speed, recording every simulation tick. */
function record(rig, mode, fps, speed) {
  const ticks = [];
  rig.simSpeed = speed;
  rig.onTick = (dt) => {
    const s = rig.state;
    ticks.push({ dt, shown: rig.shownFactor, label: s.label, act: s.activity, q: s.q, bit: s.bitDepth, flow: s.flow, tf: s.timeFactor, basis: s.timeBasis });
  };
  rig.setMode(mode);
  let sim = 0;
  while (rig.busy && sim < MAX_SIM[mode]) sim += rig.frame(1 / fps);
  ticks.cut = rig.busy;
  if (rig.busy) { rig.seq.requestStop(); for (let i = 0; i < 1e6 && rig.busy; i++) rig.frame(1 / fps); }
  rig.onTick = null;
  return ticks;
}

function measure(ticks, speed, fails, name) {
  const spans = [];
  let cur = null;
  ticks.forEach((r, i) => {
    if (!cur || cur.label !== r.label || cur.act !== r.act) { cur = { label: r.label, act: r.act, i0: i, i1: i }; spans.push(cur); } else cur.i1 = i;
  });
  if (ticks.cut) spans.pop();
  let n = 0;
  let maxTick = 0;
  for (const r of ticks) maxTick = Math.max(maxTick, r.dt);
  for (const sp of spans) {
    const tk = ticks.slice(sp.i0, sp.i1 + 1);
    const row = table[sp.act];
    if (!row || row.basis === 'real') continue;
    const shown = tk.map((r) => r.shown);
    if (tk.some((r) => Math.abs(r.shown - r.tf * speed) > 1e-9)) fails.push(`${name}: "${sp.label.slice(0, 50)}" shown factor is not timeFactor x sim speed`);
    if (shown.some((x) => !Number.isFinite(x) || x <= 0)) { fails.push(`${name}: "${sp.label.slice(0, 50)}" missing factor`); continue; }
    const wall = tk.reduce((a, r) => a + r.dt, 0) / speed;
    let measured;
    let what;
    if (tk[0].basis === 'speed') {
      let peak = 0;
      for (let i = sp.i0; i <= sp.i1; i++) {
        if (i === 0) continue;
        const r = ticks[i];
        const p = ticks[i - 1];
        if (r.dt > 0) peak = Math.max(peak, Math.abs(r.q - p.q) / (r.dt / speed) / realLimit(row, Math.max(r.bit, p.bit)));
      }
      measured = peak;
      what = `peak ${fmt(peak, 2)} x limit`;
    } else {
      const p = ticks[Math.max(0, sp.i0 - 1)];
      const dFlow = tk[tk.length - 1].flow - (sp.i0 > 0 ? p.flow : tk[0].flow);
      const real = tableReal(sp.act, keyOf.get(sp.label) ?? sp.label, dFlow);
      if (!(real > 0)) { fails.push(`${name}: "${sp.label.slice(0, 50)}" no real duration`); continue; }
      measured = real / wall;
      what = `real ${fmt(real, 1)} s / ${fmt(wall, 3)} s on the wall clock`;
    }
    n++;
    const worst = shown.reduce((w, x) => Math.max(w, Math.abs(x - measured)), 0);
    if (!(worst <= TOL * measured)) fails.push(`${name}: "${sp.label.slice(0, 50)}" [${sp.act}] shows ${fmt(shown[0], 2)}, measured ${fmt(measured, 2)} (${what}), ${fmt(100 * worst / measured, 0)}% off`);
  }
  return { n, maxTick };
}

for (const fps of FPS) {
  for (const speed of SPEEDS) {
    const fails = [];
    let steps = 0;
    let maxTick = 0;
    const tag = `${fps} fps, sim speed ${speed}`;
    const runs = [];
    {
      const rig = makeRig();
      runs.push(['Trip out', record(rig, 'hoisting', fps, speed)]);
      runs.push(['Trip in', record(rig, 'tripIn', fps, speed)]);
    }
    {
      const rig = makeRig();
      runs.push(['Drilling', record(rig, 'drilling', fps, speed)]);
    }
    {
      // Build stands needs the bit inside casing: a trip out stopped with 8 racked, as in the time factor check
      const rig = makeRig();
      rig.simSpeed = speed;
      rig.setMode('hoisting');
      rig.onTick = () => { if (rig.state.standsRacked >= 8 && !rig.seq.stopRequested) rig.seq.requestStop(); };
      for (let i = 0; i < 1e6 && rig.busy; i++) rig.frame(1 / fps);
      rig.onTick = null;
      runs.push(['Build stands after a part trip out', record(rig, 'pipe', fps, speed)]);
    }
    let empty = 0;
    for (const [name, ticks] of runs) {
      if (ticks.length < 30) { empty++; fails.push(`${name}: no readings (${ticks.length} ticks)`); continue; }
      const m = measure(ticks, speed, fails, `${name}`);
      steps += m.n;
      maxTick = Math.max(maxTick, m.maxTick);
    }
    rep.check('S7-10', `${tag}: shown factor (timeFactor x sim speed) within 5% of the wall-clock factor on every step`,
      fails.length === 0 && steps > 100 && empty === 0,
      fails.length ? `${fails.length} over:\n      ${fails.slice(0, 12).join('\n      ')}` : `${steps} steps, largest tick ${fmt(maxTick, 4)} s simulated`);
  }
}

// Idle manual control: real time whatever the sim speed setting (the panel says real time there)
for (const fps of FPS) {
  const rig = makeRig();
  rig.simSpeed = 4;
  rig.setMode('idle');
  let guard = 0;
  while (rig.busy && guard++ < 1e5) rig.frame(1 / fps);
  const q0 = rig.state.q;
  rig.setHoistTarget(q0 + 20);
  let wall = 0;
  let maxSpeed = 0;
  let prev = q0;
  for (let i = 0; i < fps * 2; i++) {
    rig.frame(1 / fps);
    wall += 1 / fps;
    maxSpeed = Math.max(maxSpeed, (rig.state.q - prev) * fps);
    prev = rig.state.q;
  }
  const want = MANUAL_HOIST;
  rep.check('S7-10', `Idle manual hoist at ${fps} fps, sim speed 4: moves at the real manual speed (sim speed ignored), shown factor 1`,
    !rig.busy && rig.state.activity === 'idle' && Math.abs(maxSpeed - want) <= TOL * want && rig.shownFactor === 1,
    `peak ${fmt(maxSpeed, 3)} m/s on the wall clock, manual speed ${want} m/s, shown factor ${rig.shownFactor}`);
}

// Idle manual rotation start and stop: real time, so the ramp takes the real rotation time in the
// layout table on the wall clock (the panel says real time there), whatever the sim speed setting
const ROTATION_REAL = 10;                                       // s real to start or stop rotation (held in the test)
for (const fps of FPS) {
  const rig = makeRig();
  rig.simSpeed = 4;
  rig.setMode('idle');
  let guard = 0;
  while (rig.busy && guard++ < 1e5) rig.frame(1 / fps);
  const s = rig.state;
  const set = s.rpmSet;
  /** Wall-clock seconds from the first frame the RPM moves until it reaches `target`. */
  const ramp = (target) => {
    let wall = 0;
    let moving = false;
    let real = true;
    for (let i = 0; i < fps * 60 && Math.abs(s.rpm - target) > 1e-6; i++) {
      const r0 = s.rpm;
      rig.frame(1 / fps);
      if (s.rpm !== r0) moving = true;
      if (moving) wall += 1 / fps;
      if (rig.shownFactor !== 1 || s.activity !== 'idle') real = false;
    }
    return { wall, real, reached: Math.abs(s.rpm - target) <= 1e-6 };
  };
  s.manualRotation = true;            // the panel's Start rotation (string made up, slips out)
  const up = ramp(set);
  for (let i = 0; i < fps * 2; i++) rig.frame(1 / fps);
  s.manualRotation = false;           // Stop rotation
  const down = ramp(0);
  const ok = (r) => r.reached && r.real && Math.abs(r.wall - ROTATION_REAL) <= TOL * ROTATION_REAL;
  rep.check('S7-10', `Idle manual rotation at ${fps} fps, sim speed 4: start and stop each take the real ${ROTATION_REAL} s on the wall clock within 5%, shown factor 1`,
    ok(up) && ok(down), `0 to ${set} rpm in ${fmt(up.wall, 2)} s, ${set} to 0 rpm in ${fmt(down.wall, 2)} s; real time shown throughout: ${up.real && down.real}`);
}

// Live: one feed read per frame, real time whatever the sim speed setting
for (const fps of FPS) {
  const feed = new RigFeed({ program: 'drilling', seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.simSpeed = 4;
  let reads = 0;
  const orig = rig.live.update.bind(rig.live);
  rig.live.update = (...a) => { reads++; return orig(...a); };
  rig.setMode('live');
  let now = 0;
  let next = 0;
  let frames = 0;
  let worst = 0;
  let simTotal = 0;
  const dt = 1 / fps;
  for (let i = 0; i < fps * 60; i++) {
    feed.step(dt);
    now += dt * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    }
    const r0 = reads;
    simTotal += rig.frame(dt, now);
    frames++;
    worst = Math.max(worst, reads - r0);
  }
  rep.check('S7-10', `Live at ${fps} fps, sim speed 4: the feed is read at most once per frame and time runs at real speed`,
    frames > 0 && reads > 0 && worst <= 1 && Math.abs(simTotal - frames * dt) < 1e-6,
    `${frames} frames, ${reads} feed reads, at most ${worst} per frame, ${fmt(simTotal, 3)} s simulated for ${fmt(frames * dt, 3)} s of wall time`);
}

process.exit(rep.print() ? 1 : 0);
