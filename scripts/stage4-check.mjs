// Stage 4 browser checks (docs/plans/contracts/stage-4.json). Run by hand against production builds;
// not part of CI. Each check serves the built folders on 127.0.0.1, opens them in headless Chromium
// with the frame loop held, follows the contract's inputs exactly, prints PASS or FAIL per criterion
// with the measured value, writes JSON (and pictures) to the output folder, and exits 1 on any failure.
//
//   node scripts/stage4-check.mjs <check> --main <built main folder> --branch <built branch folder> --out <folder>
//
// Checks:
//   counts      S4-01  draw calls for one animation frame on the branch, all views, shadows on and off
//   hose        S4-06  hose run on the branch: geometry identity, ring ends, memory counts, and
//                      merged originals left in the scene (M18)
//   labels      S4-07  label work while hidden, label positions while shown
//   seed        S4-09  two fresh loads of the branch: canvas textures and the held frame
//   startup     S4-10  start-up checks and moved-equipment box rules compared with main
//   longshadow  S4-14  mast shadow at 17:24 seen from a check camera (--calibrate also measures
//                      main with its shadow camera widened over the whole line, from the test side)
//   shots       S4-04  before (main) and after (branch) shots of every grading view for the art director
//   all         every check above in turn
// Every check also reports uncaught page errors (S4-10). Checks that need only the branch (counts,
// hose, labels, seed, and longshadow without --main) ignore --main. Browser: set CHROMIUM_PATH to a
// Chromium or chrome-headless-shell binary, otherwise Playwright's own installed browser is used.
import fs from 'node:fs';
import path from 'node:path';
import {
  parseArgs, Report, serve, launch, openPage, frameBuf, writePng,
  PRESETS, LOW_SUN, log,
} from './lib/stage4-browser.mjs';
import { findMergedLeftovers } from './lib/merge-leftovers.mjs';
import { ownedBoxes } from './lib/box-owners.mjs';
import { matchBoxes, movedOnPurposeRules, movedOnPurpose, movedEquipmentFails } from './lib/moved-equipment.mjs';

const args = parseArgs(process.argv.slice(2));
const CHECK = args._[0];
const CHECKS = ['counts', 'hose', 'labels', 'seed', 'startup', 'longshadow', 'shots'];
const NEEDS_MAIN = new Set(['startup', 'shots']);
if (!CHECK || (CHECK !== 'all' && !CHECKS.includes(CHECK)) || !args.branch || !args.out) {
  console.error('usage: node scripts/stage4-check.mjs <' + [...CHECKS, 'all'].join('|') + '> --main <dir> --branch <dir> --out <dir> [--calibrate]');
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

// Locked values from the contract, except the label count (see labelCountFromSource).
const BASE = {
  desktop: { mapSize: 4096, type: 'PCFSoftShadowMap', callsLimit: 900 },
  phone: { mapSize: 2048, type: 'PCFShadowMap', callsLimit: 600 },
  labels: labelCountFromSource(),
  canvasTextures: 24,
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
/*  S4-01: one animation frame                                        */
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
  const brSrv = await serve(args.branch); servers.push(brSrv);
  const b = await measureCounts(brSrv.base, 'branch');
  rep.data.branch = b.out;
  for (const device of ['desktop', 'phone']) {
    const want = BASE[device];
    const bad = [];
    for (const [k, r] of Object.entries(b.out[device])) {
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
    if (b.out[device].common.trucksOnSite) bad.push(`${b.out[device].common.trucksOnSite} truck on site`);
    const one = b.out[device]['overview/on'];
    rep.crit(`S4-01 method valid (branch ${device})`, bad.length === 0,
      `viewport ${one.env.viewport.join('x')}, pixel ratio ${one.env.pixelRatio}, coarse pointer ${one.env.coarsePointer}, shadow maps ${one.env.shadowMaps.map((s) => s.mapSize.join('x')).join(', ')}, ${one.env.shadowType}`,
      bad.slice(0, 6).join(' | '));
  }
  // S4-01: absolute limits on the branch
  for (const device of ['desktop', 'phone']) {
    const r = b.out[device]['overview/on'];
    const ok = r.webglDraws <= BASE[device].callsLimit && r.webglDraws === r.infoCalls && r.framesRendered === 1 && r.env.shadowEnabled && !r.env.quality.shadowsOff;
    rep.crit(`S4-01 ${device} overview 11:00 shadows on, ${BASE[device].callsLimit} or fewer draw calls`, ok,
      `${r.webglDraws} WebGL draws (renderer.info ${r.infoCalls}, shadow passes ${JSON.stringify(r.shadowPassDraws)}), ${r.env.viewport.join('x')}, maps ${r.env.shadowMaps.map((s) => s.mapSize.join('x')).join(', ')}`);
  }
  reportErrors(rep, 'counts', b.pages);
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
    // opt-in: write the owner-labelled boxes of each build, to work on the moved-equipment rules offline
    if (process.env.S4_DUMP_OWNED) fs.writeFileSync(`${process.env.S4_DUMP_OWNED}.${who}.json`, JSON.stringify(owned));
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
  const truck = b.find((r) => /Truck routes/.test(r.text));
  rep.data.truckRoutes = { main: m.find((r) => /Truck routes/.test(r.text))?.text, branch: truck?.text };
  const nm = res.main.boxes.boxes.length / 6, nbx = res.branch.boxes.boxes.length / 6;
  const mm = matchBoxes(res.main.boxes.boxes, res.branch.boxes.boxes);
  // Every box that differs from main must belong to equipment stage 7 moved on purpose. The owner
  // list must line up box for box with the array the start-up checks used, so the owners describe
  // exactly the boxes compared.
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
  // fix round 1: inside each rule, the branch's boxes match what src/layout.js predicts (count and positions)
  // main's side too: each rule's main region holds what main's code drew, and a rule for removed
  // equipment holds no main box that is still on the branch (matched = main boxes matchBoxes paired)
  const unm = new Set(mm.unmatchedIdx), matchedMain = new Set();
  for (let i = 0; i < nm; i++) if (!unm.has(i)) matchedMain.add(i);
  const layoutFails = alignedBoth ? movedEquipmentFails(rules, res.branch.owned, res.main.owned, matchedMain) : ['owners do not line up'];
  rep.crit('S4-10 the moved equipment on the branch has the count and positions src/layout.js predicts, rule by rule', nbx > 0 && layoutFails.length === 0,
    `${rules.filter((r) => r.expect && r.branch).length} rules compared with src/layout.js; ${layoutFails.length} differ`, layoutFails.join(' | '));
  reportErrors(rep, 'startup', pages);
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
/*  S4-04: shots for the art director                                 */
/* ================================================================== */
function gradingViews(phone) {
  if (phone) return [['overview', 11], ['floor', 11], ['overview', LOW_SUN], ['floor', LOW_SUN], ['overview', 22], ['floor', 22]];
  return [...PRESETS.map((p) => [p, 11]), ['overview', LOW_SUN], ['floor', LOW_SUN], ['overview', 22], ['floor', 22]];
}
const viewName = (id, h, phone) => `${phone ? 'phone' : 'desktop'}-${id}-${h === 11 ? '1100' : h === 22 ? '2200' : '1724'}`;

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
  rep.crit('S4-04 before and after shots taken for every grading view', per === gradingViews(false).length + gradingViews(true).length, `${files.length} shots in ${path.relative(process.cwd(), dir) || dir}`);
  reportErrors(rep, 'shots', pages.filter((p) => p.label.startsWith('branch')));
}

/* ================================================================== */
const RUN = { counts: checkCounts, hose: checkHose, labels: checkLabels, seed: checkSeed, startup: checkStartup, longshadow: checkLongShadow, shots: checkShots };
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
  const file = rep.save();
  const fails = rep.failed;
  failed += fails.length;
  summary.push(`${name}: ${rep.items.length - fails.length}/${rep.items.length} passed${fails.length ? ` (failed: ${fails.map((f) => f.id).join('; ')})` : ''}  ${file}`);
}
console.log('\n' + summary.join('\n'));
process.exit(failed ? 1 : 0);
