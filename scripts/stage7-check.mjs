// Stage 7 part A fast checks: depth, trip out, trip tank, trip in, stand building, speeds, pumps and
// pressure, racking layout, step label table, reset and the simulated live feed. No browser needed.
// Expected values are held here, not read from the simulator. Exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRig, controllerMissing, run, spans, snap, fmt, Report, DepthRules, setbackCount, DT, L, RS } from './lib/stage7-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rep = new Report('stage 7 checks');
const guard = (id, name, fn) => {
  try { fn(); } catch (e) { rep.check(id, name, false, `threw: ${e.message}`); }
};

/* ---------------- expected values, held in the test ---------------- */
const STAND = 28.5;
const Q_SLIPS = 9.65;            // rotary 8.45 + stick-up 0.7 + saver sub 0.5
const Q_MID = Q_SLIPS + STAND;   // 38.15
const SHOE = 800;
const HOLE0 = 1000;
const DRILL_FLOW = 2300;         // L/min
const DRY = 0.105;               // m3 per stand, dry slugged 5 in 19.5 lb/ft pipe
const CLOSED = 0.375;            // m3 per stand, closed end
const SETTLE = 0.600;            // 3.0 m3 at 1.44 sg in 1.20 sg mud
const SLUG = 3.0;
const LIMIT = { open: 0.30, cased: 0.60, empty: 1.0 };   // m/s real
const BOTTOMS_UP_S = (() => {
  const inch = 0.0254;
  const ann = Math.PI / 4 * ((8.5 * inch) ** 2 - (5 * inch) ** 2);   // m3/m
  return ann * HOLE0 / (DRILL_FLOW / 1000) * 60;                     // s at 2300 L/min
})();
const FLOW_CHECK_REAL_MIN = 600;
const TRIP_OUT_ORDER = ['pickUp', 'circulate', 'pumpsDown', 'bleedOff', 'flowCheck', 'slug', 'pumpsDown', 'bleedOff', 'lineUpTripTank', 'slips', 'breakOut', 'slugSettle', 'pulling'];
// Allowed between listed steps, in the words of S7-02 (contract text, not inputs):
//  - anywhere: pick-up, slips and roughneck travel (activities pickUp, slips, roughneck);
//  - in the mid-stand run only: breaking out the lower connection between setting the slips and
//    breaking out the top drive (activity connection, label breakOutLower and nothing else), and racking
//    that first stand between the slug settling and the first pull (activity racking; exactly one stand
//    racked before the first pull);
//  - in both runs: lowering the empty elevator and latching it between the slug settling and the first
//    pull (activities emptyElevator and latch).
// Fix round 1 removed stopRotation, which the contract never allowed.
const ALLOWED = new Set(['pickUp', 'slips', 'roughneck']);
const ALLOWED_BEFORE_PULL = new Set([...ALLOWED, 'emptyElevator', 'latch']);
const ALLOWED_MIDSTAND_RACK = new Set([...ALLOWED_BEFORE_PULL, 'racking']);
const ALLOWED_MIDSTAND_SLIPS = new Set([...ALLOWED, 'connection']);
/** The one step allowed under the connection activity: "breaking out the lower connection" (label held here). */
const BREAK_OUT_LOWER = 'Iron roughneck breaks out and spins out the lower connection';
const TRIP_IN_ORDER = ['lineUpTripTank', 'running', 'fillPipe', 'breakCirculation', 'makeUp', 'pumpsUp', 'washDown', 'tag', 'pickUp', 'circulate'];

const table = L.activities || {};
const row = (id) => table[id] || {};
const near = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= tol;
const pct = (a, b, p) => typeof a === 'number' && Math.abs(a - b) <= Math.abs(b) * p;

/* ---------------- shared runs ---------------- */
const stepEnds = [];
function rigWithHook() {
  const rig = makeRig();
  // the label table's end conditions read a plain copy of the rig state at the end of each step
  // and at the start of the run of consecutive steps with that label (some labels cover a ramp and a hold)
  if (rig.seq) {
    let runLabel = null;
    let runStart = null;
    rig.seq.onStepBegin = (st, s) => {
      if (st.label !== runLabel) {
        // the step before was the last of its run of the same label
        const last = stepEnds[stepEnds.length - 1];
        if (last && last.rig === rig) last.runEnd = true;
        runLabel = st.label;
        runStart = JSON.parse(JSON.stringify(s));
      }
    };
    rig.seq.onStepEnd = (st, s) => stepEnds.push({ rig, label: st.label, act: s.activity, s: JSON.parse(JSON.stringify(s)), b: runStart, runEnd: false });
  }
  return rig;
}
function tripOutStoppedAfter(n) {
  const rig = rigWithHook();
  const r0 = rig.state.standsRacked;
  rig.setMode('hoisting');
  const ticks = run(rig, { maxTime: 3000, until: (r, g) => { if (r.racked - r0 >= n && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  return { rig, ticks };
}

const allRuns = [];
let T_OUT = null;
let T_IN = null;
guard('S7-04', 'trip out from reset until the setback is full', () => {
  const rig = rigWithHook();
  const pre = snap(rig, 0);
  rig.setMode('hoisting');
  T_OUT = { rig, pre, ticks: run(rig, { maxTime: 3000 }) };
  allRuns.push(['trip out from reset', T_OUT.ticks]);
});
guard('S7-04', 'trip in after the full trip out', () => {
  if (!T_OUT) return;
  const rig = T_OUT.rig;
  const before = snap(rig, 0);
  T_OUT.full = JSON.stringify(rig.state);      // the setback-full halt state, for the trip in halt run below
  rig.setMode('tripIn');
  T_IN = { rig, before, ticks: run(rig, { maxTime: 3000 }), refusal: rig.refusal };
  allRuns.push(['trip in to bottom', T_IN.ticks]);
});
let T_DRILL = null;
guard('S7-01', 'drilling from reset until the setback is empty', () => {
  const rig = rigWithHook();
  rig.setMode('drilling');
  T_DRILL = { rig, ticks: run(rig, { maxTime: 4000 }) };
  allRuns.push(['drilling until setback empty', T_DRILL.ticks]);
});
let T_BUILD = null;
guard('S7-05', 'build stands after a trip out stopped with 8 racked', () => {
  const pre = tripOutStoppedAfter(8);
  const s0 = snap(pre.rig, 0);
  pre.rig.setMode('pipe');
  const ticks = run(pre.rig, { maxTime: 1500, until: (r) => r.built >= 1 && r.stand === null });
  T_BUILD = { pre, s0, ticks, refusal: pre.rig.refusal };
  allRuns.push(['trip out stopped after 8', pre.ticks], ['build stands from the prepared state', ticks]);
});
guard('S7-01', 'idle from reset', () => {
  const rig = rigWithHook();
  rig.setMode('idle');
  allRuns.push(['idle', run(rig, { maxTime: 30, stopWhenIdle: false })]);
});
// fix round 1: runs that reach the steps no other run here ends, so every label's end condition is
// evaluated (S7-11): a trip tank refill, and the three halts of Trip in and Build stands
guard('S7-11', 'runs to the remaining step ends', () => {
  {
    // trip out from a nearly empty trip tank: refilled before the first pull
    const rig = rigWithHook();
    const p = JSON.parse(JSON.stringify(rig.state));
    p.tripTankVolume = 0.3;
    rig.loadState(p);
    rig.setMode('hoisting');
    const ticks = run(rig, { maxTime: 3000, until: (r) => r.act === 'pulling' });
    allRuns.push(['trip out from a low trip tank', ticks]);
  }
  if (T_OUT && T_OUT.full) {
    // trip in with only 4 stands racked: the setback runs out before bottom
    const rig = rigWithHook();
    const p = JSON.parse(T_OUT.full);
    let keep = 4;
    p.setback = p.setback.map((v) => (v && keep-- > 0));
    rig.loadState(p);
    rig.setMode('tripIn');
    const ticks = run(rig, { maxTime: 3000 });
    allRuns.push(['trip in with 4 stands racked', ticks]);
  }
  if (T_BUILD) {
    // build stands with the setback full, and with too few joints left on the rack
    for (const [key, edit] of [['full', (p) => { p.setback = p.setback.map(() => true); }], ['rack', (p) => { p.rackPicked = RS.RACK_PICK_LIST.length - 2; }]]) {
      const rig = rigWithHook();
      const p = JSON.parse(JSON.stringify(T_BUILD.pre.rig.state));
      edit(p);
      rig.loadState(p);
      rig.setMode('pipe');
      const ticks = run(rig, { maxTime: 600 });
      allRuns.push([`build stands, ${key}`, ticks]);
    }
  }
  {
    // fix round 2: a Live hand-back with a stand still standing above the floor in the slips (string top
    // one stand up): the hand-over makes up, lowers the string to connection height and breaks out
    const rig = rigWithHook();
    const p = JSON.parse(JSON.stringify(rig.state));
    p.connected = false;
    p.saverMadeUp = false;
    p.slips = 1;
    p.stringTopY = Q_SLIPS - 0.5 + STAND;          // stump plus one stand
    p.stringLength = 950 + (p.stringTopY - 8.45);  // bit at 950 m, 50 m off bottom
    p.q = p.stringTopY + 0.5 + 1.0;
    rig.loadState(p);
    rig.setMode('idle');
    const ticks = run(rig, { maxTime: 600 });
    allRuns.push(['hand-over of a stand above the floor', ticks]);
  }
  {
    // fix round 2, job 3: Idle manual hoist of the made-up string to the top of the derrick, then Trip
    // out: the string is lowered (not picked up) to slip height plus one stand, pumps on
    const rig = rigWithHook();
    rig.setMode('idle');
    run(rig, { maxTime: 60 });
    rig.setHoistTarget(39.8);
    for (let i = 0; i < 200 * 30 && rig.state.q < 39.8 - 1e-6; i++) rig.update(1 / 30, 0);
    rig.setMode('hoisting');
    const ticks = run(rig, { maxTime: 900, until: (r) => r.act === 'pulling' });
    allRuns.push(['trip out after a manual hoist to the top', ticks]);
  }
});
let T_DD = null;
guard('S7-02', 'drilling down a stand then trip out', () => {
  const rig = rigWithHook();
  rig.setMode('drilling');
  let asked = false;
  const pre = run(rig, { maxTime: 900, until: (r, g) => {
    if (!asked && r.act === 'drilling' && r.q <= Q_SLIPS + 0.05 && r.conns >= 0 && r.hole > HOLE0 + 1) { asked = true; g.setMode('hoisting'); }
    return asked && g.mode === 'hoisting';
  } });
  const ticks = run(rig, { maxTime: 900, until: (r) => r.act === 'slips' && r.racked >= 1 && r.inElev === false && r.stand === null });
  T_DD = { pre, ticks };
  allRuns.push(['drilling then trip out from a drilled-down stand', [...pre, ...ticks]]);
});

/* ---------------- S7-01 depth on every tick ---------------- */
guard('S7-01', 'depth rules', () => {
  const parts = [];
  let ok = allRuns.length >= 6;
  for (const [name, ticks] of allRuns) {
    const d = new DepthRules();
    for (const r of ticks) d.tick(r);
    if (!d.ok) { ok = false; parts.push(`${name}: ${d.summary()}`); }
  }
  rep.check('S7-01', 'depths finite and consistent, bit never below the hole, hole deepens only while drilling, no lowering on bottom outside drilling or a tag (idle, drilling, trip out, trip in, build stands)',
    ok, ok ? `${allRuns.length} runs, ${allRuns.reduce((n, [, t]) => n + t.length, 0)} ticks clean` : parts.join(' || ') || 'too few runs');
  const t = T_DRILL ? T_DRILL.ticks : [];
  const grew = t.length ? t[t.length - 1].hole - HOLE0 : NaN;
  rep.check('S7-01', 'drilling from reset deepens the hole by every stand in the setback (the rules saw real drilling)', grew > STAND * 5, `hole grew ${fmt(grew)} m in ${t.length} ticks`);
});

/* ---------------- S7-02 trip out order ---------------- */
function collapse(ticks, i1) {
  const out = [];
  for (let i = 0; i < i1; i++) {
    if (!out.length || out[out.length - 1].act !== ticks[i].act) out.push({ act: ticks[i].act, i0: i, i1: i });
    else out[out.length - 1].i1 = i;
  }
  return out;
}
function matchOrder(seq, order, midStand, ticks) {
  let k = 0;
  const found = [];
  for (const sp of seq) {
    if (k < order.length && sp.act === order[k]) { found.push(sp); k++; continue; }
    if (k === 0) continue;
    if (k === order.length) break;
    const prev = order[k - 1];
    const allowed = prev === 'slugSettle' ? (midStand ? ALLOWED_MIDSTAND_RACK : ALLOWED_BEFORE_PULL)
      : prev === 'slips' && midStand ? ALLOWED_MIDSTAND_SLIPS : ALLOWED;
    if (!allowed.has(sp.act)) return { found, why: `"${sp.act}" between "${prev}" and "${order[k]}"` };
    if (sp.act === 'connection' && ticks) {
      const other = ticks.slice(sp.i0, sp.i1 + 1).find((r) => r.label !== BREAK_OUT_LOWER);
      if (other) return { found, why: `"connection" step "${other.label}" between "${prev}" and "${order[k]}" (only breaking out the lower connection is allowed)` };
    }
  }
  if (k !== order.length) return { found, why: `missing "${order[k]}" (found ${found.map((f) => f.act).join(' > ') || 'nothing'})` };
  // racking is allowed only for that first stand, in the mid-stand run: count the stands racked before the pull
  if (ticks) {
    const pull = found[found.length - 1];
    const racked = ticks[pull.i0].racked - ticks[0].racked;
    if (racked !== (midStand ? 1 : 0)) return { found, why: `${racked} stands racked before the first pull (${midStand ? 'only the stand above the slips' : 'none'} allowed)` };
  }
  return { found };
}
function checkTripOutPrep(name, ticks, midStand) {
  const firstPull = ticks.findIndex((r) => r.act === 'pulling');
  if (firstPull < 0) return rep.check('S7-02', `${name}: trip out preparation`, false, `no stand pulled on elevators; activities ${[...new Set(ticks.map((r) => r.act))].join(', ')}`);
  const seq = collapse(ticks, firstPull + 1);
  const m = matchOrder(seq, TRIP_OUT_ORDER, midStand, ticks);
  rep.check('S7-02', `${name}: preparation steps in the contract order before the first pull, only allowed steps between`, !m.why, m.why || seq.map((s) => s.act).join(' > '));
  if (m.why) return;
  const byAct = (a) => m.found.find((f) => f.act === a);
  const tk = (sp) => ticks.slice(sp.i0, sp.i1 + 1);
  const dur = (sp) => (sp.i1 - sp.i0 + 1) * DT;
  const short = [];
  for (const sp of m.found) {
    const r = row(sp.act);
    if (!(r.screen > 0)) short.push(`${sp.act} has no on-screen duration above 0`);
    else if (sp.act !== 'pulling' && dur(sp) < r.screen - DT - 1e-9) short.push(`${sp.act} ${fmt(dur(sp), 2)} s < ${r.screen} s`);
  }
  rep.check('S7-02', `${name}: each listed step lasts at least its on-screen table duration, and every duration is above 0`, short.length === 0, short.join(', ') || 'all long enough');
  const c = byAct('circulate');
  const ct = tk(c);
  rep.check('S7-02', `${name}: circulating with flow >= 80% and the bit >= 0.3 m off bottom on every tick, real time >= bottoms up ${fmt(BOTTOMS_UP_S, 0)} s`,
    ct.every((r) => r.flow >= 0.8 * DRILL_FLOW && r.hole - r.bit >= 0.3 - 1e-9) && row('circulate').real >= BOTTOMS_UP_S,
    `min flow ${fmt(Math.min(...ct.map((r) => r.flow)), 0)}, min off bottom ${fmt(Math.min(...ct.map((r) => r.hole - r.bit)))}, table real ${row('circulate').real}`);
  const ft = tk(byAct('flowCheck'));
  const qs = ft.map((r) => r.q);
  rep.check('S7-02', `${name}: flow check with flow 0 and q still on every tick, real time >= 10 min`,
    ft.every((r) => r.flow === 0) && Math.max(...qs) - Math.min(...qs) <= 0.001 && row('flowCheck').real >= FLOW_CHECK_REAL_MIN,
    `max flow ${fmt(Math.max(...ft.map((r) => r.flow)), 0)}, q range ${fmt(Math.max(...qs) - Math.min(...qs), 4)}, table real ${row('flowCheck').real}`);
  const sl = byAct('slug');
  const st = tk(sl);
  const pillDrop = ticks[sl.i0 - 1].pill - st[st.length - 1].pill;
  rep.check('S7-02', `${name}: slug pumped connected with flow > 0, pill tank falls by ${SLUG} m3 within 5%`,
    st.every((r) => r.conn && r.flow > 0) && pct(pillDrop, SLUG, 0.05), `pill tank fell ${fmt(pillDrop)} m3`);
  const bo = byAct('breakOut');
  rep.check('S7-02', `${name}: trip tank lined up before break-out`, ticks[bo.i0 - 1].ttOn === true && ticks[byAct('lineUpTripTank').i1].ttOn === true, `lined up at break-out: ${ticks[bo.i0 - 1].ttOn}`);
  const pu = byAct('pickUp');
  const puEnd = ticks[pu.i1];
  if (midStand) {
    const sEnd = ticks[byAct('slips').i1];
    rep.check('S7-02', `${name}: pick-up to q ${Q_MID} within 0.01 m with flow >= 80% throughout`, near(puEnd.q, Q_MID, 0.01) && tk(pu).every((r) => r.flow >= 0.8 * DRILL_FLOW),
      `pick-up ends at q ${fmt(puEnd.q)}, min flow ${fmt(Math.min(...tk(pu).map((r) => r.flow)), 0)}`);
    rep.check('S7-02', `${name}: slips set under the lower connection at slip height (string top one stand above it)`,
      sEnd.slips >= 0.999 && sEnd.conn && near(sEnd.top - STAND, 9.15, 0.01), `slips ${fmt(sEnd.slips)}, lower connection at ${fmt(sEnd.top - STAND)} m`);
    const firstRack = ticks.findIndex((r) => r.racked > ticks[0].racked);
    rep.check('S7-02', `${name}: the stand above the slips is the first one racked, before any pull, without moving the bit`,
      firstRack >= 0 && firstRack < firstPull && near(ticks[firstRack].bit, sEnd.bit, 0.001), `first rack at tick ${firstRack}, first pull at ${firstPull}, bit ${fmt(ticks[firstRack]?.bit)} vs ${fmt(sEnd.bit)}`);
  } else {
    rep.check('S7-02', `${name}: pick-up ends at Q_SLIPS ${Q_SLIPS} within 0.01 m`, near(puEnd.q, Q_SLIPS, 0.01), `pick-up ends at q ${fmt(puEnd.q)}`);
  }
}
guard('S7-02', 'trip out from reset', () => {
  if (!T_OUT) throw new Error('no trip out run');
  checkTripOutPrep('from reset (mid-stand)', T_OUT.ticks, true);
});
guard('S7-02', 'trip out from a drilled-down stand', () => {
  if (!T_DD) throw new Error('no drilled-down run');
  const lastDrill = [...T_DD.pre].reverse().find((r) => r.act === 'drilling');
  // 1e-9 allows for the binary value of 9.65 - 9.35
  rep.check('S7-02', 'drilled-down run: the drilling step ended with q within 0.3 m of Q_SLIPS', !!lastDrill && Math.abs(lastDrill.q - Q_SLIPS) <= 0.3 + 1e-9, `last drilling q ${fmt(lastDrill?.q)}`);
  checkTripOutPrep('drilled down', [...T_DD.pre.slice(-1), ...T_DD.ticks], false);
});

/* ---------------- S7-03 trip tank ---------------- */
/** Trip tank change between consecutive slips-set readings (end of the slips step that follows a move). */
function tankReadings(ticks, moveAct) {
  const out = [];
  let moved = false;
  let excluded = 0;
  for (let i = 1; i < ticks.length; i++) {
    const r = ticks[i];
    const p = ticks[i - 1];
    if (['tripTankDump', 'tripTankFill', 'slugSettle'].includes(r.act)) excluded += r.tt - p.tt;
    if (r.act === moveAct) moved = true;
    // first cycle: read just before the slips are pulled for the first move (same point of the cycle)
    if (!out.length && r.act === 'slips' && p.act !== 'slips' && p.slips >= 0.999 && p.ttOn) out.push({ tt: p.tt, bit: p.bit, excl: excluded, moved: false });
    if (p.act === 'slips' && r.act !== 'slips' && p.slips >= 0.999 && p.ttOn) {
      out.push({ tt: p.tt, bit: p.bit, excl: excluded, moved });
      moved = false;
    }
  }
  const deltas = [];
  for (let i = 1; i < out.length; i++) if (out[i].moved) deltas.push({ d: out[i].tt - out[i - 1].tt - (out[i].excl - out[i - 1].excl), dbit: out[i].bit - out[i - 1].bit });
  return deltas;
}
guard('S7-03', 'trip tank', () => {
  if (!T_OUT || !T_IN) throw new Error('missing trip runs');
  const out = tankReadings(T_OUT.ticks, 'pulling');
  rep.check('S7-03', `trip out from reset: each stand pulled lowers the trip tank by ${DRY} m3 within 5%, cumulative within 2%, at least 9 readings`,
    out.length >= 9 && out.every((x) => pct(-x.d, DRY, 0.05)) && pct(-out.reduce((a, x) => a + x.d, 0), DRY * out.length, 0.02),
    `${out.length} readings: ${out.map((x) => fmt(-x.d, 4)).join(', ')}`);
  const tin = [T_OUT.ticks[T_OUT.ticks.length - 1], ...T_IN.ticks];
  const inn = tankReadings(tin, 'running');
  rep.check('S7-03', `trip in: each stand run raises the trip tank by ${CLOSED} m3 within 5%, cumulative within 2%, at least 9 readings`,
    inn.length >= 9 && inn.every((x) => pct(x.d, CLOSED, 0.05)) && pct(inn.reduce((a, x) => a + x.d, 0), CLOSED * inn.length, 0.02),
    `${inn.length} readings: ${inn.map((x) => fmt(x.d, 4)).join(', ')}`);
  const t = T_OUT.ticks;
  const sp = spans(t).find((x) => x.value === 'slugSettle');
  const firstPull = t.findIndex((r) => r.act === 'pulling');
  const bo = t.findIndex((r) => r.act === 'breakOut');
  const rise = sp ? t[sp.i1].tt - t[sp.i0 - 1].tt : NaN;
  rep.check('S7-03', `slug settling after break-out and before the first pull raises the trip tank by ${SETTLE} m3 within 5%`,
    !!sp && sp.i0 > bo && sp.i1 < firstPull && pct(rise, SETTLE, 0.05), `rise ${fmt(rise, 4)} m3`);
  const circ = spans(T_IN.ticks).filter((x) => x.value === 'fillPipe' || x.value === 'breakCirculation');
  const bad = circ.filter((x) => {
    const tt = T_IN.ticks.slice(Math.max(0, x.i0 - 1), x.i1 + 1);
    const v = tt.map((r) => r.tt);
    return Math.max(...v) - Math.min(...v) > 0.005 || tt.slice(1).some((r) => r.returns !== 'active');
  });
  rep.check('S7-03', 'pipe fill and break circulation: returns to the active system, trip tank changes by 0.005 m3 or less', circ.length >= 2 && bad.length === 0, `${circ.length} spans, ${bad.length} bad`);
  const dumps = [...T_OUT.ticks, ...T_IN.ticks].filter((r) => r.act === 'tripTankDump' || r.act === 'tripTankFill');
  rep.check('S7-03', 'any trip tank refill or dump is its own step with q still', dumps.length === 0 || Math.max(...dumps.map((r) => r.q)) - Math.min(...dumps.map((r) => r.q)) < 1e-9, `${dumps.length} dump or fill ticks`);
});

/* ---------------- S7-04 trip in ---------------- */
guard('S7-04', 'trip in', () => {
  if (!T_OUT || !T_IN) throw new Error('missing trip runs');
  const end = T_OUT.ticks[T_OUT.ticks.length - 1];
  const haltMsg = String(end.halt || '');
  rep.check('S7-04', 'trip out from reset halts with the setback full, says the model shows only part of the trip, bit at 724.85 m',
    end.setback === end.slots.length && /part of (the|a) trip/i.test(haltMsg) && near(end.bit, 724.85, 0.01), `halt "${haltMsg}", bit ${fmt(end.bit)}, setback ${end.setback}/${end.slots.length}`);
  const t = T_IN.ticks;
  const seq = collapse(t, t.length);
  let k = 0;
  for (const sp of seq) if (k < TRIP_IN_ORDER.length && sp.act === TRIP_IN_ORDER[k]) k++;
  rep.check('S7-04', 'trip in runs its steps in the contract order', k === TRIP_IN_ORDER.length, `matched ${k}/${TRIP_IN_ORDER.length}; refusal ${T_IN.refusal}`);
  const sps = spans(t);
  const of = (a) => sps.filter((x) => x.value === a).map((x) => ({ ...x, t: t.slice(x.i0, x.i1 + 1), prev: t[x.i0 - 1] || T_IN.before }));
  const fill = of('fillPipe');
  rep.check('S7-04', 'fill the pipe: top drive connected, flow > 0, bit inside casing', fill.length > 0 && fill.every((x) => x.t.every((r) => r.conn && r.flow > 0 && r.bit < SHOE)), `${fill.length} spans`);
  const bc = of('breakCirculation');
  rep.check('S7-04', 'break circulation: flow reaches 50% with the bit inside casing within one stand of the shoe',
    bc.length > 0 && bc.every((x) => x.t.every((r) => r.bit < SHOE && SHOE - r.bit <= STAND) && Math.max(...x.t.map((r) => r.flow)) >= 0.5 * DRILL_FLOW),
    bc.map((x) => `peak ${fmt(Math.max(...x.t.map((r) => r.flow)), 0)} at bit ${fmt(x.t[0].bit)}`).join('; ') || 'none');
  const wd = of('washDown');
  rep.check('S7-04', 'wash down: flow >= 80%, q falling every tick, hole unchanged',
    wd.length > 0 && wd.every((x) => x.t.every((r, i) => r.flow >= 0.8 * DRILL_FLOW && r.hole === x.prev.hole && r.q < (i === 0 ? x.prev.q : x.t[i - 1].q))), `${wd.length} spans`);
  const tg = of('tag');
  rep.check('S7-04', 'tag: bit reaches the hole within 0.05 m, then q stops falling',
    tg.length > 0 && tg.every((x) => { const e = x.t[x.t.length - 1]; return near(e.bit, e.hole, 0.05) && t[x.i1 + 1] && t[x.i1 + 1].q >= e.q; }),
    tg.map((x) => `off bottom ${fmt(x.t[x.t.length - 1].hole - x.t[x.t.length - 1].bit, 4)}`).join('; ') || 'none');
  const tagEnd = tg.length ? tg[tg.length - 1].i1 : -1;
  const pu = sps.find((x) => x.value === 'pickUp' && x.i0 > tagEnd && tagEnd >= 0);
  const puD = pu ? t[pu.i1].hole - t[pu.i1].bit : NaN;
  rep.check('S7-04', 'pick up 0.3 to 0.6 m after the tag', puD >= 0.3 - 1e-9 && puD <= 0.6 + 1e-9, `${fmt(puD)} m off bottom`);
  const ci = pu ? sps.find((x) => x.value === 'circulate' && x.i0 > pu.i1) : null;
  const ciT = ci ? t.slice(ci.i0, ci.i1 + 1) : [];
  rep.check('S7-04', 'circulate after the pick-up: flow >= 80% for at least its table duration', ci && ciT.every((r) => r.flow >= 0.8 * DRILL_FLOW) && ciT.length * DT >= row('circulate').screen - DT,
    ci ? `${fmt(ciT.length * DT, 2)} s` : 'none');
  rep.check('S7-04', 'hole depth unchanged during trip in', t.length > 0 && Number.isFinite(T_IN.before.hole) && t.every((r) => r.hole === T_IN.before.hole), `before ${fmt(T_IN.before.hole)}`);
  const runs = tankReadings([T_OUT.ticks[T_OUT.ticks.length - 1], ...t], 'running');
  rep.check('S7-04', 'each stand run takes the bit 28.5 m deeper within 0.01 m', runs.length >= 9 && runs.every((x) => near(x.dbit, STAND, 0.01)), runs.map((x) => fmt(x.dbit)).join(', ') || 'no stands run');
  const tagged = tagEnd >= 0 ? t[tagEnd] : null;
  const pre = T_OUT.pre;
  rep.check('S7-04', 'trip in returns the bit to bottom within 0.05 m, hole and setback count as before the trip out',
    !!tagged && near(tagged.bit, pre.hole, 0.05) && near(t[t.length - 1].hole, pre.hole, 0.001) && t[t.length - 1].setback === pre.setback,
    `bit at tag ${fmt(tagged?.bit)}, hole ${fmt(t[t.length - 1]?.hole)} vs ${fmt(pre.hole)}, setback ${t[t.length - 1]?.setback} vs ${pre.setback}`);
});
let MODES = [];
try { MODES = (await import('../src/sim/controller.js')).MODES || []; } catch { MODES = []; }
rep.check('S7-04', 'Trip in is listed as a panel mode', MODES.some((m) => m.id === 'tripIn' && /trip in/i.test(m.name)) && MODES.some((m) => m.id === 'hoisting'), MODES.map((m) => `${m.id}: ${m.name}`).join(', ') || controllerMissing);
guard('S7-04', 'drilling off bottom', () => {
  const rig = tripOutStoppedAfter(3).rig;
  const before = JSON.stringify(rig.state);
  const hole0 = rig.state.holeDepth;
  rig.setMode('drilling');
  const same = JSON.stringify(rig.state) === before;
  run(rig, { maxTime: 60 });
  rep.check('S7-04', 'Drilling more than one stand off bottom is refused with a reason naming Trip in, state unchanged', /trip in/i.test(rig.refusal || '') && same && rig.state.holeDepth === hole0 && rig.mode !== 'drilling', `refusal "${rig.refusal}"`);
  const r2 = rigWithHook();
  r2.setMode('drilling');
  const t2 = run(r2, { maxTime: 300, until: (r) => r.hole > HOLE0 + 0.5 });
  const firstGrow = t2.findIndex((r) => r.hole > HOLE0);
  const tagI = t2.findIndex((r) => r.act === 'tag');
  const washI = t2.findIndex((r) => r.act === 'washDown');
  rep.check('S7-04', 'Drilling from reset (0.5 m off bottom) washes down and tags before the hole deepens', washI >= 0 && tagI > washI && firstGrow > tagI, `wash at tick ${washI}, tag at ${tagI}, first deepening at ${firstGrow}`);
  // fix round 1: a made-up string with bottom further below the bit than the block can lower it (as Live
  // can hand it back). Built by the test from reset: string 13 m shorter, block at 22.5 m, so the bit is 16 m off bottom. Drilling must
  // add a stand and reach bottom (the tag ends on bottom); with the setback empty it must refuse, never
  // hang in the tag.
  const outOfReach = (setbackFull) => {
    const r = rigWithHook();
    const st = JSON.parse(JSON.stringify(r.state));
    st.stringTopY += 22.5 - st.q; st.q = 22.5; st.stringLength -= 13;
    st.bitDepth = st.stringLength - (st.stringTopY - 8.45); st.lastBitDepth = st.bitDepth;
    st.setback = st.setback.map((v, i) => (setbackFull ? v : false));
    r.loadState(st);
    return r;
  };
  const r3 = outOfReach(true);
  const off3 = r3.state.holeDepth - r3.state.bitDepth;
  r3.setMode('drilling');
  const t3 = run(r3, { maxTime: 600, until: (r) => r.act === 'drilling' && r.hole > r3.state.holeDepth - 1e-9 && r.hole - r.bit <= 0.001 });
  const d3 = new DepthRules();
  for (const r of t3) d3.tick(r);
  const tagEnd = t3.findIndex((r, i) => i > 0 && t3[i - 1].act === 'tag' && r.act !== 'tag');
  const conn3 = t3.some((r) => r.act === 'connection');
  rep.check('S7-04', 'Drilling with bottom beyond the block\'s reach (string made up, block at 22.5 m, bit 16 m off bottom) adds a stand, tags bottom and drills, never stuck in the tag',
    off3 > 22.5 - 9.35 && conn3 && tagEnd > 0 && t3[t3.length - 1].act === 'drilling' && d3.ok,
    `off bottom at start ${fmt(off3)}, stand added ${conn3}, tag ended at tick ${tagEnd}, last activity ${t3[t3.length - 1]?.act}, depth rules ${d3.summary()}`);
  const r4 = outOfReach(false);
  const b4 = JSON.stringify(r4.state);
  r4.setMode('drilling');
  const same4 = JSON.stringify(r4.state) === b4;
  run(r4, { maxTime: 30 });
  rep.check('S7-04', 'the same start with the setback empty is refused with a reason, state unchanged', !!r4.refusal && same4 && r4.mode !== 'drilling', `refusal "${r4.refusal}"`);
});

/* ---------------- S7-05 stand building ---------------- */
guard('S7-05', 'build stands refusals', () => {
  const rig = makeRig();
  const before = JSON.stringify(rig.state);
  rig.setMode('pipe');
  const same = JSON.stringify(rig.state) === before;
  run(rig, { maxTime: 30 });
  rep.check('S7-05', 'Build stands from reset (bit below the shoe) is refused naming the casing, state deep-equal', /casing/i.test(rig.refusal || '') && same && JSON.stringify(rig.state) === before && rig.mode !== 'pipe', `refusal "${rig.refusal}"`);
  const r2 = makeRig();
  r2.setMode('drilling');
  run(r2, { maxTime: 300, until: (r) => r.act === 'drilling' && r.hole > HOLE0 + 3 });
  r2.setMode('pipe');
  run(r2, { maxTime: 900, until: (r, g) => g.mode !== 'drilling' && !g.busy });
  const s2 = snap(r2, 0);
  const b2 = JSON.stringify(r2.state);
  const ref1 = r2.refusal;
  r2.setMode('pipe');
  const same2 = JSON.stringify(r2.state) === b2;     // the refusal is made before anything moves
  run(r2, { maxTime: 30 });
  rep.check('S7-05', 'Build stands after a mid-stand switch out of Drilling is refused naming the casing, state deep-equal', /casing/i.test(ref1 || '') && /casing/i.test(r2.refusal || '') && same2 && r2.mode !== 'pipe' && r2.state.standsBuilt === 0 && s2.bit > 800,
    `refusals "${ref1}" / "${r2.refusal}", state equal ${same2}, mode ${r2.mode}, bit ${fmt(s2.bit)}`);
});
guard('S7-05', 'build stands inside casing', () => {
  if (!T_BUILD) throw new Error('no build run');
  const { s0, ticks } = T_BUILD;
  const last = ticks[ticks.length - 1];
  const newSlots = last ? s0.slots.map((v, i) => (!v && last.slots[i] ? i : -1)).filter((i) => i >= 0) : [];
  rep.check('S7-05', 'trip out stopped at the safe point after the 8th stand racked has the bit at 781.85 m, inside casing', near(s0.bit, 781.85, 0.01) && s0.bit < SHOE && s0.racked === 8, `bit ${fmt(s0.bit)}, racked ${s0.racked}`);
  const tts = ticks.map((r) => r.tt).concat(s0.tt);
  rep.check('S7-05', 'Build stands builds and racks one stand into slot 3 or 4, string in the slips throughout, trip tank lined up and steady within 0.005 m3',
    !!last && last.built === s0.built + 1 && newSlots.length === 1 && [3, 4].includes(newSlots[0]) && ticks.every((r) => r.slips >= 0.999 && !r.conn && !r.inElev && r.ttOn === true) && Math.max(...tts) - Math.min(...tts) <= 0.005,
    `built ${last ? last.built - s0.built : 0}, new slots ${newSlots.join(',')}, trip tank range ${fmt(Math.max(...tts) - Math.min(...tts), 4)}, refusal ${T_BUILD.refusal}`);
});

/* ---------------- S7-06 speeds and flow checks ---------------- */
function speedCheck(name, ticks) {
  const f = { pulling: row('pulling').factor, running: row('running').factor, emptyElevator: row('emptyElevator').factor };
  const peak = { open: 0, cased: 0, empty: 0 };
  const over = [];
  let moving = 0;
  for (let i = 1; i < ticks.length; i++) {
    const r = ticks[i];
    const p = ticks[i - 1];
    if (r.act !== p.act) continue;
    if (['pulling', 'running', 'emptyElevator'].includes(r.act)) moving++;
    const v = Math.abs(r.q - p.q) / DT;
    if (r.act === 'pulling' || r.act === 'running') {
      const fac = f[r.act];
      const open = Math.max(r.bit, p.bit) > SHOE;
      const lim = (open ? LIMIT.open : LIMIT.cased) * fac;
      if (open) peak.open = Math.max(peak.open, v / fac); else peak.cased = Math.max(peak.cased, v / fac);
      if (!(v <= lim * 1.02)) over.push(`${r.act} ${fmt(v)} m/s at bit ${fmt(r.bit, 1)} > ${fmt(lim)}`);
    } else if (r.act === 'emptyElevator') {
      peak.empty = Math.max(peak.empty, v / f.emptyElevator);
      if (!(v <= LIMIT.empty * f.emptyElevator * 1.02)) over.push(`empty elevator ${fmt(v)} m/s`);
    }
  }
  rep.check('S7-06', `${name}: pulling, running and empty elevator speeds within limit times factor (2%)`, over.length === 0 && moving > 100, over.slice(0, 3).join('; ') || `${moving} moving ticks, all within`);
  rep.check('S7-06', `${name}: each limit reached within 10% (real-speed peaks)`, peak.open >= 0.9 * LIMIT.open && peak.cased >= 0.9 * LIMIT.cased && peak.empty >= 0.9 * LIMIT.empty,
    `open ${fmt(peak.open)}, cased ${fmt(peak.cased)}, empty ${fmt(peak.empty)} m/s`);
}
guard('S7-06', 'speeds', () => {
  const fs6 = ['pulling', 'running', 'emptyElevator'].map((a) => row(a).factor);
  rep.check('S7-06', 'displayed factors for pulling, running and the empty elevator are between 2 and 6', fs6.every((x) => x >= 2 && x <= 6), fs6.join(', '));
  if (!T_OUT || !T_IN) throw new Error('missing trip runs');
  speedCheck('trip out from reset', T_OUT.ticks);
  speedCheck('trip in to bottom', [T_OUT.ticks[T_OUT.ticks.length - 1], ...T_IN.ticks]);
  const r = tripFlowChecks(T_OUT.ticks);
  rep.check('S7-06', 'flow checks (flow 0, q still, table duration) after the 5th stand racked and at the first slips set with the bit above the shoe, before the next pull', r.ok, r.detail);
  // A second trip out on the same rig (trip out, trip in, trip out) must make both flow checks again:
  // per-trip state must not carry over from the first trip.
  if (!T_IN) throw new Error('missing trip in run');
  T_IN.rig.setMode('hoisting');
  const t2 = run(T_IN.rig, { maxTime: 3000 });
  const r2 = tripFlowChecks(t2);
  rep.check('S7-06', 'second trip out after a trip in: flow checks after the 5th stand racked by that trip and at the first slips set above the shoe, before the next pull', r2.ok, r2.detail);
});
/** Flow checks of one trip out run: after the 5th stand racked by this trip and at the first slips set above the shoe. */
function tripFlowChecks(t) {
  const sps = spans(t);
  const checkAfter = (i) => {
    const sp = sps.find((x) => x.value === 'flowCheck' && x.i0 >= i);
    if (!sp) return { ok: false, why: 'no flow check' };
    const nextPull = t.findIndex((r, j) => j >= i && r.act === 'pulling');
    const tt = t.slice(sp.i0, sp.i1 + 1);
    const qs = tt.map((r) => r.q);
    return { ok: (nextPull < 0 || sp.i0 < nextPull) && tt.every((r) => r.flow === 0) && Math.max(...qs) - Math.min(...qs) <= 0.001 && tt.length * DT >= row('flowCheck').screen - DT, at: fmt(tt[0].bit, 2) };
  };
  const i5 = t.findIndex((r) => r.racked - t[0].racked >= 5);
  const a = i5 >= 0 ? checkAfter(i5) : { ok: false, why: 'fewer than 5 racked' };
  const iShoe = t.findIndex((r, i) => i > 0 && r.act === 'slips' && r.slips >= 0.999 && r.bit < SHOE);
  const b = iShoe >= 0 ? checkAfter(iShoe) : { ok: false, why: 'never in slips above the shoe' };
  return { ok: a.ok && b.ok, detail: `after 5th: ${JSON.stringify(a)}, at shoe: ${JSON.stringify(b)}` };
}

/* ---------------- S7-07 pumps and pressure ---------------- */
guard('S7-07', 'pumps and pressure', () => {
  const ramp = row('pumpsUp');
  rep.check('S7-07', 'ramp time in the layout table is at least 3 s on screen and 30 s real, same both ways', ramp.screen >= 3 && ramp.real >= 30 && row('pumpsDown').screen === ramp.screen, `screen ${ramp.screen}, real ${ramp.real}`);
  const maxRate = DRILL_FLOW / ramp.screen;
  const fast = [];
  const rampPts = [];
  const atDrill = [];
  const breakOuts = [];
  let n = 0;
  for (const [name, ticks] of allRuns) {
    for (let i = 1; i < ticks.length; i++) {
      const r = ticks[i];
      const p = ticks[i - 1];
      n++;
      if (!Number.isFinite(r.flow) || !Number.isFinite(r.spp)) { fast.push(`${name}: flow or pressure missing`); break; }
      if (!(Math.abs(r.flow - p.flow) <= maxRate * DT * (1 + 1e-6) + 1e-9)) fast.push(`${name} "${r.label}": ${fmt((r.flow - p.flow) / DT, 0)} L/min per s`);
      if (r.flow !== p.flow && r.flow >= 0.1 * DRILL_FLOW) rampPts.push([r.flow, r.spp]);
      if (r.flow >= DRILL_FLOW * 0.9999) atDrill.push(r.spp);
      // a top drive break-out: the saver sub was made up (to the string, or to a stand broken out below it)
      if (r.act === 'breakOut' && p.act !== 'breakOut' && p.saver) {
        let k = i - 1;
        while (k > 0 && ['slips', 'roughneck', 'lineUpTripTank', 'connection'].includes(ticks[k].act)) k--;
        const bleedEnd = k;
        while (k > 0 && ticks[k - 1].act === 'bleedOff') k--;
        const bl = ticks.slice(k, bleedEnd + 1);
        breakOuts.push({ name, ok: p.flow === 0 && p.spp <= 50 && ticks[bleedEnd].act === 'bleedOff' && bl.every((x) => x.flow === 0) && bl[bl.length - 1].spp <= 50, at: p, prev: ticks[bleedEnd].act });
      }
    }
  }
  rep.check('S7-07', `flow never changes faster than ${DRILL_FLOW} L/min over the ramp time`, n > 0 && fast.length === 0, fast.slice(0, 3).join('; ') || `${n} ticks`);
  rampPts.sort((x, y) => x[0] - y[0]);
  const bad = [];
  for (let i = 1; i < rampPts.length; i++) if (rampPts[i][0] > rampPts[i - 1][0] + 1e-9 && !(rampPts[i][1] > rampPts[i - 1][1])) bad.push(`flow ${fmt(rampPts[i][0], 1)} spp ${fmt(rampPts[i][1], 1)}`);
  rep.check('S7-07', 'during ramps standpipe pressure strictly increases with flow between 10% and 100% of drilling flow', rampPts.length > 50 && bad.length === 0, bad.slice(0, 3).join('; ') || `${rampPts.length} ramp points`);
  rep.check('S7-07', 'at drilling flow the pressure is 5,000 to 30,000 kPa', atDrill.length > 0 && atDrill.every((x) => x >= 5000 && x <= 30000), `${atDrill.length} ticks, ${fmt(Math.min(...atDrill), 0)} to ${fmt(Math.max(...atDrill), 0)} kPa`);
  const badBo = breakOuts.filter((b) => !b.ok);
  rep.check('S7-07', 'every top drive break-out starts with flow 0 and pressure <= 50 kPa, straight after a bleed-off step with flow 0 that ends at <= 50 kPa', breakOuts.length >= 10 && badBo.length === 0,
    `${breakOuts.length} break-outs; ${badBo.slice(0, 3).map((b) => `${b.name}: flow ${fmt(b.at.flow, 0)} spp ${fmt(b.at.spp, 0)} after ${b.prev}`).join('; ')}`);
});

/* ---------------- S7-08 racking layout (static rules; the measured clearance is npm run check:clearance) ---------------- */
guard('S7-08', 'racking layout', () => {
  const vDoor = Math.sign(L.catwalkZ0);    // the catwalk comes in through the V-door
  const n = L.setbackXs.length * L.setbackZs.length;
  const slots = Array.from({ length: n }, (_, i) => RS.slotPos(i));
  rep.check('S7-08', `all ${n} setback slots are on the V-door side of well centre`, n === 16 && slots.every((p) => Math.sign(p.z) === vDoor), [...new Set(slots.map((p) => fmt(p.z, 2)))].join(', '));
  const minX = Math.min(...slots.map((p) => Math.abs(p.x)));
  rep.check('S7-08', 'no slot centre within 0.734 m of x = 0, so the lane between tool joints is at least 1.3 m', minX >= 0.734 && 2 * minX - 0.168 >= 1.3, `closest |x| ${fmt(minX)}, lane ${fmt(2 * minX - 0.168)} m`);
});

/* ---------------- S7-11 label table, reset, purity ---------------- */
let STEP_LABELS = null;
try { STEP_LABELS = (await import('../src/sim/stepLabels.js')).STEP_LABELS; } catch { STEP_LABELS = null; }
/**
 * The label checker: every recorded step end against the table. Returns the labels not in the table,
 * the failures (wrong activity, end condition false, end-of-run condition false) and the labels seen.
 */
function checkStepEnds(ends, table) {
  const byText = new Map(Object.values(table).map((e) => [e.text, e]));
  const unknown = new Set();
  const failed = [];
  const seen = new Set();
  let runEnds = 0;
  for (const e of ends) {
    const entry = byText.get(e.label);
    if (!entry) { unknown.add(e.label); continue; }
    seen.add(e.label);
    if (entry.activity !== e.act) failed.push(`"${e.label}" ran as ${e.act}, table says ${entry.activity}`);
    else if (typeof entry.end !== 'function' || !entry.end(e.s, e.b)) failed.push(`"${e.label}" end condition false`);
    else if (e.runEnd && entry.endRun) { runEnds++; if (!entry.endRun(e.s, e.b)) failed.push(`"${e.label}" end-of-run condition false`); }
  }
  return { unknown, failed, seen, runEnds };
}
guard('S7-11', 'step label table', () => {
  if (!STEP_LABELS) return rep.check('S7-11', 'step label table src/sim/stepLabels.js exists', false, 'missing');
  const { unknown, failed, seen, runEnds } = checkStepEnds(stepEnds, STEP_LABELS);
  const noRow = Object.values(STEP_LABELS).filter((e) => !(row(e.activity).screen > 0)).map((e) => e.activity);
  rep.check('S7-11', 'every step label run is in the label table, runs as its table activity, and its end condition holds at the end of the step', stepEnds.length > 500 && unknown.size === 0 && failed.length === 0 && noRow.length === 0,
    `${stepEnds.length} step ends, ${seen.size} labels, ${runEnds} end-of-run conditions; unknown: ${[...unknown].slice(0, 3).join(' | ') || 'none'}; failed: ${failed.slice(0, 3).join(' | ') || 'none'}; activities with no table row: ${[...new Set(noRow)].join(', ') || 'none'}`);
  // fix round 1: every label in the table reaches the end of a step in these runs, so every end condition is evaluated
  const never = Object.entries(STEP_LABELS).filter(([, e]) => !seen.has(e.text)).map(([k]) => k);
  rep.check('S7-11', 'every label in the table reaches the end of a step in the runs (every end condition is evaluated)', never.length === 0,
    never.length ? `never ended: ${never.join(', ')}` : `${Object.keys(STEP_LABELS).length} of ${Object.keys(STEP_LABELS).length} labels`);
  // fix round 1: the self test passes fake step ends through the checker itself
  const real = stepEnds.find((e) => e.label === STEP_LABELS.lowerIntoMousehole.text);
  const fakeLabel = { label: 'Lower the joint into the mousehole quickly', act: 'buildStand', s: real?.s, b: real?.b };
  const fakeEnd = real && { ...real, s: { ...real.s, q: real.s.q + 0.6 } };
  const t1 = checkStepEnds([fakeLabel], STEP_LABELS);
  const t2 = fakeEnd ? checkStepEnds([fakeEnd], STEP_LABELS) : { failed: [] };
  const t3 = real ? checkStepEnds([real], STEP_LABELS) : { failed: ['no real step end'] };
  rep.check('S7-11', 'the label checker rejects a label not in the table, and an end state 0.6 m short of the mousehole, and accepts the real end',
    t1.unknown.size === 1 && t2.failed.length === 1 && t3.failed.length === 0 && t3.unknown.size === 0,
    `made-up label: ${t1.unknown.size} unknown; joint stopped 0.6 m high: ${t2.failed.join(' | ') || 'accepted'}; real end: ${t3.failed.join(' | ') || 'accepted'}`);
  rep.check('S7-11', 'step labels have no em dashes', Object.values(STEP_LABELS).every((e) => !/\u2014/.test(e.text)), '');
});
guard('S7-11', 'reset and purity', () => {
  const a = makeRig();
  const b = makeRig();
  const fresh = JSON.stringify(a.state) === JSON.stringify(b.state);
  b.setMode('drilling');
  run(b, { maxTime: 50, stopWhenIdle: false });
  if (b.reset) b.reset();
  const again = !!b.reset && JSON.stringify(a.state) === JSON.stringify(b.state);
  rep.check('S7-11', 'two resets give deep-equal state (fresh, and reset after running)', fresh && again, `fresh ${fresh}, after reset ${again}`);
  const dir = path.join(ROOT, 'src/sim');
  const bad = [];
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const txt = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const pat of [/\bMesh\b/, /\bdocument\./, /\bwindow\./, /\bperformance\./, /Geometry\(/, /Material\(/, /requestAnimationFrame/]) if (pat.test(txt)) bad.push(`${f}: ${pat}`);
  }
  rep.check('S7-11', 'src/sim has no meshes, geometry, materials or browser APIs', bad.length === 0, bad.join(', ') || `${files.length} files`);
});

/* ---------------- S7-12 live from the simulated feed ---------------- */
let LIVE = null;
try {
  LIVE = { ...(await import('../src/telemetry/validator.js')), ...(await import('../src/telemetry/liveDriver.js')), ...(await import('./lib/rig-feed.mjs')) };
} catch (e) { LIVE = null; }
function liveRun(program, until, seconds = 900) {
  const { TelemetryValidator, LiveDriver, RigFeed } = LIVE;
  const feed = new RigFeed({ program, seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  const ticks = [];
  const feedBad = [];
  // model against simulator on every tick, by the feed's phase (drilling, trip, tripIn)
  const gap = {};
  let now = 0;
  let next = 0;
  for (let i = 0; i < seconds * 30; i++) {
    feed.step(DT);
    now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      const fs_ = feed.state;
      if (!(near(m.bitDepth, fs_.bitDepth, 0.01) && near(m.holeDepth, fs_.holeDepth, 0.01) && Math.abs(m.flow - fs_.flow) <= 50 && Math.abs(m.spp - fs_.spp) <= 300)) {
        feedBad.push(`t ${fmt(now / 1000, 1)}: feed ${m.bitDepth}/${m.holeDepth}/${m.flow}/${m.spp} vs sim ${fmt(fs_.bitDepth)}/${fmt(fs_.holeDepth)}/${fmt(fs_.flow, 0)}/${fmt(fs_.spp, 0)}`);
      }
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    }
    rig.update(DT, now);
    ticks.push(snap(rig, now / 1000));
    // from the first sample on (before it the model has nothing to mirror)
    if (now > 200) {
      const ph = feed.current;
      const g = gap[ph] || (gap[ph] = { bit: 0, hole: 0, n: 0, at: '' });
      const db = Math.abs(rig.state.bitDepth - feed.state.bitDepth);
      const dh = Math.abs(rig.state.holeDepth - feed.state.holeDepth);
      g.n++;
      if (db > g.bit) { g.bit = db; g.at = `t ${fmt(now / 1000, 1)}`; }
      g.hole = Math.max(g.hole, dh);
    }
    if (until(feed, rig)) break;
  }
  return { ticks, feedBad, gap };
}
// Live mirror limits (fix round 1), from the largest gaps measured on this build with the 5 Hz feed:
// drilling bit 0.172 m and hole 0.160 m (wash down and the tag, where the model lags one sample);
// tripping (trip out and trip in) bit 0.40 m (a sample at the on-screen pulling speed) and hole 0.
// The limits leave room for one more sample of lag and stay no looser than 0.5 m.
const MIRROR = {
  drilling: { bit: 0.25, hole: 0.25 },
  trip: { bit: 0.5, hole: 0.05 },
  tripIn: { bit: 0.5, hole: 0.05 },
};
function mirrorCheck(name, r, phases) {
  const parts = [];
  let ok = true;
  for (const ph of phases) {
    const g = r.gap[ph];
    const lim = MIRROR[ph];
    if (!g || g.n < 300) { ok = false; parts.push(`${ph}: ${g ? g.n : 0} ticks`); continue; }
    if (!(g.bit <= lim.bit && g.hole <= lim.hole)) ok = false;
    parts.push(`${ph}: bit ${fmt(g.bit)} m (limit ${lim.bit}, worst at ${g.at}), hole ${fmt(g.hole)} m (limit ${lim.hole}), ${g.n} ticks`);
  }
  rep.check('S7-12', `${name}: the model's bit depth and hole depth follow the simulator's on every tick (drilling: bit and hole within ${MIRROR.drilling.bit} m; tripping: bit within ${MIRROR.trip.bit} m, hole within ${MIRROR.trip.hole} m)`, ok, parts.join('; '));
}
guard('S7-12', 'live from the simulated feed', () => {
  if (!LIVE) return rep.check('S7-12', 'live modules load', false, 'import failed');
  for (const [program, until] of [['drilling', (f) => f.state.connections >= 2], ['trip', (f) => f.state.standsRacked >= 3]]) {
    const r = liveRun(program, until);
    const d = new DepthRules();
    for (const x of r.ticks) d.tick(x);
    rep.check('S7-01', `Live ${program} from the simulated feed: depth rules on every tick`, d.ok && r.ticks.length > 1000, d.summary());
    const worst = Math.max(...r.ticks.map((x) => x.hole - x.bit < -0.001 ? x.bit - x.hole : -Infinity));
    rep.check('S7-12', `Live ${program}: the feed takes bit depth, hole depth, flow and pressure from the simulator, and the model bit is never more than 0.001 m below the hole`,
      r.feedBad.length === 0 && worst === -Infinity && r.ticks.some((x) => x.flow > 1000) && r.ticks.every((x) => Number.isFinite(x.bit)),
      `${r.feedBad.slice(0, 2).join('; ') || 'feed matches the simulator'}; ${worst === -Infinity ? 'bit never below the hole' : `bit ${fmt(worst, 4)} m below the hole`}`);
    mirrorCheck(`Live ${program}`, r, [program]);
  }
  // the whole cycle: drilling, trip out, trip in and back to drilling
  const seen = [];
  const rc = liveRun('cycle', (f) => { if (seen[seen.length - 1] !== f.current) seen.push(f.current); return seen.length >= 4; }, 4000);
  mirrorCheck('Live cycle (drilling, trip out, trip in)', rc, ['drilling', 'trip', 'tripIn']);
  const cyc = new LIVE.RigFeed({ program: 'cycle', seed: 7 });
  const order = [cyc.current];
  for (let i = 0; i < 30 * 9000 && order.length < 4; i++) { cyc.step(DT); if (cyc.current !== order[order.length - 1]) order.push(cyc.current); }
  rep.check('S7-12', 'simulated feed cycle runs Drilling, Trip out, Trip in, Drilling', order.join(',') === 'drilling,trip,tripIn,drilling', order.join(' > '));
});

if (controllerMissing) console.log(`note: ${controllerMissing}`);
process.exit(rep.print() ? 1 : 0);
