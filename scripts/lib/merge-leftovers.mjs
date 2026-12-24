// Finds merged originals left behind (stage 4 mutation M18). mergeStatic (src/merge.js) bakes parts
// into MergedStatic meshes and records each part's geometry box and its transform relative to the
// owner in userData.mergedParts. The originals must then be gone from the scene. This walks every
// owner of a merged mesh and reports any other mesh under it, visible or not, whose geometry box and
// owner-relative transform match a recorded part: such a mesh is an original that was hidden or left
// in place instead of removed. Parts hidden on purpose (panel toggles, animation, trucks, wildlife)
// are never merged, so they are not recorded parts and cannot match.
//
// Self-contained so Playwright can run it in the page: page.evaluate(findMergedLeftovers, ...) works
// with the root passed in by the page (see scripts/stage4-check.mjs). It uses no imports; the matrix
// class comes from the scene itself.

/**
 * @param {object} root  scene or group to search
 * @returns {{ mergedMeshes: number, parts: number, meshes: number, hiddenMeshes: number,
 *             leftovers: number, hiddenLeftovers: number, examples: string[] }}
 */
export function findMergedLeftovers(root) {
  const M4 = root.matrixWorld.constructor;
  const TOL = 1e-3;
  root.updateMatrixWorld(true);
  const boxKey = (b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => v.toFixed(6)).join(',');
  const path = (o) => { const n = []; for (let p = o; p && p !== root; p = p.parent) n.push(p.name || p.type); return n.reverse().join('/'); };

  // owners and the parts recorded in their merged meshes, bucketed by geometry box
  const owners = new Map();
  let mergedMeshes = 0, parts = 0, meshes = 0, hiddenMeshes = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    let shown = true;
    for (let p = o; p; p = p.parent) if (!p.visible) { shown = false; break; }
    if (!shown) hiddenMeshes++;
    const mp = o.userData && o.userData.mergedParts;
    if (o.name !== 'MergedStatic' || !mp || !o.parent) return;
    mergedMeshes++;
    if (!owners.has(o.parent)) owners.set(o.parent, new Map());
    const buckets = owners.get(o.parent);
    mp.boxes.forEach((b, i) => {
      const k = boxKey(b);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(Array.from(mp.matrices.subarray ? mp.matrices.subarray(i * 16, i * 16 + 16) : mp.matrices.slice(i * 16, i * 16 + 16)));
      parts++;
    });
  });

  const inv = new M4(), rel = new M4(), inst = new M4();
  const same = (a, b) => { for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > TOL) return false; return true; };
  let leftovers = 0, hiddenLeftovers = 0;
  const examples = [];
  for (const [owner, buckets] of owners) {
    inv.copy(owner.matrixWorld).invert();
    owner.traverse((o) => {
      if (!o.isMesh || o.name === 'MergedStatic' || !o.geometry) return;
      const g = o.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const list = buckets.get(boxKey(g.boundingBox));
      if (!list) return;
      rel.multiplyMatrices(inv, o.matrixWorld);
      if (o.isInstancedMesh && o.count > 0) { o.getMatrixAt(0, inst); rel.multiply(inst); }
      if (!list.some((m) => same(m, rel.elements))) return;
      leftovers++;
      let shown = true;
      for (let p = o; p; p = p.parent) if (!p.visible) { shown = false; break; }
      if (!shown) hiddenLeftovers++;
      if (examples.length < 5) examples.push(`${path(o)}${shown ? '' : ' (hidden)'}`);
    });
  }
  return { mergedMeshes, parts, meshes, hiddenMeshes, leftovers, hiddenLeftovers, examples };
}
