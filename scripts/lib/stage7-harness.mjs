// Shared harness for the stage 7 checks. Drives the rig through the same mode controller the panel
// uses (request a stop, run to the next safe point, start the new mode) and records the state on
// every tick. Expected values live in the checks themselves, never imported from the simulator.
import { LAYOUT as L } from '../../src/layout.js';
import * as RS from '../../src/sim/rigState.js';
import { Sequencer, tickRotation } from '../../src/sim/sequencer.js';
import * as SEQ from '../../src/sim/sequences.js';

export const DT = 1 / 30;

let Controller = null;
let loadError = '';
try {
  Controller = (await import('../../src/sim/controller.js')).ModeController;
} catch (e) {
  loadError = e.message;
}
export const controllerMissing = Controller ? '' : `src/sim/controller.js not usable (${loadError})`;

/** Old procedures through a minimal stand-in for the panel route, so the checks still report on the code before stage 7. */
class Fallback {
  constructor() {
    this.state = RS.createState();
    RS.deriveState(this.state);
    this.seq = new Sequencer(this.state);
    this.mode = 'idle';
    this.pending = null;
    this.refusal = null;
    this.programs = { idle: SEQ.idleProgram, drilling: SEQ.drillingProgram, hoisting: SEQ.tripOutProgram, pipe: SEQ.buildStandsProgram, tripIn: SEQ.tripInProgram };
  }
  get busy() { return this.seq.active; }
  setMode(m) {
    if (this.seq.active) { this.pending = m; this.seq.requestStop(); return true; }
    this.start(m);
    return true;
  }
  start(m) {
    this.pending = null;
    const p = this.programs[m];
    if (!p) { this.refusal = `no program for mode ${m}`; this.mode = 'idle'; return; }
    this.mode = m;
    this.seq.start(p(this.state), () => { if (this.pending) this.start(this.pending); else this.mode = 'idle'; });
  }
  update(dt) {
    if (this.seq.active) this.seq.update(dt);
    tickRotation(this.state, dt);
    RS.deriveState(this.state);
  }
}

export function makeRig(opts = {}) {
  return Controller ? new Controller(opts) : new Fallback();
}

export const setbackCount = (s) => s.setback.filter(Boolean).length;

/** Plain per-tick record of everything the checks read. */
export function snap(rig, t) {
  const s = rig.state;
  return {
    t,
    mode: rig.mode,
    busy: rig.busy,
    step: rig.seq ? rig.seq.stepIndex : 0,
    label: s.label,
    act: s.activity,
    q: s.q,
    bit: s.bitDepth,
    hole: s.holeDepth,
    len: s.stringLength,
    top: s.stringTopY,
    conn: s.connected,
    saver: s.saverMadeUp,
    slips: s.slips,
    inElev: s.stringInElevator,
    elev: s.elevator,
    flow: s.flow,
    spp: s.spp,
    bleed: s.bleedOpen,
    rpm: s.rpm,
    tt: s.tripTankVolume,
    ttOn: s.tripTankLinedUp,
    returns: s.returnsTo,
    pill: s.pillTankVolume,
    racked: s.standsRacked,
    built: s.standsBuilt,
    conns: s.connections,
    setback: setbackCount(s),
    slots: s.setback.slice(),
    stand: s.stand ? { latched: s.stand.latched, slot: s.stand.slot, attach: s.stand.attach } : null,
    halt: s.halt,
  };
}

/**
 * Advance the rig, recording a snapshot every tick, until `until(rec, rig)` is true, the rig is no
 * longer busy (when stopWhenIdle), or maxTime seconds pass.
 */
export function run(rig, { maxTime = 600, until = null, stopWhenIdle = true, onTick = null, ticks = [], t0 = 0, now = null, recordTicks = true } = {}) {
  let t = t0;
  const end = t0 + maxTime;
  while (t < end - 1e-9) {
    rig.update(DT, now ? now(t) : t * 1000);
    t += DT;
    const rec = snap(rig, t);
    if (recordTicks) ticks.push(rec);
    if (onTick) onTick(rec, rig);
    if (until && until(rec, rig)) break;
    if (stopWhenIdle && !rig.busy && !rig.pending) break;
  }
  return ticks;
}

/** Contiguous runs of equal values of `key`. */
export function spans(ticks, key = 'act') {
  const out = [];
  let cur = null;
  ticks.forEach((r, i) => {
    if (!cur || cur.value !== r[key]) {
      cur = { value: r[key], i0: i, i1: i };
      out.push(cur);
    } else cur.i1 = i;
  });
  return out;
}

export const fmt = (n, d = 3) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(d) : String(n));

/** Small report helper: every check prints PASS or FAIL with its criterion id. */
export class Report {
  constructor(title) {
    this.title = title;
    this.rows = [];
  }
  check(id, name, pass, detail = '') {
    this.rows.push({ id, name, pass: !!pass, detail });
    return !!pass;
  }
  print() {
    let failed = 0;
    for (const r of this.rows) {
      if (!r.pass) failed++;
      console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id} ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
    }
    console.log(`\n${this.rows.length - failed}/${this.rows.length} ${this.title} passed`);
    return failed;
  }
}

/**
 * S7-01 depth rules, applied to every tick. `drillingActs` are the activities that may deepen the hole.
 * Fails on missing or non-finite values, a clamped bit depth, a bit below the hole, the hole getting
 * shallower or deeper outside drilling, the string lowered near bottom outside drilling or a tag, and
 * a tag that ends off bottom or changes the hole.
 */
export class DepthRules {
  constructor() {
    this.fails = [];
    this.ticks = 0;
    this.prev = null;
    this.tagStartHole = null;
    this.tags = 0;
  }
  fail(r, msg) {
    if (this.fails.length < 12) this.fails.push(`t ${fmt(r.t, 2)} "${r.label}" [${r.act}]: ${msg}`);
  }
  tick(r) {
    this.ticks++;
    const p = this.prev;
    if (![r.bit, r.hole, r.len, r.top, r.q].every(Number.isFinite)) { this.fail(r, `non-finite depth (bit ${r.bit}, hole ${r.hole}, length ${r.len})`); this.prev = r; return; }
    const expect = r.len - (r.top - 8.45);   // rotary table height 8.45 m
    if (Math.abs(r.bit - expect) > 0.001) this.fail(r, `bitDepth ${fmt(r.bit)} is not stringLength minus stick-up ${fmt(expect)}`);
    if (r.bit > r.hole + 0.001) this.fail(r, `bit ${fmt(r.bit)} below the hole ${fmt(r.hole)}`);
    const drilling = (x) => (x.act === 'drilling' || x.act === 'liveDrilling') && x.flow > 0 && x.rpm > 0;
    if (p) {
      if (r.hole < p.hole - 1e-9) this.fail(r, `hole depth fell ${fmt(p.hole)} to ${fmt(r.hole)}`);
      if (r.hole > p.hole + 1e-9 && !drilling(r)) this.fail(r, `hole deepened ${fmt(r.hole - p.hole, 4)} m outside drilling (flow ${fmt(r.flow, 0)}, rpm ${fmt(r.rpm, 0)})`);
      if (r.conn && r.hole - r.bit <= 0.01 && r.q < p.q - 1e-9 && !drilling(r) && r.act !== 'tag') this.fail(r, `string lowered ${fmt(p.q - r.q, 4)} m with the bit on bottom outside drilling`);
      if (r.act === 'tag' && p.act !== 'tag') { this.tagStartHole = p.hole; this.tags++; }
      if (p.act === 'tag' && r.act !== 'tag') {
        if (Math.abs(p.hole - p.bit) > 0.01) this.fail(p, `tag ended ${fmt(p.hole - p.bit)} m off bottom`);
        if (this.tagStartHole !== null && Math.abs(p.hole - this.tagStartHole) > 1e-9) this.fail(p, 'tag changed the hole depth');
      }
    }
    this.prev = r;
  }
  get ok() { return this.ticks > 0 && this.fails.length === 0; }
  summary() { return this.ticks === 0 ? 'no ticks recorded' : this.fails.length ? this.fails.slice(0, 4).join(' | ') : `${this.ticks} ticks clean`; }
}

export { L, RS };
