// Kangaroo check: runs the wildlife alone in Node for a site day from two start hours and checks
// that no two kangaroos come closer than a body length suited to the pair (half the sum of their
// nose to tail lengths), whether resting, feeding or hopping, and that they never jump or slide
// sideways while kept apart. Also checks they keep out of the creek, off the pad and off the road.
//   node scripts/kangaroo-check.mjs [--tree <folder>]
// --tree runs the same check on another copy of the code (to show it fails on the old mob).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
const tree = path.resolve(opt('--tree', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
const imp = (p) => import(path.join(tree, p));
await imp('scripts/lib/rig-scene.mjs');                 // DOM stubs only
const THREE = await import('three');
const { buildWildlife } = await imp('src/site/wildlife.js');
const { sunDirection } = await imp('src/site/dayNight.js');
const { creekOffset, creekSection } = await imp('src/site/country/land.js');
const { insidePad, nearRoad } = await imp('src/site/terrain.js');

let failed = 0, count = 0;
const check = (name, ok, detail) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

const LENGTH = 1.75;                                    // nose to tail tip at scale 1 (natives.js)
const gapOf = (a, b) => 0.5 * LENGTH * (a.scale + b.scale);
const DT = 1 / 30, DAY = 600;
const daylightAt = (h) => { const d = sunDirection(h, new THREE.Vector3()); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
const kindOf = (a) => (a.mode === 'hop' ? 'hopping' : a.mode === 'graze' || a.mode === 'crawl' ? 'feeding' : 'resting');

for (const start of [10, 17]) {
  const wl = buildWildlife(null);
  const mob = wl.kangaroos;
  const worst = {};
  for (const k of ['resting', 'feeding', 'hopping']) worst[k] = { ratio: Infinity, d: Infinity, g: 0, at: null, n: 0 };
  let jump = 0, slip = 0, spin = 0, creek = 0, pad = 0, minCreek = Infinity;
  const prev = mob.map((a) => [a.x, a.z, a.heading]);
  for (let i = 0; i < DAY / DT; i++) {
    const t = i * DT, hour = (start + (t * 24) / DAY) % 24;
    wl.setDaylight(daylightAt(hour));
    wl.update(DT, t);
    mob.forEach((a, k) => {
      const [x, z, h] = prev[k];
      const dx = a.x - x, dz = a.z - z;
      jump = Math.max(jump, Math.hypot(dx, dz) / DT);
      slip = Math.max(slip, Math.abs(dx * Math.cos(a.heading) - dz * Math.sin(a.heading)) / DT);
      spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(a.heading - h), Math.cos(a.heading - h))) / DT);
      prev[k] = [a.x, a.z, a.heading];
      const off = Math.abs(creekOffset(a.x, a.z));
      minCreek = Math.min(minCreek, off);
      if (off < creekSection(a.x).top + 2) creek++;
      if (insidePad(a.x, a.z, 25) || nearRoad(a.x, a.z, 10)) pad++;
    });
    for (let a = 0; a < mob.length; a++) for (let b = a + 1; b < mob.length; b++) {
      const A = mob[a], B = mob[b];
      const ka = kindOf(A), kb = kindOf(B);
      const k = ka === 'hopping' || kb === 'hopping' ? 'hopping' : ka === 'feeding' || kb === 'feeding' ? 'feeding' : 'resting';
      const d = Math.hypot(A.x - B.x, A.z - B.z), g = gapOf(A, B), w = worst[k];
      w.n++;
      if (d / g < w.ratio) Object.assign(w, { ratio: d / g, d, g, at: `${hour.toFixed(2)} h, kangaroos ${a} and ${b} (${A.mode}, ${B.mode})` });
    }
  }
  for (const [k, w] of Object.entries(worst)) {
    check(`from ${start}:00, no two kangaroos closer than a body length while ${k}`, w.n > 0 && w.ratio >= 1,
      w.n ? `closest ${w.d.toFixed(2)} m against ${w.g.toFixed(2)} m for that pair (${(100 * w.ratio).toFixed(0)}%), at ${w.at}; ${w.n} pair samples` : 'never seen');
  }
  // the fastest a kangaroo hops is 6.5 m/s at scale 1.12 plus 1: anything over 9 m/s in one tick is a jump
  check(`from ${start}:00, kept apart without jumps or sliding`, jump < 9 && slip < 1e-6 && spin <= 2.0001,
    `fastest move ${jump.toFixed(2)} m/s, sideways ${slip.toFixed(4)} m/s, fastest turn ${spin.toFixed(2)} rad/s`);
  check(`from ${start}:00, out of the creek and off the pad and road`, creek === 0 && pad === 0,
    `closest to the creek centreline ${minCreek.toFixed(1)} m; ${creek} samples near the creek banks, ${pad} within 25 m of the pad or 10 m of the road`);
}

console.log(`kangaroo: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
