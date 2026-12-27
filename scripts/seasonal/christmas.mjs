// Christmas: every hook on the light strings is on a bracket that reaches the office wall behind it.
import * as THREE from 'three';

export default function ({ makeSite, check, eggGroups, partBoxes }) {
  const { rig, run } = makeSite({ search: '?egg=christmas', hour: 19 });
  run(1);
  rig.scene.updateMatrixWorld(true);
  const brackets = partBoxes(eggGroups(rig)[0]).filter((b) => b.min.y > 3 && b.max.y - b.min.y < 0.02 && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) > 0.08);
  const ray = new THREE.Raycaster();
  let worst = 0;
  for (const b of brackets) {
    const c = b.getCenter(new THREE.Vector3());
    const alongX = b.max.x - b.min.x > b.max.z - b.min.z;      // the rig end string is fixed to an end wall
    const dir = alongX ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(0, 0, -1);
    ray.set(c, dir);
    const hit = ray.intersectObjects([rig.aux.group, rig.thirdParty.group], true)[0];
    const reach = alongX ? c.x - b.min.x : c.z - b.min.z;
    worst = Math.max(worst, hit ? hit.distance - reach : Infinity);
  }
  check('every light string hook is fixed to a wall', brackets.length >= 12 && worst <= 0.001, `${brackets.length} brackets, largest gap ${(worst * 1000).toFixed(1)} mm`);
}
