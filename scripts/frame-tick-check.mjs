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

// Idle manual control: real time whatever the sim speed setting (the panel says real time there).
// Rewritten in fix round 1 (owner-approved hoist limit): with the string made up and the bit below the
// shoe the block moves at the open-hole trip speed, up and down; inside casing, or with no string made
// up, at the manual hoist speed. Each case follows the expected position on every frame (the test's
// own piecewise model, speed changing exactly at the shoe), so a move that crosses the shoe is checked
// on both sides of it.
/** Idle rig at a safe point, with the bit moved to `bit` (string length changed, block at `q`). */
function idleAt(fps, { bit = null, q = null, inSlips = null } = {}) {
  const rig = makeRig();
  rig.simSpeed = 4;
  if (inSlips) rig.loadState(JSON.parse(inSlips));
  rig.setMode('idle');
  let guard = 0;
  while (rig.busy && guard++ < 1e5) rig.frame(1 / fps);
  if (bit !== null || q !== null) {
    const st = JSON.parse(JSON.stringify(rig.state));
    if (q !== null) { st.stringTopY += q - st.q; st.q = q; }
    if (bit !== null) { st.stringLength += bit - (st.stringLength - (st.stringTopY - 8.45)); }
    st.lastBitDepth = st.stringLength - (st.stringTopY - 8.45);
    st.tripTankLinedUp = false;
    rig.loadState(st);
    rig.simSpeed = 4;
  }
  return rig;
}
/** Expected block position after `t` s real from q0 toward target, with ramped manual hoist velocity. */
const MANUAL_ACCEL_CASED = 4.0;
const MANUAL_ACCEL_OPEN = 0.6;
function expectRamped(q0, target, bit0, connected, dt, steps) {
  let q = q0;
  let v = 0;
  const out = [];
  let peak = 0;
  for (let s = 0; s < steps; s++) {
    let rem = dt;
    const prevQ = q;
    for (let k = 0; k < 6 && rem > 1e-12; k++) {
      const diff = target - q;
      const dist = Math.abs(diff);
      if (dist <= 1e-12) { v = 0; break; }
      const dir = Math.sign(diff);
      const bit = bit0 + (q0 - q);
      const open = connected && (bit > SHOE + 1e-9 || (dir < 0 && bit >= SHOE - 1e-9));
      const vmax = open ? LIMIT.open : MANUAL_HOIST;
      const accel = open ? MANUAL_ACCEL_OPEN : MANUAL_ACCEL_CASED;
      let toBoundary = Infinity;
      let boundaryV = Infinity;
      if (connected && open && dir > 0) toBoundary = bit - SHOE;
      if (connected && !open && dir < 0) {
        toBoundary = SHOE - bit;
        boundaryV = Math.sqrt(LIMIT.open * LIMIT.open + 2 * accel * Math.max(0, toBoundary));
      }
      const cur = Math.max(0, v * dir);
      const cap = Math.min(vmax, Math.sqrt(2 * accel * dist), boundaryV);
      let next = cur < cap ? Math.min(cap, cur + accel * rem) : Math.max(cap, cur - accel * rem);
      next = Math.min(next, cap);
      const avg = Math.min(cap, 0.5 * (cur + next));
      const room = Math.min(dist, Math.max(0, toBoundary));
      const move = avg * rem;
      if (move <= 1e-15) { if (dist <= 0.5 * accel * rem * rem + 1e-12) { q = target; v = 0; } break; }
      if (move >= room) {
        const frac = room / move;
        q += dir * room;
        if (room >= dist - 1e-12) { q = target; v = 0; break; }
        v = dir * Math.min(vmax, cur + (next - cur) * frac);
        rem -= rem * frac;
      } else {
        q += dir * move;
        v = dir * next;
        rem = 0;
      }
    }
    peak = Math.max(peak, Math.abs(q - prevQ) / dt);
    out.push(q);
  }
  return { path: out, peak };
}
const inSlipsState = (() => {
  const rig = makeRig();
  rig.setMode('hoisting');
  rig.onTick = () => { if (rig.state.standsRacked >= 2 && !rig.seq.stopRequested) rig.seq.requestStop(); };
  for (let i = 0; i < 1e6 && rig.busy; i++) rig.frame(1 / 30);
  rig.onTick = null;
  return JSON.stringify(rig.state);
})();
const HOIST_CASES = [
  { name: 'reset, bit below the shoe, hoisting up', set: {}, dq: 15, secs: 3, peak: LIMIT.open },
  { name: 'bit at 900 m (open hole), lowering', set: { bit: 900, q: 30 }, dq: -8, secs: 3, peak: LIMIT.open },
  { name: 'bit at 801 m, hoisting up across the shoe', set: { bit: 801, q: 20 }, dq: 15, secs: 6, peak: MANUAL_HOIST, cross: true },
  // 0.5 m above the shoe lowering into open hole: brakes ahead of the shoe so open-hole speed never exceeds LIMIT.open
  { name: 'bit at 799.5 m, lowering across the shoe', set: { bit: 799.5, q: 30 }, dq: -6, secs: 6, peak: null, cross: true },
  { name: 'bit at 500 m (inside casing), hoisting up', set: { bit: 500, q: 15 }, dq: 20, secs: 2, peak: MANUAL_HOIST },
  { name: 'no string made up (string in the slips below the shoe), hoisting up', set: { inSlips: inSlipsState }, dq: 15, secs: 2, peak: MANUAL_HOIST },
];
for (const fps of FPS) {
  for (const c of HOIST_CASES) {
    const rig = idleAt(fps, c.set);
    const s = rig.state;
    const q0 = s.q;
    const bit0 = s.bitDepth;
    const conn = s.connected;
    const target = rig.setHoistTarget(q0 + c.dq);
    const subSteps = Math.max(1, Math.ceil((1 / fps) / L.maxSimTick - 1e-9));
    const expected = expectRamped(q0, target, bit0, conn, (1 / fps) / subSteps, fps * c.secs * subSteps);
    const wantPeak = c.peak ?? expected.peak;
    let maxSpeed = 0;
    let maxOpen = 0;
    let worstOff = 0;
    let real = true;
    let prev = q0;
    let crossed = false;
    let firstFrameSpeed = 0;
    for (let i = 1; i <= fps * c.secs; i++) {
      rig.frame(1 / fps);
      const v = Math.abs(s.q - prev) * fps;
      if (i === 1) firstFrameSpeed = v;
      maxSpeed = Math.max(maxSpeed, v);
      // a frame that ends with the bit below the shoe and began below it moved in open hole only
      const bitPrev = bit0 + (q0 - prev);
      if (conn && s.bitDepth > SHOE && bitPrev > SHOE) maxOpen = Math.max(maxOpen, v);
      if (conn && (s.bitDepth - SHOE) * (bit0 - SHOE) < 0) crossed = true;
      worstOff = Math.max(worstOff, Math.abs(s.q - expected.path[i * subSteps - 1]));
      if (rig.shownFactor !== 1 || s.activity !== 'idle' || rig.busy) real = false;
      prev = s.q;
    }
    const easedStart = firstFrameSpeed < wantPeak * 0.95;
    const ok = real && easedStart && Math.abs(maxSpeed - wantPeak) <= TOL * wantPeak && worstOff <= 1e-5
      && (!conn || maxOpen <= LIMIT.open * (1 + 1e-9)) && (!c.cross || crossed) && (c.set.inSlips ? !conn : conn);
    rep.check('S7-10', `Idle manual hoist at ${fps} fps, sim speed 4, ${c.name}: ${c.peak === LIMIT.open ? 'open-hole trip speed' : 'ramped manual hoist speed'} in real time, open-hole moves never above ${LIMIT.open} m/s, shown factor 1`,
      ok, `peak ${fmt(maxSpeed, 3)} m/s (want ${fmt(wantPeak, 3)}), first frame ${fmt(firstFrameSpeed, 3)} m/s, peak in open hole ${fmt(maxOpen, 3)} m/s, largest gap to the expected position ${fmt(worstOff, 7)} m, string made up ${conn}, crossed the shoe ${crossed}, real time shown throughout ${real}`);
  }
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
