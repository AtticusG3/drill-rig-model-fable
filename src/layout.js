/**
 * World layout constants. All units metres, Y-up.
 *   +X -> pipe-rack side, -X -> drawworks / power side
 *   +Z -> front of rig (V-door / catwalk), -Z -> mud system
 * Well centre is the world origin (0,0,0); the wellbore axis is X=0, Z=0.
 */
export const LAYOUT = Object.freeze({
  // Site
  siteX: 110,
  siteZ: 90,

  // Substructure / drill floor
  floorY: 8.0,            // top of drill floor deck
  floorX: 16,             // footprint along X
  floorZ: 12,             // footprint along Z
  deckThickness: 0.25,

  // Mast (sits on drill floor; water table / crown base at 48 m above ground)
  mastBaseY: 8.0,
  mastTopY: 48.0,
  mastBays: 10,
  mastBaseHalfX: 3.5,     // base width 7 m
  mastTopHalfX: 2.0,      // upper width 4 m
  mastHalfZ: 2.5,         // depth 5 m
  crownUndersideY: 47.8,  // underside of the water-table beams (travelling block must stay below)
  guideRailX: 1.5,
  guideRailZ: -1.5,
  monkeyBoardY: 35.0,      // racking board deck; fingers sit 0.25 m above it, stand tops at 36.55 m
  mastFrontOpenTopY: 40.0, // V-door face has no bracing from the floor up to this ring, so racked stands swing through it (assumption, stage 7 layout study)

  // Hoisting assembly, local datum 0 = quill bottom (top of saver sub thread)
  topDriveHeight: 5.0,    // quill bottom .. bail
  blockHeight: 2.5,       // integrated block-hook above the top drive
  blockTopLocal: 7.5,
  linkPivotLocal: 0.9,    // elevator-link ears on the top-drive body
  linkLength: 3.0,
  elevatorSeat: 0.45,     // elevator seats this far below the box end of a tubular
  pinClearance: 0.3,      // a stand's pin is lifted this far above the stump before it is swung over it
  saverSubLength: 0.5,
  hoistMin: 9.35,         // drilled-down: connection 0.4 m above the rotary table
  hoistMax: 39.8,         // crown-saver limit: block top 0.5 m under the water table
  hoistSpeed: 3.0,        // m/s, top drive moves that are not limited by the trip speed table below (manual hoist in Idle: tripSpeedOpenHole with a made-up string below the shoe)
  elevatorMinY: 8.65,     // elevator must stay above rotary table + clearance (link tilt enforces this)
  drillDownTiltDeg: 58,   // link-tilt "drill-down" position
  pickupTiltDeg: 50,      // link tilt to reach the V-door pick-up point
  rackTiltDeg: 50,        // link tilt toward the fingerboard (+ = toward the V-door, where the stands rack)
  // Pipe handler and elevator turn (stage 7 part B1, owner-approved handler turn): model values
  handlerTurnRate: Math.PI / 2,      // rad/s the pipe handler turns the links and elevator about the well centre, assumption
  handlerTurnTiltMax: 0.01,          // rad, the handler turns only while the links hang within this of vertical, assumption
  elevatorTurnRate: Math.PI / 2,     // rad/s of tick time the elevator leans toward its goal, assumption (study: 3 deg a tick at 30 ticks a second)
  elevatorAlignFar: 1.5,             // m from the seat point to the nearest handled pipe where an empty elevator starts lining up with it, assumption
  liveLatchAlign: 0.005,             // rad, in Live the doors close on a stand once the bore is within this of its axis, assumption
  liveLatchSeatTol: 0.04,            // m, in Live the doors close on a stand only with the elevator seat this near the stand's seat, assumption (the RigFeed block noise moves it up to 0.0343 m, measured)
  liveLiftAlign: 10 * Math.PI / 180, // rad, in Live a stand the block lifts off its seat before the doors shut is taken if the bore is within this of its axis, assumption (closed faces then clear the stand by 0.0017 m, measured; the B1-01 allowance is 0.002 m of overlap)
  liveStandLetGo: 0.25,              // m, in Live a stand not yet held goes back to its slot when the elevator seat runs this far from its seat, assumption (main's drop rule uses the same 0.25 m below the latch height)
  elevatorAlignNear: 0.6,            // m where it is fully lined up with that pipe, assumption
  doorsOpenShare: 0.4,               // share of tiltDrillDown in which the elevator doors open before the links tilt, assumption
  linkTiltTurnShare: 0.25,           // share of a step in which the links come back to vertical when the handler must turn first, assumption
  midStandTiltShare: 0.6,            // share of setSlipsMidStand in which the links come back to vertical, assumption
  midStandLatchShare: 0.4,           // share at the end of setSlipsMidStand in which the elevator closes, assumption
  // Elevator shape (src/sim/elevatorShape.js), local frame: origin at the seat point, +y up the bore,
  // body on -z, doors open to +z. Ring and swing follow the stage 7 elevator study and main's gate.
  elevatorRingRadius: 0.2,           // m, centre line of the body and door ring, assumption (orchestrator's study envelope)
  elevatorBodyR: [0.14, 0.26],       // m, inner and outer radius of the forged body and door section, assumption (study envelope)
  // m [r, h], forged body and door section about the seat point: flat top 0.18 to 0.22, deep chamfers
  // toward the bore and lead-in at its top, within 0.06 m above and below the seat point; assumption,
  // sized by check:elevator against the old 0.06 m round tube envelope
  elevatorBodyProfile: [[0.145, -0.015], [0.165, -0.05], [0.18, -0.06], [0.22, -0.06], [0.24, -0.05], [0.258, -0.015], [0.258, 0.015], [0.24, 0.05], [0.22, 0.06], [0.18, 0.06], [0.163, 0.048], [0.145, 0.015]],
  elevatorChamfer: 0.015,            // m, chamfer on the forged section edges, assumption
  elevatorBackRib: [0.25, 0.31, 0.045, 30, 150], // m, m, m, deg, deg: thicker outer wall across the back of the body, r0, r1, half height, arc, assumption (no pipe passes there)
  elevatorSplitGap: 0.008,           // m, split line between the body and each door and between the doors, assumption
  elevatorKnuckleR: 0.052,           // m, hinge knuckle radius about each hinge pin, assumption (keeps clear of the bore)
  elevatorKnuckleY: [-0.055, -0.02, -0.016, 0.02, 0.024, 0.055], // m from the seat point: body knuckle, door knuckle, body knuckle (bottom, top each), assumption
  elevatorDoorSwing: 1.9,            // rad each door swings open about its hinge, from main's elevator gate
  elevatorBoreClosed: 0.150,         // m, closed bore on the gripping faces, assumption: over the 0.127 m pipe body, under the 0.168 m tool joint
  elevatorShoulderDeg: 18,           // deg, shoulder taper of the bore, from published 18 degree drill pipe elevator catalogues
  elevatorFaceBottom: -0.03,         // m, gripping faces start this far below the seat point, assumption
  elevatorFaceTop: 0.015,            // m, gripping faces stop this far above the seat point, under the tool joint, assumption
  elevatorFaceBack: 0.16,            // m, radius where the faces sit in the ring, assumption
  elevatorFaceOpenBore: 0.30,        // m, bore the body-side faces retract to as the elevator opens, assumption (inside the ring tube)
  elevatorFaceRetractShare: 0.05,    // the body faces are fully back once the elevator is this far open, assumption: in trip in the seat slides down over the box tool joint while the elevator opens, so they must clear it within the first 5% of opening
  elevatorEarX: 0.33,                // m, link ear centres either side of the bore, assumption (main's links attach at 0.42 m)
  elevatorEarY: 0.01,                // m, link ear centres above the seat point, assumption
  elevatorEarBoss: [0.24, 0.295, 0.065, 0.075], // m, forged ear boss from x0 to x1 out from the bore, half height, half depth, assumption
  elevatorTrunnion: [0.045, 0.245, 0.39], // m, round ear trunnion radius and its run out from the bore, assumption
  elevatorRetainer: [0.065, 0.365, 0.385], // m, link retainer collar radius and its run out from the bore, assumption
  elevatorEyeR: [0.05, 0.088],       // m, inner and outer radius of the forged link eyes, assumption (clears the 0.045 m trunnion)
  elevatorEyeHalfT: 0.028,           // m, half thickness of each eye across the ear axis, assumption (keeps the lower eyes 0.3 m out from the bore)
  elevatorEyeChamfer: 0.01,          // m, chamfer on the eye section edges, assumption
  elevatorEyeBarInto: 0.075,         // m, link bar runs this far from each eye centre into the eye rim, assumption
  elevatorLatchHalf: [0.06, 0.035, 0.025], // m, half sizes of the latch block across the door split, assumption
  elevatorHandleHalf: [0.012, 0.012, 0.05], // m, half sizes of the latch handle bar standing out from the latch, assumption
  elevatorHandleGripHalf: [0.045, 0.014, 0.014], // m, half sizes of the cross grip on the end of the handle, assumption
  elevatorPinRadius: 0.03,           // m, hinge pin shaft through the body and door knuckles, assumption
  elevatorPinHeadRadius: 0.04,       // m, hinge pin head, assumption
  elevatorPinY: [-0.058, 0.055, 0.075], // m from the seat point along the bore: pin bottom, head bottom on the top knuckle, head top, assumption
  elevatorShoulderH: 0.012,          // m, the 18 degree shoulder starts this far below the top of each gripping face, assumption
  elevatorShoulderGap: 0.002,        // m, shoulder top stops at least this far inside the face back, assumption
  elevatorFaceArcs: { faceBodyLeft: [100, 165], faceBodyRight: [15, 80], faceDoor: [15, 75] }, // deg, arcs of the gripping faces in the body or door frame, assumption
  elevatorKnuckleChamfer: 0.006,     // m, chamfer on the hinge knuckles, pins and retainer collars, assumption
  elevatorTrunnionChamfer: 0.008,    // m, chamfer on the ear trunnions, assumption
  elevatorLatchInset: 0.01,          // m, latch block sinks this far into the door's outer face, assumption
  elevatorHandleOffset: 0.5,         // share of the latch half length the handle sits off the split, assumption
  linkBarR: 0.045,                   // m, elevator link bar radius, drawn and measured, assumption (same as the ear trunnion)
  linkPivotX: 0.75,                  // m, link ears on the pipe handler either side of the well centre, from the top drive drawing
  handlerEarCheek: [0.04, 0.34, 0.24], // m, each cheek of a pipe handler link ear: thickness, height, depth, assumption
  handlerEarCheekX: 0.05,            // m, cheek centres either side of the link eye plane, assumption (clears the 0.028 m eye half thickness)
  handlerEarCheekUp: 0.1,            // m, cheeks stand this far above the pin, so the eye and link show below, assumption
  handlerEarPinR: 0.045,             // m, pipe handler link ear pin radius, assumption (same as the elevator trunnion)
  handlerEarPinOverhang: 0.03,       // m, the ear pin stands this much longer than the two cheeks it crosses, assumption
  handlerEarWeb: [0.34, 0.12],       // m, web from each ear back to the handler ring: length across, height, assumption (depth is the cheek depth)
  handlerEarWebIn: 0.2,              // m, web centre this far inboard of the link pivot, so it reaches the handler ring, assumption
  handlerEarWebDrop: 0.06,           // m, web top this far below the cheek top, assumption
  // Elevator door and link tilt hydraulics (stage 7 part B1, src/sim/hydraulicsShape.js). Model values
  // from the job 4 cylinder study, all assumptions: no maker's drawing is followed.
  // Door cylinders: one each side on top of the elevator, on the hinge side clear of the bore. Elevator
  // local frame: x across, y up the bore, z to the door side; angles are from local x toward the body
  // (-z) for the foot and from the door's hinge for points on the door.
  elevatorDoorCyl: {
    y: 0.18,              // m, cylinder centre line above the seat point, on pedestals well over the door tops (0.06) and link eyes (0.098), so it shows past the pipe
    foot: [0.29, 53],     // foot pin over the body back rib: radius from the bore, degrees
    rodEnd: [0.235, 8],   // rod end pin on the door: radius from the door circle centre, degrees from its hinge
    barrelR: 0.034, rodR: 0.018, barrelLen: 0.175, rodLen: 0.18,   // 0.075 m stroke over the 1.9 rad door swing
    eyeR: 0.026,          // cylinder end eye radius round its pin
    lug: 0.016,           // half size of the foot block and the door pedestal under the rod end pin
    hoseFit: [0.28, 85],  // hose fitting on the body back rib: radius, degrees
    hoseR: 0.008,         // hose radius
    // detail, all assumptions from the job 4 look pass
    footSink: 0.002,      // foot block sinks this far into the body top
    footReach: 0.006,     // foot block reaches this far up into its cap plate
    plateT: 0.006,        // half thickness of the plate under the barrel eye
    plateOver: 0.004,     // that plate overhangs the foot block by this much each side
    pinOver: 0.012,       // each pin runs this far past its eye
    pinR: 0.01,           // pin radius
    pedSink: 0.002,       // door pedestal sinks this far into the door top
    capT: 0.005,          // half thickness of the cap plate under the rod eye
    capOver: 0.005,       // that cap overhangs the pedestal by this much each side
    portAlong: 0.05,      // barrel port this far along the barrel from the foot pin
    portUp: 0.006,        // port stands this far off the barrel surface
    portHalf: [0.012, 0.008, 0.012],
    eyeHalf: 0.55,        // share of the eye radius: half width of each end eye along its pin
    hoseFitUp: 0.004,     // hose fitting centre above the body top
    hoseFitHalf: [0.014, 0.012, 0.014],
    hoseLoop: [0.07, 0.06], // hose handle lengths up the bore at the fitting and at the port
  },
  // Shared detail of the door and link tilt cylinders, all assumptions from the job 4 look pass.
  hydraulicsDetail: {
    glandLen: 0.012,      // gland ring at the barrel mouth: length
    glandPad: 0.006,      // and how far it stands off the barrel
    rodEyeShare: 0.8,     // rod end eye radius as a share of the cylinder's eyeR
    neck: [0.4, 0.5],     // neck block behind a rod eye: half length and half width as shares of eyeR
    hoseSegs: 12,         // straight pieces each hose curve is drawn and measured with
  },
  // Link tilt cylinders: one each side, from a bracket on the pipe handler ring below and outboard of
  // each link ear (under the gearbox, inside the rotary hose as the handler turns) to a stub pin on a
  // clamp round each link. The foot lies in the plane across the tilt, so the stroke is the same
  // whichever way the handler faces. Handler frame: x along the link ears (turned by handlerYaw), y up.
  linkTiltCyl: {
    foot: [0.10, -0.30],  // foot pin outboard of the ear pin along the ear axis, and below it
    along: 0.70,          // m, link clamp this far down the link bar from its top end
    stub: 0.20,           // m, clamp stub pin outboard of the link axis, so the cylinder stands clear of the link
    barrelR: 0.05, rodR: 0.028, barrelLen: 0.40, rodLen: 0.42,
    eyeR: 0.042,          // cylinder end eye radius round its pin
    clampR: 0.062,        // link clamp collar radius (the link bar is 0.045)
    hoseR: 0.011,         // hose radius
    // detail, all assumptions from the job 4 look pass
    eyeHalf: 0.7,         // share of the eye radius: half width of each end eye along its pin
    cheekGap: 0.012,      // foot cheeks stand this far past the barrel eye
    cheekT: 0.008,        // cheek half thickness
    cheekOver: [0.035, 0.012], // cheek reach past the eye radius: up and down, and across
    cheekUp: 0.02,        // cheek centre above the foot pin
    hangerTop: 0.06,      // with hangerDrop sets the hanger plate: it runs from the foot pin height up to
    hangerDrop: 0.04,     // the ear pin height less hangerTop plus twice hangerDrop (0.02 m over the ear pin)
    plateT: 0.012,        // hanger plate half thickness
    plateIn: 0.02,        // hanger plate sits this far inboard of the inner cheek
    plateOver: 0.02,      // hanger plate half depth past the eye radius
    fitOut: 0.046,        // hose fitting this far inboard of the inner cheek
    fitUp: 0.1,           // and this far above the foot pin
    fitHalf: [0.014, 0.016, 0.016],
    pinOver: 0.018,       // foot pin runs this far past each cheek
    pinR: 0.014,          // foot and stub pin radius
    clampCore: [0.03, 0.6], // frame block inside the collar: half length, half width as a share of clampR
    clampHalfLen: 0.05,   // collar half length along the link
    bossOut: 0.01,        // clamp boss this far past the collar
    bossHalf: [0.012, 0.05, 0.035],
    stubR: 0.026,         // stub bar radius
    stubGap: 0.004,       // stub bar stops this far short of the rod eye
    stubPinOver: 0.01,    // stub pin runs this far past the rod eye
    portAlong: 0.07,      // barrel port this far along the barrel from the foot pin
    portUp: 0.008,        // port stands this far off the barrel surface
    portHalf: [0.014, 0.01, 0.014],
    hoseLoop: [0.08, 0.1], // hose handle lengths: inboard at the fitting, out from the barrel at the port
  },


  // Tubulars
  pipeOD: 0.127,
  toolJointOD: 0.168,
  pipeJointLength: 9.5,
  standJoints: 3,         // triple rig: 28.5 m stands
  stickup: 0.7,           // tool joint above rotary when the string is in the slips
  rop: 0.8,               // drilling descent rate in the (time-accelerated) animation, m/s

  // Rotary table
  rotaryTopY: 8.45,
  rotaryRadius: 1.35,
  rotaryBoreRadius: 0.5,

  // Power slips, bowl and lift cylinders (stage 7 part B1, src/sim/slipsShape.js). Model values are
  // marked as assumptions; none are taken from one maker's drawing.
  slipsTaperDeg: 9.46,        // bowl and segment back taper a side: 4 inches per foot on the diameter, from published handling tool catalogues
  slipsToe: 0.045,            // segment thickness at its bottom, die face to back, assumption
  slipsSetTop: 8.24,          // segment top when set, recessed 0.21 m in the bowl so the elevator clears it, assumption from the stage 7 slips study
  slipsHeight: 0.40,          // segment height, assumption (catalogue slips are about 0.4 m long)
  slipsLift: 0.385,           // straight travel up the taper from set to pulled, measured vertically, assumption from the slips study (clears a tool joint by 0.03 m)
  slipsHalfArc: 44,           // deg, half the arc of each of the three segments, assumption (leaves 32 deg gaps, about 0.09 m at the segment backs, so three separate wedges read when set)
  slipsMids: [30, 150, 270],  // deg, segment centres about the well, assumption
  slipsHandleDrop: 0.035,     // segment back below its top where the handles sit, assumption
  slipsSlotHalf: 16,          // deg, half width of each bowl slot the arms pass through, assumption
  slipsWellHalf: 12,          // deg, half width of each cylinder well in the bowl flange, assumption
  slipsBowlBottom: 7.82,      // bowl bottom, assumption
  slipsBowlOuter: 0.25,       // bowl outer radius below the flange, assumption
  slipsFlangeOuter: 0.56,     // bowl flange outer radius, over the rotary bore (0.5 m), assumption
  slipsArmHalf: [0.028, 0.022], // arm half width and half height, assumption
  slipsCylR: 0.52,            // radius of the cylinder rod end pins when set, assumption
  slipsBarrelR: 0.042,        // lift cylinder barrel radius, assumption
  slipsRodR: 0.02,            // lift cylinder rod radius, assumption
  slipsBarrelLen: 0.47,       // barrel length, assumption
  slipsRodLen: 0.48,          // rod length, assumption (leaves about 0.06 m in the barrel when pulled)
  slipsMountSide: 0.15,       // barrel foot mount straps each side of the cylinder, outside the flange well, assumption
  slipsHeadY: 8.40,           // rod end pin height when set, above the table so the rods are seen working, assumption from the slips study
  slipsRiserIn: 0.085,        // riser on each arm: how far inside the rod end pin it stands, assumption
  slipsRiserHalf: 0.018,      // riser half thickness along the arm, assumption
  slipsCrossHalf: 0.018,      // crosshead half height, from the riser top out to the rod end, assumption
  slipsHeadHalf: [0.03, 0.022, 0.034], // rod end block on the crosshead: half sizes along, up and across the arm, assumption
  slipsHoseFitOut: 0.048,     // hose fitting on the first crosshead: sideways offset from the rod end pin, assumption
  slipsHoseFitHalf: 0.014,    // and its half size, assumption
  slipsHoseBase: [0.44, 0.27, 0.035], // hose fitting block on the bowl flange: radius, sideways offset from the first segment's centre line, height above the table, assumption
  slipsHoseBaseHalf: [0.03, 0.035, 0.03], // and its half sizes, assumption
  slipsHoseRise: 0.24,        // hose loop rise above the flange fitting, assumption
  slipsHoseReach: 0.16,       // hose loop sideways reach before the crosshead fitting, assumption
  slipsHoseSag: 0.08,         // extra rise of the loop near the crosshead fitting while the slips are set, assumption
  slipsHoseR: 0.012,          // hose radius, assumption
  slipsHoseSegs: 16,          // straight pieces the hose curve is drawn and measured with, assumption
  // Slips detail (the job 4 slips look pass), all assumptions: no maker's drawing is followed.
  slipsDieT: 0.014,           // die thickness between the pipe body and the segment, assumption
  slipsDieArcIn: 1,           // deg, each die stops this far short of its segment's arc ends, assumption
  slipsDieInset: [0.02, 0.01], // die starts this far above the segment bottom and stops this far below the handle line, assumption
  slipsHandleR: 0.112,        // handle bars this far out from the well centre when set, assumption (on the segment top face)
  slipsHandleHalf: 0.045,     // one lifting handle on each segment, centred: its two legs this far either side of the segment centre line, assumption
  slipsHandleBarR: 0.009,     // handle bar radius; the bar top sits at the segment top (a raised handle reaches the elevator in Trip in when pulled), assumption
  slipsHandleFoot: 0.005,     // handle legs run this far below the handle line into the segment, assumption
  slipsArmGap: 0.002,         // arm top this far under the segment top, assumption
  slipsArmIn: 0.03,           // arm starts this far inside the segment back at the handle line, assumption
  slipsArmPast: 0.02,         // arm runs this far past the riser, assumption
  slipsRiserTrim: 0.002,      // riser stops this far short of the arm top, assumption
  slipsBarrelGap: 0.03,       // barrel mouth this far below the rod end pin when set (rod showing), assumption
  slipsFlangeT: 0.04,         // bowl flange thickness under the table top, assumption
  slipsMountHalf: 0.018,      // barrel foot cross pin block half size, assumption
  slipsStrapT: 0.012,         // mount strap half thickness (and the pin block's reach past each strap), assumption
  slipsStrapHalfW: 0.03,      // mount strap half width, assumption
  slipsStrapBelow: 0.03,      // straps run this far below the barrel foot pin, assumption
  slipsBowlFootIn: 0.05,      // bowl outer wall steps in this far at its bottom, assumption
  slipsBowlShoulder: 0.2,     // bowl outer wall is straight this far below the table top, assumption
  slipsFlangeIn: 0.005,       // flange starts this far inside the bowl outer wall, assumption

  // Setback and fingerboard on the V-door side, either side of a clear centre lane (stage 7 layout study).
  // Fingers run along X with their tips at the lane; each finger row holds one row of stands.
  // Model values, not taken from a published rig: an assumption.
  setbackY: 8.05,
  setbackXs: [-1.95, -1.55, -1.15, -0.75, 0.75, 1.15, 1.55, 1.95],
  setbackZs: [2.9, 3.3],  // finger rows, nearest the well first
  setbackResetRacked: [8, 9, 10, 13, 14, 15],   // slots holding a stand at reset (contract inputs.depths): the outer three of the far row each side
  fingerPitchZ: 0.4,      // finger spacing; a finger either side of every row
  fingerTipX: 0.62,       // finger tips each side of the centre lane
  fingerRailX: 2.4,       // outer ends of the fingers and the side rails of the board
  fingerboardFaceZ: 2.5,  // mast face the fingerboard hangs from (the V-door face, mastHalfZ toward the catwalk)
  fingerExitX: 0.45,      // derrickman pulls a stand top out of its finger row to here before swinging it to the elevator
  boardWalkZ: [3.6, 4.5], // derrickman's walkway across the front of the fingerboard (z range, nearest the well first)
  derrickmanPos: [0, 35.0, 3.95],   // where the derrickman stands on the walkway, at the end of the lane
  // Fingerboard steelwork sizes (stage 7 looks). Assumed values chosen to read like a typical board;
  // not taken from a published rig. All boxes are measured by scripts/stage7-clearance.mjs.
  fingerW: 0.08,          // finger box section width (z), assumed
  fingerD: 0.12,          // finger box section depth (y), assumed
  fingerTipLen: 0.25,     // safety yellow tip at the lane end of each finger, assumed
  fingerLatch: [0.1, 0.04, 0.07],   // latch on top of the finger beside each stand (x, y, z), assumed
  boardBackboneW: 0.16,   // backbone beam along the outer end of each bank of fingers, assumed
  boardGirder: [0.16, 0.3],         // girders under the deck from the mast legs out to the walkway (width, depth), assumed
  boardKneeBraceR: 0.05,  // knee brace radius, leg node to the girder, assumed
  gratingPitch: 0.08,     // walkway bearing bar pitch along x, assumed
  gratingBar: [0.018, 0.035],       // bearing bar width and depth, assumed
  gratingCrossPitch: 0.12,          // cross bar pitch along z, assumed

  // Drawworks (-X side on drill floor)
  drawworksPos: [-4.8, 8.0, -0.9],
  drumLocal: [0.1, 1.15],            // drum axis from drawworksPos, x and y
  drumRopeR: 0.62,                   // radius of the rope wraps on the drum
  deadlineAnchor: [6.5, 8.95, 0.95], // where the deadline meets its anchor on the drill floor

  // Driller cabin
  cabinPos: [-6.0, 8.0, 2.0],

  // Stand-building mousehole: on the well-centre line toward the V-door so the link tilt can reach it.
  // Deep enough (cased into the ground) to take a double while the third joint is made up.
  mousehole: [0, 8.0, 2.0],
  mouseholeCollarTop: 0.45,       // top of the yellow collar above the floor; the empty elevator clears it by 0.06 m at elevatorMinY
  mouseholeElevatorClear: 0.3,    // the open elevator rises this far above the box of the pipe in the mousehole before it tilts away
  tailClearance: 0.06,            // the tailed joint's pin ends this far higher than the trough end, so it clears the mousehole box

  // Iron roughneck rail (+X side of the rotary)
  roughneckReach: 2.1,
  roughneckParkX: 4.0,
  roughneckWorkX: 2.1,
  // Iron roughneck machine (stage 7 part B1, src/sim/roughneckShape.js). Model values from the stage 7
  // roughneck study unless a source is given. Carriage frame: x back from the well along the boom, y up
  // (world height), z across. Head frame: the same axes with its origin on the pipe it grips.
  roughneckTravelEnd: 0.85,       // share of roughneck travel by which the carriage, slew and boom finish; the jaws close over the rest, assumption from the study
  roughneckCarEnd: 0.6,           // mousehole move: share of that travel by which the carriage finishes, assumption from the study
  roughneckSlewEnd: 0.6,          // mousehole move: share by which the slew finishes, assumption from the study
  roughneckReachStart: 0.6,       // mousehole move: share at which the boom starts to extend, assumption from the study
  roughneckJawOpen: 0.075,        // each jaw and spinner arm opens this far, assumption from the study (keeps 0.06 m from pipe in travel)
  roughneckLowerY: [8.86, 9.08],  // backup wrench jaws, on the box of the joint at the stump (8.73 to 9.15 m), assumption
  roughneckUpperY: [9.21, 9.41],  // torque wrench jaws, on the pin of the joint above (9.15 to 9.45 m), assumption
  roughneckSpinY: [9.56, 9.80],   // spinner rollers, on the pipe body above the joint, assumption
  roughneckRollerR: 0.05,         // spinner roller radius, assumption
  roughneckMarkProud: 0.001,      // red stripes on the rollers stand this far proud of the roller surface, so they never depth-fight it, assumption (under the 0.002 m overlap limit)
  roughneckRollerX: 0.054,        // each roller ahead of or behind the pipe centre along the boom, assumption
  roughneckBase: { at: [0.05, 8.25], half: [0.5, 0.17, 0.42] },      // base on the floor track, assumption
  roughneckPost: { at: [0.25, 8.69], half: [0.16, 0.27, 0.2] },      // slewing post on the base, assumption (top lowered to 8.96 m to make room for the slew bearing)
  // slew bearing between the post top and the boom: outer race radius and height range, inner race
  // radius and height range, bolt circle radius and bolt count, assumption (sized to read as a
  // slewing ring at least as wide as the post)
  roughneckBearing: { lowerR: 0.25, lower: [8.96, 9.0], upperR: 0.225, upper: [9.006, 9.05], coreR: 0.19, boltR: 0.236, bolts: 12 },
  roughneckValve: { x: 0.30, drop: 0.16, half: [0.07, 0.08, 0.04], plate: [0.1, 0.11, 0.006] }, // valve block on a mounting plate on the post side: x, centre below the post top, half sizes, assumption
  roughneckBoomOuter: { at: [-0.45, 9.16], half: [0.85, 0.11, 0.13] }, // outer boom on the post, assumption
  roughneckBoomInner: { at: [1.17, 9.16], half: [0.67, 0.075, 0.09] }, // inner boom in the head frame, slides in the outer one, assumption (starts on the head flange at 0.50 m)
  roughneckBoomCyl: { foot: 0.3, mouth: -0.75, head: 0.62, y: 9.36, barrelR: 0.05, rodR: 0.026, rodLen: 1.70 }, // boom cylinder: barrel foot and mouth (carriage x), rod end pin (head x), height, sizes, assumption
  // head frame that carries both wrenches and the spinner: a fabricated frame, not a solid plate. Front
  // and back faces (head x), height range, outer stiles (z range), inner posts (z centre and half
  // width), girts (centre heights and half height), flange half thickness, assumption
  roughneckHeadFrame: { x: [0.37, 0.47], y: [8.80, 9.84], stileZ: [0.525, 0.645], postZ: 0.30, postHalf: 0.02, girtY: [8.835, 9.145, 9.48, 9.805], girtHalf: 0.035, flange: 0.0075, hoseTopY: 9.6 },
  // hoseTopY: world height of the boom hose fitting on the head frame back, assumption
  // spinner slide: two round guide rails across the head frame front, and a carrier on each spinner
  // arm riding them through the whole jaw travel. Rail x, rail heights, radius, half span; carrier x
  // range and half width, assumption
  roughneckSpinSlide: { x: 0.35, y: [9.6, 9.76], r: 0.016, half: 0.55, carrierX: [0.30, 0.37], carrierHalf: 0.06 },
  roughneckBoomFlange: { x: [0.47, 0.50], half: [0.15, 0.16] },     // flange plate where the inner boom meets the head frame, half height and width, assumption
  roughneckWrenchSide: { x: 0.14, half: 0.26, z: 0.625, t: 0.02 },   // wrench frame side plates: centre x, half length, z, half thickness, assumption
  roughneckJawCyl: { foot: 0.60, mouth: 0.36, barrelR: 0.045, rodR: 0.022, rodLen: 0.255, pin: 0.085 }, // jaw cylinders: barrel foot and mouth z, sizes, rod end pin beyond the die face, assumption
  roughneckDie: 0.012,            // die thickness in each jaw, assumption
  roughneckJawCarrier: 0.033,     // jaw carrier thickness behind the die, assumption
  roughneckJawArc: 0.6,           // rad, half arc of each jaw carrier (the die is 0.1 rad shorter each side), assumption
  roughneckBoomHoseSag: [0.45, 0.15], // boom hose loop rise at the well and at the mousehole reach, assumption
  // Roughneck detail from the job 4 look pass (bolts, pins, gussets, glands, fittings, hose handles).
  // All assumptions: no maker's drawing is followed. Lengths in m, in the carriage or head frame.
  roughneckDetail: {
    pinR: 0.014, pinYR: 0.012,            // cross pins (along z) and jaw pins (along y), radius
    fitHalf: 0.02,                        // hose fitting block half size; fittings sit flush on their part
    postGusset: [0.12, 0.1, 0.015],       // gussets up each side of the post: half sizes (bottom on the post bottom)
    bearingCoreOver: 0.001,               // bearing core runs this far into each race
    bearingBolt: { up: 0.005, len: 0.012, r: 0.009 }, // bolt heads on the outer race
    boomCollar: { half: 0.05, pad: 0.015 },          // collar at the outer boom mouth
    boomStiffener: { t: 0.008, inset: 0.12, half: 0.03 }, // side stiffeners on the outer boom
    clevis: { over: 0.02, half: 0.05, pinOver: 0.012, headLen: 0.012, headR: 0.024 }, // plates stop `over` above the pin
    eyeBore: 0.015,                       // bore of each cylinder end eye
    footClevis: { z: 0.07, t: 0.012 },    // boom cylinder foot clevis plates
    footEye: { r: 0.058, half: 0.05 },    // boom barrel foot eye
    gland: { len: 0.03, pad: 0.012 },     // boom barrel gland at the mouth
    valveFit: { up: 0.03, out: 0.02 },    // valve block hose fitting above and out from the block face
    valveShelf: { t: 0.01, d: 0.045 },    // shelf under the valve block: half thickness and half depth
    valveBolt: { inset: 0.015, out: 0.004, len: 0.008, r: 0.008 },
    valveSpool: { pitch: 0.035, down: 0.02, len: 0.012, r: 0.011 },
    flangeGusset: { x: 0.055, up: 0.045, z: 0.06, half: [0.08, 0.006, 0.01], underT: 0.012 }, // boom flange gussets
    flangeCheek: { x: 0.05, t: 0.01 },    // side cheeks on the inner boom behind the flange
    flangeBolt: { out: 0.007, inset: 0.025, len: 0.014, r: 0.014 },
    headClevis: { z: 0.045, t: 0.012 },   // boom rod clevis on the head
    rodEye: { r: 0.05, half: 0.03 },      // boom rod eye
    stileWeb: 0.008,                      // head frame stile web half thickness
    frameBolt: { len: 0.01, inset: 0.012, r: 0.009 },
    frameGusset: { in: 0.035, back: 0.01, half: [0.008, 0.012, 0.05] },
    railBlock: { in: 0.02, over: 0.002, half: [0.025, 0.02] }, // spinner rail stand-off blocks
    jawFoot: { half: 0.035, pinHalf: 0.05, headY: 0.055, headLen: 0.012, headR: 0.02 },
    jawGland: { len: 0.025, pad: 0.01 },
    jawBlock: { in: 0.009, half: [0.075, 0.0175] }, // pusher block on each jaw: sunk into the carrier, half length and thickness
    jawPinBlock: [0.03, 0.035, 0.02],
    jawFitX: 0.095,                       // jaw hose fitting along the boom from the pipe centre
    dieTrim: { arc: 0.1, y: 0.015, proud: 0.001 }, // die shorter than its jaw at each end and edge, and proud of the carrier
    spinArm: { out: 0.03, past: 0.04, back: 0.07, half: [0.025, 0.05] },
    spinCarrier: { t: 0.0125, pad: 0.065, sleevePad: 0.011, armOver: 0.002, armHalf: 0.018, armIn: 0.01 },
    spinAxle: { past: 0.065, r: 0.016, motorTop: 0.175, motorR: 0.035 },
    stripe: { half: 0.006, trim: 0.004 }, // red roller stripes: half size, shorter than the roller at each end
    boomHose: { side: 0.12, up: 0.25, back: 0.25, r: 0.018 }, // boom hose handles and radius
    jawHose: { up0: 0.1, back0: 0.06, up1: 0.08, back1: 0.1, r: 0.01 },
    hoseSegs: 16,                         // straight pieces each hose curve is drawn and measured with
  },

  // Standpipe: inside the mast on the drawworks (-X) face, behind well centre, so the rotary hose
  // hangs on the opposite side of the well from the setback and the tilted links
  standpipeX: -2.3,
  standpipeZ: -0.6,
  standpipeTopY: 29.0,
  standpipeGooseneck: [0.45, 0.35, 0.25],   // gooseneck outlet from the standpipe top, turned toward well centre
  standpipeClampStep: 4.0,                   // clamps from the standpipe to the drawworks face every 4 m
  hoseInlet: [-0.9, 5.0, -0.3],              // gooseneck on the top drive, local to the quill datum
  rotaryHoseLength: 26,                      // m, drawn rotary hose length, assumption; the sag rule is in src/hoseSag.js
  rotaryHoseMinSag: 2.0,                     // m, least sag of the drawn rotary hose, model value
  standpipeRiserDrop: 1.0,                   // m below the floor where the pump discharge riser jogs to the standpipe, model value
  standpipeRiserZ: 0.6,                      // z of the riser beside the BOP, clear of the kill line at z = 0, model value
  // Rotary hose end fittings (fix round 1). Sizes chosen to read like a typical 3 in rotary hose:
  // forged couplings with hammer unions, a safety clamp and a short cable at each end. Every value in
  // this block is an assumption. The hose path, length, sag rule and radius above are unchanged.
  gooseneckRise: 0.1,          // m, how far the steel gooseneck elbow arches above the hose outlet, assumed
  gooseneckR: 0.11,            // m, gooseneck elbow pipe radius, assumed
  hoseCouplingLen: 0.32,       // m, forged steel coupling swaged on each hose end, assumed
  hoseCouplingR: 0.135,        // m, coupling radius (the hose is 0.1), assumed
  hoseUnion: [0.1, 0.18],      // m, hammer union nut length and radius at the fitting end of each coupling, assumed
  hoseUnionLug: [0.06, 0.03],  // m, hammer lug reach beyond the nut and lug radius, three per nut, assumed
  hoseClamp: [0.07, 0.125],    // m, safety clamp band length and radius, just past each coupling, assumed
  hoseClampCableR: 0.012,      // m, safety cable radius, assumed
  hoseClampAnchorDrop: 0.45,   // m, safety cable anchor on the standpipe, below its top, assumed
  hoseInletAnchor: [-1.03, 4.6, -0.39],   // top drive safety cable anchor lug, local to the quill datum, assumed
  swivelHousingR: 0.5,         // m, swivel housing radius on the top drive, model value (src/rig/topDrive.js)
  swivelHousingY: 4.85,        // m, swivel housing centre above the quill datum, model value
  inletPipeR: 0.075,           // m, steel gooseneck pipe from the swivel housing to the hose inlet, assumed (about 6 in OD)
  inletPipeReach: 0.5,         // m, level run out of the housing before the pipe arches, clears the block becket, assumed
  inletPipeRise: 0.35,         // m, handle height of the arch above the inlet union, assumed
  inletBracketStart: [-0.53, 4.6, -0.41],   // m, lug bracket root on the motor casing, local to the quill datum, assumed
  inletBracketCorner: [-0.95, 4.6, -0.55],  // m, bend that takes the bracket behind the hose, assumed
  inletBracketR: 0.03,         // m, bracket bar radius, assumed
  inletPipeInset: 0.04,        // m, the gooseneck pipe starts this far inside the swivel housing wall, so no seam shows, assumed
  inletUnionTop: 0.02,         // m, top of the hammer union nut above the hose inlet point, assumed
  inletCollarLength: 0.1,      // m, flange collar where the pipe leaves the housing, assumed
  inletCollarOver: 0.03,       // m, collar radius over the pipe radius, assumed

  // Hydraulic catwalk: trough tail rides on the base, rig end lifts to the V-door
  catwalkZ0: 6.5,
  catwalkZ1: 38.8,
  catwalkTailY: 1.1,
  catwalkTailZ0: 38.1,    // tail position when lowered (trough rig end at z = 6.5)
  catwalkTailZ1: 35.0,    // tail position when raised and run forward
  troughLength: 31.6,
  troughRaiseDeg: 14.5,
  troughAxisOffset: 0.3,  // pipe axis above trough floor

  // Pipe racks (+X)
  rackXs: [5.5, 9.5, 13.5],
  rackZ0: 12,
  rackLength: 30,
  rackY: 1.0,
  rackLayers: 3,
  rackPerLayer: 14,
  rackPitchX: 0.2,
  rackRows: 3,

  // Mud system (-Z)
  shakerTankZ: -14,
  mudTankZs: [-22, -26, -30, -34],
  mudTankLength: 12,
  mudTankWidth: 3,
  mudTankHeight: 3,
  mudTankX: 2,
  mudPumpXs: [-13, -19, -25],
  mudPumpZ: -30,

  // Power / aux (-X)
  generatorX: -30,
  generatorZs: [-8, 0, 8],
  powerHouse: [-20, 0, 0],
  fuelTank: [-42, 0, 0],

  // Third-party service cabins (directional drilling project)
  ddOffice: [-18.5, 0.2, 15],     // directional driller, on the rig mats, driller side
  mwdUnit: [-29.5, 0.02, 15],     // MWD / LWD unit next to it
  mudLab: [14.5, 0.02, -27],      // mud engineer lab beside the mud tanks

  // Procedural crew figures (single source of truth for positions, facings, stances and PPE).
  // All coordinates are chosen clear of moving rig gear, setback corridors, catwalk trough and truck routes.
  crew: [
    { id: 'driller', role: 'Driller', pos: [-6.05, 8.42, 2.0], yaw: Math.PI / 2, pose: 'seated', shirt: 'hiVisYellow', hat: 'white', harness: false },
    { id: 'floorhand1', role: 'Floorhand', pos: [4.6, 8.0, 3.8], yaw: -2.35, pose: 'standingWatch', shirt: 'hiVisOrange', hat: 'yellow', harness: false },
    { id: 'floorhand2', role: 'Floorhand', pos: [-3.8, 8.0, 4.4], yaw: 2.35, pose: 'signaling', shirt: 'hiVisYellow', hat: 'yellow', harness: false },
    { id: 'derrickman', role: 'Derrickman', pos: [0, 35.0, 3.95], yaw: Math.PI, pose: 'harnessed', shirt: 'hiVisOrange', hat: 'red', harness: true, lanyardAnchor: [0, 36.05, 4.5] },
    { id: 'mudEngineer', role: 'Mud Engineer', pos: [11.45, 0.02, -25.8], yaw: 1.45, pose: 'clipboard', shirt: 'hiVisYellow', hat: 'white', harness: false },
    { id: 'siteCrewCatwalk', role: 'Roustabout (Catwalk)', pos: [-3.2, 0.02, 16.5], yaw: Math.PI / 2, pose: 'standingWatch', shirt: 'hiVisOrange', hat: 'green', harness: false },
    { id: 'siteCrewOffices', role: 'Site Supervisor (Offices)', pos: [-15.0, 0.02, 20.5], yaw: -2.4, pose: 'clipboard', shirt: 'hiVisYellow', hat: 'white', harness: false },
    { id: 'siteCrewToolCrib', role: 'Roustabout (Tool Crib)', pos: [23.2, 0.02, -23.5], yaw: 2.15, pose: 'standingWatch', shirt: 'hiVisOrange', hat: 'yellow', harness: false },
  ],
  // Spatial exclusion margins for start-up validation (src/validation.js)
  crewExclusions: {
    crewRadius: 0.35,             // m, personal clearance radius around each crew figure
    rotaryMargin: 0.45,           // m, minimum clearance outside rotary table radius
    roughneckBox: [-0.8, 5.2, -1.0, 2.8], // [minX, maxX, minZ, maxZ] iron roughneck track + mousehole slew sweep
    setbackBox: [-2.35, 2.35, 1.5, 6.0],  // [minX, maxX, minZ, maxZ] setback stand banks + V-door swing lane
    catwalkHalfX: 1.7,            // m, half-width of catwalk base + trough corridor
    catwalkMargin: 0.4,           // m, minimum clearance outside catwalk corridor
    routeMargin: 0.5,             // m, minimum clearance from swept truck routes (traffic.routes)
  },
  // Procedural working site clutter anchors (hoses, cables, drums, pallets, cones, tools/extinguishers)
  clutter: {
    hoses: [
      { pos: [-4.05, 8.0, 5.25], yaw: 0.4, color: 'hoseYellow', radius: 0.40 },
      { pos: [6.85, 8.0, -4.55], yaw: -0.9, color: 'hoseGreen', radius: 0.38 },
      { pos: [9.8, 0.02, -22.5], yaw: 1.1, color: 'hoseYellow', radius: 0.46 },
      { pos: [10.6, 0.02, -14.8], yaw: -0.5, color: 'hoseGreen', radius: 0.44 },
    ],
    cableRuns: [
      // DD office toward grating walkway (with hi-vis cable protector ramps)
      { points: [[-14.5, 0.02, 16.2], [-14.5, 0.02, 11.0], [-14.5, 0.02, 5.4]], protectors: [0.35, 0.72] },
      // Toolpusher office to DD office
      { points: [[-20.2, 0.02, 22.4], [-19.4, 0.02, 19.6], [-18.5, 0.02, 17.0]], protectors: [0.5] },
      // Mud lab to mud tanks
      { points: [[13.1, 0.02, -29.0], [10.8, 0.02, -29.0], [8.3, 0.02, -29.0]], protectors: [0.5] },
    ],
    drumPallets: [
      { pos: [10.8, 0.02, -29.8], yaw: 0.05, drums: ['drumBlue', 'drumBlue', 'drumRed', 'drumGreen'] },
      { pos: [10.8, 0.02, -31.5], yaw: -0.08, drums: ['drumGreen', 'drumBlue', 'drumGrey'] },
      { pos: [10.4, 0.02, -23.8], yaw: 0.12, drums: ['drumRed', 'drumBlue', 'drumBlue'] },
      { pos: [24.0, 0.02, -21.5], yaw: 0.04, drums: ['drumBlue', 'drumGrey', 'drumRed', 'drumBlue'] },
      { pos: [-5.5, 0.02, 14.5], yaw: -0.15, drums: ['drumBlue', 'drumGrey'] },
    ],
    palletStacks: [
      { pos: [16.8, 0.02, -22.2], yaw: 0.1, count: 3 },
      { pos: [26.2, 0.02, -21.5], yaw: -0.06, count: 4 },
      { pos: [-5.5, 0.02, 16.0], yaw: 0.08, count: 2 },
    ],
    cones: [
      // Drill floor stair landings and setback perimeter (clear of moving gear)
      [7.35, 8.0, -3.55], [7.35, 8.0, -5.45],
      [-7.35, 8.0, 3.55], [-7.35, 8.0, 5.45],
      [2.65, 8.0, 4.15], [-2.65, 8.0, 4.15],
      // Ground stair approaches
      [16.8, 0.02, -3.4], [16.8, 0.02, -5.6],
      [-16.8, 0.02, 3.4], [-16.8, 0.02, 5.6],
      // Catwalk safety perimeter
      [-2.55, 0.02, 10.5], [-2.55, 0.02, 19.5], [-2.55, 0.02, 28.5],
      // Mud area hazard markers
      [9.2, 0.02, -16.5], [9.2, 0.02, -27.5], [12.5, 0.02, -22.2],
      // Office walkway perimeter
      [-13.5, 0.02, 18.5], [-19.5, 0.02, 27.2],
    ],
    extinguishers: [
      // Drill floor: beside red box, driller's cabin exterior, rust box
      { pos: [7.55, 8.0, 4.55], yaw: -Math.PI / 2 },
      { pos: [-4.38, 8.0, 0.85], yaw: Math.PI / 2 },
      { pos: [3.65, 8.0, -5.2], yaw: 0 },
      // Pad: mud lab, DD office, tool crib
      { pos: [11.6, 0.02, -24.3], yaw: Math.PI / 2 },
      { pos: [-13.2, 0.02, 17.4], yaw: 0 },
      { pos: [25.0, 0.02, -23.65], yaw: 0 },
    ],
    toolRacks: [
      // Drill floor tool racks & spare gear beside existing floor boxes
      { pos: [6.45, 8.0, -5.15], yaw: 0, kind: 'rack' },
      { pos: [5.55, 8.0, 4.95], yaw: Math.PI, kind: 'gearCluster' },
      { pos: [3.95, 8.0, 5.2], yaw: Math.PI, kind: 'gearCluster' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /*  Well, hydraulics and trip tank (stage 7). Generic well: every     */
  /*  value here is an assumption unless a source is given.             */
  /* ---------------------------------------------------------------- */
  holeDepthReset: 1000,           // m, assumption (contract inputs.depths)
  shoeDepth: 800,                 // m, 9-5/8 in casing shoe, assumption
  bitOffBottomReset: 0.5,         // m, bit off bottom at reset with q 20, assumption
  qReset: 20.0,                   // hoist position at reset
  drillingFlow: 2300,             // L/min, assumption (the simulated feed's old drilling flow)
  sppAtDrillingFlow: 17500,       // kPa at drilling flow, assumption
  sppFlowExponent: 1.86,          // standpipe pressure rises with flow to this power (turbulent friction), assumption
  sppTrapped: 200,                // kPa held in the standpipe after the pumps stop, until bled off, assumption
  sppBledOff: 50,                 // kPa or less counts as bled off (contract S7-07)
  tagGap: 0.3,                    // m, wash down ends this far off bottom, then the bit is tagged gently, assumption
  lowerOffBottomMin: 0.3,         // m, lowering a made-up string to connection height stops at least this far off bottom, assumption
  pickUpAfterTag: 0.5,            // m, pick up after tagging bottom (0.3 to 0.6 m: drilling manual PDC practice), assumption
  tagSpeed: 0.15,                 // m/s on screen, easing the bit onto bottom, assumption
  tagAccel: 0.3,                  // m/s2 on screen, assumption
  pickUpAfterTagSpeed: 0.3,       // m/s on screen, short pick-up after the tag, assumption
  pickUpAfterTagAccel: 0.5,       // m/s2 on screen, assumption
  // Live telemetry link tilt (the feed has no link tilt, so the model infers it): model values
  liveRackTiltBelowLatch: 4,      // m below the latch height where the empty elevator's links start tilting to the fingerboard, model value
  liveSwingClear: 0.45,           // m, in Live an empty elevator with its doors to the V-door stops with its seat this far from the well axis while pipe is beside it, assumption (its body reaches the pipe at 0.389 m, measured)
  liveSwingAbove: 0.3,            // m, it comes in once its seat is this far above the top of the pipe at the well, assumption (0.205 m gap at 0.6 m, 0.058 m at 0.4 m with the links vertical, measured)
  liveTurnAbove: 8,               // m, in Live the empty elevator turns its doors to the V-door only with its seat this far above the pipe at the well, and back to the well below it, assumption (the turn takes 2 s, so it is done before the floor at up to 4 m/s; a stand is fetched 25 m higher)
  liveShutMargin: 0.004,          // m, in Live the doors stay shut round a stand not yet held only with the seat this much inside the closed bore's clearance of the pipe body, assumption (the block moves the seat off the leaning stand's axis by up to 0.012 m a tick at full speed)
  liveFetchTiltLead: 1.5,         // the empty elevator's links tilt out to the fingerboard this many times faster than the block would need to reach the latch height with them out, assumption
  liveStandSwingTiltRate: 3,      // rad/s link tilt while a stand top swings from the fingerboard to well centre, model value
  standOffBottomMargin: 0.5,      // m, trip in runs a full stand only while more than one stand plus this is left to bottom, assumption
  drillDisplacementDry: 0.105 / 28.5,     // m3/m, 5 in 19.5 lb/ft with tool joints, dry (IWCF metal displacement table), assumption
  drillDisplacementClosed: 0.375 / 28.5,  // m3/m, closed end with tool joints (float in the string), assumption
  tripTankCapacity: 8.0,          // m3, assumption
  tripTankReset: 4.0,             // m3 at reset, assumption
  // Trip tank transfers (assumptions): before a stand run or the slug settling would take the tank above
  // the high level it is dumped to the active system, and before a stand pull would take it below the
  // low level it is refilled from the active system, each to the working level, as its own step with
  // the string still. A trip out also brings the tank to the working level before it is lined up when
  // the settling rise or the first pull would cross a level.
  tripTankHighLevel: 7.0,         // m3, assumption: dump trigger, leaves 1 m3 of the 8 m3 tank as margin
  tripTankLowLevel: 1.0,          // m3, assumption: refill trigger
  tripTankWorkingLevel: 4.0,      // m3, assumption: level a dump or refill leaves (same as at reset)
  pillTankReset: 3.0,             // m3 at reset, assumption
  slugVolume: 3.0,                // m3, assumption
  slugDensity: 1.44,              // sg, assumption
  mudDensity: 1.20,               // sg, assumption
  fillPipeFlow: 0.3,              // fraction of drilling flow used to fill the pipe at the shoe, assumption
  breakCirculationFlow: 0.6,      // fraction of drilling flow reached when breaking circulation at the shoe, assumption

  // Real speed limits (contract inputs.speeds; no published source found: assumptions). On screen each is
  // multiplied by the factor of its activity in the table below.
  tripSpeedOpenHole: 0.30,        // m/s pulling or running with the bit below the shoe
  tripSpeedCased: 0.60,           // m/s pulling or running with the bit inside casing
  emptyElevatorSpeed: 1.0,        // m/s, empty elevator
  tripAccel: 0.3,                 // m/s2 real, assumption; on screen it is multiplied by the factor squared
  maxSimTick: 1 / 30,             // s of simulated time, model value: each rendered frame is split into ticks no longer than this
                                  // (also the tick a timed move works out its on-screen time at)
  realRop: 20,                    // m/h real rate of penetration, assumption (on screen it is rop above)

  /*
   * Time table, one row per activity (contract S7-10, S7-11). `screen` is the shortest on-screen time
   * of a step in the row (s, at sim speed 1). There are three kinds of row:
   *   - Real time (basis 'real'): Idle, Live and Stopped are shown at factor 1.
   *   - Moving rows (`limit`): a move long enough to reach its speed limit is a moving step. It runs at
   *     the real limit times `factor`, so the factor is the measured peak speed over the real limit.
   *   - Timed rows (`real`): the real duration in seconds, one number for the row or one per step label
   *     key (src/sim/stepLabels.js) where steps differ. The factor of a timed step is its real duration
   *     over its actual on-screen duration, worked out by the sequencer when the step starts
   *     (src/sim/sequencer.js). No factor is typed in for a timed step. `scale: 'flow'` means the real
   *     time is for the full flow range and scales with the size of the flow change.
   * A move too short to reach its limit is a timed step with its own real duration (key in `real`).
   * Ramp and hold of fillPipe, breakCirculation and slug are one timed span: the real time covers both.
   *
   * Handling times are ASSUMPTIONS: the stage 7 procedure study gives only whole-job figures, also
   * assumptions (a connection about 3 min, building a stand about 10 min). The step times below are
   * chosen to be plausible one by one and to add up to roughly those totals (see the README). Each is
   * at least its on-screen time, so no step is shown slower than real. Other real times are
   * assumptions within the procedure study ranges unless a source is named.
   */
  activities: {
    idle: { name: 'Idle', basis: 'real', factor: 1 },
    live: { name: 'Live telemetry', basis: 'real', factor: 1 },
    liveDrilling: { name: 'Live: drilling', basis: 'real', factor: 1 },
    halt: { name: 'Stopped', basis: 'real', screen: 0.5, factor: 1 },
    drilling: { name: 'Drilling', screen: 1, factor: 0.8 / (20 / 3600), limit: 'rop' },   // rop 0.8 m/s on screen, realRop 20 m/h
    rotation: { name: 'Starting or stopping rotation', screen: 2, real: 10 },
    // moving rows: factors are assumptions (contract inputs.speeds: between 2 and 6)
    pickUp: {
      name: 'Picking up', screen: 1.5, factor: 4, limit: 'string',
      real: { pickUpToSlips: 6, pickUpAfterTag: 10, pickUpMidStand: 6 },   // short pick-ups (0.3 m, 0.5 m, under 0.5 m to slip height plus a stand): assumption
    },
    washDown: { name: 'Washing down', screen: 2, factor: 4, limit: 'string', real: { washDown: 3 } },  // short wash (under 0.3 m): assumption
    pulling: { name: 'Pulling a stand', screen: 4, factor: 4, limit: 'string' },
    running: {
      name: 'Running a stand', screen: 4, factor: 4, limit: 'string',
      real: { lowerToConnection: 20, lowerToMidStand: 20 },   // a lowering to connection height, or to slip height plus a stand, too short to reach the limit (under about 5 m): assumption
    },
    emptyElevator: {
      name: 'Moving the empty elevator', screen: 1.5, factor: 3, limit: 'empty',
      real: { lowerToString: 5, liftElevatorClear: 6, lowerToRotary: 5, hoistToBoard: 9 },   // short moves (under 1.5 m; hoist to the board from just below it, at least 3 s on screen): assumption
    },
    circulate: { name: 'Circulating', screen: 20, real: 1200 },                    // 20 min, more than one bottoms up (AER D036 11.3)
    pumpsUp: { name: 'Pumps ramping up', screen: 5, real: 60, scale: 'flow' },     // 1 min for the full range, assumption
    pumpsDown: { name: 'Pumps ramping down', screen: 5, real: 60, scale: 'flow' },
    bleedOff: { name: 'Bleeding off standpipe pressure', screen: 3, real: 30 },
    flowCheck: { name: 'Flow check', screen: 10, real: 900 },                      // 15 min (AER D036 11.3.1 minimum 10 min)
    slug: { name: 'Pumping the slug', screen: 12, real: 900 },                     // ramp and hold, assumption
    slugSettle: { name: 'Waiting for the slug to settle', screen: 5, real: 300 },
    mixSlug: { name: 'Mixing a slug in the pill tank', screen: 5, real: 1800 },      // 30 min to weight up 3 m3 in the pill tank, assumption
    lineUpTripTank: { name: 'Lining up the trip tank', screen: 2, real: 60 },
    tripTankDump: { name: 'Dumping the trip tank to the active system', screen: 3, real: 180 },   // about 1 m3/min transfer pump, assumption
    tripTankFill: { name: 'Filling the trip tank from the active system', screen: 3, real: 180 },  // about 1 m3/min transfer pump, assumption
    fillPipe: { name: 'Filling the pipe', screen: 5, real: 180 },                  // ramp and hold, assumption
    breakCirculation: { name: 'Breaking circulation', screen: 5, real: 300 },      // ramp and hold, 5 min (SWPSC: at least 5 min)
    tag: { name: 'Tagging bottom', screen: 2, real: 30 },
    // handling rows: every real time is an ASSUMPTION (see above)
    slips: {
      name: 'Slips', screen: 1.5,
      real: { setSlips: 5, pullSlips: 5, slackOffSlips: 5, setSlipsMidStand: 8, pickUpRun: 5, slackOffRun: 5 },
    },
    breakOut: { name: 'Breaking out', screen: 2.5, real: { breakOutTopDrive: 12 } },
    makeUp: { name: 'Making up the top drive', screen: 1.5, real: { lowerTopDriveToStand: 8, spinInSaver: 10 } },
    roughneck: {
      name: 'Iron roughneck travel', screen: 1.5,
      real: { roughneckIn: 6, roughneckOut: 6, roughneckToMousehole: 8, roughneckPark: 8 },
    },
    connection: {
      name: 'Making or breaking a connection', screen: 1,
      real: { stabPin: 8, roughneckSpinIn: 12, torqueUp: 8, breakOutLower: 15, breakOutStand: 15, roughneckSpinMousehole: 12 },
    },
    latch: {
      name: 'Elevator', screen: 1,
      real: { latchBelowBox: 6, tiltDrillDown: 6, latchStump: 5, latchForRun: 5, openElevator: 4 },
    },
    standPick: {
      name: 'Picking a stand from the setback', screen: 1,
      real: { derrickmanPull: 25, swingToCentre: 10, pickOffSetback: 8, guidePin: 15 },
    },
    racking: {
      name: 'Racking a stand', screen: 1,
      real: { seatUnderBox: 5, liftClear: 4, walkPin: 12, setDownOnSetback: 8, swingToBoard: 10, openElevatorRack: 5, rackInBoard: 20 },
    },
    buildStand: {
      name: 'Building a stand', screen: 0.8,
      real: {
        rackIndexer: 15, kickerArms: 6, catwalkRaise: 40, skatePush: 12, hoistOffCatwalk: 25, catwalkLower: 15,
        lowerIntoMousehole: 20, jointLanded: 5, stabMousehole: 8, doubleMadeUp: 4, lowerDouble: 20, doubleLanded: 5,
        tripleMadeUp: 4, pullFromMousehole: 30, swingFromMousehole: 8,
      },
    },
  },
});

/** On-screen speed limit (m/s) for a moving activity at bit depth `bit`, from the table and the real limits. */
export function screenSpeed(activity, bit) {
  const row = LAYOUT.activities[activity];
  if (row.limit === 'empty') return LAYOUT.emptyElevatorSpeed * row.factor;
  return (bit > LAYOUT.shoeDepth ? LAYOUT.tripSpeedOpenHole : LAYOUT.tripSpeedCased) * row.factor;
}
/**
 * Real duration (s) of a timed step from the table: the row's number, or the entry for the step label
 * key. Rows with `scale: 'flow'` give the time for the full flow range; `flowChange` (L/min) scales it.
 * Undefined when the table has none.
 */
export function realDuration(activity, key, flowChange = 0) {
  const row = LAYOUT.activities[activity];
  if (!row) return undefined;
  const r = typeof row.real === 'object' && row.real !== null ? row.real[key] : row.real;
  if (typeof r !== 'number') return undefined;
  return row.scale === 'flow' ? r * Math.abs(flowChange) / LAYOUT.drillingFlow : r;
}
