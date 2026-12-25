/*
 * Step label table (contract S7-11). Every step a built-in program runs takes its label from here,
 * with the activity it belongs to (a row of LAYOUT.activities) and the state condition that holds at
 * the end of the step. The checks run every program and fail on a label that is not in this table,
 * on a step that runs under another activity, or on an end condition that is false.
 *
 * `end(s, b)` reads plain copies of the rig state at the end of the step (`s`) and at the start of the
 * run of consecutive steps with this label (`b`). `endRun(s, b)`, where given, must also hold at the end
 * of the last step of that run (a label that covers a pump ramp and a hold, for example).
 */
import { LAYOUT as L } from '../layout.js';
import { PICK, JOINT, MOUSE_TOP_Y, MOUSE_Z, MOUSE_TILT, Q_SLIPS, Q_MID_STAND, qForElevatorY } from './rigState.js';

const near = (a, b, tol) => Math.abs(a - b) <= tol;
const bled = (s) => s.flow === 0 && s.spp <= L.sppBledOff;
const inSlipsFree = (s) => s.slips >= 0.999 && !s.connected;
const TURN = Math.PI * 2;
/** Hoist position with the elevator seat at the mousehole box: a joint or double landed in the mousehole. */
const Q_LANDED = qForElevatorY(MOUSE_TOP_Y - L.elevatorSeat, MOUSE_TILT);
/** The tubular being made up: the joint over the mousehole, or the stand over the stump. */
const madeUpPipe = (s) => s.single ?? s.stand;
/** Spun in: the pipe turned right at least one full turn since the step began, roughneck engaged. */
const spunIn = (key) => (s, b) => !!s[key] && !!b?.[key] && s.roughneck === 1 && s[key].spin - b[key].spin >= TURN - 1e-9;

/**
 * `end(s, b)`: `s` is the state at the end of the step, `b` the state at the start of the run of
 * steps with this label (some labels cover a ramp and a hold). Every label has a real end condition.
 */
const T = (text, activity, end, { endRun = null } = {}) => {
  if (typeof end !== 'function') throw new Error(`step label "${text}" has no end condition`);
  return { text, activity, end, endRun };
};
/** A halt: the program stopped and the halt message is the label. */
const HALT = (text) => T(text, 'halt', (s) => s.halt === text);

export const STEP_LABELS = {
  /* rotation and pumps */
  stopRotation: T('Stop top drive rotation', 'rotation', (s) => s.rpm === 0),
  startRotation: T('Start top drive rotation', 'rotation', (s) => s.rpm > 0),
  pumpsUp: T('Ramp the mud pumps up to drilling flow', 'pumpsUp', (s) => s.flow > 0 && s.connected),
  pumpsDown: T('Ramp the mud pumps down to zero', 'pumpsDown', (s) => s.flow === 0),
  bleedOff: T('Bleed off standpipe pressure', 'bleedOff', bled),
  /* drilling */
  drillAhead: T('Drilling ahead: on bottom, rotating and circulating', 'drilling', (s) => s.flow > 0 && s.holeDepth - s.bitDepth <= 0.01),
  drilledDown: T('Drilled down: stop rotation', 'rotation', (s) => s.rpm === 0 && s.holeDepth - s.bitDepth <= 0.01),
  pickUpToSlips: T('Pick up off bottom to connection height', 'pickUp', (s) => s.connected && s.bitDepth < s.holeDepth),
  lowerToConnection: T('Lower the string to connection height', 'running', (s) => s.connected
    && (near(s.q, Q_SLIPS, 1e-6) || near(s.holeDepth - s.bitDepth, L.lowerOffBottomMin, 1e-6)) && s.holeDepth - s.bitDepth >= L.lowerOffBottomMin - 1e-6),
  washDown: T('Wash down toward bottom with the pumps on', 'washDown', (s) => s.flow > 0 && s.holeDepth - s.bitDepth > 0),
  tagBottom: T('Tag bottom gently', 'tag', (s) => near(s.bitDepth, s.holeDepth, 0.01)),
  haltSetbackEmpty: HALT('Setback empty: no stand left to drill down. Switch to Trip out to rack stands back'),
  /* top drive and slips */
  setSlips: T('Set power slips: string weight on the slips', 'slips', (s) => s.slips >= 0.999),
  pullSlips: T('Pick up string weight, pull slips', 'slips', (s) => s.slips === 0),
  breakOutTopDrive: T('Break out the saver sub: pipe handler backup grips, quill turns left', 'breakOut', (s) => !s.connected && s.flow === 0),
  lowerToString: T('Lower the empty elevator to the string in the slips', 'emptyElevator', (s) => !s.connected),
  spinInSaver: T('Top drive spins in and torques the saver sub', 'makeUp', (s) => s.connected),
  lowerTopDriveToStand: T('Lower top drive: elevator slides down the pipe, saver sub stabs into the box', 'makeUp', (s) => !s.connected),
  tiltDrillDown: T('Open elevator, tilt links to drill-down position', 'latch', (s) => s.elevator === 0),
  /* stand handling */
  hoistToBoard: T('Hoist the empty elevator to the racking board', 'emptyElevator', (s) => s.elevator === 0),
  derrickmanPull: T('Derrickman unlatches a stand from the fingerboard and pulls it into the elevator', 'standPick', (s) => !!s.stand),
  latchBelowBox: T('Close and latch the elevator below the box tool joint', 'latch', (s) => s.elevator === 1),
  swingToCentre: T('Link tilt swings the stand top to well centre', 'standPick', (s) => !!s.stand),
  pickOffSetback: T('Pick the stand up off the setback', 'standPick', (s) => !!s.stand && s.stand.attach === 'elevator'),
  guidePin: T('Floor crew guides the stand pin over the stump', 'standPick', (s) => !!s.stand),
  stabPin: T('Stab pin into the box of the string in the slips', 'connection', (s) => !!s.stand && s.stand.attach === 'none'),
  roughneckIn: T('Iron roughneck travels to well centre', 'roughneck', (s) => s.roughneck === 1),
  roughneckSpinIn: T('Iron roughneck spins in the stand connection', 'connection', (s, b) => spunIn('stand')(s, b) && s.stand.attach === 'none' && s.slips >= 0.999),
  torqueUp: T('Torque wrench makes up the connection to torque', 'connection', (s, b) => {
    const p = madeUpPipe(s);
    const p0 = b && madeUpPipe(b);
    // torque turns the joint a little further right, well under a quarter turn, roughneck still engaged
    return !!p && !!p0 && s.roughneck === 1 && p.spin - p0.spin > 0 && p.spin - p0.spin < TURN / 4;
  }),
  roughneckOut: T('Iron roughneck retracts to its park position', 'roughneck', (s) => s.roughneck === 0),
  liftClear: T('Lift the stand clear of the stump', 'racking', (s) => !!s.stand),
  walkPin: T('Floor crew walks the stand pin over to the setback', 'racking', (s) => !!s.stand),
  setDownOnSetback: T('Set the stand down on the setback', 'racking', (s) => !!s.stand),
  swingToBoard: T('Link tilt swings the stand top out to the fingerboard', 'racking', (s) => !!s.stand && s.stand.attach === 'none'),
  openElevatorRack: T('Derrickman opens the elevator', 'racking', (s) => s.elevator === 0),
  rackInBoard: T('Derrickman racks the stand into the fingerboard', 'racking', (s) => !s.stand),
  /* trip out */
  pickUpMidStand: T('Pick up circulating to slip height plus one stand', 'pickUp', (s) => s.flow > 0 && s.connected),
  lowerToMidStand: T('Lower circulating to slip height plus one stand', 'running', (s) => s.flow > 0 && s.connected
    && near(s.q, Q_MID_STAND, 1e-6) && s.holeDepth - s.bitDepth >= 0.3 - 1e-9),
  circulate: T('Circulate the hole clean, bit off bottom', 'circulate', (s) => s.flow > 0 && s.holeDepth - s.bitDepth >= 0.3 - 1e-9),
  flowCheck: T('Flow check: pumps off, string still, watching the well', 'flowCheck', (s) => s.flow === 0),
  // the slug is a pump ramp then a hold under one label: the pill tank has fallen by the slug volume when the last of them ends
  pumpSlug: T('Pump the slug from the pill tank and displace it into the pipe', 'slug', (s, b) => s.flow > 0 && s.connected && !!b && s.pillTankVolume < b.pillTankVolume, {
    endRun: (s, b) => near(b.pillTankVolume - s.pillTankVolume, L.slugVolume, 0.05 * L.slugVolume) && s.slugInPipe === L.slugVolume,
  }),
  mixSlug: T('Mix a new slug in the pill tank, string still', 'mixSlug', (s) => near(s.pillTankVolume, L.pillTankReset, 1e-9) && s.pillTankVolume >= L.slugVolume - 1e-9),
  lineUpTripTank: T('Line up the trip tank on the well', 'lineUpTripTank', (s) => s.tripTankLinedUp === true),
  lineOffTripTank: T('Line the well back to the active system', 'lineUpTripTank', (s) => s.tripTankLinedUp === false),
  tripTankDump: T('Dump the trip tank to the active system, string still', 'tripTankDump', (s) => near(s.tripTankVolume, L.tripTankWorkingLevel, 0.001) && s.flow === 0),
  tripTankFill: T('Fill the trip tank from the active system, string still', 'tripTankFill', (s) => near(s.tripTankVolume, L.tripTankWorkingLevel, 0.001) && s.flow === 0),
  setSlipsMidStand: T('Set slips under the lower connection, close the elevator round the stand', 'slips', (s) => s.slips >= 0.999 && s.connected && s.elevator === 1),
  slugSettle: T('Wait for the slug to settle: trip tank rises', 'slugSettle', (s) => s.tripTankLinedUp === true && s.flow === 0),
  breakOutLower: T('Iron roughneck breaks out and spins out the lower connection', 'connection', (s) => !!s.stand && !s.connected && s.saverMadeUp && s.slips >= 0.999),
  seatUnderBox: T('Hoist until the elevator seats below the box', 'racking', (s) => !!s.stand && s.stand.latched),
  lowerToRotary: T('Lower the empty elevator to the rotary table', 'emptyElevator', inSlipsFree),
  latchStump: T('Latch the elevator below the stump tool joint', 'latch', (s) => s.stringInElevator && s.elevator === 1),
  pullStand: T('Pull one stand out of the hole', 'pulling', (s) => s.stringInElevator),
  slackOffSlips: T('Slack off: set slips below the next connection', 'slips', (s) => s.slips >= 0.999),
  breakOutStand: T('Iron roughneck breaks out and spins out the connection', 'connection', (s) => !!s.stand),
  haltSetbackFull: HALT('Setback full: the model shows only part of the trip. A real trip continues to surface. Switch to Trip in to run back to bottom'),
  /* trip in */
  latchForRun: T('Latch the elevator below the box of the stand', 'latch', (s) => s.elevator === 1),
  pickUpRun: T('Pick up string weight on the elevator, pull slips', 'slips', (s) => s.slips === 0 && s.stringInElevator),
  runStand: T('Run one stand into the hole', 'running', (s) => s.stringInElevator),
  slackOffRun: T('Slack off: set slips below the box', 'slips', (s) => s.slips >= 0.999),
  openElevator: T('Open the elevator', 'latch', (s) => s.elevator === 0 && !s.stringInElevator),
  fillPipe: T('Fill the pipe from the top drive', 'fillPipe', (s) => s.flow > 0 && s.connected && s.returnsTo === 'active'),
  breakCirculation: T('Break circulation at the shoe', 'breakCirculation', (s) => s.flow > 0 && s.returnsTo === 'active'),
  pickUpAfterTag: T('Pick up off bottom', 'pickUp', (s) => s.holeDepth - s.bitDepth >= 0.3 - 1e-9 && s.holeDepth - s.bitDepth <= 0.6 + 1e-9),
  haltTripInEmpty: HALT('Setback empty: no stands left to run in. The model shows only part of the trip. Trip out to rack stands back'),
  /* stand building */
  rackIndexer: T('Rack indexer releases one joint: it rolls along the rack and across the arms to the catwalk', 'buildStand', (s) => !!s.single),
  kickerArms: T('Kicker arms tip the joint over the edge into the catwalk trough', 'buildStand', (s) => !!s.single && s.single.attach === 'trough'),
  liftElevatorClear: T('Raise the open elevator clear of the pipe in the mousehole', 'emptyElevator', (s) => !!s.build && s.elevator === 0),
  catwalkRaise: T('Catwalk raises the trough to the V-door: top drive moves to the pick-up position', 'buildStand', (s) => s.catwalk === 1),
  skatePush: T('Catwalk skate pushes the joint up the trough until the box end is in the elevator', 'buildStand', (s) => !!s.single && s.single.attach === 'trough'
    && near(s.single.s, PICK.sTop, 1e-6) && s.catwalk === 1 && s.elevator === 0),
  hoistOffCatwalk: T('Hoist the joint off the catwalk: links retract, floorhand tails the pin end in over the mousehole', 'buildStand', (s) => !!s.single && s.single.attach === 'elevator'),
  catwalkLower: T('Catwalk lowers the trough and retracts the skate', 'buildStand', (s) => s.catwalk === 0),
  lowerIntoMousehole: T('Lower the joint into the mousehole', 'buildStand', (s) => !!s.single && s.single.attach === 'elevator'
    && near(s.q, Q_LANDED, 1e-6) && near(s.single.top.y, MOUSE_TOP_Y, 1e-6) && near(s.single.top.z, MOUSE_Z, 1e-6)),
  jointLanded: T('Joint landed in the mousehole: open the elevator', 'buildStand', (s) => !!s.build && s.elevator === 0),
  stabMousehole: T('Stab the pin into the box of the pipe in the mousehole', 'buildStand', (s) => !!s.single && !!s.build && s.single.attach === 'none'
    && near(s.single.top.y, MOUSE_TOP_Y + JOINT, 1e-6) && near(s.single.top.z, MOUSE_Z, 1e-6) && s.build.attach === 'mousehole'),
  roughneckToMousehole: T('Iron roughneck slews and extends to the mousehole', 'roughneck', (s) => s.roughneckSwing === 1),
  roughneckSpinMousehole: T('Iron roughneck spins in the connection', 'connection', (s, b) => spunIn('single')(s, b) && s.roughneckSwing === 1 && s.single.attach === 'none'),
  roughneckPark: T('Iron roughneck retracts and parks', 'roughneck', (s) => s.roughneck === 0 && s.roughneckSwing === 0),
  doubleMadeUp: T('Double made up: elevator takes the weight', 'buildStand', (s) => !!s.build && s.build.latched),
  lowerDouble: T('Lower the double into the mousehole', 'buildStand', (s) => !!s.build && s.build.attach === 'elevator'
    && near(s.build.len, 2 * JOINT, 1e-6) && near(s.q, Q_LANDED, 1e-6) && near(s.build.top.y, MOUSE_TOP_Y, 1e-6)),
  doubleLanded: T('Double landed: open the elevator', 'buildStand', (s) => !!s.build && s.elevator === 0),
  tripleMadeUp: T('Triple stand made up: elevator takes the weight', 'buildStand', (s) => !!s.stand && s.stand.latched),
  pullFromMousehole: T('Pull the stand out of the mousehole', 'buildStand', (s) => !!s.stand),
  swingFromMousehole: T('Link tilt brings the stand back to well centre, above the stump', 'buildStand', (s) => !!s.stand),
  haltBuildFull: HALT('Setback full: no room to rack another stand. Drill some stands down first'),
  haltRackEmpty: HALT('Not enough joints left on the catwalk side of the pipe rack for a stand. Press Reset'),
};

/** Every label text in the table. */
export const LABEL_TEXTS = new Set(Object.values(STEP_LABELS).map((e) => e.text));
