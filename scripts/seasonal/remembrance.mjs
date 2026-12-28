// Remembrance Day: the poppy lies on the toolpusher's office door, not in the air in front of it.
import * as THREE from 'three';

export default function ({ makeSite, check, eggGroups }) {
  const { rig, run } = makeSite({ search: '?egg=remembrance', hour: 10 });
  run(1);
  rig.scene.updateMatrixWorld(true);
  const poppy = new THREE.Box3().setFromObject(eggGroups(rig)[0], true);
  const from = poppy.getCenter(new THREE.Vector3()).setZ(poppy.max.z + 1);
  const hit = new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1)).intersectObject(rig.aux.group, true)[0];
  const gap = poppy.min.z - hit.point.z;
  check('the poppy touches the door', Math.abs(gap) < 0.002, `${(gap * 1000).toFixed(1)} mm between them`);
}
