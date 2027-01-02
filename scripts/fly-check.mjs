// Fly camera check (src/flyCamera.js): looks straight up, moves along the line of sight, stays above
// the ground and inside the site, and hands back to the orbit controls without a jump.
// node scripts/fly-check.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlyCamera, FLY, cameraFrame, isTyping, keepOrbitInside } from '../src/flyCamera.js';
import { terrainHeight } from '../src/site/terrain.js';
import { creekZ } from '../src/site/country/land.js';

let failed = 0;
let count = 0;
const check = (name, ok, detail) => {
  count++;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
};
const DT = 1 / 60;
const make = (pos = [77, 30, 90], target = [0, 22, 0]) => {
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 2500);
  camera.position.fromArray(pos);
  camera.lookAt(...target);
  const controls = { target: new THREE.Vector3(...target), enabled: true };
  return { camera, controls, fly: new FlyCamera(camera, controls, terrainHeight) };
};
const run = (fly, seconds, dt = DT) => { for (let i = 0; i < Math.round(seconds / dt); i++) fly.update(dt); };
const facing = (camera) => camera.getWorldDirection(new THREE.Vector3());
const deg = THREE.MathUtils.radToDeg;

{
  const { camera, controls, fly } = make();
  const before = facing(camera);
  const at = camera.position.clone();
  fly.enter();
  fly.update(DT);
  check('starting to fly does not move or turn the view', deg(facing(camera).angleTo(before)) < 0.01 && camera.position.distanceTo(at) < 1e-6, `${deg(facing(camera).angleTo(before)).toFixed(4)} deg, ${camera.position.distanceTo(at).toFixed(6)} m`);
  check('the orbit controls are off while flying', controls.enabled === false, `enabled ${controls.enabled}`);
  fly.turn(0, 5000);
  fly.update(DT);
  check('can look straight up', facing(camera).y > 0.9999, `direction y ${facing(camera).y.toFixed(6)}`);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  check('the view never rolls or flips over', up.y >= 0 && Math.abs(fly._e.z) < 1e-9, `camera up y ${up.y.toFixed(4)}`);
  fly.turn(0, -10000);
  fly.update(DT);
  check('can look straight down', facing(camera).y < -0.9999, `direction y ${facing(camera).y.toFixed(6)}`);
}
{
  const { camera, fly } = make();
  fly.enter();
  const start = camera.position.clone();
  const dir = facing(camera);
  fly.hold('forward', true);
  run(fly, 2);
  const moved = camera.position.clone().sub(start);
  check('forward goes along the line of sight', deg(moved.angleTo(dir)) < 0.1 && moved.length() > FLY.speed * 1.5, `${moved.length().toFixed(1)} m, ${deg(moved.angleTo(dir)).toFixed(3)} deg off`);
  fly.hold('forward', false);
  run(fly, 2);
  const rest = camera.position.clone();
  run(fly, 1);
  check('it stops when the key is let go', camera.position.distanceTo(rest) < 1e-6, `${camera.position.distanceTo(rest).toFixed(6)} m in the next second`);
  fly.hold('back', true);
  run(fly, 2);
  check('back goes the other way', camera.position.clone().sub(rest).dot(dir) < -FLY.speed, `${camera.position.clone().sub(rest).dot(dir).toFixed(1)} m along the view`);
}
{
  const slow = make(), quick = make();
  for (const [m, dt] of [[slow, 1 / 20], [quick, 1 / 120]]) { m.fly.enter(); m.fly.hold('forward', true); run(m.fly, 3, dt); }
  const d = slow.camera.position.distanceTo(quick.camera.position);
  check('speed does not depend on the frame rate', d < 1, `${d.toFixed(3)} m apart after 3 s at 20 and 120 frames a second`);
}
{
  const { camera, fly } = make([60, 3, 80], [60, -40, 81]);
  fly.enter();
  fly.fast = true;
  fly.hold('forward', true);
  fly.hold('down', true);
  let least = Infinity;
  for (let i = 0; i < 1800; i++) { fly.update(DT); least = Math.min(least, camera.position.y - terrainHeight(camera.position.x, camera.position.z)); }
  check('never goes below eye level', least >= FLY.eye - 1e-6, `least height ${least.toFixed(3)} m above the ground`);
}
{
  const { camera, fly } = make();
  fly.enter();
  fly.fast = true;
  let far = 0, high = 0;
  for (const move of ['back', 'up', 'left', 'forward']) {
    fly.hold(move, true);
    for (let i = 0; i < 1800; i++) { fly.update(DT); far = Math.max(far, Math.hypot(camera.position.x, camera.position.z)); high = Math.max(high, camera.position.y); }
    fly.hold(move, false);
  }
  check('stays inside the site', far <= FLY.range + 1e-6 && high <= FLY.ceiling + 1e-6, `furthest ${far.toFixed(1)} m, highest ${high.toFixed(1)} m`);
}
{
  const { camera, controls, fly } = make();
  fly.enter();
  fly.turn(400, 5000);
  fly.update(DT);
  fly.leave();
  let worst = 0, frames = 0, last = facing(camera);
  while (fly.active && frames < 600) { fly.update(DT); const now = facing(camera); worst = Math.max(worst, deg(now.angleTo(last))); last = now; frames++; }
  const toTarget = controls.target.clone().sub(camera.position).normalize();
  check('leaving levels the view smoothly', !fly.active && worst < 3, `${frames} frames, largest turn ${worst.toFixed(2)} deg a frame`);
  check('orbiting carries on from the same view', controls.enabled && deg(toTarget.angleTo(last)) < 0.1 && camera.position.y > controls.target.y, `${deg(toTarget.angleTo(last)).toFixed(4)} deg apart`);
}
{
  const { fly } = make();
  fly.enter();
  fly.hold('forward', true);
  fly.release();
  run(fly, 1);
  check('losing the window lets go of every key', fly.held.size === 0 && fly.velocity.length() === 0, `${fly.held.size} held`);
  const t = (tagName, type) => ({ tagName, type });
  const canvas = { tagName: 'CANVAS' };
  check('typing in the panel does not fly', isTyping(t('INPUT', 'text'), 'KeyW') && isTyping(t('SELECT'), 'KeyS') && isTyping(t('INPUT', 'range'), 'ArrowUp'), 'address box, lists, and arrows on a slider');
  check('a ticked box or a moved slider does not block W and S', !isTyping(t('INPUT', 'checkbox'), 'KeyW') && !isTyping(t('INPUT', 'range'), 'KeyW'), 'checkbox and slider');
  const makeEmitter = () => {
    const map = new Map();
    return {
      addEventListener(type, fn) { (map.get(type) ?? map.set(type, []).get(type)).push(fn); },
      emit(type, e) { for (const fn of map.get(type) || []) fn(e); },
    };
  };
  const dom = makeEmitter(), win = makeEmitter();
  const { fly: f2 } = make();
  f2.listen(dom, win);
  const sendKey = (type, code, target = canvas, mods = {}) => {
    let prevented = false;
    win.emit(type, { code, target, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { prevented = true; }, ...mods });
    return prevented;
  };
  // Arrow keys on a slider, text boxes, and lists stay blocked while W on checkbox/slider still flies
  sendKey('keydown', 'ArrowUp', t('INPUT', 'range'));
  sendKey('keydown', 'KeyW', t('INPUT', 'text'));
  sendKey('keydown', 'KeyS', t('SELECT'));
  const blockedOnForm = !f2.active && f2.held.size === 0;
  sendKey('keydown', 'KeyW', t('INPUT', 'checkbox'));
  const checkboxFlew = f2.active && f2.held.has('forward');
  f2.cancel();
  sendKey('keydown', 'KeyS', t('INPUT', 'range'));
  const sliderFlew = f2.active && f2.held.has('back');
  f2.cancel();
  check('checkbox and slider still allow W/S while slider arrows and text/select stay blocked', blockedOnForm && checkboxFlew && sliderFlew, `blocked ${blockedOnForm}, checkbox ${checkboxFlew}, slider ${sliderFlew}`);
  // Disabling shortcuts releases held keys and suppresses W/A/S/D/Q/E
  sendKey('keydown', 'KeyW', canvas, { shiftKey: true });
  const enteredOnW = f2.active && f2.held.has('forward') && f2.fast;
  f2.setShortcutsEnabled(false);
  const releasedOnDisable = f2.held.size === 0 && !f2.fast;
  f2.cancel();
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']) sendKey('keydown', code, canvas);
  check('disabling shortcuts releases held keys and ignores W/A/S/D/Q/E', enteredOnW && releasedOnDisable && !f2.active && f2.held.size === 0, `active ${f2.active}, held ${f2.held.size}`);
  // Arrow keys and Escape remain active when character shortcuts are disabled
  sendKey('keydown', 'ArrowUp', canvas);
  const arrowWorked = f2.active && f2.held.has('forward');
  sendKey('keyup', 'ArrowUp', canvas);
  // Escape on select or text input does not leave fly mode; Escape on Fly button does
  sendKey('keydown', 'Escape', t('SELECT'));
  sendKey('keydown', 'Escape', t('INPUT', 'text'));
  const stayedOnForm = f2.active && !f2.leaving;
  sendKey('keydown', 'Escape', t('BUTTON'));
  const leftOnButton = f2.leaving;
  check('arrow keys and Escape still work when character shortcuts are disabled', arrowWorked && stayedOnForm && leftOnButton, `arrow ${arrowWorked}, stayedOnForm ${stayedOnForm}, leftOnButton ${leftOnButton}`);
}
/* hand-over to the real orbit controls, set up as in src/scene.js */
const orbit = (pos, target) => {
  const m = make(pos, target);
  const c = new OrbitControls(m.camera, null);
  c.target.set(...target);
  c.enableDamping = true;
  c.dampingFactor = 0.08;
  c.minDistance = 2;
  c.maxDistance = 520;
  c.maxTargetRadius = FLY.orbitTarget;
  c.maxPolarAngle = Math.PI / 2 - 0.01;
  c.update();
  return { camera: m.camera, controls: c, fly: new FlyCamera(m.camera, c, terrainHeight) };
};
const above = (p) => p.y - terrainHeight(p.x, p.z);
{
  let leastTarget = Infinity, leastSteep = Infinity, leastCamera = Infinity, jump = 0;
  for (const [x, z] of [[40, 45], [150, -120], [-300, 200]]) for (const pitch of [-0.1, -0.3, -0.8, -1.5]) {
    const y = terrainHeight(x, z) + FLY.eye;
    const { camera, controls, fly } = orbit([x, y, z], [x - 10, y, z - 10]);
    fly.enter();
    fly.pitch = pitch;
    fly.update(DT);
    const at = camera.position.clone();
    fly.leave();
    for (let k = 0; fly.active && k < 900; k++) cameraFrame(fly, DT);
    jump = Math.max(jump, camera.position.distanceTo(at));
    if (pitch > -0.5) leastTarget = Math.min(leastTarget, above(controls.target));
    else leastSteep = Math.min(leastSteep, above(controls.target));
    // then orbit down to the horizon and all the way round
    for (let i = 0; i < 120; i++) {
      const o = camera.position.clone().sub(controls.target);
      const s = new THREE.Spherical().setFromVector3(o);
      s.phi = Math.min(Math.PI / 2 - 0.01, s.phi + 0.05);
      s.theta += 0.1;
      camera.position.copy(controls.target).add(o.setFromSpherical(s));
      controls.update();
      keepOrbitInside(camera, controls, terrainHeight);
      leastCamera = Math.min(leastCamera, above(camera.position));
    }
  }
  check('leaving while looking down keeps the orbit point above ground', leastTarget > 0, `least ${leastTarget.toFixed(2)} m`);
  check('looking steeply down at eye level keeps it above ground too', leastSteep > 0.9, `least ${leastSteep.toFixed(2)} m`);
  check('orbiting afterwards stays above ground', leastCamera >= FLY.orbitFloor - 1e-6, `least ${leastCamera.toFixed(2)} m`);
  check('leaving while looking down does not throw the camera', jump < 0.05, `largest ${jump.toFixed(3)} m`);
}
{
  const { camera, controls, fly } = orbit([690, 250, 0], [660, 250, 0]);
  fly.enter();
  fly.update(DT);
  fly.leave();
  fly.update(DT);
  camera.position.sub(controls.target).setLength(520).add(controls.target);      // zoomed right out, away from the well
  controls.update();
  check('the zoom-out test starts outside the sky', camera.position.length() > 1000, `${camera.position.length().toFixed(0)} m before the limit`);
  keepOrbitInside(camera, controls, terrainHeight);
  check('zooming out after leaving stays inside the sky', camera.position.length() <= FLY.orbitReach + 1e-6, `${camera.position.length().toFixed(0)} m from the well`);
}
{
  const { camera, fly } = orbit([0, 520, 1], [0, 0, 0]);
  const high = camera.position.y;
  fly.enter();
  fly.hold('up', true);
  fly.update(DT);
  const first = Math.abs(camera.position.y - high);
  run(fly, 1);
  const top = camera.position.y;
  fly.hold('up', false);
  fly.fast = true;
  fly.hold('down', true);
  run(fly, 8);
  fly.hold('down', false);
  fly.hold('up', true);
  run(fly, 20);
  check('starting to fly from a high view does not drop the camera', first < 0.5 && top <= high + 1e-6, `${first.toFixed(3)} m in the first frame`);
  check('once back under the ceiling it stays under', camera.position.y <= FLY.ceiling + 1e-6, `${camera.position.y.toFixed(1)} m`);
}
{
  const { camera, fly } = make();
  fly.enter();
  const y = camera.position.y;
  fly.step('up');
  check('a screen reader press moves one step', Math.abs(camera.position.y - y - FLY.tapStep) < 1e-6, `${(camera.position.y - y).toFixed(2)} m`);
}
/* second review: far out, creek banks, held drags and keys, low starts */
const settle = (m) => { let k = 0; while (m.fly.active && k++ < 900) cameraFrame(m.fly, DT); return k; };
{
  let jump = 0, stuck = 0, n = 0;
  for (const r of [650, 700, 880]) for (const h of [2, 150, 260]) for (let a = 0; a < 8; a++) for (const yaw of [0, 2, 4]) for (const pitch of [0.6, -0.2]) {
    const x = Math.cos(a * Math.PI / 4) * r, z = Math.sin(a * Math.PI / 4) * r;
    if (Math.hypot(r, h) > FLY.orbitReach) continue;
    const m = orbit([x, terrainHeight(x, z) + h, z], [x * 0.98, terrainHeight(x, z) + h - 1, z * 0.98]);
    m.fly.enter();
    m.fly.yaw = yaw;
    m.fly.pitch = pitch;
    m.fly.update(DT);
    m.fly.leave();
    let k = 0, before = m.camera.position.clone();
    while (m.fly.active && k++ < 900) { before = m.camera.position.clone(); cameraFrame(m.fly, DT); }
    if (m.fly.active) stuck++;
    for (let i = 0; i < 5; i++) { jump = Math.max(jump, m.camera.position.distanceTo(before)); before = m.camera.position.clone(); cameraFrame(m.fly, DT); }
    n++;
  }
  check('leaving far from the well does not throw the camera', jump < 0.1 && stuck === 0, `${n} hand-overs, largest ${jump.toFixed(3)} m, ${stuck} never finished`);
}
{
  let least = Infinity, stuck = 0, climb = 0, turned = 0, n = 0;
  for (let x = -600; x <= 600; x += 40) for (const off of [-6, -3, 0, 3, 6]) for (const pitch of [0, -0.7, -1.5]) for (const yaw of [0.3, 3.4]) {
    const z = creekZ(x) + off;
    if (Math.hypot(x, z) > 690) continue;
    const y = terrainHeight(x, z) + FLY.eye;
    const m = orbit([x + 20, y + 10, z + 20], [x, y, z]);
    m.fly.enter();
    m.camera.position.set(x, y, z);
    m.fly.yaw = yaw;
    m.fly.pitch = pitch;
    m.fly.update(DT);
    m.fly.leave();
    let k = 0;
    while (m.fly.active && k++ < 900) {
      const p = m.camera.position.clone(), d = facing(m.camera);
      cameraFrame(m.fly, DT);
      climb = Math.max(climb, m.camera.position.distanceTo(p));
      turned = Math.max(turned, deg(facing(m.camera).angleTo(d)));
    }
    if (m.fly.active) stuck++;
    least = Math.min(least, above(m.controls.target));
    n++;
  }
  check('on creek banks the orbit point stays above ground', least > 0.9 && stuck === 0, `${n} hand-overs, least ${least.toFixed(2)} m, ${stuck} never finished`);
  check('making room for it is smooth', climb < 0.1 && turned < 3, `largest ${climb.toFixed(3)} m and ${turned.toFixed(2)} deg a frame`);
}
{
  const x = -63.7, z = -146.9, g = terrainHeight(x, z);
  const m = orbit([x + 4, g + 3, z + 4], [x, g + 0.2, z]);
  let flips = 0, last = 0, stretch = 0, was = facing(m.camera).y;
  for (let f = 0; f < 240; f++) {
    m.controls._rotateUp(-0.02);
    cameraFrame(m.fly, DT);
    const now = facing(m.camera).y, d = now - was;
    if (f > 120) {
      if (Math.abs(d) > 1e-4 && last && Math.sign(d) !== Math.sign(last)) flips++;
      stretch = Math.max(stretch, Math.abs(m.camera.position.distanceTo(m.controls.target) - Math.hypot(4, 2.8, 4)));
    }
    if (Math.abs(d) > 1e-4) last = d;
    was = now;
  }
  check('orbiting against a slope does not shake', flips === 0 && above(m.camera.position) >= FLY.orbitFloor - 1e-6, `${flips} reversals`);
  check('the ground does not push the orbit further out', stretch < 0.01, `${stretch.toFixed(4)} m`);
}
{
  const m = orbit([60, terrainHeight(60, 80) + 0.6, 80], [50, terrainHeight(50, 70) + 0.7, 70]);
  const at = m.camera.position.clone();
  m.fly.enter();
  m.fly.update(DT);
  check('starting to fly from near the ground does not lift the camera', m.camera.position.distanceTo(at) < 1e-6, `${m.camera.position.distanceTo(at).toFixed(4)} m`);
  const far = orbit([880, 60, 0], [860, 58, 0]);
  const from = far.camera.position.clone();
  far.fly.enter();
  far.fly.update(DT);
  check('starting to fly from far out does not pull the camera in', far.camera.position.distanceTo(from) < 1e-6, `${far.camera.position.distanceTo(from).toFixed(4)} m`);
}
{
  const m = orbit([77, 30, 90], [0, 22, 0]);
  m.controls._rotateLeft(0.3);
  m.controls.state = 0;                       // a drag in progress
  const at = m.camera.position.clone();
  m.fly.enter();
  check('starting to fly ends an orbit drag', m.controls.state === -1 && m.camera.position.distanceTo(at) < 1e-6 && m.controls.enableDamping, `state ${m.controls.state}`);
  m.fly.leave();
  m.fly.hold('forward', true);
  check('a key pressed while leaving is ignored', m.fly.held.size === 0, `${m.fly.held.size} held`);
  settle(m);
  const rest = m.camera.position.clone();
  for (let i = 0; i < 120; i++) cameraFrame(m.fly, DT);
  check('no orbit drift is left over after flying', m.camera.position.distanceTo(rest) < 1e-3, `${m.camera.position.distanceTo(rest).toFixed(4)} m in 2 s`);
}
{
  // real pointer events through listen(), with a stand-in for the page
  const turned = (pointerType, invertX, invertY) => {
    const { fly } = make();
    const on = {};
    fly.listen({ addEventListener: (type, fn) => { on[type] = fn; } }, { addEventListener() {} });
    fly.invertX = invertX;
    fly.invertY = invertY;
    fly.enter();
    const yaw = fly.yaw, pitch = fly.pitch;
    on.pointerdown({ pointerId: 1, pointerType, clientX: 100, clientY: 100 });
    on.pointermove({ pointerId: 1, pointerType, clientX: 150, clientY: 140 });
    return [Math.sign(fly.yaw - yaw), Math.sign(fly.pitch - pitch)].join(' ');      // yaw + is left, pitch + is up
  };
  const plain = turned('mouse', false, false), x = turned('mouse', true, false), y = turned('mouse', false, true), both = turned('mouse', true, true);
  check('each mouse invert setting turns its own axis round', plain === '1 1' && x === '-1 1' && y === '1 -1' && both === '-1 -1', `off ${plain}, left/right ${x}, up/down ${y}, both ${both}`);
  const touch = turned('touch', true, true);
  check('the invert settings leave touch alone', touch === plain, `touch ${touch}`);
}
{
  // the page itself needs a browser, so its wiring is read from the source
  const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  check('the page uses the same limits and frame order', /^\s*controls\.maxTargetRadius = FLY\.orbitTarget;/m.test(src('scene.js')) && /^\s*cameraFrame\(fly, dt\);/m.test(src('main.js')) && FLY.orbitTarget >= FLY.orbitReach + FLY.orbitAhead, 'scene.js and main.js');
}
console.log(`fly camera: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
