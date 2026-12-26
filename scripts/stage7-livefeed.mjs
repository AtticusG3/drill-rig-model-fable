// Stage 7 part A: the bit never goes below the hole in Live, whatever the feed sends, leaves out or
// stops sending. No browser needed. Each case drives Live through the real TelemetryValidator and
// LiveDriver with a seeded hand-made feed: bitDepth and holeDepth each present, missing, starting or
// stopping part way; slips reported, inferred from hookload or unknown; joining at many block heights
// with the slips set, open or unknown; lowering onto bottom at 0.1 to 5 m/s; drilling; connections
// (a stand from the setback, or pipe added with no stand seen); stands pulled and racked back; the
// string in the elevator; the feed going stale or lost and coming back at random moments, mid-move
// included; bit depth noisy, jumping or deeper than the hole; hole depth rising, falling or jumping.
// Cases start from reset, after drilling, part way through a trip, with a full setback or an empty one.
// Live is then left through the panel route and every mode is requested twice.
// On every tick, Live included:
//   LF-1  S7-01 depth rules: bitDepth is stringLength less the stick-up, the bit is never more than
//         0.001 m below the hole, holeDepth changes only while drilling with flow and rotation
//   LF-2  the string is held by the slips, the elevator or the top drive
//   LF-3  the bit does not move while the string is held in the slips, including when a stand is
//         added, a stand is racked back or the elevator latches; in Live with no fresh bit depth
//         sample the bit moves no further than the block on any tick
//   LF-4  a stale or lost link holds the block and the bit; when samples return the block moves no
//         faster than the driver's block limit
//   LF-7  in Live, a string on the hook with no fresh bit depth sample keeps its length (a block that
//         would push the bit through bottom is stopped, not the string shortened), and a feed block
//         held off because the bit is on bottom is flagged; while drilling with no depth channels the
//         block follows the feed (the hole follows the bit)
// Outside Live:
//   LF-5  the string on the hook moves within the S7-06 limit times the shown factor, an empty top
//         drive within the empty elevator limit, and a string in the slips does not move
//   LF-6  each request starts, or is refused naming a mode that starts from that state
// A situation counts only for cases that reached it; the summary gives the count for each.
//   node scripts/stage7-livefeed.mjs [--cases N] [--seed S]
import { makeRig, snap, fmt, Report, DT, L, DepthRules } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';

const argv = process.argv;
const arg = (k, d) => (argv.includes(k) ? Number(argv[argv.indexOf(k) + 1]) : d);
const SEED = arg('--seed', 20261226);
const CASES = arg('--cases', 40);
const rep = new Report('Live feed bit-in-hole sweep');

/* ---------------- expected values, held in the test ---------------- */
const FLOOR = 8.45;          // rotary table height; the feed's block height is measured from it
const STUMP = 9.15;
const SAVER = 0.5;
const STAND = 28.5;
const ELEV_GAP = 1.15;
const HOIST_MIN = 9.35;
const HOIST_MAX = 39.8;
const SHOE = 800;
const OPEN = 0.3;
const CASED = 0.6;
const EMPTY_SCREEN = 1.0 * 3;
const BLOCK_V = 5;           // m/s, the driver's block speed limit in Live
const TOL = 1.02;
const MODES = ['idle', 'drilling', 'hoisting', 'tripIn', 'pipe'];
const NAMES = { 'Trip in': 'tripIn', 'Trip out': 'hoisting', Drilling: 'drilling', 'Build stands': 'pipe', Idle: 'idle', 'Live telemetry': 'live' };
const namedModes = (text) => Object.entries(NAMES).filter(([n]) => new RegExp(`\\b${n}\\b`, 'i').test(text)).map(([, id]) => id);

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
const shownFactor = (s) => { const row = L.activities[s.activity]; return !row || row.basis === 'real' ? 1 : s.timeFactor; };
const pick = (r, a) => a[Math.floor(r() * a.length)];

/* ---------------- start states ---------------- */
let fullSetbackState = null;
function fullSetback() {
  if (fullSetbackState) return fullSetbackState;
  const rig = makeRig();
  rig.setMode('hoisting');
  for (let t = 0; t < 4000 && rig.busy; t += DT) rig.update(DT, t * 1000);
  fullSetbackState = structuredClone({ ...rig.state, stand: null, single: null, build: null });
  return fullSetbackState;
}

/* ---------------- failures and coverage ---------------- */
const fails = { depth: [], held: [], slips: [], link: [], speed: [], modes: [], bottom: [] };
const push = (k, m) => { if (fails[k].length < 40) fails[k].push(m); };
const reached = {};
const reach = (c, k) => c.reached.add(k);
let ticks = 0;
let requests = 0;
let refusals = 0;

/** Per-tick checks; `c` is the case record (reached situations, tag). */
let simClock = 0;
const simNow = () => simClock;
function tracker(c) {
  const depth = new DepthRules();
  let p = null;
  let pLink = null;
  let t = 0;
  let drillFor = 0;
  return (rig) => {
    t += DT;
    ticks++;
    const r = snap(rig, t);
    const s = rig.state;
    r.f = shownFactor(s);
    r.empty = !s.stand && !s.single && !s.build;
    const link = r.mode === 'live' && rig.live.snap ? rig.live.snap.link : null;
    depth.tick(r);
    if (depth.fails.length) { push('depth', `${c.tag}: ${depth.fails[0]}`); depth.fails.length = 0; }
    if (!(r.conn || r.slips >= 0.999 || (r.inElev && r.elev >= 0.999))) push('held', `${c.tag}: t ${fmt(t, 2)} "${r.label}" string not held`);
    if (p) {
      const dq = Math.abs(r.q - p.q);
      const dbit = Math.abs(r.bit - p.bit);
      const pInSlips = p.slips >= 0.999 && !p.conn && !p.inElev;
      // the string in the slips cannot move, whatever happens above the floor on this tick
      // on the tick the slips come out (made up, or picked up in the elevator) the bit may move only with
      // the block, unless a fresh bit depth channel sets it
      const ls = r.mode === 'live' && rig.live.snap;
      const bitFed = ls && ls.link === 'live' && ls.channels.bitDepth.value !== null && ls.channels.bitDepth.quality !== 'stale';
      const allowed = r.slips >= 0.999 ? 0 : bitFed ? Infinity : dq;
      // in Live, with no fresh bit depth sample the bit moves only with the block: a change of string
      // top (joining with the slips set, a latch, a make-up) or a clamp must not move it on its own
      if (r.mode === 'live' && p.mode === 'live' && !bitFed && dbit > dq + 1e-6) {
        push('slips', `${c.tag}: t ${fmt(t, 2)} "${r.label}" bit moved ${fmt(dbit, 4)} m with the block moving ${fmt(dq, 4)} m and no bit depth sample (top ${fmt(p.top)} -> ${fmt(r.top)})`);
      }
      if (r.mode === 'live' && p.mode === 'live' && ls && ls.link === 'live' && !bitFed && p.conn === r.conn && p.inElev === r.inElev && (r.conn || r.inElev) && Math.abs(r.top - p.top - (r.q - p.q)) < 1e-6 && Math.abs(r.len - p.len) > 1e-6) {
        push('bottom', `${c.tag}: t ${fmt(t, 2)} "${r.label}" string length changed ${fmt(r.len - p.len, 4)} m on the hook with no bit depth sample`);
      }
      if (pInSlips && dbit > allowed + 1e-6) {
        push('slips', `${c.tag}: t ${fmt(t, 2)} "${r.label}" bit moved ${fmt(dbit, 4)} m with the string in the slips (top ${fmt(p.top)} -> ${fmt(r.top)})`);
      }
      if (pInSlips && Math.abs(r.top - p.top) > 0.01) {
        if (r.setback < p.setback || r.top > p.top + 1) reach(c, 'pipe added above the slips');
        if (r.racked > p.racked) reach(c, 'stand racked back');
        if (r.inElev) reach(c, 'elevator latched');
      }
      if (r.mode === 'live' && p.mode === 'live') {
        if (link !== 'live' && pLink !== 'live' && pLink && link && (dq > 1e-9 || dbit > 1e-9)) push('link', `${c.tag}: t ${fmt(t, 2)} link ${link}: block moved ${fmt(dq, 4)} m, bit ${fmt(dbit, 4)} m`);
        if (dq > BLOCK_V * DT * TOL + 1e-9) push('link', `${c.tag}: t ${fmt(t, 2)} block moved ${fmt(dq)} m in one tick (link ${link})`);
        if (link === 'live' && (pLink === 'stale' || pLink === 'lost')) { reach(c, `link back after ${pLink}`); if (c.moving) reach(c, 'link back mid-move'); }
        if (link === 'stale' && pLink === 'live' && c.moving) reach(c, 'stale mid-move');
        if (link === 'lost') reach(c, 'link lost');
      }
      if (r.mode !== 'live' && p.mode !== 'live') {
        if (p.conn || p.inElev || r.conn || r.inElev) {
          const v = (Math.max(p.bit, r.bit) > SHOE ? OPEN : CASED) * r.f * DT * TOL;
          if (!(Math.max(dq, dbit) <= v + 1e-9)) push('speed', `${c.tag}: t ${fmt(t, 2)} "${r.label}" string moved ${fmt(Math.max(dq, dbit))} m in one tick (limit ${fmt(v)})`);
        } else {
          if (p.empty && r.empty && dq > EMPTY_SCREEN * DT * TOL + 1e-9) push('speed', `${c.tag}: t ${fmt(t, 2)} "${r.label}" empty top drive moved ${fmt(dq)} m`);
          if (dbit > 1e-6) push('speed', `${c.tag}: t ${fmt(t, 2)} "${r.label}" string in the slips moved ${fmt(dbit)} m`);
        }
      }
    }
    if (r.mode === 'live') {
      if (r.hole - r.bit <= 0.01) reach(c, 'bit on bottom in Live');
      if (r.act === 'liveDrilling' && r.hole > (p ? p.hole : r.hole) + 1e-9) reach(c, 'hole deepened while drilling');
      if (rig.live.flags.has('block.bottom')) reach(c, 'block held at bottom (flagged)');
      if (r.inElev) reach(c, 'string in the elevator');
      const sq = rig.live.snap && rig.live.snap.link === 'live' && rig.live.snap.blockFresh ? rig.live.snap.q : null;
      if (sq !== null && (r.conn || r.inElev) && r.slips < 0.01 && r.hole - r.bit <= 0.001 && sq < r.q - 0.05 && r.act !== 'liveDrilling') {
        reach(c, 'feed block below a bit on bottom');
        if (!rig.live.activeFlags(simNow()).some((f) => f.code === 'block.bottom')) push('bottom', `${c.tag}: t ${fmt(t, 2)} "${r.label}" feed block ${fmt(sq)} below the model's ${fmt(r.q)} with the bit on bottom, not flagged`);
      }
      const chs = rig.live.snap && rig.live.snap.channels;
      drillFor = r.act === 'liveDrilling' ? drillFor + DT : 0;
      // after 2 s of drilling (the block may first catch up from where bottom held it)
      if (sq !== null && drillFor > 2 && chs && chs.bitDepth.value === null && chs.holeDepth.value === null) {
        reach(c, 'drilling with no depth channels');
        if (r.q - sq > 0.3) push('bottom', `${c.tag}: t ${fmt(t, 2)} drilling with no depth channels: block held ${fmt(r.q - sq)} m above the feed`);
      }
      const ls = rig.live.snap;
      if (p && r.act === 'liveDrilling' && r.hole > p.hole + 1e-9 && ls && ls.channels.holeDepth.value === null) reach(c, 'hole followed the bit with no hole depth sent');
    }
    p = r;
    pLink = link;
  };
}

/* ---------------- the hand-made feed ---------------- */
/**
 * One case: a seeded plan of phases. The feed's own picture (block, bit, hole) is moved by the phases
 * and reported through the channel modes, which may leave depth out, start or stop it, or corrupt it.
 */
// fixed cases first: the two reported faults, then a lowering onto bottom at each speed with the feed
// stopping there, all depth channels present
const FIXED = [
  { start: 'reset', bitMode: 'off', holeMode: 'off', bitFault: 'none', holeFault: 'none', slipsMode: 'reported', joinSlips: 'set', joinQ: 20, phases: ['quiet', 'drill', 'lower'] },
  { start: 'reset', bitMode: 'off', holeMode: 'on', bitFault: 'none', holeFault: 'none', slipsMode: 'reported', joinSlips: 'set', joinQ: 20, phases: ['drill', 'lower', 'rack'] },
  ...[0.1, 0.5, 1.5, 3, 5].map((v) => ({ start: 'reset', bitMode: 'on', holeMode: 'on', bitFault: 'none', holeFault: 'none', slipsMode: 'reported', joinSlips: 'open', joinQ: 20, lowerV: v, overshoot: 0, phases: ['lowerQuiet', 'lowerQuiet'] })),
  { start: 'reset', bitMode: 'off', holeMode: 'off', bitFault: 'none', holeFault: 'none', slipsMode: 'reported', joinSlips: 'open', joinQ: 20, lowerV: 1, overshoot: 1, phases: ['elevatorOff', 'elevatorPumps', 'drill', 'lower', 'elevatorOff'] },
  { start: 'afterDrilling', bitMode: 'on', holeMode: 'on', bitFault: 'none', holeFault: 'none', slipsMode: 'reported', joinSlips: 'open', joinQ: 30, phases: ['rack', 'elevator', 'lower'] },
];
const FIXED_N = FIXED.length;
const CHAN = ['on', 'off', 'late', 'stops', 'gap'];

function planCase(i) {
  const r = rng(SEED * 1000 + i);
  const chan = () => pick(r, ['on', 'on', 'off', 'late', 'stops']);
  const c = {
    i,
    start: pick(r, ['reset', 'afterDrilling', 'midTrip', 'fullSetback', 'emptySetback']),
    bitMode: chan(),
    holeMode: chan(),
    bitFault: pick(r, ['none', 'none', 'noise', 'jump', 'deeper']),
    holeFault: pick(r, ['none', 'none', 'rising', 'falling', 'jump']),
    slipsMode: pick(r, ['reported', 'reported', 'hookload', 'unknown']),
    joinSlips: pick(r, ['set', 'open', 'unknown']),
    joinQ: HOIST_MIN + r() * (HOIST_MAX - HOIST_MIN),
    lowerV: pick(r, [0.1, 0.5, 1.5, 3, 5, 0.1 + r() * 4.9]),
    overshoot: r() * 3,
    phases: [],
    seed: Math.floor(r() * 2 ** 31),
    reached: new Set(),
  };
  const all = ['elevatorOff', 'elevatorPumps', 'lower', 'lowerQuiet', 'drill', 'connection', 'connectionNoStand', 'rack', 'elevator', 'quiet', 'lower', 'lowerQuiet', 'drill'];
  const n = 3 + Math.floor(r() * 4);
  for (let k = 0; k < n; k++) c.phases.push(pick(r, all));
  // every pairing of the two depth channels' modes (on, off, late, stops, on then off and back)
  if (i >= FIXED_N) { const k = (i - FIXED_N) % 25; c.bitMode = CHAN[k % 5]; c.holeMode = CHAN[Math.floor(k / 5)]; }
  Object.assign(c, FIXED[i] || {});
  c.tag = `case ${i} (${c.start}, bit ${c.bitMode}/${c.bitFault}, hole ${c.holeMode}/${c.holeFault}, slips ${c.slipsMode}, join ${c.joinSlips} at ${fmt(c.joinQ, 1)}, ${c.phases.join(' ')})`;
  return c;
}

function runCase(c, mode) {
  c.reached = new Set();
  const r = rng(c.seed);
  const rig = makeRig();
  const tick = tracker(c);
  let simT = 0;
  const step = () => { simT += DT; simClock = simT * 1000; rig.update(DT, simT * 1000); tick(rig); };
  if (c.start === 'emptySetback') rig.state.setback.fill(false);
  if (c.start === 'fullSetback') rig.loadState(fullSetback());
  if (c.start === 'afterDrilling') {
    rig.setMode('drilling');
    const until = 200 + r() * 400;
    for (let t = 0; t < until; t += DT) step();
    rig.setMode('idle');
    for (let t = 0; t < 900 && (rig.busy || rig.pending); t += DT) step();
  }
  if (c.start === 'midTrip') {
    rig.setMode('hoisting');
    const until = 60 + r() * 600;
    for (let t = 0; t < until && rig.busy; t += DT) step();
  }
  const v = new TelemetryValidator();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  for (let t = 0; t < 900 && rig.mode !== 'live'; t += DT) step();
  if (rig.mode !== 'live') { push('modes', `${c.tag}: Live did not start`); return; }
  const s = rig.state;
  step();          // one tick before the first message, so the join itself is compared with the state before it
  // the feed's own picture, starting from the model's
  const F = { q: c.joinQ, bit: s.bitDepth, hole: s.holeDepth, slips: c.joinSlips === 'set', rpm: 0, flow: 0, wob: 0 };
  if (c.joinSlips === 'set') { reach(c, 'joined with slips set'); } else if (c.joinSlips === 'open') reach(c, 'joined with slips open'); else reach(c, 'joined with slips unknown');
  const T0 = simT;
  const lateAt = 5 + r() * 60;
  const stopAt = 5 + r() * 60;
  let next = simT * 1000;
  let quietUntil = -1;
  let first = true;
  let jumpAt = 10 + r() * 50;
  const chanOn = (m, t) => m === 'on' || (m === 'late' && t > lateAt) || (m === 'stops' && t < stopAt) || (m === 'gap' && (t < stopAt || t > stopAt + 20));
  const msg = () => {
    const t = simT - T0;
    const m = { blockHeight: +(F.q - FLOOR).toFixed(3), rpm: F.rpm, flow: F.flow, spp: F.flow > 0 ? 17000 : 0, wob: F.wob };
    const slipsKnown = c.slipsMode === 'reported' && !(first && c.joinSlips === 'unknown');
    if (slipsKnown) m.slips = F.slips;
    if (c.slipsMode !== 'unknown' && !(first && c.joinSlips === 'unknown')) m.hookload = F.slips ? 250 : 490;
    if (chanOn(c.bitMode, t)) {
      let b = F.bit;
      if (c.bitFault === 'noise') b += (r() - 0.5) * 0.6;
      if (c.bitFault === 'deeper') b = Math.max(b, F.hole + 0.2 + r() * 2);
      if (c.bitFault === 'jump' && t > jumpAt && t < jumpAt + 3) b += 6;
      m.bitDepth = +b.toFixed(3);
    }
    if (chanOn(c.holeMode, t)) {
      let h = F.hole;
      if (c.holeFault === 'rising') h += t * 0.05;
      if (c.holeFault === 'falling') h -= t * 0.05;
      if (c.holeFault === 'jump' && t > jumpAt && t < jumpAt + 3) h += 20;
      m.holeDepth = +h.toFixed(3);
    }
    first = false;
    return m;
  };
  // send the feed's picture every 200 ms for `secs`, moving it with fn(dt) each tick; random gaps
  const run = (secs, fn = null, moving = false) => {
    for (let k = 0; k < Math.round(secs / DT); k++) {
      if (fn) fn(DT);
      c.moving = moving;
      const now = simT * 1000 + DT * 1000;
      if (now >= next) {
        next += 200;
        if (quietUntil < now && r() < 0.004) quietUntil = now + 1000 + r() * 14000;   // a gap of 1 to 15 s
        if (now > quietUntil) {
          const m = msg();
          m.ts = 1.7e12 + Math.round(now);
          v.ingest(JSON.stringify(m), now);
        }
      }
      step();
    }
  };
  const moveQ = (goal, speed) => (dt) => { const d = Math.sign(goal - F.q) * Math.min(Math.abs(goal - F.q), speed * dt); F.q += d; return d; };
  // block and string together (string on the hook)
  const hookMove = (goal, speed) => { const mv = moveQ(goal, speed); return (dt) => { F.bit -= mv(dt); }; };
  run(2);
  if (c.joinSlips === 'set' && c.joinQ > STUMP + SAVER + 1) { F.q = Math.max(F.q, HOIST_MIN); }
  for (const ph of c.phases) {
    if (ph === 'lower' || ph === 'lowerQuiet') {
      // slips out, lower onto bottom at the case speed and past it by the overshoot
      F.slips = false; F.rpm = 0; F.flow = 0; F.wob = 0;
      run(2);
      const goal = Math.max(HOIST_MIN, F.q - Math.max(0, F.hole - F.bit) - c.overshoot);
      const mv = hookMove(goal, c.lowerV);
      let stopped = false;
      // lowerQuiet: the feed stops as the bit reaches bottom, mid-move as far as the model knows
      run(Math.abs(F.q - goal) / c.lowerV + 1, (dt) => {
        mv(dt);
        if (ph === 'lowerQuiet' && !stopped && F.bit >= F.hole - 1e-6) { stopped = true; quietUntil = simT * 1000 + 4000 + r() * 10000; reach(c, 'feed stopped at bottom'); }
      }, true);
      F.bit = Math.min(F.bit, F.hole + c.overshoot);
      // the feed stops as the bit reaches bottom: the model must not carry the block on through it
      if (ph === 'lowerQuiet') run(15);
      if (s.holeDepth - s.bitDepth <= 0.01) reach(c, `on bottom at ${c.lowerV <= 0.5 ? '0.1-0.5' : c.lowerV <= 2 ? '0.5-2' : '2-5'} m/s`);
      run(1 + r() * 4);
    } else if (ph === 'drill') {
      F.slips = false;
      run(1);
      F.rpm = 120; F.flow = 2300;
      run(2);
      const off = Math.max(0, F.hole - F.bit);
      run(off / 1 + 1, hookMove(Math.max(HOIST_MIN, F.q - off), 1), true);
      F.wob = 60;
      run(10 + r() * 20, (dt) => { if (F.q > HOIST_MIN + 0.1) { const d = 0.05 * dt; F.q -= d; F.bit += d; F.hole = Math.max(F.hole, F.bit); } }, true);
      F.wob = 0; F.rpm = 0; F.flow = 0;
      run(3, hookMove(F.q + 0.5, 0.5), true);
    } else if (ph === 'connection' || ph === 'connectionNoStand') {
      // slips set at connection height, break out, fetch a stand (or come down with pipe added), slips out
      F.slips = false; F.rpm = 0; F.flow = 0; F.wob = 0;
      run(Math.abs(F.q - (STUMP + SAVER)) / 1.5 + 1, hookMove(STUMP + SAVER, 1.5), true);
      F.slips = true;
      run(3);
      if (ph === 'connection') {
        run(25, moveQ(HOIST_MAX - 0.05, 2), true);
        run(2);
        run(20, moveQ(STUMP + STAND + SAVER, 1.5), true);
      } else {
        run(20, moveQ(STUMP + STAND + SAVER, 2), true);
      }
      run(2);
      F.slips = false;
      run(3);
    } else if (ph === 'rack') {
      // pull a stand, slips set, break out and rack it back, then back down for the next
      F.slips = false; F.rpm = 0; F.flow = 0; F.wob = 0;
      run(Math.abs(F.q - (STUMP + SAVER)) / 1.5 + 1, hookMove(STUMP + SAVER, 1.5), true);
      run(25, hookMove(STUMP + SAVER + STAND, 1.5), true);
      F.slips = true;
      run(3);
      run(2, moveQ(F.q + 0.8, 1), true);
      run(25, moveQ(STUMP + SAVER + 0.4, 2), true);
      run(2);
    } else if (ph === 'elevatorOff' || ph === 'elevatorPumps') {
      // the elevator latches with the block up to 0.3 m off the nominal gap; then (elevatorPumps) the
      // pumps come on, so the string must be made up to the top drive
      F.slips = false;
      run(Math.abs(F.q - (STUMP + SAVER)) / 1.5 + 1, hookMove(STUMP + SAVER, 1.5), true);
      F.slips = true;
      run(3);
      run(4, moveQ(STUMP + SAVER + 0.8, 1), true);
      run(4, moveQ(STUMP + SAVER + ELEV_GAP + (r() - 0.5) * 0.6, 0.5), true);
      F.slips = false;
      run(3);
      if (ph === 'elevatorPumps') { F.flow = 2300; run(3); F.flow = 0; }
      run(6, hookMove(F.q + 5, 1), true);
    } else if (ph === 'elevator') {
      // from the slips at the stump: elevator gap above made up, slips out, pull on elevators
      F.slips = false;
      run(Math.abs(F.q - (STUMP + SAVER)) / 1.5 + 1, hookMove(STUMP + SAVER, 1.5), true);
      F.slips = true;
      run(3);
      run(4, moveQ(STUMP + SAVER + 0.8, 1), true);
      run(4, moveQ(STUMP + SAVER + ELEV_GAP, 0.5), true);
      F.slips = false;
      run(3);
      run(10, hookMove(F.q + 8, 1), true);
    } else if (ph === 'quiet') {
      quietUntil = simT * 1000 + 2000 + r() * 12000;
      run(16);
    }
  }
  run(4);
  c.liveEnd = { bit: s.bitDepth, hole: s.holeDepth };
  // leave Live through the panel route: request the mode, run it, ask again
  for (let k = 0; k < 2; k++) {
    requests++;
    rig.setMode(mode);
    let started = false;
    for (let t = 0; t < 600 && (rig.busy || rig.pending); t += DT) {
      step();
      if (!rig.pending && rig.mode === mode) started = true;
      if (started && t > 30) break;
    }
    if (rig.refusal) {
      refusals++;
      const named = namedModes(rig.refusal).filter((m) => m !== mode);
      const plain = structuredClone({ ...rig.state, stand: null, single: null, build: null });
      if (!named.length || !named.some((m) => startsFrom(plain, m))) push('modes', `${c.tag} -> ${mode}: refused "${rig.refusal}"; ${named.length ? `${named.join('/')} does not start` : 'no mode named'}`);
    } else if (rig.pending) push('modes', `${c.tag} -> ${mode}: still pending after 600 s`);
    else if (!started && mode !== 'idle' && rig.mode !== mode && !rig.state.halt) push('modes', `${c.tag} -> ${mode}: neither started nor refused`);
    if (rig.busy) { rig.setMode('idle'); for (let t = 0; t < 600 && rig.busy; t += DT) step(); }
  }
  reach(c, 'left Live and requested a mode twice');
}

function startsFrom(plain, m) {
  const rig = makeRig();
  rig.live = new LiveDriver(new TelemetryValidator());
  rig.loadState(plain);
  rig.setMode(m);
  for (let t = 0; t < 900 && rig.pending === m && !rig.refusal; t += DT) rig.update(DT, t * 1000);
  return !rig.refusal && rig.mode === m && !rig.pending;
}

/* ---------------- the sweep ---------------- */
for (let i = 0; i < CASES; i++) {
  const c = planCase(i);
  const seen = new Set();
  for (const mode of MODES) { runCase(c, mode); for (const k of c.reached) seen.add(k); }
  const keys = [...seen, `start: ${c.start}`, `bitDepth ${c.bitMode}`, `holeDepth ${c.holeMode}`, `bit fault ${c.bitFault}`, `hole fault ${c.holeFault}`, `slips ${c.slipsMode}`];
  if (c.bitMode === 'off' && c.holeMode === 'off') keys.push('no depth channels');
  for (const k of keys) reached[k] = (reached[k] || 0) + 1;
}

const cut = (a) => (a.length ? `${a.length} failures: ${a.slice(0, 3).join(' | ')}` : '');
const sum = `seed ${SEED}, ${CASES} feeds x ${MODES.length} modes, ${requests} requests, ${refusals} refusals, ${ticks} ticks`;
rep.check('LF-1', 'S7-01 depth rules and the bit never below the hole on every tick, Live included', !fails.depth.length, cut(fails.depth) || sum);
rep.check('LF-2', 'string held by slips, elevator or top drive on every tick', !fails.held.length, cut(fails.held) || sum);
rep.check('LF-3', 'the bit does not move while the string is in the slips (stand added, racked or latched)', !fails.slips.length, cut(fails.slips) || sum);
rep.check('LF-4', 'a stale or lost link holds block and bit, and the block does not jump when samples return', !fails.link.length, cut(fails.link) || sum);
rep.check('LF-7', 'string length kept on the hook without a bit sample, a block held off bottom flagged, drilling with no depth channels follows the feed', !fails.bottom.length, cut(fails.bottom) || sum);
rep.check('LF-5', 'outside Live the string and the empty top drive move within their limits', !fails.speed.length, cut(fails.speed) || sum);
rep.check('LF-6', 'every request after Live starts, or is refused naming a mode that starts', !fails.modes.length, cut(fails.modes) || sum);
console.log(`\n      coverage (cases out of ${CASES} that reached each situation):`);
for (const k of Object.keys(reached).sort()) console.log(`        ${String(reached[k]).padStart(4)}  ${k}`);
const failed = rep.print();
process.exit(failed ? 1 : 0);
