// Stage 7.1 Live: a stand picked up from the setback is not lifted off it, or pushed into it, until
// the elevator doors are closed on it (fix round 2, code review N2).
//
// Live trip from the RigFeed simulator, seed 7. At the first pick-up the feed is changed, one case at
// a time, the way the round 2 code review probed it: the reported block 3 m higher, 0.2 m lower or
// 5 m lower; the feed stopped; or the mode changed to Drilling. The plain feed is run as well.
// On every tick of every case:
//   - a stand that the elevator carries (attach 'elevator') is latched with the doors at least
//     0.999 closed (the B1-02 threshold);
//   - a stand that is not yet held stands still where it was taken: its pin on the setback deck and
//     its top where the take put it, both within 1e-6 m.
// Each case must reach its end: a stand taken and the case applied, and then either the stand held
// with the doors shut, or put back in its slot with nothing latched, or (mode case) Live left.
//
//   node scripts/stage71-live-unlatched.mjs
import { makeRig, DT, fmt, L } from './lib/stage7-harness.mjs';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const CLOSED = 0.999, TOL = 1e-6;
const CASES = [
  ['plain feed', null],
  ['block 3 m higher', { shift: 3 }],
  ['block 0.2 m lower', { shift: -0.2 }],
  ['block 5 m lower', { shift: -5 }],
  ['feed stopped', { stop: true }],
  ['mode changed to Drilling', { mode: 'drilling' }],
];

function runCase(name, c) {
  const feed = new RigFeed({ program: 'trip', seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  const r = { name, ticks: 0, unheld: 0, carried: 0, fails: [], worstPin: 0, worstTop: 0, end: '' };
  const fail = (m) => { if (r.fails.length < 6) r.fails.push(m); };
  let now = 0, next = 0, applied = false, take = null, after = 0, slot = -1;
  for (let n = 0; n < 1500 * 30 && after < 15 * 30; n++) {
    feed.step(DT); now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      if (!(applied && c && c.stop)) {
        if (applied && c && c.shift) m.blockHeight = +(m.blockHeight + c.shift).toFixed(3);
        m.ts = 1.7e12 + Math.round(now);
        v.ingest(JSON.stringify(m), now);
      }
    }
    rig.update(DT, now);
    r.ticks++;
    const s = rig.state, st = rig.live && rig.live.stand, t = s.stand;
    if (t && t.attach === 'elevator') {
      r.carried++;
      if (!(s.elevator >= CLOSED) || !t.latched) fail(`stand carried by the elevator with the doors ${fmt(s.elevator, 3)} closed, latched ${t.latched} at tick ${n}`);
    }
    if (st && !st.held && t) {
      r.unheld++;
      if (!take) { take = { top: t.top.clone(), axis: t.axis.clone() }; slot = st.slot; }
      const pinY = t.top.y + t.axis.y * t.len;
      const dPin = Math.abs(pinY - L.setbackY), dTop = t.top.distanceTo(take.top) + t.axis.distanceTo(take.axis);
      if (!(dPin <= r.worstPin)) r.worstPin = Number.isFinite(dPin) ? dPin : Infinity;
      if (!(dTop <= r.worstTop)) r.worstTop = Number.isFinite(dTop) ? dTop : Infinity;
      if (!(dPin <= TOL)) fail(`stand not yet held has its pin ${fmt(pinY - L.setbackY, 4)} m off the setback deck at tick ${n}, doors ${fmt(s.elevator, 3)}`);
      if (!(dTop <= TOL)) fail(`stand not yet held moved ${fmt(dTop, 4)} m from where it was taken at tick ${n}, doors ${fmt(s.elevator, 3)}`);
      if (!applied && c) { applied = true; if (c.mode) rig.setMode(c.mode); }
      if (!c) applied = true;
    }
    if (!st) take = null;
    if (applied) after++;
    if (c && c.mode && applied && rig.mode !== 'live') { after = Math.max(after, 15 * 30 - 30); }
  }
  const s = rig.state, st = rig.live && rig.live.stand;
  const latched = ['stand', 'single', 'build'].filter((k) => s[k] && s[k].latched && s[k].attach === 'elevator');
  if (!applied) r.end = 'no stand was picked up: NOT reached';
  else if (c && c.mode) r.end = rig.mode !== 'live' ? `left Live for ${rig.mode}; slot ${slot} ${s.setback[slot] ? 'full' : 'empty'}` : 'still in Live: NOT reached';
  else if (st && st.held) r.end = `stand from slot ${slot} held, doors ${fmt(s.elevator, 3)}`;
  else if (!st && s.setback[slot] && !latched.length) r.end = `stand back in slot ${slot}, nothing latched`;
  else if (!st && !s.stand) r.end = `stand taken from slot ${slot} into the string or racked`;
  else r.end = `stand from slot ${slot} still not held after 15 s: NOT reached`;
  r.ok = !r.fails.length && !/NOT reached/.test(r.end) && r.unheld > 0;
  return r;
}

let failed = 0;
for (const [name, c] of CASES) {
  const r = runCase(name, c);
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  Live trip, ${name}: ${r.ticks} ticks, ${r.unheld} with a stand not yet held, ${r.carried} with a stand carried; pin off the deck at most ${fmt(r.worstPin, 6)} m, top moved at most ${fmt(r.worstTop, 6)} m (limit ${TOL}); end: ${r.end}`);
  for (const f of r.fails) console.log(`      ${f}`);
}
console.log(`\n${CASES.length - failed}/${CASES.length} Live unlatched stand checks passed`);
process.exit(failed ? 1 : 0);
