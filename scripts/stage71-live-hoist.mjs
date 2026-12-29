// Stage 7.1 Live hoist path (contract stage-71, inputs.decisions: "The elevator seat, stickup and
// hoist path stay as in part A"; inputs.handlerTurn lets the links wait, not the block).
//
// Runs Live drilling and Live tripping from the RigFeed simulator, seed 7, exactly as
// scripts/lib/stage71-runs.mjs does, and compares the block height s.q on every tick with main's,
// recorded in scripts/data/live-hoist-main.json. It fails on any tick that differs by more than
// 1e-6 m (the recording rounds to the micrometre), on a different tick count, or if a run does not
// reach its end state.
//
//   node scripts/stage71-live-hoist.mjs            check against the recording
//   node scripts/stage71-live-hoist.mjs --record   write the recording (run it on main, be17ff7)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeRig, DT } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const DATA = fileURLToPath(new URL('./data/live-hoist-main.json', import.meta.url));
const TOL = 1e-6;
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

// recorded as whole micrometres, each tick as its change from the tick before
const encode = (q) => q.map((x, i) => Math.round(x * 1e6) - (i ? Math.round(q[i - 1] * 1e6) : 0));
const decode = (d) => { let a = 0; return d.map((x) => (a += x) / 1e6); };

if (process.argv.includes('--record')) {
  const out = { note: 'Block height s.q in micrometres, as the change from the tick before, on every tick of Live drilling and Live trip (RigFeed seed 7), recorded on main (be17ff7) by scripts/stage71-live-hoist.mjs --record.' };
  for (const [program, , stop] of RUNS) out[program] = encode(drive(program, stop).q);
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(DATA, JSON.stringify(out));
  console.log('recorded', Object.fromEntries(RUNS.map(([p]) => [p, out[p].length])));
  process.exit(0);
}

const ref = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let failed = 0;
for (const [program, name, stop] of RUNS) {
  const r = drive(program, stop), main = decode(ref[program]);
  let worst = 0, at = -1, differ = 0;
  const n = Math.min(r.q.length, main.length);
  for (let i = 0; i < n; i++) {
    const d = Math.abs(Math.round(r.q[i] * 1e6) / 1e6 - main[i]);
    if (!(d <= TOL)) { differ++; if (!(d <= worst)) { worst = d; at = i; } }
  }
  const sameLength = r.q.length === main.length;
  const ok = r.ended && sameLength && differ === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${r.q.length} ticks (main ${main.length}), end state ${r.ended ? 'reached' : 'NOT reached'} (feed connections ${r.feed.connections}, racked ${r.feed.standsRacked}); block height differs from main on ${differ} ticks, largest ${worst.toFixed(6)} m${at >= 0 ? ` at tick ${at}` : ''} (limit ${TOL} m)`);
}
console.log(`\n${RUNS.length - failed}/${RUNS.length} Live hoist path checks passed`);
process.exit(failed ? 1 : 0);
