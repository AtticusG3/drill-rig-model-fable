// Fly camera check (src/flyCamera.js): looks straight up, moves along the line of sight, stays above
// the ground and inside the site, and hands back to the orbit controls without a jump.
// node scripts/fly-check.mjs
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlyCamera, FLY, isTyping, keepOrbitInside } from '../src/flyCamera.js';
import { terrainHeight } from '../src/site/terrain.js';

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
  check('typing in the panel does not fly', isTyping(t('INPUT', 'text'), 'KeyW') && isTyping(t('SELECT'), 'KeyS') && isTyping(t('INPUT', 'range'), 'ArrowUp'), 'address box, lists, and arrows on a slider');
  check('a ticked box or a moved slider does not block W and S', !isTyping(t('INPUT', 'checkbox'), 'KeyW') && !isTyping(t('INPUT', 'range'), 'KeyW'), 'checkbox and slider');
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
  c.maxTargetRadius = 760;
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
    fly.update(DT);
    controls.update();
    keepOrbitInside(camera, controls, terrainHeight);
    jump = Math.max(jump, camera.position.distanceTo(at));
    // from eye level looking steeply down, the orbit controls' 2 m minimum reaches just under the surface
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
  check('looking steeply down at eye level, it is no deeper than the minimum orbit distance allows', leastSteep >= FLY.eye - FLY.orbitNear - 0.05, `least ${leastSteep.toFixed(2)} m`);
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
console.log(`fly camera: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
