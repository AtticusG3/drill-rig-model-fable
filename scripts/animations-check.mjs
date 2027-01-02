// Fast Node unit checks for src/animations.js (RigAnimator).
// Uses a lightweight stub rig object to verify operation labels, RPM clamping, rotation & transfer
// safety guards, reset() rpmSet preservation, and applyView() delegation to scene subsystems.
// Exit code 1 on any failure.
import { RigAnimator } from '../src/animations.js';
import { LAYOUT } from '../src/layout.js';

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

function makeStubRig() {
  const log = {
    hoist: [],
    hose: 0,
    spin: [],
    string: [],
    floor: [],
    pipe: [],
    circulating: [],
    flow: [],
    pumps: [],
  };
  const rig = {
    hoist: { update: (...args) => log.hoist.push(args) },
    drawworks: { drumRadius: 0.45, spin: (angle) => log.spin.push(angle) },
    mud: {
      updateHose: () => { log.hose++; },
      setCirculating: (on) => log.circulating.push(on),
      updateFlow: (dt) => log.flow.push(dt),
      updatePumps: (dt, rate) => log.pumps.push({ dt, rate }),
    },
    string: { update: (topY, spin) => log.string.push({ topY, spin }) },
    floor: { update: (s) => log.floor.push(s) },
    pipe: { update: (s) => log.pipe.push(s) },
  };
  const resetLog = () => {
    log.hoist.length = 0;
    log.hose = 0;
    log.spin.length = 0;
    log.string.length = 0;
    log.floor.length = 0;
    log.pipe.length = 0;
    log.circulating.length = 0;
    log.flow.length = 0;
    log.pumps.length = 0;
  };
  return { rig, log, resetLog };
}

/* 1. Constructor calls applyView(0) and sets initial operation label */
{
  const { rig, log } = makeStubRig();
  const anim = new RigAnimator(rig);
  check(
    'Constructor initializes view via applyView(0) without spinning drawworks or pumping',
    log.hoist.length === 1 && log.string.length === 1 && log.floor.length === 1 && log.pipe.length === 1
      && log.hose === 0 && log.spin.length === 0 && log.flow.length === 0 && log.pumps.length === 0,
  );
  check('operation label in idle mode is Manual control', anim.operation === 'Manual control', anim.operation);

  anim.mode = 'live';
  anim.live = { activity: 'Live: drilling ahead' };
  check('operation label in live mode delegates to live.activity', anim.operation === 'Live: drilling ahead', anim.operation);

  anim.mode = 'drilling';
  anim.live = null;
  check('operation label when stopped outside idle/live is Stopped', anim.operation === 'Stopped', anim.operation);

  anim.mode = 'idle';
  anim.setMode('drilling');
  check('operation label while sequence is active returns seq.label', anim.seq.active && anim.operation === anim.seq.label, anim.operation);
}

/* 2. setRPM clamping [0, 200] */
{
  const { rig } = makeStubRig();
  const anim = new RigAnimator(rig);
  anim.setRPM(-25);
  const low = anim.state.rpmSet;
  anim.setRPM(0);
  const zero = anim.state.rpmSet;
  anim.setRPM(115);
  const mid = anim.state.rpmSet;
  anim.setRPM(350);
  const high = anim.state.rpmSet;
  check('setRPM clamps values to [0, 200]', low === 0 && zero === 0 && mid === 115 && high === 200, `${low}, ${zero}, ${mid}, ${high}`);
}

/* 3. toggleRotation safety guards and default 60 RPM */
{
  const { rig } = makeStubRig();
  const anim = new RigAnimator(rig);
  const statuses = [];
  anim.onStatus = (msg, level) => statuses.push({ msg, level });

  // Guard: live mode
  anim.mode = 'live';
  const liveOk = anim.toggleRotation();
  const liveMsg = statuses.at(-1);

  // Guard: active sequence
  anim.mode = 'idle';
  anim.setMode('drilling');
  const seqOk = anim.toggleRotation();
  const seqMsg = statuses.at(-1);

  // Reset to clean idle
  anim.reset();

  // Guard: broken-out string
  anim.state.connected = false;
  const brokenOk = anim.toggleRotation();
  const brokenMsg = statuses.at(-1);
  anim.state.connected = true;

  // Guard: slips set
  anim.state.slips = 1;
  const slipsOk = anim.toggleRotation();
  const slipsMsg = statuses.at(-1);
  anim.state.slips = 0;

  // Default 60 RPM when rpmSet <= 0
  anim.setRPM(0);
  const startOk = anim.toggleRotation();
  const startedState = anim.state.manualRotation === true && anim.state.rpmSet === 60;
  const startMsg = statuses.at(-1);

  // Toggle off
  const stopOk = anim.toggleRotation();
  const stoppedState = anim.state.manualRotation === false;
  const stopMsg = statuses.at(-1);

  check(
    'toggleRotation refuses live mode, active sequence, broken-out string, and set slips',
    liveOk === false && liveMsg.level === 'warn'
      && seqOk === false && seqMsg.level === 'warn'
      && brokenOk === false && brokenMsg.level === 'warn'
      && slipsOk === false && slipsMsg.level === 'warn',
  );
  check(
    'toggleRotation defaults rpmSet <= 0 to 60 and toggles manualRotation on/off',
    startOk === true && startedState && startMsg.msg.includes('60 RPM')
      && stopOk === true && stoppedState && stopMsg.msg === 'Rotation stopping.',
  );
}

/* 4. startTransfer safety guards */
{
  const { rig } = makeStubRig();
  const anim = new RigAnimator(rig);
  const statuses = [];
  anim.onStatus = (msg, level) => statuses.push({ msg, level });

  // Refused while manually rotating
  anim.state.manualRotation = true;
  anim.state.rpm = 50;
  const rotRefused = anim.startTransfer();
  const rotMsg = statuses.at(-1);

  // Refused when pipe mode already active
  anim.state.manualRotation = false;
  anim.state.rpm = 0;
  // Move bit inside casing shoe so buildStands preconditions pass
  anim.state.bitDepth = LAYOUT.shoeDepth - 20;
  const startedPipe = anim.startTransfer();
  const alreadyRunning = anim.startTransfer();
  const alreadyMsg = statuses.at(-1);

  check(
    'startTransfer refuses while manually rotating or when stand building is already active',
    rotRefused === false && rotMsg.level === 'warn'
      && startedPipe === true && anim.mode === 'pipe' && anim.seq.active
      && alreadyRunning === false && alreadyMsg.level === 'warn',
  );
}

/* 5. reset() preserves rpmSet and calls applyView(0) */
{
  const { rig, log, resetLog } = makeStubRig();
  const anim = new RigAnimator(rig);
  const statuses = [];
  anim.onStatus = (msg, level) => statuses.push({ msg, level });
  anim.setRPM(145);
  anim.state.q += 4;
  resetLog();
  anim.reset();
  check(
    'reset() preserves rpmSet, resets state, calls applyView(0), and sets reset status',
    anim.state.rpmSet === 145
      && anim.mode === 'idle'
      && log.hoist.length === 1
      && statuses.at(-1).msg.startsWith('Reset:'),
    `rpmSet=${anim.state.rpmSet}`,
  );
}

/* 6. applyView(dt) subsystem delegation */
{
  const { rig, log, resetLog } = makeStubRig();
  const anim = new RigAnimator(rig);
  const s = anim.state;

  // Same q, pumps off -> no hose/drawworks/flow/pump calls
  resetLog();
  s.pumpsOn = false;
  anim.applyView(0.05);
  check(
    'applyView skips hose, drawworks, flow, and pump updates when stationary with pumps off',
    log.hoist.length === 1 && log.string.length === 1 && log.floor.length === 1 && log.pipe.length === 1
      && log.circulating.length === 1 && log.circulating[0] === false
      && log.hose === 0 && log.spin.length === 0 && log.flow.length === 0 && log.pumps.length === 0,
  );

  // Move q by +2.0 m, pumps on at half drilling flow, dt = 0.1
  resetLog();
  const dq = 2.0;
  s.q = anim.lastQ + dq;
  s.pumpsOn = true;
  s.flow = LAYOUT.drillingFlow * 0.5;
  anim.applyView(0.1);
  const expectedSpin = (-dq * 10) / rig.drawworks.drumRadius / 4;
  const expectedPumpRate = 1.1 * 0.5;
  check(
    'applyView delegates hoist, hose, drawworks spin, string, floor, pipe, and mud pump updates',
    log.hoist.length === 1 && log.hoist[0][0] === s.q
      && log.hose === 1
      && log.spin.length === 1 && near(log.spin[0], expectedSpin)
      && anim.lastQ === s.q
      && log.string.length === 1 && log.string[0].topY === s.stringTopY && log.string[0].spin === s.stringSpin
      && log.floor[0] === s && log.pipe[0] === s
      && log.circulating[0] === true
      && log.flow.length === 1 && near(log.flow[0], 0.1)
      && log.pumps.length === 1 && near(log.pumps[0].dt, 0.1) && near(log.pumps[0].rate, expectedPumpRate),
    `spin=${log.spin[0]?.toFixed(4)}/${expectedSpin.toFixed(4)}, pumpRate=${log.pumps[0]?.rate}`,
  );

  // Flow above drillingFlow clamps pump speed factor at 1.1; dt=0 skips flow/pumps
  resetLog();
  s.flow = LAYOUT.drillingFlow * 2;
  anim.applyView(0.05);
  const clampedRate = log.pumps[0]?.rate;
  resetLog();
  anim.applyView(0);
  check(
    'applyView clamps pump rate at 1.1 and skips flow/pumps when dt <= 0',
    near(clampedRate, 1.1) && log.flow.length === 0 && log.pumps.length === 0,
    `clampedRate=${clampedRate}`,
  );
}

let failed = 0;
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  if (!r.pass) failed++;
}
console.log(`\n${results.length - failed}/${results.length} animation checks passed.`);
if (failed > 0) process.exit(1);
