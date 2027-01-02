import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';

/**
 * Pure simulation state for the rig (no meshes). The scene view reads this
 * every frame; sequences mutate it; validation dry-runs it headless.
 */

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;
/** Pipe handler yaw for each side: elevator doors to the V-door (stands, singles) or away from it (the string at the well). */
export const YAW_V_DOOR = 0;
export const YAW_WELL = Math.PI;
export const JOINT = L.pipeJointLength;
export const STAND = JOINT * L.standJoints;
export const STUMP_Y = L.rotaryTopY + L.stickup;            // top of the box tool joint held in the slips
export const SAVER = L.saverSubLength;
export const Q_SLIPS = STUMP_Y + SAVER;                     // hoist position with the string made up and the connection at slip height
export const LINK_DROP = L.linkLength - L.linkPivotLocal;   // elevator seat below the quill with links vertical
export const Q_TRIP_LATCH = STUMP_Y - L.elevatorSeat + LINK_DROP;
export const DRILL_TILT = L.drillDownTiltDeg * DEG;
export const PICK_TILT = L.pickupTiltDeg * DEG;
export const RACK_TILT = L.rackTiltDeg * DEG;               // + toward the V-door, where the fingerboard is
export const SLOT_COUNT = L.setbackXs.length * L.setbackZs.length;
export const MOUSE_Z = L.mousehole[2];
export const MOUSE_TILT = Math.asin(MOUSE_Z / L.linkLength);   // link tilt that puts the elevator over the mousehole
export const MOUSE_TOP_Y = STUMP_Y;                            // box of the joint landed in the mousehole: same working height as the stump
export const Q_MID_STAND = Q_SLIPS + STAND;                     // string picked up from part way down a stand: lower connection at slip height

export const smooth = (k) => k * k * (3 - 2 * k);
export const lerp = (a, b, k) => a + (b - a) * k;
export const clamp01 = (k) => Math.min(1, Math.max(0, k));

/* ------------------------------------------------------------------ */
/*  Elevator / links                                                   */
/* ------------------------------------------------------------------ */
/** Elevator seat point for hoist position q and link tilt (rad, + toward the V-door). */
export function elevatorPoint(q, tilt, out = new THREE.Vector3()) {
  return out.set(0, q + L.linkPivotLocal - L.linkLength * Math.cos(tilt), L.linkLength * Math.sin(tilt));
}

/** Minimum forward link tilt that keeps the elevator above the rotary table at hoist position q. */
export function linkTiltMin(q) {
  const c = (q + L.linkPivotLocal - L.elevatorMinY) / L.linkLength;
  if (c >= 1) return 0;
  return Math.acos(Math.max(-1, c));
}

/** Hoist position that puts the elevator seat at height y for a given tilt. */
export function qForElevatorY(y, tilt) {
  return y - L.linkPivotLocal + L.linkLength * Math.cos(tilt);
}

/* ------------------------------------------------------------------ */
/*  Setback slots                                                      */
/* ------------------------------------------------------------------ */
export function slotPos(i) {
  const nx = L.setbackXs.length;
  return { x: L.setbackXs[i % nx], z: L.setbackZs[Math.floor(i / nx)] };
}
/**
 * Pick order: front row before back row (a back-row stand would otherwise be
 * dragged through the front row), inner slots before outer. Racking back uses
 * the reverse order.
 */
export const PICK_ORDER = (() => {
  const nx = L.setbackXs.length;
  const order = [];
  for (let row = 0; row < L.setbackZs.length; row++) {
    const idx = Array.from({ length: nx }, (_, i) => row * nx + i);
    idx.sort((a, b) => Math.abs(L.setbackXs[a % nx]) - Math.abs(L.setbackXs[b % nx]) || L.setbackXs[b % nx] - L.setbackXs[a % nx]);
    order.push(...idx);
  }
  return order;
})();
export const RACK_ORDER = [...PICK_ORDER].reverse();

/**
 * A slot is reachable when nothing stands between it and the centre lane: every slot nearer the
 * lane in the same finger row and on the same side is empty (stands enter a row from the finger
 * tips), and every slot on the same side in rows nearer the well is empty (a stand swung from a
 * far row leans across the nearer rows on its way to the elevator).
 */
export function slotReachable(s, i) {
  const nx = L.setbackXs.length;
  const col = i % nx;
  const row = Math.floor(i / nx);
  const x = L.setbackXs[col];
  for (let r = 0; r <= row; r++) {
    for (let c = 0; c < nx; c++) {
      const xc = L.setbackXs[c];
      if (Math.sign(xc) !== Math.sign(x)) continue;
      const between = r < row || Math.abs(xc) < Math.abs(x);
      if (between && s.setback[r * nx + c]) return false;
    }
  }
  return true;
}

/** Plan point where the derrickman brings a stand top out of its finger row into the centre lane. */
export function fingerExit(i) {
  const p = slotPos(i);
  return { x: Math.sign(p.x) * L.fingerExitX, z: p.z };
}
export function nextFullSlot(s) {
  return PICK_ORDER.find((i) => s.setback[i] && slotReachable(s, i)) ?? -1;
}
export function nextEmptySlot(s) {
  return RACK_ORDER.find((i) => !s.setback[i] && slotReachable(s, i)) ?? -1;
}

/* ------------------------------------------------------------------ */
/*  Pipe rack positions (shared by the rack mesh and the pickup logic)  */
/* ------------------------------------------------------------------ */
export function rackLayerY(k) {
  const pipeR = L.pipeOD / 2;
  return L.rackY + pipeR + k * (pipeR * 2 + 0.15);
}
export function rackPipeX(rack, i) {
  return L.rackXs[rack] - ((L.rackPerLayer - 1) * L.rackPitchX) / 2 + i * L.rackPitchX;
}
export function rackRowZ(j) {
  return L.rackZ0 + 0.05 + j * (JOINT + 0.1) + JOINT / 2;
}
/** Joints the catwalk can take, nearest the catwalk first (top layer of the first rack, rows 0 and 1). */
export const RACK_PICK_LIST = (() => {
  const list = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < L.rackPerLayer; i++) {
    list.push({ rack: 0, layer: L.rackLayers - 1, i, j, x: rackPipeX(0, i), y: rackLayerY(L.rackLayers - 1), zc: rackRowZ(j) });
  }
  return list;
})();

/* ------------------------------------------------------------------ */
/*  Catwalk trough kinematics                                          */
/* ------------------------------------------------------------------ */
/**
 * Trough pose for raise progress k in [0,1]. First 60 %: the rig end lifts
 * (tail fixed) until the trough end is above deck height in front of the
 * V-door; last 40 %: the trough runs forward on its tail carriage so its end
 * reaches over the drill floor.
 */
export function troughFrame(k, out = { T: new THREE.Vector3(), u: new THREE.Vector3(), n: new THREE.Vector3(), alpha: 0 }) {
  const a = L.troughRaiseDeg * DEG * smooth(clamp01(k / 0.6));
  const tz = lerp(L.catwalkTailZ0, L.catwalkTailZ1, smooth(clamp01((k - 0.6) / 0.4)));
  out.alpha = a;
  out.T.set(0, L.catwalkTailY, tz);
  out.u.set(0, Math.sin(a), -Math.cos(a));     // along the trough toward the rig
  out.n.set(0, Math.cos(a), Math.sin(a));      // trough floor normal
  return out;
}
const _tf = { T: new THREE.Vector3(), u: new THREE.Vector3(), n: new THREE.Vector3(), alpha: 0 };
/** Point on the pipe axis lying in the trough, s metres from the tail. */
export function troughPoint(k, s, out = new THREE.Vector3()) {
  troughFrame(k, _tf);
  return out.copy(_tf.T).addScaledVector(_tf.u, s).addScaledVector(_tf.n, L.troughAxisOffset);
}

/** Pick-up geometry: trough distance of the elevator seat and the hoist position for the V-door pick. */
export const PICK = (() => {
  const f = troughFrame(1);
  const ez = L.linkLength * Math.sin(PICK_TILT);
  const sSeat = (f.T.z + L.troughAxisOffset * Math.sin(f.alpha) - ez) / Math.cos(f.alpha);
  const seat = troughPoint(1, sSeat);
  return {
    sSeat,
    sTop: sSeat + L.elevatorSeat,
    seat,
    q: qForElevatorY(seat.y, PICK_TILT),
    endPoint: troughPoint(1, L.troughLength),
  };
})();

/* ------------------------------------------------------------------ */
/*  Tubulars                                                           */
/* ------------------------------------------------------------------ */
/**
 * A handled tubular. `top` is the box end, `axis` the unit vector from the
 * box end toward the pin end, so bottom = top + len * axis.
 */
export function makeTubularState(len, top, axis) {
  return { len, top: top.clone(), axis: axis.clone().normalize(), spin: 0, attach: 'none', latched: false, slot: -1, rackIndex: -1 };
}
export function tubularBottom(t, out = new THREE.Vector3()) {
  return out.copy(t.top).addScaledVector(t.axis, t.len);
}
/** Pose of a tubular whose pin end rests at B and whose box end is at horizontal position (hx, hz). */
export function poseBottomFixed(t, B, hx, hz) {
  const dx = hx - B.x;
  const dz = hz - B.z;
  const h = Math.sqrt(Math.max(0, t.len * t.len - dx * dx - dz * dz));
  t.top.set(hx, B.y + h, hz);
  t.axis.set(B.x - hx, -h, B.z - hz).divideScalar(t.len);
  return t;
}

/* ------------------------------------------------------------------ */
/*  State                                                              */
/* ------------------------------------------------------------------ */
export function createState() {
  const setback = new Array(SLOT_COUNT).fill(true);
  setback.fill(false);
  for (const i of L.setbackResetRacked) setback[i] = true;
  const q = L.qReset;
  const stringTopY = q - SAVER;
  const bitDepth = L.holeDepthReset - L.bitOffBottomReset;
  return {
    q,                       // hoist position: quill-bottom elevation
    linkTilt: 0,             // rad, + toward V-door
    elevator: 0,             // 0 open .. 1 latched
    handlerYaw: YAW_WELL,    // rad about the well centre: 0 elevator doors to the V-door, PI doors to the drawworks side
    handlerGoal: YAW_WELL,   // yaw the steps want; the handler turns to it only while the links hang vertical
    handlerYawVel: 0,        // rad/s, tracked angular velocity of the pipe handler
    elevatorUp: [0, 1, 0],   // unit vector up the elevator bore, eased toward elevatorGoalUp on every tick
    elevatorTurnVel: 0,      // rad/s, tracked angular speed of the elevator bore lean
    elevatorAim: null,       // Live only: { axis } of the stand the empty elevator is going up to fetch
    quillAngle: 0,
    rpm: 0,                  // actual quill RPM
    rpmSet: 120,             // driller set-point
    manualRotation: false,
    connected: true,         // string made up to the saver sub
    slips: 0,                // 0 pulled .. 1 set
    stringTopY,
    stringSpin: 0,
    stringInElevator: false, // tripping: string hangs in the elevator
    pumpsOn: false,          // derived: flow above 0
    saverMadeUp: true,       // something (the string, or a stand broken out below) is made up to the saver sub
    // depths (m): bitDepth is derived from stringLength and the string top, holeDepth only grows while drilling
    holeDepth: L.holeDepthReset,
    stringLength: bitDepth + (stringTopY - L.rotaryTopY),
    bitDepth,
    lastBitDepth: bitDepth,
    // hydraulics: flow (L/min) is set by the steps, standpipe pressure (kPa) follows it
    flow: 0,
    spp: 0,
    sppHeld: 0,              // pressure held in the standpipe after the pumps stop, until bled off
    returnsTo: 'active',     // where returns go: 'active' system or the 'tripTank'
    tripTankLinedUp: false,
    tripTankVolume: L.tripTankReset,
    pillTankVolume: L.pillTankReset,
    steelDisplacement: L.drillDisplacementDry,   // m3 per metre of string moved while the trip tank keeps the hole full
    slugInPipe: 0,           // slug volume pumped and not yet settled (m3)
    external: false,         // true while a live feed drives the state
    // per-trip fields: clearTripState() clears all of them whenever something other than the trip
    // itself changes the string, connection or fluid state; a new trip out (tripPrepared false) also
    // clears its own counters, and trip in clears shoeCirculated at its end
    tripPrepared: false,     // trip out preparation done (circulated, flow checked, slugged, trip tank lined up)
    shoeCirculated: false,   // trip in: pipe filled and circulation broken at the shoe
    tripRacked: 0,           // stands racked by the current trip out, counting the one picked up from part way down
    fiveChecked: false,      // flow check after the 5th stand racked done on this trip
    shoeChecked: false,      // flow check at the casing shoe done on this trip
    activity: 'idle',
    timeFactor: 1,               // factor of the running step before the sim speed setting (set by the sequencer)
    timeBasis: 'real',           // 'real' (Idle, Live, Stopped), 'speed' (moving step) or 'time' (timed step)
    stand: null,
    single: null,
    build: null,             // joint or double standing in the mousehole while a stand is built
    catwalk: 0,              // trough raise progress 0..1
    skateS: 6,               // skate position along the trough (from tail)
    roughneck: 0,            // 0 parked .. 1 at well centre
    roughneckSpin: 0,
    roughneckSwing: 0,       // 0 facing well centre .. 1 slewed and extended to the mousehole
    roughneckGrip: 0,        // roughneck jaws: 0 open .. 1 closed on the pipe (set inside the roughneck steps)
    setback,
    rackPicked: 0,
    label: 'Idle',
    halt: null,
    connections: 0,
    standsRacked: 0,
    standsBuilt: 0,
    standsRun: 0,            // stands run into the hole on Trip in
    drilled: 0,
  };
}

/**
 * The trip is no longer prepared: clear every per-trip field. Called from one place for each route
 * that changes the string, connection or fluid state other than the trip itself: Live starting,
 * Drilling, Trip in (for the trip out fields), Build stands from a made-up string, and manual hoisting
 * of a made-up string or manual rotation in Idle. A plain stop and resume of the same trip, with
 * nothing in between, keeps them.
 */
export function clearTripState(s, { keepShoe = false } = {}) {
  s.tripPrepared = false;
  s.tripRacked = 0;
  s.fiveChecked = false;
  s.shoeChecked = false;
  if (!keepShoe) s.shoeCirculated = false;
}

/* ------------------------------------------------------------------ */
/*  Pipe handler turn and elevator lean                                */
/* ------------------------------------------------------------------ */
const HANDLED = ['stand', 'single', 'build'];
const _gE = new THREE.Vector3();
const _gB = new THREE.Vector3();
const _gP = new THREE.Vector3();
const _gA = new THREE.Vector3();
const _gU = new THREE.Vector3();
const _gW = new THREE.Vector3();
const _gX = new THREE.Vector3();
const _gS = new THREE.Vector3();
const _gD = new THREE.Vector3();

/** Distance from point p to the axis segment of a pipe from `top` along `axis` for `len`. */
function axisDistance(p, top, axis, len) {
  _gA.copy(axis).multiplyScalar(len);
  const k = clamp01(_gP.subVectors(p, top).dot(_gA) / _gA.lengthSq());
  return p.distanceTo(_gB.copy(top).addScaledVector(_gA, k));
}

/**
 * Where the elevator bore should point (unit vector up the bore). Holding pipe, it follows the pipe
 * axis. Empty, it hangs in line with the links and lines up with the nearest handled pipe (stand,
 * single, build or the string above the rotary table) as the seat point comes within
 * elevatorAlignFar of it, fully by elevatorAlignNear.
 */
export function elevatorGoalUp(s, out = new THREE.Vector3()) {
  for (const k of HANDLED) { const t = s[k]; if (t && t.latched) return out.copy(t.axis).negate().normalize(); }
  if (s.stringInElevator) return out.set(0, 1, 0);
  const E = elevatorPoint(s.q, s.linkTilt, _gE);
  out.set(0, s.q + L.linkPivotLocal - E.y, -E.z).normalize();
  let best = null;
  let bd = Infinity;
  for (const k of HANDLED) {
    const t = s[k];
    if (!t) continue;
    const d = axisDistance(E, t.top, t.axis, t.len);
    if (d < bd) { bd = d; best = t.axis; }
  }
  // Live only (the built-in steps never set it): the stand the block is coming up to fetch, as it
  // will lean with its top in the elevator. Over the last metres up the bore hangs in line with it,
  // so the doors can close on it as soon as the block is there, however fast the feed brings it
  const aim = s.elevatorAim;
  if (aim) return out.copy(aim.axis).negate().normalize();
  if (s.stringTopY > L.rotaryTopY) {
    // own temporaries: `out` may be one of the shared vectors (tickHandler passes _gW)
    const d = axisDistance(E, _gS.set(0, s.stringTopY, 0), _gD.set(0, -1, 0), s.stringTopY - L.rotaryTopY);
    if (d < bd) { bd = d; best = _gD; }
  }
  if (!best) return out;
  const w = smooth(clamp01((L.elevatorAlignFar - bd) / (L.elevatorAlignFar - L.elevatorAlignNear)));
  _gU.copy(best).negate();
  return out.lerp(_gU, w).normalize();
}

const HANDLER_TURN_ACCEL = L.handlerTurnRate * 4;     // rad/s^2, smooth ramp in/out of handler yaw
const ELEVATOR_TURN_ACCEL = L.elevatorTurnRate * 5;   // rad/s^2, smooth ramp in/out of elevator bore lean

/**
 * One tick of the pipe handler and elevator: the handler ramps angular velocity toward handlerGoal
 * (capped at handlerTurnRate) while the links hang vertical, and the elevator bore ramps angular
 * speed toward elevatorGoalUp (capped at elevatorTurnRate). Runs on every tick in every mode.
 */
export function tickHandler(s, dt) {
  if (!(dt > 0)) return;
  if (Math.abs(s.linkTilt) <= L.handlerTurnTiltMax) {
    const d = s.handlerGoal - s.handlerYaw;
    const dist = Math.abs(d);
    if (dist <= 1e-9) {
      s.handlerYaw = s.handlerGoal;
      s.handlerYawVel = 0;
    } else {
      const dir = Math.sign(d);
      let v = Number.isFinite(s.handlerYawVel) ? s.handlerYawVel : 0;
      if (v * dir < 0) v = 0;
      const cur = Math.abs(v);
      const cap = Math.min(L.handlerTurnRate, Math.sqrt(2 * HANDLER_TURN_ACCEL * dist));
      const next = cur < cap
        ? Math.min(cap, cur + HANDLER_TURN_ACCEL * dt)
        : Math.max(cap, cur - HANDLER_TURN_ACCEL * dt);
      const step = Math.min(dist, Math.min(cap, 0.5 * (cur + next)) * dt);
      if (step >= dist - 1e-9 || dist <= 0.5 * HANDLER_TURN_ACCEL * dt * dt) {
        s.handlerYaw = s.handlerGoal;
        s.handlerYawVel = 0;
      } else {
        s.handlerYaw += dir * step;
        s.handlerYawVel = dir * next;
      }
    }
  } else {
    s.handlerYawVel = 0;
  }

  const want = elevatorGoalUp(s, _gW);
  const up = _gU.fromArray(s.elevatorUp || [0, 1, 0]).normalize();
  const a = up.angleTo(want);
  if (a <= 1e-9) {
    up.copy(want);
    s.elevatorTurnVel = 0;
  } else {
    const cur = Number.isFinite(s.elevatorTurnVel) ? Math.max(0, s.elevatorTurnVel) : 0;
    const cap = Math.min(L.elevatorTurnRate, Math.sqrt(2 * ELEVATOR_TURN_ACCEL * a));
    const next = cur < cap
      ? Math.min(cap, cur + ELEVATOR_TURN_ACCEL * dt)
      : Math.max(cap, cur - ELEVATOR_TURN_ACCEL * dt);
    const step = Math.min(a, Math.min(cap, 0.5 * (cur + next)) * dt);
    if (step >= a - 1e-9 || a <= 0.5 * ELEVATOR_TURN_ACCEL * dt * dt) {
      up.copy(want);
      s.elevatorTurnVel = 0;
    } else {
      _gX.crossVectors(up, want);
      if (_gX.lengthSq() < 1e-12) _gX.set(1, 0, 0);
      up.applyAxisAngle(_gX.normalize(), step);
      s.elevatorTurnVel = next;
    }
  }
  s.elevatorUp = up.toArray();
}

/**
 * Set the elevator straight to where it should be, after reset, a loaded state or Live hand-back
 * (the ticks the contract exempts from the turn limit). The handler goes to its goal only while
 * the links hang vertical, as it does when it turns.
 */
export function settleHandler(s) {
  if (Math.abs(s.linkTilt) <= L.handlerTurnTiltMax) s.handlerYaw = s.handlerGoal;
  s.handlerYawVel = 0;
  s.elevatorUp = elevatorGoalUp(s, _gW).toArray();
  s.elevatorTurnVel = 0;
}

const _E = new THREE.Vector3();
/**
 * Enforce derived relationships after every update:
 * link-tilt clearance, string position, tubulars hanging in the elevator.
 */
export function deriveState(s) {
  s.q = Math.min(L.hoistMax, Math.max(L.hoistMin, s.q));
  deriveTubulars(s);
  deriveWell(s);
  return s;
}

/**
 * Move the string top while the string length changes by the same amount, so the bit stays where it
 * is: pipe added to or removed from the top of a string held in the slips.
 */
export function setStringTop(s, y) {
  s.stringLength += y - s.stringTopY;
  s.stringTopY = y;
}

/** Bit depth from the string, standpipe pressure from flow, trip tank from steel moved. */
export function deriveWell(s) {
  s.bitDepth = s.stringLength - (s.stringTopY - L.rotaryTopY);
  s.pumpsOn = s.flow > 0;
  if (!s.external) {
    // a live feed sets flow and pressure itself
    if (s.flow > 0) s.sppHeld = L.sppTrapped;
    s.spp = s.flow > 0 ? Math.max(sppForFlow(s.flow), s.sppHeld) : s.sppHeld;
  }
  s.returnsTo = s.tripTankLinedUp && s.flow === 0 ? 'tripTank' : 'active';
  const moved = s.bitDepth - s.lastBitDepth;
  // the trip tank keeps the hole full: it falls as steel leaves and rises as steel goes in
  if (s.returnsTo === 'tripTank' && moved !== 0) s.tripTankVolume += s.steelDisplacement * moved;
  s.lastBitDepth = s.bitDepth;
  // Idle, Live and Stopped are shown in real time; the sequencer sets the factor of every other step
  if (L.activities[s.activity]?.basis === 'real') {
    s.timeFactor = 1;
    s.timeBasis = 'real';
  }
  return s;
}

/** Standpipe pressure (kPa) at flow (L/min): friction pressure rising with flow to a power. */
export function sppForFlow(flow) {
  return L.sppAtDrillingFlow * Math.pow(Math.max(0, flow) / L.drillingFlow, L.sppFlowExponent);
}

/** Link tilt, string top and handled tubulars from the hoist position. */
function deriveTubulars(s) {
  // links tilt away from the V-door only when the fingerboard is on that side, and only high in the mast
  if (s.linkTilt < 0 && !(RACK_TILT < 0 && s.q >= 30)) s.linkTilt = 0;
  if (s.linkTilt >= 0) s.linkTilt = Math.max(s.linkTilt, linkTiltMin(s.q));
  elevatorPoint(s.q, s.linkTilt, _E);
  if (s.connected) s.stringTopY = s.q - SAVER;
  else if (s.stringInElevator) s.stringTopY = _E.y + L.elevatorSeat;
  for (const t of [s.stand, s.single, s.build]) {
    if (t && t.attach === 'elevator') t.top.copy(_E).addScaledVector(t.axis, -L.elevatorSeat);
    if (t && t.attach === 'quill') t.top.set(0, s.q - SAVER, 0);       // stand still made up to the saver sub
    if (t && t.attach === 'trough') {
      troughPoint(s.catwalk, t.s, t.top);
      t.axis.copy(troughFrame(s.catwalk, _tf).u).negate();
    }
  }
}

export function getElevatorPoint(s, out = new THREE.Vector3()) {
  return elevatorPoint(s.q, s.linkTilt, out);
}
