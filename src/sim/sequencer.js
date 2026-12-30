import { LAYOUT as L, realDuration } from '../layout.js';
import { deriveState, tickHandler, settleHandler } from './rigState.js';

/**
 * Runs a generator "program" of steps against a rig state.
 *
 * A step is { label, activity, duration, begin?(s), update?(s, k, dt), end?(s), done?(s),
 *             interruptible?, safePoint? }.
 *   - activity: row of LAYOUT.activities this step belongs to; copied to s.activity.
 *   - duration: seconds; Infinity means "until done(s) returns true".
 *   - interruptible: a stop request may abort the program during this step (true, or a function of
 *     the state that says when).
 *   - safePoint: the state *before* this step is a safe place to stop.
 *   - key: the step label key (stepLabels.js); a timed step finds its real duration in the table by it.
 *   - moving: the step reaches the speed limit of its activity (set by the step, at begin for moves).
 *   - screenTime(s): on-screen duration of a step whose duration is Infinity, worked out at begin.
 *   - flowChange: flow change (L/min) of a pump ramp, for rows whose real time scales with it.
 *   - timeFactor(s): factor for a step that is part of a longer timed span (ramp and hold).
 * Programs may set s.halt to a message to end themselves.
 */
/**
 * Time factor of a step, before the sim speed setting (contract S7-10): 1 for Idle, Live and Stopped;
 * the row's fixed factor for a moving step; otherwise the step's real duration from the table over its
 * on-screen duration. A timed step with no real duration in the table gives NaN, so the checks fail.
 */
export function stepTiming(st, s) {
  const row = L.activities[st.activity];
  if (!row) return { basis: 'time', factor: NaN };
  if (row.basis === 'real') return { basis: 'real', factor: 1 };
  if (st.timeFactor) return { basis: 'time', factor: st.timeFactor(s) };
  if (st.moving) return { basis: 'speed', factor: row.factor };
  const real = realDuration(st.activity, st.key, st.flowChange ?? 0);
  const screen = st.screenTime ? st.screenTime(s) : st.duration;
  return { basis: 'time', factor: real / screen };
}

export class Sequencer {
  constructor(state) {
    this.state = state;
    this.gen = null;
    this.step = null;
    this.t = 0;
    this.stopRequested = false;
    this.onFinish = null;
    this.stepIndex = 0;
    this.onStepEnd = null;     // optional (step, state) callback after each step ends, for the checks
    this.onStepBegin = null;   // optional (step, state) callback before each step begins, for the checks
    this.nextDue = false;      // the step ended on the last tick; the next one begins on this tick
  }

  get active() {
    return this.gen !== null;
  }

  get label() {
    return this.step ? this.step.label : '';
  }

  start(gen, onFinish) {
    this.abort();
    this.gen = gen;
    this.onFinish = onFinish || null;
    this.stopRequested = false;
    this.stepIndex = 0;
    this.nextDue = false;
    this.state.halt = null;
    this._next();
  }

  requestStop() {
    if (this.gen) this.stopRequested = true;
  }

  /** Hard stop without callbacks (used by reset). */
  abort() {
    if (this.gen) this.gen.return();
    this.gen = null;
    this.step = null;
    this.nextDue = false;
  }

  _finish(reason) {
    if (this.gen) this.gen.return();
    this.gen = null;
    this.step = null;
    this.nextDue = false;
    const cb = this.onFinish;
    this.onFinish = null;
    if (cb) cb(reason);
  }

  _next() {
    const s = this.state;
    if (s.halt) return this._finish('halted');
    const r = this.gen.next();
    if (r.done) return this._finish('done');
    const st = r.value;
    if (this.stopRequested && st.safePoint) return this._finish('stopped');
    this.step = st;
    this.t = 0;
    this.stepIndex++;
    s.label = st.label;
    s.activity = st.activity;
    if (this.onStepBegin) this.onStepBegin(st, s);
    if (st.begin) st.begin(s);
    const tm = stepTiming(st, s);
    s.timeFactor = tm.factor;
    s.timeBasis = tm.basis;
    deriveState(s);
  }

  /**
   * Advance the running step by dt. A step that finishes keeps its label and activity for the rest
   * of that tick, so the state it ends in is recorded under it; the next step begins on the next
   * tick. Every step therefore lasts at least one tick.
   */
  update(dt) {
    const s = this.state;
    if (this.nextDue) {
      this.nextDue = false;
      this._next();
    }
    let guard = 0;
    while (this.gen && this.step && guard++ < 64) {
      const st = this.step;
      const canStop = typeof st.interruptible === 'function' ? st.interruptible(s) : st.interruptible;
      if (this.stopRequested && canStop) return this._finish('stopped');
      const dur = st.duration;
      let use;
      let finished;
      if (dur === Infinity) {
        use = dt;
        this.t += use;
        if (st.update) st.update(s, 0, use);
        deriveState(s);
        finished = st.done ? st.done(s) : true;
        dt = 0;
      } else {
        use = Math.min(dt, Math.max(0, dur - this.t));
        this.t += use;
        dt -= use;
        finished = this.t >= dur - 1e-9;
        const k = dur > 0 && !finished ? Math.min(1, this.t / dur) : 1;
        if (st.update) st.update(s, k, use);
        deriveState(s);
      }
      if (!finished) break;
      if (st.end) st.end(s);
      deriveState(s);
      if (this.onStepEnd) this.onStepEnd(st, s);
      this.nextDue = true;
      break;
    }
  }
}

/** Run a program headless to completion (or until `until(s)` / maxTime). Used by validation. */
export function simulate(state, gen, { dt = 1 / 30, maxTime = 600, until = null, onTick = null } = {}) {
  const seq = new Sequencer(state);
  let reason = null;
  seq.start(gen, (r) => { reason = r; });
  let t = 0;
  deriveState(state);
  settleHandler(state);
  while (seq.active && t < maxTime) {
    seq.update(dt);
    tickRotation(state, dt);
    tickHandler(state, dt);
    deriveState(state);
    t += dt;
    if (onTick) onTick(state, seq, t);
    if (until && until(state, seq)) { seq.abort(); reason = 'until'; break; }
  }
  return { reason: reason ?? 'timeout', time: t };
}

/** Continuous quill / string rotation from the current RPM. */
export function tickRotation(s, dt) {
  if (!(s.rpm > 0)) return;
  const d = (s.rpm * Math.PI * 2 / 60) * dt;
  s.quillAngle += d;
  if (s.connected) s.stringSpin += d;
}
