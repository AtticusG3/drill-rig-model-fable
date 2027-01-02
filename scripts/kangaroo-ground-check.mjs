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
const nVerts = P.count;
const pArr = new Float32Array(nVerts * 3);
const bOff = new Int32Array(nVerts);
const blOff = new Int32Array(nVerts);
const blW = new Float32Array(nVerts);
const part = new Array(nVerts);
for (let i = 0; i < nVerts; i++) {
  pArr[i * 3] = P.getX(i); pArr[i * 3 + 1] = P.getY(i); pArr[i * 3 + 2] = P.getZ(i);
  const bx = Math.round(B.getX(i));
  bOff[i] = bx * 12;
  const w = BL ? BL.getY(i) : 0;
  blW[i] = w;
  const blx = BL ? Math.round(BL.getX(i)) : bx;
  blOff[i] = blx * 12;
  const b = sk.bones[w > 0.5 ? blx : bx].name;
  part[i] = /^foot/.test(b) ? 'feet' : /^tail/.test(b) ? 'tail' : /^(pelvis|chest|thigh)/.test(b) ? 'body' : 'other';
}
const root = new THREE.Matrix4();
const inv = new THREE.Matrix4();
const v = new Float32Array(nVerts * 3);
// the drawn vertices in the kangaroo's own frame (its travel, turn, slope and size taken out), in
// metres of the animal's own body, so walking forward or turning round is not counted as movement
const lv = new Float32Array(nVerts * 3);
function own(it, out = lv) {
  inv.copy(root).invert();
  const e = inv.elements, sc = it.scale;
  const m0 = e[0] * sc, m1 = e[4] * sc, m2 = e[8] * sc, m3 = e[12] * sc;
  const m4 = e[1] * sc, m5 = e[5] * sc, m6 = e[9] * sc, m7 = e[13] * sc;
  const m8 = e[2] * sc, m9 = e[6] * sc, m10 = e[10] * sc, m11 = e[14] * sc;
  for (let i = 0; i < nVerts; i++) {
    const j = i * 3;
    const x = v[j], y = v[j + 1], z = v[j + 2];
    out[j] = m0 * x + m1 * y + m2 * z + m3;
    out[j + 1] = m4 * x + m5 * y + m6 * z + m7;
    out[j + 2] = m8 * x + m9 * y + m10 * z + m11;
  }
  return out;
}
function pose(it) {
  root.identity();
  kind.poser(it, it.pose, root);
  kind.writeRow(0, it.pose, root);
  const m = kind.data;
  for (let i = 0; i < nVerts; i++) {
    const j = i * 3;
    const x = pArr[j], y = pArr[j + 1], z = pArr[j + 2];
    let o = bOff[i];
    let a0 = m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3];
    let a1 = m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7];
    let a2 = m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11];
    const w = blW[i];
    if (w > 0) {
      o = blOff[i];
      a0 += (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3] - a0) * w;
      a1 += (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7] - a1) * w;
      a2 += (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11] - a2) * w;
    }
    v[j] = a0; v[j + 1] = a1; v[j + 2] = a2;
  }
}
// the lowest point of each part of the posed animal above the ground under it. Kept apart from pose()
// because the ground height under every vertex is slow, and only the resting samples need it.
function lowest() {
  const lo = { feet: Infinity, tail: Infinity, body: Infinity, other: Infinity };
  for (let i = 0; i < nVerts; i++) lo[part[i]] = Math.min(lo[part[i]], v[i * 3 + 1] - terrainHeight(v[i * 3], v[i * 3 + 2]));
  return lo;
}

const wl = buildWildlife(null);
const mob = wl.kangaroos;
for (const r of mob) r.pose = sk.pose();
const DT = 1 / 30, DAY = 600, START = 10;
const _sun = new THREE.Vector3();
const daylightAt = (h) => { const d = sunDirection(h, _sun); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
const W = { sunk: { v: 0 }, weight: { v: 0 }, tail: { v: 0 }, flank: { v: 0 }, ltail: { v: 0 }, snap: { v: 0 }, feed: { v: 0 } };
const worse = (k, val, at) => { if (val > W[k].v) W[k] = { v: val, at }; };
let restN = 0, lyingN = 0, heatTicks = 0, heatLying = Infinity, sawLie = false, lieMoves = 0, feedMoves = 0, feedOver = 0;
const prev = new Map(), prevOwn = new Map();
const prevInput = mob.map(() => ({ pose: sk.pose() }));
const hasPrev = mob.map(() => false);
const prevOwnValid = mob.map(() => false);
const saveInput = (dst, r) => {
  dst.px = r.px; dst.py = r.py; dst.pz = r.pz; dst.heading = r.heading; dst.pitch = r.pitch; dst.roll = r.roll;
  dst.scale = r.scale; dst.mode = r.mode; dst.speed = r.speed; dst.cyc = r.cyc; dst.alert = r.alert;
  dst.lie = r.lie; dst.side = r.side; dst.lieVariant = r.lieVariant; dst.doze = r.doze; dst.look = r.look;
  dst.headYaw = r.headYaw; dst.phase0 = r.phase0; dst.t = r.t;
};
const syncBlend = (src, dst) => {
  dst.shown = src.shown; dst.from = src.from; dst.poseKey = src.poseKey;
  dst.blendAt = src.blendAt; dst.shownAt = src.shownAt; dst.blendS = src.blendS;
};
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
    const blending = since[k] < 1.1 && r.mode !== 'hop' && hasPrev[k];
    const needFeed = hasPrev[k] && (FEED(r.mode) || r.mode !== was || blending);
    const lie = r.lie || 0, moving = lie > 0.001 && lie < 0.999;
    if (moving) sawLie = true;
    const needSnap = r.mode === 'rest' && moving;
    const needRest = r.mode === 'rest' && quarter && since[k] >= 1;
    // Pose only on ticks needed for feed, blend, transition, lying-motion, or quarter-second resting checks.
    // On a transition or newly active feed/blend tick whose previous tick was skipped, pose the cached
    // lightweight previous-tick input first so blendFrom and prevOwn match an every-tick run exactly.
    if (needFeed || needSnap || needRest) {
      if (needFeed) {
        let p = prevOwn.get(k);
        if (!p) { p = { v: new Float32Array(nVerts * 3) }; prevOwn.set(k, p); }
        if (!prevOwnValid[k]) {
          const pi = prevInput[k];
          syncBlend(r, pi);
          pose(pi);
          own(pi, p.v);
          syncBlend(pi, r);
          prevOwnValid[k] = true;
        }
        pose(r);
        const o = own(r);
        let mx = 0;
        const pv = p.v;
        for (let j = 0; j < nVerts; j++) {
          const o3 = j * 3;
          const d = Math.hypot(o[o3] - pv[o3], o[o3 + 1] - pv[o3 + 1], o[o3 + 2] - pv[o3 + 2]);
          if (d > mx) mx = d;
        }
        feedMoves++; if (mx > 0.12) feedOver++;
        worse('feed', mx, `${hour.toFixed(2)} h, kangaroo ${k}, ${was === r.mode ? r.mode : `${was} to ${r.mode}`}`);
        pv.set(o);
      } else {
        pose(r);
        prevOwnValid[k] = false;
      }
    } else {
      prevOwnValid[k] = false;
    }
    saveInput(prevInput[k], r);
    hasPrev[k] = true;
    if (r.mode !== 'rest' || (!quarter && !moving)) { prev.delete(k); return; }
    const at = `${hour.toFixed(2)} h, kangaroo ${k}, lie ${lie.toFixed(2)}`;
    if (moving) {
      const p = prev.get(k);
      if (p) { let mx = 0; for (let j = 0; j < nVerts; j += 3) mx = Math.max(mx, Math.hypot(v[j * 3] - p[j * 3], v[j * 3 + 1] - p[j * 3 + 1], v[j * 3 + 2] - p[j * 3 + 2])); worse('snap', mx, at); lieMoves++; }
      prev.set(k, v.slice());
    } else prev.delete(k);
    if (!quarter || since[k] < 1) return;
    const lo = lowest();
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
