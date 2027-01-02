import { LAYOUT as L } from '../layout.js';
import { roughneckGripFor } from './roughneckShape.js';
import { createState, deriveState, clearTripState, tickHandler, settleHandler, SAVER, STUMP_Y } from './rigState.js';
import { Sequencer, tickRotation } from './sequencer.js';
import {
  idleProgram, drillingProgram, tripOutProgram, tripInProgram, buildStandsProgram, handOverProgram, needsHandOver, handOverBlocked,
  drillingRefusal, tripOutRefusal, tripInRefusal, buildStandsRefusal,
} from './sequences.js';

/** Panel modes. The ids are stable (`hoisting` stays the trip out id); only the names are shown. */
export const MODES = [
  { id: 'idle', name: 'Idle' },
  { id: 'drilling', name: 'Drilling' },
  { id: 'hoisting', name: 'Trip out' },
  { id: 'tripIn', name: 'Trip in' },
  { id: 'pipe', name: 'Build stands' },
  { id: 'live', name: 'Live telemetry (external)' },
];
export const modeName = (id) => MODES.find((m) => m.id === id)?.name ?? id;

const MAX_TICK = L.maxSimTick;

const PROGRAMS = {
  idle: idleProgram,
  drilling: drillingProgram,
  hoisting: tripOutProgram,
  tripIn: tripInProgram,
  pipe: buildStandsProgram,
};
/** Checks made before a mode starts. A refusal leaves the rig state untouched. */
const REFUSALS = {
  drilling: drillingRefusal,
  hoisting: tripOutRefusal,
  tripIn: tripInRefusal,
  pipe: buildStandsRefusal,
};
const START_MESSAGES = {
  idle: 'Idle: stopping rotation, ramping the pumps down and bleeding off. Hoist and RPM are then under manual control.',
  drilling: 'Drilling: wash down and tag bottom, drill each stand down, then make a connection with the next stand from the setback.',
  hoisting: 'Trip out: circulate, flow check, slug, line up the trip tank, then pull on elevators and rack stands in the fingerboard.',
  tripIn: 'Trip in: run racked stands back to bottom on the trip tank, fill the pipe and break circulation at the shoe, wash down and tag.',
  pipe: 'Build stands: building triple stands in the mousehole from singles off the rack, with the bit inside casing.',
};

/** Reason given when a hand-over from Live ends with the string still off the stump. */
export const HANDOVER_REFUSAL = 'The string top is too high for the top drive to take it over from the live feed and lift the bit off bottom. '
  + 'Switch to Live telemetry and set the string in the slips lower down.';

const MANUAL_HOIST_ACCEL = 4.0;      // m/s^2, smooth ramp in casing or with empty top drive
const MANUAL_OPEN_ACCEL = 0.6;       // m/s^2, smooth ramp in open hole (reaches 0.3 m/s in 0.5 s)

/**
 * Manual hoist (Idle) over `dt` seconds of real time toward `target`: the new hoist position.
 * With the string made up and the bit below the casing shoe the block moves at most at the
 * open-hole trip speed (LAYOUT.tripSpeedOpenHole), up or down; inside casing, or with no string
 * made up, at most at LAYOUT.hoistSpeed. Ramps velocity smoothly from rest and brakes using
 * stopping distance toward the target (and down to open-hole speed ahead of the casing shoe).
 * If `velState` ({ v }) is passed, its signed velocity `v` (m/s) is updated in place.
 */
export function manualHoist(s, target, dt, velState = null) {
  let q = s.q;
  let v = velState ? velState.v : 0;
  let rem = dt;
  for (let i = 0; i < 6 && rem > 1e-12; i++) {
    const diff = target - q;
    const dist = Math.abs(diff);
    if (dist <= 1e-12) {
      v = 0;
      break;
    }
    const dir = Math.sign(diff);
    let vmax = L.hoistSpeed;
    let accel = MANUAL_HOIST_ACCEL;
    let toBoundary = Infinity;
    let boundaryV = Infinity;
    if (s.connected) {
      // a made-up string moves with the block: lowering the block deepens the bit by the same amount
      const bit = s.bitDepth + (s.q - q);
      const open = bit > L.shoeDepth + 1e-9 || (dir < 0 && bit >= L.shoeDepth - 1e-9);
      vmax = open ? L.tripSpeedOpenHole : L.hoistSpeed;
      accel = open ? MANUAL_OPEN_ACCEL : MANUAL_HOIST_ACCEL;
      if (open && dir > 0) {
        toBoundary = bit - L.shoeDepth;
      } else if (!open && dir < 0) {
        toBoundary = L.shoeDepth - bit;
        // brake ahead of the shoe so we enter open hole at or below tripSpeedOpenHole
        boundaryV = Math.sqrt(L.tripSpeedOpenHole * L.tripSpeedOpenHole + 2 * accel * Math.max(0, toBoundary));
      }
    }

    // if moving opposite to the desired direction (target reversed), decelerate to rest first
    if (v * dir < -1e-12) {
      const mag = Math.abs(v);
      const tStop = Math.min(rem, mag / accel);
      const nextMag = Math.max(0, mag - accel * tStop);
      const avg = 0.5 * (mag + nextMag);
      const moveDir = Math.sign(v);
      q += moveDir * avg * tStop;
      v = moveDir * nextMag;
      rem -= tStop;
      continue;
    }

    const curSpeed = Math.max(0, v * dir);
    const brakeV = Math.sqrt(2 * accel * dist);
    const cap = Math.min(vmax, brakeV, boundaryV);
    let nextSpeed;
    if (curSpeed < cap) nextSpeed = Math.min(cap, curSpeed + accel * rem);
    else nextSpeed = Math.max(cap, curSpeed - accel * rem);
    // never exceed the hard segment cap or braking limit on this tick
    nextSpeed = Math.min(nextSpeed, cap);
    const avgSpeed = Math.min(cap, 0.5 * (curSpeed + nextSpeed));
    const room = Math.min(dist, Math.max(0, toBoundary));
    const moveDist = avgSpeed * rem;
    if (moveDist <= 1e-15) {
      // snap tiny residual distance to target if already at rest
      if (dist <= 0.5 * accel * rem * rem + 1e-12) {
        q = target;
        v = 0;
      }
      break;
    }
    if (moveDist >= room) {
      const frac = room / moveDist;
      const used = rem * frac;
      q += dir * room;
      if (room >= dist - 1e-12) {
        q = target;
        v = 0;
        break;
      }
      v = dir * Math.min(vmax, curSpeed + (nextSpeed - curSpeed) * frac);
      rem -= used;
    } else {
      q += dir * moveDist;
      v = dir * nextSpeed;
      rem = 0;
    }
  }
  if (Math.abs(target - q) <= 1e-12) {
    q = target;
    v = 0;
  }
  if (velState) velState.v = v;
  return q;
}

/**
 * Mode controller shared by the view and the checks. Holds the rig state and the step sequencer.
 * Mode changes requested while a program runs are deferred to the next safe point (the panel route:
 * request a stop, run to the next safe point, start the new mode). A mode whose preconditions fail
 * is refused with a reason, before anything moves. No meshes and no browser APIs.
 */
export class ModeController {
  constructor() {
    this.state = createState();
    deriveState(this.state);
    settleHandler(this.state);
    this.seq = new Sequencer(this.state);
    this.mode = 'idle';
    this.pending = null;
    this.refusal = null;
    this.hoistTarget = this.state.q;
    this._hoistVel = { v: 0 };   // signed manual hoist velocity (m/s)
    this.live = null;            // LiveDriver, when telemetry is available
    this.handingOver = false;    // the running program is the hand-over from Live
    this.onStatus = () => {};
    this.onTick = null;
    this.simSpeed = 1;           // panel sim speed setting
    this.paused = false;
    this.state.label = 'Idle';
    this.state.activity = 'idle';
  }

  get busy() {
    return this.seq.active;
  }

  status(msg, level = 'info') {
    this.onStatus(msg, level);
  }

  /** Ask for a mode. Deferred to the next safe point while a program runs. */
  setMode(mode) {
    this.refusal = null;
    if (this.seq.active) {
      if (mode === this.mode && !this.pending) return true;
      this.pending = mode;
      this.seq.requestStop();
      this.status(`Finishing the current operation safely before switching to ${modeName(mode)}.`, 'warn');
      return true;
    }
    if (this.mode === 'live' && mode !== 'live') this.leaveLive();
    if (mode !== 'live') {
      if (needsHandOver(this.state)) {
        // the string is not where the built-in procedures start from: hand it over first, then start
        // (or refuse) the requested mode from the state the hand-over leaves
        this.mode = 'idle';
        this.pending = mode;
        // (no hand-over steps can run on a string the top drive cannot take over: the request is refused)
        if (!handOverBlocked(this.state)) this.status(`Taking the string over from the live feed before ${modeName(mode)}: slips, elevator and top drive.`, 'info');
        this.handingOver = true;
        this.seq.start(handOverProgram(this.state), (reason) => this.onProgramEnd(reason));
        return true;
      }
    }
    return this.startMode(mode);
  }

  /**
   * Give the rig back to the built-in procedures. The string stays where the feed left it; activity
   * and label go back to manual control before any refusal test, so nothing still says Live.
   */
  leaveLive() {
    if (this.live && this.live.attached) this.live.detach(this.state);
    deriveState(this.state);
    settleHandler(this.state);
    this.state.external = false;
    this.mode = 'idle';
    this.toManual();
    this.hoistTarget = this.state.q;
    this._hoistVel.v = 0;
  }

  startMode(mode) {
    this.pending = null;
    this._hoistVel.v = 0;
    if (mode === 'live') {
      if (!this.live) {
        this.mode = 'idle';
        this.refusal = 'Live telemetry is not available in this build.';
        this.status(this.refusal, 'warn');
        return false;
      }
      this.mode = 'live';
      this.liveSpell = null;     // no drilling spell carries over from an earlier Live session
      // the feed drives the string, connection and fluids: no prepared trip carries over (one shared place)
      clearTripState(this.state);
      this.state.external = true;
      this.live.attach(this.state);
      this.status('Live telemetry: the model follows the external feed. Built-in procedures are suspended.', 'ok');
      return true;
    }
    const why = REFUSALS[mode] ? REFUSALS[mode](this.state) : null;
    if (why) {
      this.refusal = why;
      this.mode = 'idle';
      this.status(`${modeName(mode)} refused: ${why}`, 'warn');
      return false;
    }
    this.mode = mode;
    this.status(START_MESSAGES[mode]);
    this.seq.start(PROGRAMS[mode](this.state), (reason) => this.onProgramEnd(reason));
    return true;
  }

  onProgramEnd(reason) {
    const s = this.state;
    this.hoistTarget = s.q;
    this._hoistVel.v = 0;
    const handedOver = this.handingOver;
    this.handingOver = false;
    if (handedOver && this.pending && needsHandOver(s)) {
      // the hand-over could not put the string where the built-in procedures start from: refuse the
      // request rather than start it, or repeat the hand-over, from there
      const next = this.pending;
      this.pending = null;
      this.mode = 'idle';
      this.toManual();
      this.refusal = HANDOVER_REFUSAL;
      this.status(`${modeName(next)} refused: ${this.refusal}`, 'warn');
      return;
    }
    if (this.pending) {
      const next = this.pending;
      this.pending = null;
      this.mode = 'idle';
      this.toManual();
      this.startMode(next);
      return;
    }
    if (reason === 'halted') this.status(s.halt, 'warn');
    else if (this.mode === 'idle') this.status('Idle: manual control of hoist and rotation.', 'info');
    else this.status('Operation stopped at a safe point. Manual control.', 'info');
    this.mode = 'idle';
    this.toManual();
  }

  toManual() {
    this.state.label = 'Manual control';
    this.state.activity = 'idle';
    deriveState(this.state);
  }

  /** Lowest manual hoist position: above the string in the slips, or with the bit not lowered onto bottom. */
  manualFloor() {
    const s = this.state;
    if (!s.connected) return s.stringTopY + SAVER + 0.3;
    const offBottom = s.holeDepth - s.bitDepth;
    return Math.max(L.hoistMin, s.q - Math.max(0, offBottom - 0.02));
  }

  /** Manual hoist target (Idle only). Returns the clamped target actually applied. */
  setHoistTarget(y) {
    if (this.seq.active || this.mode !== 'idle') return this.hoistTarget;
    this.hoistTarget = Math.min(L.hoistMax, Math.max(this.manualFloor(), y));
    return this.hoistTarget;
  }

  reset() {
    this.seq.abort();
    this.handingOver = false;
    if (this.live) { this.live.attached = false; this.live.stand = null; this.live.visit = null; }   // a reset rig has no stand in hand
    const rpmSet = this.state.rpmSet;
    const fresh = createState();
    Object.keys(this.state).forEach((k) => delete this.state[k]);
    Object.assign(this.state, fresh, { rpmSet: fresh.rpmSet });
    deriveState(this.state);
    settleHandler(this.state);
    this.state.label = 'Idle';
    this.state.activity = 'idle';
    this.mode = 'idle';
    this.pending = null;
    this.refusal = null;
    this.hoistTarget = this.state.q;
    this._hoistVel.v = 0;
    this.keptRpmSet = rpmSet;
  }

  /** Replace the rig state (a plain copy from an earlier run) at a safe point. For checks. */
  loadState(plain) {
    this.seq.abort();
    const s = this.state;
    Object.keys(s).forEach((k) => delete s[k]);
    Object.assign(s, structuredClone(plain));
    for (const key of ['stand', 'single', 'build']) if (s[key]) throw new Error(`loadState: ${key} in hand is not a safe point`);
    if (!Number.isFinite(s.roughneckGrip)) s.roughneckGrip = roughneckGripFor(s.roughneck);   // a copy saved before the jaw state existed
    deriveState(s);
    settleHandler(s);
    this.mode = 'idle';
    this.pending = null;
    this.hoistTarget = s.q;
    this._hoistVel.v = 0;
  }

  /**
   * One rendered frame of `rawDt` seconds of wall time: the route the panel and the checks share.
   * Applies pause and the sim speed setting, then advances the simulation in ticks of at most
   * LAYOUT.maxSimTick of simulated time, so a step lasts its on-screen time at any frame rate and sim
   * speed. Activities shown in real time (Idle manual control, Live, Stopped) ignore the sim speed
   * setting. Returns the simulated time advanced. Calls `onTick(dt)` after each tick (for the checks).
   */
  frame(rawDt, nowMs = 0) {
    const step = (dt) => {
      ModeController.prototype.update.call(this, dt, nowMs);
      if (this.onTick) this.onTick(dt);
    };
    if (this.paused) return 0;
    if (this.mode === 'live' && this.live && !this.seq.active) {
      // live feed runs in real time, independent of the sim-speed slider; read once per frame
      const dtl = Math.min(rawDt, 1);
      step(dtl);
      return dtl;
    }
    let wall = Math.min(rawDt, 0.1);
    let sim = 0;
    for (let guard = 0; wall > 1e-12 && guard < 1000; guard++) {
      const speed = this.speedNow();
      // the rest of the frame in even ticks of at most MAX_TICK of simulated time
      const n = Math.max(1, Math.ceil((wall * speed) / MAX_TICK - 1e-9));
      const dt = (wall * speed) / n;
      step(dt);
      sim += dt;
      wall -= dt / speed;
    }
    return sim;
  }

  /** Sim speed applied to the running activity: 1 for activities shown in real time. */
  speedNow() {
    return L.activities[this.state.activity]?.basis === 'real' ? 1 : this.simSpeed;
  }

  /** Factor the panel shows: the step's factor times the sim speed applied to it. */
  get shownFactor() {
    return this.state.timeFactor * this.speedNow();
  }

  /** Advance by dt seconds of simulated time. `nowMs` is the clock the live feed is read against. */
  update(dt, nowMs = 0) {
    const s = this.state;
    if (this.mode === 'live' && this.live && !this.seq.active) {
      this.updateLive(dt, nowMs);
      return;
    }
    if (dt <= 0) return;
    if (this.seq.active) {
      this.seq.update(dt);
    } else if (this.mode === 'idle') {
      const target = Math.max(this.hoistTarget, this.manualFloor());
      const d = target - s.q;
      s.q = manualHoist(s, target, dt, this._hoistVel);
      const want = s.manualRotation && s.connected && s.slips === 0 ? s.rpmSet : 0;
      // moving or rotating a made-up string by hand changes it: no prepared trip carries over
      if (s.connected && (d !== 0 || want > 0 || s.rpm > 0)) clearTripState(s);
      // manual start and stop run at the real rate: the set-point in the table's real rotation time
      // (Idle is shown in real time, so the ramp must be real too)
      const rate = Math.max(s.rpmSet, 1) / L.activities.rotation.real;
      s.rpm += Math.sign(want - s.rpm) * Math.min(Math.abs(want - s.rpm), rate * dt);
      if (s.rpm < 1e-6 && !s.manualRotation) s.rpm = 0;
    }
    tickRotation(s, dt);
    tickHandler(s, dt);
    deriveState(s);
  }

  /**
   * Live mode: the driver moves the rig from the validated feed. Bit depth, hole depth, flow and
   * standpipe pressure come from the feed, held to the model's rules on every tick, whatever the link
   * state and whichever channels are sent: the hole only deepens while the model shows drilling with
   * flow and rotation, the bit never goes below the hole (a block height that would push it through
   * bottom stops the block at bottom and is flagged), and the string is not lowered with the bit on
   * bottom outside drilling. With no fresh hole depth the hole follows the bit while drilling, but over
   * a drilling spell by no more than the feed's own advance (its block coming down, or the reported
   * bit); a model block catching up with the feed's re-zeroes the string length instead (flagged).
   */
  updateLive(dt, nowMs) {
    const s = this.state;
    if (dt <= 0) return;
    const prevQ = s.q;
    const snap = this.live.update(s, dt, nowMs);
    tickRotation(s, dt);
    tickHandler(s, dt);
    deriveState(s);
    const ch = snap && snap.channels;
    const live = snap && snap.link === 'live';
    const val = (k) => (ch && ch[k] && Number.isFinite(ch[k].value) ? ch[k].value : null);
    if (live) {
      const flow = val('flow');
      const spp = val('spp');
      s.flow = s.connected && flow !== null ? Math.max(0, flow) : 0;
      s.spp = s.flow > 0 && spp !== null ? Math.max(0, spp) : 0;
      s.sppHeld = 0;
    } else if (snap && snap.link === 'lost') {
      s.flow = 0;
      s.spp = 0;
    }
    const drilling = live && snap.onBottom && snap.pumpsOn && s.connected && s.flow > 0 && s.rpm > 0.5;
    s.activity = drilling ? 'liveDrilling' : 'live';
    // a depth channel counts only while its samples are fresh: one that has stopped is treated as
    // missing rather than held, so the bit then moves with the block
    const depth = (k) => (live && ch[k].quality !== 'stale' ? val(k) : null);
    const hole = depth('holeDepth');
    // the bit moves only with a string the block carries clear of the slips: a reported bit depth
    // cannot move a string held in the slips
    const free = (s.connected || s.stringInElevator) && s.slips < 0.999;
    const bit = free ? depth('bitDepth') : null;
    // with no fresh hole depth the hole deepens over a drilling spell by no more than the feed itself
    // shows being drilled: the feed block's own travel down since the spell began or, with no fresh
    // block height, the reported bit's advance. Catching the model's block up to the feed's is not
    // drilling, and a bad bit sample cannot deepen the hole past what the block shows.
    const fq = live && snap.blockFresh && snap.q !== null ? snap.q : null;
    if (drilling && hole === null) {
      if (!this.liveSpell) this.liveSpell = { hole0: s.holeDepth, ref: fq, adv: 0, bit0: bit, bitAdv: 0 };
      const sp = this.liveSpell;
      if (sp.ref === null) sp.ref = fq;
      if (fq !== null && sp.ref !== null) sp.adv = Math.max(sp.adv, sp.ref - fq);
      if (sp.bit0 === null) sp.bit0 = bit;
      if (bit !== null && sp.bit0 !== null) sp.bitAdv = Math.max(sp.bitAdv, bit - sp.bit0);
    } else this.liveSpell = null;
    const sp = this.liveSpell;
    // both known: the smaller, so one bad bit sample (or a block re-zero) cannot deepen the hole alone
    const adv = !sp ? Infinity : sp.ref !== null && sp.bit0 !== null ? Math.min(sp.adv, sp.bitAdv) : sp.ref !== null ? sp.adv : sp.bit0 !== null ? sp.bitAdv : 0;
    const holeCap = sp ? sp.hole0 + adv : Infinity;
    const deepen = (d) => { if (drilling && d !== null && d > s.holeDepth) s.holeDepth = Math.max(s.holeDepth, Math.min(d, holeCap)); };
    // the hole deepens to the reported hole depth, or with none reported follows the reported bit
    deepen(hole !== null ? hole : bit);
    const setBit = () => {
      if (bit === null) return;
      s.stringLength = Math.min(bit, s.holeDepth) + (s.stringTopY - L.rotaryTopY);
      deriveState(s);
    };
    setBit();
    // the string is not lowered with the bit on bottom outside drilling: hold the block where it was
    if (!drilling && s.connected && s.holeDepth - s.bitDepth <= 0.01 && s.q < prevQ) {
      s.q = prevQ;
      deriveState(s);
      setBit();
    }
    // with no depth channels the bit moves with the block: while drilling the hole follows it, as far
    // as the feed's own advance allows
    if (hole === null) deepen(s.bitDepth);
    if (drilling && hole === null && bit === null && s.bitDepth > s.holeDepth && fq !== null && s.q < prevQ && s.q >= fq - 1e-6) {
      // the model's block is catching up with the feed's while the bit is on bottom: the feed never said
      // how much string is in the hole, and its block height is the better evidence, so the bit stays
      // at bottom and the string above the floor is shortened (re-zeroed to the feed's block)
      const excess = s.bitDepth - s.holeDepth;
      s.stringLength -= excess;
      deriveState(s);
      this.live.raise('string.rezero', `String length re-zeroed to the feed's block height: ${excess.toFixed(2)} m less string in the hole while the block caught up, bit kept at ${s.holeDepth.toFixed(2)} m`, 'info', nowMs);
    }
    this.holdBitInHole();
    deriveState(s);
    // a feed block below where the model holds a string with the bit on bottom is flagged
    if (live && snap.q !== null && !drilling && (s.connected || s.stringInElevator) && s.slips < 0.01 && s.holeDepth - s.bitDepth <= 0.001 && snap.q < s.q - 0.01) {
      this.live.raise('block.bottom', `Block height would put the bit ${(s.q - snap.q).toFixed(2)} m below the hole depth ${s.holeDepth.toFixed(2)} m — block held with the bit on bottom`, 'warn', nowMs);
    }
  }

  /**
   * The bit never goes below the hole. A string on the hook that the block would push through bottom
   * is stopped at bottom by raising the block (so bitDepth stays stringLength less the stick-up). Only
   * a string the block cannot raise far enough is shortened.
   */
  holdBitInHole() {
    const s = this.state;
    if (s.bitDepth <= s.holeDepth) return;
    if (s.connected || s.stringInElevator) {
      for (let i = 0; i < 4 && s.bitDepth > s.holeDepth && s.q < L.hoistMax; i++) {
        s.q = Math.min(L.hoistMax, s.q + (s.bitDepth - s.holeDepth));
        deriveState(s);
      }
    }
    if (s.bitDepth > s.holeDepth) {
      s.stringLength -= s.bitDepth - s.holeDepth;
      deriveState(s);
    }
  }
}

export { STUMP_Y };
