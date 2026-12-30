// Shared code for the stage 7 part B1 checks (scripts/stage71-slips.mjs, scripts/stage71-roughneck.mjs,
// scripts/stage71-hydraulics.mjs): handled pipe as makeTubular draws it, exact and lower-bound
// distances, the skip key rounding, and the contract's runs (inputs.runs and inputs.extra) with the
// check that each run reached its end state. Pipe sizes are held here, not read from the simulator.
import * as THREE from 'three';
import { makeRig, run, DT, fmt, L } from './stage7-harness.mjs';
import { TelemetryValidator } from '../../src/telemetry/validator.js';
import { LiveDriver } from '../../src/telemetry/liveDriver.js';
import { RigFeed } from './rig-feed.mjs';

/* ---------------- handled pipe (contract inputs.pipe) ---------------- */
export const PIPE_R = 0.127 / 2;
export const TJ_R = 0.168 / 2;
export const BOX_LEN = 0.42;
export const PIN_LEN = 0.30;
export const JOINT_LEN = 9.5;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const DOWN = V(0, -1, 0);

/** Pipe pieces { name, a, b, r } of a tubular: the body, then a box and a pin tool joint for each joint. */
export function pipePieces(name, top, axis, len, cut = false) {
  const at = (d) => top.clone().addScaledVector(axis, Math.min(len, d));
  const out = [{ name, a: at(0), b: at(len), r: PIPE_R }];
  for (let t = 0; t < len - 1e-9; t += JOINT_LEN) {
    out.push({ name: `${name} tool joint`, a: at(t), b: at(t + BOX_LEN), r: TJ_R });
    const bot = t + JOINT_LEN;
    if (bot <= len + 1e-6) out.push({ name: `${name} tool joint`, a: at(bot - PIN_LEN), b: at(bot), r: TJ_R });
    else if (!cut) out.push({ name: `${name} tool joint`, a: at(Math.max(t, len - PIN_LEN)), b: at(len), r: TJ_R });
  }
  return out;
}
/** All handled pipe: stand, single, build and the string above the rotary table. */
export function handledPipe(s) {
  const out = [];
  for (const k of ['stand', 'single', 'build']) { const t = s[k]; if (t) out.push(...pipePieces(k, t.top, t.axis, t.len)); }
  if (s.stringTopY > L.rotaryTopY) out.push(...pipePieces('string', V(0, s.stringTopY, 0), DOWN, s.stringTopY - L.rotaryTopY, true));
  return out;
}

/* ---------------- distances ---------------- */
const _ab = V(), _ap = V(), _q = V();
export function segDist(p, a, b) {
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const k = l2 > 0 ? Math.min(1, Math.max(0, _ap.subVectors(p, a).dot(_ab) / l2)) : 0;
  return p.distanceTo(_q.copy(a).addScaledVector(_ab, k));
}
/** Gap from point p to a flat-ended cylinder piece { a, b, r } (negative inside). */
export function cylGap(p, pc) {
  _ab.subVectors(pc.b, pc.a);
  const len = _ab.length();
  _ab.divideScalar(len || 1);
  _ap.subVectors(p, pc.a);
  const t = _ap.dot(_ab);
  const rad = Math.sqrt(Math.max(0, _ap.lengthSq() - t * t));
  const dr = rad - pc.r;
  const dt = t < 0 ? -t : t > len ? t - len : 0;
  if (dt === 0) return dr > 0 ? dr : Math.max(dr, -t, t - len);
  return dr > 0 ? Math.hypot(dr, dt) : dt;
}
const _u = V(), _v = V(), _w0 = V();
/** Distance between segments a0..a1 and b0..b1. Handles zero-length segments (a = b), so it never gives NaN for them. */
export function segSeg(a0, a1, b0, b1) {
  _u.subVectors(a1, a0); _v.subVectors(b1, b0); _w0.subVectors(a0, b0);
  const A = _u.dot(_u), B = _u.dot(_v), C = _v.dot(_v), Dd = _u.dot(_w0), E = _v.dot(_w0);
  let s, t;
  if (A < 1e-18 && C < 1e-18) { s = 0; t = 0; }
  else if (A < 1e-18) { s = 0; t = Math.min(1, Math.max(0, E / C)); }
  else if (C < 1e-18) { t = 0; s = Math.min(1, Math.max(0, -Dd / A)); }
  else {
    const den = A * C - B * B;
    s = den > 1e-18 ? Math.min(1, Math.max(0, (B * E - C * Dd) / den)) : 0;
    t = (B * s + E) / C;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -Dd / A)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (B - Dd) / A)); }
  }
  const dx = _w0.x + s * _u.x - t * _v.x, dy = _w0.y + s * _u.y - t * _v.y, dz = _w0.z + s * _u.z - t * _v.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const GRt = (Math.sqrt(5) - 1) / 2;
/** Least value of f on [lo, hi] for a convex f (golden section, both ends included). */
export function golden(f, lo, hi, it = 40) {
  let a = lo, b = hi, c = b - GRt * (b - a), d = a + GRt * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < it; i++) { if (fc < fd) { b = d; d = c; fd = fc; c = b - GRt * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + GRt * (b - a); fd = f(d); } }
  return Math.min(fc, fd, f(lo), f(hi));
}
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
