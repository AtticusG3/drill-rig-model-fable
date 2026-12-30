// Emu check. The emus draw on a random stream of their own, so nothing the kangaroos do can move
// them: this runs a site day of the wildlife twice, once as it is and once from a copy of src/ with
// the kangaroos' random seeds changed, and the emus must take exactly the same path both times.
// Over three site days the emus must also stay on their line (x = -90, within 8 m), at least 25 m
// off the pad and 10 m off the road.
//   node scripts/emu-check.mjs [--tree <folder>]
// --tree runs it on another copy of the code (to show it fails where the emus shared the stream).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
const tree = path.resolve(opt('--tree', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
await import(path.join(tree, 'scripts/lib/rig-scene.mjs'));
const THREE = await import('three');

let failed = 0, count = 0;
const check = (name, ok, detail) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

async function run(src, days, watch) {
  const { buildWildlife } = await import(path.join(src, 'site/wildlife.js'));
  const { sunDirection } = await import(path.join(src, 'site/dayNight.js'));
  const daylightAt = (h) => { const d = sunDirection(h, new THREE.Vector3()); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
  const wl = buildWildlife(null);
  const h = crypto.createHash('sha256');
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  for (let i = 0; i < days * 600 * 30; i++) {
    wl.setDaylight(daylightAt((10 + i / 30 * 24 / 600) % 24));
    wl.update(1 / 30, i / 30);
    h.update(JSON.stringify(wl.emus.map((e) => [r4(e.x), r4(e.z), e.state])));
    if (watch && i % 15 === 0) watch(wl.emus);
  }
  return h.digest('hex').slice(0, 16);
}

// the same code with the kangaroos' seeds changed, in a temporary folder
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emu-check-'));
let changed = 0;
try {
  fs.cpSync(path.join(tree, 'src'), path.join(tmp, 'src'), { recursive: true });
  fs.symlinkSync(path.join(tree, 'node_modules'), path.join(tmp, 'node_modules'));
  const w = path.join(tmp, 'src/site/wildlife.js');
  let s = fs.readFileSync(w, 'utf8');
  for (const [a, b] of [['mulberry32(7171)', 'mulberry32(9191)'], ['mulberry32(7272)', 'mulberry32(9292)']]) if (s.includes(a)) { s = s.replace(a, b); changed++; }
  fs.writeFileSync(w, s);
  const { insidePad, nearRoad } = await import(path.join(tree, 'src/site/terrain.js'));
  let off = 0, pad = 0, road = 0, n = 0;
  const base = await run(path.join(tree, 'src'), 1, null);
  const other = await run(path.join(tmp, 'src'), 1, null);
  check('the emus do not move when the kangaroos\' random seeds change', changed > 0 && base === other, `${changed} kangaroo seed(s) changed; emu path hash ${base} as it is, ${other} with other kangaroo seeds`);
  await run(path.join(tree, 'src'), 3, (emus) => {
    for (const e of emus) { n++; off = Math.max(off, Math.abs(e.x + 90)); if (insidePad(e.x, e.z, 25)) pad++; if (nearRoad(e.x, e.z, 10)) road++; }
  });
  check('over three site days the emus keep to their line, clear of the pad and the road', n > 0 && off <= 8 && pad === 0 && road === 0, `${n} samples: furthest ${off.toFixed(1)} m off their line, ${pad} within 25 m of the pad, ${road} within 10 m of the road`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`emus: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
