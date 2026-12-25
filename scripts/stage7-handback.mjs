// Stage 7 part A: leaving Live and getting back to bottom. No browser needed.
// Part 1, leaving Live: hand-backs from the simulated feed (trip and cycle programs) at many Live
// durations, each followed by a request for one mode (seeded). Across the hand-back and any hand-over
// steps that run before the requested mode, q, string top and bit depth never change per tick by more
// than the speed limit for that move, the string is always held by the slips, the elevator or the top
// drive, and once Live is left (mode accepted or refused) the activity, the label and the panel line
// never say Live.
//   node scripts/stage7-handback.mjs [--part 1|2|all] [--quick]
import { makeRig, run, fmt, Report, DT, L } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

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

/** Run Live on the simulated feed for `secs` seconds. */
export function liveFor(secs, program = 'trip', seed = 7) {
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

if (PART === '1' || PART === 'all') part1();
const failed = rep.print();
process.exit(failed ? 1 : 0);
