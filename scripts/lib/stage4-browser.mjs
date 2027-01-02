// Shared code for the stage 4 browser checks (scripts/stage4-check.mjs). Serves a built folder on
// 127.0.0.1, opens it in headless Chromium with the frame loop held, and gives the page a small
// library (window.__s4) that follows inputs.common in docs/plans/contracts/stage-4.json: common
// state, views set with cameraRig.flyTo, shadows set with the panel checkbox, one held animation
// frame counted with wrapped WebGL draw calls and renderer.info, and pixels read from the drawing
// buffer. Nothing here changes application code; everything is done from the test side.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';

const DEFAULT_LOAD_MS = 180000;         // software rendering can stall the page for a minute or more
function parseTimeout(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
export const LOAD_MS = parseTimeout(process.env.STAGE4_LOAD_MS, DEFAULT_LOAD_MS);
export const DESKTOP = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
export const PRESETS = ['overview', 'front', 'side', 'top', 'floor', 'pipe', 'mud', 'offices', 'gate'];
export const LOW_SUN = 17.4;            // 17:24
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* ------------------------------------------------------------------ */
/*  Command line, results                                             */
/* ------------------------------------------------------------------ */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

/** Collects pass or fail per criterion and writes them to <out>/<name>.json. */
export class Report {
  constructor(outDir, name) {
    this.outDir = outDir;
    this.name = name;
    this.items = [];
    this.data = {};
    fs.mkdirSync(outDir, { recursive: true });
  }
  crit(id, pass, measured, detail = '') {
    this.items.push({ id, pass: !!pass, measured, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}: ${measured}${detail ? `\n      ${detail}` : ''}`);
  }
  save() {
    const file = path.join(this.outDir, `${this.name}.json`);
    fs.writeFileSync(file, JSON.stringify({ check: this.name, at: new Date().toISOString(), results: this.items, data: this.data }, null, 1));
    return file;
  }
  get failed() { return this.items.filter((r) => !r.pass); }
}

/* ------------------------------------------------------------------ */
/*  Static server and browser                                         */
/* ------------------------------------------------------------------ */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm' };

/** Serve a built folder on 127.0.0.1 at a free port. */
export async function serve(dir) {
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`${root}/index.html not found: give the path of a built folder (npm run build)`);
  const server = http.createServer((req, res) => {
    let p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((ok) => server.close(() => ok())) };
}

export async function launch() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    timeout: 180000,
  });
}

/* ------------------------------------------------------------------ */
/*  Page library: runs before any page script                         */
/* ------------------------------------------------------------------ */
function pageInit(opts) {
  if (opts.seed !== null && opts.seed !== undefined) {
    // same seeded generator on both builds (inputs.S4-13)
    let s = opts.seed >>> 0;
    Math.random = function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // hold requestAnimationFrame: the page's synchronous first frame runs, every later one is held
  const realRaf = window.requestAnimationFrame.bind(window);
  let held = [];
  window.requestAnimationFrame = (cb) => { held.push(cb); return held.length; };
  // collectBoxes is not exposed. The start-up checks in the first frame pass
  // collectBoxes(rig.obstacleRoots) to routeClearance, which filters it, so watch Array filter
  // calls on arrays of Box3 until rigApp is assigned (straight after that first frame).
  const realFilter = Array.prototype.filter;
  const boxArrays = [];
  Array.prototype.filter = function (...x) {
    if (this.length > 100 && this[0] && this[0].isBox3 && !boxArrays.includes(this)) boxArrays.push(this);
    return realFilter.apply(this, x);
  };
  // stop the phone quality stepper as soon as rigApp is assigned and signal page readiness
  let app;
  let resolveReady;
  let readyFired = false;
  const ready = new Promise((ok) => { resolveReady = ok; });
  const signalReady = () => {
    if (readyFired) return;
    if (app && window.rig && window.rig.animator) {
      readyFired = true;
      resolveReady();
      if (typeof window.__s4NotifyReady === 'function') window.__s4NotifyReady();
    }
  };
  Object.defineProperty(window, 'rigApp', {
    configurable: true,
    get() { return app; },
    set(v) {
      app = v;
      if (v && v.quality) v.quality.since = 1e15;
      Array.prototype.filter = realFilter;
      signalReady();
    },
  });
  const S = { draws: 0, counting: false, startupBoxArrays: boxArrays, ready };
  window.__s4 = S;
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const o = C.prototype[f];
      if (!o) continue;
      C.prototype[f] = function () { if (S.counting) S.draws++; return o.apply(this, arguments); };
    }
  }
  S.heldCount = () => held.length;
  /** Release n held animation frames, one real frame each. */
  S.release = (n = 1) => new Promise((done, fail) => {
    const step = (k) => {
      const h = held;
      held = [];
      realRaf((t) => {
        try { for (const cb of h) cb(t); } catch (e) { fail(e); return; }
        if (k > 1) step(k - 1); else setTimeout(done, 0);
      });
    };
    step(n);
  });
  S.app = () => window.rigApp;
  S.checkbox = (re, on) => {
    const lab = [...document.querySelectorAll('#ui label.check')].find((l) => new RegExp(re, 'i').test(l.textContent));
    if (!lab) throw new Error(`panel checkbox ${re} not found`);
    const input = lab.querySelector('input');
    if (on !== undefined && input.checked !== on) {
      input.checked = on;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return input.checked;
  };
  /** inputs.common, after load. */
  S.common = () => {
    const rig = window.rig;
    rig.animator.reset();
    rig.animator.paused = true;
    rig.dayNight.state.auto = false;
    rig.site.time = 0;
    rig.env.update(0, 0);
    rig.thirdParty.update(0, 0);
    S.checkbox('equipment labels', false);
    const trucks = Object.values(rig.traffic.trucks).filter((t) => t.group.visible).length;
    return { trucksOnSite: trucks };
  };
  S.setView = (id, hours, shadows) => {
    const a = window.rigApp, rig = window.rig;
    rig.dayNight.setTime(hours);
    S.checkbox('^\\s*Shadows\\s*$', shadows);
    const p = a.presets.find((x) => x.id === id);
    if (!p) throw new Error(`preset ${id} not found`);
    a.cameraRig.flyTo(p, 0.01);
    a.cameraRig.update(1);
    a.controls.update();
  };
  const TYPES = { 0: 'BasicShadowMap', 1: 'PCFShadowMap', 2: 'PCFSoftShadowMap', 3: 'VSMShadowMap' };
  S.env = () => {
    const a = window.rigApp, r = a.renderer, maps = [];
    window.rig.scene.traverse((o) => {
      if (o.isLight && o.castShadow && o.shadow) maps.push({ light: o.name || o.type, mapSize: [o.shadow.mapSize.x, o.shadow.mapSize.y], allocated: o.shadow.map ? [o.shadow.map.width, o.shadow.map.height] : null });
    });
    return {
      viewport: [innerWidth, innerHeight], pixelRatio: r.getPixelRatio(), devicePixelRatio,
      drawingBuffer: [r.getContext().drawingBufferWidth, r.getContext().drawingBufferHeight],
      coarsePointer: matchMedia('(pointer: coarse)').matches,
      shadowEnabled: r.shadowMap.enabled, shadowType: TYPES[r.shadowMap.type] ?? r.shadowMap.type, shadowMaps: maps,
      quality: { ...a.quality },
    };
  };
  /** Render once to compile, then count exactly one released animation frame. */
  S.countFrame = async () => {
    const a = window.rigApp, r = a.renderer, info = r.info;
    r.render(window.rig.scene, a.camera);
    const sm = r.shadowMap, orig = sm.render, passes = [];
    sm.render = function (lights) { const d0 = S.draws; const res = orig.apply(this, arguments); if (sm.enabled && lights && lights.length) passes.push(S.draws - d0); return res; };
    info.autoReset = false;
    info.reset();
    const f0 = info.render.frame;
    S.draws = 0;
    S.counting = true;
    try { await S.release(1); } finally {
      S.counting = false;
      sm.render = orig;
    }
    const out = { webglDraws: S.draws, infoCalls: info.render.calls, triangles: info.render.triangles, framesRendered: info.render.frame - f0, shadowPassDraws: passes, env: S.env() };
    info.autoReset = true;
    return out;
  };
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  S.b64 = b64;
  /** One render of the held frame, then readPixels from the drawing buffer (bottom row first). */
  S.readFrame = (camera) => {
    const a = window.rigApp, r = a.renderer, gl = r.getContext();
    r.render(window.rig.scene, camera || a.camera);
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { w, h, data: b64(px) };
  };
  /** inputs.S4-13: every material's map and bumpMap set to null. */
  S.noTextures = () => {
    let n = 0;
    window.rig.scene.traverse((o) => {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        let changed = false;
        if (m.map) { m.map = null; changed = true; }
        if (m.bumpMap) { m.bumpMap = null; changed = true; }
        if (changed) { m.needsUpdate = true; n++; }
      }
    });
    return n;
  };
  /** Stable key for an object: names (or types) down from the scene, with an index among like-named siblings. */
  S.keyOf = (o) => {
    const parts = [];
    let p = o;
    while (p && p.parent) {
      const nm = p.name || p.type;
      let idx = 0;
      for (const sib of p.parent.children) { if (sib === p) break; if ((sib.name || sib.type) === nm) idx++; }
      parts.unshift(idx ? `${nm}#${idx}` : nm);
      p = p.parent;
    }
    return parts.join('/');
  };
  S.effVisible = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  S.tris = (o) => {
    const g = o.geometry;
    if (!g || !g.attributes || !g.attributes.position) return 0;
    const n = g.index ? g.index.count : g.attributes.position.count;
    const per = o.isMesh ? n / 3 : 0;
    return per * (o.isInstancedMesh ? o.count : 1);
  };
}

/** Open a fresh context and page, load the app, wait for the first frame and start-up checks.
 * `init` (optional) is one more script run before any page script, after the library above. */
export async function openPage(browser, base, { phone = false, seed = null, init = null, initArg = null, timeout = LOAD_MS } = {}) {
  const loadMs = parseTimeout(timeout, LOAD_MS);
  const ctx = await browser.newContext(phone ? PHONE : DESKTOP);
  const page = await ctx.newPage();
  page.setDefaultTimeout(loadMs);
  const errors = [];
  const consoleLines = [];
  page.on('pageerror', (e) => errors.push(String(e?.message ?? e).slice(0, 300)));
  page.on('console', async (m) => {
    // keep arrival order: take the slot now, fill the arguments when they arrive
    const slot = { type: m.type(), args: [m.text()] };
    consoleLines.push(slot);
    try { slot.args = await Promise.all(m.args().map((h) => h.jsonValue().catch(() => null))); } catch { /* keep the text */ }
  });
  let resolveReady;
  let rejectReady;
  const readyPromise = new Promise((ok, fail) => { resolveReady = ok; rejectReady = fail; });
  const onClose = () => rejectReady(new Error('Page closed before window.rigApp became ready'));
  const onCrash = () => rejectReady(new Error('Page crashed before window.rigApp became ready'));
  page.once('close', onClose);
  page.once('crash', onCrash);
  try {
    await page.exposeFunction('__s4NotifyReady', () => resolveReady());
    await page.addInitScript(pageInit, { seed });
    if (init) await page.addInitScript(init, initArg);
    const startedAt = Date.now();
    await page.goto(base, { waitUntil: 'load', timeout: loadMs });
    const remaining = Math.max(1, loadMs - (Date.now() - startedAt));
    let timer;
    try {
      await Promise.race([
        readyPromise,
        new Promise((_, fail) => {
          timer = setTimeout(() => fail(new Error(`Timed out after ${loadMs} ms waiting for window.rigApp readiness`)), remaining);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    return { ctx, page, errors, consoleLines, close: () => ctx.close().catch(() => {}) };
  } catch (err) {
    await ctx.close().catch(() => {});
    throw err;
  } finally {
    page.off('close', onClose);
    page.off('crash', onCrash);
  }
}

/* ------------------------------------------------------------------ */
/*  Pixels                                                            */
/* ------------------------------------------------------------------ */
export const frameBuf = (f) => ({ w: f.w, h: f.h, px: Buffer.from(f.data, 'base64') });
const lum = (P, i) => 0.2126 * P[i] + 0.7152 * P[i + 1] + 0.0722 * P[i + 2];

/** Allowed mask: pixels that differ at all between two frames. */
export function changedMask(A, B) {
  const n = A.w * A.h, m = new Uint8Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    if (A.px[k] !== B.px[k] || A.px[k + 1] !== B.px[k + 1] || A.px[k + 2] !== B.px[k + 2]) { m[i] = 1; count++; }
  }
  return { m, count };
}

/** S4-13 comparison: 16x16 block mean luminance outside the mask, and pixels over 32 in any channel. */
export function compareFrames(main, branch, mask = null, blockLimit = 6) {
  if (main.w !== branch.w || main.h !== branch.h) return { ok: false, error: `size ${main.w}x${main.h} vs ${branch.w}x${branch.h}` };
  const { w, h } = main, bs = 16;
  let outside = 0, over32 = 0, differing = 0;
  for (let i = 0; i < w * h; i++) {
    const k = i * 4;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(main.px[k + c] - branch.px[k + c]));
    if (d > 0) differing++;
    if (mask && mask[i]) continue;
    outside++;
    if (d > 32) over32++;
  }
  let worst = 0, worstAt = null, blocksOver = 0;
  for (let by = 0; by < h; by += bs) for (let bx = 0; bx < w; bx += bs) {
    let sa = 0, sb = 0, n = 0;
    for (let y = by; y < Math.min(h, by + bs); y++) for (let x = bx; x < Math.min(w, bx + bs); x++) {
      const i = y * w + x;
      if (mask && mask[i]) continue;
      sa += lum(main.px, i * 4); sb += lum(branch.px, i * 4); n++;
    }
    if (!n) continue;
    const d = Math.abs(sa - sb) / n;
    if (d > blockLimit) blocksOver++;
    // y is counted from the bottom row (readPixels order); report it from the top
    if (d > worst) { worst = d; worstAt = [bx, h - Math.min(h, by + bs)]; }
  }
  const pctOver32 = outside ? (100 * over32) / outside : 0;
  return {
    ok: worst <= blockLimit && pctOver32 <= 0.05, worstBlock: +worst.toFixed(2), worstBlockAtTopLeft: worstAt, blocksOver, blockLimit,
    pctOver32: +pctOver32.toFixed(4), pixelsOutsideMask: outside, maskPixels: mask ? w * h - outside : 0, differingPixels: differing,
  };
}

/** Write RGBA pixels (readPixels order, bottom row first) as a PNG. */
export function writePng(file, w, h, px, { flip = true } = {}) {
  const stride = w * 4, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = flip ? h - 1 - y : y;
    raw[y * (stride + 1)] = 0;
    px.copy(raw, y * (stride + 1) + 1, row * stride, (row + 1) * stride);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

/** Difference image: grey copy of main with changed pixels in red and masked pixels in blue. */
export function writeDiffPng(file, main, branch, mask) {
  const out = Buffer.alloc(main.px.length);
  for (let i = 0; i < main.w * main.h; i++) {
    const k = i * 4;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(main.px[k + c] - branch.px[k + c]));
    const g = lum(main.px, k) * 0.4;
    if (mask && mask[i]) { out[k] = g; out[k + 1] = g; out[k + 2] = Math.min(255, g + 90); }
    else if (d > 0) { out[k] = Math.min(255, 120 + d * 4); out[k + 1] = g * 0.3; out[k + 2] = g * 0.3; }
    else { out[k] = g; out[k + 1] = g; out[k + 2] = g; }
    out[k + 3] = 255;
  }
  writePng(file, main.w, main.h, out);
}
