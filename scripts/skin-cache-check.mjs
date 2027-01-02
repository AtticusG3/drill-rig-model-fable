// Regression check for SkinnedKind row caching in src/site/animals/skin.js:
// verifies that unchanged rows skip writeRow() and texture uploads, while pose changes,
// root transform changes, colour mutations, LOD/order shifts, and direct writeRow() calls
// properly invalidate and update the bone texture.
import './lib/rig-scene.mjs';
import * as THREE from 'three';
import { Skeleton, SkinnedKind, PartSet, blob, setCoat, resetPose, VIEW } from '../src/site/animals/skin.js';

let failed = 0, count = 0;
const check = (name, ok, detail) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

const sk = new Skeleton([
  { name: 'root', parent: null, pivot: [0, 0.5, 0] },
  { name: 'head', parent: 'root', pivot: [0, 1.0, 0.2] },
]);
const makeGeom = () => new PartSet().add(blob([0, 0.5, 0], [0.2, 0.2, 0.2], 6, 4), 0).build();

const kind = new SkinnedKind({
  name: 'TestKind',
  skeleton: sk,
  near: makeGeom(),
  far: makeGeom(),
  rows: 4,
  nearDistance: 50,
  poser(it, pose, root) {
    resetPose(pose);
    pose.head.ry = it.yaw || 0;
    root.makeTranslation(it.px, it.py, it.pz);
  },
});

let writeCalls = 0;
const origWriteRow = kind.writeRow.bind(kind);
kind.writeRow = function wrappedWriteRow(row, pose, root) {
  writeCalls++;
  return origWriteRow(row, pose, root);
};

const a = kind.add({ px: 10, py: 0, pz: 0, yaw: 0, colours: setCoat(null, 0xaa5533, 0x222222) });
const b = kind.add({ px: 100, py: 0, pz: 0, yaw: 0, colours: setCoat(null, 0x3355aa, 0xdddddd) });
VIEW.camera.set(0, 0, 0);

// 1. First ensure() writes both rows and uploads texture
let v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('initial ensure writes all visible rows and uploads texture', writeCalls === 2 && kind.texture.version === v0 + 1,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 2. Second ensure() with identical state skips writeRow and texture upload
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('unchanged animals skip writeRow and texture upload', writeCalls === 0 && kind.texture.version === v0,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 3. Changing one animal's pose rewrites only that row and uploads texture
a.yaw = 0.4;
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('single pose change rewrites only the changed row', writeCalls === 1 && kind.texture.version === v0 + 1,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 4. Changing one animal's root position rewrites only that row
b.px = 105;
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('single root transform change rewrites only the changed row', writeCalls === 1 && kind.texture.version === v0 + 1,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 5. Mutating colours buffer uploads texture without rebuilding bone matrices
setCoat(a.colours, 0x11aa44, 0xffffff);
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
const colOff = kind.colBase * 4;
const colourWritten = Math.abs(kind.data[colOff] - a.colours[0]) < 1e-6 && Math.abs(kind.data[colOff + 1] - a.colours[1]) < 1e-6;
check('colour buffer change updates texture data without calling writeRow', writeCalls === 0 && kind.texture.version === v0 + 1 && colourWritten,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}, colourWritten=${colourWritten}`);

// 6. Camera move swapping near/far order shifts rows and rewrites both
VIEW.camera.set(105, 0, 0);
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('LOD camera move shifting row order rewrites shifted rows', kind.order[0] === b && kind.order[1] === a && writeCalls === 2 && kind.texture.version === v0 + 1,
  `order=[${kind.order[0] === b ? 'b' : 'a'}, ${kind.order[1] === a ? 'a' : 'b'}], writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 7. Direct writeRow() call invalidates that row's cache so next ensure() rewrites it
const directRoot = new THREE.Matrix4().makeTranslation(999, 0, 0);
kind.writeRow(0, b.pose, directRoot);
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('direct writeRow call invalidates row cache for subsequent ensure', writeCalls === 1 && kind.texture.version === v0 + 1,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

// 8. Hiding all items skips texture upload
a.hidden = true;
b.hidden = true;
v0 = kind.texture.version;
writeCalls = 0;
kind.prepare();
kind.ensure();
check('empty visible order skips writeRow and texture upload', writeCalls === 0 && kind.texture.version === v0,
  `writeRow calls=${writeCalls}, version delta=${kind.texture.version - v0}`);

console.log(`skin cache: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
