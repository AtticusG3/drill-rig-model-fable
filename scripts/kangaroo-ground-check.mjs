// Kangaroo ground contact check: poses the running mob with the shipped poser and the same bone maths
// as the shader (SkinnedKind.writeRow, blended bones included), and measures every vertex of the near
// model against terrainHeight under it. Over a day from 10:00, sampled every quarter of a second, at
// rest meaning a second or more after it last changed what it was doing (the half-second blend out of
// a hop or a graze is a movement, not rest):
//  - at rest (sitting, lying, dozing, and on the way down or up) nothing goes more than 15 mm into
//    the ground, the feet or the body take the weight (within 15 mm of it), and the tail lies on it;
//  - lying, the belly and haunch are on the ground (within 15 mm) and the tail lies on it;
//  - in the heat of the day (10:00 to 14:00, the mob settled) at least four of the seven are lying;
//  - lying down and getting up never move any part more than 0.12 m in a tick (no snap);
//  - grazing, crawling, and every change of mode with the half second blend after it, never move
//    any part more than 0.12 m in a tick, measured in the animal's own frame (its travel and turn
//    taken out), every tick;
//  - each kangaroo has a contact shadow on the ground under it, in the wildlife's one blob shadow
//    mesh, that fades out at night.
//   node scripts/kangaroo-ground-check.mjs [--tree <folder>]
// --tree runs it on another copy of the code (to show it fails on the old upright resting mob).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
const tree = path.resolve(opt('--tree', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
const imp = (p) => import(path.join(tree, p));
await imp('scripts/lib/rig-scene.mjs');
const THREE = await import('three');
const { buildWildlife } = await imp('src/site/wildlife.js');
const { terrainHeight } = await imp('src/site/terrain.js');
const { sunDirection } = await imp('src/site/dayNight.js');
const N = await imp('src/site/animals/natives.js');

let failed = 0, count = 0;
const check = (name, ok, detail) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

const kind = N.buildKangaroos(1);
const sk = kind.skeleton;
const g = kind.meshes[0].geometry, P = g.attributes.position, B = g.attributes.aBone, BL = g.attributes.aBlend;
const part = new Array(P.count);
for (let i = 0; i < P.count; i++) {
  const b = sk.bones[BL && BL.getY(i) > 0.5 ? Math.round(BL.getX(i)) : Math.round(B.getX(i))].name;
  part[i] = /^foot/.test(b) ? 'feet' : /^tail/.test(b) ? 'tail' : /^(pelvis|chest|thigh)/.test(b) ? 'body' : 'other';
}
const root = new THREE.Matrix4();
const inv = new THREE.Matrix4(), lw = new THREE.Vector3();
const v = new Float32Array(P.count * 3);
// the drawn vertices in the kangaroo's own frame (its travel, turn, slope and size taken out), in
// metres of the animal's own body, so walking forward or turning round is not counted as movement
const lv = new Float32Array(P.count * 3);
function own(it) {
  inv.copy(root).invert();
  for (let i = 0; i < P.count; i++) {
    lw.set(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).applyMatrix4(inv).multiplyScalar(it.scale);
    lv[i * 3] = lw.x; lv[i * 3 + 1] = lw.y; lv[i * 3 + 2] = lw.z;
  }
  return lv;
}
function pose(it) {
  root.identity();
  kind.poser(it, it.pose, root);
  kind.writeRow(0, it.pose, root);
  const m = kind.data;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    let o = Math.round(B.getX(i)) * 12;
    let a0 = m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3], a1 = m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7], a2 = m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11];
    if (BL && BL.getY(i) > 0) {
      const w = BL.getY(i); o = Math.round(BL.getX(i)) * 12;
      a0 += (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3] - a0) * w;
      a1 += (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7] - a1) * w;
      a2 += (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11] - a2) * w;
    }
    v[i * 3] = a0; v[i * 3 + 1] = a1; v[i * 3 + 2] = a2;
  }
}
// the lowest point of each part of the posed animal above the ground under it. Kept apart from pose()
// because the ground height under every vertex is slow, and only the resting samples need it.
function lowest() {
  const lo = { feet: Infinity, tail: Infinity, body: Infinity, other: Infinity };
  for (let i = 0; i < P.count; i++) lo[part[i]] = Math.min(lo[part[i]], v[i * 3 + 1] - terrainHeight(v[i * 3], v[i * 3 + 2]));
  return lo;
}

const wl = buildWildlife(null);
const mob = wl.kangaroos;
for (const r of mob) r.pose = sk.pose();
const DT = 1 / 30, DAY = 600, START = 10;
const daylightAt = (h) => { const d = sunDirection(h, new THREE.Vector3()); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
const W = { sunk: { v: 0 }, weight: { v: 0 }, tail: { v: 0 }, flank: { v: 0 }, ltail: { v: 0 }, snap: { v: 0 }, feed: { v: 0 } };
const worse = (k, val, at) => { if (val > W[k].v) W[k] = { v: val, at }; };
let restN = 0, lyingN = 0, heatTicks = 0, heatLying = Infinity, sawLie = false, lieMoves = 0, feedMoves = 0, feedOver = 0;
const prev = new Map(), prevOwn = new Map();
const FEED = (m) => m === 'graze' || m === 'crawl';
const since = mob.map(() => 0), lastMode = mob.map((r) => r.mode);
for (let i = 0; i < DAY / DT; i++) {
  const t = i * DT, hour = (START + (t * 24) / DAY) % 24;
  wl.setDaylight(daylightAt(hour));
  wl.update(DT, t);
  if (hour > 10.4 && hour < 14) { heatTicks++; heatLying = Math.min(heatLying, mob.filter((r) => (r.lie || 0) >= 0.999).length); }
  const quarter = i % 8 === 0;
  mob.forEach((r, k) => {
    const was = lastMode[k];
    if (r.mode !== lastMode[k]) { lastMode[k] = r.mode; since[k] = 0; } else since[k] += DT;
    // grazing and crawling, and every change of mode with the half second blend after it: every
    // tick, the largest move of any vertex in the animal's own frame. Every animal is posed every
    // tick so the tick before a change is always there to compare with.
    pose(r);
    const o = own(r), p = prevOwn.get(k);
    const blending = since[k] < 1.1 && r.mode !== 'hop' && p && p.mode !== undefined;
    if (p && (FEED(r.mode) || r.mode !== was || blending)) {
      let mx = 0;
      for (let j = 0; j < P.count; j++) mx = Math.max(mx, Math.hypot(o[j * 3] - p.v[j * 3], o[j * 3 + 1] - p.v[j * 3 + 1], o[j * 3 + 2] - p.v[j * 3 + 2]));
      feedMoves++; if (mx > 0.12) feedOver++;
      worse('feed', mx, `${hour.toFixed(2)} h, kangaroo ${k}, ${was === r.mode ? r.mode : `${was} to ${r.mode}`}`);
    }
    if (p) p.v.set(o); else prevOwn.set(k, { v: o.slice() });
    prevOwn.get(k).mode = r.mode;
    const lie = r.lie || 0, moving = lie > 0.001 && lie < 0.999;
    if (moving) sawLie = true;
    if (r.mode !== 'rest' || (!quarter && !moving)) { prev.delete(k); return; }
    const at = `${hour.toFixed(2)} h, kangaroo ${k}, lie ${lie.toFixed(2)}`;
    if (moving) {
      const p = prev.get(k);
      if (p) { let mx = 0; for (let j = 0; j < P.count; j += 3) mx = Math.max(mx, Math.hypot(v[j * 3] - p[j * 3], v[j * 3 + 1] - p[j * 3 + 1], v[j * 3 + 2] - p[j * 3 + 2])); worse('snap', mx, at); lieMoves++; }
      prev.set(k, v.slice());
    } else prev.delete(k);
    if (!quarter || since[k] < 1) return;
    const lo = lowest(); // r was posed at the top of this tick
    restN++;
    worse('sunk', -Math.min(lo.feet, lo.tail, lo.body, lo.other), at);
    worse('weight', Math.min(lo.feet, lo.body), at);
    worse('tail', lo.tail, at);
    if (lie >= 0.999) { lyingN++; worse('flank', lo.body, at); worse('ltail', lo.tail, at); }
  });
}
const mm = (x) => `${(1000 * x).toFixed(0)} mm`;
check('resting kangaroos never go into the ground', restN > 0 && W.sunk.v <= 0.015, `deepest ${mm(W.sunk.v)} below the ground over ${restN} resting samples${W.sunk.at ? `, at ${W.sunk.at}` : ''}`);
check('resting kangaroos stand, sit or lie on the ground (feet or body within 15 mm)', restN > 0 && W.weight.v <= 0.015, `largest gap under the feet and body ${mm(W.weight.v)}${W.weight.at ? `, at ${W.weight.at}` : ''}`);
check('resting kangaroos have the tail on the ground', restN > 0 && W.tail.v <= 0.015, `largest gap under the tail ${mm(W.tail.v)}${W.tail.at ? `, at ${W.tail.at}` : ''}`);
check('lying kangaroos have the belly and haunch and the tail on the ground', lyingN > 0 && W.flank.v <= 0.015 && W.ltail.v <= 0.015,
  lyingN ? `largest gap under the body ${mm(W.flank.v)}, under the tail ${mm(W.ltail.v)}, over ${lyingN} lying samples` : 'no kangaroo ever lay down');
check('in the heat of the day most of the mob lie down', heatTicks > 0 && heatLying >= 4, `fewest lying between 10:24 and 14:00: ${Number.isFinite(heatLying) ? heatLying : 0} of ${mob.length}`);
check('lying down and getting up are smooth', sawLie && lieMoves > 0 && W.snap.v <= 0.12, sawLie ? `largest move of any part in one tick ${mm(W.snap.v)} over ${lieMoves} ticks${W.snap.at ? `, at ${W.snap.at}` : ''}` : 'never seen lying down or getting up');
check('grazing, crawling and changing from one to another are smooth (0.12 m a tick, in the animal\'s own frame)', feedMoves > 0 && W.feed.v <= 0.12,
  `largest move of any part in one tick ${mm(W.feed.v)}, ${feedOver} of ${feedMoves} ticks over 120 mm${W.feed.at ? `, at ${W.feed.at}` : ''}`);
// contact shadows: the blob instances under each kangaroo at 11:00 and at midnight
{
  const blobs = wl.group.children.filter((o) => o.isInstancedMesh && o.geometry.type === 'CircleGeometry');
  const M = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let under = 0, worst = 0;
  if (blobs.length === 1) {
    const b = blobs[0];
    for (const r of mob) {
      let best = Infinity;
      for (let i = 0; i < b.count; i++) {
        b.getMatrixAt(i, M); M.decompose(p, q, sc);
        if (sc.x < 0.05) continue;
        const d = Math.hypot(p.x - r.x, p.z - r.z), dy = Math.abs(p.y - terrainHeight(p.x, p.z));
        if (d < sc.z + 0.2 && dy < 0.1) best = Math.min(best, d);
      }
      if (Number.isFinite(best)) under++;
      worst = Math.max(worst, best);
    }
  }
  wl.setDaylight(daylightAt(11)); const day = blobs[0] ? blobs[0].material.opacity : 0;
  wl.setDaylight(daylightAt(0)); const night = blobs[0] ? blobs[0].material.opacity : 1;
  check('every kangaroo has a contact shadow under it that fades out at night', blobs.length === 1 && under === mob.length && day > 0.2 && night < 0.01,
    `${blobs.length} blob shadow mesh, ${under} of ${mob.length} kangaroos with a shadow on the ground under them, opacity ${day.toFixed(2)} at 11:00 and ${night.toFixed(2)} at midnight`);
}
console.log(`kangaroo ground: ${count - failed}/${count} passed`);
process.exit(failed ? 1 : 0);
