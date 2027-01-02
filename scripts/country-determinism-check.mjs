// Country ground & plants determinism regression check:
//  - verifies narrow land queries (landWoodland, landGravel, landGravelFromWash, landMound,
//    landRock, landGrass, landGreen) and precomputed-info terrainHeight/landRelief match full
//    landInfo and two-argument terrainHeight/landRelief across diverse coordinates;
//  - verifies buildGround geometry buffers (position, color, uv, normal, index) match the
//    baseline snapshot bit-for-bit;
//  - verifies buildPlants counts, treeSpots, moundHeights, and every instanced mesh's count,
//    shadow flag, instanceMatrix, and instanceColor match the baseline snapshot bit-for-bit.
// Usage: node scripts/country-determinism-check.mjs
import { createHash } from 'node:crypto';
import * as THREE from 'three';

const grad = { addColorStop() {} };
const ctxStub = new Proxy({}, {
  get(t, k) {
    if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
    if (k === 'measureText') return () => ({ width: 10 });
    if (k in t) return t[k];
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
function makeEl(tag) {
  return {
    tagName: tag, style: {}, className: '', textContent: '', innerHTML: '', children: [], width: 0, height: 0,
    getContext() { return ctxStub; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    addEventListener() {}, setAttribute() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  };
}
globalThis.document = { createElement: makeEl, createElementNS: makeEl, getElementById: makeEl, body: makeEl('body'), createTextNode: (t) => ({ text: t }) };
globalThis.window = { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, addEventListener() {} };

const imp = (p) => import(new URL(p, import.meta.url));
const { terrainHeight } = await imp('../src/site/terrain.js');
const {
  landInfo, landRelief, landWoodland, landGravel, landGravelFromWash,
  landMound, landRock, landGrass, landGreen, creekZ,
} = await imp('../src/site/country/land.js');
const { buildGround } = await imp('../src/site/country/ground.js');
const { buildPlants } = await imp('../src/site/country/plants.js');

let failed = 0;
let checks = 0;
function check(name, ok, detail) {
  checks++;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

function hashTyped(arr) {
  const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  return createHash('sha256').update(buf).digest('hex');
}

// 1. Narrow land helpers & shared terrainHeight/landRelief equivalence across sample points
{
  const pts = [];
  for (let x = -900; x <= 900; x += 90) {
    for (let z = -900; z <= 900; z += 90) pts.push([x, z]);
    // sample directly along the creek centreline and banks
    const cz = creekZ(x);
    for (const dz of [-18, -8, -2, 0, 2, 8, 18]) pts.push([x, cz + dz]);
  }
  let diff = 0;
  for (const [x, z] of pts) {
    const full = landInfo(x, z);
    const hBase = terrainHeight(x, z);
    const hShared = terrainHeight(x, z, full);
    const rBase = landRelief(x, z);
    const rShared = landRelief(x, z, full);
    if (hBase !== hShared || rBase !== rShared) diff++;

    const w = landWoodland(x, z);
    if (w.off !== full.off || w.wash !== full.wash || w.scald !== full.scald ||
        w.creekBed !== full.creekBed || w.creekNear !== full.creekNear) diff++;
    if (landGravel(x, z, w.wash, w.scald) !== full.gravel) diff++;
    if (landGravelFromWash(x, z, w.wash) !== full.gravel) diff++;
    if (terrainHeight(x, z, w) !== hBase) diff++;

    const m = landMound(x, z);
    if (m.creekBed !== full.creekBed) diff++;
    if (m.creekBed <= 0.1 && (m.wash !== full.wash || terrainHeight(x, z, m) !== hBase)) diff++;

    const r = landRock(x, z);
    if (r.gravel !== full.gravel || r.wash !== full.wash || r.creekBed !== full.creekBed || terrainHeight(x, z, r) !== hBase) diff++;

    const g = landGrass(x, z);
    if (g.cover !== full.cover || g.creekBank !== full.creekBank || g.creekNear !== full.creekNear ||
        g.wash !== full.wash || landGreen(x, z, g.creekNear, g.wash) !== full.green || terrainHeight(x, z, g) !== hBase) diff++;
  }
  check('Narrow land helpers & shared terrainHeight equivalence', diff === 0, `${pts.length} sample points, ${diff} mismatches`);
}

// 2. buildGround baseline snapshot comparison
const BASELINE_GROUND = {
  vertexCount: 38809,
  indexCount: 230496,
  positionHash: '8b4d015b0d340144fd3a1a92cc7eca5fec432d54511d25772338321759b194fe',
  colorHash: '813f9a36602d4b978056ffd482f503b6f1c3970af5d5610e758a394243c9ec92',
  uvHash: '1a4a2b1e970bb9dc5161ee9df4d1f42d32b905681f45f1400a1341f12dce92eb',
  normalHash: '8208a0ef231cd6f24b941b64b1722a50acaa5d266b66c100103c59f7d435e725',
  indexHash: 'bea9c9b7066c6f7fed80b3624f7fb398743acba54f4efaeac88f109fe7581256',
};

{
  const ground = buildGround();
  const g = ground.geometry;
  const actual = {
    vertexCount: g.attributes.position.count,
    indexCount: g.index.count,
    positionHash: hashTyped(g.attributes.position.array),
    colorHash: hashTyped(g.attributes.color.array),
    uvHash: hashTyped(g.attributes.uv.array),
    normalHash: hashTyped(g.attributes.normal.array),
    indexHash: hashTyped(g.index.array),
  };
  const bad = Object.keys(BASELINE_GROUND).filter((k) => actual[k] !== BASELINE_GROUND[k]);
  check('buildGround geometry buffers match baseline snapshot', bad.length === 0,
    bad.length ? `mismatched: ${bad.join(', ')}` : `${actual.vertexCount} vertices, ${actual.indexCount} indices`);
}

// 3. buildPlants baseline snapshot comparison
const BASELINE_PLANTS = {
  counts: {
    ironbark: 250, poplarBox: 205, creekGum: 242, bottleTree: 9, deadTree: 100,
    sapling: 903, wattle: 159, pear: 101, mound: 1090, rock: 339, branch: 333, grass: 8000,
  },
  treeSpotsCount: 755,
  treeSpotsHash: 'e6b7b7e11858c85c915c349e6bf6d23516faf4c7bee1dcd0a99ad644c21dbb6b',
  moundHeightsCount: 1100,
  moundHeightsHash: '1ba560027b9355c8b5649f4b1323ffb3b5e8655adb4f9b1a7b3205b94e868255',
  meshes: [
    ['Tree_ironbarkNear0', 4, true, '11071a7da3596ed8eeec396442389017b573f35ed20a65c2db3d00d6ca551e2a', '4f2bac787e1a70e439c41ddbc3dc94c20c1ed566e1b279e861b8a330e4f09c3a'],
    ['Tree_ironbarkNear1', 3, true, 'eeea69903b712f2abaff281893dbf7b2cf238c5ac0e29d260aac23e68513430c', '54956b025dd5e858082e6c70cda3a98444b7b89981c6fbbe9f60081eba71e2e8'],
    ['Tree_ironbarkFar0', 123, false, 'd2db860f2c1b658c125127707a7db262b0692edc9a84c02b6b7a485bc77c93f0', 'fc49806666ae53f43a3adb61e96128399a8dc4d5c967f6d8503bee5aebe3e0ad'],
    ['Tree_ironbarkFar1', 120, false, '7f76ed42f5d978a7df58b0318869e4da985c04b1108ef6e373095f1ba52ba03e', 'a46b62a57b98ebd793965bf320001a7a924d64f05e7e1be65c134dfc95b623f3'],
    ['Tree_poplarBoxNear0', 3, true, '31795b2b7325ee480cb7ae38fa4167a54b61a172b709d721fdc04b5352196fb0', '091be127362f0268ef4be821c1a8d3ae1defa3c4c800e8ea1647b4007a9a6de2'],
    ['Tree_poplarBoxFar0', 202, false, '58cd8d94feb6bacea5c13aa3594529e217e7fdd82fbbcf75c39d7ef4a563304e', 'd50cb64219e34b15ec4427e15c75b0c977c4c8efe6fff2c2fba198d167803530'],
    ['Tree_creekGumFar0', 134, false, 'ca8b5c0acea699d556e377d432054509672737a36be7a59b049cea3e11c0e875', '8e5c2c5739bc7c6870d11083ca3569d0f9142ea15fd6675fd70512db647ccbda'],
    ['Tree_creekGumFar1', 108, false, 'c59b1584f2d6839cee3af1c11697e8d1ed10f224e097de2cd2bf866b50a55a7f', '0ab5b1fb0c9a28766776d42d834109462a9de7be948d58e3d6f62609cb51f1a1'],
    ['Tree_bottleTreeFar0', 9, false, '719925d723ae8bd6367690c777c342ff1dc77c8a043957ab8426a10dd0e5c057', 'edd32fec93dde9c2aa529dc3d9781b7d7de722635839caa297ceddb89f75d027'],
    ['Tree_deadTreeNear1', 1, true, 'e9bf54dede60089e7999658c7e0dd9d7e35efae0281133696d76b33a61d26272', 'a046836557f1f2d5b55f9a358406b2b94da41a45c4403b4ba1b637201e220a75'],
    ['Tree_deadTreeFar0', 49, false, 'ececedd354b8ad6881a6605faefaab6947eb9fc02432a35fb8191b31daf5efe1', 'e5530fe65407b736c17158c3646c07309b76fbfc70e630163917dac163b89e40'],
    ['Tree_deadTreeFar1', 50, false, '512bfee1c1ffd0efe43812d23f1efa33df5b473a36eeaa007a975412be272fcb', 'b72f31571eca04dfd85238a9d30eef645d8ecb1db2e4aa591b6dc103dbe8c7b5'],
    ['Shrub_saplingNear0', 16, true, '9da97ba55e58b5c5d9fc6906ca61642e5fc7e39689fd3134e92c6e5a231afcf3', '01850d95f6b633eee679fb2d27db5d0e9f3e9ba110c3e6ba51f197ce0b0c429e'],
    ['Shrub_saplingNear1', 15, true, 'f83be809ef76763f89d37e76f7c21d1581d5220697e2dc945bf0cceb8170713b', '911e65b1033f0acf15ed2cbef7acdd3f61ebc7711be43685fd81e1885c8198cb'],
    ['Shrub_saplingFar0', 445, false, '1577e03adeebf3d5b17c16e360e03898ddc44b4775f126c361aee7f62b01ebdc', '6a75eb2374b9cb77f3a65370cba12d7b57d296718c0e5036af064d33788d46c0'],
    ['Shrub_saplingFar1', 427, false, '8e79c446608a11a98a5a97e57a2742b57bc25201095fd20446b7fc0f261d450e', 'ca9e0e3938b83f3af2222021edd8c89bd731eab9012301ccec70122dc60da770'],
    ['Shrub_wattleNear0', 9, true, '67c5c02e8255ff7f202017fcc7526ac091b4a1bbf5988b7ae1082f342f445392', '54cf7a795b5af512ec0cb6aad2cc50c02f57b0c0bf64b4886cb94547bb92cdd7'],
    ['Shrub_wattleFar0', 150, false, 'a7b82b5e32257129a933c21b5bdfb1a64fa961e439705f06be5b4acb5f66834c', '1ed76686cc7b2ef2f7c45c991cc4bd876fc42a08a7c969f2f4439904b86b07c2'],
    ['Shrub_pearNear0', 8, true, '57e08140e3929b4358afe5b47fa9b22cfe2e5e7dfba2c32ba264be595d3b55ba', 'eba86193eb43820b273229becc15fd6796f5c5c33fd1e83b17a93cce96ec8d62'],
    ['Shrub_pearFar0', 93, false, 'a1d0eb3619c0c534f846345cabbd7c5d2576825d983ec104ad0a07db3550a868', '22fede102f2f9716d7c9c2a795f9fecc8fbb72d1fd75b912cc9e43cf9c4e0cc7'],
    ['TermiteMoundNear0', 26, true, '7482c95cff129fabc14f247f0b9f08359dc0469f39dad162674b9c230f797b7f', '895d0b81bca41667a61635bfd2a48d74c6a2195c2c25b71bc50196e7e4eed939'],
    ['TermiteMoundNear1', 40, true, 'ecbdebd88db50991a91ac7f7b279398e53ffca47c2eeb78c39d188cf3f10fa70', '1f9354ecd6b5acf5fb0a51bc353d984379ce4ed7d6596213abe84450e258ffa8'],
    ['TermiteMoundNear2', 158, true, 'ee115d6ed2b401114ed79bbb15a922fee68fda6fd9c5e9e3515461ae5b2347c9', '91d0ba4ddcaa740bf38608d82e3e229701fd888280fa6dcb65544c7b7889184b'],
    ['TermiteMoundNear3', 187, true, '825d9e1348601ccddc7c1acb86b928113821992f4f16b1e4ebe6bfb21ec95ad1', 'd6a29672c9e827671810c82f2e06b5631b13efc83d223246026c7492297ba7fe'],
    ['TermiteMoundFar2', 341, false, '6c396993cbb06a07d19ee40aead6b3ac1179fd99192dfda29854d8ece57cff3d', 'e045145dd5998a8fa5bb71b49c0c74ab108d0a3d2847e097c9f4f78b3e912b7d'],
    ['TermiteMoundFar3', 338, false, '6851c8c425dc7f40b550fd0fa80ed6fe2caea5f6e38e327687505642260cbc2f', '6e4ea59fde26f6a2743e2a4a64ba2102c609041c34c6edfa5d0162cf284dcd0f'],
    ['RockNear0', 96, true, 'f222a1faab0dc1186fa29c41c4c6f5875253d30903005e71903e4ce6bd30132d', '9478bd78bd84678c7090fc705d9f8b45e652cd079528f686c3d274caf9382b74'],
    ['RockFar0', 243, false, 'daa206e5cd6763842266587be5817a28d7ee8886dfc5a7228e35f2379dc74b1a', '1999b494c36a5a7c6c7c2abda366226d49f1b0ce3f11afa6d1c7556b8f4a130d'],
    ['FallenBranchNear0', 5, true, '14dd6f83f929de9e9faacc3d666b5fc43e8d4e26c3c8a25cd460323ce3014ecf', 'c06312f3dca502a5857f1e8be2057fb9aae07dbec01bf45d0a0f3fd717f30681'],
    ['FallenBranchFar0', 328, false, 'e9b8a0dfada9b9f3b7560cd33cf6e02189d0ac5095a32fdd915c2e9d1a4f4cb1', '657391ddfd32fd0517d8c7bda0b11fc51cb45e601ae07b6adcc9f909b5a7e025'],
    ['GrassNear', 2803, false, '5b9f69c2707951e466bb9296865060e4ca3ec70b942514f5a87ff9ac762a0425', '64757edc109e870fda8115d8759f797c899971efb0e01f38c9970c1a80cd372b'],
    ['GrassFar', 5197, false, '10b499cc650a1b73fdee79bf3af475e4464321b20d5c911dfd6a90a2907050d5', 'b870540f8972a2d30bc985611e15745d5d246d931bda54aed5256bec44b1f0b2'],
  ],
};

{
  const plants = buildPlants({ nearMargin: 60, grassMaterial: new THREE.MeshStandardMaterial(), grassGeometry: new THREE.BufferGeometry() });
  const countsOk = JSON.stringify(plants.counts) === JSON.stringify(BASELINE_PLANTS.counts);
  check('buildPlants instance counts match baseline', countsOk, JSON.stringify(plants.counts));

  const treeSpotsHash = createHash('sha256').update(JSON.stringify(plants.treeSpots)).digest('hex');
  const moundHeightsHash = createHash('sha256').update(JSON.stringify(plants.moundHeights)).digest('hex');
  check('buildPlants treeSpots & moundHeights match baseline',
    plants.treeSpots.length === BASELINE_PLANTS.treeSpotsCount &&
    treeSpotsHash === BASELINE_PLANTS.treeSpotsHash &&
    plants.moundHeights.length === BASELINE_PLANTS.moundHeightsCount &&
    moundHeightsHash === BASELINE_PLANTS.moundHeightsHash,
    `${plants.treeSpots.length} treeSpots, ${plants.moundHeights.length} moundHeights`);

  const badMeshes = [];
  if (plants.meshes.length !== BASELINE_PLANTS.meshes.length) {
    badMeshes.push(`length ${plants.meshes.length} !== ${BASELINE_PLANTS.meshes.length}`);
  } else {
    for (let i = 0; i < plants.meshes.length; i++) {
      const m = plants.meshes[i];
      const [name, count, castShadow, matHash, colHash] = BASELINE_PLANTS.meshes[i];
      const actualMat = hashTyped(m.instanceMatrix.array.subarray(0, m.count * 16));
      const actualCol = m.instanceColor ? hashTyped(m.instanceColor.array.subarray(0, m.count * 3)) : null;
      if (m.name !== name || m.count !== count || m.castShadow !== castShadow || actualMat !== matHash || actualCol !== colHash) {
        badMeshes.push(m.name);
      }
    }
  }
  check('buildPlants instanced mesh matrices & colors match baseline', badMeshes.length === 0,
    badMeshes.length ? `mismatched: ${badMeshes.join(', ')}` : `${plants.meshes.length} meshes verified`);
}

if (failed > 0) {
  console.error(`\n${failed} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`\nAll ${checks} country determinism checks passed.`);
