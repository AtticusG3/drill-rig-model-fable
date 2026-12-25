// Time factor check (contract S7-10, S7-11): on every tick of every step in Drilling, Trip out, Trip in
// and Build stands, state.timeFactor must equal the factor measured from the run, within 5%.
//   Timed steps:  the table's real duration over the step's measured on-screen duration.
//   Moving steps: the measured peak speed over the real limit.
//   Real time (Idle, Live, Stopped): 1.
// A step is the run of ticks with one label. The ramp and hold of fillPipe, breakCirculation and slug
// carry the same label, so they are measured as one span. Fails on a mismatch over 5%, a missing or
// non-finite factor, a factor below 1, an activity in the table that no run reached, or a run with no
// readings. Main expected values are held here, not read from the simulator. No browser needed.
import { makeRig, run, fmt, Report, DT, L } from './lib/stage7-harness.mjs';
import { STEP_LABELS } from '../src/sim/stepLabels.js';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';

const rep = new Report('time factor checks');
const TOL = 0.05;

/* ---------------- expected values, held in the test ---------------- */
const SHOE = 800;
const DRILL_FLOW = 2300;                                         // L/min
const LIMIT = { open: 0.30, cased: 0.60, empty: 1.0, rop: 20 / 3600 };  // m/s real
const HELD = { pulling: 4, running: 4, emptyElevator: 3, pumpsUp: 12, pumpsDown: 12 };
const FLOW_CHECK_REAL = 900;                                     // s
const REAL_TIME = new Set(['idle', 'live', 'liveDrilling', 'halt']);

const table = L.activities || {};
const keyOf = new Map(Object.entries(STEP_LABELS).map(([k, e]) => [e.text, k]));

/** Real duration in the table for a timed step, or undefined. Pump rows scale with the flow change. */
function tableReal(act, key, dFlow) {
  const row = table[act] || {};
  const r = typeof row.real === 'object' && row.real !== null ? row.real[key] : row.real;
  if (typeof r !== 'number') return undefined;
  return row.scale === 'flow' ? r * Math.abs(dFlow) / DRILL_FLOW : r;
}

/* ---------------- runs ---------------- */
function record(rig, opts) {
  const out = [];
  run(rig, { ...opts, onTick: (r, g) => { out.push({ ...r, tf: g.state.timeFactor, basis: g.state.timeBasis }); } });
  // a run stopped part way through a step has not measured that step's full duration
  out.cut = rig.busy;
  return out;
}
const runs = [];
{
  const rig = makeRig();
  rig.setMode('drilling');
  runs.push(['Drilling from reset until the setback is empty', record(rig, { maxTime: 4000 })]);
}
let afterOut = null;
{
  const rig = makeRig();
  rig.setMode('hoisting');
  runs.push(['Trip out from reset until the setback is full', record(rig, { maxTime: 3000 })]);
  rig.setMode('tripIn');
  runs.push(['Trip in back to bottom', record(rig, { maxTime: 3000 })]);
  afterOut = rig;
}
{
  const rig = makeRig();
  rig.setMode('hoisting');
  run(rig, { maxTime: 3000, until: (r, g) => { if (r.racked >= 8 && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  rig.setMode('pipe');
  runs.push(['Build stands after a trip out stopped with 8 racked, until the setback is full', record(rig, { maxTime: 3000 })]);
}
{
  // Trip out with the trip tank low: the refill step (the dump is reached by repeated trips, below)
  const rig = makeRig();
  const plain = JSON.parse(JSON.stringify(rig.state));
  plain.tripTankVolume = 0.3;
  rig.loadState(plain);
  rig.setMode('hoisting');
  runs.push(['Trip out from a low trip tank to the first stand racked', record(rig, { maxTime: 900, until: (r) => r.racked >= 2 && r.act === 'slips' })]);
}
if (afterOut) {
  // a second and third trip out and trip in on the same rig: the trip tank dump steps
  for (let c = 2; c <= 3; c++) {
    afterOut.setMode('hoisting');
    runs.push([`Trip out, cycle ${c}`, record(afterOut, { maxTime: 3000 })]);
    afterOut.setMode('tripIn');
    runs.push([`Trip in, cycle ${c}`, record(afterOut, { maxTime: 3000 })]);
  }
}
{
  // a drilled-down stand then Trip out: the short pick-up to slip height
  const rig = makeRig();
  rig.setMode('drilling');
  run(rig, { maxTime: 900, until: (r, g) => r.act === 'drilling' && r.conns >= 1 && r.q <= 9.65 + 0.05 });
  rig.setMode('hoisting');
  runs.push(['Drilling down a stand, then Trip out to the first stand racked', record(rig, { maxTime: 900, until: (r) => r.racked >= 1 && r.act === 'slips' })]);
}
{
  // Live: real time on every tick
  const feed = new RigFeed({ program: 'drilling', seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  const ticks = [];
  let now = 0;
  let next = 0;
  for (let i = 0; i < 30 * 240; i++) {
    feed.step(DT);
    now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    }
    rig.update(DT, now);
    const s = rig.state;
    ticks.cut = false;
    ticks.push({ t: now / 1000, label: s.label, act: s.activity, q: s.q, bit: s.bitDepth, flow: s.flow, tf: s.timeFactor, basis: s.timeBasis });
  }
  runs.push(['Live from the simulated drilling feed', ticks]);
}

/* ---------------- measure every step ---------------- */
function spansOf(ticks) {
  const out = [];
  let cur = null;
  ticks.forEach((r, i) => {
    if (!cur || cur.label !== r.label || cur.act !== r.act) { cur = { label: r.label, act: r.act, i0: i, i1: i }; out.push(cur); } else cur.i1 = i;
  });
  return out;
}
function realLimit(row, r, p) {
  if (row.limit === 'empty') return LIMIT.empty;
  if (row.limit === 'rop') return LIMIT.rop;
  if (row.limit === 'string') return Math.max(r.bit, p.bit) > SHOE ? LIMIT.open : LIMIT.cased;
  return NaN;
}

const reached = new Set();
const fails = [];
const below1 = [];
const held = { pulling: [], running: [], emptyElevator: [], pumpsUp: [], pumpsDown: [] };
const rows = new Map();     // per activity and key: real or limit, on-screen times, factors
let total = 0;
const fail = (name, sp, msg) => { if (fails.length < 400) fails.push(`${name}: "${sp.label.slice(0, 50)}" [${sp.act}] ${msg}`); };

for (const [name, ticks] of runs) {
  if (!ticks.length) { rep.check('S7-10', `${name}: has readings`, false, 'no ticks'); continue; }
  rep.check('S7-10', `${name}: has readings`, ticks.length > 30, `${ticks.length} ticks`);
  const all = spansOf(ticks);
  if (ticks.cut) all.pop();
  for (const sp of all) {
    const tk = ticks.slice(sp.i0, sp.i1 + 1);
    const row = table[sp.act];
    const key = keyOf.get(sp.label) ?? sp.label;
    const dur = tk.length * DT;
    reached.add(sp.act);
    total += tk.length;
    if (!row) { fail(name, sp, 'activity has no table row'); continue; }
    const bad = tk.find((r) => typeof r.tf !== 'number' || !Number.isFinite(r.tf) || r.tf <= 0);
    if (bad) { fail(name, sp, `missing or non-finite factor ${bad.tf}`); continue; }
    const basis = tk[0].basis ?? (REAL_TIME.has(sp.act) ? 'real' : row.limit ? 'speed' : 'time');
    let measured;
    let what;
    if (REAL_TIME.has(sp.act) || basis === 'real') {
      if (!REAL_TIME.has(sp.act)) { fail(name, sp, 'claims real time but is not Idle, Live or Stopped'); continue; }
      measured = 1;
      what = 'real time';
    } else if (basis === 'speed') {
      if (!row.limit) { fail(name, sp, 'claims a speed limit but its row has none'); continue; }
      let peak = 0;
      for (let i = sp.i0; i <= sp.i1; i++) {
        const r = ticks[i];
        const p = ticks[Math.max(0, i - 1)];
        if (i === 0) continue;
        peak = Math.max(peak, Math.abs(r.q - p.q) / DT / realLimit(row, r, p));
      }
      measured = peak;
      what = `peak ${fmt(peak, 2)} x limit`;
    } else {
      const p = ticks[Math.max(0, sp.i0 - 1)];
      const dFlow = tk[tk.length - 1].flow - (sp.i0 > 0 ? p.flow : tk[0].flow);
      const real = tableReal(sp.act, key, dFlow);
      if (!(real > 0)) { fail(name, sp, `timed step with no real duration in the table for key ${key}`); continue; }
      measured = real / dur;
      what = `real ${fmt(real, 1)} s / ${fmt(dur, 2)} s`;
    }
    const worst = tk.reduce((w, r) => Math.max(w, Math.abs(r.tf - measured)), 0);
    if (!(worst <= TOL * measured)) fail(name, sp, `shows ${fmt(tk[0].tf, 2)} (worst off ${fmt(worst, 2)}), measured ${fmt(measured, 2)} (${what})`);
    if (tk.some((r) => r.tf < 1 - 1e-9)) below1.push(`${name}: "${sp.label.slice(0, 40)}" ${fmt(tk[0].tf, 2)}`);
    if (held[sp.act] && (basis === 'speed' || sp.act.startsWith('pumps'))) held[sp.act].push(...tk.map((r) => r.tf));
    const rk = `${sp.act} | ${key} | ${basis}`;
    const e = rows.get(rk) || { n: 0, dur: new Set(), tf: new Set(), meas: new Set(), what: new Set() };
    e.n++;
    e.dur.add(fmt(dur, 2));
    e.tf.add(fmt(tk[0].tf, 2));
    e.meas.add(fmt(measured, 2));
    e.what.add(basis === 'time' ? what.split(' / ')[0] : basis === 'speed' ? `limit ${row.limit}` : 'real time');
    rows.set(rk, e);
  }
}

rep.check('S7-10', 'every tick of every step: state.timeFactor within 5% of the measured factor (timed: table real / on-screen duration; moving: peak speed / real limit; Idle, Live, Stopped: 1)',
  fails.length === 0 && total > 10000, fails.length ? `${fails.length} failures:\n      ${fails.slice(0, 40).join('\n      ')}` : `${total} ticks checked`);
const unreached = Object.keys(table).filter((a) => !reached.has(a));
rep.check('S7-10', 'every activity in the table is reached by a run (no unused rows)', unreached.length === 0, unreached.join(', ') || `${Object.keys(table).length} rows reached`);
rep.check('S7-10', 'no step is shown slower than real (factor at least 1)', below1.length === 0, below1.slice(0, 8).join('; ') || 'none below 1');
for (const [act, want] of Object.entries(HELD)) {
  const v = held[act];
  const ok = v.length > 0 && v.every((x) => Math.abs(x - want) <= TOL * want);
  rep.check('S7-10', `${act} shows ${want} on every ${act.startsWith('pumps') ? 'ramp' : 'moving'} tick`, ok, v.length ? `${v.length} ticks, ${fmt(Math.min(...v), 2)} to ${fmt(Math.max(...v), 2)}` : 'no ticks');
}
const fc = table.flowCheck || {};
rep.check('S7-10', `flow check real duration in the table is ${FLOW_CHECK_REAL} s`, fc.real === FLOW_CHECK_REAL, `table real ${fc.real}`);

if (process.argv.includes('--table')) {
  console.log('\nactivity | key | basis | count | real or limit | on-screen s | shown | measured');
  for (const [k, e] of [...rows.entries()].sort()) console.log(`${k} | ${e.n} | ${[...e.what].join(',')} | ${[...e.dur].slice(0, 6).join(',')} | ${[...e.tf].slice(0, 6).join(',')} | ${[...e.meas].slice(0, 6).join(',')}`);
}
process.exit(rep.print() ? 1 : 0);
