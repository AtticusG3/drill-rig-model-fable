// Stage 7 part A: leaving Live and getting back to bottom. No browser needed.
// Part 1, leaving Live: hand-backs from the simulated feed (trip and cycle programs) at many Live
// durations, each followed by a request for one mode (seeded). Across the hand-back and any hand-over
// steps that run before the requested mode, q, string top and bit depth never change per tick by more
// than the speed limit for that move, the string is always held by the slips, the elevator or the top
// drive, and once Live is left (mode accepted or refused) the activity, the label and the panel line
// never say Live.
// Part 3 interrupts the hand-over at every step with another mode, Live, the same mode again or Reset.
//   node scripts/stage7-handback.mjs [--part 1|2|3|all] [--quick]
import { makeRig, run, fmt, Report, DT, L } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { FeedTape, snapshotLiveRig, restoreLiveRig } from './lib/sim-checkpoint.mjs';

const argv = process.argv;
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const PART = arg('--part', 'all');
const QUICK = argv.includes('--quick');
const rep = new Report('hand-back checks');

/* ---------------- expected values, held in the test ---------------- */
const SHOE = 800;
const STRING_CASED = 0.6 * 4;      // m/s on screen: cased trip limit 0.6 m/s times factor 4
const STRING_OPEN = 0.3 * 4;       // open hole 0.3 m/s times factor 4
const EMPTY = 1.0 * 3;             // empty elevator 1 m/s times factor 3 (the hoist speed is also 3)
const TOL = 1.02;
const MODES = ['idle', 'drilling', 'hoisting', 'tripIn', 'pipe'];

/** A seeded random number generator (mulberry32). */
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

/** Cached (program, seed) timelines: each advances once and saves 1-second checkpoints for O(1) cloning. */
const TIMELINES = new Map();
function getTimeline(program, seed) {
  const key = `${program}:${seed}`;
  let tl = TIMELINES.get(key);
  if (!tl) {
    const rig = makeRig();
    const v = new TelemetryValidator();
    rig.live = new LiveDriver(v);
    rig.setMode('live');
    const checkpoints = new Map();
    checkpoints.set(0, snapshotLiveRig(rig, 0));
    tl = { tape: new FeedTape(program, seed), rig, v, now: 0, next: 0, ticks: 0, checkpoints };
    TIMELINES.set(key, tl);
  }
  return tl;
}

/** Run Live on the simulated feed for `secs` seconds (cloned from shared per-(program, seed) checkpoints). */
export function liveFor(secs, program = 'trip', seed = 7) {
  const tl = getTimeline(program, seed);
  const target = Math.round(secs / DT);
  while (tl.ticks < target) {
    const i = tl.ticks;
    tl.now += DT * 1000;
    if (tl.now >= tl.next) {
      tl.next += 200;
      const m = tl.tape.sampleAt(i);
      m.ts = 1.7e12 + Math.round(tl.now);
      tl.v.ingest(JSON.stringify(m), tl.now);
    }
    tl.rig.update(DT, tl.now);
    tl.ticks++;
    if (tl.ticks % 30 === 0) tl.checkpoints.set(tl.ticks / 30, snapshotLiveRig(tl.rig, tl.now));
  }
  const baseSec = Math.floor(target / 30);
  const { rig, v, now: baseNow } = restoreLiveRig(tl.checkpoints.get(baseSec));
  let now = baseNow;
  const startTick = baseSec * 30;
  if (target > startTick) {
    let next = Math.ceil(now / 200) * 200;
    if (next <= now && startTick > 0) next += 200;
    for (let i = startTick; i < target; i++) {
      now += DT * 1000;
      if (now >= next) {
        next += 200;
        const m = tl.tape.sampleAt(i);
        m.ts = 1.7e12 + Math.round(now);
        v.ingest(JSON.stringify(m), now);
      }
      rig.update(DT, now);
    }
  }
  return { rig, now };
}

const plain = (s) => ({ q: s.q, top: s.stringTopY, bit: s.bitDepth, conn: s.connected, inElev: s.stringInElevator, slips: s.slips, elev: s.elevator });
const held = (r) => r.conn || r.slips >= 0.999 || (r.inElev && r.elev >= 0.999);
/** Name the panel line starts with: the activity row name (src/ui.js panelLine). */
const panelName = (s) => L.activities[s.activity]?.name ?? (s.activity || 'Idle');
const saysLive = (s) => /live/i.test(s.activity) || /^live/i.test(s.label || '') || /live/i.test(panelName(s));

/**
 * Per-tick limit check between two plain states. With the string on the hook (made up or in the
 * elevator) q, string top and bit depth all move at no more than the string limit; with the string in
 * the slips and the top drive free, string top and bit depth do not move and q moves at no more than
 * the empty elevator limit.
 */
function tickLimit(p, r) {
  const out = [];
  const dq = Math.abs(r.q - p.q);
  const dtop = Math.abs(r.top - p.top);
  const dbit = Math.abs(r.bit - p.bit);
  const onHook = p.conn || p.inElev || r.conn || r.inElev;
  if (onHook) {
    const v = (Math.max(p.bit, r.bit) > SHOE ? STRING_OPEN : STRING_CASED) * DT * TOL;
    if (dq > v + 1e-9) out.push(`q moved ${fmt(dq)} m in one tick (limit ${fmt(v)})`);
    if (dtop > v + 1e-9) out.push(`string top moved ${fmt(dtop)} m in one tick (limit ${fmt(v)})`);
    if (dbit > v + 1e-9) out.push(`bit moved ${fmt(dbit)} m in one tick (limit ${fmt(v)})`);
  } else {
    const v = EMPTY * DT * TOL;
    if (dq > v + 1e-9) out.push(`free top drive moved ${fmt(dq)} m in one tick (limit ${fmt(v)})`);
    if (dtop > 1e-6) out.push(`string top in the slips moved ${fmt(dtop)} m`);
    if (dbit > 1e-6) out.push(`bit in the slips moved ${fmt(dbit)} m`);
  }
  return out;
}

/* ---------------- part 1: leaving Live ---------------- */
function part1() {
  const fails = { jump: [], held: [], live: [] };
  let runs = 0;
  let handOvers = 0;
  let refused = 0;
  const kinds = {};
  const rand = rng(20261225);
  for (const program of ['trip', 'cycle']) {
    const n = QUICK ? 8 : 24;
    for (let i = 0; i < n; i++) {
      const secs = Math.round(20 + rand() * 880);
      const mode = MODES[Math.floor(rand() * MODES.length)];
      const { rig, now } = liveFor(secs, program, 7);
      const s = rig.state;
      const before = plain(s);
      const kind = s.connected ? 'made up' : s.stringInElevator ? 'in elevator' : 'free';
      kinds[kind] = (kinds[kind] || 0) + 1;
      const ok = rig.setMode(mode);
      runs++;
      if (!ok) refused++;
      const tag = `${program} ${secs}s ${kind} -> ${mode}`;
      const after = plain(s);
      for (const m of tickLimit(before, after)) fails.jump.push(`${tag}: hand-back ${m}`);
      if (!held(after)) fails.held.push(`${tag}: string not held after the hand-back`);
      if (saysLive(s)) fails.live.push(`${tag}: after ${ok ? 'accepting' : 'refusing'}, activity "${s.activity}", label "${s.label}"`);
      // hand-over steps, if any, run before the requested mode's program
      let p = after;
      let t = 0;
      let inHandOver = rig.busy && rig.pending === mode;
      if (inHandOver) handOvers++;
      while (t < 120 && rig.busy) {
        rig.update(DT, now + t * 1000);
        t += DT;
        const r = plain(s);
        if (inHandOver) {
          for (const m of tickLimit(p, r)) fails.jump.push(`${tag}: t ${fmt(t, 2)} "${s.label}" ${m}`);
          if (!held(r)) fails.held.push(`${tag}: t ${fmt(t, 2)} "${s.label}" string not held`);
        }
        if (saysLive(s)) fails.live.push(`${tag}: t ${fmt(t, 2)} activity "${s.activity}", label "${s.label}"`);
        p = r;
        if (inHandOver && !rig.pending) inHandOver = false;   // the requested mode has started (or been refused)
        if (!inHandOver && t > 5) break;
      }
      if (inHandOver) fails.jump.push(`${tag}: hand-over still running after 120 s`);
    }
  }
  const cut = (a) => (a.length ? `${a.length} failures: ${a.slice(0, 4).join(' | ')}` : '');
  const sum = `${runs} hand-backs (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}), ${handOvers} with hand-over steps, ${refused} refused`;
  rep.check('LIVE-1', 'leaving Live: q, string top and bit depth move within the speed limit on every tick', fails.jump.length === 0, cut(fails.jump) || sum);
  rep.check('LIVE-2', 'leaving Live: the string is always held by the slips, the elevator or the top drive', fails.held.length === 0, cut(fails.held) || sum);
  rep.check('LIVE-3', 'leaving Live: activity, label and panel line never say Live once Live is left', fails.live.length === 0, cut(fails.live) || sum);
}

/* ---------------- part 2: back to bottom ---------------- */
/** Run until the mode program ends (or maxTime), recording plain states on every tick. */
function runTicks(rig, maxTime, t0 = 0) {
  const out = [];
  let t = 0;
  while (t < maxTime && (rig.busy || rig.pending)) {
    rig.update(DT, (t0 + t) * 1000);
    t += DT;
    const s = rig.state;
    out.push({ ...plain(s), hole: s.holeDepth, label: s.label, act: s.activity, mode: rig.mode });
  }
  return out;
}
const MODE_NAMES = { 'Trip in': 'tripIn', 'Trip out': 'hoisting', Drilling: 'drilling', 'Build stands': 'pipe', Idle: 'idle' };
/** Modes a refusal or halt text names as the thing to do. */
function namedModes(text) {
  return Object.entries(MODE_NAMES).filter(([n]) => new RegExp(`\\b${n}\\b`, 'i').test(text)).map(([, id]) => id);
}
/** Bit back to bottom (within 0.05 m), hole unchanged, or a halt that is true. */
function backToBottom(rig, hole0, ticks) {
  const s = rig.state;
  const holeOk = Math.abs(s.holeDepth - hole0) < 0.001;
  const bottom = s.holeDepth - s.bitDepth <= 0.6 + 1e-6 && ticks.some((r) => Math.abs(r.hole - r.bit) <= 0.05);
  return { holeOk, bottom, text: `bit ${fmt(s.bitDepth)} hole ${fmt(s.holeDepth)} (was ${fmt(hole0)}), mode ${rig.mode}, refusal ${rig.refusal}, halt ${s.halt}` };
}

/** Run any hand-over steps until the requested mode starts or is refused; returns the refusal or null. */
function settle(rig, mode) {
  for (let t = 0; t < 600 && rig.pending === mode && !rig.refusal; t += DT) rig.update(DT, t * 1000);
  if (rig.refusal) return rig.refusal;
  return rig.mode === mode && !rig.pending ? null : `${mode} did not start (mode ${rig.mode})`;
}

function part2() {
  // (a) Reset, Drilling, Idle in the last metre of the first stand, manual hoist to the top, Trip in
  {
    const rig = makeRig();
    rig.setMode('drilling');
    let t = 0;
    while (t < 2000 && !(rig.state.activity === 'drilling' && rig.state.q <= 10.2)) { rig.update(DT, t * 1000); t += DT; }
    rig.setMode('idle');
    runTicks(rig, 600);
    rig.setHoistTarget(39.8);
    // manual hoist is real time: 0.3 m/s with the bit in open hole
    for (let i = 0; i < 200 * 30 && rig.state.q < 39.8 - 1e-6; i++) rig.update(DT, 0);
    const hole0 = rig.state.holeDepth;
    const off = hole0 - rig.state.bitDepth;
    const ok = rig.setMode('tripIn');
    const ticks = runTicks(rig, 3000);
    const r = backToBottom(rig, hole0, ticks);
    rep.check('BTB-a', 'Drilling, Idle near the end of the first stand, hoist to the top, Trip in: the bit gets back to bottom, hole unchanged',
      ok && r.bottom && r.holeOk, `${fmt(off)} m off bottom before Trip in, accepted ${ok}; ${r.text}`);
  }
  // (b) Live with the trip feed, then Trip in
  {
    const bad = [];
    const notes = [];
    for (const secs of QUICK ? [300] : [240, 300, 420, 600]) {
      const { rig, now } = liveFor(secs, 'trip', 7);
      const hole0 = rig.state.holeDepth;
      const ok = rig.setMode('tripIn');
      const ticks = runTicks(rig, 4000, now / 1000);
      const r = backToBottom(rig, hole0, ticks);
      const s = rig.state;
      const halt = s.halt || '';
      const haltOk = halt && /Setback empty/.test(halt) && s.setback.every((x) => !x);
      const pass = ok && r.holeOk && (r.bottom || haltOk);
      notes.push(`${secs}s: ${r.bottom ? 'bottom' : haltOk ? 'true halt' : 'NOT bottom'}`);
      if (!pass) bad.push(`${secs}s: accepted ${ok}; ${r.text}`);
    }
    rep.check('BTB-b', 'Live on the trip feed (240, 300, 420, 600 s), then Trip in: bit back to bottom with hole unchanged, or a true halt', bad.length === 0, bad.slice(0, 3).join(' | ') || notes.join(', '));
  }
  // (c) seeded sweep: every refusal names a mode that then starts
  {
    const bad = [];
    let refusals = 0;
    const rand = rng(424242);
    const n = QUICK ? 10 : 30;
    for (let i = 0; i < n; i++) {
      let rig;
      if (i % 2 === 0) {
        rig = liveFor(Math.round(30 + rand() * 870), rand() < 0.5 ? 'trip' : 'cycle', 7).rig;
        rig.leaveLive();   // the hand-back itself; any hand-over steps run when a mode is asked for
      } else {
        // Idle manual hoisting from a drilled string, made up
        rig = makeRig();
        rig.setMode('drilling');
        const drillFor = 30 + rand() * 120;
        let t = 0;
        while (t < drillFor) { rig.update(DT, t * 1000); t += DT; }
        rig.setMode('idle');
        runTicks(rig, 600);
        rig.setHoistTarget(9.5 + rand() * 30.3);
        for (let k = 0; k < 40 * 30; k++) rig.update(DT, 0);
      }
      const snap0 = JSON.parse(JSON.stringify(rig.state));
      // every third run also with no stand left in the setback: the reason must still name a mode that starts
      const variants = i % 3 === 0 ? [snap0, { ...snap0, setback: snap0.setback.map(() => false) }] : [snap0];
      for (const snapState of variants) for (const mode of ['drilling', 'tripIn', 'hoisting', 'pipe']) {
        const r2 = makeRig();
        r2.loadState(snapState);
        if (r2.state.stand || r2.state.single || r2.state.build) continue;
        r2.setMode(mode);
        const why = settle(r2, mode);
        if (!why) continue;
        refusals++;
        const named = namedModes(why).filter((m) => m !== mode);
        if (named.length === 0) { bad.push(`run ${i} ${mode} refused naming no mode: "${why}"`); continue; }
        const started = named.some((m) => {
          const r3 = makeRig();
          r3.loadState(snapState);
          r3.setMode(m);
          return !settle(r3, m);
        });
        if (!started) bad.push(`run ${i} ${mode} refused: "${why}", and ${named.join('/')} is refused too`);
      }
    }
    rep.check('BTB-c', 'seeded Live hand-backs and Idle manual hoisting: every refusal names a mode that then starts', bad.length === 0, bad.slice(0, 3).join(' | ') || `${refusals} refusals, each named mode starts`);
  }
  // (d) Build stands after 600 s of trip feed: S7-06 limits on every tick
  {
    const { rig, now } = liveFor(600, 'trip', 7);
    const ok = rig.setMode('pipe');
    const ticks = runTicks(rig, 300, now / 1000);
    const bad = [];
    // the string on the hook (made up or in the elevator); the free top drive handling joints is left to the wider speed check
    for (let i = 1; i < ticks.length; i++) if (ticks[i - 1].conn || ticks[i].conn) for (const m of tickLimit(ticks[i - 1], ticks[i])) bad.push(`"${ticks[i].label}" ${m}`);
    rep.check('BTB-d', 'Build stands after 600 s of the trip feed: the string stays within the S7-06 limits on every tick', ok && ticks.length > 30 && bad.length === 0,
      bad.slice(0, 3).join(' | ') || `accepted ${ok}, ${ticks.length} ticks, refusal ${rig.refusal}`);
  }
}

/* ---------------- part 3: interrupting the hand-over ---------------- */
/**
 * Seeded Live hand-backs that need hand-over steps. At every step of the hand-over a second request
 * lands: another mode, Live, a second press of the same mode, or Reset; sometimes a third request
 * follows a few ticks later. On every tick the string is held and moves within the limit; the last
 * request wins (the mode that runs, or is refused, is the last one asked for); no built-in program
 * starts with the string in the elevator or free with its top off the stump. Leaving Live does not
 * move the block more than one tick allows (detach keeps q above the string top plus the saver sub).
 */
function part3() {
  const fails = { held: [], last: [], start: [], jump: [] };
  const rand = rng(31337);
  let cases = 0;
  const offStump = (s) => s.stringInElevator || (!s.connected && Math.abs(s.stringTopY - 9.15) > 1e-6);
  const n = QUICK ? 6 : 16;
  for (let i = 0; i < n; i++) {
    const secs = Math.round(20 + rand() * 880);
    const program = i % 2 ? 'cycle' : 'trip';
    const first = MODES[Math.floor(rand() * MODES.length)];
    // count the hand-over steps once
    const probe = liveFor(secs, program, 7);
    const before = plain(probe.rig.state);
    probe.rig.leaveLive();
    for (const m of tickLimit(before, plain(probe.rig.state))) fails.jump.push(`${program} ${secs}s leaving Live: ${m}`);
    probe.rig.setMode(first);
    if (!(probe.rig.busy && probe.rig.pending === first)) continue;
    let steps = 0;
    for (let t = 0; t < 120 && probe.rig.pending === first; t += DT) { const k = probe.rig.seq.stepIndex; probe.rig.update(DT, 0); if (probe.rig.seq.stepIndex !== k) steps++; }
    // every step of the hand-over (a request after it has ended is the ordinary panel route)
    for (let k = 1; k <= steps; k++) {
      for (const second of [...MODES.filter((m) => m !== first), first, 'live', 'reset']) {
        cases++;
        const { rig, now } = liveFor(secs, program, 7);
        const s = rig.state;
        const tag = `${program} ${secs}s ${first} then ${second} at hand-over step ${k}`;
        rig.setMode(first);
        let t = 0;
        while (t < 120 && rig.busy && rig.seq.stepIndex < k) { rig.update(DT, now + t * 1000); t += DT; }
        let last = second;
        if (second === 'reset') rig.reset(); else rig.setMode(second);
        const third = rand() < 0.3 ? MODES[Math.floor(rand() * MODES.length)] : null;
        let p = plain(s);
        let startedClean = true;
        // a built-in program (not Live, not the hand-over) never starts with the string in the elevator or
        // free in the slips with its top off the stump: no exemption
        const startMode = rig.startMode.bind(rig);
        rig.startMode = (m) => {
          const off = offStump(s);
          const ok = startMode(m);
          if (ok && m !== 'live' && m !== 'idle' && off) startedClean = false;
          return ok;
        };
        for (let j = 0; j < 30 * 200 && (rig.busy || rig.pending); j++) {
          if (third && j === 3) { last = third; rig.setMode(third); }
          rig.update(DT, now + (t + j * DT) * 1000);
          const r = plain(s);
          if (!held(r)) { fails.held.push(`${tag}: "${s.label}" string not held`); break; }
          for (const m of tickLimit(p, r)) fails.jump.push(`${tag}: "${s.label}" ${m}`);
          p = r;
          // the hand-over has ended and the last request has started, or been refused: stop measuring
          if (j > 3 && !rig.pending && (rig.mode !== 'idle' || !rig.busy)) break;
        }
        if (!startedClean) fails.start.push(`${tag}: a program step began with the string in the elevator or off the stump`);
        if (last === 'reset') { if (rig.mode !== 'idle' || rig.pending) fails.last.push(`${tag}: after Reset, mode ${rig.mode} pending ${rig.pending}`); continue; }
        const won = rig.mode === last || (rig.refusal && rig.mode === 'idle' && !rig.pending);
        if (!won || rig.pending) fails.last.push(`${tag}${third ? ` then ${third}` : ''}: mode ${rig.mode}, pending ${rig.pending}, refusal ${rig.refusal}`);
        if (rig.mode !== 'live' && rig.mode !== 'idle' && offStump(s) && !rig.busy) fails.start.push(`${tag}: ${rig.mode} with the string off the stump`);
      }
    }
  }
  const cut = (a) => (a.length ? `${a.length} failures: ${a.slice(0, 3).join(' | ')}` : '');
  const sum = `${cases} interrupted hand-overs`;
  rep.check('LIVE-4', 'interrupted hand-over: the string is held and within the limit on every tick', fails.held.length + fails.jump.length === 0, cut([...fails.held, ...fails.jump]) || sum);
  rep.check('LIVE-5', 'interrupted hand-over: the last request wins (mode, Live, same mode again or Reset)', fails.last.length === 0, cut(fails.last) || sum);
  rep.check('LIVE-6', 'interrupted hand-over: no program starts with the string in the elevator or off the stump', fails.start.length === 0, cut(fails.start) || sum);
}

if (PART === '1' || PART === 'all') part1();
if (PART === '2' || PART === 'all') part2();
if (PART === '3' || PART === 'all') part3();
const failed = rep.print();
process.exit(failed ? 1 : 0);
