// Emu check. The emus draw on a random stream of their own, so nothing the kangaroos do can move
// them: this runs a site day of the wildlife twice, once as it is and once from a copy of src/ with
// the kangaroos' random seeds changed, and the emus must take exactly the same path both times.
// Over three site days the emus must also stay on their line (x = -90, within 8 m), at least 25 m
// off the pad and 10 m off the road.
// They must also keep out of each other: over three site days from each of two start hours, every
// tick, each emu's body is taken as drawn (natives.js emuGeometry: the feather body is 1.24 m long
// and 0.54 m wide at scale 1, centred 0.12 m behind the legs), as a capsule along its heading,
// sized by its scale. No two bodies may come within 0.1 m of each other, and no emu may be held up
// waiting for another for more than 4 s at a time.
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

async function run(src, days, watch, start = 10, every = 15, { hash = true, hashTicks = Infinity, wildlifeOpts } = {}) {
  const { buildWildlife } = await import(path.join(src, 'site/wildlife.js'));
  const { sunDirection } = await import(path.join(src, 'site/dayNight.js'));
  const _d = new THREE.Vector3();
  const daylightAt = (h) => { const d = sunDirection(h, _d); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
  const wl = wildlifeOpts ? buildWildlife(null, wildlifeOpts) : buildWildlife(null);
  const h = hash ? crypto.createHash('sha256') : null;
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const total = days * 600 * 30;
  for (let i = 0; i < total; i++) {
    const hour = (start + i / 30 * 24 / 600) % 24;
    wl.setDaylight(daylightAt(hour));
    wl.update(1 / 30, i / 30);
    if (h && i < hashTicks) h.update(JSON.stringify(wl.emus.map((e) => [r4(e.x), r4(e.z), e.state])));
    if (watch && i % every === 0) watch(wl.emus, hour);
  }
  return h ? h.digest('hex').slice(0, 16) : null;
}

// the drawn body of an emu as a capsule on the ground: a segment along its heading and a radius
const BODY = { length: 1.24, width: 0.54, back: 0.12 };
function fillCapsule(e, out) {
  const s = e.scale, r = 0.5 * BODY.width * s, half = 0.5 * BODY.length * s - r;
  const fx = Math.sin(e.heading), fz = Math.cos(e.heading);
  const cx = e.x - fx * BODY.back * s, cz = e.z - fz * BODY.back * s;
  out.ax = cx - fx * half; out.az = cz - fz * half;
  out.bx = cx + fx * half; out.bz = cz + fz * half;
  out.r = r;
}
function segDist(p, q) {
  // closest distance between segments p (a to b) and q (a to b) in the ground plane
  const ux = p.bx - p.ax, uz = p.bz - p.az, vx = q.bx - q.ax, vz = q.bz - q.az, wx = p.ax - q.ax, wz = p.az - q.az;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz, d = ux * wx + uz * wz, e = vx * wx + vz * wz;
  const D = a * c - b * b;
  let s = D > 1e-9 ? Math.min(1, Math.max(0, (b * e - c * d) / D)) : 0;
  let t = c > 1e-9 ? (b * s + e) / c : 0;
  if (t < 0) { t = 0; s = a > 1e-9 ? Math.min(1, Math.max(0, -d / a)) : 0; } else if (t > 1) { t = 1; s = a > 1e-9 ? Math.min(1, Math.max(0, (b - d) / a)) : 0; }
  return Math.hypot(wx + s * ux - t * vx, wz + s * uz - t * vz);
}

// the same code with the kangaroos' seeds changed (using the optional seed override seam when present,
// or falling back to a temporary copy for older --tree checkouts)
const wPath = path.join(tree, 'src/site/wildlife.js');
const wSrc = fs.readFileSync(wPath, 'utf8');
const hasSeam = wSrc.includes('nativesSeed') && wSrc.includes('rooSeed');
const tmp = hasSeam ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'emu-check-'));
let changed = 0;
try {
  let otherSrc = path.join(tree, 'src');
  let otherOpts;
  if (hasSeam) {
    changed = 2;
    otherOpts = { nativesSeed: 9191, rooSeed: 9292 };
  } else {
    fs.cpSync(path.join(tree, 'src'), path.join(tmp, 'src'), { recursive: true });
    fs.symlinkSync(path.join(tree, 'node_modules'), path.join(tmp, 'node_modules'));
    const w = path.join(tmp, 'src/site/wildlife.js');
    let s = wSrc;
    for (const [a, b] of [['mulberry32(7171)', 'mulberry32(9191)'], ['mulberry32(7272)', 'mulberry32(9292)']]) if (s.includes(a)) { s = s.replace(a, b); changed++; }
    fs.writeFileSync(w, s);
    otherSrc = path.join(tmp, 'src');
  }
  const { insidePad, nearRoad } = await import(path.join(tree, 'src/site/terrain.js'));
  let off = 0, pad = 0, road = 0, n = 0;
  const other = await run(otherSrc, 1, null, 10, 15, { hash: true, wildlifeOpts: otherOpts });
  // three site days from each of two start hours, every tick: the line, the pad and road, and the
  // emus' bodies against each other. The first site day from 10:00 also produces the baseline hash.
  const space = { gap: Infinity, centre: Infinity, at: '', touches: 0, hold: 0, holdAt: '', ticks: 0 };
  let base = null;
  const caps = [];
  for (const start of [10, 22]) {
    const held = [];
    let inTouchMask = 0;
    const h = await run(path.join(tree, 'src'), 3, (emus, hour) => {
      space.ticks++;
      const m = emus.length;
      while (caps.length < m) caps.push({ ax: 0, az: 0, bx: 0, bz: 0, r: 0 });
      for (let i = 0; i < m; i++) {
        const e = emus[i];
        n++;
        const dOff = Math.abs(e.x + 90);
        if (dOff > off) off = dOff;
        if (insidePad(e.x, e.z, 25)) pad++;
        if (nearRoad(e.x, e.z, 10)) road++;
        fillCapsule(e, caps[i]);
        held[i] = (e.held || 0) > 0 ? (held[i] || 0) + 1 / 30 : 0;
        if (held[i] > space.hold) { space.hold = held[i]; space.holdAt = `from ${start}:00, ${hour.toFixed(2)} h, emu ${i}`; }
      }
      let nowMask = 0;
      let bit = 1;
      for (let i = 0; i < m; i++) {
        const ei = emus[i], ci = caps[i];
        for (let j = i + 1; j < m; j++, bit <<= 1) {
          const ej = emus[j], cj = caps[j];
          const g = segDist(ci, cj) - ci.r - cj.r;
          if (g < space.gap) {
            space.gap = g;
            space.centre = Math.hypot(ei.x - ej.x, ei.z - ej.z);
            space.at = `from ${start}:00, ${hour.toFixed(2)} h, emus ${i} and ${j} (${ei.state}, ${ej.state})`;
          }
          if (g < 0.1) { nowMask |= bit; if (!(inTouchMask & bit)) space.touches++; }
        }
      }
      inTouchMask = nowMask;
    }, start, 1, { hash: start === 10, hashTicks: 600 * 30 });
    if (start === 10) base = h;
  }
  check('the emus do not move when the kangaroos\' random seeds change', changed > 0 && base === other, `${changed} kangaroo seed(s) changed; emu path hash ${base} as it is, ${other} with other kangaroo seeds`);
  check('over three site days the emus keep to their line, clear of the pad and the road', n > 0 && off <= 8 && pad === 0 && road === 0, `${n} samples: furthest ${off.toFixed(1)} m off their line, ${pad} within 25 m of the pad, ${road} within 10 m of the road`);
  check('the emus never walk into each other (drawn bodies at least 0.1 m apart, every tick, three site days from 10:00 and from 22:00)', space.ticks > 0 && space.gap >= 0.1,
    `${space.ticks} ticks: closest bodies ${space.gap.toFixed(2)} m apart (centres ${space.centre.toFixed(2)} m) at ${space.at}; ${space.touches} times closer than 0.1 m`);
  check('no emu is held up behind another for more than 4 s', space.hold <= 4, `longest hold ${space.hold.toFixed(1)} s${space.holdAt ? ` at ${space.holdAt}` : ''}`);
} finally {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`emus: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
