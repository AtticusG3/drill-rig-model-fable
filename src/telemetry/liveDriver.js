import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';
import { roughneckGripFor } from '../sim/roughneckShape.js';
import {
  JOINT, STAND, STUMP_Y, SAVER, DRILL_TILT, RACK_TILT, LINK_DROP, elevatorPoint, linkTiltMin, qForElevatorY, slotPos, nextFullSlot, nextEmptySlot, makeTubularState, smooth, setStringTop, YAW_V_DOOR, YAW_WELL,
} from '../sim/rigState.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const reportedRpm = (d) => (d.snap ? d.snap.rpmReported : 0);
const approach = (v, target, rate, dt) => v + Math.sign(target - v) * Math.min(Math.abs(target - v), rate * dt);

const _up = new THREE.Vector3(), _seat = new THREE.Vector3(), _off = new THREE.Vector3();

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
    this.visit = null;       // latch height of the stand taken on this visit of the block to the racking board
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
    this.visit = null;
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

  /**
   * Whether the elevator seat point P, `rise` above the seat of the stand not yet held, is still round
   * that stand's pipe body: within liveLatchSeatTol of its axis, and no more than liveLatchSeatTol above
   * the box shoulder. Below the shoulder an open elevator lets the stand go once it is liveStandLetGo
   * down; doors already closing round the body slide down it, the stand standing still, for as long as
   * the seat stays on its axis (the stand leans, so the seat drifts off it as the block goes down).
   * With `tight`, on its axis means within the clearance of the closed bore round the pipe body: the
   * doors close, or stay shut, only then, so the gripping faces never go into the pipe. Off it they open
   * again, and the stand stays where it is while the seat is still round its body.
   */
  onBody(s, P, rise, tight = false) {
    const st = this.stand;
    if (rise > L.liveLatchSeatTol) return false;
    if (s.elevator <= 0 && rise < -L.liveStandLetGo) return false;
    _off.copy(P).sub(st.seat);
    const along = _off.dot(st.lean);
    const tol = tight ? Math.min(L.liveLatchSeatTol, (L.elevatorBoreClosed - L.pipeOD) / 2 - L.liveShutMargin) : L.liveLatchSeatTol;
    return _off.addScaledVector(st.lean, -along).length() <= tol;
  }

  returnStand(s) {
    s.elevatorAim = null;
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
      this.setQ = !Number.isFinite(snap.q) ? s.q : THREE.MathUtils.clamp(snap.q, L.hoistMin, L.hoistMax);   // where the rig says the block was when the slips went in
    } else if (!lost && !wantSlips && this.inSlips) {
      this.inSlips = false;
      // an elevator not yet able to close round the stump (makeUp says why) leaves the string in the
      // slips until it can, tried again on every tick: the string is never left held by nothing
      if (!s.connected && !s.stringInElevator && this.makeUp(s, now) === 'wait') this.inSlips = true;
    }
    // slips only go in once the string has stopped turning, and come out before it turns again
    if (this.inSlips) { if (s.rpm < 0.5) s.slips = approach(s.slips, 1, 1.2, dt); } else s.slips = approach(s.slips, 0, 1.2, dt);

    /* ---- hoist ---- */
    // a stale or lost link holds the block where it is; it moves on smoothly once samples come back
    let goal = !Number.isFinite(snap.q) || snap.link !== 'live' ? s.q : snap.q;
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
    this.aimAt(s);
    const maxV = 5;
    // exponential approach (frame-rate independent), limited to a believable block speed
    if (Number.isFinite(goal)) {
      s.q += THREE.MathUtils.clamp((goal - s.q) * (1 - Math.exp(-8 * dt)), -maxV * dt, maxV * dt);
      s.q = THREE.MathUtils.clamp(s.q, L.hoistMin, L.hoistMax);
    }
    this.speed += ((s.q - prevQ) / Math.max(dt, 1e-3) - this.speed) * Math.min(1, dt * 3);
    // the block has moved: a stand the shut doors were waiting under is taken on this tick if the seat
    // has now come up to its box shoulder (decided before the move, it would be one tick late, with the
    // gripping faces round the tool joint for that tick)
    const ws = this.stand;
    if (ws && !ws.held && s.stand && s.elevator >= 0.999 && elevatorPoint(s.q, s.linkTilt, _seat).y >= ws.seat.y) {
      ws.held = true;
      s.stand.latched = true;
      s.stand.attach = 'elevator';
    }

    /* ---- rotation, pumps, links ---- */
    const free = s.connected && !this.inSlips && s.slips < 0.01;
    const rpmGoal = lost || !free ? 0 : snap.rpm;
    if (Number.isFinite(rpmGoal)) {
      s.rpm = approach(s.rpm, rpmGoal, 150, dt);
      if (s.rpm < 0.3 && rpmGoal === 0) s.rpm = 0;
    }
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
      // only while a stand is still to be fetched on this visit: once it has been missed the links
      // come back to vertical while the string top is still down at the floor, clear of it
      if (slot >= 0 && this.visit === null && s.q > this.latchQ(slot) - L.liveRackTiltBelowLatch) tiltGoal = RACK_TILT;
    }
    // the pipe handler turns the elevator doors to the V-door for a stand, and away from it for the
    // string at the well; the links stay vertical until it has turned and the doors are open
    // The doors stay toward the well while the empty elevator is near the top of the pipe there (the
    // stump the next stand or the elevator latches onto), and turn to the V-door once the elevator is
    // liveTurnAbove above it: an empty elevator with its doors to the V-door beside the pipe at the
    // well would have its body through the pipe when the links tilt (the floor clearance can tilt them)
    const seatUp = s.q + L.linkPivotLocal - L.linkLength * Math.cos(s.linkTilt);
    const wantV = !!this.stand || (!s.connected && !s.stringInElevator && (s.stringTopY <= L.rotaryTopY || seatUp > s.stringTopY + L.liveTurnAbove));
    s.handlerGoal = wantV ? YAW_V_DOOR : YAW_WELL;
    if (!this.stand && tiltGoal !== 0 && (Math.abs(s.handlerYaw - s.handlerGoal) > 1e-6 || s.elevator > 0.01)) tiltGoal = 0;
    // An empty elevator comes back beside pipe at the well (the made-up string, or the stump in the
    // slips) only with its doors toward it, the pipe handler turned to the well: with the doors to the
    // V-door its body would swing through the pipe. That pose comes from a pick-up the feed ran ahead
    // of (connection made before the model's stand reached well centre). The handler turns only with
    // the links vertical, so the links stop with the seat liveSwingClear from the well axis until the
    // seat is liveSwingAbove clear of the top of the pipe, when the way in is open
    const empty = !this.stand && !s.stringInElevator;
    const pipeTop = s.connected ? s.q - SAVER : s.stringTopY;
    const seatY = s.q + L.linkPivotLocal - L.linkLength * Math.cos(s.linkTilt);
    const holdTilt = Math.asin(L.liveSwingClear / L.linkLength);
    if (empty && Math.abs(s.handlerYaw - YAW_WELL) > 1e-6 && s.linkTilt > L.handlerTurnTiltMax && tiltGoal < holdTilt
      && pipeTop > L.rotaryTopY && seatY < pipeTop + L.liveSwingAbove) tiltGoal = Math.min(s.linkTilt, holdTilt);
    // a string hanging in the elevator moves only with the block: its links take the least tilt that
    // keeps the elevator off the floor at once, rather than easing (an eased tilt would lift and drop the
    // elevator, and the string, while the block moved near the floor)
    if (s.stringInElevator && !this.stand && tiltGoal === 0) s.linkTilt = 0;
    else {
      // links going out to fetch a stand reach the board by the time the block does, however fast the
      // feed brings it: over liveRackTiltBelowLatch at the block's speed, with liveFetchTiltLead to spare
      const fetching = !this.stand && tiltGoal === RACK_TILT;
      const fetchRate = fetching ? RACK_TILT * Math.max(0, this.speed) * L.liveFetchTiltLead / L.liveRackTiltBelowLatch : 0;
      s.linkTilt = approach(s.linkTilt, tiltGoal, this.stand && !this.stand.plumbed ? L.liveStandSwingTiltRate : Math.max(0.7, fetchRate), dt);
    }
    // the doors close on a stand only once the elevator has lined up with it
    // and with the elevator seat at the stand's seat: a stand standing on the setback is not lifted or
    // pushed down by doors closing on it somewhere else
    // The seat may be below the stand's seat (the elevator round the pipe body under the box tool
    // joint, where it can close), but not more than liveLatchSeatTol above it (round the joint)
    const rise = this.stand ? elevatorPoint(s.q, s.linkTilt, _seat).y - this.stand.seat.y : 0;
    const lined = this.stand && (this.stand.held || (_up.fromArray(s.elevatorUp).dot(s.stand.axis) < -Math.cos(L.liveLatchAlign)
      && this.onBody(s, _seat, rise, true)));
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
      // the doors can shut round the stump only with their open side toward it: while the handler is
      // still turning them to the well (a block reading low tilts the links out for floor clearance,
      // and the handler turns only with them vertical) the elevator waits beside it
      // and only hanging straight down: a block reading too low for the links to hang vertical (they
      // tilt out for floor clearance) would close them beside the stump, not round it
      if (Math.abs(s.handlerYaw - YAW_WELL) > 1e-6 || linkTiltMin(s.q) > 1e-6) return 'wait';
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

  /**
   * The stand the empty elevator is going up to fetch, as it will lean with its top in the elevator:
   * the bore lines up with it on the way in (rigState.elevatorGoalUp), so that the doors can close,
   * or the stand be lifted, as soon as the block is there, however fast the feed brings it.
   */
  aimAt(s) {
    let aim = null;
    if (!this.stand && this.visit === null && !s.connected && !s.stringInElevator && s.stringTopY <= STUMP_Y + 2) {
      const slot = nextFullSlot(s);
      // over the last metres up, where the links tilt out to the board
      if (slot >= 0 && s.q > this.latchQ(slot) - L.liveRackTiltBelowLatch) { const { lean } = this.leanTo(slot); aim = { axis: lean }; }
    }
    s.elevatorAim = aim;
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
      // one take for each visit of the block to the racking board: the visit ends once the block is
      // back down past the height where the empty elevator's links start tilting to the board
      if (this.visit !== null && s.q < this.visit - L.liveRackTiltBelowLatch) this.visit = null;
      if (stump <= STUMP_Y + 2 && this.visit === null) {
        const slot = nextFullSlot(s);
        // and only once the links are out at the board, so the elevator is at the stand top: a fast
        // feed can bring the block up before the links have swung out
        const out = Math.abs(s.linkTilt - RACK_TILT) <= L.handlerTurnTiltMax;
        if (slot >= 0 && out && s.q >= this.latchQ(slot) - 0.05 && this.speed >= -0.05) {
          this.visit = this.latchQ(slot);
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
      const rise = E.y - st.seat.y;
      const nearly = _up.fromArray(s.elevatorUp).dot(t.axis) < -Math.cos(L.liveLiftAlign);
      const onSeat = Math.hypot(E.x - st.seat.x, E.z - st.seat.z) <= L.liveLatchSeatTol;
      // the bore stays lined up on the stand until the seat is elevatorSeat + elevatorAlignNear above
      // the stand's seat (the seat point is then elevatorAlignNear above the stand top)
      const reach = L.elevatorSeat + L.elevatorAlignNear;
      if (!st.held && s.elevator < 0.999 && nearly && onSeat && rise > L.liveLatchSeatTol && rise <= reach) {
        // the feed has lifted the block off the stand's seat with the elevator lined up on it before
        // the model's doors could shut (the feed runs ahead of the model, or reads high): the rig has
        // the stand. The doors are shown shut on it and it is carried from here, its seat in the seat
        st.held = true;
        t.latched = true;
        t.attach = 'elevator';
        s.elevator = 1;
      } else if (!st.held && s.elevator >= 0.999 && rise >= 0) {
        // the doors are shut round it and the elevator has come up to the box shoulder: only now does
        // it take the stand, and its weight. Shut lower down, round the pipe body, the elevator slides
        // up the body until it meets the shoulder, and the stand stands still until then
        st.held = true;
        t.latched = true;
        t.attach = 'elevator';
      } else if (!st.held && (rise > reach || !this.onBody(s, E, rise))) {
        // the block ran off before the doors closed: the stand was never taken. It stays in its slot
        // for the rest of this visit, so it is not taken and put back again on the next tick
        this.returnStand(s);
        return Math.max(goal, stump + SAVER);
      }
      const plumbBottom = E.y + L.elevatorSeat - STAND;
      if (!st.stabbed) {
        if (!st.plumbed) {
          // pin still on (or just off) the setback; it is swung to well centre once it can clear the stump
          // (a held stand, as on main; one not yet held is let go by onBody above)
          if (st.held && s.q < st.latchQ - 0.25) { this.returnStand(s); return Math.max(goal, stump + SAVER); }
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
          const q = Math.max(goal, limit);
          // the block lifts again on this tick, the elevator seat coming up past the box shoulder of
          // the stabbed stand: the elevator picks it up again now, as it does on the next tick on
          // main, rather than leaving it standing with the gripping faces round its tool joint
          if (q > qForElevatorY(t.top.y - L.elevatorSeat, s.linkTilt)) {
            st.stabbed = false;
            t.attach = 'elevator';
            t.latched = true;
          }
          return q;
        }
      }
    }

    const limit = stump + SAVER;
    if (goal < limit - 0.3 && stump <= STUMP_Y + 3) this.raise('block.stump', `Block height would put the top drive ${(limit - goal).toFixed(1)} m into the string held in the slips — held above it`, 'warn', now);
    return Math.max(goal, limit);
  }
}
