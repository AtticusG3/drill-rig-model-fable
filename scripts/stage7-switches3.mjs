// S7-01 seeded three-mode sequences (slow, about a minute). Each run starts the first mode, switches to
// a second mode and then to a third, every switch through the panel route: request a stop, run to the
// next safe point, start the new mode. Every ordered triple of modes with no mode repeated back to
// back is covered, and every sequence that stops a trip, visits another mode and returns to a trip gets
// extra seeds. In Idle the hoist and rotation are worked by hand. All the S7-01 depth rules are applied
// on every tick of all three modes. A trip out that comes back to a string, connection or fluid state
// changed by another mode must prepare again (circulate, flow check, slug, settle) before it pulls; a
// trip out resumed with nothing changed must not repeat the preparation. The empty elevator is never
// lowered to the rotary table with the string connected or out of the slips.
//   node scripts/stage7-switches3.mjs [--seeds N] [--return-seeds N] [--triples hoisting:live:hoisting,...]
import { makeRig, run, fmt, DepthRules, DT } from './lib/stage7-harness.mjs';
import { STEP_LABELS } from '../src/sim/stepLabels.js';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const argv = process.argv;
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const SEEDS = Number(arg('--seeds', 4));
const RETURN_SEEDS = Number(arg('--return-seeds', 12));
const onlyTriples = argv.includes('--triples') ? arg('--triples').split(',') : null;
const MODES = ['idle', 'drilling', 'hoisting', 'pipe', 'tripIn', 'live'];
const TRIPS = new Set(['hoisting', 'tripIn']);
// held in the test
const SHOE = 800;
const T_MIN = 5;
const T_MAX = 900;
const B_MAX = 600;        // the second mode runs 5 to 600 s before the third is asked for
const AFTER = 600;
const LOWER_TO_ROTARY = STEP_LABELS.lowerToRotary.text;
const t0 = Date.now();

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

/* start states, as in stage7-switches.mjs (contract inputs.startStates) */
function prepared(stopAfter) {
  const rig = makeRig();
  const r0 = rig.state.standsRacked;
  rig.setMode('hoisting');
  run(rig, { maxTime: 4000, until: (r, g) => { if (stopAfter && r.racked - r0 >= stopAfter && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  if (rig.busy) throw new Error(`trip out did not reach a safe point (${stopAfter ?? 'full'})`);
  return JSON.stringify(rig.state);
}
const START = { build: prepared(8), tripIn: prepared(null) };
function rigFor(mode) {
  const rig = makeRig();
  const key = mode === 'pipe' ? 'build' : mode === 'tripIn' ? 'tripIn' : null;
  if (key) rig.loadState(JSON.parse(START[key]));
  return rig;
}
function attachLive(rig) {
  const v = new TelemetryValidator();
  rig.live = new LiveDriver(v);
  const feed = new RigFeed({ program: 'cycle', seed: 7 });
  let next = 0;
  return (nowMs) => {
    feed.step(DT);
    if (nowMs >= next) {
      next += 200;
      const m = feed.sample();
      m.ts = 1.7e12 + Math.round(nowMs);
      v.ingest(JSON.stringify(m), nowMs);
    }
  };
}

/** String, connection and fluid state, read by the test (not the simulator's own record). */
const signature = (s) => JSON.stringify([
  s.connected, s.slips >= 0.999, s.stringInElevator, +s.stringLength.toFixed(6), +s.stringTopY.toFixed(6), +s.holeDepth.toFixed(6),
  +s.flow.toFixed(3), s.rpm > 0.5, s.tripTankLinedUp, +s.pillTankVolume.toFixed(6),
]);
const rec = (rig, t, phase) => {
  const s = rig.state;
  return { t, phase, mode: rig.mode, label: s.label, act: s.activity, q: s.q, bit: s.bitDepth, hole: s.holeDepth, len: s.stringLength, top: s.stringTopY, conn: s.connected, slips: s.slips, flow: s.flow, rpm: s.rpm };
};

function oneRun(a, b, c, r) {
  const rig = rigFor(a);
  const depth = new DepthRules();
  const bad = [];
  const feedTick = [a, b, c].includes('live') ? attachLive(rig) : null;
  let t = 0;
  let phase = 'A';
  const ticks = [];
  let manual = null;
  const tick = () => {
    t += DT;
    if (feedTick) feedTick(t * 1000);
    if (manual) manual();
    rig.update(DT, t * 1000);
    const x = rec(rig, t, phase);
    ticks.push(x);
    depth.tick(x);
    if (x.label === LOWER_TO_ROTARY && (x.conn || x.slips < 0.999) && !bad.some((m) => m.includes('empty elevator lowered'))) bad.push(`t ${fmt(t, 1)} [${phase}]: empty elevator lowered to the rotary table with the string ${x.conn ? 'connected' : 'out of the slips'}`);
  };
  /** Ask for `mode` through the panel and run until it has started (or was refused). */
  const switchTo = (mode) => {
    rig.setMode(mode);
    for (let i = 0; i < 2000 * 30 && !(rig.mode === mode && !rig.pending) && !rig.refusal; i++) tick();
    return rig.refusal ? 'refused' : rig.mode === mode ? 'started' : 'never started';
  };
  /** Idle: work the hoist and rotation by hand at seeded moments. */
  const idleHands = () => {
    let nextAct = t + 2 + r() * 20;
    return () => {
      if (rig.mode !== 'idle' || rig.busy || t < nextAct) return;
      nextAct = t + 5 + r() * 40;
      const s = rig.state;
      if (r() < 0.5) rig.setHoistTarget(9 + r() * 31);
      else if (s.connected && s.slips === 0) s.manualRotation = !s.manualRotation;      // the panel button's rule
      else s.manualRotation = false;
    };
  };

  // the test's own record of the string, connection and fluid state each time a mode starts
  const starts = [];
  const startMode = rig.startMode.bind(rig);
  rig.startMode = (mode) => { starts.push({ mode, phase, sig: signature(rig.state), i: ticks.length }); return startMode(mode); };
  const sA = switchTo(a);
  if (sA !== 'started') return { skip: `first mode ${a} ${sA}` };
  if (a === 'idle') manual = idleHands();
  const tA = T_MIN + r() * (T_MAX - T_MIN);
  // oxlint-disable-next-line no-unmodified-loop-condition -- tick() advances t and rig.busy via closure
  while (t < tA - 1e-9 && (a === 'idle' || a === 'live' || rig.busy)) tick();
  const aTicks = ticks.length;
  phase = 'B';
  manual = null;
  const sB = switchTo(b);
  // the trip out was prepared when its slug settle step finished before the second mode started
  // (the stop runs on to the next safe point, so the preparation may finish after the request)
  const bStart = starts.find((x) => x.phase === 'B' && x.mode === b);
  const aPrepared = a === 'hoisting' && ticks.slice(0, bStart ? bStart.i : ticks.length).some((x, i, arr) => x.act === 'slugSettle' && arr[i + 1] && arr[i + 1].act !== 'slugSettle');
  if (b === 'idle' && sB === 'started') manual = idleHands();
  const tB = t + T_MIN + r() * (B_MAX - T_MIN);
  // oxlint-disable-next-line no-unmodified-loop-condition -- tick() advances t and rig.busy via closure
  if (sB === 'started') while (t < tB - 1e-9 && (b === 'idle' || b === 'live' || rig.busy)) tick();
  phase = 'C';
  const cStartIndex = ticks.length;
  manual = null;
  const sC = switchTo(c);
  // reference: the string, connection and fluid state where the prepared trip out stopped. A Build
  // stands start is a trip out stopped after 8 stands, so it starts prepared.
  const refSig = a === 'hoisting' ? bStart?.sig : a === 'pipe' ? starts[0].sig : null;
  const wasPrepared = aPrepared || a === 'pipe';
  const sigC = [...starts].reverse().find((x) => x.phase === 'C' && x.mode === c)?.sig;
  let end = sC;
  if (sC === 'started') {
    const s = rig.state;
    const counts = () => s.standsRacked + s.standsBuilt + s.connections + s.standsRun;
    const n0 = counts();
    let tAfter = 0;
    end = 'timeout';
    while (tAfter < AFTER) {
      tick();
      tAfter += DT;
      if (s.halt) { end = 'halted'; break; }
      if (counts() > n0) { end = 'stand'; break; }
      if (c !== 'live' && c !== 'idle' && !rig.busy) { end = 'ended'; break; }
    }
  }
  // preparation on the return to a trip out
  if (c === 'hoisting' && sC === 'started') {
    const cT = ticks.slice(cStartIndex).filter((x) => x.phase === 'C' && x.mode === 'hoisting');
    const firstPull = cT.findIndex((x) => x.act === 'pulling');
    const before = firstPull >= 0 ? cT.slice(0, firstPull) : cT;
    const prepped = ['circulate', 'flowCheck', 'slug', 'slugSettle'].every((act) => before.some((x) => x.act === act));
    const unchanged = wasPrepared && !!refSig && refSig === sigC;
    if (!unchanged && firstPull >= 0 && !prepped) bad.push(`trip out pulled a stand without preparing again after ${b} changed the string, connection or fluid state${wasPrepared ? '' : ' (the first mode left no prepared trip)'}`);
    if (firstPull >= 0) tally[unchanged ? 'resumed' : 'reprepared']++;
    if (unchanged && before.some((x) => ['circulate', 'slug', 'slugSettle'].includes(x.act))) bad.push(`trip out resumed with nothing changed but repeated the preparation (${[...new Set(before.map((x) => x.act))].join(', ')})`);
  }
  // pipe fill and break circulation on a trip in that crosses the shoe after another mode
  if (c === 'tripIn' && sC === 'started') {
    const cT = ticks.slice(cStartIndex).filter((x) => x.phase === 'C' && x.mode === 'tripIn');
    const cross = cT.findIndex((x, i) => i > 0 && cT[i - 1].bit < SHOE && x.bit >= SHOE);
    if (cross >= 0 && a !== 'tripIn' && !cT.slice(0, cross).some((x) => x.act === 'breakCirculation')) bad.push('trip in ran below the shoe without filling the pipe and breaking circulation in this trip');
  }
  const L1 = ticks[ticks.length - 1];
  return { end, depth, bad, landed: ticks[aTicks - 1]?.label, stuck: end === 'never started' ? `mode ${rig.mode}, step "${L1.label}", q ${fmt(L1.q, 2)}, bit ${fmt(L1.bit, 2)}, hole ${fmt(L1.hole, 2)}` : '' };
}

const triples = [];
for (const a of MODES) for (const b of MODES) for (const c of MODES) {
  if (a === b || b === c) continue;
  if (onlyTriples && !onlyTriples.includes(`${a}:${b}:${c}`)) continue;
  triples.push([a, b, c, TRIPS.has(a) && TRIPS.has(c) ? SEEDS + RETURN_SEEDS : SEEDS]);
}
const tally = { resumed: 0, reprepared: 0 };
const neverStarted = [];
let fails = 0;
let runs = 0;
let returns = 0;
const ends = {};
for (const [a, b, c, n] of triples) {
  const bad = [];
  for (let seed = 1; seed <= n; seed++) {
    const r = rng(seed * 7919 + MODES.indexOf(a) * 100 + MODES.indexOf(b) * 10 + MODES.indexOf(c));
    const res = oneRun(a, b, c, r);
    if (res.skip) { bad.push(`seed ${seed}: ${res.skip}`); continue; }
    if (res.end === 'never started') neverStarted.push(`${a} > ${b} > ${c} seed ${seed} (${res.stuck})`);
    runs++;
    if (TRIPS.has(a) && TRIPS.has(c)) returns++;
    ends[res.end] = (ends[res.end] || 0) + 1;
    if (!res.depth.ok) bad.push(`seed ${seed} (first mode at "${res.landed}"): ${res.depth.summary()}`);
    for (const m of res.bad) bad.push(`seed ${seed} (first mode at "${res.landed}"): ${m}`);
  }
  if (bad.length) {
    fails++;
    console.log(`FAIL  S7-01 ${a} > ${b} > ${c}: ${n} sequences\n      ${bad.slice(0, 3).join('\n      ')}`);
  } else if (argv.includes('--verbose')) console.log(`PASS  S7-01 ${a} > ${b} > ${c}: ${n} sequences`);
}
// a plain stop and resume of the same trip out, nothing in between: no second preparation
let plain = 0;
const plainBad = [];
for (let seed = 1; seed <= RETURN_SEEDS; seed++) {
  const r = rng(seed * 104729);
  const rig = makeRig();
  const depth = new DepthRules();
  const ticks = [];
  let t = 0;
  const go = (until, max) => { for (let i = 0; i < max * 30; i++) { t += DT; rig.update(DT, t * 1000); const x = rec(rig, t, 'P'); ticks.push(x); depth.tick(x); if (until(x)) return; } };
  rig.setMode('hoisting');
  const stopAfter = 1 + Math.floor(r() * 7);
  go(() => rig.state.tripRacked >= stopAfter, 3000);
  rig.seq.requestStop();
  go(() => !rig.busy, 600);
  const i0 = ticks.length;
  rig.setMode('hoisting');
  go((x) => x.act === 'pulling', 600);
  const acts = new Set(ticks.slice(i0).map((x) => x.act));
  plain++;
  if (!depth.ok) plainBad.push(`seed ${seed}: ${depth.summary()}`);
  if (!acts.has('pulling')) plainBad.push(`seed ${seed}: resumed trip out never pulled a stand`);
  for (const a of ['circulate', 'flowCheck', 'slug', 'slugSettle', 'makeUp']) if (acts.has(a) && !(a === 'flowCheck')) plainBad.push(`seed ${seed}: resumed trip out after ${stopAfter} stands repeated ${a}`);
}
if (plainBad.length) fails++;
console.log(`${plainBad.length ? 'FAIL' : 'PASS'}  S7-01 trip out stopped and resumed with nothing in between carries on without preparing again: ${plain} runs${plainBad.length ? `\n      ${plainBad.slice(0, 3).join('\n      ')}` : ''}`);
const both = tally.resumed > 0 && tally.reprepared > 0;
if (!both) fails++;
console.log(`${both ? 'PASS' : 'FAIL'}  S7-01 returns to a trip out exercised both ways: ${tally.reprepared} prepared again after a change, ${tally.resumed} resumed with nothing changed`);
const ok = fails === 0 && runs > 0 && neverStarted.length === 0;
console.log(`${ok ? 'PASS' : 'FAIL'}  S7-01 three-mode sequences: ${triples.length} triples, ${runs} runs (${returns} stop a trip, visit another mode and return to a trip), third mode ends ${JSON.stringify(ends)}`);
// fix round 1: a third mode that never starts (the second mode never reached a safe point) is a failure, not a note
console.log(`${neverStarted.length ? 'FAIL' : 'PASS'}  S7-01 every third mode started (the second mode always reached a safe point within 2000 s): ${neverStarted.length ? `${neverStarted.length} never started:\n      ${neverStarted.join('\n      ')}` : `${runs} runs`}`);
console.log(`\n${triples.length} triples in ${((Date.now() - t0) / 1000).toFixed(0)} s; ${fails} failing`);
process.exit(ok ? 0 : 1);
