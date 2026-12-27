import * as THREE from 'three';
import { LAYOUT as L, screenSpeed, realDuration } from '../layout.js';
import {
  TAU, JOINT, STAND, STUMP_Y, SAVER, Q_SLIPS, Q_TRIP_LATCH, Q_MID_STAND, DRILL_TILT, PICK_TILT, RACK_TILT, fingerExit,
  smooth, lerp, clamp01, elevatorPoint, linkTiltMin, qForElevatorY, slotPos, nextFullSlot, nextEmptySlot,
  RACK_PICK_LIST, rackPipeX, rackLayerY, troughFrame, troughPoint, PICK, makeTubularState, poseBottomFixed,
  MOUSE_Z, MOUSE_TILT, MOUSE_TOP_Y, setStringTop, clearTripState, YAW_V_DOOR, YAW_WELL,
} from './rigState.js';
import { STEP_LABELS as S } from './stepLabels.js';
import { roughneckGripFor } from './roughneckShape.js';

/*
 * Operating procedures for a top-drive triple land rig, written as generator programs of animation
 * steps. Each program starts from a safe state:
 *   (a) string made up to the top drive, nothing in the elevator, or
 *   (b) string in the slips, top drive free with an empty elevator.
 * Every step takes its label and activity from the step label table (stepLabels.js). Speeds, times
 * and the well come from src/layout.js. The procedure has not been signed off for training.
 */

const V3 = THREE.Vector3;
const DOWN = new V3(0, -1, 0);
const H = L.hoistSpeed;
const FLOW = L.drillingFlow;
const ACT = L.activities;
const RAMP_RATE = FLOW / ACT.pumpsUp.screen;     // L/min per on-screen second
const noop = () => {};
const offBottom = (s) => s.holeDepth - s.bitDepth;
/** Longest pick-up to connection height: from the quill's lower limit (no new number, see toConnectionHeight). */
const PICK_UP_TWEEN_MAX = Q_SLIPS - L.hoistMin;
/** Hoist travel left below the string connection height before the quill reaches its lower limit. */
const DRILL_RANGE = Q_SLIPS + 0.3 - L.hoistMin;

/** A step from the label table. */
function step(key, duration, update = noop, extra = {}) {
  const e = S[key];
  return { key, label: e.text, activity: e.activity, duration, update, ...extra };
}

/** Tween numeric state fields to targets (numbers or functions of state resolved at step start). */
function tween(key, duration, targets, opts = {}) {
  const from = {};
  const to = {};
  const e = S[key];
  return {
    key,
    label: e.text,
    activity: e.activity,
    duration,
    safePoint: !!opts.safePoint,
    begin(s) {
      for (const k in targets) {
        from[k] = s[k];
        to[k] = typeof targets[k] === 'function' ? targets[k](s) : targets[k];
      }
      if (opts.speed && 'q' in to) this.duration = Math.max(opts.minDur ?? 1, Math.abs(to.q - from.q) / opts.speed);
      if (opts.begin) opts.begin(s, from, to);
    },
    update(s, k) {
      const ek = smooth(k);
      for (const k2 in to) s[k2] = lerp(from[k2], to[k2], ek);
      if (opts.during) opts.during(s, k, ek);
    },
    end(s) {
      if (opts.end) opts.end(s);
    },
  };
}

/** Rotate something through a number of turns over the step. */
function spin(key, duration, turns, apply, opts = {}) {
  let prev = 0;
  const e = S[key];
  return {
    key,
    label: e.text,
    activity: e.activity,
    duration,
    begin(s) { prev = 0; if (opts.begin) opts.begin(s); },
    update(s, k) {
      const a = turns * TAU * smooth(k);
      apply(s, a - prev);
      prev = a;
      if (opts.during) opts.during(s, k);
    },
    end(s) { if (opts.end) opts.end(s); },
  };
}

/** Roughneck travel: the jaws follow the travel, open while it moves and closing over its last part. */
const GRIP = { during: (st) => { st.roughneckGrip = roughneckGripFor(st.roughneck); } };
/** Roughneck spin and torque: the jaws stay closed on the pipe. */
const gripped = (apply) => (st, d) => { st.roughneckGrip = 1; apply(st, d); };

function haltStep(key) {
  return step(key, ACT.halt.screen, noop, { begin: (s) => { s.halt = S[key].text; } });
}

/** On-screen acceleration for a moving activity: the real trip acceleration times its factor squared. */
function accelFor(activity) {
  const f = ACT[activity]?.factor ?? 1;
  return L.tripAccel * f * f;
}

/** Tick the checks run at (s), the controller's longest tick. A timed move works out its on-screen time at this tick. */
const TICK = L.maxSimTick;

/**
 * Speed profile of a move from rest over `dist` m: accelerate at `a`, never faster than `vmax`, and
 * slow down at `a` to stop at the goal (the same rule as move() below). Returns the ticks it takes at
 * TICK and whether it reaches vmax.
 */
function moveProfile(q0, goal, vmax, a) {
  let q = q0;
  let v = 0;
  let n = 0;
  let reached = false;
  const path = [q0];
  while (Math.abs(goal - q) >= 1e-9 && n < 1e6) {
    const d = goal - q;
    v = Math.min(vmax, v + a * TICK, Math.sqrt(2 * a * Math.abs(d)));
    if (v >= vmax - 1e-9) reached = true;
    q += Math.sign(d) * Math.min(Math.abs(d), v * TICK);
    path.push(q);
    n++;
  }
  return { ticks: n, reached, path };
}

/** Position on a profile sampled every TICK at time t (s), held at the last sample after the end. */
function profileAt(path, t) {
  const x = t / TICK;
  const i = Math.floor(x + 1e-9);
  if (i >= path.length - 1) return path[path.length - 1];
  const f = Math.max(0, x - i);
  return path[i] + (path[i + 1] - path[i]) * f;
}

/**
 * Move the hoist to a target with a trapezoid speed profile, never faster than `vmax(s, dir)` m/s on
 * screen, accelerating at `accel`. The limit is read every tick, so a string crossing the casing
 * shoe changes limit there. `during(s, frac)` gets the fraction of the travel done.
 *
 * Kind of step (contract S7-10): a move whose limit is its activity's speed limit (stringLimit or
 * emptyLimit) and whose travel is long enough to reach that limit is a moving step, shown at the row's
 * fixed factor. Any other move is a timed step: its real duration comes from the table by label key,
 * and its on-screen time is worked out here at begin. A timed move follows the profile worked out at
 * begin by time, so it lasts that on-screen time whatever the tick size.
 */
function move(key, target, vmax, { accel, minDur = 0, during, begin, end, safePoint = false } = {}) {
  let goal = 0;
  let q0 = 0;
  let v = 0;
  let t = 0;
  let path = null;
  const e = S[key];
  return {
    key,
    label: e.text,
    activity: e.activity,
    duration: Infinity,
    safePoint,
    moving: false,
    screen: 0,
    screenTime() { return this.screen; },
    begin(s) {
      goal = typeof target === 'function' ? target(s) : target;
      q0 = s.q;
      v = 0;
      t = 0;
      if (begin) begin(s, goal);
      const dir = Math.sign(goal - s.q);
      const p = moveProfile(s.q, goal, vmax(s, dir), accel ?? accelFor(e.activity));
      this.moving = !!vmax.rowLimit && p.reached;
      this.screen = Math.max(p.ticks, Math.ceil(minDur / TICK - 1e-6)) * TICK;
      path = this.moving ? null : p.path;
    },
    update(s, k, dt) {
      t += dt;
      if (path) {
        s.q = profileAt(path, t);
      } else {
        const d = goal - s.q;
        const dir = Math.sign(d);
        const a = accel ?? accelFor(e.activity);
        v = Math.min(vmax(s, dir), v + a * dt, Math.sqrt(2 * a * Math.abs(d)));
        s.q += dir * Math.min(Math.abs(d), v * dt);
      }
      if (during) during(s, q0 === goal ? 1 : clamp01((s.q - q0) / (goal - q0)));
    },
    done(s) {
      if (path) return t >= this.screen - 1e-9 && Math.abs(goal - s.q) < 1e-9;
      return Math.abs(goal - s.q) < 1e-9 && t >= minDur - 1e-9;
    },
    end(s) {
      s.q = goal;
      if (during) during(s, 1);
      if (end) end(s);
    },
  };
}

/** On-screen string speed limit for a moving activity: open hole below the shoe, cased above it. */
const stringLimit = (activity) => Object.assign((s, dir) => {
  const vOpen = screenSpeed(activity, L.shoeDepth + 1);
  const vCased = screenSpeed(activity, L.shoeDepth - 1);
  if (s.bitDepth > L.shoeDepth) return vOpen;
  if (dir < 0) {
    // going down inside casing: slow to the open-hole limit before the bit reaches the shoe
    const a = accelFor(activity);
    const room = L.shoeDepth - s.bitDepth - vCased / 30;
    return Math.min(vCased, Math.max(vOpen, Math.sqrt(Math.max(0, vOpen * vOpen + 2 * a * room))));
  }
  return vCased;
}, { rowLimit: true });
const emptyLimit = Object.assign(() => screenSpeed('emptyElevator', 0), { rowLimit: true });

/**
 * Ramp the flow toward `target` (L/min) at the ramp rate; done when reached. A timed step: its
 * on-screen time follows from the flow change, and pump rows scale their real time with it.
 * `extra.timeFactor(s)` gives the factor when the ramp is part of a longer span (rampAndHold).
 */
function ramp(key, target, extra = {}) {
  return {
    key,
    label: S[key].text,
    activity: S[key].activity,
    duration: Infinity,
    flowChange: 0,
    screen: 0,
    screenTime() { return this.screen; },
    timeFactor: extra.timeFactor,
    begin(s) {
      if (extra.begin) extra.begin(s);
      this.flowChange = target - s.flow;
      this.screen = Math.ceil(Math.abs(this.flowChange) / (RAMP_RATE * TICK) - 1e-6) * TICK;
    },
    update(s, k, dt) {
      const d = target - s.flow;
      s.flow += Math.sign(d) * Math.min(Math.abs(d), RAMP_RATE * dt);
      if (Math.abs(target - s.flow) < 1e-9) s.flow = target;
      if (extra.during) extra.during(s, dt);
    },
    done(s) { return s.flow === target; },
    end(s) { if (extra.end) extra.end(s); },
  };
}

/**
 * A pump ramp to `target` then a hold of `hold` s on screen, under one label. They are one timed span
 * (contract S7-10): the real duration in the table covers both, and both show the same factor.
 */
function* rampAndHold(s, key, target, hold, { during, holdUpdate = noop, begin, end } = {}) {
  const real = realDuration(S[key].activity, key);
  let factor = NaN;
  const timeFactor = () => factor;
  yield ramp(key, target, {
    timeFactor,
    begin: (st) => {
      const rampScreen = Math.ceil(Math.abs(target - st.flow) / (RAMP_RATE * TICK) - 1e-6) * TICK;
      factor = real / (rampScreen + hold);
      if (begin) begin(st);
    },
    during,
  });
  yield step(key, hold, holdUpdate, { timeFactor, end });
}

/* ---------------- shared geometry helpers ---------------- */
/** Piecewise-linear path through three plan points, parameterised by arc length. */
function path3(x0, z0, x1, z1, x2, z2, e) {
  const d1 = Math.hypot(x1 - x0, z1 - z0);
  const d2 = Math.hypot(x2 - x1, z2 - z1);
  const d = e * (d1 + d2 || 1);
  if (d <= d1) { const f = d1 > 0 ? d / d1 : 1; return [lerp(x0, x1, f), lerp(z0, z1, f)]; }
  const f = d2 > 0 ? (d - d1) / d2 : 1;
  return [lerp(x1, x2, f), lerp(z1, z2, f)];
}
/** Pose a stand whose pin rests at B so its elevator seat sits at plan point (ex, ez); returns the seat height. */
function poseForSeat(t, B, ex, ez) {
  let hx = ex;
  let hz = ez;
  for (let i = 0; i < 4; i++) {
    poseBottomFixed(t, B, hx, hz);
    hx = ex - L.elevatorSeat * t.axis.x;
    hz = ez - L.elevatorSeat * t.axis.z;
  }
  poseBottomFixed(t, B, hx, hz);
  return t.top.y + L.elevatorSeat * t.axis.y;
}
const _E = new V3();
/** Stand pin on the setback, top in the elevator: link tilt drives the stand, hoist follows. */
function followLinksBottomFixed(s, t, B) {
  elevatorPoint(s.q, s.linkTilt, _E);
  const seatY = poseForSeat(t, B, 0, _E.z);
  s.q = qForElevatorY(seatY, s.linkTilt);
}
/** Link-tilt schedule while hoisting the empty elevator up to the racking board. */
function tiltProfileUp(q, t0, qTop) {
  if (q < 12.5) return t0;
  if (q < 16) return lerp(t0, 0, smooth((q - 12.5) / 3.5));
  if (q < qTop - 4) return 0;
  return lerp(0, RACK_TILT, smooth(clamp01((q - (qTop - 4)) / 4)));
}

/* ------------------------------------------------------------------ */
/*  Building blocks                                                    */
/* ------------------------------------------------------------------ */
function* stopRotation(s, key = 'stopRotation') {
  s.manualRotation = false;
  if (s.rpm > 0.5) yield tween(key, ACT.rotation.screen, { rpm: 0 }, { end: (st) => { st.rpm = 0; } });
  else s.rpm = 0;
}
function* startRotation() {
  yield tween('startRotation', ACT.rotation.screen, { rpm: (st) => st.rpmSet });
}
/** Ramp the pumps down, then bleed the standpipe off. Done before any top drive break-out. */
function* pumpsOffAndBleed(s) {
  if (s.flow > 0) yield ramp('pumpsDown', 0);
  if (s.sppHeld > 0) yield tween('bleedOff', ACT.bleedOff.screen, { sppHeld: 0 }, { end: (st) => { st.sppHeld = 0; } });
}
function* pumpsUp(s, target = FLOW) {
  if (s.flow < target) yield ramp('pumpsUp', target);
}
const setSlips = () => tween('setSlips', ACT.slips.screen, { slips: 1 });
const pullSlips = () => tween('pullSlips', ACT.slips.screen, { q: (st) => st.q + 0.3, slips: 0 });
const lineUpTripTank = (displacement) => tween('lineUpTripTank', ACT.lineUpTripTank.screen, {}, {
  end: (st) => { st.tripTankLinedUp = true; st.steelDisplacement = displacement; },
});
const lineOffTripTank = () => tween('lineOffTripTank', ACT.lineUpTripTank.screen, {}, { end: (st) => { st.tripTankLinedUp = false; } });

/**
 * Trip tank dump or refill to the working level when a coming change of `rise` m3 (negative for a
 * fall) would take it past the high or low level (src/layout.js). Its own step: the string does not
 * move, so the volume changes only by the transfer.
 */
function* tripTankTransfer(s, rise) {
  const v = s.tripTankVolume;
  if (v + rise > L.tripTankHighLevel + 1e-9) {
    yield tween('tripTankDump', ACT.tripTankDump.screen, { tripTankVolume: L.tripTankWorkingLevel }, { end: (st) => { st.tripTankVolume = L.tripTankWorkingLevel; } });
  } else if (v + rise < L.tripTankLowLevel - 1e-9) {
    yield tween('tripTankFill', ACT.tripTankFill.screen, { tripTankVolume: L.tripTankWorkingLevel }, { end: (st) => { st.tripTankVolume = L.tripTankWorkingLevel; } });
  }
}
/** Trip tank change of one stand: steel displacement per metre times a stand. */
const standVolume = (perMetre) => perMetre * STAND;
/**
 * Mix a new slug in the pill tank when it holds less than one slug (a trip out after an earlier one
 * without a reset, or after a trip stopped part way through the slug). Its own step before the pumps
 * come up, so nothing new appears between the trip out steps of the contract order. The string does
 * not move and the flow is unchanged. The pill tank is brought back to its reset level.
 */
function* mixSlug(s) {
  if (s.pillTankVolume >= L.slugVolume - 1e-9) return;
  yield tween('mixSlug', ACT.mixSlug.screen, { pillTankVolume: L.pillTankReset }, { end: (st) => { st.pillTankVolume = L.pillTankReset; } });
}
/** Slug settling rise of the trip tank (m3). */
const SETTLE_RISE = L.slugVolume * (L.slugDensity / L.mudDensity - 1);

/**
 * Link tilt inside a step that also sets the handler goal. With no turn needed the links go from
 * their start tilt to t1 over the step. When the handler must turn, the links come back to vertical
 * over the first linkTiltTurnShare of the step, wait there while it turns, then tilt to t1 in what
 * is left. The step keeps its own duration.
 */
function tiltTurn(goal) {
  let t0 = 0;
  let turn = false;
  let f1 = -1;
  return {
    begin(s) { t0 = s.linkTilt; s.handlerGoal = goal; turn = Math.abs(s.handlerYaw - goal) > 1e-6; f1 = -1; },
    at(s, t1, f) {
      if (!turn) return lerp(t0, t1, f);
      if (Math.abs(s.handlerYaw - goal) > 1e-6) return lerp(t0, 0, smooth(clamp01(f / L.linkTiltTurnShare)));
      if (f1 < 0) f1 = f;
      return f1 >= 1 ? t1 : lerp(0, t1, smooth(clamp01((f - f1) / (1 - f1))));
    },
  };
}
/** Open the elevator, then tilt the links to drill-down: doors over the first doorsOpenShare, links in the rest. */
function tiltDrillDownStep() {
  let t0 = 0;
  let e0 = 0;
  const share = L.doorsOpenShare;
  return step('tiltDrillDown', 1.5, (s, k) => {
    s.elevator = lerp(e0, 0, smooth(clamp01(k / share)));
    s.linkTilt = lerp(t0, DRILL_TILT, smooth(clamp01((k - share) / (1 - share))));
  }, { begin: (s) => { t0 = s.linkTilt; e0 = s.elevator; s.handlerGoal = YAW_WELL; } });
}

function breakOutTopDrive() {
  let q0 = 0;
  return spin('breakOutTopDrive', ACT.breakOut.screen, -3, (s, d) => { s.quillAngle += d; }, {
    begin: (s) => {
      s.connected = false;
      s.saverMadeUp = false;
      q0 = s.q;
      // a stand broken out below the saver sub stays standing on the stump
      if (s.stand && s.stand.attach === 'quill') { s.stand.attach = 'none'; s.stand.top.set(0, STUMP_Y + STAND, 0); s.stand.axis.copy(DOWN); }
    },
    during: (s, k) => { s.q = q0 + 0.1 * smooth(k); },
  });
}

/** Free top drive onto the string held in the slips. */
function* makeUpToString() {
  const tt = tiltTurn(YAW_WELL);
  yield move('lowerToString', (st) => st.stringTopY + SAVER, emptyLimit, {
    begin: (st) => { tt.begin(st); st.elevator = 0; },
    during: (st, f) => { st.linkTilt = tt.at(st, DRILL_TILT, f); },
  });
  yield spin('spinInSaver', ACT.makeUp.screen, 4, (st, d) => { st.quillAngle += d; }, { end: (st) => { st.connected = true; st.saverMadeUp = true; } });
}

/** Stab a hanging tubular onto the stump and make it up with the iron roughneck. */
function* stabAndSpinIn(key) {
  yield tween('stabPin', 0, { q: (st) => qForElevatorY(STUMP_Y + st[key].len - L.elevatorSeat, st.linkTilt) }, {
    speed: 1, minDur: 1.5,
    end: (st) => {
      const t = st[key];
      t.attach = 'none';
      t.latched = false;      // weight now on the stump; the elevator only guides the pipe
      t.top.set(0, STUMP_Y + t.len, 0);
      t.axis.copy(DOWN);
    },
  });
  yield tween('roughneckIn', ACT.roughneck.screen, { roughneck: 1 }, GRIP);
  yield spin('roughneckSpinIn', 2.5, 5, gripped((st, d) => { st[key].spin += d; st.roughneckSpin += d * 4; }));
  yield spin('torqueUp', 1, 0.08, gripped((st, d) => { st[key].spin += d; }));
  yield tween('roughneckOut', ACT.roughneck.screen, { roughneck: 0 }, GRIP);
}

/** Top drive comes down onto a made-up stand and spins the saver sub in; the stand joins the string. */
function* makeUpTopDriveTo(key) {
  yield tween('lowerTopDriveToStand', 0, { q: (st) => st[key].top.y + SAVER }, { speed: 1.2, minDur: 1.5, begin: (st) => { st.handlerGoal = YAW_WELL; } });
  yield spin('spinInSaver', ACT.makeUp.screen, 4, (st, d) => { st.quillAngle += d; }, {
    end: (st) => {
      const t = st[key];
      st.connected = true;
      st.saverMadeUp = true;
      setStringTop(st, t.top.y);
      st.stringSpin = t.spin;
      st[key] = null;
    },
  });
}

/* ------------------------------------------------------------------ */
/*  Stand handling (setback <-> well centre)                           */
/* ------------------------------------------------------------------ */
function* pickStandFromSetback(s, slot) {
  const P = slotPos(slot);
  const B = new V3(P.x, L.setbackY, P.z);
  const X = fingerExit(slot);
  const eRack = elevatorPoint(0, RACK_TILT);
  const probe = makeTubularState(STAND, new V3(), DOWN);
  const seatY = poseForSeat(probe, B, 0, eRack.z);
  const qLatch = qForElevatorY(seatY, RACK_TILT);
  const latchTop = { x: probe.top.x, z: probe.top.z };

  let tilt0 = 0;
  // already at the racking board with the links tilted out (trip in, first stand): nothing to move, so skip
  if (Math.abs(s.q - qLatch) < 1e-6 && Math.abs(s.linkTilt - RACK_TILT) < 1e-6) s.elevator = 0;
  else yield move('hoistToBoard', qLatch, emptyLimit, {
    minDur: 3,
    begin: (st) => { tilt0 = st.linkTilt; st.elevator = 0; st.handlerGoal = YAW_V_DOOR; },
    during: (st) => { st.linkTilt = tiltProfileUp(st.q, tilt0, qLatch); },
  });
  yield step('derrickmanPull', 3.5, (st, k) => {
    const [hx, hz] = path3(P.x, P.z, X.x, X.z, latchTop.x, latchTop.z, smooth(k));
    poseBottomFixed(st.stand, B, hx, hz);
  }, {
    begin: (st) => {
      st.setback[slot] = false;
      st.stand = makeTubularState(STAND, new V3(P.x, B.y + STAND, P.z), DOWN);
      st.stand.slot = slot;
    },
  });
  yield tween('latchBelowBox', ACT.latch.screen, { elevator: 1 }, { end: (st) => { st.stand.latched = true; } });
  yield step('swingToCentre', 2.5, (st, k) => {
    st.linkTilt = lerp(RACK_TILT, 0, smooth(k));
    followLinksBottomFixed(st, st.stand, B);
  });
  // lift until the pin, once the stand hangs plumb, is pinClearance above the stump (same as on a trip)
  const qClear = qForElevatorY(STUMP_Y + L.pinClearance + STAND - L.elevatorSeat, 0);
  yield tween('pickOffSetback', 0, { q: (st) => Math.max(st.q + 1.4, qClear) }, { speed: 0.8, minDur: 2, begin: (st) => { st.stand.attach = 'elevator'; } });
  let a0 = null;
  yield step('guidePin', 3, (st, k) => {
    st.stand.axis.copy(a0).lerp(DOWN, smooth(k)).normalize();
  }, { begin: (st) => { a0 = st.stand.axis.clone(); } });
}

/** Rack the stand hanging in the elevator (pin just above the stump) back into `slot`. */
function* rackStandBack(slot, { lift = true, built = false } = {}) {
  const P = slotPos(slot);
  const B = new V3(P.x, L.setbackY, P.z);
  const X = fingerExit(slot);
  const R = STAND - L.elevatorSeat;
  if (lift) yield tween('liftClear', 1.2, { q: (st) => st.q + L.pinClearance });
  yield step('walkPin', 3, (st, k) => {
    const e = smooth(k);
    const ax = (P.x / R) * e;
    const az = (P.z / R) * e;
    st.stand.axis.set(ax, -Math.sqrt(1 - ax * ax - az * az), az);
  });
  yield tween('setDownOnSetback', 0, {
    q: (st) => qForElevatorY(L.setbackY - R * st.stand.axis.y, 0),
  }, { speed: 0.8, minDur: 2 });
  yield step('swingToBoard', 2.5, (st, k) => {
    st.linkTilt = lerp(0, RACK_TILT, smooth(k));
    followLinksBottomFixed(st, st.stand, B);
  }, { begin: (st) => { st.stand.attach = 'none'; } });
  yield tween('openElevatorRack', ACT.latch.screen, { elevator: 0 }, { begin: (st) => { st.stand.latched = false; } });
  let h0 = null;
  yield step('rackInBoard', 3.5, (st, k) => {
    const [hx, hz] = path3(h0.x, h0.z, X.x, X.z, P.x, P.z, smooth(k));
    poseBottomFixed(st.stand, B, hx, hz);
  }, {
    begin: (st) => { h0 = { x: st.stand.top.x, z: st.stand.top.z }; },
    end: (st) => {
      st.setback[slot] = true;
      st.stand = null;
      if (built) st.standsBuilt++;
      else { st.standsRacked++; st.tripRacked++; }
    },
  });
}

/**
 * With the string in the slips and its top at the stump, add one racked stand and wash it down to
 * bottom: pick, stab and make up the stand, make up the top drive, pull slips, pumps up, wash down,
 * tag. Used by Trip in for its last stand and by Drilling within one stand of bottom.
 */
function* addStandAndWashDown(s) {
  const slot = nextFullSlot(s);
  if (offBottom(s) > DRILL_RANGE && slot >= 0) {
    yield* pickStandFromSetback(s, slot);
    yield* stabAndSpinIn('stand');
    yield* makeUpTopDriveTo('stand');
  } else {
    yield* makeUpToString();
  }
  yield tiltDrillDownStep();
  yield pullSlips();
  if (s.tripTankLinedUp) yield lineOffTripTank();
  yield* pumpsUp(s);
  yield* startRotation();
  yield* washAndTag(s);
}

/* ------------------------------------------------------------------ */
/*  Programs                                                           */
/* ------------------------------------------------------------------ */
/**
 * Bring a made-up string to connection height (Q_SLIPS): a short pick-up from below, or a move down
 * at the string speed limit from above. The string is never lowered onto bottom: it stops at
 * LAYOUT.lowerOffBottomMin off bottom if bottom comes first.
 */
function* toConnectionHeight(s) {
  if (s.q < Q_SLIPS - 1e-9) {
    // the block cannot go below LAYOUT.hoistMin, so a pick-up from below is at most PICK_UP_TWEEN_MAX
    // and its fixed-time tween stays under the string limit; anything longer is a speed-limited move
    if (Q_SLIPS - s.q <= PICK_UP_TWEEN_MAX + 1e-9) yield tween('pickUpToSlips', ACT.pickUp.screen, { q: Q_SLIPS });
    else yield move('pickUpToSlips', Q_SLIPS, stringLimit('pickUp'), { minDur: ACT.pickUp.screen });
  } else if (s.q > Q_SLIPS + 1e-9) {
    const target = (st) => Math.max(Q_SLIPS, Math.min(st.q, st.q - (offBottom(st) - L.lowerOffBottomMin)));
    if (target(s) < s.q - 1e-9) yield move('lowerToConnection', target, stringLimit('running'), { minDur: ACT.running.screen });
  }
}

/** Live handed back a string that the built-in procedures cannot start from: in the elevator, or in the slips off the stump. */
export function needsHandOver(s) {
  return s.stringInElevator || (!s.connected && Math.abs(s.stringTopY - STUMP_Y) > 1e-6);
}

/**
 * A string in the slips the top drive cannot take over: its top is out of reach (above LAYOUT.hoistMax
 * less the saver sub; Live never leaves one, its block is clamped), or so high that, once made up,
 * pulling slips cannot lift the bit LAYOUT.lowerOffBottomMin off bottom under the crown-saver limit
 * (Live can leave one: slips set at the limit with the bit on bottom).
 */
export function handOverBlocked(s) {
  if (s.stringInElevator || s.connected) return false;
  return s.stringTopY + SAVER > L.hoistMax + 1e-9
    || offBottom(s) + Math.min(0.3, L.hoistMax - (s.stringTopY + SAVER)) < L.lowerOffBottomMin - 1e-9;
}

/**
 * Hand-over from Live, run before the requested mode. A string in the elevator: set slips, open the
 * elevator, lower the top drive onto the box, make it up and pull slips, so it ends made up on the
 * hook where it was. A string in the slips with its top off the stump (a stand still standing above
 * the floor, or slips set at another height): make up, pull slips, bring it to connection height,
 * set slips, bleed off and break out, so it ends in the slips at the stump. When bottom comes before
 * connection height it ends made up on the hook with the slips open instead. Nothing jumps.
 */
export function* handOverProgram(s) {
  s.manualRotation = false;
  if (s.stringInElevator) {
    if (s.slips < 0.999) yield setSlips();
    yield tween('openElevator', ACT.latch.screen, { elevator: 0 }, { begin: (st) => { st.stringInElevator = false; } });
    yield* makeUpToString();
    yield pullSlips();
  } else if (needsHandOver(s)) {
    // a top the top drive cannot take over is left as it is: the controller refuses the requested mode
    if (s.stringTopY + SAVER > L.hoistMax + 1e-9) return;
    if (handOverBlocked(s)) return;
    yield* makeUpToString();
    yield pullSlips();
    yield* toConnectionHeight(s);
    // bottom came first: the string stays made up on the hook, slips open, at least
    // LAYOUT.lowerOffBottomMin off bottom. Every program starts from a made-up string, so nothing else
    // is needed, and setting slips there would leave the top off the stump again
    if (s.q > Q_SLIPS + 1e-6) return;
    yield setSlips();
    yield* bleedOffBeforeBreakOut(s);
    yield breakOutTopDrive();
  }
}

/** Pumps off, then open the bleed-off and confirm the standpipe reads bled off, even if nothing was trapped. */
function* bleedOffBeforeBreakOut(s) {
  if (s.flow > 0) yield ramp('pumpsDown', 0);
  yield tween('bleedOff', ACT.bleedOff.screen, { sppHeld: 0 }, { end: (st) => { st.sppHeld = 0; } });
}

export function* idleProgram(s) {
  yield* stopRotation(s);
  if (s.connected) yield* pumpsOffAndBleed(s);
}

/** Drill ahead on bottom. The last 0.3 m above connection height is not interrupted: the stand is drilled down. */
function drillAhead() {
  return {
    key: 'drillAhead',
    label: S.drillAhead.text,
    activity: S.drillAhead.activity,
    moving: true,             // drills at rop on screen from its first tick: realRop times the drilling factor
    duration: Infinity,
    interruptible: (s) => s.q > Q_SLIPS + 0.3 + 1e-9,
    update(s, k, dt) {
      const d = Math.min(L.rop * dt, s.q - L.hoistMin);
      s.q -= d;
      s.drilled += d;
      // the bit is on bottom: lowering the string deepens the hole by the same amount
      s.holeDepth = Math.max(s.holeDepth, s.stringLength - (s.q - SAVER - L.rotaryTopY));
      const target = s.rpmSet;
      s.rpm += Math.sign(target - s.rpm) * Math.min(Math.abs(target - s.rpm), 80 * dt);
    },
    done(s) {
      return s.q <= L.hoistMin + 1e-6;
    },
  };
}

/** Bottom is out of reach of the block: tagging would need the quill below its lower limit. */
const bottomOutOfReach = (s) => offBottom(s) > s.q - L.hoistMin + 1e-9;

/**
 * Wash down to just off bottom with the pumps on, then tag bottom gently. When bottom is further below
 * the bit than the block can lower the string (a string handed back by Live, for example), the string
 * is first washed down to connection height and a stand from the setback is added, as in a drilling
 * connection; with no stand left the program halts. So the tag always ends.
 */
function* washAndTag(s) {
  for (let guard = 0; guard < 4 && bottomOutOfReach(s); guard++) {
    if (s.q > Q_SLIPS + 1e-9) yield move('washDown', Q_SLIPS, stringLimit('washDown'));
    else yield* toConnectionHeight(s);
    if (bottomOutOfReach(s)) {
      if (nextFullSlot(s) < 0) {
        yield haltStep('haltSetbackEmpty');
        return;
      }
      yield* stopRotation(s);
      yield* addStandToString(s);
    }
  }
  if (offBottom(s) > L.tagGap + 1e-6) {
    yield move('washDown', (st) => st.q - (offBottom(st) - L.tagGap), stringLimit('washDown'));
  }
  if (offBottom(s) > 0) {
    yield move('tagBottom', (st) => st.q - offBottom(st), () => L.tagSpeed, { accel: L.tagAccel, minDur: ACT.tag.screen });
  }
}

/** From a made-up string at connection height: slips, break out, add the next stand, back on the pumps and rotating. */
function* addStandToString(s) {
  yield* pumpsOffAndBleed(s);
  yield setSlips();
  yield breakOutTopDrive();
  yield* pickStandFromSetback(s, nextFullSlot(s));
  yield* stabAndSpinIn('stand');
  yield* makeUpTopDriveTo('stand');
  yield tiltDrillDownStep();
  yield pullSlips();
  yield* pumpsUp(s);
  yield* startRotation();
}

/** Making a connection when the stand has been drilled down. */
function* drillingConnection(s) {
  // the state before this step (drilled down, string made up) is a safe place to stop
  yield tween('drilledDown', ACT.rotation.screen, { rpm: 0 }, { safePoint: true, end: (st) => { st.rpm = 0; } });
  yield* toConnectionHeight(s);
  if (nextFullSlot(s) < 0) {
    yield haltStep('haltSetbackEmpty');
    return;
  }
  yield* pumpsOffAndBleed(s);
  yield setSlips();
  yield breakOutTopDrive();
  yield* pickStandFromSetback(s, nextFullSlot(s));
  yield* stabAndSpinIn('stand');
  yield* makeUpTopDriveTo('stand');
  yield tiltDrillDownStep();
  yield pullSlips();
  yield* pumpsUp(s);
  yield* startRotation();
  yield* washAndTag(s);
  s.connections++;
}

/** Why Drilling cannot start from this state, or null. Checked before anything moves. */
export function drillingRefusal(s) {
  const off = offBottom(s);
  if (off > STAND + 1e-6) {
    // contract S7-04: the reason names Trip in; here it says truly why Trip in cannot run, and what can
    if (tripInSetbackEmpty(s)) return `The bit is ${off.toFixed(1)} m off bottom, more than one stand. Trip in cannot run back to bottom: ${noStandToRunIn(s)}`;
    return `The bit is ${off.toFixed(1)} m off bottom, more than one stand. Run back to bottom with Trip in first.`;
  }
  if (!s.connected && off > DRILL_RANGE && nextFullSlot(s) < 0) {
    // Build stands runs only inside casing, so below the shoe the way on is to rack stands back
    return s.bitDepth < L.shoeDepth ? 'No stand left in the setback to reach bottom. Build stands first.' : 'No stand left in the setback to reach bottom. Trip out to rack stands back first.';
  }
  if (s.connected && off > s.q - L.hoistMin + 1e-9 && nextFullSlot(s) < 0) return 'Bottom is below the reach of the top drive and no stand is left in the setback to add. Trip out to rack stands back first.';
  return null;
}

/**
 * Drilling mode: wash down and tag if off bottom, drill a stand down, make a connection with the next
 * stand from the setback, repeat. Holes deepen only here.
 */
export function* drillingProgram(s) {
  clearTripState(s);
  if (!s.connected) {
    yield* addStandAndWashDown(s);
  } else {
    if (s.tripTankLinedUp) yield lineOffTripTank();
    if (s.linkTilt < DRILL_TILT - 0.01 || s.elevator > 0) yield tiltDrillDownStep();
    if (s.slips > 0) yield pullSlips();
    yield* pumpsUp(s);
    // wash and ream down with rotation, then ease onto bottom (drilling manual practice)
    if (Math.abs(s.rpm - s.rpmSet) > 1) yield* startRotation();
    yield* washAndTag(s);
  }
  if (Math.abs(s.rpm - s.rpmSet) > 1) yield* startRotation();
  while (true) {
    yield drillAhead();
    yield* drillingConnection(s);
  }
}

/* ---------------- trip out ---------------- */
/** Why Trip out cannot start from this state, or null. */
/**
 * The way on when a mode is refused: the first of Trip in and Drilling that starts from this state,
 * or, with neither, a true account of what else to do. Neither refusal it reads names this text.
 */
function wayOn(s) {
  if (!tripInRefusal(s)) return 'Run the stands back in with Trip in.';
  if (!drillingRefusal(s)) return 'Start Drilling to drill on with the stands in the setback.';
  return 'No mode can start from here: Reset the rig.';
}

export function tripOutRefusal(s) {
  if (s.connected && s.slips < 1 && s.q > Q_SLIPS + 0.3 + 1e-9 && nextEmptySlot(s) < 0) return `Setback full: there is no slot for the stand above the slips. ${wayOn(s)}`;
  if (!s.tripPrepared && tripNeedsMidStand(s) && nextEmptySlot(s) < 0) return `Setback full: there is no slot for the stand picked up off bottom. ${wayOn(s)}`;
  // the mid-stand pick-up goes to slip height plus one stand; from higher up that is a move down, which
  // must stop at least LAYOUT.lowerOffBottomMin off bottom (a hoist position only Live can leave)
  if (s.connected && s.slips < 1 && s.q > Q_MID_STAND + 1e-9 && offBottom(s) < s.q - Q_MID_STAND + L.lowerOffBottomMin - 1e-9) {
    return `The bit is ${offBottom(s).toFixed(2)} m off bottom with the top drive above one stand over the slips. Drill the stand down with Drilling first.`;
  }
  return null;
}

/**
 * Trip out preparation from a connected string (contract inputs.tripOutOrder): stop rotation and pick
 * up off bottom, circulate clean, ramp down and bleed off, flow check, pump the slug, ramp down and
 * bleed off, line up the trip tank, set slips and break out, wait for the slug to settle. From part
 * way down a stand (q more than 0.3 m above slip height) the pick-up goes to slip height plus one
 * stand with the pumps on, the slips go under the lower connection, and that stand is racked first.
 */
/**
 * The trip out picks up to slip height plus one stand when the block is part way down a stand, or
 * when going to slip height would leave the bit less than 0.3 m off bottom (a string in the slips
 * with the bit on bottom, which only Live can leave).
 */
function tripNeedsMidStand(s) {
  if (s.slips < 1 && s.q > Q_SLIPS + 0.3 + 1e-9) return true;
  const q = s.connected ? s.q : s.stringTopY + SAVER;       // block position once made up to the string
  return offBottom(s) + (Q_SLIPS - q) < 0.3 - 1e-9;
}

function* tripOutPreparation(s) {
  const midStand = tripNeedsMidStand(s);
  yield* stopRotation(s);
  if (s.slips > 0) yield pullSlips();
  if (s.tripTankLinedUp) yield lineOffTripTank();
  // bring the trip tank to a level that takes the settling rise and the first pull before it is lined up
  if (s.tripTankVolume + SETTLE_RISE > L.tripTankHighLevel + 1e-9) yield* tripTankTransfer(s, SETTLE_RISE);
  else yield* tripTankTransfer(s, -standVolume(L.drillDisplacementDry));
  yield* mixSlug(s);
  yield* pumpsUp(s);
  // pumps stay on through either move. From above the target the string is lowered at the running
  // limit under a lowering label (a Live hand-back or manual hoisting can leave the block anywhere);
  // tripOutRefusal and tripNeedsMidStand keep that lowering off bottom
  if (midStand) {
    if (s.q > Q_MID_STAND + 1e-9) yield move('lowerToMidStand', Q_MID_STAND, stringLimit('running'), { minDur: ACT.running.screen });
    else yield move('pickUpMidStand', Q_MID_STAND, stringLimit('pickUp'), { minDur: ACT.pickUp.screen });
  } else {
    yield* toConnectionHeight(s);
  }
  yield step('circulate', ACT.circulate.screen);
  yield* pumpsOffAndBleed(s);
  yield step('flowCheck', ACT.flowCheck.screen);
  // slug: the pumps take suction from the pill tank while they ramp up, then displace it down the pipe
  let pill0 = 0;
  const slugRate = L.slugVolume / (ACT.pumpsUp.screen / 2 + ACT.slug.screen);    // m3 per on-screen second at full flow
  yield* rampAndHold(s, 'pumpSlug', FLOW, ACT.slug.screen, {
    begin: (st) => { pill0 = st.pillTankVolume; },
    // never below what is left once the whole slug is out, whatever the tick size
    during: (st, dt) => { st.pillTankVolume = Math.max(pill0 - L.slugVolume, st.pillTankVolume - slugRate * (st.flow / FLOW) * dt); },
    holdUpdate: (st, k, dt) => { st.pillTankVolume = Math.max(pill0 - L.slugVolume, st.pillTankVolume - slugRate * dt); },
    end: (st) => { st.pillTankVolume = pill0 - L.slugVolume; st.slugInPipe = L.slugVolume; },
  });
  yield* pumpsOffAndBleed(s);
  yield lineUpTripTank(L.drillDisplacementDry);
  if (midStand) {
    // slips under the lower connection; the iron roughneck breaks it out at the floor, so the stand
    // above it hangs from the saver sub (Varco TDS-11SA back-reaming order: stand first, then top drive)
    let mt0 = 0;
    yield tween('setSlipsMidStand', ACT.slips.screen, { slips: 1 }, {
      begin: (st) => { mt0 = st.linkTilt; },
      during: (st, k) => { st.linkTilt = lerp(mt0, 0, smooth(clamp01(k / L.midStandTiltShare))); st.elevator = smooth(clamp01((k - 1 + L.midStandLatchShare) / L.midStandLatchShare)); },
      end: (st) => { st.handlerGoal = YAW_V_DOOR; },
    });
    yield tween('roughneckIn', ACT.roughneck.screen, { roughneck: 1 }, GRIP);
    yield spin('breakOutLower', 2.5, -5, gripped((st, d) => { st.stand.spin += d; st.roughneckSpin += d * 4; }), {
      begin: (st) => {
        const t = makeTubularState(STAND, new V3(0, st.stringTopY, 0), DOWN);
        t.attach = 'quill';
        t.spin = st.stringSpin;
        t.slot = nextEmptySlot(st);
        st.stand = t;
        st.connected = false;
        setStringTop(st, STUMP_Y);
      },
    });
    yield tween('roughneckOut', ACT.roughneck.screen, { roughneck: 0 }, GRIP);
  } else {
    yield setSlips();
  }
  // with a stand on the saver sub, it is left standing on the stump when the top drive breaks out
  yield breakOutTopDrive();
  let tt0 = 0;
  yield step('slugSettle', ACT.slugSettle.screen, (st, k) => {
    // the heavy slug falls in the pipe and pushes mud out into the trip tank
    st.tripTankVolume = tt0 + L.slugVolume * (L.slugDensity / L.mudDensity - 1) * k;
  }, {
    begin: (st) => { tt0 = st.tripTankVolume; },
    end: (st) => { st.slugInPipe = 0; st.tripPrepared = true; },
  });
  if (midStand) {
    // the elevator is closed round the stand below its box: hoist until it seats, then rack the stand
    yield tween('seatUnderBox', 0, { q: (st) => qForElevatorY(st.stand.top.y - L.elevatorSeat, 0) }, {
      speed: 0.8, minDur: 1.5,
      end: (st) => { st.stand.attach = 'elevator'; st.stand.latched = true; },
    });
    yield* rackStandBack(s.stand.slot);
  }
}

const tripFlowCheck = () => step('flowCheck', ACT.flowCheck.screen);
/** Ready to lower the empty elevator for the next stand: string in the slips, nothing made up to the saver sub. */
const tripReadyToPull = (s) => !s.connected && !s.saverMadeUp && !s.stringInElevator && s.slips >= 0.999 && s.tripTankLinedUp && !s.stand;

/** A new trip: clear every per-trip field (declared together in createState), make up and prepare. */
function* newTrip(s) {
  clearTripState(s);
  s.shoeChecked = s.bitDepth < L.shoeDepth;
  if (!s.connected) yield* makeUpToString();
  yield* tripOutPreparation(s);
}

/**
 * Trip out mode: preparation, then pull on elevators and rack each stand in the fingerboard until
 * the setback is full. Stands are not counted off screen: the trip then halts and says so.
 */
export function* tripOutProgram(s) {
  // a prepared trip resumes only from where it stopped: string in the slips, top drive broken out,
  // trip tank lined up. Anything else means the string, connection or fluid state was changed.
  if (s.tripPrepared && !tripReadyToPull(s)) clearTripState(s);
  if (!s.tripPrepared) yield* newTrip(s);
  while (true) {
    if (!s.fiveChecked && s.tripRacked >= 5) { s.fiveChecked = true; yield tripFlowCheck(); }
    const slot = nextEmptySlot(s);
    if (slot < 0) {
      yield haltStep('haltSetbackFull');
      return;
    }
    yield* tripTankTransfer(s, -standVolume(L.drillDisplacementDry));
    // guard on the step itself: the empty elevator is never lowered to the rotary table unless the
    // string is in the slips with the top drive broken out. Otherwise the trip is not prepared.
    if (!tripReadyToPull(s)) {
      yield* newTrip(s);
      if (!tripReadyToPull(s)) throw new Error('Trip out: the string is not in the slips with the top drive broken out after preparation');
      continue;
    }
    let tilt0 = 0;
    let el0 = 0;
    yield move('lowerToRotary', Q_TRIP_LATCH, emptyLimit, {
      minDur: ACT.emptyElevator.screen,
      safePoint: true,
      begin: (st) => { tilt0 = st.linkTilt; el0 = st.elevator; },
      during: (st, f) => { st.linkTilt = lerp(tilt0, 0, smooth(f)); st.elevator = lerp(el0, 0, smooth(f)); },
    });
    yield tween('latchStump', ACT.latch.screen, { elevator: 1 }, { end: (st) => { st.stringInElevator = true; } });
    yield tween('pullSlips', ACT.slips.screen, { q: (st) => st.q + 0.2, slips: 0 });
    yield move('pullStand', (st) => st.q + STAND, stringLimit('pulling'), { minDur: ACT.pulling.screen });
    yield tween('slackOffSlips', ACT.slips.screen, { q: (st) => st.q - 0.2, slips: 1 });
    if (!s.shoeChecked && s.bitDepth < L.shoeDepth) { s.shoeChecked = true; yield tripFlowCheck(); }
    yield tween('roughneckIn', ACT.roughneck.screen, { roughneck: 1 }, GRIP);
    yield spin('breakOutStand', 2.5, -5, gripped((st, d) => { st.stand.spin += d; st.roughneckSpin += d * 4; }), {
      begin: (st) => {
        const t = makeTubularState(STAND, new V3(0, st.stringTopY, 0), DOWN);
        t.attach = 'elevator';
        t.latched = true;
        t.slot = slot;
        t.spin = st.stringSpin;
        st.stand = t;
        st.stringInElevator = false;
        setStringTop(st, STUMP_Y);
      },
    });
    yield tween('roughneckOut', ACT.roughneck.screen, { roughneck: 0 }, GRIP);
    yield* rackStandBack(slot);
  }
}

/* ---------------- trip in ---------------- */
/** Why Trip in cannot start from this state, or null. */
/**
 * Why Trip in cannot start from this state, or null. A made-up string is refused only within one stand
 * of bottom, the same threshold at which Drilling starts, so between them one of the two always starts.
 */
export function tripInRefusal(s) {
  if (s.connected && offBottom(s) <= STAND + 1e-6) {
    const d = drillingRefusal(s);
    return d ? `The string is made up within one stand of bottom, and Drilling cannot start: ${d}` : 'The string is made up within one stand of bottom. Start Drilling to wash down and tag.';
  }
  if (!s.connected && offBottom(s) <= 0.05) return 'The bit is already on bottom. Start Drilling.';
  if (tripInSetbackEmpty(s)) return `The bit is ${offBottom(s).toFixed(1)} m off bottom and ${noStandToRunIn(s)}`;
  return null;
}

/** Trip in would have to run a stand and the setback holds none. */
function tripInSetbackEmpty(s) {
  return nextFullSlot(s) < 0 && offBottom(s) > STAND + L.standOffBottomMargin;
}
/** What to do when no stand is left to run in: Trip out has room (the setback is empty); Build stands only inside casing. */
function noStandToRunIn(s) {
  return s.bitDepth < L.shoeDepth
    ? 'no stand is left in the setback to run in. Build stands first, or Trip out to rack stands back.'
    : 'no stand is left in the setback to run in. Trip out to rack stands back first.';
}

/**
 * Trip in mode (contract inputs.tripInOrder): line up the trip tank, run racked stands, fill the pipe
 * and break circulation at the shoe, make up the top drive on the last stand, ramp the pumps up, wash
 * down, tag bottom, pick up and circulate. A float in the string keeps the pipe empty, so the trip
 * tank rises by the closed-end displacement as each stand goes in.
 */
export function* tripInProgram(s) {
  // trip in changes the string: the trip out fields go; the shoe circulation of a resumed trip in stays
  clearTripState(s, { keepShoe: true });
  if (s.connected) {
    if (!bottomOutOfReach(s)) {
      // bottom is within the block's reach: wash down and tag as Drilling does, no stand to run
      yield* stopRotation(s);
      if (s.tripTankLinedUp) yield lineOffTripTank();
      if (s.linkTilt < DRILL_TILT - 0.01 || s.elevator > 0) yield tiltDrillDownStep();
      if (s.slips > 0) yield pullSlips();
      yield* pumpsUp(s);
      yield* startRotation();
      yield* washAndTag(s);
      yield* tripInFinish(s);
      return;
    }
    // a made-up string more than a stand off bottom: to connection height, slips, break out, then run stands
    yield* stopRotation(s);
    if (s.flow > 0) yield ramp('pumpsDown', 0);
    if (s.slips > 0) yield pullSlips();
    yield* toConnectionHeight(s);
    yield* bleedOffBeforeBreakOut(s);
    yield setSlips();
    yield breakOutTopDrive();
  }
  yield lineUpTripTank(L.drillDisplacementClosed);
  while (true) {
    // at the shoe: the bit is inside casing and the next stand would take it into open hole
    if (!s.shoeCirculated && s.bitDepth < L.shoeDepth && s.bitDepth + STAND > L.shoeDepth) yield* circulateAtShoe(s);
    const slot = nextFullSlot(s);
    // the last stand (made up and washed down) also goes in on the trip tank until the top drive is made up
    yield* tripTankTransfer(s, standVolume(L.drillDisplacementClosed));
    if (offBottom(s) <= STAND + L.standOffBottomMargin || slot < 0) break;
    yield* runStandIn(s, slot);
  }
  if (offBottom(s) > STAND + L.standOffBottomMargin) {
    yield haltStep('haltTripInEmpty');
    return;
  }
  yield* addStandAndWashDown(s);
  if (s.halt) return;
  yield* tripInFinish(s);
}

/** After the tag: pick up off bottom, circulate, stop rotation. */
function* tripInFinish(s) {
  yield move('pickUpAfterTag', (st) => st.q + L.pickUpAfterTag, () => L.pickUpAfterTagSpeed, { accel: L.pickUpAfterTagAccel, minDur: ACT.pickUp.screen });
  yield step('circulate', ACT.circulate.screen);
  yield* stopRotation(s);
  s.shoeCirculated = false;
}

/** Run one racked stand into the hole on elevators. */
function* runStandIn(s, slot) {
  yield* pickStandFromSetback(s, slot);
  yield* stabAndSpinIn('stand');
  // the stand is now part of the string; the elevator seats below its box and takes the weight
  yield tween('latchForRun', ACT.latch.screen, { q: (st) => qForElevatorY(st.stand.top.y - L.elevatorSeat, 0), elevator: 1 }, {
    end: (st) => {
      setStringTop(st, st.stand.top.y);
      st.stringSpin = st.stand.spin;
      st.stand = null;
      st.stringInElevator = true;
    },
  });
  yield tween('pickUpRun', ACT.slips.screen, { q: (st) => st.q + 0.2, slips: 0 });
  yield move('runStand', (st) => st.q - (st.stringTopY - STUMP_Y), stringLimit('running'), { minDur: ACT.running.screen,
    begin: (st) => { const b = st.bitDepth + (st.stringTopY - STUMP_Y); if (!st.shoeCirculated && b < L.shoeDepth && b + STAND > L.shoeDepth) st.handlerGoal = YAW_WELL; } });
  yield tween('slackOffRun', ACT.slips.screen, { slips: 1 });
  yield tween('openElevator', ACT.latch.screen, { elevator: 0, q: (st) => st.q + 0.3 }, {
    begin: (st) => { st.stringInElevator = false; },
    end: (st) => { st.standsRun++; },
  });
}

/** Fill the pipe and break circulation at the shoe with returns to the active system, then break out. */
function* circulateAtShoe(s) {
  yield* makeUpToString();
  yield lineOffTripTank();
  yield* rampAndHold(s, 'fillPipe', FLOW * L.fillPipeFlow, ACT.fillPipe.screen);
  yield* rampAndHold(s, 'breakCirculation', FLOW * L.breakCirculationFlow, ACT.breakCirculation.screen);
  yield* pumpsOffAndBleed(s);
  yield lineUpTripTank(L.drillDisplacementClosed);
  yield breakOutTopDrive();
  s.shoeCirculated = true;
}

/* ---------------- stand building ---------------- */
/** Build stands only with the bit inside casing or out of the hole. */
export function buildStandsRefusal(s) {
  if (s.bitDepth >= L.shoeDepth) {
    const why = `The bit is at ${s.bitDepth.toFixed(1)} m, below the casing shoe at ${L.shoeDepth} m. Build stands only with the bit inside casing`;
    // Trip out takes the bit up toward the shoe only when it can start; otherwise say what can
    return tripOutRefusal(s) ? `${why}, and Trip out cannot start: ${tripOutRefusal(s)}` : `${why}: Trip out first.`;
  }
  return null;
}

/** Hoist the joint off the catwalk: pin slides up the trough, then is tailed in until it hangs plumb under the elevator. */
function hoistOffCatwalk(tiltEnd) {
  const R = JOINT - L.elevatorSeat;
  // the tailed pin ends tailClearance above the trough end, so it passes over the box in the mousehole
  const yEnd = PICK.endPoint.y + L.tailClearance;
  const qHang = qForElevatorY(yEnd + R, tiltEnd);
  const f = troughFrame(1);
  const T = f.T.clone().addScaledVector(f.n, L.troughAxisOffset);
  const u = f.u.clone();
  const E = new V3();
  const pin = new V3();
  const w = new V3();
  let left = false;
  return {
    key: 'hoistOffCatwalk',
    label: S.hoistOffCatwalk.text,
    activity: S.hoistOffCatwalk.activity,
    duration: 8,
    begin() { left = false; },
    update(s, k) {
      s.q = lerp(PICK.q, qHang, smooth(k));
      s.linkTilt = Math.max(lerp(PICK_TILT, tiltEnd, smooth(clamp01(k / 0.65))), linkTiltMin(s.q));
      elevatorPoint(s.q, s.linkTilt, E);
      let onTrough = false;
      if (!left) {
        w.subVectors(E, T);
        const b = w.dot(u);
        const disc = b * b - w.lengthSq() + R * R;
        if (disc >= 0) {
          const sPin = b - Math.sqrt(disc);
          if (sPin <= L.troughLength) { pin.copy(T).addScaledVector(u, sPin); onTrough = true; }
        }
        if (!onTrough) left = true;
      }
      if (!onTrough) {
        const dy = Math.min(R, E.y - yEnd);
        pin.set(0, yEnd, E.z + Math.sqrt(Math.max(0, R * R - dy * dy)));
      }
      s.single.axis.subVectors(pin, E).normalize();
      s.single.top.copy(E).addScaledVector(s.single.axis, -L.elevatorSeat);
    },
    end(s) {
      s.single.attach = 'elevator';
      s.single.axis.copy(DOWN);
    },
  };
}

/* ---- pipe rack -> catwalk: the joint rolls along the rack and down the indexer arms ---- */
const TJ_R = L.toolJointOD / 2;
const ARM_X0 = rackPipeX(0, 0) - 0.2;                           // rack end of the sloping indexer arms
const ARM_Y0 = rackLayerY(L.rackLayers - 1) - 0.08;
const ARM_X1 = 0.95;                                            // catwalk end, above the trough edge
const ARM_Y1 = 1.5;
/** Height of the joint centreline while it rolls from the rack to the catwalk edge. */
function rollY(x, rackY) {
  if (x >= ARM_X0) return rackY;
  const onArm = lerp(ARM_Y1, ARM_Y0, (x - ARM_X1) / (ARM_X0 - ARM_X1)) + 0.05 + TJ_R;
  return Math.min(rackY, onArm) + Math.max(0, onArm - rackY) * smooth(clamp01((ARM_X0 - x) / 0.4));
}

/** One joint: pipe rack, indexer arms, catwalk trough, V-door, elevator, ending plumb over the mousehole. */
function* fetchJoint(s, { safePoint = false } = {}) {
  const item = RACK_PICK_LIST[s.rackPicked];
  const top0 = new V3(item.x, item.y, item.zc - JOINT / 2);
  const sTop0 = L.catwalkTailZ0 - top0.z;
  const troughY0 = troughPoint(0, 0).y;
  const edgeY = rollY(ARM_X1, item.y);
  const skateBehind = (sTop) => sTop - JOINT - 0.35;
  // start angle chosen so the paint stripe lines up with the pipe already in the mousehole after make-up
  const spin0 = (s.build ? s.build.spin : 0) - item.x / TJ_R;

  yield step('rackIndexer', Math.max(2, (item.x - ARM_X1) / 1.1), (st, k) => {
    const x = lerp(item.x, ARM_X1, smooth(k));
    st.single.top.x = x;
    st.single.top.y = rollY(x, item.y);
    st.single.spin = spin0 + (item.x - x) / TJ_R;
  }, {
    safePoint,
    begin: (st) => {
      st.single = makeTubularState(JOINT, top0, new V3(0, 0, 1));
      st.single.rackIndex = st.rackPicked;
      st.single.spin = spin0;
      st.rackPicked++;
    },
  });
  yield step('kickerArms', 1.4, (st, k) => {
    const e = smooth(k);
    const x = lerp(ARM_X1, 0, e);
    st.single.top.x = x;
    st.single.top.y = lerp(edgeY, troughY0, e) + 0.28 * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - e);
    st.single.spin = spin0 + (item.x - x) / TJ_R;
  }, { end: (st) => { st.single.attach = 'trough'; st.single.s = sTop0; } });

  // with pipe standing in the mousehole, the open elevator first rises clear of its box, so it does not
  // swing through that pipe when the links tilt out to the V-door
  if (s.build) {
    yield tween('liftElevatorClear', 1.5, { q: (st) => qForElevatorY(st.build.top.y + L.mouseholeElevatorClear, st.linkTilt), elevator: 0 });
  }
  let q0 = 0;
  const ct = tiltTurn(YAW_V_DOOR);
  let sk0 = 0;
  yield {
    key: 'catwalkRaise',
    label: S.catwalkRaise.text,
    activity: S.catwalkRaise.activity,
    duration: 6,
    begin(st) {
      q0 = st.q;
      ct.begin(st);
      sk0 = st.skateS;
      this.duration = Math.max(6, Math.abs(PICK.q - q0) / H);
    },
    update(st, k) {
      const e = smooth(k);
      st.catwalk = k;
      st.skateS = lerp(sk0, skateBehind(sTop0), e);
      st.q = lerp(q0, PICK.q, e);
      // the fingerboard, the V-door pick-up point and the mousehole are all on the same side: one tilt move
      st.linkTilt = ct.at(st, PICK_TILT, e);
      st.elevator = 0;
    },
  };
  yield step('skatePush', 4, (st, k) => {
    st.single.s = lerp(sTop0, PICK.sTop, smooth(k));
    st.skateS = skateBehind(st.single.s);
  });
  yield tween('latchBelowBox', ACT.latch.screen, { elevator: 1 }, {
    end: (st) => { st.single.latched = true; st.single.attach = 'none'; },
  });
  yield hoistOffCatwalk(MOUSE_TILT);
  yield tween('catwalkLower', 4, { catwalk: 0, skateS: 2 });
}

/** Make up the hanging joint onto the pipe standing in the mousehole. */
function* makeUpInMousehole() {
  yield tween('stabMousehole', 0, { q: () => qForElevatorY(MOUSE_TOP_Y + JOINT - L.elevatorSeat, MOUSE_TILT) }, {
    speed: 1, minDur: 1.5,
    end: (st) => {
      const t = st.single;
      t.attach = 'none';
      t.latched = false;      // weight on the mousehole; the closed elevator only steadies the joint
      t.top.set(0, MOUSE_TOP_Y + JOINT, MOUSE_Z);
      t.axis.copy(DOWN);
    },
  });
  yield tween('roughneckToMousehole', 2, { roughneck: 1, roughneckSwing: 1 }, GRIP);
  yield spin('roughneckSpinMousehole', 2.5, 4.92, gripped((st, d) => { st.single.spin += d; st.roughneckSpin += d * 4; }));
  yield spin('torqueUp', 1, 0.08, gripped((st, d) => { st.single.spin += d; }));
  yield tween('roughneckPark', 2, { roughneck: 0, roughneckSwing: 0 }, GRIP);
}

/**
 * Build stands mode on a triple rig: build stands in the mousehole from singles off the pipe rack and
 * rack them in the fingerboard. Runs only with the bit inside casing; the string stays in the slips
 * with the top drive broken out and the well on the trip tank.
 */
export function* buildStandsProgram(s) {
  if (s.connected) {
    // breaking out a made-up string changes the connection and fluid state: no prepared trip carries over
    clearTripState(s);
    yield* stopRotation(s);
    if (s.slips < 1) yield* toConnectionHeight(s);
    yield* pumpsOffAndBleed(s);
    if (!s.tripTankLinedUp) yield lineUpTripTank(L.drillDisplacementDry);
    if (s.slips < 1) yield setSlips();
    yield breakOutTopDrive();
  }
  if (!s.tripTankLinedUp) yield lineUpTripTank(L.drillDisplacementDry);
  const qLanded = qForElevatorY(MOUSE_TOP_Y - L.elevatorSeat, MOUSE_TILT);
  while (true) {
    const slot = nextEmptySlot(s);
    if (slot < 0) {
      yield haltStep('haltBuildFull');
      return;
    }
    if (s.rackPicked + L.standJoints > RACK_PICK_LIST.length) {
      yield haltStep('haltRackEmpty');
      return;
    }

    /* ---- joint 1: into the mousehole ---- */
    yield* fetchJoint(s, { safePoint: true });
    yield tween('lowerIntoMousehole', 0, { q: qLanded }, { speed: 1.5, minDur: 2 });
    yield tween('jointLanded', ACT.latch.screen, { elevator: 0 }, {
      begin: (st) => {
        const t = st.single;
        t.attach = 'mousehole';
        t.latched = false;
        t.top.set(0, MOUSE_TOP_Y, MOUSE_Z);
        t.axis.copy(DOWN);
        st.build = t;
        st.single = null;
      },
    });

    /* ---- joint 2: make a double, lower it into the deep mousehole ---- */
    yield* fetchJoint(s);
    yield* makeUpInMousehole();
    yield step('doubleMadeUp', 0.8, noop, {
      begin: (st) => {
        const b = st.build;
        b.len += JOINT;
        b.top.copy(st.single.top);
        b.spin = st.single.spin;
        b.attach = 'elevator';
        b.latched = true;
        st.single = null;
      },
    });
    yield tween('lowerDouble', 0, { q: qLanded }, { speed: 1.5, minDur: 3 });
    yield tween('doubleLanded', ACT.latch.screen, { elevator: 0 }, {
      begin: (st) => { st.build.attach = 'mousehole'; st.build.latched = false; st.build.top.set(0, MOUSE_TOP_Y, MOUSE_Z); },
    });

    /* ---- joint 3: make the triple, pull it and rack it back ---- */
    yield* fetchJoint(s);
    yield* makeUpInMousehole();
    yield step('tripleMadeUp', 0.8, noop, {
      begin: (st) => {
        const t = makeTubularState(STAND, st.single.top, DOWN);
        t.spin = st.single.spin;
        t.attach = 'elevator';
        t.latched = true;
        t.slot = slot;
        st.stand = t;
        st.build = null;
        st.single = null;
      },
    });
    const seatClear = STUMP_Y + 0.25 + STAND - L.elevatorSeat;       // elevator height with the pin 0.25 m above the stump
    yield tween('pullFromMousehole', 0, { q: qForElevatorY(seatClear, MOUSE_TILT) }, { speed: H, minDur: 4 });
    yield step('swingFromMousehole', 2.5, (st, k) => {
      st.linkTilt = lerp(MOUSE_TILT, 0, smooth(k));
      st.q = qForElevatorY(seatClear, st.linkTilt);
    });
    yield* rackStandBack(slot, { lift: false, built: true });
  }
}
