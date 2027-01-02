// Rotation direction check, measured on the drawn scene.
// Drill string and connections turn to the right (clockwise seen from above) to drill and make up, and to
// the left to break out. Roughneck rollers turn against the pipe. A joint rolls the way it travels on the
// rack. The drum reels the fast line in as the block rises. The wind drives the windmill the way it turns.
// node scripts/rotation-check.mjs
import * as THREE from 'three';
import { buildRigScene } from './lib/rig-scene.mjs';
import { poseTubular } from '../src/geometry.js';

let failed = 0, count = 0;
const check = (name, ok, detail) => {
  count++;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
};
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const pose = (o) => { o.updateWorldMatrix(true, false); return o.getWorldQuaternion(new THREE.Quaternion()); };
/** World turn vector (rad) from quaternion a to b. */
const turn = (a, b) => {
  const d = b.clone().multiply(a.clone().invert());
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const v = V(d.x, d.y, d.z), k = v.length();
  return k < 1e-9 ? v.set(0, 0, 0) : v.multiplyScalar((2 * Math.atan2(k, d.w)) / k);
};
const way = (y) => (Math.abs(y) < 1e-6 ? 'not turning' : y < 0 ? 'clockwise from above' : 'anticlockwise from above');
const DT = 1 / 120;

const rig = buildRigScene();
const live = () => rig.animator.state;
rig.step(1 / 30);

/* quill and string while drilling */
rig.animator.setMode('drilling');
for (let i = 0; i < 30 * 300 && live().rpm < 30; i++) rig.step(1 / 30);
{
  const a = [pose(rig.hoist.rotating), pose(rig.string.group)];
  rig.step(DT);
  const b = [pose(rig.hoist.rotating), pose(rig.string.group)];
  const [q, s] = [0, 1].map((i) => turn(a[i], b[i]).y);
  check('the top drive turns to the right while drilling', q < -1e-6, `${way(q)} at ${live().rpm.toFixed(0)} rpm`);
  check('the drill string turns with it', s < -1e-6 && Math.abs(s - q) < 1e-6, way(s));
}

/* connections: every step that makes up or breaks out, on the drawn pipe and quill */
const probe = new THREE.Object3D();
const rack = { move: 0, roll: 0 };
const seen = new Map();
const RIGHT = ['spinInSaver', 'roughneckSpinIn', 'torqueUp', 'roughneckSpinMousehole'];
const LEFT = ['breakOutTopDrive', 'breakOutLower', 'breakOutStand'];
const snap = () => {
  const s = live(), t = s.stand ?? null, j = s.single ?? null;
  const at = (p) => (p ? (poseTubular(probe, p.top, p.axis, p.spin), { q: probe.quaternion.clone(), x: p.top.x, flat: Math.abs(p.axis.y) < 0.02, up: p.axis.y < -0.99 }) : null);
  return { key: rig.animator.seq.step?.key, quill: pose(rig.hoist.rotating), stand: at(t), single: at(j) };
};
// stand building needs the bit inside casing: trip out 8 stands first, stop at the next safe point, then
// carry on without a reset
const DIRECTED = new Set([...RIGHT, ...LEFT]);
function watch(seconds, until = () => false) {
  let last = snap();
  for (let i = 0; i < 30 * seconds && !until(); i++) {
    rig.animator.frame(1 / 30, 0);
    const key = rig.animator.seq.step?.key;
    if (DIRECTED.has(key)) rig.animator.applyView(1 / 30);
    const now = snap();
    if (now.key === last.key) {
      if (DIRECTED.has(now.key)) {
        let y = turn(last.quill, now.quill).y;
        for (const k of ['stand', 'single']) if (last[k]?.up && now[k]?.up) { const t = turn(last[k].q, now[k].q).y; if (Math.abs(t) > Math.abs(y)) y = t; }
        // a step shorter than half a turn a tick, so the direction is not ambiguous
        if (Math.abs(y) > 1e-6 && Math.abs(y) < 3) { const e = seen.get(now.key) ?? { right: 0, left: 0 }; if (y < 0) e.right++; else e.left++; seen.set(now.key, e); }
      }
      if (last.single?.flat && now.single?.flat && Math.abs(now.single.x - last.single.x) > 1e-4) {
        rack.move += now.single.x - last.single.x;
        rack.roll += turn(last.single.q, now.single.q).z;
      }
    }
    last = now;
  }
}
rig.animator.reset();
rig.animator.setMode('drilling');
watch(700);
rig.animator.reset();
rig.animator.setMode('hoisting');
const racked0 = live().standsRacked;
watch(4000, () => {
  if (live().standsRacked - racked0 >= 8 && !rig.animator.seq.stopRequested) rig.animator.seq.requestStop();
  return !rig.animator.seq.active;
});
const building = rig.animator.setMode('pipe');
check('stand building starts with the bit inside casing', building, building ? `bit at ${live().bitDepth.toFixed(0)} m` : rig.animator.refusal);
watch(400, () => live().standsBuilt >= 1);
for (const key of RIGHT) if (seen.has(key)) { const e = seen.get(key); check(`${key} turns to the right`, e.right > 0 && e.left === 0, `${e.right} ticks right, ${e.left} left`); }
for (const key of LEFT) if (seen.has(key)) { const e = seen.get(key); check(`${key} turns to the left`, e.left > 0 && e.right === 0, `${e.right} ticks right, ${e.left} left`); }
check('make-up and break-out steps were seen', RIGHT.filter((k) => seen.has(k)).length >= 3 && LEFT.filter((k) => seen.has(k)).length >= 2, [...seen.keys()].join(', '));
check('a joint rolls the way it travels on the pipe rack', Math.abs(rack.move) > 1 && rack.move * rack.roll < 0, `moved ${rack.move.toFixed(1)} m in x, turned ${rack.roll.toFixed(1)} rad about z`);

/* roughneck rollers: positive roughneckSpin goes with positive pipe spin, and must turn the other way */
{
  const s = live();
  const meshes = [];
  rig.floor.roughneck.traverse((o) => { if (o.isMesh) meshes.push(o); });
  s.roughneckSpin = 0;
  rig.floor.update(s);
  const a = meshes.map(pose);
  s.roughneckSpin = 0.1;
  rig.floor.update(s);
  const ys = meshes.map((m, i) => turn(a[i], pose(m)).y).filter((y) => Math.abs(y) > 1e-4);
  check('roughneck rollers turn against the pipe', ys.length >= 2 && ys.every((y) => y > 0), `${ys.length} turning parts, ${ys.map((y) => way(y)).join(', ')}`);
}

/* drawworks drum, fast line and block sheaves as the block rises */
{
  const s = live();
  rig.animator.reset();
  const at = (q) => { live().q = q; rig.animator.applyView(0); };
  at(20);
  const drum = pose(rig.drawworks.drum), sheaves = rig.hoist.blockSheaves.map(pose);
  at(20.02);
  const w = turn(drum, pose(rig.drawworks.drum));
  const line = rig.drawworks.fastLine;
  line.updateWorldMatrix(true, false);
  const dir = V(0, 1, 0).applyQuaternion(line.quaternion);
  const low = line.position.clone().addScaledVector(dir, -line.scale.y / 2);
  const r = low.clone().sub(rig.drawworks.drum.getWorldPosition(V(0, 0, 0))).setZ(0);
  check('the fast line leaves the drum on a tangent', Math.abs(r.length() - 0.62) < 0.005 && Math.abs(r.clone().normalize().dot(dir)) < 0.02, `${r.length().toFixed(3)} m from the drum axis, ${THREE.MathUtils.radToDeg(Math.asin(Math.abs(r.clone().normalize().dot(dir)))).toFixed(1)} deg off a tangent`);
  const pull = w.clone().cross(r).dot(dir);
  check('the drum reels the fast line in as the block rises', pull < 0, `rope at the drum moves ${pull < 0 ? 'down onto the drum' : 'up off the drum'}`);
  // hoisting pulls line toward the fast line, over the crown from its +X side, so +X sides of the block sheaves rise
  const turns = rig.hoist.blockSheaves.map((b, i) => turn(sheaves[i], pose(b)).z);
  check('the block sheaves turn with the line', turns.every((z) => z > 0), `${turns.filter((z) => z > 0).length} of ${turns.length}`);
  void s;
}

/* windmill: the push of the wind on a blade against the way the wheel turns */
{
  let wheel = null;
  rig.scene.traverse((o) => { if (o.isGroup && o.children.filter((c) => c.isGroup && c.children[0]?.geometry?.type === 'PlaneGeometry').length === 18) wheel = o; });
  if (!wheel) check('the wind drives the windmill the way it turns', false, 'wheel not found');
  else {
    const before = wheel.rotation.z;
    rig.env.update(0.1, 1);
    const spin = Math.sign(wheel.rotation.z - before);
    const blade = wheel.children.find((c) => c.isGroup).children[0];
    const n = V(0, 0, 1).applyEuler(blade.rotation);
    const push = n.clone().multiplyScalar(V(0, 0, -1).dot(n));      // the wheel faces local +z into the wind
    const torque = Math.sign(blade.position.clone().cross(push).z);
    check('the wind drives the windmill the way it turns', spin !== 0 && spin === torque, `${spin < 0 ? 'clockwise' : 'anticlockwise'} seen from upwind`);
  }
}
console.log(`rotation: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
