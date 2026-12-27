// Checks that a prop on the directional driller's landing would not be hit by an outward-opening door.
// The door, landing and stairs are found in the built scene, so moving the office moves the check with it.
import * as THREE from 'three';

const GAP = 0.01;       // m, least gap to the door's width

/** World boxes of the parts merged into the meshes under `root`. */
function parts(root) {
  const out = [];
  root.traverse((o) => { const m = o.userData.mergedParts; if (m) m.boxes.forEach((b, i) => out.push(b.clone().applyMatrix4(new THREE.Matrix4().fromArray(m.matrices, i * 16)).applyMatrix4(o.matrixWorld))); });
  return out;
}

export function clearOfDoor({ makeSite, check, eggGroups }, id, what) {
  const { rig, run } = makeSite({ search: `?egg=${id}`, hour: 10 });
  run(1);
  rig.scene.updateMatrixWorld(true);
  const all = parts(rig.thirdParty.dd);
  const sized = (x, y, z) => all.filter((b) => { const s = b.getSize(new THREE.Vector3()); return Math.abs(s.x - x) < 1e-3 && Math.abs(s.y - y) < 1e-3 && Math.abs(s.z - z) < 1e-3; });
  const [door] = sized(0.95, 2.05, 0.06);
  const [landing] = sized(1.5, 0.06, 1.1);
  const prop = new THREE.Box3().setFromObject(eggGroups(rig)[0], true);
  const side = Math.max(prop.min.x - door.max.x, door.min.x - prop.max.x);
  check(`the ${what} beside the door: outside its width, so it can open`, side >= GAP, `${(side * 1000).toFixed(0)} mm outside the door's width`);
  const edge = Math.min(prop.min.x - landing.min.x, landing.max.x - prop.max.x, prop.min.z - landing.min.z, landing.max.z - prop.max.z);
  check(`the ${what} on the landing: inside its edges and clear of the stairs`, edge > 0 && Math.abs(prop.min.y - landing.max.y) < 0.005, `${(edge * 1000).toFixed(0)} mm inside the landing's edge, ${((prop.min.y - landing.max.y) * 1000).toFixed(1)} mm above it`);
}
