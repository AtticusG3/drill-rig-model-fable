// Stage 7 part A: leaving Live from hand-made feeds. No browser needed.
// Each case drives Live through the real TelemetryValidator and LiveDriver with a feed written here
// (not the simulated RigFeed), to leave the string in a chosen state: string top height, bit distance
// off bottom, made up on the hook (slips open or set), free in the slips, or hanging in the elevator
// (slips open or set), with the setback empty, part full or full. Live is then left through the panel
// route with a request for each mode, and the mode is asked for again once it has ended or been
// refused. On every tick:
//   HM-1  bitDepth is never more than 0.001 m below holeDepth, and the S7-01 depth rules hold
//         (holeDepth changes only in a drilling step, no lowering onto bottom outside drilling or a tag)
//   HM-2  the string is held by the slips, the elevator or the top drive
//   HM-3  outside Live, the string on the hook moves within the S7-06 limit times the shown factor,
//         and an empty top drive within the empty elevator limit
// After each request:
//   HM-4  once a hand-over has run, the string no longer needs one, or the mode was refused with a
//         reason; the second request runs no hand-over
//   HM-5  every refusal names a mode that starts from that same state (Live counts when it is named)
//   HM-6  a hand-over that ends made up because bottom came first leaves the bit at least the
//         lowering margin (0.3 m) off bottom
//   HM-8  a string top out of reach of the top drive (built directly; Live cannot leave one) is refused
//         for every mode with the out-of-reach reason, and nothing moves
//   HM-9  Trip out after a hand-over never lowers a made-up string to less than the lowering margin
//         (0.3 m) off bottom
//   HM-7  Trip out until the setback is full, Live on the simulated trip feed, Idle: every refusal
//         from there names a mode that starts
//   node scripts/stage7-handmade.mjs [--cases N] [--seed S] [--part 1|2|all]
// Part 1 is HM-1 to HM-4, HM-6, HM-8 and HM-9 (hand-over and depth), part 2 is HM-5 and HM-7 (refusals).
import { makeRig, snap, fmt, Report, DT, L, DepthRules } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';
import { needsHandOver } from '../src/sim/sequences.js';
import { HANDOVER_REFUSAL } from '../src/sim/controller.js';
import { STEP_LABELS } from '../src/sim/stepLabels.js';

const argv = process.argv;
const arg = (k, d) => (argv.includes(k) ? Number(argv[argv.indexOf(k) + 1]) : d);
const SEED = arg('--seed', 20261225);
const CASES = arg('--cases', 60);
const PART = argv.includes('--part') ? argv[argv.indexOf('--part') + 1] : 'all';
const rep = new Report('hand-made feed checks');
const p1 = PART !== '2';
const p2 = PART !== '1';

/* ---------------- expected values, held in the test ---------------- */
const HOLE = 1000;
const SHOE = 800;
const STUMP = 9.15;          // top of the string in the slips at the stump
const SAVER = 0.5;
const ELEV_GAP = 1.15;       // block this much higher than made up when the string hangs in the elevator
const HOIST_MIN = 9.35;
const HOIST_MAX = 39.8;
const FLOOR = 8.45;          // the feed's block height is measured from the rig floor (rotary table)
// highest string top Live can leave free in the slips: slips set with the block at the crown-saver
// limit, broken out by lowering the block 0.65 m (more than the 0.6 m the driver reads as a
// break-out, less than the 1.0 m it reads as racking); lower down it is broken out by lifting 0.8 m
const BREAK_LIFT = 0.8;
const BREAK_DROP = 0.65;
const FREE_MAX = HOIST_MAX - SAVER;
const MARGIN = 0.3;          // a lowering to connection height stops at least this far off bottom
const OPEN = 0.3;
const CASED = 0.6;
const EMPTY_SCREEN = 1.0 * 3;
const TOL = 1.02;
const MODES = ['idle', 'drilling', 'hoisting', 'tripIn', 'pipe'];
const NAMES = { 'Trip in': 'tripIn', 'Trip out': 'hoisting', Drilling: 'drilling', 'Build stands': 'pipe', Idle: 'idle', 'Live telemetry': 'live' };
const RUN_STAND = STEP_LABELS.runStand.text;
const HANDOVER_TEXT = /Taking the string over from the live feed/;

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
const namedModes = (text) => Object.entries(NAMES).filter(([n]) => new RegExp(`\\b${n}\\b`, 'i').test(text)).map(([, id]) => id);
const shownFactor = (s) => { const row = L.activities[s.activity]; return !row || row.basis === 'real' ? 1 : s.timeFactor; };

/** A rig in Live with a hand-made feed. `feed(secs, fn)` sends fn() every 200 ms and ticks the rig. */
function liveRig(setback, tick) {
  const rig = makeRig();
  rig.state.setback.fill(false);
  if (setback === 'full') rig.state.setback.fill(true);
  if (setback === 'part') for (const i of L.setbackResetRacked) rig.state.setback[i] = true;
  const v = new TelemetryValidator();
  rig.live = new LiveDriver(v);
  const statuses = [];
  rig.onStatus = (m) => statuses.push(m);
  rig.setMode('live');
  let now = 0;
  let next = 0;
  const feed = (secs, fn) => {
    for (let i = 0; i < Math.round(secs / DT); i++) {
      now += DT * 1000;
      if (now >= next) {
        next += 200;
        const f = fn();
        const m = { rpm: 0, wob: 0, torque: 0, spp: 0, flow: 0, rop: 0, holeDepth: HOLE, ...f, blockHeight: +(f.blockHeight - FLOOR).toFixed(3) };
        m.ts = 1.7e12 + Math.round(now);
        v.ingest(JSON.stringify(m), now);
      }
      rig.update(DT, now);
      tick(rig);
    }
  };
  return { rig, feed, statuses, nowMs: () => now };
}

/** Ramp a value toward a goal by at most `step` per message. */
const toward = (x, goal, step) => x + Math.sign(goal - x) * Math.min(Math.abs(goal - x), step);

/**
 * Drive Live to the state: string top `top` (block at top + saver when made up), bit `off` m off
 * bottom, `hold` one of hook, hookSlips, free, elev, elevSlips.
 */
function buildState(c, tick) {
  const L0 = liveRig(c.setback, tick);
  const { rig, feed } = L0;
  const H = c.top + SAVER;
  const bitEnd = HOLE - c.off;
  let q = 20;
  let bit = 999.5;
  // block and bit together where they move together, the bit alone where that keeps it in the hole
  const blockPhase = (secs = 40) => feed(secs, () => { const q0 = q; q = toward(q, H, 0.5); bit = Math.min(HOLE, bit - (q - q0)); return { blockHeight: q, slips: false, hookload: 490, bitDepth: +bit.toFixed(3) }; });
  const bitPhase = (goal) => feed(40, () => { bit = toward(bit, goal, 0.8); return { blockHeight: q, slips: false, hookload: 490, bitDepth: +bit.toFixed(3) }; });
  if (H < 20) { bitPhase(bitEnd - (20 - H)); blockPhase(); } else { blockPhase(); bitPhase(bitEnd); }
  feed(3, () => ({ blockHeight: q, slips: false, hookload: 490, bitDepth: +bit.toFixed(3) }));
  if (c.hold === 'hook') return L0;
  feed(4, () => ({ blockHeight: q, slips: true, hookload: 250, bitDepth: +bit.toFixed(3) }));
  if (c.hold === 'hookSlips') return L0;
  // break out: the block leaves the string in the slips
  // moved at 0.5 m/s (a step in one sample is carried on by the validator's prediction and reads as racking)
  const away = q + BREAK_LIFT <= HOIST_MAX ? q + BREAK_LIFT : q - BREAK_DROP;
  feed(5, () => { q = toward(q, away, 0.1); return { blockHeight: q, slips: true, hookload: 250, bitDepth: +bit.toFixed(3) }; });
  if (c.hold === 'free') return L0;
  // pick the string up in the elevator: block an elevator gap above made up, slips pulled
  const qe = c.top + SAVER + ELEV_GAP;
  feed(6, () => { q = toward(q, qe, 0.4); return { blockHeight: q, slips: true, hookload: 250, bitDepth: +bit.toFixed(3) }; });
  feed(3, () => ({ blockHeight: q, slips: false, hookload: 490, bitDepth: +bit.toFixed(3) }));
  if (c.hold === 'elevSlips') feed(4, () => ({ blockHeight: q, slips: true, hookload: 250, bitDepth: +bit.toFixed(3) }));
  return L0;
}

/* ---------------- per-tick checks ---------------- */
const fails = { depth: [], held: [], speed: [], handover: [], refuse: [], margin: [], hm7: [], reach: [], tripLower: [] };
let tripOutTicks = 0;
let maxFreeTop = -Infinity;
const push = (k, m) => { if (fails[k].length < 40) fails[k].push(m); };
let ticks = 0;
let refusals = 0;
let handOvers = 0;

function tracker(tag) {
  const depth = new DepthRules();
  let p = null;
  let t = 0;
  return (rig) => {
    t += DT;
    ticks++;
    const r = snap(rig, t);
    const s = rig.state;
    r.f = shownFactor(s);
    r.empty = !s.stand && !s.single && !s.build;
    depth.tick(r);
    if (depth.fails.length) { push('depth', `${tag}: ${depth.fails[0]}`); depth.fails.length = 0; depth.dead = true; }
    if (!(r.conn || r.slips >= 0.999 || (r.inElev && r.elev >= 0.999))) push('held', `${tag}: t ${fmt(t, 2)} "${r.label}" string not held`);
    if (p && r.mode !== 'live' && p.mode !== 'live') {
      const dq = Math.abs(r.q - p.q);
      const dbit = Math.abs(r.bit - p.bit);
      if (p.conn || p.inElev || r.conn || r.inElev) {
        const v = (Math.max(p.bit, r.bit) > SHOE ? OPEN : CASED) * r.f * DT * TOL;
        if (!(Math.max(dq, dbit) <= v + 1e-9)) push('speed', `${tag}: t ${fmt(t, 2)} "${r.label}" string moved ${fmt(Math.max(dq, dbit))} m in one tick (limit ${fmt(v)})`);
      } else {
        if (p.empty && r.empty && dq > EMPTY_SCREEN * DT * TOL + 1e-9) push('speed', `${tag}: t ${fmt(t, 2)} "${r.label}" empty top drive moved ${fmt(dq)} m`);
        if (dbit > 1e-6) push('speed', `${tag}: t ${fmt(t, 2)} "${r.label}" string in the slips moved ${fmt(dbit)} m`);
      }
    }
    // HM-9: Trip out lowering a made-up string toward bottom stops at least the margin off it
    if (p && r.mode === 'hoisting' && p.mode === 'hoisting' && r.conn && p.conn) {
      tripOutTicks++;
      if (r.q < p.q - 1e-9 && r.hole - r.bit < MARGIN - 1e-6) push('tripLower', `${tag}: t ${fmt(t, 2)} "${r.label}" Trip out lowered the string to ${fmt(r.hole - r.bit)} m off bottom`);
    }
    p = r;
  };
}

/** Run until the request has started and stopped, been refused, or a stand is handled (or maxT). */
function runRequest(rig, tick, nowMs, maxT) {
  let t = 0;
  let started = false;
  while (t < maxT && (rig.busy || rig.pending)) {
    rig.update(DT, nowMs + t * 1000);
    tick(rig);
    t += DT;
    if (!rig.pending && rig.mode !== 'idle') started = true;
    const s = rig.state;
    const a = s.activity;
    if (started && (a === 'pulling' || a === 'drilling' || s.label === RUN_STAND)) break;
  }
}

/** From a plain copy of the refused state, does mode `m` start? */
function startsFrom(plainState, m) {
  const rig = makeRig();
  rig.live = new LiveDriver(new TelemetryValidator());
  rig.loadState(plainState);
  rig.setMode(m);
  for (let t = 0; t < 900 && rig.pending === m && !rig.refusal; t += DT) rig.update(DT, t * 1000);
  return !rig.refusal && rig.mode === m && !rig.pending;
}

function checkRefusal(tag, rig, mode) {
  if (!rig.refusal) return;
  refusals++;
  const why = rig.refusal;
  const named = namedModes(why).filter((m) => m !== mode);
  if (!named.length) { push('refuse', `${tag}: refused naming no mode: "${why}"`); return; }
  const plainState = structuredClone({ ...rig.state, stand: null, single: null, build: null });
  if (!named.some((m) => startsFrom(plainState, m))) push('refuse', `${tag}: refused "${why}", and ${named.join('/')} does not start from that state`);
}

function oneCase(c, mode) {
  const tag = `top ${fmt(c.top - STUMP, 2)} above stump, ${fmt(c.off, 2)} m off, ${c.hold}, setback ${c.setback} -> ${mode}`;
  const tick = tracker(tag);
  const L0 = buildState(c, tick);
  const { rig, statuses } = L0;
  const s = rig.state;
  if (!s.connected && !s.stringInElevator && s.slips >= 0.999) maxFreeTop = Math.max(maxFreeTop, s.stringTopY);
  const n0 = statuses.length;
  rig.setMode(mode);
  const ranHandOver = statuses.slice(n0).some((m) => HANDOVER_TEXT.test(m));
  let endOfHandOver = null;
  if (ranHandOver) {
    handOvers++;
    const start = rig.startMode.bind(rig);
    rig.startMode = (m) => { if (!endOfHandOver) endOfHandOver = { off: s.holeDepth - s.bitDepth, conn: s.connected, needs: needsHandOver(s) }; return start(m); };
  }
  runRequest(rig, tick, L0.nowMs(), 600);
  if (ranHandOver) {
    if (rig.busy && rig.pending) push('handover', `${tag}: hand-over still running after 600 s ("${s.label}")`);
    else if (endOfHandOver && endOfHandOver.needs && !rig.refusal) push('handover', `${tag}: the hand-over ended with the string still needing one and ${mode} was not refused`);
    if (endOfHandOver && endOfHandOver.conn && endOfHandOver.off < MARGIN - 1e-6) push('margin', `${tag}: hand-over ended made up ${fmt(endOfHandOver.off)} m off bottom`);
  }
  checkRefusal(tag, rig, mode);
  // ask again once it has ended or been refused (a running mode is first stopped with Idle)
  if (rig.busy) { rig.setMode('idle'); runRequest(rig, tick, L0.nowMs(), 600); }
  if (needsHandOver(s) && !rig.refusal) push('handover', `${tag}: the string still needs a hand-over before the second request`);
  const n1 = statuses.length;
  rig.setMode(mode);
  if (statuses.slice(n1).some((m) => HANDOVER_TEXT.test(m)) && ranHandOver) push('handover', `${tag}: the second request repeated the hand-over`);
  runRequest(rig, tick, L0.nowMs(), 300);
  checkRefusal(`${tag} (second request)`, rig, mode);
}

/* ---------------- the sweep ---------------- */
const rand = rng(SEED);
const HOLDS = ['hook', 'hookSlips', 'free', 'elev', 'elevSlips'];
const SETBACKS = ['empty', 'part', 'full'];
// fixed corners first: just above the stump, a stand above it, the highest top Live can leave, below
// the stump, with the bit near bottom; then seeded cases
const TOPS = [STUMP + 0.05, STUMP + 0.25, STUMP + 28.5, STUMP + 29.0, HOIST_MAX - BREAK_LIFT - SAVER, HOIST_MAX - SAVER - 0.3, FREE_MAX, HOIST_MIN - SAVER];
const cases = [];
for (const top of TOPS) for (const off of [0, 0.3, 0.8]) cases.push({ top, off, hold: 'free', setback: 'part' });
cases.push({ top: STUMP + 29.3, off: 0.1, hold: 'free', setback: 'full' }, { top: STUMP + 29.3, off: 0.1, hold: 'free', setback: 'empty' });
for (const hold of ['hook', 'hookSlips']) cases.push({ top: HOIST_MAX - SAVER, off: 0.4, hold, setback: 'part' });
while (cases.length < CASES) {
  const hold = HOLDS[Math.floor(rand() * HOLDS.length)];
  const maxTop = hold.startsWith('elev') ? HOIST_MAX - SAVER - ELEV_GAP : hold === 'free' ? FREE_MAX : HOIST_MAX - SAVER;
  const top = rand() < 0.15 ? HOIST_MIN - SAVER + rand() * (STUMP - HOIST_MIN + SAVER) : STUMP + 0.02 + rand() * (maxTop - STUMP - 0.02);
  const r = rand();
  const off = r < 0.2 ? 0 : r < 0.85 ? rand() * 3 : 3 + rand() * 40;
  cases.push({ top, off, hold, setback: SETBACKS[Math.floor(rand() * SETBACKS.length)] });
}
for (const c of cases) for (const mode of MODES) oneCase(c, mode);

/* ---------------- HM-9 directed: made up on the hook above one stand over the slips, near bottom ---------------- */
// Trip out from here picks up circulating to slip height plus one stand (q 38.15 m), a move down. With
// the bit less than that move plus the margin off bottom it must be refused, naming a mode that starts.
const Q_MID = STUMP + SAVER + 28.5;
let hm9Directed = 0;
let hm9Refused = 0;
for (const q of [38.4, 39.0, 39.8]) {
  for (const extra of [0.02, 0.1, 0.2, 0.29, 0.31, 0.6]) {
    const r0 = makeRig();
    const s0 = r0.state;
    s0.q = q;
    s0.stringTopY = q - SAVER;
    const off = q - Q_MID + extra;
    s0.stringLength = (s0.holeDepth - off) + (s0.stringTopY - FLOOR);
    const plain = structuredClone({ ...s0, stand: null, single: null, build: null });
    const rig = makeRig();
    rig.live = new LiveDriver(new TelemetryValidator());
    rig.loadState(plain);
    const tag = `made up at q ${fmt(q, 2)}, ${fmt(off, 2)} m off bottom -> Trip out`;
    const tick = tracker(tag);
    hm9Directed++;
    rig.setMode('hoisting');
    runRequest(rig, tick, 0, 600);
    if (rig.refusal) {
      hm9Refused++;
      const named = namedModes(rig.refusal).filter((m) => m !== 'hoisting');
      if (!named.length || !named.some((m) => startsFrom(plain, m))) push('tripLower', `${tag}: refused "${rig.refusal}", and ${named.join('/') || 'no mode'} does not start`);
    }
  }
}
if (!hm9Refused) push('tripLower', 'no directed Trip out near bottom was refused');

/* ---------------- HM-8: a string top out of reach, built directly ---------------- */
let reachCases = 0;
// out of reach, and the highest free top Live can leave with the bit on bottom (pulling slips there cannot
// lift the bit the lowering margin off bottom)
for (const [top, off] of [[HOIST_MAX - SAVER + 0.05, 5], [HOIST_MAX - SAVER + 0.4, 5], [HOIST_MAX - 0.1, 5], [FREE_MAX, 0], [FREE_MAX - 0.1, 0.1]]) {
  for (const mode of MODES) {
    const r0 = makeRig();
    const s0 = r0.state;
    // free in the slips with its top above the crown-saver limit less the saver sub; length kept so
    // the bit stays where it was
    s0.connected = false;
    s0.saverMadeUp = false;
    s0.slips = 1;
    s0.stringLength += top - s0.stringTopY;
    s0.stringTopY = top;
    s0.q = HOIST_MAX;
    s0.stringLength += (s0.holeDepth - off) - (s0.stringLength - (top - FLOOR));
    const plain = structuredClone({ ...s0, stand: null, single: null, build: null });
    const rig = makeRig();
    rig.live = new LiveDriver(new TelemetryValidator());
    rig.loadState(plain);
    const before = { top: rig.state.stringTopY, bit: rig.state.bitDepth };
    reachCases++;
    rig.setMode(mode);
    let started = false;
    for (let t = 0; t < 300 && (rig.busy || rig.pending); t += DT) { rig.update(DT, t * 1000); if (!rig.pending && rig.mode === mode && rig.busy) started = true; }
    const tag = `top ${fmt(top, 2)} -> ${mode}`;
    if (rig.refusal !== HANDOVER_REFUSAL) push('reach', `${tag}: refusal "${rig.refusal}"${started ? ', and the mode started' : ''}`);
    else if (started) push('reach', `${tag}: refused but the mode started`);
    if (Math.abs(rig.state.stringTopY - before.top) > 1e-6 || Math.abs(rig.state.bitDepth - before.bit) > 1e-6) push('reach', `${tag}: string moved (top ${fmt(before.top)} -> ${fmt(rig.state.stringTopY)}, bit ${fmt(before.bit)} -> ${fmt(rig.state.bitDepth)})`);
  }
}

/* ---------------- HM-7: trip out to a full setback, Live on the simulated trip feed, Idle ---------------- */
for (const secs of [240, 420]) {
  const rig = makeRig();
  rig.setMode('hoisting');
  for (let t = 0; t < 4000 && rig.busy; t += DT) rig.update(DT, t * 1000);
  const v = new TelemetryValidator();
  rig.live = new LiveDriver(v);
  const feedSim = new RigFeed({ program: 'trip', seed: 7 });
  rig.setMode('live');
  let now = 0;
  let next = 0;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    feedSim.step(DT);
    now += DT * 1000;
    if (now >= next) { next += 200; const m = feedSim.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
    rig.update(DT, now);
  }
  rig.setMode('idle');
  for (let t = 0; t < 900 && (rig.busy || rig.pending); t += DT) rig.update(DT, now + t * 1000);
  const base = structuredClone({ ...rig.state, stand: null, single: null, build: null });
  for (const mode of ['drilling', 'hoisting', 'tripIn', 'pipe']) {
    const r2 = makeRig();
    r2.live = new LiveDriver(new TelemetryValidator());
    r2.loadState(base);
    r2.setMode(mode);
    for (let t = 0; t < 900 && r2.pending === mode && !r2.refusal; t += DT) r2.update(DT, t * 1000);
    if (!r2.refusal) continue;
    const named = namedModes(r2.refusal).filter((m) => m !== mode);
    if (!named.length || !named.some((m) => startsFrom(structuredClone({ ...r2.state, stand: null, single: null, build: null }), m))) {
      push('hm7', `trip out to full, Live ${secs}s, Idle -> ${mode} refused "${r2.refusal}"; ${named.length ? `${named.join('/')} does not start` : 'no mode named'}`);
    }
  }
}

const cut = (a) => (a.length ? `${a.length} failures: ${a.slice(0, 3).join(' | ')}` : '');
const sum = `seed ${SEED}, ${cases.length} states x ${MODES.length} modes (${cases.length * MODES.length} cases), ${handOvers} hand-overs, ${refusals} refusals, ${ticks} ticks, highest free string top left by Live ${fmt(maxFreeTop, 2)} m`;
// the sweep must reach the highest free string top Live can leave
if (p1 && !(maxFreeTop >= FREE_MAX - 0.01)) push('handover', `the highest free string top reached was ${fmt(maxFreeTop, 2)} m, not ${fmt(FREE_MAX, 2)} m`);
if (p1) rep.check('HM-1', 'bit never below the hole, depth rules hold on every tick', !fails.depth.length, cut(fails.depth) || sum);
if (p1) rep.check('HM-2', 'string held by slips, elevator or top drive on every tick', !fails.held.length, cut(fails.held) || sum);
if (p1) rep.check('HM-3', 'outside Live the string and the empty top drive move within their limits', !fails.speed.length, cut(fails.speed) || sum);
if (p1) rep.check('HM-4', 'after a hand-over the string needs none (or the mode is refused), and asking again repeats none', !fails.handover.length, cut(fails.handover) || sum);
if (p2) rep.check('HM-5', 'every refusal names a mode that starts from that same state', !fails.refuse.length, cut(fails.refuse) || sum);
if (p1) rep.check('HM-6', `a hand-over ending made up leaves the bit at least ${MARGIN} m off bottom`, !fails.margin.length, cut(fails.margin) || sum);
if (p1) rep.check('HM-8', 'a string top out of reach of the top drive is refused for every mode with the out-of-reach reason, nothing moved', !fails.reach.length, cut(fails.reach) || `${reachCases} cases`);
if (p1) rep.check('HM-9', `Trip out after a hand-over never lowers a made-up string to less than ${MARGIN} m off bottom`, !fails.tripLower.length && tripOutTicks > 0, cut(fails.tripLower) || `${tripOutTicks} Trip out ticks made up; ${hm9Directed} directed cases near bottom, ${hm9Refused} refused naming a mode that starts`);
if (p2) rep.check('HM-7', 'trip out to a full setback, Live on the trip feed 240 and 420 s, Idle: every refusal names a mode that starts', !fails.hm7.length, cut(fails.hm7) || 'no refusal leads nowhere');
const failed = rep.print();
process.exit(failed ? 1 : 0);
