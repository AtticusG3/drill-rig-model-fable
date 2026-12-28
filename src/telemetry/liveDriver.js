import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { roughneckGripFor } from '../sim/roughneckShape.js';
import {
  JOINT, STAND, STUMP_Y, SAVER, DRILL_TILT, RACK_TILT, LINK_DROP, elevatorPoint, linkTiltMin, qForElevatorY, slotPos, nextFullSlot, nextEmptySlot, makeTubularState, smooth, setStringTop, YAW_V_DOOR, YAW_WELL,
} from '../sim/rigState.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const reportedRpm = (d) => (d.snap ? d.snap.rpmReported : 0);
const approach = (v, target, rate, dt) => v + Math.sign(target - v) * Math.min(Math.abs(target - v), rate * dt);

const _up = new THREE.Vector3(), _seat = new THREE.Vector3();

/**
 * Drives the rig simulation state from validated live telemetry.
 *
 * Telemetry only carries block height, RPM, slips, loads and flows, so the
 * driver infers what the pipe is doing from the mechanics:
 *   - with the slips set the string cannot move, so if the block moves away the
 *     top drive must be broken out (the string top stays where it was set);
 *   - a top drive hoisted to the racking board over a floor-height stump is
 *     fetching a stand, which is then shown in the elevator and stabbed;
 *   - a block that comes down past the top of a tall stump means that stand
 *     has been racked back;
 *   - when the slips are pulled the string follows the block again: made up to the
 *     top drive, or (block ~1.2 m higher than a made-up connection, no rotation, no
 *     pumps) hanging in the elevator for tripping.
 * The model never does anything mechanically impossible: values that would
 * drive the top drive through pipe or past its limits are clamped and flagged.
 */
export class LiveDriver {
  constructor(validator) {
    this.validator = validator;
    this.flags = new Map();
    this.snap = null;
    this.activity = 'Live: waiting for telemetry';
    this.inSlips = false;
    this.setQ = 0;
    this.stand = null;       // { slot, plumb (0..1), plumbed, stabbed }
    this.speed = 0;
    this.attached = false;
  }

  raise(code, text, severity, now) {
    const f = this.flags.get(code);
    if (f) { f.text = text; f.last = now; } else this.flags.set(code, { code, text, severity, first: now, last: now, count: 1 });
  }

  activeFlags(now) {
    return [...this.flags.values()].filter((f) => now - f.last < 6000);
  }

  /** Take over the rig state (must be at a safe point: no tubular being handled). */
  attach(s) {
    this.inSlips = s.slips > 0.5;
    this.setQ = s.q;
    this.stand = null;
    this.speed = 0;
    this.attached = true;
    this.first = true;
    s.manualRotation = false;
    s.label = this.activity;
  }

  /**
   * Hand the rig back to the built-in procedures. A string hanging in the elevator stays there, with
   * the block, string top and bit where the feed left them: the controller runs the hand-over steps
   * (slips, open the elevator, make up the top drive, pull slips) before the requested mode.
   */
  detach(s) {
    this.returnStand(s);
    this.attached = false;
    s.roughneckGrip = roughneckGripFor(s.roughneck);
    if (s.stringInElevator) {
      s.elevator = 1;
      s.rpm = 0;
      return;
    }
    s.elevator = 0;
    if (s.connected) {
      s.slips = 0;                 // string on the hook, wherever the block is
    } else {
      s.slips = 1;
      // the string stays in the slips where the feed left it, bit and string top unchanged; when its
      // top is not at the stump the controller runs the hand-over steps to put it there
      s.q = Math.max(s.q, s.stringTopY + SAVER);
      s.rpm = 0;
      s.pumpsOn = false;
    }
  }

  returnStand(s) {
    if (!this.stand) return;
    s.setback[this.stand.slot] = true;
    s.stand = null;
    this.stand = null;
  }

  /** Pin of the stand in setback slot `slot` and its lean with the top pulled to the elevator at racking tilt. */
  leanTo(slot) {
    const p = slotPos(slot);
    const ez = L.linkLength * Math.sin(RACK_TILT);           // elevator plan position at racking tilt (x = 0)
    const dx = p.x;
    const dz = p.z - ez;
    // the seat point, elevatorSeat below the box end, is what sits in the elevator, not the top of the stand
    const R = STAND - L.elevatorSeat;
    const h = Math.sqrt(R * R - dx * dx - dz * dz);
    const lean = new THREE.Vector3(dx, -h, dz).divideScalar(R);
    const seat = new THREE.Vector3(0, L.setbackY + h, ez);
    return { seat, lean, top: seat.clone().addScaledVector(lean, -L.elevatorSeat) };
  }

  /**
   * Block height at which the elevator, tilted toward the fingerboard, picks up the stand in slot
   * `slot`. Part A's rule, kept as it was: it sets when the block takes a stand, and the contract keeps
   * the Live hoist path as in part A (scripts/stage71-live-hoist.mjs compares it with main). It differs
   * from leanTo's seat height by about 0.001 m.
   */
  latchQ(slot) {
    const p = slotPos(slot);
    const ez = L.linkLength * Math.sin(RACK_TILT);
    const h = Math.sqrt(STAND * STAND - p.x * p.x - (p.z - ez) * (p.z - ez));
    return qForElevatorY(L.setbackY + h - L.elevatorSeat, RACK_TILT);
  }

  update(s, dt, now) {
    const snap = this.validator.snapshot(now);
    this.snap = snap;
    const prevQ = s.q;

    if (snap.link === 'none') {
      this.activity = 'Live: waiting for telemetry';
      s.label = this.activity;
      return snap;
    }
    const lost = snap.link === 'lost';
    if (this.first && snap.link === 'live') {
      // joining a feed mid-connection: slips already set with the block well above the floor means the
      // top drive is broken out over a floor-height stump
      this.first = false;
      if (snap.slips && snap.q !== null && snap.q > STUMP_Y + SAVER + 1.0) {
        s.connected = false;
        s.stringInElevator = false;
        setStringTop(s, STUMP_Y);       // only what is above the floor changes: the bit stays where it is
        s.slips = 1;
        s.rpm = 0;
        this.inSlips = true;
        this.setQ = STUMP_Y + SAVER;
      }
    }

    /* ---- slips ---- */
    const wantSlips = snap.slips;
    if (!lost && wantSlips && !this.inSlips) {
      this.inSlips = true;
      this.setQ = snap.q === null ? s.q : THREE.MathUtils.clamp(snap.q, L.hoistMin, L.hoistMax);   // where the rig says the block was when the slips went in
    } else if (!lost && !wantSlips && this.inSlips) {
      this.inSlips = false;
      if (!s.connected && !s.stringInElevator) this.makeUp(s, now);
    }
    // slips only go in once the string has stopped turning, and come out before it turns again
    if (this.inSlips) { if (s.rpm < 0.5) s.slips = approach(s.slips, 1, 1.2, dt); } else s.slips = approach(s.slips, 0, 1.2, dt);

    /* ---- hoist ---- */
    // a stale or lost link holds the block where it is; it moves on smoothly once samples come back
    let goal = snap.q === null || snap.link !== 'live' ? s.q : snap.q;
    const onHook = s.connected || s.stringInElevator;
    if (this.inSlips && onHook) {
      // string is held by the slips: the block cannot take it anywhere. Moving away means the top drive
      // was broken out (or the elevator unlatched); the string top stays where it was set.
      if (Math.abs(goal - this.setQ) > 0.6 && s.slips >= 0.99 && Math.abs(s.q - this.setQ) < 0.3) {
        const top = s.stringTopY;
        s.connected = false;
        s.stringInElevator = false;
        s.stringTopY = top;
      } else if (snap.link === 'live') {
        goal = this.setQ;
      }
    }
    if (s.stringInElevator && !this.inSlips && (snap.rpm > 5 || snap.pumpsOn)) {
      // rotation or circulation is only possible made up to the top drive
      setStringTop(s, s.q - SAVER);    // the string is now held at the saver sub: the bit does not move
      s.stringInElevator = false;
      s.connected = true;
      this.raise('pipe.madeup', 'Rotation / circulation seen while tripping on elevators — string shown made up to the top drive', 'info', now);
    }
    if (!s.connected && !s.stringInElevator) goal = this.handlePipe(s, goal, dt, now);
    const maxV = 5;
    // exponential approach (frame-rate independent), limited to a believable block speed
    s.q += THREE.MathUtils.clamp((goal - s.q) * (1 - Math.exp(-8 * dt)), -maxV * dt, maxV * dt);
    s.q = THREE.MathUtils.clamp(s.q, L.hoistMin, L.hoistMax);
    this.speed += ((s.q - prevQ) / Math.max(dt, 1e-3) - this.speed) * Math.min(1, dt * 3);

    /* ---- rotation, pumps, links ---- */
    const free = s.connected && !this.inSlips && s.slips < 0.01;
    const rpmGoal = lost || !free ? 0 : snap.rpm;
    s.rpm = approach(s.rpm, rpmGoal, 150, dt);
    if (s.rpm < 0.3 && rpmGoal === 0) s.rpm = 0;
    if (snap.pumpsOn && !s.connected) this.raise('pumps.open', 'Pumps reported on while the top drive is broken out — circulation not shown', 'info', now);
    s.pumpsOn = !lost && snap.pumpsOn && s.connected;
    // flow and standpipe pressure from the feed while the model can circulate. With only pressure
    // reported the pumps are known to be on, so drilling flow is shown (an assumption).
    const ch = snap.channels || {};
    const flowIn = ch.flow && Number.isFinite(ch.flow.value) ? Math.max(0, ch.flow.value) : null;
    const sppIn = ch.spp && Number.isFinite(ch.spp.value) ? Math.max(0, ch.spp.value) : null;
    s.flow = s.pumpsOn ? (flowIn > 0 ? flowIn : L.drillingFlow) : 0;
    s.spp = s.pumpsOn && sppIn !== null ? sppIn : 0;
    s.sppHeld = 0;
    let tiltGoal = 0;
    if (s.connected && !this.stand) tiltGoal = s.q < 14 ? DRILL_TILT : 0;
    else if (this.stand && !this.stand.plumbed) tiltGoal = RACK_TILT * (1 - smooth(this.stand.plumb));   // links bring the stand top from the fingerboard to well centre
    else if (!this.stand && !s.connected && !s.stringInElevator && s.stringTopY <= STUMP_Y + 2) {
      // empty elevator going up to fetch a stand: links tilt toward the fingerboard over the last few metres
      const slot = nextFullSlot(s);
      if (slot >= 0 && s.q > this.latchQ(slot) - L.liveRackTiltBelowLatch) tiltGoal = RACK_TILT;
    }
    // the pipe handler turns the elevator doors to the V-door for a stand, and away from it for the
    // string at the well; the links stay vertical until it has turned and the doors are open
    const wantV = !!this.stand || (!s.connected && !s.stringInElevator);
    s.handlerGoal = wantV ? YAW_V_DOOR : YAW_WELL;
    if (!this.stand && tiltGoal !== 0 && (Math.abs(s.handlerYaw - s.handlerGoal) > 1e-6 || s.elevator > 0.01)) tiltGoal = 0;
    // a string hanging in the elevator moves only with the block: its links take the least tilt that
    // keeps the elevator off the floor at once, rather than easing (an eased tilt would lift and drop the
    // elevator, and the string, while the block moved near the floor)
    if (s.stringInElevator && !this.stand && tiltGoal === 0) s.linkTilt = 0;
    else s.linkTilt = approach(s.linkTilt, tiltGoal, this.stand && !this.stand.plumbed ? L.liveStandSwingTiltRate : 0.7, dt);
    // the doors close on a stand only once the elevator has lined up with it
    // and with the elevator seat at the stand's seat: a stand standing on the setback is not lifted or
    // pushed down by doors closing on it somewhere else
    const lined = this.stand && (this.stand.held || (_up.fromArray(s.elevatorUp).dot(s.stand.axis) < -Math.cos(L.liveLatchAlign)
      && elevatorPoint(s.q, s.linkTilt, _seat).distanceTo(this.stand.seat) <= L.liveLatchSeatTol));
    s.elevator = s.stringInElevator ? 1 : approach(s.elevator, lined ? 1 : 0, 2, dt);
    s.roughneck = approach(s.roughneck, 0, 1, dt);
    s.roughneckGrip = roughneckGripFor(s.roughneck);   // the jaws open as it leaves the pipe

    /* ---- activity (rig-state) classification ---- */
    let a;
    if (lost) a = 'Telemetry lost — holding last position';
    else if (snap.link === 'stale') a = 'Telemetry stale — holding';
    else if (this.inSlips) {
      if (s.connected || s.stringInElevator) a = 'In slips';
      else if (this.stand) a = this.stand.stabbed ? 'Connection — stand stabbed, making up' : 'Connection — running in a stand from the setback';
      else a = s.stringTopY > STUMP_Y + 3 ? 'Connection — stand above the floor, breaking out' : 'Connection — top drive broken out';
    } else if (snap.onBottom && snap.pumpsOn && s.rpm > 5) a = 'Drilling ahead — rotating on bottom';
    else if (snap.onBottom && snap.pumpsOn) a = 'Sliding — oriented drilling, string not rotating';
    else if (s.rpm > 5) a = snap.pumpsOn ? 'Rotating and circulating off bottom' : 'Rotating off bottom';
    else if (this.speed > 0.15) a = s.stringInElevator ? 'Tripping — pulling out on elevators' : 'Hoisting — pulling out';
    else if (this.speed < -0.15) a = s.stringInElevator ? 'Tripping — running in on elevators' : 'Lowering — running in';
    else if (snap.pumpsOn) a = 'Circulating';
    else a = 'Stationary';
    this.activity = `Live: ${a}`;
    s.label = this.activity;
    return snap;
  }

  /** Slips pulled with the top drive broken out: the string is made up again and follows the block. */
  makeUp(s, now) {
    const newTop = s.q - SAVER;
    const delta = newTop - s.stringTopY;
    const elevatorGap = LINK_DROP - L.elevatorSeat - SAVER;        // block sits this much higher when the string hangs in the elevator
    if (!this.stand && Math.abs(delta - elevatorGap) < 0.35 && reportedRpm(this) < 5) {
      s.stringInElevator = true;
      s.elevator = 1;
      s.linkTilt = 0;
      // the elevator takes the string where it stands: the model's elevator seat may be up to the latch
      // tolerance away from the box, so the string top follows the seat and the bit does not move
      const E = elevatorPoint(s.q, Math.max(0, linkTiltMin(s.q)));
      setStringTop(s, E.y + L.elevatorSeat);
      return;
    }
    if (this.stand) {
      this.stand = null;          // the stand in the elevator becomes part of the string; its slot stays empty
      s.stand = null;
    } else if (delta > JOINT * 0.5) {
      const n = Math.max(1, Math.round(delta / STAND));
      let taken = 0;
      for (let i = 0; i < n; i++) {
        const slot = nextFullSlot(s);
        if (slot < 0) break;
        s.setback[slot] = false;
        taken++;
      }
      this.raise('pipe.added', `String is ${delta.toFixed(1)} m longer after the connection — ${taken} stand(s) taken from the setback`, 'info', now);
    }
    s.connected = true;
    setStringTop(s, newTop);       // pipe added above the slips lengthens the string; the bit does not move
  }

  /** Top drive is free of the string: pipe-handling inference and the limits it imposes on the block. Returns the allowed hoist goal. */
  handlePipe(s, goal, dt, now) {
    const stump = s.stringTopY;

    // tall stump (a stand pulled out of the hole) and the block comes down through it: the stand has been racked back
    if (stump > STUMP_Y + 3 && goal < stump + SAVER - 1.0) {
      const n = Math.max(1, Math.round((stump - STUMP_Y) / STAND));
      let racked = 0;
      for (let i = 0; i < n; i++) {
        const slot = nextEmptySlot(s);
        if (slot < 0) break;
        s.setback[slot] = true;
        racked++;
        s.standsRacked++;
      }
      setStringTop(s, Math.max(STUMP_Y, stump - n * STAND));     // racked pipe shortens the string; the bit does not move
      if (racked < n) this.raise('setback.full', 'A stand was racked back but the model setback is full — not shown', 'info', now);
      return goal;
    }

    const st = this.stand;
    if (!st) {
      // top drive hoisted to the racking board over a floor-height stump: it is fetching the next stand
      if (stump <= STUMP_Y + 2) {
        const slot = nextFullSlot(s);
        if (slot >= 0 && s.q >= this.latchQ(slot) - 0.05 && this.speed >= -0.05) {
          s.setback[slot] = false;
          const t = makeTubularState(STAND, new THREE.Vector3(), DOWN);
          t.slot = slot;
          // the stand leans with its top in the open elevator and its pin on the setback. It stays
          // standing there, not carried, until the doors close on it: the block keeps to part A's
          // path (the contract keeps the hoist path), so it does not wait, and an open elevator does
          // not lift a stand or push it into the setback.
          const { top, lean, seat } = this.leanTo(slot);
          this.stand = { slot, held: false, plumb: 0, plumbed: false, stabbed: false, lean, seat, latchQ: this.latchQ(slot) };
          t.axis.copy(lean);
          t.top.copy(top);
          t.attach = 'none';
          s.stand = t;
        }
      }
    } else {
      const t = s.stand;
      const E = elevatorPoint(s.q, s.linkTilt);
      if (!st.held && s.elevator >= 0.999) {
        // the doors have closed round it: only now does the elevator take it, and its weight
        st.held = true;
        t.latched = true;
        t.attach = 'elevator';
      } else if (!st.held && E.distanceTo(st.seat) > L.liveStandLetGo) {
        // the block ran off before the doors closed: the stand was never taken
        this.returnStand(s);
        return Math.max(goal, stump + SAVER);
      }
      const plumbBottom = E.y + L.elevatorSeat - STAND;
      if (!st.stabbed) {
        if (!st.plumbed) {
          // pin still on (or just off) the setback; it is swung to well centre once it can clear the stump
          if (s.q < st.latchQ - 0.25) { this.returnStand(s); return Math.max(goal, stump + SAVER); }
          // it swings to well centre only once the elevator holds it
          const can = st.held && plumbBottom >= stump + 0.05;
          st.plumb = approach(st.plumb, can ? 1 : 0, 0.6, dt);
          t.axis.copy(st.lean).lerp(DOWN, smooth(st.plumb)).normalize();
          if (st.plumb >= 0.999) st.plumbed = true;
        } else if (plumbBottom <= stump) {
          // pin lands in the box of the string in the slips
          st.stabbed = true;
          t.attach = 'none';
          t.latched = false;
          t.axis.copy(DOWN);
          t.top.set(0, stump + STAND, 0);
        }
      } else if (E.y + L.elevatorSeat > t.top.y + 0.02) {
        // block went back up: the elevator picks the stand up again
        st.stabbed = false;
        t.attach = 'elevator';
        t.latched = true;
      }
      if (st.stabbed) {
        const limit = t.top.y + SAVER;
        if (goal < limit - 1.0) {
          // the block is lower than a made-up stand would allow: there is no stand after all
          this.returnStand(s);
        } else {
          return Math.max(goal, limit);
        }
      }
    }

    const limit = stump + SAVER;
    if (goal < limit - 0.3 && stump <= STUMP_Y + 3) this.raise('block.stump', `Block height would put the top drive ${(limit - goal).toFixed(1)} m into the string held in the slips — held above it`, 'warn', now);
    return Math.max(goal, limit);
  }
}
