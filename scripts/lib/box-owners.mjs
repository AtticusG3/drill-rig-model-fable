// Owner of every box collectBoxes (src/validation.js) gives for the obstacle roots, for the stage 4
// startup check. Runs in the page: `ownedBoxes` walks rig.obstacleRoots in the same order as
// collectBoxes and returns, for each box, its six bounds and the names of its named ancestors (the
// owning object and its groups). A merged mesh (src/merge.js) gives one box per original part and
// sits under the owner it was merged in, so its parts get that owner's path.

/** In the page. Same traversal and box rule as collectBoxes, plus the owner path of each box. */
export function ownedBoxes() {
  const rig = window.rig, roots = rig.obstacleRoots, scene = rig.scene;
  const sample = roots[0];
  let Box3 = null, Matrix4 = null;
  sample.traverse((o) => { if (!Box3 && o.isMesh && o.geometry) { o.geometry.computeBoundingBox(); Box3 = o.geometry.boundingBox.constructor; Matrix4 = o.matrixWorld.constructor; } });
  const ib = new Box3(), im = new Matrix4();
  const flat = [], owners = [];
  const ownerOf = (o) => {
    const names = [];
    for (let p = o; p && p !== scene; p = p.parent) if (p.name && p.name !== 'MergedStatic') names.unshift(p.name);
    return names.join('/') || '-';
  };
  const push = (b, owner) => { flat.push(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z); owners.push(owner); };
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const owner = ownerOf(o);
      const parts = o.userData.mergedParts;
      if (parts) {
        for (let i = 0; i < parts.boxes.length; i++) {
          im.fromArray(parts.matrices, i * 16).premultiply(o.matrixWorld);
          push(ib.copy(parts.boxes[i]).applyMatrix4(im), owner);
        }
        return;
      }
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (!o.geometry.boundingBox || o.geometry.boundingBox.isEmpty()) return;
      if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, im);
          im.premultiply(o.matrixWorld);
          push(ib.copy(o.geometry.boundingBox).applyMatrix4(im), owner);
        }
      } else push(ib.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld), owner);
    });
  }
  return { boxes: flat, owners };
}
