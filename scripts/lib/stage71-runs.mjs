// Shared code for the stage 7 part B1 checks (scripts/stage71-slips.mjs, scripts/stage71-roughneck.mjs,
// scripts/stage71-hydraulics.mjs): handled pipe as makeTubular draws it, exact and lower-bound
// distances, the skip key rounding, and the contract's runs (inputs.runs and inputs.extra) with the
// check that each run reached its end state. Pipe sizes are held here, not read from the simulator.
import { makeRig, run, DT, fmt, L } from './stage7-harness.mjs';
import { TelemetryValidator } from '../../src/telemetry/validator.js';
import { LiveDriver } from '../../src/telemetry/liveDriver.js';
import { RigFeed } from './rig-feed.mjs';
import { pipePieces as _pipePieces, handledPipe as _handledPipe } from './stage7-geometry.mjs';

export { PIPE_R, TJ_R, BOX_LEN, PIN_LEN, JOINT_LEN, V, DOWN, segDist, cylGap, segSeg, golden } from './stage7-geometry.mjs';

/* ---------------- handled pipe (contract inputs.pipe) ---------------- */
/** Pipe pieces { name, a, b, r } of a tubular: the body, then a box and a pin tool joint for each joint. */
export const pipePieces = (name, top, axis, len, cut = false) => _pipePieces(name, top, axis, len, cut, true);
/** All handled pipe: stand, single, build and the string above the rotary table. */
export const handledPipe = (s) => _handledPipe(s, L.rotaryTopY, true);

/* ---------------- distances ---------------- */
/** Throw on a distance that is not a finite number: a NaN would hide a clash. */
export function finite(d, what) {
  if (!Number.isFinite(d)) throw new Error(`non-finite distance (${d}) ${what}`);
  return d;
}

/* ---------------- skip keys ---------------- */
// Measurements are keyed only on what they depend on, rounded so finely that a skipped pose is
// within the key error of one already measured (each check states its own key error).
export const k6 = (n) => n.toFixed(6), k5 = (n) => n.toFixed(5), k4 = (n) => n.toFixed(4);

/* ---------------- the contract's runs ---------------- */
// Run names, in order. MAIN marks inputs.runs (the built-in runs); the rest are inputs.extra.
export const RUN_NAMES = {
  drilling: 'Drilling from reset through 2 connections',
  tripOut: 'Trip out from reset until the setback is full',
  tripIn: 'Trip in from there until the bit is back on bottom',
  tripOut8: 'Trip out from reset stopped after 8 stands are racked',
  build: 'Then Build stands until 1 stand is built and racked',
  idle: 'Idle manual hoist 9.35 to 39.8 to 20 m from reset',
  switches: 'The 12 mode switches out of Drilling in the clearance check',
  liveDrilling: 'Live drilling from the RigFeed simulator, seed 7',
  liveTrip: 'Live trip from the RigFeed simulator, seed 7',
};
export const WANT_RUNS = ['Drilling', 'Trip out from reset until', 'Trip in', 'stopped after 8', 'Build stands', 'Idle', 'switches', 'Live drilling', 'Live trip'];
const offBottom = (s) => s.holeDepth - s.bitDepth;

/**
 * Run every contract run wanted by `want(name)`. For each run, `newRec(name, main)` makes a record
 * and `onTick(rec, rig, label)` measures one tick. `onRestart(rec)` is called when a run starts a
 * new rig part way (the mode switches), so no movement is measured across it. Each record gets
 * rec.end = { ok, text } for its end state. Returns the records in run order.
 */
export function runContract({ want = () => true, newRec, onTick, onRestart = () => {} }) {
  const recs = [];
  const endState = (rec, ok, text) => { rec.end = { ok: !!ok, text }; };
  const go = (rec, rig, mode, maxTime, stop) => { rig.setMode(mode); run(rig, { maxTime, until: (r, g) => stop(g), onTick: (r, g) => onTick(rec, g, r.label) }); };
  if (want('Drilling')) {
    const rec = newRec(RUN_NAMES.drilling, true);
    const rig = makeRig();
    go(rec, rig, 'drilling', 900, (g) => g.state.connections >= 2);
    endState(rec, rig.state.connections >= 2, `connections ${rig.state.connections}`);
    recs.push(rec);
  }
  if (want('Trip')) {
    const rig = makeRig();
    let rec = newRec(RUN_NAMES.tripOut, true);
    go(rec, rig, 'hoisting', 9000, (g) => !!g.state.halt);
    endState(rec, /Setback full/.test(rig.state.halt || '') && rig.state.setback.every(Boolean), `halt "${(rig.state.halt || 'none').slice(0, 40)}", setback ${rig.state.setback.filter(Boolean).length}/${rig.state.setback.length}`);
    recs.push(rec);
    rec = newRec(RUN_NAMES.tripIn, true);
    go(rec, rig, 'tripIn', 9000, () => false);
    endState(rec, !rig.busy && rig.state.connected && offBottom(rig.state) <= 0.6, `busy ${rig.busy}, connected ${rig.state.connected}, off bottom ${fmt(offBottom(rig.state), 2)} m`);
    recs.push(rec);
  }
  if (want('Build')) {
    const rig = makeRig();
    let rec = newRec(RUN_NAMES.tripOut8, true);
    go(rec, rig, 'hoisting', 4000, (g) => g.state.standsRacked >= 8);
    endState(rec, rig.state.standsRacked >= 8, `racked ${rig.state.standsRacked}`);
    recs.push(rec);
    const set0 = rig.state.setback.filter(Boolean).length;
    rec = newRec(RUN_NAMES.build, true);
    go(rec, rig, 'pipe', 2500, (g) => g.state.standsBuilt >= 1 && !g.state.stand && !g.state.build);
    const s = rig.state;
    endState(rec, s.standsBuilt >= 1 && !s.stand && !s.build && s.setback.filter(Boolean).length > set0, `built ${s.standsBuilt}, setback ${set0} to ${s.setback.filter(Boolean).length}`);
    rec.buildRun = true;
    recs.push(rec);
  }
  if (want('Idle')) {
    const rec = newRec(RUN_NAMES.idle, false);
    const rig = makeRig();
    const seen = [];
    for (const y of [9.35, 39.8, 20]) {
      rig.setHoistTarget(y);
      run(rig, { maxTime: 240, stopWhenIdle: false, onTick: (r, g) => onTick(rec, g, r.label), until: (r, g) => Math.abs(g.state.q - g.hoistTarget) < 1e-6 });
      seen.push(rig.state.q);
    }
    endState(rec, Math.abs(seen[1] - 39.8) < 1e-6 && Math.abs(seen[2] - 20) < 1e-6 && seen[0] > 9.35, `reached ${seen.map((v) => fmt(v, 2)).join(' ')} m`);
    recs.push(rec);
  }
  if (want('switch')) {
    const rec = newRec(RUN_NAMES.switches, false);
    let ok = 0;
    for (const next of ['hoisting', 'pipe']) for (const at of [20, 45, 75, 120, 160, 210]) {
      const rig = makeRig();
      rig.setMode('drilling');
      run(rig, { maxTime: at, stopWhenIdle: false, onTick: (r, g) => onTick(rec, g, r.label) });
      rig.setMode(next);
      const c0 = rig.state.standsRacked + rig.state.standsBuilt;
      run(rig, { maxTime: 1200, onTick: (r, g) => onTick(rec, g, r.label), until: (r, g) => g.refusal || r.racked + r.built - c0 >= 2 });
      if (rig.refusal || rig.state.standsRacked + rig.state.standsBuilt - c0 >= 2) ok++;
      onRestart(rec);
    }
    endState(rec, ok === 12, `${ok}/12 switches handled 2 stands or were refused`);
    recs.push(rec);
  }
  if (want('Live')) {
    for (const [program, stop] of [['drilling', (f) => f.state.connections >= 4], ['trip', (f) => f.state.standsRacked >= 4]]) {
      const rec = newRec(program === 'drilling' ? RUN_NAMES.liveDrilling : RUN_NAMES.liveTrip, false);
      const feed = new RigFeed({ program, seed: 7 });
      const v = new TelemetryValidator();
      const rig = makeRig();
      rig.live = new LiveDriver(v);
      rig.setMode('live');
      let now = 0, next = 0, n = 0;
      for (; n < 1500 * 30; n++) {
        feed.step(DT); now += DT * 1000;
        if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
        rig.update(DT, now);
        onTick(rec, rig, rig.state.label);
        if (stop(feed)) break;
      }
      endState(rec, stop(feed), `${n} ticks, feed connections ${feed.state.connections}, racked ${feed.state.standsRacked}`);
      recs.push(rec);
    }
  }
  return recs;
}

/** Name of the step running on a rig this tick ('' when no program step runs, as in Live). */
export function stepKey(rig) {
  return rig.seq && rig.seq.active && rig.seq.step ? rig.seq.step.key || '' : '';
}

/** Problems with the run list: a run in inputs.runs or inputs.extra that was not measured. */
export function lostRuns(recs) {
  return WANT_RUNS.filter((w) => !recs.some((r) => r.name.includes(w)));
}
