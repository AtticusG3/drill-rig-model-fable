// Stage 4 browser checks (docs/plans/contracts/stage-4.json). Run by hand against production builds;
// not part of CI. Each check serves the built folders on 127.0.0.1, opens them in headless Chromium
// with the frame loop held, follows the contract's inputs exactly, prints PASS or FAIL per criterion
// with the measured value, writes JSON (and pictures) to the output folder, and exits 1 on any failure.
//
//   node scripts/stage4-check.mjs <check> --main <built main folder> --branch <built branch folder> --out <folder>
//
// Checks:
//   counts      S4-01, S4-02  draw calls and triangles for one animation frame, all views, shadows on and off
//   motion      S4-05         motion run and every panel toggle, compared with main
//   hose        S4-06         hose run on the branch: geometry identity, ring ends, memory counts, and
//                             merged originals left in the scene (M18)
//   labels      S4-07         label work while hidden, label positions while shown
//   seed        S4-09         two fresh loads of the branch: canvas textures and the held frame
//   startup     S4-10         start-up check detail text and collectBoxes compared with main
//   picture     S4-13         texture-free picture comparison with the allowed mask (--shadows on|off|both)
//   longshadow  S4-14         mast shadow at 17:24 seen from a check camera (--calibrate also measures
//                             main with its shadow camera widened over the whole line, from the test side)
//   shots       S4-03, S4-04  before (main) and after (branch) shots of every grading view for the art director
//   all         every check above in turn
// Every check also reports uncaught page errors (S4-10). Checks that need only the branch (hose,
// labels, seed) ignore --main. Browser: set CHROMIUM_PATH to a Chromium or chrome-headless-shell
// binary, otherwise Playwright's own installed browser is used. Software rendering is slow: allow
// about 90 minutes for "all".
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  parseArgs, Report, serve, launch, openPage, frameBuf, changedMask, compareFrames, writePng, writeDiffPng,
  PRESETS, LOW_SUN, log,
} from './lib/stage4-browser.mjs';
import { findMergedLeftovers } from './lib/merge-leftovers.mjs';
import { ownedBoxes } from './lib/box-owners.mjs';

const args = parseArgs(process.argv.slice(2));
const CHECK = args._[0];
const CHECKS = ['counts', 'motion', 'hose', 'labels', 'seed', 'startup', 'picture', 'longshadow', 'shots'];
const NEEDS_MAIN = new Set(['counts', 'motion', 'startup', 'picture', 'shots']);
if (!CHECK || (CHECK !== 'all' && !CHECKS.includes(CHECK)) || !args.branch || !args.out) {
  console.error('usage: node scripts/stage4-check.mjs <' + [...CHECKS, 'all'].join('|') + '> --main <dir> --branch <dir> --out <dir> [--shadows on|off|both] [--calibrate]');
  process.exit(2);
}
const OUT = path.resolve(args.out);
fs.mkdirSync(OUT, { recursive: true });

/**
 * Equipment label count, read from src/labels.js (stage 7 contract S7-11): the entries in its
 * staticLabels table plus the labels it makes by name for the hoisting assembly. Stage 4 locked 21;
 * later stages may add or move labels, and S4-07 must then show every one of them.
 */
function labelCountFromSource() {
  const src = fs.readFileSync(new URL('../src/labels.js', import.meta.url), 'utf8');
  const table = /const staticLabels = \[([\s\S]*?)\n  \];/.exec(src);
  if (!table) throw new Error('src/labels.js: staticLabels table not found');
  const fixed = (table[1].match(/^\s*\[\s*["'`]/gm) || []).length;
  const named = (src.match(/makeLabel\(\s*["'`]/g) || []).length;
  if (!fixed) throw new Error('src/labels.js: no labels found in staticLabels');
  return fixed + named;
}

/**
 * Checks that compare against main's old layout. Stage 7 moved the racking side, the setback and
 * the pipe handling on purpose, so these no longer apply (stage 7 contract S7-11). They still run
 * and print their result, marked SUPERSEDED, and do not set the exit code. S4-03 is graded by eye from
 * the shots, which are still taken; it is superseded the same way. Nothing else is relaxed.
 */
const SUPERSEDED = [/^S4-02 /, /^S4-05 /, /^S4-10 detail text /, /^S4-13 /, /^S4-10 collectBoxes .* same boxes as main/];
const SUPERSEDED_WHY = 'superseded by the stage 7 layout change (stage 7 contract S7-11)';
// The S4-10 collectBoxes comparison with main is not named in S7-11. On 25 December 2026 the owner
// agreed in general to retire the stage 4 comparisons against main and list them in the PR; the owner
// did not name this one. The person running the build retired it under that general agreement during
// the stage. Neither the owner nor the stage 7 contract named it, and it is listed in the PR for the
// owner to confirm.
// It still runs and prints. In its place, S4-10 "every box that differs from main belongs to equipment
// stage 7 moved on purpose" (MOVED_ON_PURPOSE below) counts towards the exit code.
const SUPERSEDED_BY_OWNER = { '/^S4-10 collectBoxes .* same boxes as main/': 'retired under the owner\'s general agreement of 25 December 2026 to retire the comparisons against main; not named by the owner or in the stage 7 contract S7-11; listed in the PR for the owner to confirm' };

// Locked values from the contract, except the label count (see labelCountFromSource).
const BASE = {
  desktop: { mapSize: 4096, type: 'PCFSoftShadowMap', callsLimit: 900 },
  phone: { mapSize: 2048, type: 'PCFShadowMap', callsLimit: 600 },
  labels: labelCountFromSource(),
  canvasTextures: 24,
  boxesOnMain: 4160,      // smoke scene; the built page also has the Deadline beam, so 4161
};
const { LAYOUT } = await import('../src/layout.js');
const JOINT_LENGTH = LAYOUT.pipeJointLength;

let browser = null;
const servers = [];
async function cleanup() {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  while (servers.length) await servers.pop().close();
}
process.on('SIGINT', async () => { await cleanup(); process.exit(1); });
process.on('SIGTERM', async () => { await cleanup(); process.exit(1); });

/** Page errors are an S4-10 failure in every run. */
function reportErrors(rep, label, pages) {
  const errs = pages.flatMap((p) => p.errors.map((e) => `${p.label}: ${e}`));
  rep.crit(`S4-10 no uncaught page errors (${label})`, errs.length === 0, `${errs.length} errors`, errs.slice(0, 5).join(' | '));
}

/* ================================================================== */
/*  S4-01, S4-02: one animation frame                                 */
/* ================================================================== */
async function measureCounts(base, label) {
  const runs = [{ device: 'desktop', phone: false, views: PRESETS }, { device: 'phone', phone: true, views: ['overview', 'floor'] }];
  const out = { label, desktop: {}, phone: {} };
  const pages = [];
  for (const run of runs) {
    const pg = await openPage(browser, base, { phone: run.phone });
    pg.label = `${label} ${run.device}`;
    pages.push(pg);
    out[run.device].common = await pg.page.evaluate(() => window.__s4.common());
    for (const id of run.views) {
      for (const shadows of [true, false]) {
        const r = await pg.page.evaluate(async ({ id, shadows }) => {
          window.__s4.setView(id, 11, shadows);
          return window.__s4.countFrame();
        }, { id, shadows });
        out[run.device][`${id}/${shadows ? 'on' : 'off'}`] = r;
        log(label, run.device, id, shadows ? 'shadows on' : 'shadows off', 'webgl', r.webglDraws, 'info', r.infoCalls, 'tris', r.triangles, 'frames', r.framesRendered);
      }
    }
    await pg.close();
  }
  return { out, pages };
}

async function checkCounts(rep) {
  const mainSrv = await serve(args.main); servers.push(mainSrv);
  const brSrv = await serve(args.branch); servers.push(brSrv);
  const m = await measureCounts(mainSrv.base, 'main');
  const b = await measureCounts(brSrv.base, 'branch');
  rep.data.main = m.out; rep.data.branch = b.out;
  // the counting method itself, on both builds
  for (const [who, res] of [['main', m.out], ['branch', b.out]]) {
    for (const device of ['desktop', 'phone']) {
      const want = BASE[device];
      const bad = [];
      for (const [k, r] of Object.entries(res[device])) {
        if (k === 'common') continue;
        const shadowsOn = k.endsWith('/on');
        if (r.framesRendered !== 1) bad.push(`${k}: info.render.frame rose by ${r.framesRendered}`);
        if (r.webglDraws !== r.infoCalls) bad.push(`${k}: WebGL draws ${r.webglDraws} but renderer.info.render.calls ${r.infoCalls}`);
        if (r.env.shadowEnabled !== shadowsOn) bad.push(`${k}: renderer.shadowMap.enabled ${r.env.shadowEnabled}`);
        if (r.env.quality.shadowsOff) bad.push(`${k}: quality stepper turned shadows off`);
        if (r.env.pixelRatio !== 1) bad.push(`${k}: pixel ratio ${r.env.pixelRatio}`);
        if (r.env.shadowType !== want.type) bad.push(`${k}: shadow type ${r.env.shadowType}, inputs.common says ${want.type}`);
        for (const sm of r.env.shadowMaps) if (sm.mapSize[0] > want.mapSize || sm.mapSize[1] > want.mapSize) bad.push(`${k}: ${sm.light} shadow map ${sm.mapSize.join('x')}, inputs.common says ${want.mapSize}`);
        if (shadowsOn && r.shadowPassDraws.length === 0) bad.push(`${k}: no shadow map rendered`);
      }
      if (res[device].common.trucksOnSite) bad.push(`${res[device].common.trucksOnSite} truck on site`);
      const one = res[device]['overview/on'];
      rep.crit(`S4-01/S4-02 method valid (${who} ${device})`, bad.length === 0,
        `viewport ${one.env.viewport.join('x')}, pixel ratio ${one.env.pixelRatio}, coarse pointer ${one.env.coarsePointer}, shadow maps ${one.env.shadowMaps.map((s) => s.mapSize.join('x')).join(', ')}, ${one.env.shadowType}`,
        bad.slice(0, 6).join(' | '));
    }
  }
  // S4-01: absolute limits on the branch
  for (const device of ['desktop', 'phone']) {
    const r = b.out[device]['overview/on'];
    const ok = r.webglDraws <= BASE[device].callsLimit && r.webglDraws === r.infoCalls && r.framesRendered === 1 && r.env.shadowEnabled && !r.env.quality.shadowsOff;
    rep.crit(`S4-01 ${device} overview 11:00 shadows on, ${BASE[device].callsLimit} or fewer draw calls`, ok,
      `${r.webglDraws} WebGL draws (renderer.info ${r.infoCalls}, shadow passes ${JSON.stringify(r.shadowPassDraws)}), ${r.env.viewport.join('x')}, maps ${r.env.shadowMaps.map((s) => s.mapSize.join('x')).join(', ')}`);
  }
  // S4-02: every view against main
  for (const device of ['desktop', 'phone']) {
    for (const k of Object.keys(m.out[device])) {
      if (k === 'common') continue;
      const mm = m.out[device][k], bb = b.out[device][k];
      const view = `${device} ${k.replace('/', ' shadows ')}`;
      rep.crit(`S4-02 draw calls no more than main, ${view}`, bb.webglDraws <= mm.webglDraws, `${bb.webglDraws} vs main ${mm.webglDraws}`);
      rep.crit(`S4-02 triangles no more than 110% of main, ${view}`, bb.triangles <= 1.1 * mm.triangles, `${bb.triangles} vs main ${mm.triangles} (${(100 * bb.triangles / mm.triangles).toFixed(1)}%)`);
    }
  }
  reportErrors(rep, 'counts', [...m.pages, ...b.pages]);
}

/* ================================================================== */
/*  S4-05: motion run and panel toggles                               */
/* ================================================================== */
// Runs in the page. Every Object3D gets a key from its nearest named ancestor, its own name (or
// type, geometry type and vertex count) and its world position at the start, rounded to 1 mm, so
// moving parts match between builds even when static siblings are merged away.
function motionRun() {
  const S = window.__s4, rig = window.rig, an = rig.animator, scene = rig.scene;
  S.common();
  scene.updateMatrixWorld(true);
  const objs = [];
  scene.traverse((o) => { if (o !== scene && !o.isCSS2DObject) objs.push(o); });
  const desc = (o) => {
    let named = o.parent;
    while (named && !named.name && named !== scene) named = named.parent;
    const own = o.name || `${o.type}:${o.geometry ? `${o.geometry.type}:${o.geometry.attributes.position ? o.geometry.attributes.position.count : 0}` : ''}`;
    const e = o.matrixWorld.elements;
    return `${named && named !== scene ? named.name : '-'}/${own}@${e[12].toFixed(3)},${e[13].toFixed(3)},${e[14].toFixed(3)}`;
  };
  const seen = new Map();
  const keys = objs.map((o) => { const k = desc(o); const n = seen.get(k) || 0; seen.set(k, n + 1); return n ? `${k}#${n}` : k; });
  const geomVer = (o) => {
    const g = o.geometry;
    if (!g || !g.attributes) return '';
    let v = g.uuid;
    for (const a of Object.values(g.attributes)) v += `:${a.version}`;
    return v;
  };
  const state = (o) => {
    const p = o.position, q = o.quaternion, s = o.scale;
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z, o.visible ? 1 : 0, o.isInstancedMesh ? o.instanceMatrix.version : 0, o.isInstancedMesh ? o.count : 0].join(',') + '|' + geomVer(o);
  };
  const localOnly = (str) => str.split('|')[0].split(',').slice(0, 11).join(',');
  // Hoses deform: compare their Bezier control points (the shape) and, separately, how far each
  // ring centre lies from that curve. Main never sets curve.needsUpdate, so its TubeGeometry reuses
  // the first arc length table and its rings sit at different points along the same curve; vertex
  // by vertex comparison would measure ring spacing, not where the hose is.
  const hoseCurves = new Map([[rig.mud.hose.mesh, rig.mud.hose.curve], [rig.hoist.serviceLoop.mesh, rig.hoist.serviceLoop.curve]]);
  const ringOffCurve = (o, c) => {
    const pos = o.geometry.attributes.position, ring = 9, rings = pos.count / ring, V = o.position.constructor;
    const pts = []; for (let i = 0; i <= 400; i++) pts.push(c.getPoint(i / 400));
    let worst = 0; const ctr = new V(), v = new V(), ab = new V(), ap = new V();
    for (let r = 0; r < rings; r++) {
      ctr.set(0, 0, 0); for (let j = 0; j < ring - 1; j++) ctr.add(v.fromBufferAttribute(pos, r * ring + j)); ctr.multiplyScalar(1 / (ring - 1)).applyMatrix4(o.matrixWorld);
      let best = Infinity;
      for (let i = 0; i < 400; i++) {
        ab.subVectors(pts[i + 1], pts[i]); ap.subVectors(ctr, pts[i]);
        const t = Math.max(0, Math.min(1, ap.dot(ab) / ab.lengthSq()));
        best = Math.min(best, ap.addScaledVector(ab, -t).length());
      }
      worst = Math.max(worst, best);
    }
    return worst;
  };
  const content = (o) => {
    const hc = hoseCurves.get(o);
    if (hc) return [...hc.v0.toArray(), ...hc.v1.toArray(), ...hc.v2.toArray(), ...hc.v3.toArray()];
    if (o.isInstancedMesh) {
      const a = o.instanceMatrix.array; let x = 0, y = 0, z = 0;
      for (let i = 0; i < o.count; i++) { x += a[i * 16 + 12]; y += a[i * 16 + 13]; z += a[i * 16 + 14]; }
      return o.count ? [x / o.count, y / o.count, z / o.count] : [0, 0, 0];
    }
    const pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
    if ((o.isMesh || o.isPoints || o.isLine) && pos) { // vertices rewritten or geometry replaced (hoses): sample them
      const step = Math.max(1, Math.floor(pos.count / 64)); let x = 0, y = 0, z = 0, n = 0;
      for (let i = 0; i < pos.count; i += step) { x += pos.getX(i); y += pos.getY(i); z += pos.getZ(i); n++; }
      return [x / n, y / n, z / n];
    }
    return [0, 0, 0];
  };
  let last = objs.map(state);
  const changes = new Map();   // key -> { samples: [], world: [], content: [], localOrVis: bool }
  let sample = 0;
  const take = () => {
    scene.updateMatrixWorld(true);
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i], st = state(o);
      if (st !== last[i]) {
        let c = changes.get(keys[i]);
        if (!c) { c = { samples: [], world: [], content: [], localOrVis: false }; changes.set(keys[i], c); }
        if (localOnly(st) !== localOnly(last[i])) c.localOrVis = true;
        c.samples.push(sample);
        const e = o.matrixWorld.elements;
        c.world.push(+e[12].toFixed(5), +e[13].toFixed(5), +e[14].toFixed(5));
        c.content.push(...content(o).map((v) => +v.toFixed(5)));
        if (hoseCurves.has(o)) c.ringOffCurve = Math.max(c.ringOffCurve || 0, ringOffCurve(o, hoseCurves.get(o)));
        last[i] = st;
      }
    }
    sample++;
  };
  an.paused = false;
  an.simSpeed = 4;
  const phases = [['drilling', 1500], ['pipe', 1500], ['hoisting', 1500], ['idle', 1500]];
  const modes = [];
  for (const [mode, n] of phases) {
    an.setMode(mode);
    for (let i = 1; i <= n; i++) {
      an.update(0.1);
      rig.site.step(0.1);
      if (i % 5 === 0) take();
    }
    modes.push({ mode, endedIn: an.mode, op: an.operation });
  }
  rig.dayNight.setTime(22); take();
  rig.dayNight.setTime(11); take();
  const res = {};
  for (const [k, v] of changes) res[k] = v;
  return { samples: sample, objects: objs.length, modes, changes: res, connections: an.state.connections, trips: rig.traffic.state.trips };
}

function toggleRun({ splitMain }) {
  const S = window.__s4, rig = window.rig, scene = rig.scene;
  S.common();
  S.setView('overview', 11, true);
  const renderables = () => { const l = []; scene.traverse((o) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) l.push(o); }); return l; };
  const size = (o) => {
    const g = o.geometry; if (!g || !g.attributes || !g.attributes.position) return 0;
    const n = o.isMesh ? (g.index ? g.index.count : g.attributes.position.count) / 3 : g.attributes.position.count;
    return n * (o.isInstancedMesh ? o.count : 1);
  };
  const under = (o, names) => { for (let p = o; p; p = p.parent) if (names.includes(p.name)) return true; return false; };
  const out = {};
  const boxes = [
    ['bracing', 'structural bracing', ['MastBracing', 'SubstructureBracing']],
    ['drillString', 'drill string', ['DrillString']],
    ['mudSystem', 'mud system', ['MudSystem']],
    ['traffic', 'Traffic, livestock', ['Wildlife']],
  ];
  for (const [id, re, names] of boxes) {
    const all = renderables();
    const before = all.map((o) => S.effVisible(o));
    S.checkbox(re, false);
    const off = all.map((o) => S.effVisible(o));
    let hidden = 0, hiddenSize = 0, wrong = 0, wrongSize = 0, missed = 0;
    const wrongNames = [];
    all.forEach((o, i) => {
      if (before[i] && !off[i]) {
        hidden++; hiddenSize += size(o);
        if (!under(o, names)) { wrong++; wrongSize += size(o); if (wrongNames.length < 5) wrongNames.push(S.keyOf(o)); }
      }
      if (off[i] && under(o, names)) missed++;
    });
    S.checkbox(re, true);
    const back = all.map((o) => S.effVisible(o));
    const restored = back.every((v, i) => v === before[i]);
    out[id] = { hidden, hiddenSize, wrong, wrongSize, wrongNames, stillShownInGroup: missed, restored };
  }
  // wireframe: size of mesh triangles whose material stays solid
  {
    const solid = () => {
      let s = 0, n = 0;
      for (const o of renderables()) {
        if (!o.isMesh || !S.effVisible(o)) continue;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some((m) => m && 'wireframe' in m && !m.wireframe)) { s += size(o); n++; }
      }
      return { size: s, meshes: n };
    };
    const before = solid();
    S.checkbox('Wireframe', true);
    const on = solid();
    S.checkbox('Wireframe', false);
    let left = 0;
    scene.traverse((o) => { const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of mats) if (m.wireframe) left++; });
    out.wireframe = { solidBefore: before, solidWhileOn: on, wireframeLeftAfterOff: left };
  }
  // shadows off then on: same pixels (textures in)
  {
    S.setView('overview', 11, true);
    const a = S.readFrame();
    S.checkbox('^\\s*Shadows\\s*$', false);
    S.readFrame();
    S.checkbox('^\\s*Shadows\\s*$', true);
    const b = S.readFrame();
    out.shadowRoundTrip = { identical: a.data === b.data };
  }
  // shadows-off frame for the S4-13 comparison with main
  S.noTextures();
  S.setView('overview', 11, false);
  out.shadowsOffFrame = S.readFrame();
  if (splitMain) { S.splitFarShadows(); out.shadowsOffMaskFrame = S.readFrame(); S.unsplitFarShadows(); }
  return out;
}

async function checkMotion(rep) {
  const mainSrv = await serve(args.main); servers.push(mainSrv);
  const brSrv = await serve(args.branch); servers.push(brSrv);
  const pages = [];
  const runs = {};
  for (const [who, srv] of [['main', mainSrv], ['branch', brSrv]]) {
    const pg = await openPage(browser, srv.base); pg.label = `${who} motion`; pages.push(pg);
    await pg.page.evaluate(addSplitHelpers);
    log(who, 'motion run');
    runs[who] = { motion: await pg.page.evaluate(motionRun) };
    await pg.close();
    const tg = await openPage(browser, srv.base, { seed: 20261223 }); tg.label = `${who} toggles`; pages.push(tg);
    await tg.page.evaluate(addSplitHelpers);
    log(who, 'toggles');
    runs[who].toggles = await tg.page.evaluate(toggleRun, { splitMain: who === 'main' });
    await tg.close();
  }
  const M = runs.main.motion, B = runs.branch.motion;
  const movers = (r) => Object.entries(r.changes);
  const mainLocal = movers(M).filter(([, v]) => v.localOrVis).length;
  rep.data.summary = { mainObjects: M.objects, branchObjects: B.objects, samples: M.samples, mainChanged: Object.keys(M.changes).length, mainChangedLocalOrVisibility: mainLocal, branchChanged: Object.keys(B.changes).length, modes: { main: M.modes, branch: B.modes } };
  log(`main: ${Object.keys(M.changes).length} objects change (${mainLocal} by local transform or visibility) over ${M.samples} samples`);
  const problems = { missing: [], timing: [], position: [], extra: [] };
  let worst = 0;
  for (const [k, mv] of movers(M)) {
    const bv = B.changes[k];
    if (!bv) { problems.missing.push(k); continue; }
    if (mv.samples.join() !== bv.samples.join()) {
      const i = mv.samples.findIndex((s, j) => s !== bv.samples[j]);
      problems.timing.push(`${k}: changes at ${mv.samples.length} samples on main, ${bv.samples.length} on branch, first difference at sample ${mv.samples[i] ?? bv.samples[i]}`);
      continue;
    }
    let d = 0;
    for (let j = 0; j < mv.world.length; j++) d = Math.max(d, Math.abs(mv.world[j] - bv.world[j]));
    for (let j = 0; j < mv.content.length; j++) d = Math.max(d, Math.abs(mv.content[j] - bv.content[j]));
    if (bv.ringOffCurve !== undefined) d = Math.max(d, bv.ringOffCurve);
    worst = Math.max(worst, d);
    if (d > 0.001) problems.position.push(`${k}: ${(d * 1000).toFixed(2)} mm`);
  }
  for (const k of Object.keys(B.changes)) if (!M.changes[k]) problems.extra.push(k);
  rep.data.problems = problems;
  rep.data.hoseRingsOffCurve = Object.fromEntries(Object.entries(B.changes).filter(([, v]) => v.ringOffCurve !== undefined).map(([k, v]) => [k, { branch: v.ringOffCurve, main: M.changes[k]?.ringOffCurve }]));
  console.log(`INFO  hose ring centres off their curve (m): ${JSON.stringify(rep.data.hoseRingsOffCurve)}`);
  rep.crit('S4-05 motion: every part that moves on main moves on the branch at the same samples', problems.missing.length === 0 && problems.timing.length === 0,
    `${Object.keys(M.changes).length} moving objects on main; ${problems.missing.length} missing on branch, ${problems.timing.length} with different timing`,
    [...problems.missing.slice(0, 4).map((k) => `missing ${k}`), ...problems.timing.slice(0, 4)].join(' | '));
  rep.crit('S4-05 motion: world positions within 1 mm of main', problems.position.length === 0, `worst ${(worst * 1000).toFixed(3)} mm`, problems.position.slice(0, 5).join(' | '));
  rep.crit('S4-05 motion: nothing that is still on main moves only on the branch', problems.extra.length === 0, `${problems.extra.length} extra moving objects`, problems.extra.slice(0, 5).join(' | '));

  const tm = runs.main.toggles, tb = runs.branch.toggles;
  rep.data.toggles = { main: { ...tm, shadowsOffFrame: undefined, shadowsOffMaskFrame: undefined }, branch: { ...tb, shadowsOffFrame: undefined } };
  for (const [id, label] of [['bracing', 'Show structural bracing hides every MastBracing and SubstructureBracing member and nothing else'], ['drillString', 'Show drill string hides DrillString only'], ['mudSystem', 'Show mud system hides every MudSystem part'], ['traffic', 'Traffic, livestock and tumbleweeds hides Wildlife']]) {
    const m = tm[id], b = tb[id];
    const ok = b.wrong === 0 && b.stillShownInGroup === 0 && b.restored && b.hidden > 0 && b.hiddenSize === m.hiddenSize;
    rep.crit(`S4-05 toggle: ${label}`, ok,
      `branch hides ${b.hidden} objects, size ${b.hiddenSize} (main ${m.hidden}, ${m.hiddenSize}); outside the group ${b.wrong}; restored ${b.restored}`, b.wrongNames.join(' | '));
  }
  {
    const m = tm.wireframe, b = tb.wireframe;
    const ok = b.solidWhileOn.size <= m.solidWhileOn.size && b.wireframeLeftAfterOff === 0;
    rep.crit('S4-05 toggle: Wireframe reaches every material main\'s registry reaches', ok,
      `solid triangles while on: branch ${b.solidWhileOn.size} (${b.solidWhileOn.meshes} meshes), main ${m.solidWhileOn.size} (${m.solidWhileOn.meshes}); wireframe left after off ${b.wireframeLeftAfterOff}`);
  }
  rep.crit('S4-05 toggle: Shadows off then on gives the same pixels', tb.shadowRoundTrip.identical, `identical ${tb.shadowRoundTrip.identical}`);
  {
    const mf = frameBuf(tm.shadowsOffFrame), bf = frameBuf(tb.shadowsOffFrame);
    const mask = changedMask(mf, frameBuf(tm.shadowsOffMaskFrame));
    const c = compareFrames(mf, bf, mask.m, 6);
    rep.data.shadowsOffCompare = c;
    rep.crit('S4-05 toggle: shadows-off overview matches main under S4-13', c.ok, `worst block ${c.worstBlock} (limit 6), ${c.pctOver32}% of pixels over 32 (limit 0.05%), mask ${mask.count} px`);
  }
  reportErrors(rep, 'motion', pages);
}

/* ================================================================== */
/*  S4-06: hose run                                                   */
/* ================================================================== */
// Start state. inputs.S4-06 starts from the common state (reset) and asks Idle for 9.35 m. Stage 7
// added the rule that the bit never goes below the hole: from reset the bit is 0.5 m off bottom, so
// ModeController.manualFloor() rightly stops the block at 19.52 m. To keep the full contract travel
// (9.35 to 39.8 m and back to 20 m) without changing that rule, the run differs from inputs.S4-06
// only in its start: after Idle is ready, ModeController.loadState puts the rig in the same state with
// the string two joints shorter (19 m), still made up to the top drive. The bit is then 19.5 m off
// bottom and the block can reach 9.35 m. Every simulator tick of the run, from that loaded state to
// the end, is checked against the simulator's own rules (tickRules in src/sim/checks.js) in Node.
const HOSE_SHORTER_BY_JOINTS = 2;

function hoseRun({ shorterByJoints, jointLength }) {
  const S = window.__s4, a = window.rigApp, rig = window.rig, r = a.renderer, an = rig.animator, scene = rig.scene;
  S.common();
  S.setView('overview', 11, true);
  r.render(scene, a.camera);
  const V = scene.position.constructor;
  const mem0 = { geometries: r.info.memory.geometries, textures: r.info.memory.textures };
  // Top drive fitting for the service loop: body-local (-0.6, 4.4, -0.9), from src/rig/topDrive.js
  // (serviceLoopLocal); the page does not expose it.
  const FIT = new V(-0.6, 4.4, -0.9);
  const hoses = {
    RotaryHose: { mesh: rig.mud.hose.mesh, ends: (A, B) => { A.copy(rig.mud.standpipeOutlet); rig.hoist.getHoseInletWorld(B); } },
    ServiceLoop: { mesh: rig.hoist.serviceLoop.mesh, ends: (A, B) => { A.copy(rig.mast.serviceLoopAnchor); rig.hoist.body.updateMatrixWorld(true); B.copy(FIT); rig.hoist.body.localToWorld(B); } },
  };
  const st = {};
  for (const [k, h] of Object.entries(hoses)) {
    const pos = h.mesh.geometry.getAttribute('position');
    st[k] = { geom: h.mesh.geometry, pos, ver: pos.version, geometryReplaced: 0, attributeReplaced: 0, moves: 0, versionRose: 0, maxStartM: 0, maxEndM: 0, worstStep: null };
  }
  // A ring is radialSegments + 1 vertices with a seam duplicate; the centre is the mean of the unique ones.
  const RADIAL = 8;
  const centre = (pos, ring, out) => { out.set(0, 0, 0); const v = new V(); for (let j = 0; j < RADIAL; j++) out.add(v.fromBufferAttribute(pos, ring * (RADIAL + 1) + j)); return out.multiplyScalar(1 / RADIAL); };
  an.paused = false;
  an.setMode('idle');
  let guard = 0;
  while (an.busy && guard++ < 20000) an.update(0.1);
  const idleReady = !an.busy && an.mode === 'idle';
  // the start state (see HOSE_SHORTER_BY_JOINTS): same rig, string shorter, still made up
  const plain = (st) => JSON.parse(JSON.stringify(st));
  const start = plain(an.state);
  const resetState = { connected: start.connected, bitDepth: start.bitDepth, holeDepth: start.holeDepth, q: start.q, floor: an.manualFloor() };
  start.stringLength -= shorterByJoints * jointLength;
  start.bitDepth -= shorterByJoints * jointLength;
  start.lastBitDepth = start.bitDepth;
  an.loadState(start);
  an.applyView(0);
  const states = [plain(an.state)];
  an.onTick = () => states.push(plain(an.state));
  const startState = { connected: an.state.connected, stringLength: an.state.stringLength, bitDepth: an.state.bitDepth, holeDepth: an.state.holeDepth, q: an.state.q, floor: an.manualFloor(), mode: an.mode, busy: an.busy };
  const A = new V(), B = new V(), c0 = new V(), c1 = new V();
  let lastQ = rig.hoist.group.position.y, step = 0, qMin = Infinity, qMax = -Infinity;
  // Fix round 1: the bit is below the casing shoe here (about 980 m), so the owner-approved manual
  // hoist limit moves the block at the open-hole trip speed (0.30 m/s). Each leg gets enough 0.1 s
  // steps to finish at that speed (the longest, 39.8 to 9.35 m, needs 1015); every step is checked.
  for (const target of [39.8, 9.35, 20]) {
    an.setHoistTarget(target);
    for (let i = 0; i < 1100; i++) {
      an.update(0.1);
      step++;
      const q = rig.hoist.group.position.y;
      qMin = Math.min(qMin, q); qMax = Math.max(qMax, q);
      const moved = Math.abs(q - lastQ) > 1e-9; lastQ = q;
      for (const [k, h] of Object.entries(hoses)) {
        const s = st[k], m = h.mesh, pos = m.geometry.getAttribute('position');
        if (m.geometry !== s.geom) { s.geometryReplaced++; s.geom = m.geometry; }
        if (pos !== s.pos) { s.attributeReplaced++; s.pos = pos; s.ver = -1; }
        if (moved) { s.moves++; if (pos.version > s.ver) s.versionRose++; }
        s.ver = pos.version;
        m.updateMatrixWorld(true);
        const rings = pos.count / (RADIAL + 1);
        centre(pos, 0, c0).applyMatrix4(m.matrixWorld);
        centre(pos, rings - 1, c1).applyMatrix4(m.matrixWorld);
        h.ends(A, B);
        const d0 = c0.distanceTo(A), d1 = c1.distanceTo(B);
        if (Math.max(d0, d1) > Math.max(s.maxStartM, s.maxEndM)) s.worstStep = step;
        s.maxStartM = Math.max(s.maxStartM, d0); s.maxEndM = Math.max(s.maxEndM, d1);
      }
    }
  }
  an.onTick = null;
  r.render(scene, a.camera);
  const mem1 = { geometries: r.info.memory.geometries, textures: r.info.memory.textures };
  for (const s of Object.values(st)) { delete s.geom; delete s.pos; }
  return { hoses: st, mem0, mem1, blockTravel: [qMin, qMax, lastQ], steps: step, idleReady: idleReady && !an.busy, resetState, startState, states };
}

/** Runs the simulator's own per-tick rules over every state the hose run recorded. */
async function hoseInvariants(states) {
  const { tickRules, ruleContext } = await import('../src/sim/checks.js');
  const ctx = ruleContext();
  const bad = [];
  let first = null;
  states.forEach((st, i) => {
    for (const msg of tickRules(st, null, ctx)) { if (first === null) first = i; if (bad.length < 6 && !bad.includes(msg)) bad.push(msg); }
  });
  return { ticks: states.length, violations: bad, firstAt: first };
}

async function checkHose(rep) {
  const srv = await serve(args.branch); servers.push(srv);
  const pg = await openPage(browser, srv.base); pg.label = 'branch hose';
  const res = await pg.page.evaluate(hoseRun, { shorterByJoints: HOSE_SHORTER_BY_JOINTS, jointLength: JOINT_LENGTH });
  // merged originals left behind (M18): hidden meshes are never uploaded or drawn, so the memory
  // counts above cannot see them; look for them in the scene instead
  const left = await pg.page.evaluate(`(${findMergedLeftovers.toString()})(window.rig.scene)`);
  await pg.close();
  const inv = await hoseInvariants(res.states);
  const startInv = await hoseInvariants(res.states.slice(0, 1));
  delete res.states;
  rep.data = res;
  rep.data.invariants = inv;
  rep.data.mergedLeftovers = left;
  const ss = res.startState;
  rep.crit('S4-06 start state: string made up, bit off bottom, simulator rules hold', ss.connected && ss.bitDepth < ss.holeDepth && ss.mode === 'idle' && !ss.busy && startInv.violations.length === 0,
    `reset: bit ${res.resetState.bitDepth.toFixed(3)} m, hole ${res.resetState.holeDepth.toFixed(3)} m, manual floor ${res.resetState.floor.toFixed(3)} m; loaded with the string ${HOSE_SHORTER_BY_JOINTS} joints shorter: connected ${ss.connected}, bit ${ss.bitDepth.toFixed(3)} m, hole ${ss.holeDepth.toFixed(3)} m, block ${ss.q.toFixed(3)} m, manual floor ${ss.floor.toFixed(3)} m`,
    startInv.violations.join(' | '));
  rep.crit('S4-06 simulator rules (src/sim/checks.js tickRules) hold on every tick of the run', inv.ticks > 1 && inv.violations.length === 0,
    `${inv.ticks} ticks checked, ${inv.violations.length} kinds of violation${inv.firstAt !== null ? `, first at tick ${inv.firstAt}` : ''}`, inv.violations.join(' | '));
  const [lo, hi, end] = res.blockTravel;
  rep.crit('S4-06 run reached the contract travel (9.35 to 39.8 m and back to 20 m)', res.idleReady && Math.abs(lo - 9.35) < 0.01 && Math.abs(hi - 39.8) < 0.01 && Math.abs(end - 20) < 0.01, `block ${lo.toFixed(3)} to ${hi.toFixed(3)} m, ended at ${end.toFixed(3)} m`);
  for (const [k, s] of Object.entries(res.hoses)) {
    rep.crit(`S4-06 ${k} keeps the same geometry and position attribute`, s.geometryReplaced === 0 && s.attributeReplaced === 0, `geometry replaced ${s.geometryReplaced} times, position attribute replaced ${s.attributeReplaced} times`);
    rep.crit(`S4-06 ${k} position attribute version rises when the block moves`, s.moves > 0 && s.versionRose === s.moves, `${s.versionRose} of ${s.moves} moving steps`);
    rep.crit(`S4-06 ${k} first and last ring centres within 0.01 m of their end points`, s.maxStartM <= 0.01 && s.maxEndM <= 0.01, `start ${s.maxStartM.toFixed(4)} m, end ${s.maxEndM.toFixed(4)} m (worst at step ${s.worstStep})`);
  }
  rep.crit('S4-06 renderer.info.memory no higher after the run', res.mem1.geometries <= res.mem0.geometries && res.mem1.textures <= res.mem0.textures,
    `geometries ${res.mem0.geometries} -> ${res.mem1.geometries}, textures ${res.mem0.textures} -> ${res.mem1.textures}`);
  rep.crit('S4-06 merged originals removed from the scene, not hidden', left.mergedMeshes > 0 && left.leftovers === 0,
    `${left.leftovers} merged originals still in the scene (${left.hiddenLeftovers} hidden), ${left.parts} merged parts in ${left.mergedMeshes} merged meshes, ${left.meshes} meshes (${left.hiddenMeshes} hidden)`,
    left.examples.join(', '));
  reportErrors(rep, 'hose', [pg]);
}

/* ================================================================== */
/*  S4-07: labels                                                     */
/* ================================================================== */
async function labelRun() {
  const S = window.__s4, a = window.rigApp, rig = window.rig, scene = rig.scene, cam = a.camera;
  S.common();
  S.setView('overview', 11, true);
  const counts = [];
  let tv = 0, umw = 0;
  const oTV = scene.traverseVisible, oUMW = scene.updateMatrixWorld;
  scene.traverseVisible = function () { tv++; return oTV.apply(this, arguments); };
  scene.updateMatrixWorld = function () { umw++; return oUMW.apply(this, arguments); };
  const displayed = () => [...document.querySelectorAll('.eq-label')].filter((e) => e.isConnected && getComputedStyle(e).display !== 'none');
  try {
    for (let i = 0; i < 30; i++) {
      tv = 0; umw = 0;
      await S.release(1);
      counts.push([tv, umw]);
    }
  } finally { delete scene.traverseVisible; delete scene.updateMatrixWorld; if (scene.traverseVisible !== oTV) { scene.traverseVisible = oTV; scene.updateMatrixWorld = oUMW; } }
  const hidden = { traverseVisible: counts.reduce((s, c) => s + c[0], 0), updateMatrixWorld: counts.reduce((s, c) => s + c[1], 0), maxUpdateMatrixWorldPerFrame: Math.max(...counts.map((c) => c[1])), frames: counts.length, displayed: displayed().length };
  S.checkbox('equipment labels', true);
  await S.release(2);
  const objs = []; scene.traverse((o) => { if (o.isCSS2DObject) objs.push(o); });
  const W = innerWidth, H = innerHeight, v = new cam.position.constructor();
  let maxErr = 0, shown = 0;
  const far = [];
  for (const o of objs) {
    const el = o.element;
    if (!el.isConnected || getComputedStyle(el).display === 'none') continue;
    shown++;
    v.setFromMatrixPosition(o.matrixWorld).project(cam);
    const ex = v.x * W / 2 + W / 2, ey = -v.y * H / 2 + H / 2;
    const m = /translate\(([-\d.e+]+)px,\s*([-\d.e+]+)px\)\s*$/.exec(el.style.transform);
    const err = m ? Math.max(Math.abs(+m[1] - ex), Math.abs(+m[2] - ey)) : Infinity;
    if (err > 1) far.push(`${el.textContent}: ${err.toFixed(2)} px`);
    maxErr = Math.max(maxErr, err);
  }
  const shownRes = { labelObjects: objs.length, displayed: displayed().length, measured: shown, maxErrPx: maxErr, far };
  S.checkbox('equipment labels', false);
  await S.release(1);
  return { hidden, perFrame: counts, shown: shownRes, hiddenAgain: { displayed: displayed().length } };
}

async function checkLabels(rep) {
  const srv = await serve(args.branch); servers.push(srv);
  const pg = await openPage(browser, srv.base); pg.label = 'branch labels';
  const res = await pg.page.evaluate(labelRun);
  await pg.close();
  rep.data = res;
  const h = res.hidden;
  rep.crit('S4-07 labels hidden: traverseVisible 0 times, updateMatrixWorld at most once a frame over 30 frames', h.frames === 30 && h.traverseVisible === 0 && h.maxUpdateMatrixWorldPerFrame <= 1,
    `traverseVisible ${h.traverseVisible}, updateMatrixWorld ${h.updateMatrixWorld} (most in one frame ${h.maxUpdateMatrixWorldPerFrame}) over ${h.frames} frames`);
  rep.crit('S4-07 labels hidden: no eq-label element displayed', h.displayed === 0, `${h.displayed} displayed`);
  const s = res.shown;
  rep.crit(`S4-07 labels shown: all ${BASE.labels} displayed within 1 px of their anchors`, s.displayed === BASE.labels && s.measured === BASE.labels && s.maxErrPx <= 1,
    `${s.displayed} displayed of ${s.labelObjects} label objects, worst ${s.maxErrPx === Infinity ? 'no transform' : s.maxErrPx.toFixed(4) + ' px'}`, s.far.slice(0, 5).join(' | '));
  rep.crit(`S4-07 hiding again hides all ${BASE.labels} in the next frame`, res.hiddenAgain.displayed === 0, `${res.hiddenAgain.displayed} still displayed`);
  reportErrors(rep, 'labels', [pg]);
}

/* ================================================================== */
/*  S4-09: two fresh loads                                            */
/* ================================================================== */
function seedRun() {
  const S = window.__s4, rig = window.rig;
  S.common();
  const fnv = (u8) => { let h = 0x811c9dc5; for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
  const seen = new Set(), list = [];
  const visit = (owner, where, t) => {
    if (!t || !t.isTexture || seen.has(t)) return;
    const img = t.image;
    if (!img || !(img instanceof HTMLCanvasElement)) return;
    seen.add(t);
    list.push({ where, size: [img.width, img.height], hash: fnv(img.getContext('2d').getImageData(0, 0, img.width, img.height).data) });
  };
  const visitMat = (o, m) => {
    for (const [k, v] of Object.entries(m)) visit(o, `${S.keyOf(o)}.${k}`, v);
    if (m.uniforms) for (const [k, u] of Object.entries(m.uniforms)) visit(o, `${S.keyOf(o)}.uniforms.${k}`, u && u.value);
  };
  rig.scene.traverse((o) => { const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of mats) visitMat(o, m); });
  visit(rig.scene, 'scene.background', rig.scene.background);
  S.setView('overview', 11, true);
  const f = S.readFrame();
  const px = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  return { textures: list, frame: { w: f.w, h: f.h, hash: fnv(px) } };
}

async function checkSeed(rep) {
  const srv = await serve(args.branch); servers.push(srv);
  const loads = [], pages = [];
  for (let n = 0; n < 2; n++) {
    const pg = await openPage(browser, srv.base); pg.label = `branch load ${n + 1}`; pages.push(pg);
    loads.push(await pg.page.evaluate(seedRun));
    await pg.close();
  }
  rep.data = loads;
  const [a, b] = loads;
  const diff = [];
  const n = Math.max(a.textures.length, b.textures.length);
  for (let i = 0; i < n; i++) {
    const x = a.textures[i], y = b.textures[i];
    if (!x || !y || x.where !== y.where || x.hash !== y.hash || x.size.join() !== y.size.join()) diff.push(`${(x || y).where} ${(x || y).size.join('x')}`);
  }
  rep.crit(`S4-09 every canvas texture byte-identical across two loads (${BASE.canvasTextures} on main)`, diff.length === 0 && a.textures.length === BASE.canvasTextures,
    `${a.textures.length} and ${b.textures.length} canvas textures, ${diff.length} differ`, diff.slice(0, 8).join(' | '));
  rep.crit('S4-09 held overview frame at 11:00 byte-identical across two loads', a.frame.hash === b.frame.hash, `${a.frame.hash} vs ${b.frame.hash} (${a.frame.w}x${a.frame.h})`);
  reportErrors(rep, 'seed', pages);
}

/* ================================================================== */
/*  S4-10: start-up check details and collectBoxes                    */
/* ================================================================== */
// collectBoxes is not exposed; the page library records the arrays of Box3 that the start-up
// checks filter in the first frame (see scripts/lib/stage4-browser.mjs). The largest is
// collectBoxes(rig.obstacleRoots). A test-side count of the same meshes is kept for comparison.
function boxesRun() {
  const S = window.__s4, rig = window.rig;
  const arrays = S.startupBoxArrays;
  const all = arrays.reduce((m, c) => (c.length > m.length ? c : m), []);
  let own = 0;
  for (const root of rig.obstacleRoots) root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    if (!o.geometry.boundingBox || o.geometry.boundingBox.isEmpty()) return;
    own += o.isInstancedMesh ? o.count : 1;
  });
  const flat = [];
  for (const b of all) flat.push(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
  return { boxes: flat, arrays: arrays.map((c) => c.length), testSideCountNow: own };
}

/*
 * Start-up checks that stage 7 rewrote to the new procedure and renamed (stage 7 contract S7-11:
 * rewritten only to be at least as strict, each listed with its reason; see the README). Main's name
 * on the left must appear on the branch under the name on the right. Every other check on main must
 * appear on the branch under the same name.
 */
const STARTUP_REWRITES = {
  // trip out now starts with circulate, flow check, slug and trip tank, and picks the first stand up
  // from part way down; all of the old conditions are kept
  'Trip-out procedure (latch, pull stand, slips, break out, rack back)':
    'Trip-out procedure (circulate, flow check, slug, trip tank, mid-stand stand racked, then latch, pull, slips, break out, rack back)',
  // from reset the bit is in open hole, so stand building runs from the 8-racked state inside casing
  // (and a new check proves it is refused from reset); all of the old conditions are kept
  'Stand building: rack -> catwalk -> elevator -> mousehole (3 joints) -> fingerboard, continuous & collision-free':
    'Stand building inside casing: rack -> catwalk -> elevator -> mousehole (3 joints) -> fingerboard, continuous & collision-free',
};

function parseStartup(lines) {
  const out = [];
  for (const l of lines) {
    const s = typeof l.args[0] === 'string' ? l.args[0] : '';
    let m;
    if ((m = /^%c PASS %c (.*)$/s.exec(s))) out.push({ pass: true, text: m[1] });
    else if (l.type === 'error' && (m = /^FAIL {2}(.*)$/s.exec(s))) out.push({ pass: false, text: m[1] });
  }
  return out;
}

function matchBoxes(A, B, tol = 0.01) {
  const cell = (x) => Math.floor(x / 0.05);
  const grid = new Map();
  const nb = B.length / 6, used = new Uint8Array(nb);
  for (let i = 0; i < nb; i++) {
    const k = `${cell(B[i * 6])},${cell(B[i * 6 + 2])}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  let unmatched = 0, worst = 0;
  const examples = [], unmatchedIdx = [];
  for (let i = 0; i < A.length / 6; i++) {
    const cx = cell(A[i * 6]), cz = cell(A[i * 6 + 2]);
    let hit = -1;
    for (let dx = -1; dx <= 1 && hit < 0; dx++) for (let dz = -1; dz <= 1 && hit < 0; dz++) {
      for (const j of grid.get(`${cx + dx},${cz + dz}`) || []) {
        if (used[j]) continue;
        let d = 0;
        for (let c = 0; c < 6; c++) d = Math.max(d, Math.abs(A[i * 6 + c] - B[j * 6 + c]));
        if (d <= tol) { hit = j; worst = Math.max(worst, d); break; }
      }
    }
    if (hit < 0) { unmatched++; unmatchedIdx.push(i); if (examples.length < 3) examples.push(A.slice(i * 6, i * 6 + 6).map((v) => +v.toFixed(3)).join(',')); } else used[hit] = 1;
  }
  const extraIdx = [];
  for (let j = 0; j < nb; j++) if (!used[j]) extraIdx.push(j);
  return { unmatched, extra: extraIdx.length, worst, examples, unmatchedIdx, extraIdx };
}

/*
 * Equipment stage 7 moved on purpose, for the S4-10 check that replaces the collectBoxes comparison
 * with main. A box of main's that the branch no longer has, or a branch box main does not have, must
 * belong to one of these: its owner (the names of its named ancestors, scripts/lib/box-owners.mjs)
 * must match and the box must lie inside that rule's region. Regions are tight boxes in src/layout.js
 * terms: the branch's from src/layout.js, main's from the values main's src/layout.js had (MAIN_LAYOUT),
 * with a 0.1 to 0.2 m margin for tube radii. There is no region over the whole rig, so a cabin, tank or
 * any other part shifted by even 0.5 m is not covered and fails the check.
 */
const MAIN_LAYOUT = {            // origin/main src/layout.js and src/rig, before stage 7
  setbackXs: [-1.1, -0.7, -0.3, 0.3, 0.7, 1.1], setbackZs: [-2.0, -2.35],
  boardZ: [-LAYOUT.mastHalfZ - 1.5, -1.75],     // racking board deck behind the rear face, fingers out to z -1.75
  standpipeX: -2.1, standpipeZ: 2.15,
  hoseInlet: [0.35, 5.0, 0.6],
};
function movedOnPurposeRules() {
  const L = LAYOUT, M = MAIN_LAYOUT;
  const STAND = L.pipeJointLength * L.standJoints;
  const halfX = (y) => L.mastBaseHalfX + (L.mastTopHalfX - L.mastBaseHalfX) * ((y - L.mastBaseY) / (L.mastTopY - L.mastBaseY));
  const bayH = (L.mastTopY - L.mastBaseY) / L.mastBays;
  const supportY = L.mastBaseY + Math.floor((L.monkeyBoardY - L.mastBaseY) / bayH) * bayH;
  const span = (v, m) => [Math.min(...v) - m, Math.max(...v) + m];
  const R = (x, y, z) => ({ x, y, z });
  const q = L.qReset;
  const HEADER_Y = 1.2, GROUND_RUN_X = -5.5, GROUND_RUN_Z = 0.6;   // discharge ground run (src/rig/mudSystem.js)
  const stands = (xs, zs) => R(span(xs, 0.15), [L.setbackY - 0.15, L.setbackY + STAND + 0.15], span(zs, 0.15));
  const pads = (xs, zs) => R(span(xs.map(Math.abs).flatMap((x) => [x, -x]), 0.3), [L.floorY - 0.01, L.floorY + 0.06], span(zs, 0.3));
  const column = (x, z, z2) => R([x - 0.55, x + 0.75], [HEADER_Y - 0.15, L.standpipeTopY + 0.6], [Math.min(z, z2) - 0.4, Math.max(z, z2) + 0.4]);
  const clamps = (x, z, z2) => R([-L.mastBaseHalfX, x + 0.15], [L.floorY, L.standpipeTopY], [Math.min(z, z2) - 0.1, Math.max(z, z2) + 0.1]);
  const groundRun = (x) => R([GROUND_RUN_X - 0.15, x + 0.15], [HEADER_Y - 0.15, HEADER_Y + 0.15], [GROUND_RUN_Z - 0.15, GROUND_RUN_Z + 0.15]);
  const inlet = (h) => R([h[0] - 0.5, h[0] + 0.5], [q + h[1] - 0.5, q + h[1] + 0.5], [h[2] - 0.5, h[2] + 0.5]);
  const mh = L.mousehole;
  const mousehole = R([mh[0] - 0.3, mh[0] + 0.3], [L.floorY - 0.2, L.floorY + 0.7], [mh[2] - 0.3, mh[2] + 0.3]);
  return [
    { name: 'setback stands', owner: /^Rig\/FloorEquipment\/Setback$/, main: stands(M.setbackXs, M.setbackZs), branch: stands(L.setbackXs, L.setbackZs) },
    { name: 'setback pads', owner: /^Rig\/FloorEquipment$/, main: pads(M.setbackXs, M.setbackZs), branch: pads(L.setbackXs, L.setbackZs) },
    { name: 'racking board and fingerboard', owner: /^Rig\/Mast(\/RackingBoard)?$/,
      main: R([-halfX(L.monkeyBoardY) - 0.1, halfX(L.monkeyBoardY) + 0.1], [supportY - 0.1, L.monkeyBoardY + 1.2], [M.boardZ[0] - 0.1, M.boardZ[1] + 0.1]),
      branch: R([-Math.max(L.fingerRailX, halfX(supportY)) - 0.1, Math.max(L.fingerRailX, halfX(supportY)) + 0.1], [supportY - 0.1, L.monkeyBoardY + 1.2], [L.fingerboardFaceZ - 0.1, L.boardWalkZ[1] + 0.1]) },
    // removed only: the branch has no bracing on this face below mastFrontOpenTopY
    { name: 'mast V-door face bracing', owner: /^Rig\/Mast(\/MastBracing)?$/,
      main: R([-L.mastBaseHalfX - 0.1, L.mastBaseHalfX + 0.1], [L.mastBaseY - 0.1, L.mastFrontOpenTopY + 0.1], [L.mastHalfZ - 0.1, L.mastHalfZ + 0.1]), branch: null },
    { name: 'standpipe, manifold and gooseneck', owner: /^MudSystem(\/FlowIndicators)?$/, main: column(M.standpipeX, M.standpipeZ, GROUND_RUN_Z), branch: column(L.standpipeX, L.standpipeZ, GROUND_RUN_Z) },
    { name: 'standpipe clamps', owner: /^MudSystem$/, main: clamps(M.standpipeX, M.standpipeZ, L.mastHalfZ - 0.1), branch: clamps(L.standpipeX, L.standpipeZ, L.standpipeZ) },
    { name: 'discharge ground run to the standpipe', owner: /^MudSystem$/, main: groundRun(M.standpipeX), branch: groundRun(L.standpipeX) },
    { name: 'rotary hose', owner: /^MudSystem\/RotaryHose$/, main: R([M.standpipeX - 0.5, M.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [M.hoseInlet[2] - 0.5, M.standpipeZ + 0.5]), branch: R([L.standpipeX - 0.5, L.hoseInlet[0] + 0.5], [q - 1, L.standpipeTopY + 1], [L.standpipeZ - 0.5, L.hoseInlet[2] + 0.5]) },
    { name: 'top drive hose inlet', owner: /^Rig\/HoistingAssembly\/TopDrive$/, main: inlet(M.hoseInlet), branch: inlet(L.hoseInlet) },
    { name: 'mousehole collar (stand building)', owner: /^Rig\/Substructure$/, main: mousehole, branch: mousehole },
  ];
}
function movedOnPurpose(rules, side, box, owner) {
  const inside = (r) => r && box[0] >= r.x[0] && box[3] <= r.x[1] && box[1] >= r.y[0] && box[4] <= r.y[1] && box[2] >= r.z[0] && box[5] <= r.z[1];
  return rules.find((r) => r.owner.test(owner) && inside(r[side]))?.name ?? null;
}

async function checkStartup(rep) {
  const res = {}, pages = [];
  for (const [who, dir] of [['main', args.main], ['branch', args.branch]]) {
    const srv = await serve(dir); servers.push(srv);
    const pg = await openPage(browser, srv.base); pg.label = `${who} startup`; pages.push(pg);
    await pg.page.waitForTimeout(2000);
    const loadLine = await pg.page.evaluate(() => [...document.querySelectorAll('#ui .status-line')].map((e) => e.textContent).find((t) => /start-up checks/.test(t)));
    const startup = parseStartup(pg.consoleLines);
    const boxes = await pg.page.evaluate(boxesRun);
    const owned = await pg.page.evaluate(`(${ownedBoxes.toString()})()`);
    res[who] = { loadLine, startup, boxes, owned };
    await pg.close();
  }
  rep.data = { main: { ...res.main, owned: undefined, boxes: { ...res.main.boxes, boxes: undefined, count: res.main.boxes.boxes.length / 6 } }, branch: { ...res.branch, owned: undefined, boxes: { ...res.branch.boxes, boxes: undefined, count: res.branch.boxes.boxes.length / 6 } } };
  const m = res.main.startup, b = res.branch.startup;
  // Every check on the branch passes, and every check on main, matched by name (the text before the
  // detail), is still on the branch. Checks added since main are allowed and printed by name.
  const nameOf = (r) => r.text.split(' — ')[0];
  const bNames = new Set(b.map(nameOf)), mNames = new Set(m.map(nameOf));
  const missing = [...mNames].filter((n) => !bNames.has(STARTUP_REWRITES[n] ?? n));
  const rewrittenTo = new Set([...mNames].map((n) => STARTUP_REWRITES[n]).filter(Boolean));
  const added = [...bNames].filter((n) => !mNames.has(n) && !rewrittenTo.has(n));
  const rewrites = [...mNames].filter((n) => STARTUP_REWRITES[n]).map((n) => ({ main: n, branch: STARTUP_REWRITES[n], onBranch: bNames.has(STARTUP_REWRITES[n]) }));
  rep.data.startupNames = { missingFromBranch: missing, addedSinceMain: added, rewrites };
  for (const w of rewrites) console.log(`INFO  start-up check rewritten under S7-11: "${w.main}" is now "${w.branch}" (${w.onBranch ? 'present' : 'MISSING'})`);
  for (const n of added) console.log(`INFO  start-up check added since main: ${n}`);
  rep.crit('S4-10 start-up checks all pass in the built page, and every check on main is still there', b.length > 0 && m.length > 0 && b.every((r) => r.pass) && missing.length === 0 && bNames.size === b.length,
    `${b.filter((r) => r.pass).length} of ${b.length} pass (main ${m.filter((r) => r.pass).length} of ${m.length}); ${missing.length} of main's missing, ${rewrites.length} rewritten under S7-11, ${added.length} added since main; "${res.branch.loadLine}"`,
    [...b.filter((r) => !r.pass).map((r) => `FAIL ${r.text}`), ...missing.map((n) => `missing: ${n}`), ...(bNames.size !== b.length ? ['two branch checks share a name'] : [])].join(' | '));
  const diffs = [];
  for (let i = 0; i < Math.max(m.length, b.length); i++) if (!m[i] || !b[i] || m[i].text !== b[i].text) diffs.push(`main: ${m[i]?.text ?? '-'}  branch: ${b[i]?.text ?? '-'}`);
  rep.crit('S4-10 detail text of every start-up check identical to main', diffs.length === 0 && m.length > 0, `${diffs.length} differ of ${m.length}`, diffs.slice(0, 3).join(' | '));
  const truck = b.find((r) => /Truck routes/.test(r.text));
  rep.data.truckRoutes = { main: m.find((r) => /Truck routes/.test(r.text))?.text, branch: truck?.text };
  const nm = res.main.boxes.boxes.length / 6, nbx = res.branch.boxes.boxes.length / 6;
  const mm = matchBoxes(res.main.boxes.boxes, res.branch.boxes.boxes);
  rep.crit('S4-10 collectBoxes over the obstacle roots gives the same boxes as main within 0.01 m', nm > 0 && nbx === nm && mm.unmatched === 0 && mm.extra === 0,
    `main ${nm} boxes (the contract's ${BASE.boxesOnMain} is the smoke scene, which has no Deadline beam), branch ${nbx}; ${mm.unmatched} of main's not matched, ${mm.extra} extra; worst match ${mm.worst.toFixed(4)} m; arrays seen main ${res.main.boxes.arrays.join('/')}, branch ${res.branch.boxes.arrays.join('/')}`,
    mm.examples.length ? `unmatched e.g. ${mm.examples.join(' ; ')}` : '');
  // Replacement for the comparison above (superseded): every box that differs from main must belong
  // to equipment stage 7 moved on purpose. The owner list must line up box for box with the array
  // the start-up checks used, so the owners describe exactly the boxes compared.
  const aligned = (who) => {
    const A = res[who].boxes.boxes, O = res[who].owned;
    if (O.boxes.length !== A.length || O.owners.length !== A.length / 6) return false;
    for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - O.boxes[i]) > 1e-9) return false;
    return true;
  };
  const rules = movedOnPurposeRules();
  const tally = {}, stray = [];
  const sort = (side, idx, flat, owners) => {
    for (const i of idx) {
      const bx = flat.slice(i * 6, i * 6 + 6), owner = owners[i];
      const rule = movedOnPurpose(rules, side, bx, owner);
      const key = `${side === 'main' ? 'unmatched' : 'extra'} | ${rule ?? 'NOT MOVED ON PURPOSE'} | ${owner}`;
      tally[key] = (tally[key] || 0) + 1;
      if (!rule && stray.length < 8) stray.push(`${side === 'main' ? 'main' : 'branch'} ${owner} ${bx.map((v) => v.toFixed(2)).join(',')}`);
    }
  };
  const alignedBoth = aligned('main') && aligned('branch');
  if (alignedBoth) {
    sort('main', mm.unmatchedIdx, res.main.boxes.boxes, res.main.owned.owners);
    sort('branch', mm.extraIdx, res.branch.boxes.boxes, res.branch.owned.owners);
  }
  rep.data.movedBoxes = tally;
  for (const [k, n] of Object.entries(tally).sort()) console.log(`INFO  ${String(n).padStart(4)}  ${k}`);
  const strayCount = Object.entries(tally).filter(([k]) => k.includes('NOT MOVED ON PURPOSE')).reduce((t, [, n]) => t + n, 0);
  rep.crit('S4-10 every box that differs from main belongs to equipment stage 7 moved on purpose', nm > 0 && nbx > 0 && alignedBoth && strayCount === 0,
    `${mm.unmatched} unmatched and ${mm.extra} extra boxes; ${strayCount} outside the moved equipment; owners line up with the start-up check boxes on both builds ${alignedBoth}`,
    stray.join(' | '));
  reportErrors(rep, 'startup', pages);
}

/* ================================================================== */
/*  S4-13: texture-free picture comparison                            */
/* ================================================================== */
// Test-side copy of the far-shadow split, used on main only to build the allowed mask: each
// instanced plant, tree, rock and termite mound mesh is shown as two copies, instances within 60 m
// of the pad edge casting a shadow and the rest not (insidePad(x, z, 60) from src/site/terrain.js,
// pad 110 m by 90 m from src/layout.js).
function addSplitHelpers() {
  const S = window.__s4;
  const PAD_HALF_X = 55, PAD_HALF_Z = 45, MARGIN = 60;
  // the five instanced meshes of inputs.S4-08, by geometry and allocated instance count
  const KINDS = { IcosahedronGeometry: [1300, 390], CylinderGeometry: [130], DodecahedronGeometry: [260], ConeGeometry: [70] };
  let made = [];
  S.splitFarShadows = () => {
    const env = window.rig.env.group, found = [];
    const targets = [];
    env.traverse((o) => { if (o.isInstancedMesh && o.castShadow && o.frustumCulled === false && (KINDS[o.geometry.type] || []).includes(o.instanceMatrix.count) && !o.userData.shadowKind && o.visible) targets.push(o); });
    for (const o of targets) {
      const M = o.matrixWorld.constructor, m = new M(), wm = new M();
      const near = [], far = [];
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m); wm.multiplyMatrices(o.matrixWorld, m);
        const x = wm.elements[12], z = wm.elements[14];
        (Math.abs(x) < PAD_HALF_X + MARGIN && Math.abs(z) < PAD_HALF_Z + MARGIN ? near : far).push(i);
      }
      const C = o.constructor, col = o.instanceColor ? window.rig.scene.fog.color.clone() : null;
      for (const [list, cast] of [[near, true], [far, false]]) {
        const c = new C(o.geometry, o.material, Math.max(1, list.length));
        c.count = list.length;
        list.forEach((from, to) => { o.getMatrixAt(from, m); c.setMatrixAt(to, m); if (col) { o.getColorAt(from, col); c.setColorAt(to, col); } });
        c.castShadow = cast; c.receiveShadow = o.receiveShadow; c.frustumCulled = false;
        c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
        o.parent.add(c);
        made.push(c);
      }
      o.visible = false;
      found.push({ geometry: o.geometry.type, count: o.count, near: near.length, far: far.length, hidden: o });
    }
    S._split = found;
    return found.map(({ hidden, ...f }) => f);
  };
  S.unsplitFarShadows = () => {
    for (const c of made) { c.parent.remove(c); c.dispose(); }
    made = [];
    for (const f of S._split || []) f.hidden.visible = true;
    S._split = [];
  };
}

function gradingViews(phone) {
  if (phone) return [['overview', 11], ['floor', 11], ['overview', LOW_SUN], ['floor', LOW_SUN], ['overview', 22], ['floor', 22]];
  return [...PRESETS.map((p) => [p, 11]), ['overview', LOW_SUN], ['floor', LOW_SUN], ['overview', 22], ['floor', 22]];
}
const viewName = (id, h, phone) => `${phone ? 'phone' : 'desktop'}-${id}-${h === 11 ? '1100' : h === 22 ? '2200' : '1724'}`;
const saveRaw = (file, f) => fs.writeFileSync(file, zlib.gzipSync(Buffer.from(JSON.stringify({ w: f.w, h: f.h })+ '\n' + f.data)));
const loadRaw = (file) => { const s = zlib.gunzipSync(fs.readFileSync(file)).toString(); const i = s.indexOf('\n'); return { ...JSON.parse(s.slice(0, i)), data: s.slice(i + 1) }; };

async function checkPicture(rep) {
  const forms = args.shadows === 'off' ? [false] : args.shadows === 'on' ? [true] : [true, false];
  const dir = path.join(OUT, 'picture');
  fs.mkdirSync(dir, { recursive: true });
  const pages = [];
  const mainSrv = await serve(args.main); servers.push(mainSrv);
  const brSrv = await serve(args.branch); servers.push(brSrv);
  rep.data.split = {};
  for (const phone of [false, true]) {
    const views = gradingViews(phone);
    // main: the picture, then the same views with far shadows split off for the mask
    const pm = await openPage(browser, mainSrv.base, { phone, seed: 20261223 }); pm.label = `main picture ${phone ? 'phone' : 'desktop'}`; pages.push(pm);
    await pm.page.evaluate(addSplitHelpers);
    await pm.page.evaluate(() => { window.__s4.common(); window.__s4.noTextures(); });
    for (const shadows of forms) for (const [id, h] of views) {
      const f = await pm.page.evaluate(({ id, h, shadows }) => { window.__s4.setView(id, h, shadows); return window.__s4.readFrame(); }, { id, h, shadows });
      saveRaw(path.join(dir, `${viewName(id, h, phone)}-${shadows ? 'on' : 'off'}-main.gz`), f);
    }
    rep.data.split[phone ? 'phone' : 'desktop'] = await pm.page.evaluate(() => window.__s4.splitFarShadows());
    for (const shadows of forms) for (const [id, h] of views) {
      const f = await pm.page.evaluate(({ id, h, shadows }) => { window.__s4.setView(id, h, shadows); return window.__s4.readFrame(); }, { id, h, shadows });
      saveRaw(path.join(dir, `${viewName(id, h, phone)}-${shadows ? 'on' : 'off'}-mask.gz`), f);
    }
    await pm.close();
    log('main frames done', phone ? 'phone' : 'desktop');
    const pb = await openPage(browser, brSrv.base, { phone, seed: 20261223 }); pb.label = `branch picture ${phone ? 'phone' : 'desktop'}`; pages.push(pb);
    await pb.page.evaluate(() => { window.__s4.common(); window.__s4.noTextures(); });
    for (const shadows of forms) for (const [id, h] of views) {
      const f = await pb.page.evaluate(({ id, h, shadows }) => { window.__s4.setView(id, h, shadows); return window.__s4.readFrame(); }, { id, h, shadows });
      const name = `${viewName(id, h, phone)}-${shadows ? 'on' : 'off'}`;
      const M = frameBuf(loadRaw(path.join(dir, `${name}-main.gz`)));
      const K = frameBuf(loadRaw(path.join(dir, `${name}-mask.gz`)));
      const Bf = frameBuf(f);
      const mask = changedMask(M, K);
      const limit = id === 'top' && !phone ? 16 : 6;
      const c = compareFrames(M, Bf, mask.m, limit);
      rep.data[name] = { ...c, maskPixels: mask.count };
      writePng(path.join(dir, `${name}-main.png`), M.w, M.h, M.px);
      writePng(path.join(dir, `${name}-branch.png`), Bf.w, Bf.h, Bf.px);
      writeDiffPng(path.join(dir, `${name}-diff.png`), M, Bf, mask.m);
      rep.crit(`S4-13 shadows ${shadows ? 'on' : 'off'} ${name.replace(/-(on|off)$/, '')}`, c.ok,
        `worst 16x16 block ${c.worstBlock} (limit ${limit}) at ${JSON.stringify(c.worstBlockAtTopLeft)}, ${c.pctOver32}% of pixels over 32 (limit 0.05%), mask ${mask.count} px, ${c.differingPixels} px differ`);
    }
    await pb.close();
  }
  const d = rep.data.split.desktop || [];
  log('mask split on main:', JSON.stringify(d));
  rep.crit('S4-13 mask built from main (five instanced plant, tree, rock and mound meshes split)', d.length === 5, d.map((x) => `${x.geometry} ${x.near} near of ${x.count}`).join(', '));
  reportErrors(rep, 'picture', pages);
}

/* ================================================================== */
/*  S4-14: long mast shadow                                           */
/* ================================================================== */
async function longShadowRun({ widen }) {
  const S = window.__s4, a = window.rigApp, rig = window.rig, r = a.renderer, scene = rig.scene, cam = a.camera;
  S.common();
  document.getElementById('ui').style.display = 'none';
  const hint = document.getElementById('hint'); if (hint) hint.style.display = 'none';
  S.setView('overview', 17.4, true);
  let sun = null;
  scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow && !sun) sun = o; });
  // Read the light direction before anything can move the light or its target.
  scene.updateMatrixWorld(true);
  const V = cam.position.constructor;
  const lp = new V().setFromMatrixPosition(sun.matrixWorld), tp = new V().setFromMatrixPosition(sun.target.matrixWorld);
  const dir = lp.clone().sub(tp).normalize();
  const elevation = Math.asin(dir.y) * 180 / Math.PI;
  // crown top height from the crown's world bounds
  const crown = rig.mast.crown;
  let top = -Infinity;
  crown.traverse((o) => { if (!o.geometry) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); top = Math.max(top, bb.max.y); });
  if (widen) {
    // calibration only: main's shadow camera widened over the whole line (from the test side)
    const sc = sun.shadow.camera;
    sun.target.position.set(175, 0, -12);
    sun.position.copy(sun.target.position).addScaledVector(dir, 260);
    sc.left = -200; sc.right = 200; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 600;
    sun.target.updateMatrixWorld(); sc.updateProjectionMatrix();
  }
  // check camera: straight down from 260 m above (175, 0, -12), 45 degree field of view
  cam.fov = 45; cam.updateProjectionMatrix();
  a.cameraRig.active = false;
  a.controls.target.set(175, 0, -12);
  cam.position.set(175, 260, -12.01);
  cam.lookAt(175, 0, -12);
  a.controls.update();
  cam.updateMatrixWorld();
  await S.release(1);              // one real frame, so anything the app does per frame has run
  if (widen) { sun.target.position.set(175, 0, -12); sun.position.copy(sun.target.position).addScaledVector(dir, 260); sun.target.updateMatrixWorld(); }
  const camPos = cam.position.toArray();
  const along = new V(-dir.x, 0, -dir.z).normalize(), side = new V(-along.z, 0, along.x);
  const length = top / Math.tan(Math.asin(dir.y));
  const gl = r.getContext();
  r.render(scene, cam);
  const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, buf = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  const sp = (q) => { const n = q.clone().project(cam); return [Math.round((n.x + 1) / 2 * W), Math.round((1 - n.y) / 2 * H)]; };
  const lum = ([x, y]) => {
    let t = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = x + i, Y = H - 1 - (y + j);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const k = (Y * W + X) * 4; t += 0.2126 * buf[k] + 0.7152 * buf[k + 1] + 0.0722 * buf[k + 2]; n++;
    }
    return n === 9 ? t / n : null;
  };
  const samples = [];
  for (let d = 170; d <= 340; d += 10) {
    const c = along.clone().multiplyScalar(d);
    const pc = sp(c), pl = sp(c.clone().addScaledVector(side, 4)), pr = sp(c.clone().addScaledVector(side, -4));
    const lc = lum(pc), ll = lum(pl), lr = lum(pr);
    const darker = lc === null || ll === null || lr === null ? null : 1 - lc / ((ll + lr) / 2);
    samples.push({ d, px: pc, centre: lc, left: ll, right: lr, darkerPct: darker === null ? null : +(100 * darker).toFixed(2), dark: darker !== null && darker >= 0.05 });
  }
  const shot = S.b64(buf);
  return { sunDir: dir.toArray(), elevation, crownTop: top, length, camera: camPos, shadowMaps: S.env().shadowMaps, samples, frame: { w: W, h: H, data: shot } };
}

async function checkLongShadow(rep) {
  const runs = [['branch', args.branch, false]];
  if (args.main) runs.push(['main', args.main, false]);
  if (args.main && args.calibrate) runs.push(['main-widened', args.main, true]);
  const pages = [];
  for (const [who, dir, widen] of runs) {
    const srv = await serve(dir); servers.push(srv);
    const pg = await openPage(browser, srv.base); pg.label = `${who} longshadow`; pages.push(pg);
    const r = await pg.page.evaluate(longShadowRun, { widen });
    await pg.close();
    const f = frameBuf(r.frame);
    writePng(path.join(OUT, `longshadow-${who}.png`), f.w, f.h, f.px);
    delete r.frame;
    const all = r.samples.filter((s) => s.dark).length, tip = r.samples.filter((s) => s.d >= 300 && s.dark).length;
    rep.data[who] = { ...r, darkOf18: all, darkOf5: tip };
    const line = `${all} of 18 dark (need 9), ${tip} of 5 from 300 m (need 2); sun ${r.elevation.toFixed(2)} deg up, crown top ${r.crownTop.toFixed(2)} m, shadow ${r.length.toFixed(0)} m`;
    if (who === 'branch') {
      const sane = Math.abs(r.elevation - 8.15) < 0.05 && Math.abs(r.crownTop - 50.43) < 0.05;
      rep.crit('S4-14 method: sun 8.15 deg up and crown top 50.43 m as in the contract', sane, `sun ${r.elevation.toFixed(3)} deg, crown top ${r.crownTop.toFixed(3)} m, direction ${r.sunDir.map((v) => v.toFixed(4)).join(', ')}`);
      rep.crit('S4-14 long mast shadow at 17:24 (desktop)', all >= 9 && tip >= 2, line);
    } else console.log(`INFO  ${who}: ${line}`);
  }
  reportErrors(rep, 'longshadow', pages.filter((p) => p.label.startsWith('branch')));
}

/* ================================================================== */
/*  S4-03, S4-04: shots for the art director                          */
/* ================================================================== */
async function checkShots(rep) {
  const dir = path.join(OUT, 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const pages = [], files = [];
  for (const [who, d] of [['main', args.main], ['branch', args.branch]]) {
    const srv = await serve(d); servers.push(srv);
    for (const phone of [false, true]) {
      const pg = await openPage(browser, srv.base, { phone }); pg.label = `${who} shots ${phone ? 'phone' : 'desktop'}`; pages.push(pg);
      await pg.page.evaluate((phone) => {
        window.__s4.common();
        if (!phone) { document.getElementById('ui').style.display = 'none'; }
        const hint = document.getElementById('hint'); if (hint) hint.style.display = 'none';
      }, phone);
      const views = gradingViews(phone);
      for (const [id, h] of views) {
        await pg.page.evaluate(async ({ id, h }) => { window.__s4.setView(id, h, true); await window.__s4.release(1); }, { id, h });
        const file = path.join(dir, `${viewName(id, h, phone)}-${who}.png`);
        await pg.page.screenshot({ path: file, timeout: 600000 });
        files.push(path.relative(OUT, file));
      }
      await pg.close();
      log(who, phone ? 'phone' : 'desktop', 'shots done');
    }
  }
  rep.data.files = files;
  const per = files.length / 2;
  rep.crit('S4-03/S4-04 before and after shots taken for every grading view', per === gradingViews(false).length + gradingViews(true).length, `${files.length} shots in ${path.relative(process.cwd(), dir) || dir}`);
  reportErrors(rep, 'shots', pages.filter((p) => p.label.startsWith('branch')));
}

/* ================================================================== */
const RUN = { counts: checkCounts, motion: checkMotion, hose: checkHose, labels: checkLabels, seed: checkSeed, startup: checkStartup, picture: checkPicture, longshadow: checkLongShadow, shots: checkShots };
const list = CHECK === 'all' ? CHECKS : [CHECK];
let failed = 0;
const summary = [];
for (const name of list) {
  if (NEEDS_MAIN.has(name) && !args.main) { console.error(`${name} needs --main`); process.exit(2); }
  const rep = new Report(OUT, name);
  log(`== ${name}`);
  try {
    browser = await launch();
    await RUN[name](rep);
  } catch (err) {
    rep.crit(`${name} ran to the end`, false, String(err?.message ?? err).split('\n')[0]);
  } finally {
    await cleanup();
  }
  for (const it of rep.items) {
    const re = SUPERSEDED.find((x) => x.test(it.id));
    if (re) it.superseded = SUPERSEDED_BY_OWNER[String(re)] ?? SUPERSEDED_WHY;
  }
  const file = rep.save();
  const counted = rep.items.filter((r) => !r.superseded);
  const fails = counted.filter((r) => !r.pass);
  const sup = rep.items.filter((r) => r.superseded);
  failed += fails.length;
  summary.push(`${name}: ${counted.length - fails.length}/${counted.length} passed${fails.length ? ` (failed: ${fails.map((f) => f.id).join('; ')})` : ''}${sup.length ? `; ${sup.length} superseded (${sup.filter((r) => r.pass).length} of them passed)` : ''}  ${file}`);
  for (const r of sup) console.log(`SUPERSEDED ${r.pass ? 'pass' : 'fail'}  ${r.id}`);
}
console.log('\n' + summary.join('\n'));
process.exit(failed ? 1 : 0);
