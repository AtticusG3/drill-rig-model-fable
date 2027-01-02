// S7-01 seeded mode switches (slow, about a few minutes). For each of the 30 ordered pairs of different
// panel modes, 50 seeded switch moments through the panel route: request a stop, run to the next safe
// point, start the new mode. Depth rules are applied on every tick of both modes.
//   node scripts/stage7-switches.mjs [--seeds N] [--pairs drilling:hoisting,...]
import { makeRig, run, fmt, DepthRules, DT } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const argv = process.argv;
const SEEDS = argv.includes('--seeds') ? Number(argv[argv.indexOf('--seeds') + 1]) : 50;
const MODES = ['idle', 'drilling', 'hoisting', 'pipe', 'tripIn', 'live'];
const onlyPairs = argv.includes('--pairs') ? argv[argv.indexOf('--pairs') + 1].split(',') : null;
const Q_SLIPS = 9.65;                // held in the test
const T_MIN = 5;
const T_MAX = 900;
const AFTER = 600;
const t0 = Date.now();

/** Seeded uniform generator (mulberry32). */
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

/* ---------- start states (contract inputs.startStates), prepared once and copied ---------- */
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

/* ---------- one switch run ---------- */
const lightSnap = (rig, t) => {
  const s = rig.state;
  return { t, label: s.label, act: s.activity, q: s.q, bit: s.bitDepth, hole: s.holeDepth, len: s.stringLength, top: s.stringTopY, conn: s.connected, flow: s.flow, rpm: s.rpm };
};
function oneRun(first, second, tSwitch) {
  const rig = rigFor(first);
  const depth = new DepthRules();
  let feedTick = null;
  if (first === 'live' || second === 'live') feedTick = attachLive(rig);
  rig.setMode(first);
  if (rig.refusal) return { error: `first mode ${first} refused: ${rig.refusal}` };
  let t = 0;
  let landed = null;
  const tick = () => {
    t += DT;
    if (feedTick) feedTick(t * 1000);
    rig.update(DT, t * 1000);
    depth.tick(lightSnap(rig, t));
  };
  // oxlint-disable-next-line no-unmodified-loop-condition -- tick() advances t via closure
  while (t < tSwitch - 1e-9) tick();
  const s = rig.state;
  landed = {
    label: s.label,
    running: first === 'idle' ? true : first === 'live' ? rig.mode === 'live' : rig.busy && !!rig.seq.step,
    onBottom: s.connected && s.holeDepth - s.bitDepth <= 0.01 && s.q > Q_SLIPS + 0.3,
  };
  const startCounts = s.standsRacked + s.standsBuilt + s.connections;
  rig.setMode(second);
  // run to the safe point and into the second mode
  let tAfter = 0;
  let end = 'timeout';
  let started = false;
  while (tAfter < AFTER + 400) {
    tick();
    if (rig.mode === second && !rig.pending) started = true;
    if (started) tAfter += DT;
    if (rig.refusal) { end = 'refused'; break; }
    if (started && tAfter >= AFTER) break;
    if (started && s.halt) { end = 'halted'; break; }
    if (started && (s.standsRacked + s.standsBuilt + s.connections > startCounts || (s.stand && s.stand.latched))) { end = 'stand'; break; }
    if (started && second !== 'live' && second !== 'idle' && !rig.busy) { end = 'ended'; break; }
    if (started && second === 'idle' && !rig.busy && tAfter > 5) { end = 'idle'; break; }
  }
  return { landed, end, started, depth };
}

/** Program run of the first mode with no switch: its halt time and the on-bottom moments (for drawing). */
function profile(first) {
  const rig = rigFor(first);
  let feedTick = null;
  if (first === 'live') feedTick = attachLive(rig);
  rig.setMode(first);
  let t = 0;
  let haltAt = T_MAX;
  const onBottom = [];
  while (t < T_MAX) {
    t += DT;
    if (feedTick) feedTick(t * 1000);
    rig.update(DT, t * 1000);
    const s = rig.state;
    if (first !== 'idle' && first !== 'live' && !rig.busy) { haltAt = t; break; }
    if (s.connected && s.holeDepth - s.bitDepth <= 0.01 && s.q > Q_SLIPS + 0.3) onBottom.push(t);
  }
  return { haltAt, onBottom };
}

const pairs = [];
for (const a of MODES) for (const b of MODES) if (a !== b && (!onlyPairs || onlyPairs.includes(`${a}:${b}`))) pairs.push([a, b]);
const profiles = {};
const results = [];
const labelsByFirst = {};
let fails = 0;
for (const [a, b] of pairs) {
  profiles[a] ??= profile(a);
  const P = profiles[a];
  const tHi = Math.min(T_MAX, P.haltAt - 0.5);
  const quota = a === 'drilling' ? 20 : 0;
  let onBottomCount = 0;
  const bad = [];
  const ends = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = rng(seed * 1000 + MODES.indexOf(a) * 10 + MODES.indexOf(b));
    let tSwitch;
    let tries = 0;
    const needBottom = quota && onBottomCount + (SEEDS - seed + 1) <= quota;
    do {
      tSwitch = T_MIN + r() * (tHi - T_MIN);
      tries++;
      // drawn again until the Drilling on-bottom quota can still be met
    // oxlint-disable-next-line no-unmodified-loop-condition -- tries and tSwitch advance each iteration
    } while (needBottom && tries < 5000 && !P.onBottom.some((x) => Math.abs(x - tSwitch) < DT / 2));
    const res = oneRun(a, b, tSwitch);
    if (res.error) { bad.push(`seed ${seed}: ${res.error}`); continue; }
    if (!res.landed.running) bad.push(`seed ${seed}: switch at ${fmt(tSwitch, 1)} s landed with no step running`);
    if (res.landed.onBottom) onBottomCount++;
    (labelsByFirst[a] ??= new Set()).add(res.landed.label);
    ends[res.end] = (ends[res.end] || 0) + 1;
    if (!res.depth.ok) bad.push(`seed ${seed} at ${fmt(tSwitch, 1)} s ("${res.landed.label}"): ${res.depth.summary()}`);
  }
  const quotaOk = !quota || onBottomCount >= quota;
  const ok = bad.length === 0 && quotaOk;
  if (!ok) fails++;
  results.push({ pair: `${a} > ${b}`, ok, onBottomCount, ends, bad: bad.slice(0, 3), quotaOk });
  console.log(`${ok ? 'PASS' : 'FAIL'}  S7-01 ${a} > ${b}: ${SEEDS} switches, ends ${JSON.stringify(ends)}${quota ? `, ${onBottomCount} on bottom mid-stand (need ${quota})` : ''}${bad.length ? `\n      ${bad.slice(0, 3).join('\n      ')}` : ''}`);
}
// label coverage per first mode with a program
const allLabels = {};
for (const a of ['drilling', 'hoisting', 'pipe', 'tripIn']) {
  if (!labelsByFirst[a]) continue;
  const rig = rigFor(a);
  const seen = new Set();
  rig.setMode(a);
  run(rig, { maxTime: T_MAX, onTick: (r) => seen.add(r.label) });
  allLabels[a] = seen;
  const need = Math.min(10, seen.size);
  const ok = labelsByFirst[a].size >= need;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  S7-01 switches out of ${a} cover ${labelsByFirst[a].size} different step labels (need ${need} of ${seen.size})`);
}
console.log(`\n${pairs.length} pairs x ${SEEDS} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s; ${fails} failing`);
process.exit(fails ? 1 : 0);
