// Looks at an egg the way the renderer does: which surface comes first along a line of sight. A surface
// facing away is not drawn, so the ray goes through it, as it does on screen.
import * as THREE from 'three';

const ray = new THREE.Raycaster();

/** Everything a line from `from` toward `dir` (both in the frame of `root`) meets in `root`, nearest first. */
export function hits(root, from, dir) {
  ray.set(root.localToWorld(new THREE.Vector3(...from)), new THREE.Vector3(...dir).transformDirection(root.matrixWorld));
  return ray.intersectObject(root, true).filter((h) => { for (let o = h.object; o; o = o.parent) if (!o.visible) return false; return true; });
}

/** Paint colour at a hit, as 0xrrggbb. Baked parts carry it per vertex. */
export function colourAt(hit) {
  const c = hit.object.geometry.getAttribute('color');
  return (c ? new THREE.Color().fromBufferAttribute(c, hit.face.a) : hit.object.material.color).getHex();
}

/** A printed card shows from every side at 2 m, and its writing from the front only. */
export function cardShowsAllRound({ makeSite, check, eggGroups }, id) {
  const { rig, run } = makeSite({ search: `?egg=${id}`, hour: 10 });
  run(0.1);
  rig.scene.updateMatrixWorld(true);
  const group = eggGroups(rig)[0];
  const print = [];
  const materials = new Set();
  group.traverse((o) => { if (!o.isMesh) return; materials.add(o.material); if (o.geometry.type === 'PlaneGeometry' && o.material.map) print.push(o); });
  const { width, height } = print[0].geometry.parameters;
  const sides = new Map([...materials].map((m) => [m, m.side]));
  const at = new THREE.Vector3(), from = new THREE.Vector3(), front = new THREE.Vector3(), centre = print[0].getWorldPosition(new THREE.Vector3());
  const yaw = group.rotation.y;
  let through = 0, mirrored = 0, rays = 0;
  const bad = new Set();
  for (let deg = 0; deg < 360; deg += 5) for (const up of [0.1, 0.6]) {
    const a = yaw + THREE.MathUtils.degToRad(deg);
    from.set(centre.x + Math.sin(a) * 2, centre.y + up, centre.z + Math.cos(a) * 2);
    for (const u of [-0.4, -0.1, 0.2, 0.45]) for (const v of [-0.45, -0.15, 0.15, 0.45]) {
      print[0].localToWorld(at.set(u * width, v * height, -0.001));     // a point inside the card, just behind the printing
      ray.set(from, at.sub(from).normalize());
      const seen = ray.intersectObject(group, true)[0];
      for (const m of materials) m.side = THREE.DoubleSide;
      const solid = ray.intersectObject(group, true)[0];
      for (const [m, side] of sides) m.side = side;
      rays++;
      // the first surface there is must be the first one drawn
      if (solid && solid.object === print[0] && (!seen || seen.distance > solid.distance + 1e-5)) { through++; bad.add(deg); }
      if (seen && seen.object === print[0] && front.set(0, 0, 1).transformDirection(print[0].matrixWorld).dot(ray.ray.direction) > 0) mirrored++;
    }
  }
  check('the card shows from every side, with no writing on the back', print.length === 1 && !through && !mirrored, `${rays} lines of sight, ${through} go through the card${bad.size ? ` (at ${[...bad].join(', ')} degrees)` : ''}, ${mirrored} see the writing from behind`);
}
