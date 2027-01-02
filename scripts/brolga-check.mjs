// Brolga check. The pair by the stock bore walk, feed, fly and land on their own stream
// (src/site/animals/brolga.js). This runs the site wildlife from 10:00 at 30 frames a second and
// from 22:00 at 20 frames a second, and measures the drawn birds every frame through the shipped
// poser and the same bone maths as the shader (SkinnedKind.writeRow, blended bones included):
//  - planted feet do not slide: each toe tip of a planted foot moves less than 5 mm a frame;
//  - feet against the ground: every toe tip of a planted foot is within 15 mm of terrainHeight
//    under it, and no drawn part of a standing bird is more than 15 mm below the ground;
//  - the neck stays on the body in every pose: the tube's buried, capped end (the neck points
//    nearest the body's centre at rest) never comes more than 3 mm out through the body's surface,
//    and at each joint of the neck the two bones either side place the joint within 2 mm;
//  - it faces the way it walks: standing on the ground and moving over 0.08 m/s, the heading is
//    within 20 degrees of its travel;
//  - no snap at take-off, landing or any change of mode: between frames the height over its own
//    ground changes by less than 3.5 m/s, pitch, roll and heading by less than 1.2 rad/s; no drawn
//    point moves faster than 15 m/s in the bird's own frame; and in the frame a mode changes, the
//    pose moves no further than 1.5 times its largest move in the three frames before, plus 3 cm;
//  - a real walk: the feet take turns, and the birds walk, stop and feed, and take off and land
//    at least twice a site day;
//  - clear of things: standing, each body (a circle of 0.3 m times its scale) is never inside a
//    tree trunk or sapling (country/plants.js: trunk 0.035 times tree height, sapling 0.2 times
//    its width), never within 6 m of the windmill, tank or trough, and the two keep 0.3 m apart;
//  - the same walk at any frame rate: after the run the birds are within 5 cm of where a 60 frame
//    a second run puts them, and a jump in the site clock moves nothing at once.
// A site day is 600 s. Two days (one from each start hour) take about 2 minutes.
//   node scripts/brolga-check.mjs [--tree <folder>] [--days 1]
// --tree runs it on another copy of the code (to show it fails on the old brolgas, or on a fault
// planted on purpose).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
const tree = path.resolve(opt('--tree', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
const DAYS = Number(opt('--days', 1));
const imp = (p) => import(path.join(tree, p));
await imp('scripts/lib/rig-scene.mjs');
const THREE = await import('three');
const { buildWildlife } = await imp('src/site/wildlife.js');
const { terrainHeight, STOCK_BORE } = await imp('src/site/terrain.js');
const { sunDirection } = await imp('src/site/dayNight.js');
const { buildPlants } = await imp('src/site/country/plants.js');
// the kind that draws the brolgas: its own module, or (before it had one) the shared bird plan
const hasOwn = fs.existsSync(path.join(tree, 'src/site/animals/brolga.js'));
const KIND = hasOwn ? (await imp('src/site/animals/brolga.js')).buildBrolgaKind(1) : (await imp('src/site/animals/birds.js')).buildBirdKind('crane', 1);

let failed = 0, count = 0;
const check = (name, ok, detail) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };
const t0 = Date.now();
const daylightAt = (h) => { const d = sunDirection(h, new THREE.Vector3()); return THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(Math.asin(d.y)), -6, 10); };
const DAY = 600;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---- obstacles near the bore: tree trunks and saplings as drawn, the windmill, tank and trough ---- */
const trunks = [];
{
  const plants = buildPlants({ nearMargin: 60, grassMaterial: new THREE.MeshStandardMaterial(), grassGeometry: new THREE.PlaneGeometry(1, 1) });
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const m of plants.meshes) {
    const isTree = /^Tree_/.test(m.name), sap = /^Shrub_sapling/.test(m.name);
    if (!isTree && !sap) continue;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, m4); m4.decompose(p, q, s);
      if (Math.hypot(p.x - STOCK_BORE.x, p.z - STOCK_BORE.z) < 250) trunks.push({ x: p.x, z: p.z, r: isTree ? 0.035 * s.y : 0.2 * s.x, what: isTree ? 'tree' : 'sapling' });
    }
  }
}
const BORE = [['windmill', STOCK_BORE.x, STOCK_BORE.z], ['tank', STOCK_BORE.x + 6.5, STOCK_BORE.z + 1.5], ['trough', STOCK_BORE.x + 7, STOCK_BORE.z - 5]];

/* ---- the model: drawn vertices, toe tips, the neck's buried base and its joints ---- */
const sk = KIND.skeleton;
const G = KIND.meshes[0].geometry, P = G.attributes.position, BA = G.attributes.aBone, BL = G.attributes.aBlend;
const names = sk.bones.map((b) => b.name);
const bone0 = (i) => names[Math.round(BA.getX(i))];
const bone1 = (i) => (BL && BL.getY(i) > 0 ? names[Math.round(BL.getX(i))] : null);
// toe tips: the soles of each foot (its vertices within 2 mm of the lowest in the bind pose); a
// model with no feet has its leg tips instead
const TOES = [[], []];
if (sk.index.footL !== undefined) {
  let ymin = Infinity;
  for (let i = 0; i < P.count; i++) if (bone0(i) === 'footL' || bone0(i) === 'footR') ymin = Math.min(ymin, P.getY(i));
  for (let i = 0; i < P.count; i++) { const b = bone0(i); if ((b === 'footL' || b === 'footR') && P.getY(i) < ymin + 0.002) TOES[b === 'footL' ? 0 : 1].push(i); }
} else {
  let zmin = Infinity;
  for (let i = 0; i < P.count; i++) if (bone0(i) === 'legs') zmin = Math.min(zmin, P.getZ(i));
  for (let i = 0; i < P.count; i++) if (bone0(i) === 'legs' && P.getZ(i) < zmin + 0.02) TOES[P.getX(i) > 0 ? 0 : 1].push(i);
}
// the body's outline, for telling inside from outside: the body bone's own vertices, as a star
// shape round their centre
const BODY = [];
for (let i = 0; i < P.count; i++) if (bone0(i) === 'body' && !bone1(i)) BODY.push(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)));
const BC = BODY.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / BODY.length);
const BODY_DIR = BODY.map((v) => { const d = v.clone().sub(BC); const r = d.length(); return [d.divideScalar(r), r]; });
const _d = new THREE.Vector3();
/** How far a point (in the body's bind frame) is outside the body, in metres (negative inside). */
function outsideBody(p) {
  _d.copy(p).sub(BC);
  const r = _d.length(); if (r < 1e-6) return -1;
  _d.divideScalar(r);
  let best = -2, R = 0;
  for (const [dir, rr] of BODY_DIR) { const c = dir.dot(_d); if (c > best) { best = c; R = rr * c; } }
  return r - R;
}
// neck chain: head and any neck bones between it and the body
const chain = new Set();
for (let b = sk.index.head; b >= 0 && names[b] !== 'body'; b = sk.parent[b]) chain.add(names[b]);
// the neck's buried end: the neck tube goes into the body and is capped there. The vertices of its
// deepest end (the neck points nearest the body's centre at rest, and those within 3 cm of them)
// must stay inside the body in every pose, or the tube's end shows and there is a gap. The points
// of the neck base that bulge out on the far side of a bend are reported, not judged.
const neckPts = [];
for (let i = 0; i < P.count; i++) if (chain.has(bone0(i)) || chain.has(bone1(i))) neckPts.push(i);
const dBC = (i) => Math.hypot(P.getX(i) - BC.x, P.getY(i) - BC.y, P.getZ(i) - BC.z);
const dMin = Math.min(...neckPts.map(dBC));
const NECK_END = neckPts.filter((i) => dBC(i) < dMin + 0.03);
const NECK_BURIED = neckPts.filter((i) => outsideBody(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i))) < -0.015);
const JOINTS = [...chain].map((n) => [names[sk.parent[sk.index[n]]], n, sk.bones[sk.index[n]].pivot]);

const root = new THREE.Matrix4(), V = new Float32Array(P.count * 3);
function pose(it) {
  it.cpose = it.cpose || sk.pose();
  root.identity();
  KIND.poser(it, it.cpose, root);
  KIND.writeRow(0, it.cpose, root);
  const m = KIND.data;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    let o = Math.round(BA.getX(i)) * 12;
    let a0 = m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3], a1 = m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7], a2 = m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11];
    if (BL && BL.getY(i) > 0) {
      const w = BL.getY(i); o = Math.round(BL.getX(i)) * 12;
      a0 += (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3] - a0) * w;
      a1 += (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7] - a1) * w;
      a2 += (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11] - a2) * w;
    }
    V[i * 3] = a0; V[i * 3 + 1] = a1; V[i * 3 + 2] = a2;
  }
}
const boneMat = (name, out) => { const m = KIND.data, o = sk.index[name] * 12; return out.set(m[o], m[o + 1], m[o + 2], m[o + 3], m[o + 4], m[o + 5], m[o + 6], m[o + 7], m[o + 8], m[o + 9], m[o + 10], m[o + 11], 0, 0, 0, 1); };
const _bm = new THREE.Matrix4(), _bi = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m2 = new THREE.Matrix4();

/* ---- the runs ---- */
const W = {};
const worst = (k, v, at) => { if (!W[k] || v > W[k].v) W[k] = { v, at }; };
const N = { planted: 0, moving: 0, standing: 0, flights: 0, landings: 0, feed: 0, walk: 0, turns: 0 };

function run(start, fps, days, watch = true) {
  const wl = buildWildlife(null);
  const birds = wl.flocks.find((f) => f.sp === 'brolga').birds;
  const dt = 1 / fps;
  const prev = birds.map(() => null), lastTips = birds.map(() => [null, null]), lastUp = birds.map(() => -1);
  const inv = new THREE.Matrix4(), lw = new THREE.Vector3();
  // frames 0 .. days * DAY * fps, so every run ends on the same site time
  const frames = Math.round(days * DAY * fps);
  for (let i = 0; i <= frames; i++) {
    const t = i * dt, hour = (start + (t * 24) / DAY) % 24;
    wl.setDaylight(daylightAt(hour));
    wl.update(dt, t);
    if (!watch) continue;
    birds.forEach((it, k) => {
      const at = `from ${start}:00 at ${fps} fps, ${hour.toFixed(2)} h, bird ${k} ${it.mode || (it.perch ? 'perched' : 'flying')}`;
      const standing = !!it.perch;
      pose(it);
      // the neck: buried base against the body's surface, then the joints
      boneMat('body', _bm); _bi.copy(_bm).invert();
      let out = -1, bulge = -1;
      for (const i of NECK_END) out = Math.max(out, outsideBody(_a.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]).applyMatrix4(_bi)));
      for (const i of NECK_BURIED) bulge = Math.max(bulge, outsideBody(_a.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]).applyMatrix4(_bi)));
      worst('neckOut', out, at);
      worst('bulge', bulge, at);
      let gap = 0;
      for (const [pa, ch, pv] of JOINTS) gap = Math.max(gap, _a.set(...pv).applyMatrix4(boneMat(pa, _m2)).distanceTo(_b.set(...pv).applyMatrix4(boneMat(ch, _m2))));
      worst('joint', gap, at);
      // the bird in its own frame, for the snap test
      inv.copy(root).invert();
      const own = new Float32Array(V.length);
      for (let j = 0; j < V.length; j += 3) { lw.set(V[j], V[j + 1], V[j + 2]).applyMatrix4(inv).multiplyScalar(it.scale); own[j] = lw.x; own[j + 1] = lw.y; own[j + 2] = lw.z; }
      const ground = terrainHeight(it.px, it.pz);
      const cur = { h: it.py - ground, pitch: it.pitch ?? it.climb ?? 0, roll: it.roll ?? it.bank ?? 0, heading: it.heading, px: it.px, pz: it.pz, own, standing, mode: it.mode ?? (standing ? 'perched' : 'flying') };
      const p = prev[k];
      if (p) {
        worst('height', Math.abs(cur.h - p.h) / dt, at);
        worst('attitude', Math.max(Math.abs(cur.pitch - p.pitch), Math.abs(cur.roll - p.roll), Math.abs(wrap(cur.heading - p.heading))) / dt, at);
        let mv = 0;
        for (let j = 0; j < own.length; j += 3) mv = Math.max(mv, Math.hypot(own[j] - p.own[j], own[j + 1] - p.own[j + 1], own[j + 2] - p.own[j + 2]));
        cur.mv = mv;
        cur.moves = [...(p.moves || []), mv].slice(-4);
        worst('speed', mv / dt, at);
        // a snap: at a change of mode (take-off, landing, stop, feed), the pose jumps further in a
        // frame than it was already moving in the frames before
        if (cur.mode !== p.mode && p.moves && p.moves.length >= 3) worst('snap', mv - (1.5 * Math.max(...p.moves) + 0.03), `${at}, from ${p.mode}`);
        if (!p.standing && standing) N.landings++;
        if (p.standing && !standing) N.flights++;
      }
      if (standing) {
        N.standing++;
        if (i % 4 === 0) {
          let lo = Infinity;
          for (let j = 0; j < V.length; j += 3) lo = Math.min(lo, V[j + 1] - terrainHeight(V[j], V[j + 2]));
          worst('sunk', -lo, at);
        }
        const planted = it.planted || [true, true];
        for (let f = 0; f < 2; f++) {
          if (!planted[f]) { lastTips[k][f] = null; continue; }
          N.planted++;
          let g = 0;
          const tips = TOES[f].map((j) => { g = Math.max(g, Math.abs(V[j * 3 + 1] - terrainHeight(V[j * 3], V[j * 3 + 2]))); return [V[j * 3], V[j * 3 + 2]]; });
          worst('toeGap', g, `${at}, foot ${f}`);
          const lt = lastTips[k][f];
          if (lt) { let s = 0; tips.forEach((q, j) => { s = Math.max(s, Math.hypot(q[0] - lt[j][0], q[1] - lt[j][1])); }); worst('slide', s, `${at}, foot ${f}`); }
          lastTips[k][f] = tips;
        }
        if (planted[0] !== planted[1]) { const up = planted[0] ? 1 : 0; if (lastUp[k] >= 0 && lastUp[k] !== up) N.turns++; lastUp[k] = up; }
        if (p && p.standing) {
          const sp = Math.hypot(it.px - p.px, it.pz - p.pz) / dt;
          if (sp > 0.08) { N.moving++; worst('heading', Math.abs(wrap(Math.atan2(it.px - p.px, it.pz - p.pz) - it.heading)) * 180 / Math.PI, `${at}, ${sp.toFixed(2)} m/s`); }
        }
        if (it.mode === 'feed' && (it.feed ?? 0) > 0.9) N.feed++;
        if (it.mode === 'walk') N.walk++;
        const r = 0.3 * it.scale;
        for (const o of trunks) { const pen = r + o.r - Math.hypot(it.px - o.x, it.pz - o.z); if (pen > 0) worst('plant', pen, `${at}, ${o.what} at (${o.x.toFixed(1)}, ${o.z.toFixed(1)})`); }
        for (const [what, x, z] of BORE) worst('bore', 6 - Math.hypot(it.px - x, it.pz - z), `${at}, ${what}`);
      } else lastTips[k] = [null, null];          // in the air: the next planted foot starts afresh
      prev[k] = cur;
    });
    if (birds[0].perch && birds[1].perch) worst('pair', 0.3 * (birds[0].scale + birds[1].scale) + 0.3 - Math.hypot(birds[0].px - birds[1].px, birds[0].pz - birds[1].pz), `from ${start}:00 at ${fps} fps, ${((start + (t * 24) / DAY) % 24).toFixed(2)} h`);
  }
  return { wl, birds, pos: birds.map((b) => [b.px, b.pz]) };
}

const a = run(10, 30, DAYS);
run(22, 20, DAYS);
const b = run(10, 60, DAYS, false);
const mm = (k) => (W[k] ? (W[k].v * 1000).toFixed(1) : 'none');
const at = (k) => (W[k] ? ` at ${W[k].at}` : '');
const lt = (k, lim) => !!W[k] && W[k].v < lim;
check('planted feet do not slide (toe tips move under 5 mm a frame)', N.planted > 0 && lt('slide', 0.005), `${N.planted} planted foot frames; worst ${mm('slide')} mm${at('slide')}`);
check('planted toe tips are on the ground (within 15 mm)', N.planted > 0 && lt('toeGap', 0.015), `worst ${mm('toeGap')} mm${at('toeGap')}`);
check('no part of a standing bird is more than 15 mm into the ground', lt('sunk', 0.015), `deepest ${mm('sunk')} mm${at('sunk')}`);
check('the neck stays in the body in every pose (its buried end never shows: under 3 mm out)', NECK_END.length > 0 && lt('neckOut', 0.003), `${NECK_END.length} points at the neck's buried end; furthest out ${mm('neckOut')} mm${at('neckOut')}. (Not judged: the neck base bulges up to ${mm('bulge')} mm out on the far side of a bend${at('bulge')})`);
check('the neck joints hold together (under 2 mm at each joint)', lt('joint', 0.002), `${JOINTS.map((j) => `${j[0]}-${j[1]}`).join(', ')}: largest ${mm('joint')} mm${at('joint')}`);
check('walking, the body faces the way it moves (within 20 degrees)', N.moving > 0 && W.heading && W.heading.v <= 20, `${N.moving} moving frames; worst ${W.heading ? W.heading.v.toFixed(1) : 'none'} degrees${at('heading')}`);
check('no snap in height (under 3.5 m/s over its own ground)', lt('height', 3.5), `fastest ${W.height ? W.height.v.toFixed(2) : 'none'} m/s${at('height')}`);
check('no snap in pitch, roll or heading (under 1.2 rad/s)', lt('attitude', 1.2), `fastest ${W.attitude ? W.attitude.v.toFixed(2) : 'none'} rad/s${at('attitude')}`);
check('no drawn point moves faster than 15 m/s in the bird\'s own frame (a wingtip in a beat is about 10)', lt('speed', 15), `fastest ${W.speed ? W.speed.v.toFixed(2) : 'none'} m/s${at('speed')}`);
check('no snap at a change of mode (the pose moves no further than 1.5 times the frames before, plus 3 cm)', !!W.snap && W.snap.v <= 0, `worst ${W.snap ? (W.snap.v > 0 ? `${W.snap.v.toFixed(3)} m over` : `${(-W.snap.v).toFixed(3)} m to spare`) : 'no changes seen'}${at('snap')}`);
check('the feet take turns, and the birds walk, stop and feed', N.turns > 100 && N.walk > 0 && N.feed > 0, `${N.turns} changes of foot; ${N.walk} walking and ${N.feed} head-down frames`);
check('they take off and land, at least twice a site day each', N.flights >= 8 * DAYS && N.landings >= 8 * DAYS, `${N.flights} take-offs and ${N.landings} landings in ${2 * DAYS} site days for the two birds`);
check('standing birds are clear of tree trunks and saplings', !W.plant, W.plant ? `${W.plant.v.toFixed(2)} m inside${at('plant')}` : `${trunks.length} trunks and saplings within 250 m of the bore, none touched`);
check('standing birds keep 6 m from the windmill, tank and trough', !!W.bore && W.bore.v <= 0, `closest ${W.bore ? (6 - W.bore.v).toFixed(1) : 'none'} m${at('bore')}`);
check('the two birds keep 0.3 m apart', !!W.pair && W.pair.v <= 0, `closest ${W.pair ? (0.3 - W.pair.v).toFixed(2) : 'none'} m${at('pair')}`);
const drift = Math.max(...a.pos.map((p, k) => Math.hypot(p[0] - b.pos[k][0], p[1] - b.pos[k][1])));
check('the same walk at 30 and 60 frames a second (within 5 cm at the end)', drift < 0.05, `${(drift * 100).toFixed(1)} cm apart after ${DAYS} site day(s)`);
{
  // the time set by hand: the site clock jumps an hour
  const wl = buildWildlife(null);
  const birds = wl.flocks.find((f) => f.sp === 'brolga').birds;
  let t = 0;
  for (let i = 0; i < 30 * 40; i++) { t = i / 30; wl.update(1 / 30, t); }
  const before = birds.map((q) => [q.px, q.py, q.pz]);
  wl.setDaylight(0.1);
  wl.update(1 / 30, t + 3600);
  const jump = Math.max(...birds.map((q, k) => Math.hypot(q.px - before[k][0], q.py - before[k][1], q.pz - before[k][2])));
  let ok = true;
  for (let i = 1; i <= 30 * 30; i++) { wl.update(1 / 30, t + 3600 + i / 30); if (!birds.every((q) => Number.isFinite(q.px + q.py + q.pz) && !q.hidden)) ok = false; }
  check('a jump in the site clock moves nothing at once, and the pair carries on', jump < 0.2 && ok, `moved ${jump.toFixed(3)} m across the jump; ${ok ? 'carrying on 30 s later' : 'lost after it'}`);
}
console.log(`brolgas: ${count - failed}/${count} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
