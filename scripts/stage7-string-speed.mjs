// Stage 7 part A: string speed from any start. No browser needed.
// Every mode (Idle, Drilling, Trip out, Trip in, Build stands) is started from reset, from seeded Live
// hand-backs (trip and cycle feeds) and from seeded Idle manual hoisting, at sim speed 1. On every
// tick with the string on the hook (made up to the top drive or hanging in the elevator):
//   SPD-1  q and bit depth move no faster than the S7-06 string limit (open hole below the
//          shoe, cased above it) times the factor the panel shows for that tick, within 2%. Idle
//          manual control is shown in real time, so its factor is 1.
//   SPD-2  the move matches its label: no fall under a pick-up or pulling step, no rise under a
//          running, washing down or tagging step.
//   SPD-3  slips and elevator steps move the string by no more than SLIPS_TRAVEL_MAX in one run of
//          the step (the small pick-up or slack-off of setting and pulling slips). This is the only
//          allowance, and it is capped, not exempt: SPD-1 still applies to those ticks.
//   SPD-4  the string is never lowered onto bottom outside drilling and tagging.
// The string top is not used for speed: it jumps by a stand when a stand joins or leaves the string
// with the bit still (pipe added at the top). With the string on the hook, q moves with the string.
// With the string off the hook, bit depth does not move, string top moves only when pipe is added or
// removed with the bit still, and an empty top drive (nothing hanging in the elevator) stays within
// the empty elevator limit times its factor.
// Prints a table of every step that moved the string on the hook: largest travel, on-screen time,
// peak on-screen speed, shown factor and implied real speed against the limit.
//   node scripts/stage7-string-speed.mjs [--quick] [--table]
import { makeRig, fmt, Report, DT, L } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const argv = process.argv;
const QUICK = argv.includes('--quick');
const TABLE = argv.includes('--table');
const rep = new Report('string speed checks');

/* ---------------- expected values, held in the test ---------------- */
const SHOE = 800;
const OPEN = 0.3;            // m/s real, open hole (contract inputs.speeds)
const CASED = 0.6;           // m/s real, in casing
const EMPTY_SCREEN = 1.0 * 3; // m/s on screen: empty elevator 1 m/s times factor 3
const TOL = 1.02;
const SLIPS_TRAVEL_MAX = 0.3 + 1e-6;   // m: pulling or setting slips picks up or slacks off at most this much
const MODES = ['idle', 'drilling', 'hoisting', 'tripIn', 'pipe'];
const RUN_SECS = QUICK ? 150 : 300;
const RISE_ONLY = new Set(['pickUp', 'pulling']);
const FALL_ONLY = new Set(['running', 'washDown', 'tag']);
const LOWER_ON_BOTTOM_OK = new Set(['drilling', 'tag']);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function liveFor(secs, program, seed = 7) {
  const rig = makeRig();
  const v = new TelemetryValidator();
  rig.live = new LiveDriver(v);
  const feed = new RigFeed({ program, seed });
  rig.setMode('live');
  let now = 0;
  let next = 0;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    feed.step(DT);
    now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    }
    rig.update(DT, now);
  }
  return rig;
}

/** Factor the panel shows for the tick just run, at sim speed 1: 1 for activities shown in real time. */
function shownFactor(s) {
  const row = L.activities[s.activity];
  if (!row || row.basis === 'real') return 1;
  return s.timeFactor;
}
const plain = (s) => ({
  q: s.q, top: s.stringTopY, bit: s.bitDepth, hole: s.holeDepth, conn: s.connected, inElev: s.stringInElevator,
  label: s.label, act: s.activity, f: shownFactor(s), empty: !s.stand && !s.single && !s.build,
});

/* ---------------- start states ---------------- */
/** Idle with the string made up, then manual hoist to `target` and wait until the block is there. */
function idleHoist(rig, target) {
  rig.setMode('idle');
  for (let t = 0; t < 600 && rig.busy; t += DT) rig.update(DT, 0);
  rig.setHoistTarget(target);
  for (let t = 0; t < 400 && Math.abs(rig.state.q - rig.hoistTarget) > 1e-6; t += DT) rig.update(DT, 0);
  return rig;
}
function runMode(rig, mode, secs) {
  rig.setMode(mode);
  for (let t = 0; t < secs; t += DT) rig.update(DT, t * 1000);
  return rig;
}

/** Each start: a name and a function that builds the rig in that state (fresh every call). */
function starts() {
  const out = [{ name: 'reset', make: () => makeRig() }];
  const rand = rng(20261226);
  const n = QUICK ? 4 : 10;
  for (let i = 0; i < n; i++) {
    const program = i % 2 ? 'cycle' : 'trip';
    const secs = Math.round(20 + rand() * 880);
    out.push({ name: `live ${program} ${secs}s`, make: () => liveFor(secs, program) });
    // Live hand-back, then Idle (hand-over steps run first) and manual hoisting
    const target = rand() < 0.5 ? L.hoistMin + rand() * 0.8 : L.hoistMin + rand() * (L.hoistMax - L.hoistMin);
    out.push({ name: `live ${program} ${secs}s, Idle hoist to ${fmt(target, 2)}`, make: () => idleHoist(liveFor(secs, program), target) });
  }
  // Idle manual hoisting from a drilled string, from reset and part way through a trip out
  const m = QUICK ? 4 : 10;
  for (let i = 0; i < m; i++) {
    const drill = 20 + rand() * 200;
    const target = i % 2 ? L.hoistMin + rand() * 0.8 : L.hoistMin + rand() * (L.hoistMax - L.hoistMin);
    out.push({ name: `drilling ${fmt(drill, 0)}s, Idle hoist to ${fmt(target, 2)}`, make: () => idleHoist(runMode(makeRig(), 'drilling', drill), target) });
  }
  for (const target of [L.hoistMin, 9.8, 15, 39.8]) out.push({ name: `reset, Idle hoist to ${target}`, make: () => idleHoist(makeRig(), target) });
  for (const tripFor of QUICK ? [400] : [250, 400, 700]) {
    out.push({ name: `trip out ${tripFor}s, Idle hoist to 20`, make: () => idleHoist(runMode(makeRig(), 'hoisting', tripFor), 20) });
  }
  return out;
}

/* ---------------- per-tick checks ---------------- */
const fails = { speed: [], dir: [], slips: [], bottom: [], free: [] };
const table = new Map();   // label -> { act, travel, screen, peak, f, real, lim }
let ticksOnHook = 0;
let runs = 0;

function checkRun(tag, rig, secs) {
  const s = rig.state;
  let p = plain(s);
  let runLabel = null;
  let runQ0 = 0;
  let runT = 0;
  let runPeak = 0;
  let runF = 1;
  let runReal = 0;
  let runLim = Infinity;
  let runAct = '';
  let runHook = false;
  const closeRun = () => {
    if (runLabel === null || !runHook) return;
    const travel = Math.abs(p.q - runQ0);
    if ((runAct === 'slips' || runAct === 'latch') && travel > SLIPS_TRAVEL_MAX) fails.slips.push(`${tag}: "${runLabel}" moved the string ${fmt(travel)} m (cap ${fmt(SLIPS_TRAVEL_MAX)})`);
    const e = table.get(runLabel) || { act: runAct, travel: 0, screen: 0, peak: 0, f: runF, real: 0, lim: runLim };
    if (travel > e.travel) Object.assign(e, { travel, screen: runT });
    if (runReal > e.real) Object.assign(e, { real: runReal, peak: runPeak, f: runF, lim: runLim });
    table.set(runLabel, e);
  };
  for (let t = 0; t < secs; t += DT) {
    rig.update(DT, t * 1000);
    const r = plain(s);
    if (r.label !== runLabel || r.act !== runAct) {
      closeRun();
      runLabel = r.label; runAct = r.act; runQ0 = p.q; runT = 0; runPeak = 0; runReal = 0; runLim = Infinity; runF = r.f; runHook = false;
    }
    runT += DT;
    const dq = Math.abs(r.q - p.q);
    const dtop = Math.abs(r.top - p.top);
    const dbit = Math.abs(r.bit - p.bit);
    const onHook = p.conn || p.inElev || r.conn || r.inElev;
    const where = `${tag}: t ${fmt(t, 2)} "${r.label}" [${r.act}]`;
    if (onHook) {
      ticksOnHook++;
      runHook = true;
      const real = Math.max(p.bit, r.bit) > SHOE ? OPEN : CASED;
      const f = Number.isFinite(r.f) && r.f > 0 ? r.f : NaN;
      const v = real * f * DT * TOL;
      const d = Math.max(dq, dbit);
      const implied = d / DT / f;
      if (implied > runReal) { runReal = implied; runPeak = d / DT; runF = f; runLim = real; }
      if (!(d <= v + 1e-9)) fails.speed.push(`${where} string moved ${fmt(d)} m in one tick: ${fmt(implied, 2)} m/s real at factor ${fmt(f, 2)} (limit ${real})`);
      const dirQ = r.q - p.q;
      if (RISE_ONLY.has(r.act) && dirQ < -1e-9) fails.dir.push(`${where} string lowered ${fmt(-dirQ)} m under a pick-up label`);
      if (FALL_ONLY.has(r.act) && dirQ > 1e-9) fails.dir.push(`${where} string raised ${fmt(dirQ)} m under a lowering label`);
      if (r.conn && r.q < p.q - 1e-9 && r.hole - r.bit < 0.01 && !LOWER_ON_BOTTOM_OK.has(r.act)) fails.bottom.push(`${where} string lowered onto bottom`);
    } else {
      if (p.empty && r.empty && dq > EMPTY_SCREEN * DT * TOL + 1e-9) fails.free.push(`${where} empty top drive moved ${fmt(dq)} m in one tick`);
      if (dbit > 1e-6) fails.free.push(`${where} string in the slips moved (bit ${fmt(dbit)}, top ${fmt(dtop)})`);
    }
    p = r;
  }
  closeRun();
}

const startList = starts();
for (const st of startList) {
  for (const mode of MODES) {
    const rig = st.make();
    const tag = `${st.name} -> ${mode}`;
    const before = plain(rig.state);
    rig.setMode(mode);
    runs++;
    // the request itself (hand-back and any immediate state change) is one tick for the limit
    const after = plain(rig.state);
    if ((before.conn || before.inElev) && Math.max(Math.abs(after.q - before.q), Math.abs(after.bit - before.bit)) > 1e-6) fails.speed.push(`${tag}: the mode request moved the string ${fmt(Math.abs(after.q - before.q))} m at once`);
    checkRun(tag, rig, RUN_SECS);
    // a second run of the same mode without a reset, once the first has stopped at a safe point
    if (mode !== 'idle') {
      rig.setMode('idle');
      checkRun(`${tag} -> idle`, rig, 60);
      rig.setMode(mode);
      checkRun(`${tag} -> idle -> ${mode}`, rig, QUICK ? 60 : 120);
    }
  }
}

/** Failures grouped by step label, so one fault does not hide another. */
const cut = (a) => {
  if (!a.length) return '';
  const by = new Map();
  for (const m of a) { const k = (m.match(/"([^"]+)"/) || [null, '?'])[1]; if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  return `${a.length} failures in ${by.size} steps: ${[...by.values()].map((v) => `${v.length}x ${v[0]}`).join(' | ')}`;
};
const sum = `${startList.length} starts x ${MODES.length} modes (${runs} runs), ${ticksOnHook} ticks with the string on the hook`;
rep.check('SPD-1', 'string on the hook: q and bit depth within the S7-06 limit times the shown factor on every tick, from any start', fails.speed.length === 0, cut(fails.speed) || sum);
rep.check('SPD-2', 'string on the hook: no fall under a pick-up or pulling label, no rise under a running, washing down or tagging label', fails.dir.length === 0, cut(fails.dir) || sum);
rep.check('SPD-3', `slips and elevator steps move the string at most ${SLIPS_TRAVEL_MAX.toFixed(1)} m per step`, fails.slips.length === 0, cut(fails.slips) || sum);
rep.check('SPD-4', 'the string is never lowered onto bottom outside drilling and tagging', fails.bottom.length === 0, cut(fails.bottom) || sum);
rep.check('SPD-5', 'string off the hook: bit still, empty top drive within the empty elevator limit', fails.free.length === 0, cut(fails.free) || sum);

if (TABLE) {
  console.log('\nSteps that moved the string on the hook (largest travel per label; peak speed tick):');
  console.log('| Step | Activity | Largest travel (m) | On-screen time (s) | Peak screen speed (m/s) | Shown factor | Implied real (m/s) | Limit (m/s) |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const [label, e] of [...table.entries()].sort((a, b) => b[1].real / b[1].lim - a[1].real / a[1].lim)) {
    if (e.travel < 1e-6 && e.real < 1e-6) continue;
    console.log(`| ${label} | ${e.act} | ${fmt(e.travel)} | ${fmt(e.screen, 2)} | ${fmt(e.peak)} | ${fmt(e.f, 2)} | ${fmt(e.real)} | ${e.lim} |`);
  }
}
const failed = rep.print();
process.exit(failed ? 1 : 0);
