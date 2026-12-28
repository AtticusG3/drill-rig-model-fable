// Stage 7 part B1 elevator check (contract B1-01 and B1-02). Measures the elevator shape from the
// shared pure function src/sim/elevatorShape.js against handled pipe on every tick of the contract's
// runs (inputs.runs) and extra runs (inputs.extra). Pipe sizes are held here, not read from the
// simulator. Main's elevator is ported below as a labelled reference, measured by the same code.
//
//   node scripts/stage71-elevator.mjs [--only <run name part>] [--steps <file>]
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
import { makeRig, run, DT, fmt, L, RS } from './lib/stage7-harness.mjs';
import { elevatorShape, ELEVATOR_REQUIRED_PARTS } from '../src/sim/elevatorShape.js';
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { RigFeed } from './lib/rig-feed.mjs';
import { partGapWith } from './lib/elevator-gap.mjs';
let idleFloor = null;

const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ONLY = argOf('--only');
const STEPS_OUT = argOf('--steps');

/* ---------------- pipe sizes (contract inputs.pipe), held by the check ---------------- */
const PIPE_R = 0.127 / 2;
const TJ_R = 0.168 / 2;
const BOX_LEN = 0.42;
const PIN_LEN = 0.30;
const JOINT_LEN = 9.5;
const CLEAR = 0.010;        // B1-01 clearance
const GRIP_OVERLAP = 0.002; // B1-01 gripping faces, closed
const CLOSED = 0.999;
const TURN_MAX = 5;         // deg per tick, B1-02
const BORE = [0.130, 0.160];
const MAIN_OVERLAP = 0.10;
const DEG = 180 / Math.PI;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);

/**
 * Pipe pieces (segment a..b and radius) for a tubular from `top` along `axis` for `len`, as
 * makeTubular draws it: a box at the top of each joint and a pin at its bottom. With `cut` the
 * tubular is the string above the rotary table: it is cut at the table, so its lower end is not a
 * pin, and each joint below the top meets the next one (pin above, box below).
 */
function pipePieces(name, top, axis, len, cut = false) {
  const at = (d) => top.clone().addScaledVector(axis, Math.min(len, d));
  const out = [{ name, a: at(0), b: at(len), r: PIPE_R }];
  for (let t = 0; t < len - 1e-9; t += JOINT_LEN) {
    out.push({ name, a: at(t), b: at(t + BOX_LEN), r: TJ_R });
    const bot = t + JOINT_LEN;
    if (bot <= len + 1e-6) out.push({ name, a: at(bot - PIN_LEN), b: at(bot), r: TJ_R });
    else if (!cut) out.push({ name, a: at(Math.max(t, len - PIN_LEN)), b: at(len), r: TJ_R });
  }
  return out;
}
/** Handled pipe: stand, single, build, and the string above the rotary table. */
function handledPipe(s) {
  const out = [];
  for (const k of ['stand', 'single', 'build']) { const t = s[k]; if (t) out.push(...pipePieces(k, t.top, t.axis, t.len)); }
  if (s.stringTopY > L.rotaryTopY) out.push(...pipePieces('string', V(0, s.stringTopY, 0), DOWN, s.stringTopY - L.rotaryTopY, true));
  return out;
}

/* ---------------- distances ---------------- */
const _ab = V(), _ap = V(), _q = V();
function segDist(p, a, b) {
  _ab.subVectors(b, a);
  const l2 = _ab.lengthSq();
  const k = l2 > 0 ? Math.min(1, Math.max(0, _ap.subVectors(p, a).dot(_ab) / l2)) : 0;
  return p.distanceTo(_q.copy(a).addScaledVector(_ab, k));
}
const _d = V();
function pointBoxDist(p, bx) {
  _d.subVectors(p, bx.centre);
  let s2 = 0;
  for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(_d.dot(bx.axes[i])) - bx.half[i]); s2 += e * e; }
  return Math.sqrt(s2);
}
const GR = (Math.sqrt(5) - 1) / 2;
/** Minimum of a convex function on [lo, hi] by golden section. */
function golden(f0, lo, hi, it = 40) {
  let bad = false;   // any evaluation that is not a finite number makes the result NaN
  const f = (x) => { const v = f0(x); if (!Number.isFinite(v)) bad = true; return v; };
  let a = lo, b = hi, c = b - GR * (b - a), d = a + GR * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < it; i++) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - GR * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + GR * (b - a); fd = f(d); }
  }
  const m = Math.min(fc, fd, f(lo), f(hi));
  return bad ? NaN : m;
}
const _pt = V();
function arcPoint(pr, a, out = _pt) {
  return out.copy(pr.centre).addScaledVector(pr.u, pr.radius * Math.cos(a)).addScaledVector(pr.v, pr.radius * Math.sin(a));
}
/** Sample points of a ring segment's swept profile (world). */
function ringPoints(pr) {
  if (pr._pts) return pr._pts;
  const pts = [];
  const NA = 32;
  const prof = pr.profile;
  for (let i = 0; i <= NA; i++) {
    const a = pr.a0 + (pr.a1 - pr.a0) * (i / NA);
    const dir = V().addScaledVector(pr.u, Math.cos(a)).addScaledVector(pr.v, Math.sin(a));
    for (let e = 0; e < prof.length; e++) {
      const [r0, h0] = prof[e];
      const [r1, h1] = prof[(e + 1) % prof.length];
      for (let k = 0; k < 4; k++) {
        const f = k / 4;
        pts.push(pr.centre.clone().addScaledVector(dir, r0 + (r1 - r0) * f).addScaledVector(pr.n, h0 + (h1 - h0) * f));
      }
    }
  }
  pr._pts = pts;
  return pts;
}
/** Bounding sphere of a primitive: centre and radius. */
function primBound(pr) {
  if (pr.type === 'box') return { c: pr.centre, r: Math.hypot(...pr.half) };
  if (pr.type === 'arc') return { c: pr.centre, r: pr.radius + pr.tube };
  // every profile point lies within hypot(r, h) of the centre: an upper bound, so far pieces are
  // still only skipped when they are truly far
  let r = 0;
  for (const [r0, h] of pr.profile) r = Math.max(r, Math.hypot(r0, h));
  return { c: pr.centre, r };
}
/** Gap from point p to a flat-ended cylinder piece (negative inside). */
function cylGap(p, pc) {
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
/** Gap (m, negative is overlap) between a primitive and one pipe piece. */
function primGap(pr, pc) {
  // boxes: the pipe piece as a capsule (rounded ends), which can only report a smaller gap
  if (pr.type === 'box') return golden((t) => pointBoxDist(_q.copy(pc.a).lerp(pc.b, t), pr) , 0, 1) - pc.r;
  if (pr.type === 'arc') {
    const N = 64;
    let best = Infinity, bi = 0;
    for (let i = 0; i <= N; i++) {
      const a = pr.a0 + (pr.a1 - pr.a0) * (i / N);
      const d = cylGap(arcPoint(pr, a), pc);
      if (!Number.isFinite(d)) return NaN;
      if (d < best) { best = d; bi = i; }
    }
    const step = (pr.a1 - pr.a0) / N;
    const lo = Math.max(pr.a0, pr.a0 + (bi - 1) * step), hi = Math.min(pr.a1, pr.a0 + (bi + 1) * step);
    best = Math.min(best, golden((a) => cylGap(arcPoint(pr, a, V()), pc), lo, hi, 30));
    return best - pr.tube;
  }
  let best = Infinity;
  for (const p of ringPoints(pr)) best = Math.min(best, cylGap(p, pc));
  return best;
}
/** Smallest gap from a part to the pipe pieces; far pieces give a lower bound from bounding spheres.
 * The loop is the one shared with the clearance check; a non-finite primitive gives NaN. */
function partGap(part, pieces) {
  return partGapWith(part, pieces, primGap, primBound);
}

/* ---------------- main's elevator (labelled reference, not the shape under test) ---------------- */
// Ported from src/rig/topDrive.js lines 137 to 156 (shape) and the bore rule of applyView in
// src/animations.js at be17ff7. Local +y is the bore; the fixed half spans z >= 0, the gate is hinged
// at (-0.2, 0, 0) and swings (1 - closed) * 1.9 rad about y. No pipe handler turn.
function mainBore(s) {
  if (s.stand && (s.stand.latched || (s.elevator > 0.5 && s.stand.attach === 'none' && s.stand.axis.y < -0.999))) return s.stand.axis;
  if (s.single && (s.single.latched || (s.elevator > 0.5 && s.single.attach === 'none' && s.single.axis.y < -0.999))) return s.single.axis;
  if (s.build && s.build.latched) return s.build.axis;
  if (s.stringInElevator || (s.elevator > 0.5 && s.connected)) return DOWN;
  return null;
}
function mainShape(s) {
  const E = RS.elevatorPoint(s.q, s.linkTilt, V());
  const b = mainBore(s);
  const up = b ? b.clone().negate() : V(0, s.q + L.linkPivotLocal - E.y, -E.z).normalize();
  const x = V(1, 0, 0);
  const z = V().crossVectors(x, up).normalize();
  const w = (lx, ly, lz) => E.clone().addScaledVector(x, lx).addScaledVector(up, ly).addScaledVector(z, lz);
  const d = (lx, ly, lz) => V().addScaledVector(x, lx).addScaledVector(up, ly).addScaledVector(z, lz).normalize();
  const th = (1 - s.elevator) * 1.9;
  const ry = (px, pz) => [px * Math.cos(th) + pz * Math.sin(th), -px * Math.sin(th) + pz * Math.cos(th)];
  const bx = (c, half, axes = [x, up, z]) => ({ type: 'box', centre: c, axes, half });
  const [gcx, gcz] = ry(0.2, 0);
  const [gux, guz] = ry(1, 0);
  const [gvx, gvz] = ry(0, -1);
  const [lx, lz] = ry(0.4, 0.02);
  return { parts: [
    { name: 'body', kind: 'body', prims: [{ type: 'arc', centre: E.clone(), u: x.clone(), v: z.clone(), a0: 0, a1: Math.PI, radius: 0.2, tube: 0.075 }, bx(w(0, -0.1, 0.2), [0.18, 0.03, 0.1])] },
    { name: 'gate', kind: 'door', prims: [{ type: 'arc', centre: w(-0.2 + gcx, 0, gcz), u: d(gux, 0, guz), v: d(gvx, 0, gvz), a0: 0, a1: Math.PI, radius: 0.2, tube: 0.075 }] },
    { name: 'latch', kind: 'latch', prims: [bx(w(-0.2 + lx, 0, lz), [0.06, 0.06, 0.06], [d(gux, 0, guz), up, d(-gvx, 0, -gvz)])] },
    { name: 'earLeft', kind: 'ear', prims: [bx(w(-0.34, 0.02, 0), [0.1, 0.08, 0.07])] },
    { name: 'earRight', kind: 'ear', prims: [bx(w(0.34, 0.02, 0), [0.1, 0.08, 0.07])] },
  ] };
}

/* ---------------- per-run record ---------------- */
function quatOf(f) {
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.x, f.y, f.z));
}
function newRec(name) {
  return { name, ticks: 0, weightTicks: 0, minGap: Infinity, minAt: '', maxTurn: 0, turnAt: '', mainMin: Infinity, mainAt: '',
    fails: [], missing: new Set(), bores: [Infinity, -Infinity], lowFails: 0, lowMin: Infinity, prevQ: null, end: null };
}
const fail = (rec, msg) => { if (rec.fails.length < 12) rec.fails.push(msg); else rec.failsMore = (rec.failsMore || 0) + 1; };
const MEASURE_MAIN = !args.includes('--no-main');

/** Bore diameter on the drawn faces: twice the least distance from the bore axis to a face point. */
function boreOnFaces(shape) {
  const f = shape.frame;
  let r = Infinity;
  for (const p of shape.parts) {
    if (p.kind !== 'grip') continue;
    for (const pr of p.prims) for (const pt of ringPoints(pr)) {
      _ap.subVectors(pt, f.o);
      const h = _ap.dot(f.y);
      r = Math.min(r, Math.sqrt(Math.max(0, _ap.lengthSq() - h * h)));
    }
  }
  return 2 * r;
}

function measure(rec, s, label) {
  rec.ticks++;
  const shape = elevatorShape(s);
  const names = new Set(shape.parts.map((p) => p.name));
  for (const n of ELEVATOR_REQUIRED_PARTS) if (!names.has(n)) rec.missing.add(n);
  if (!shape.parts.some((p) => p.kind === 'grip')) rec.missing.add('gripping faces');
  const pieces = handledPipe(s);
  const closed = s.elevator >= CLOSED;
  for (const p of shape.parts) {
    const { gap, who } = partGap(p, pieces);
    if (pieces.length && !Number.isFinite(gap)) { fail(rec, `non-finite distance ${p.name} at "${label}"`); continue; }
    const grip = p.kind === 'grip';
    const limit = grip && closed ? -GRIP_OVERLAP : CLEAR;
    if (gap < limit - 1e-9) fail(rec, `${p.name} to ${who} ${fmt(gap)} m (limit ${limit}) elevator ${fmt(s.elevator)} at "${label}"`);
    // the smallest gap reported is that of the parts held to 0.010 m
    if (!(grip && closed) && gap < rec.minGap) { rec.minGap = gap; rec.minAt = `${p.name} to ${who}, "${label}"`; }
  }
  // brief rule: nothing lower than 0.06 m under the seat point within 0.3 m of the well centre. Held in
  // the elevator's own frame (down the bore, within 0.3 m of the bore axis), because a leaning ring
  // dips by its radius times the sine of the lean wherever it is. The world-frame figure is also
  // recorded for ticks with the seat over the well and within 1 m of the slip seat height.
  const seatY = shape.frame.o.y;
  const fr = shape.frame;
  const overWell = Math.hypot(fr.o.x, fr.o.z) < 0.05 && seatY < 9.7;
  for (const p of shape.parts) for (const pr of p.prims) {
    const pts = pr.type === 'ring' ? ringPoints(pr) : pr.type === 'arc' ? Array.from({ length: 25 }, (_, i) => arcPoint(pr, pr.a0 + (pr.a1 - pr.a0) * i / 24, V()))
      : [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => pr.centre.clone().addScaledVector(pr.axes[0], a * pr.half[0]).addScaledVector(pr.axes[1], b * pr.half[1]).addScaledVector(pr.axes[2], c * pr.half[2]))));
    const drop = pr.type === 'arc' ? pr.tube : 0;
    for (const pt of pts) {
      _ap.subVectors(pt, fr.o);
      const h = _ap.dot(fr.y);
      const rad = Math.sqrt(Math.max(0, _ap.lengthSq() - h * h));
      if (rad <= 0.3 + drop) {
        const lo = h - drop;
        if (lo < rec.lowMin) { rec.lowMin = lo; rec.lowAt = `${p.name}, "${label}"`; }
        if (lo < -0.06 - 1e-9) rec.lowFails++;
      }
      if (overWell && Math.hypot(pt.x, pt.z) <= 0.3 + drop) {
        const lw = pt.y - drop - seatY;
        rec.lowWorld = Math.min(rec.lowWorld ?? Infinity, lw);
        if (lw < -0.06 - 1e-9) rec.lowFails++;
      }
    }
  }
  // B1-02: weight, closed, bore, turn
  const weight = s.stringInElevator || ['stand', 'single', 'build'].some((k) => s[k] && s[k].latched);
  if (weight) {
    rec.weightTicks++;
    if (!closed) fail(rec, `B1-02 carrying weight with the elevator ${fmt(s.elevator)} at "${label}"`);
    const b = boreOnFaces(shape);
    rec.bores[0] = Math.min(rec.bores[0], b); rec.bores[1] = Math.max(rec.bores[1], b);
    if (!(b >= BORE[0] && b <= BORE[1])) fail(rec, `B1-02 closed bore ${fmt(b)} m at "${label}"`);
  }
  const q = quatOf(shape.frame);
  if (rec.prevQ) {
    const a = rec.prevQ.angleTo(q) * DEG;
    if (!Number.isFinite(a)) fail(rec, `non-finite turn at "${label}"`);
    if (a > rec.maxTurn) { rec.maxTurn = a; rec.turnAt = label; }
    if (a > TURN_MAX) fail(rec, `B1-02 turned ${fmt(a, 2)} deg in one tick at "${label}"`);
  }
  rec.prevQ = q;
  if (MEASURE_MAIN && pieces.length) {
    for (const p of mainShape(s).parts) {
      const { gap, who } = partGap(p, pieces);
      if (gap < rec.mainMin) { rec.mainMin = gap; rec.mainAt = `${p.name} to ${who}, "${label}"`; }
    }
  }
}

/* ---------------- runs ---------------- */
const recs = [];
const steps = [];
let phase = '';
const want = (name) => !ONLY || name.includes(ONLY);
function tick(rec) {
  return (r, g) => {
    measure(rec, g.state, r.label);
    const id = `${phase} | ${r.label}`;
    const last = steps[steps.length - 1];
    if (last && last[0] === id) last[1]++; else steps.push([id, 1]);
  };
}
const offBottom = (s) => s.holeDepth - s.bitDepth;
function endState(rec, ok, text) { rec.end = { ok: !!ok, text }; }
function go(rec, rig, name, mode, maxTime, stop) {
  phase = name;
  rig.setMode(mode);
  run(rig, { maxTime, until: (r, g) => stop(g), onTick: tick(rec) });
}

if (want('Drilling')) {
  const rec = newRec('Drilling from reset through 2 connections');
  const rig = makeRig();
  go(rec, rig, 'drilling', 'drilling', 900, (g) => g.state.connections >= 2);
  endState(rec, rig.state.connections >= 2, `connections ${rig.state.connections}`);
  recs.push(rec);
}
if (want('Trip')) {
  const rig = makeRig();
  let rec = newRec('Trip out from reset until the setback is full');
  go(rec, rig, 'trip out until full', 'hoisting', 9000, (g) => !!g.state.halt);
  endState(rec, /Setback full/.test(rig.state.halt || '') && rig.state.setback.every(Boolean), `halt "${(rig.state.halt || 'none').slice(0, 40)}", setback ${rig.state.setback.filter(Boolean).length}/${rig.state.setback.length}`);
  recs.push(rec);
  rec = newRec('Trip in from there until the bit is back on bottom');
  go(rec, rig, 'trip in', 'tripIn', 9000, () => false);
  endState(rec, !rig.busy && rig.state.connected && offBottom(rig.state) <= 0.6, `busy ${rig.busy}, connected ${rig.state.connected}, off bottom ${fmt(offBottom(rig.state), 2)} m`);
  recs.push(rec);
}
if (want('Build')) {
  const rig = makeRig();
  let rec = newRec('Trip out from reset stopped after 8 stands are racked');
  go(rec, rig, 'trip out 8', 'hoisting', 4000, (g) => g.state.standsRacked >= 8);
  endState(rec, rig.state.standsRacked >= 8, `racked ${rig.state.standsRacked}`);
  recs.push(rec);
  const set0 = rig.state.setback.filter(Boolean).length;
  rec = newRec('Then Build stands until 1 stand is built and racked');
  go(rec, rig, 'build stands', 'pipe', 2500, (g) => g.state.standsBuilt >= 1 && !g.state.stand && !g.state.build);
  const s = rig.state;
  endState(rec, s.standsBuilt >= 1 && !s.stand && !s.build && s.setback.filter(Boolean).length > set0, `built ${s.standsBuilt}, setback ${set0} to ${s.setback.filter(Boolean).length}`);
  recs.push(rec);
}
/* ---------------- extra runs (contract inputs.extra) ---------------- */
if (want('Idle')) {
  // the contract's hoist from reset: 9.35 m is below the manual floor there, because the bit reaches bottom
  const rec = newRec('Idle manual hoist 9.35 to 39.8 to 20 m from reset');
  const rig = makeRig();
  phase = 'idle hoist';
  const seen = [];
  for (const y of [9.35, 39.8, 20]) {
    rig.setHoistTarget(y);
    run(rig, { maxTime: 240, stopWhenIdle: false, onTick: tick(rec), until: (r, g) => Math.abs(g.state.q - g.hoistTarget) < 1e-6 });
    seen.push(rig.state.q);
  }
  // end state: the hoist reached each target it was allowed (the first is held at the bit-on-bottom floor)
  endState(rec, Math.abs(seen[1] - 39.8) < 1e-6 && Math.abs(seen[2] - 20) < 1e-6 && seen[0] > 9.35, `reached ${seen.map((v) => fmt(v, 2)).join(' ')} m, off bottom ${fmt(offBottom(rig.state), 2)} m`);
  recs.push(rec);
  idleFloor = seen[0];
}
if (want('Idle')) {
  // 9.35 m from a legal state with the bit well off bottom. Trip in has no safe point, so the state
  // is taken from a real run: trip out from reset stopped after 8 stands are racked (bit inside the
  // casing), then Trip in, which makes up to the string to fill the pipe at the shoe. The state on
  // the first tick of that circulation (string made up, no stand in hand, bit about 190 m off bottom)
  // is loaded with the controller's loadState, as the checks load saved states, and Idle is started
  // from it. The load tick sets the state directly, so no turn is measured across it.
  const rec = newRec('Idle manual hoist 9.35 to 39.8 to 20 m with the bit off bottom');
  const rig = makeRig();
  const r0 = rig.state.standsRacked;
  phase = 'idle setup';
  rig.setMode('hoisting');
  run(rig, { maxTime: 4000, until: (r, g) => { if (r.racked - r0 >= 8 && !g.seq.stopRequested) g.seq.requestStop(); return false; } });
  rig.setMode('tripIn');
  let saved = null;
  run(rig, { maxTime: 4000, until: (r, g) => { const s = g.state; if (s.connected && s.flow > 0 && !s.stand && !s.single && !s.build) saved = structuredClone(s); return !!saved; } });
  const fresh = makeRig();
  if (saved) fresh.loadState(saved);
  fresh.setMode('idle');
  run(fresh, { maxTime: 600, onTick: tick(rec) });
  const setup = saved ? `${fresh.state.connected ? 'made up' : 'in the slips'}, ${fmt(offBottom(fresh.state), 2)} m off bottom, floor ${fmt(fresh.manualFloor(), 2)} m` : 'no state saved';
  phase = 'idle hoist off bottom';
  const seen = [];
  for (const y of [9.35, 39.8, 20]) {
    fresh.setHoistTarget(y);
    run(fresh, { maxTime: 600, stopWhenIdle: false, onTick: tick(rec), until: (r, g) => Math.abs(g.state.q - g.hoistTarget) < 1e-6 });
    seen.push(fresh.state.q);
  }
  endState(rec, !!saved && [9.35, 39.8, 20].every((v, i) => Math.abs(seen[i] - v) < 1e-6), `setup ${setup}; reached ${seen.map((v) => fmt(v, 2)).join(' ')} m`);
  recs.push(rec);
}
if (want('switch')) {
  const rec = newRec('The 12 mode switches out of Drilling in the clearance check');
  let ok = 0;
  for (const next of ['hoisting', 'pipe']) for (const at of [20, 45, 75, 120, 160, 210]) {
    const rig = makeRig();
    phase = `switch ${next} at ${at}`;
    rig.setMode('drilling');
    run(rig, { maxTime: at, stopWhenIdle: false, onTick: tick(rec) });
    rig.setMode(next);
    const c0 = rig.state.standsRacked + rig.state.standsBuilt;
    run(rig, { maxTime: 1200, onTick: tick(rec), until: (r, g) => g.refusal || r.racked + r.built - c0 >= 2 });
    // end state as in the clearance check: two stands handled, or a refusal (Build stands below the shoe)
    if (rig.refusal || rig.state.standsRacked + rig.state.standsBuilt - c0 >= 2) ok++;
    rec.prevQ = null;   // each switch starts a new rig: no turn is measured across the restart
  }
  endState(rec, ok === 12, `${ok}/12 switches handled 2 stands or were refused`);
  recs.push(rec);
}
if (want('Live')) {
  for (const [program, stop] of [['drilling', (f) => f.state.connections >= 4], ['trip', (f) => f.state.standsRacked >= 4]]) {
    const rec = newRec(`Live ${program} from the RigFeed simulator, seed 7`);
    const feed = new RigFeed({ program, seed: 7 });
    const v = new TelemetryValidator();
    const rig = makeRig();
    rig.live = new LiveDriver(v);
    rig.setMode('live');
    phase = `live ${program}`;
    let now = 0, next = 0, n = 0;
    const t = tick(rec);
    for (; n < 1500 * 30; n++) {
      feed.step(DT); now += DT * 1000;
      if (now >= next) { next += 200; const m = feed.sample(); m.ts = 1.7e12 + Math.round(now); v.ingest(JSON.stringify(m), now); }
      rig.update(DT, now);
      t({ label: rig.state.label }, rig);
      if (stop(feed)) break;
    }
    endState(rec, stop(feed), `${n} ticks, feed connections ${feed.state.connections}, racked ${feed.state.standsRacked}`);
    recs.push(rec);
  }
}
if (want('Live')) {
  // Live, the block drops away while the doors are still closing on a picked-up stand: the stand
  // must go back to its slot with nothing left latched. The feed is the trip program, seed 7. Once a
  // stand is in the elevator and the doors are part way closed, the reported block height is held
  // 5 m lower.
  const rec = newRec('Live trip, block drops away before the doors close');
  const feed = new RigFeed({ program: 'trip', seed: 7 });
  const v = new TelemetryValidator();
  const rig = makeRig();
  rig.live = new LiveDriver(v);
  rig.setMode('live');
  phase = 'live drop away';
  let now = 0, next = 0, slot = -1, dropQ = null, dropElev = 0, after = 0, n = 0;
  const t = tick(rec);
  for (; n < 1500 * 30 && after < 10 * 30; n++) {
    feed.step(DT); now += DT * 1000;
    if (now >= next) {
      next += 200;
      const m = feed.sample();
      if (dropQ !== null) m.blockHeight = +(dropQ - L.rotaryTopY).toFixed(3);
      m.ts = 1.7e12 + Math.round(now);
      v.ingest(JSON.stringify(m), now);
    }
    rig.update(DT, now);
    t({ label: rig.state.label }, rig);
    const st = rig.live.stand;
    if (dropQ === null && st && !st.held && rig.state.elevator > 0.3) { slot = st.slot; dropQ = rig.state.q - 5; dropElev = rig.state.elevator; }
    if (dropQ !== null) after++;
  }
  const s = rig.state;
  const latched = ['stand', 'single', 'build'].filter((k) => s[k] && s[k].latched);
  const ok = slot >= 0 && !rig.live.stand && !s.stand && s.setback[slot] && latched.length === 0 && s.elevator < 0.5;
  endState(rec, ok, slot < 0 ? 'no stand was picked up' : `dropped with the doors ${fmt(dropElev, 2)} closed; slot ${slot} ${s.setback[slot] ? 'full' : 'empty'}, stand ${s.stand ? 'still shown' : 'none'}, latched ${latched.join(' ') || 'none'}, elevator ${fmt(s.elevator, 3)}`);
  recs.push(rec);
}
if (STEPS_OUT) writeFileSync(STEPS_OUT, JSON.stringify(steps));

/* ---------------- report ---------------- */
let failed = 0;
const lines = [];
let weight = 0;
let mainWorst = Infinity, mainAt = '';
for (const rec of recs) {
  weight += rec.weightTicks;
  if (rec.mainMin < mainWorst) { mainWorst = rec.mainMin; mainAt = `${rec.name}: ${rec.mainAt}`; }
  const probs = [...rec.fails];
  if (rec.missing.size) probs.unshift(`missing parts: ${[...rec.missing].join(', ')}`);
  if (!rec.end || !rec.end.ok) probs.push(`did not reach its end state (${rec.end ? rec.end.text : 'not run'})`);
  if (rec.ticks === 0) probs.push('no ticks');
  if (rec.lowFails) probs.push(`${rec.lowFails} shape points more than 0.06 m under the seat point within 0.3 m of the well centre (lowest ${fmt(rec.lowMin)} m, ${rec.lowAt})`);
  const ok = probs.length === 0;
  if (!ok) failed++;
  lines.push(`${ok ? 'PASS' : 'FAIL'}  B1-01/B1-02 ${rec.name}: ${rec.ticks} ticks, ${rec.weightTicks} carrying weight, end ${rec.end ? rec.end.text : '-'}`);
  lines.push(`      smallest gap ${fmt(rec.minGap)} m (${rec.minAt}); largest turn ${fmt(rec.maxTurn, 2)} deg ("${rec.turnAt}"); closed bore ${rec.weightTicks ? `${fmt(rec.bores[0])} to ${fmt(rec.bores[1])} m` : '-'}; lowest point within 0.3 m of the bore ${fmt(rec.lowMin)} m; over the well near the slips ${fmt(rec.lowWorld ?? NaN)} m`);
  for (const p of probs) lines.push(`      ${p}`);
  if (rec.failsMore) lines.push(`      and ${rec.failsMore} more`);
}
console.log(lines.join('\n'));
let n = recs.length;
const wOk = weight > 0;
if (!wOk) failed++;
n++;
console.log(`${wOk ? 'PASS' : 'FAIL'}  B1-02 ticks carrying weight: ${weight}`);
if (MEASURE_MAIN) {
  n++;
  const mOk = -mainWorst >= MAIN_OVERLAP;
  if (!mOk) failed++;
  console.log(`${mOk ? 'PASS' : 'FAIL'}  B1-01 main's elevator (reference) overlaps handled pipe by ${fmt(-mainWorst)} m, need at least ${MAIN_OVERLAP} (${mainAt})`);
}
console.log(`\n${n - failed}/${n} Stage 7 B1 elevator checks passed`);
process.exit(failed ? 1 : 0);
