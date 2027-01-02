// Stage 7.1 Live hoist path (contract stage-71, inputs.decisions: "The elevator seat, stickup and
// hoist path stay as in part A"; inputs.handlerTurn lets the links wait, not the block).
//
// Runs Live drilling and Live tripping from the RigFeed simulator, seed 7, exactly as
// scripts/lib/stage71-runs.mjs does, and compares the micrometre-rounded block height delta
// sequence on every tick against the SHA-256 digest recorded in scripts/data/live-hoist-main.json.
// It fails on any single tick that differs by 1e-6 m or more, on a different tick count, or if a
// run does not reach its end state, and prints checkpoint values when a run diverges.
//
//   node scripts/stage71-live-hoist.mjs            check against the recording
//   node scripts/stage71-live-hoist.mjs --record   write the compact digest and checkpoints
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeRig, DT } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const DATA = fileURLToPath(new URL('./data/live-hoist-main.json', import.meta.url));
const CHECKPOINT_STEP = 500;
const RUNS = [
  ['drilling', 'Live drilling, RigFeed seed 7', (f) => f.state.connections >= 4],
  ['trip', 'Live trip, RigFeed seed 7', (f) => f.state.standsRacked >= 4],
];

function drive(program, stop) {
  const feed = new RigFeed({ program, seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  const q = [];
  let now = 0, next = 0;
  for (let n = 0; n < 1500 * 30; n++) {
    feed.step(DT); now += DT * 1000;
    if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
    rig.update(DT, now);
    if (!Number.isFinite(rig.state.q)) throw new Error(`${program}: block height not finite on tick ${n}`);
    q.push(rig.state.q);
    if (stop(feed)) break;
  }
  return { q, ended: stop(feed), feed: feed.state };
}

// whole-micrometre tick deltas, hashed with SHA-256 for exact 1e-6 m tick-by-tick equivalence
const roundUm = (x) => Math.round(x * 1e6) / 1e6;
const encode = (q) => q.map((x, i) => Math.round(x * 1e6) - (i ? Math.round(q[i - 1] * 1e6) : 0));

function summarize(q) {
  const deltas = encode(q);
  const sha256 = crypto.createHash('sha256').update(deltas.join(',')).digest('hex');
  let minTick = 0, maxTick = 0;
  for (let i = 1; i < q.length; i++) {
    if (q[i] < q[minTick]) minTick = i;
    if (q[i] > q[maxTick]) maxTick = i;
  }
  const samples = [];
  for (let i = 0; i < q.length; i += CHECKPOINT_STEP) samples.push([i, roundUm(q[i])]);
  return {
    ticks: q.length,
    sha256,
    checkpoints: {
      start: { tick: 0, q: roundUm(q[0]) },
      end: { tick: q.length - 1, q: roundUm(q[q.length - 1]) },
      min: { tick: minTick, q: roundUm(q[minTick]) },
      max: { tick: maxTick, q: roundUm(q[maxTick]) },
      samples,
    },
  };
}

function checkpointDiffs(got, main) {
  const lines = [];
  const gc = got.checkpoints, mc = main.checkpoints;
  for (const k of ['start', 'min', 'max', 'end']) {
    const a = gc[k], b = mc[k];
    if (a.tick !== b.tick || a.q !== b.q) {
      lines.push(`  checkpoint ${k}: got tick ${a.tick} (${a.q.toFixed(6)} m), main tick ${b.tick} (${b.q.toFixed(6)} m)`);
    }
  }
  const n = Math.max(gc.samples.length, mc.samples.length);
  let shown = 0;
  for (let i = 0; i < n; i++) {
    const a = gc.samples[i], b = mc.samples[i];
    if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) {
      if (shown++ < 5) {
        lines.push(`  sample @${(a || b)[0]}: got ${a ? a[1].toFixed(6) : 'missing'} m, main ${b ? b[1].toFixed(6) : 'missing'} m`);
      }
    }
  }
  if (shown > 5) lines.push(`  ... and ${shown - 5} more differing checkpoints`);
  if (!lines.length) lines.push('  all 500-tick checkpoints match; divergence is between checkpoints');
  return lines;
}

if (process.argv.includes('--record')) {
  const out = { note: 'SHA-256 digest of micrometre-rounded tick deltas and diagnostic checkpoints for block height s.q on Live drilling and Live trip (RigFeed seed 7), recorded by scripts/stage71-live-hoist.mjs --record.' };
  for (const [program, , stop] of RUNS) out[program] = summarize(drive(program, stop).q);
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(DATA, JSON.stringify(out));
  console.log('recorded', Object.fromEntries(RUNS.map(([p]) => [p, { ticks: out[p].ticks, sha256: out[p].sha256.slice(0, 12) }])));
  process.exit(0);
}

const ref = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let failed = 0;
for (const [program, name, stop] of RUNS) {
  const r = drive(program, stop);
  const got = summarize(r.q);
  const main = ref[program];
  const sameLength = got.ticks === main.ticks;
  const sameHash = got.sha256 === main.sha256;
  const ok = r.ended && sameLength && sameHash;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got.ticks} ticks (main ${main.ticks}), end state ${r.ended ? 'reached' : 'NOT reached'} (feed connections ${r.feed.connections}, racked ${r.feed.standsRacked}); sha256 ${sameHash ? 'matches' : `differs (${got.sha256.slice(0, 12)} vs main ${main.sha256.slice(0, 12)})`}`);
  if (!ok) {
    for (const line of checkpointDiffs(got, main)) console.log(line);
  }
}
console.log(`\n${RUNS.length - failed}/${RUNS.length} Live hoist path checks passed`);
process.exit(failed ? 1 : 0);
