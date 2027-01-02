// Stage 7 panel browser check (contract S7-10, draw calls for S7-12). Against the production build
// (dist/, built by npm run check:browser), at 1280x720 and at 390x844 with touch:
//   S7-10 line:     on every frame of the app's frame loop in every mode the panel line is present and
//                   not empty, names the running activity (LAYOUT.activities[state.activity].name),
//                   states the factor timeFactor x sim speed at its shown precision (real time for Idle,
//                   Live and Stopped, and while Idle hoists by hand), says paused while paused, and
//                   follows an activity change within 0.5 s of simulated time.
//   S7-10 readouts: bit depth, hole depth, flow, standpipe pressure and trip tank volume, with units,
//                   match the state to their shown precision on every frame; in the viewport without
//                   scrolling the panel, not clipped or covered, text at least 12 px, contrast at least
//                   4.5 to 1, with the panel open and closed (the phone sheet starts closed).
//   S7-10 notices:  a refusal and a halt reach the panel as plain text.
//   S7-12 counts:   WebGL draw calls for one frame at overview, 11:00, shadows on, counted as stage 4
//                   does (scripts/lib/stage4-browser.mjs): 440 or fewer on desktop, 560 or fewer on phone.
// The long runs drive the app's own frame function with a held clock: each frame advances the clock by
// 1/fps s and runs main.js's frame (animator, site, camera, labels, panel). The WebGL draw is skipped in
// those frames to keep the run short on software rendering; a few frames of every run are fully
// rendered. Measured factors against the table are in scripts/frame-tick-check.mjs, which drives the
// same ModeController.frame route. Fails on a missing element, no readings or a run with no frames.
//   node scripts/stage7-browser-check.mjs [--dist dist] [--out .stage/7/browser] [--keep-out] [--only desktop|phone]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, Report, serve, launch, openPage, log } from './lib/stage4-browser.mjs';
import { LAYOUT } from '../src/layout.js';
import { RigFeed } from './lib/rig-feed.mjs';

const args = parseArgs(process.argv.slice(2));
const DIST = path.resolve(args.dist || 'dist');
const OUT = path.resolve(args.out || '.stage/7/browser');
const KEEP_OUT = Boolean(args.out || args['keep-out']);
const TOL_LAG = 0.5;                                        // s of simulated time
const MIN_PX = 12;
const MIN_CONTRAST = 4.5;
const CALL_LIMIT = { desktop: 440, phone: 560 };
// held in the test: readings that must be in view, and their units
const REQUIRED = { bitDepth: 'm', holeDepth: 'm', flow: 'L/min', spp: 'kPa', tripTankVolume: 'm³' };
const REAL_TIME = new Set(['idle', 'live', 'liveDrilling', 'halt']);
const NAMES = Object.fromEntries(Object.entries(LAYOUT.activities).map(([k, v]) => [k, v.name]));

/* ------------------------------------------------------------------ */
/*  Page side: held clock, captured frames, records                   */
/* ------------------------------------------------------------------ */
function pageInit() {
  const realNow = performance.now.bind(performance);
  const S7 = { fake: false, t: 0, capture: false, cbs: [], sim: 0, changes: [], render: true };
  window.__s7 = S7;
  performance.now = () => (S7.fake ? S7.t : realNow());
  const heldRaf = window.requestAnimationFrame;
  window.requestAnimationFrame = (cb) => { if (S7.capture) { S7.cbs.push(cb); return 1; } return heldRaf(cb); };

  /** Switch to the held clock and captured frames (one held frame is released to capture the loop). */
  S7.start = async () => {
    const an = window.rig.animator;
    if (!an.__s7) {
      an.__s7 = true;
      // simulated time is counted per tick, so a change inside a frame of several ticks is timed exactly
      let last = an.state.activity;
      an.onTick = (dt) => { S7.sim += dt; if (an.state.activity !== last) { last = an.state.activity; S7.changes.push({ sim: S7.sim, act: last }); } };
    }
    S7.t = realNow();
    S7.capture = true;
    await window.__s4.release(1);
    S7.fake = true;
    if (!S7.cbs.length) throw new Error('frame loop not captured');
  };
  S7.stop = () => {
    S7.fake = false;
    S7.capture = false;
    const cbs = S7.cbs;
    S7.cbs = [];
    for (const cb of cbs) heldRaf(cb);
  };
  const ui = () => document.getElementById('ui');
  const q = (sel) => document.querySelector(sel);
  /** Through the panel: mode select, sim speed slider, buttons. */
  S7.mode = (id) => { const s = q('#ui select'); s.value = id; s.dispatchEvent(new Event('change', { bubbles: true })); };
  S7.speed = (v) => {
    const row = [...document.querySelectorAll('#ui .row')].find((r) => /Sim speed/.test(r.textContent));
    const inp = row.querySelector('input[type=range]');
    inp.value = v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return window.rig.animator.simSpeed;
  };
  S7.button = (name) => { const b = [...document.querySelectorAll('#ui button')].find((x) => x.textContent.trim() === name); if (!b) throw new Error(`button ${name} not found`); b.click(); };

  /** One record of what the panel shows and the state it should show. */
  S7.read = () => {
    const an = window.rig.animator, s = an.state;
    const line = q('#ui .now-line');
    const cells = {};
    for (const c of document.querySelectorAll('#ui .readout')) cells[c.dataset.key] = c.querySelector('dd')?.textContent ?? null;
    const state = {};
    for (const k of ['bitDepth', 'holeDepth', 'flow', 'spp', 'tripTankVolume', 'pillTankVolume']) state[k] = s[k];
    const notice = q('#ui .notice');
    return {
      sim: S7.sim, act: s.activity, tf: s.timeFactor, speed: an.simSpeed, shown: an.shownFactor, paused: an.paused, mode: an.mode, busy: an.busy,
      line: line ? line.textContent : null, cells, state, notice: notice && !notice.hidden ? notice.textContent : '',
    };
  };
  /** Run frames at fps until `until(rec)` or n frames; the first `rendered` frames draw for real. */
  S7.run = (fps, n, untilSrc = null, rendered = 3, feed = null) => {
    const until = untilSrc ? new Function('r', 'an', 'S7', untilSrc) : null;
    const a = window.rigApp, r = a.renderer, realRender = r.render;
    const out = [];
    const an = window.rig.animator;
    try {
      for (let i = 0; i < n; i++) {
        r.render = i < rendered ? realRender : () => {};
        S7.t += 1000 / fps;
        if (feed) feed(S7.t);
        const cbs = S7.cbs;
        S7.cbs = [];
        for (const cb of cbs) cb(S7.t);
        const rec = S7.read();
        rec.rendered = i < rendered;
        out.push(rec);
        if (until && until(rec, an, S7)) break;
      }
    } finally { r.render = realRender; }
    return out;
  };

  /* -------- layout -------- */
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  /** Worst contrast of an element's text over its painted backgrounds, with unknown scene behind (black or white). */
  const contrast = (e) => {
    const layers = [];
    for (let p = e; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c.a > 0) layers.push(c); if (c && c.a >= 1) break; }
    let worst = Infinity;
    for (const base of [{ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 }]) {
      let bg = base;
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      const fg = over(parse(getComputedStyle(e).color), bg);
      const L1 = lum(fg), L2 = lum(bg);
      worst = Math.min(worst, (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
    }
    return worst;
  };
  S7.layout = (label) => {
    const W = innerWidth, H = innerHeight, root = ui();
    const items = [['line', q('#ui .now-line')]];
    for (const c of document.querySelectorAll('#ui .readout')) items.push([c.dataset.key, c]);
    const res = { label, viewport: [W, H], collapsed: root.classList.contains('collapsed'), panelScrollTop: root.scrollTop, items: {} };
    for (const [key, e] of items) {
      if (!e) { res.items[key] = { missing: true }; continue; }
      const texts = key === 'line' ? [e] : [...e.querySelectorAll('dt, dd')];
      const r = e.getBoundingClientRect();
      const inView = r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= W + 0.5 && r.bottom <= H + 0.5;
      let clippedBy = null;
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflow === 'visible' && cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const pr = p.getBoundingClientRect();
        if (r.left < pr.left - 0.5 || r.top < pr.top - 0.5 || r.right > pr.right + 0.5 || r.bottom > pr.bottom + 0.5) { clippedBy = p.id || p.className; break; }
      }
      const truncated = texts.filter((t) => t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1).map((t) => t.textContent);
      const cx = Math.min(W - 1, Math.max(0, (r.left + r.right) / 2)), cy = Math.min(H - 1, Math.max(0, (r.top + r.bottom) / 2));
      const hit = document.elementFromPoint(cx, cy);
      const covered = !(hit && (hit === e || e.contains(hit)));
      const visible = texts.every((t) => { const cs = getComputedStyle(t); return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.99; }) && !!e.offsetParent;
      res.items[key] = {
        rect: [r.left, r.top, r.width, r.height].map((v) => +v.toFixed(1)), inView, clippedBy, truncated, covered, visible,
        fontPx: Math.min(...texts.map((t) => parseFloat(getComputedStyle(t).fontSize))),
        contrast: +Math.min(...texts.map(contrast)).toFixed(2),
        text: e.textContent,
      };
    }
    return res;
  };
}

/* ------------------------------------------------------------------ */
/*  Node side                                                         */
/* ------------------------------------------------------------------ */
/** Live feed messages from the simulated rig (its own drilling program), one every 200 ms. */
function feedMessages(seconds) {
  const feed = new RigFeed({ program: 'drilling', seed: 7 });
  const out = [];
  for (let t = 0; t < seconds; t += 0.2) {
    for (let k = 0; k < 6; k++) feed.step(0.2 / 6);
    const m = feed.sample();
    m.ts = Math.round(1.7e12 + t * 1000);
    out.push({ at: t * 1000, text: JSON.stringify(m) });
  }
  return out;
}
const decimals = (txt) => { const m = /^-?\d+(?:\.(\d+))?/.exec(txt); return m ? (m[1] || '').length : null; };
const roundShown = (f) => (f >= 10 ? String(Math.round(f)) : String(Math.round(f * 10) / 10));

/** Line rules on every frame. Returns a list of failures. */
function lineFails(recs, where) {
  const bad = [];
  const add = (r, msg) => { if (bad.length < 20) bad.push(`${where} sim ${r.sim.toFixed(2)} [${r.act}] "${r.line}": ${msg}`); };
  for (const r of recs) {
    if (typeof r.line !== 'string') { add(r, 'no panel line element'); continue; }
    if (!r.line.trim()) { add(r, 'empty line'); continue; }
    const name = NAMES[r.act];
    if (!name) { add(r, 'activity has no name in LAYOUT.activities'); continue; }
    if (!r.line.startsWith(name)) add(r, `does not name the running activity "${name}"`);
    const real = REAL_TIME.has(r.act) || LAYOUT.activities[r.act].basis === 'real';
    const want = real ? 1 : r.tf * r.speed;
    if (Math.abs(r.shown - want) > 1e-9 * Math.max(1, want)) add(r, `animator.shownFactor ${r.shown} is not ${real ? '1 (real time)' : `timeFactor ${r.tf} x sim speed ${r.speed}`}`);
    let stated = null;
    let m;
    if (/real time/.test(r.line)) stated = '1';
    else if ((m = /shown ([\d.]+) times faster than real/.exec(r.line))) stated = m[1];
    else if ((m = /shown ([\d.]+) times slower than real/.exec(r.line))) stated = `1/${m[1]}`;
    const expect = Math.abs(want - 1) < 0.005 ? '1' : want > 1 ? roundShown(want) : `1/${roundShown(1 / want)}`;
    if (stated === null) add(r, 'states no factor');
    else if (stated !== expect) add(r, `states ${stated}, should state ${expect} (factor ${want.toFixed(3)})`);
    if (real && !/real time/.test(r.line)) add(r, 'Idle, Live or Stopped does not say real time');
    if (r.paused && !/paused/i.test(r.line)) add(r, 'paused but the line does not say so');
    if (!r.paused && /paused/i.test(r.line)) add(r, 'says paused while running');
  }
  return bad;
}
/** Readouts match the state to their shown precision on every frame. */
function readoutFails(recs, where) {
  const bad = [];
  let n = 0;
  for (const r of recs) {
    for (const [k, unit] of Object.entries(REQUIRED)) {
      const txt = r.cells[k];
      if (typeof txt !== 'string') { if (bad.length < 20) bad.push(`${where} sim ${r.sim.toFixed(2)}: no ${k} readout`); continue; }
      const d = decimals(txt);
      const v = parseFloat(txt);
      const sv = r.state[k];
      if (d === null || !Number.isFinite(v)) { if (bad.length < 20) bad.push(`${where}: ${k} shows "${txt}"`); continue; }
      if (!txt.trim().endsWith(` ${unit}`)) { if (bad.length < 20) bad.push(`${where}: ${k} "${txt}" has no unit ${unit}`); continue; }
      if (!(Math.abs(v - sv) <= 0.5 * 10 ** -d + 1e-9)) { if (bad.length < 20) bad.push(`${where} sim ${r.sim.toFixed(2)}: ${k} shows ${txt}, state ${sv}`); continue; }
      n++;
    }
  }
  return { bad, n };
}
/** Lag from each activity change (simulated time) to the first frame whose line names an activity at or after it. */
function lagFails(recs, changes, where) {
  const bad = [];
  let worst = 0;
  let measured = 0;
  let j = 0;
  for (const c of changes) {
    while (j < recs.length && recs[j].sim < c.sim - 1e-9) j++;
    const f = recs.slice(j).find((r) => !r.paused && typeof r.line === 'string' && NAMES[r.act] && r.line.startsWith(NAMES[r.act]));
    if (!f) continue;
    if (f.sim < c.sim - 1e-9) continue;
    const lag = f.sim - c.sim;
    measured++;
    worst = Math.max(worst, lag);
    if (lag > TOL_LAG + 1e-9 && bad.length < 10) bad.push(`${where}: change to ${c.act} at sim ${c.sim.toFixed(2)} shown after ${lag.toFixed(2)} s`);
  }
  return { bad, worst, measured };
}

async function runSize(browser, base, device, rep) {
  const phone = device === 'phone';
  const msgs = feedMessages(40);
  const pg = await openPage(browser, base, { phone, init: pageInit });
  const P = pg.page;
  const data = { device };
  try {
    // S7-12: draw calls, stage 4 method, before anything else changes the page
    const counts = await P.evaluate(async () => { window.__s4.common(); window.__s4.setView('overview', 11, true); return window.__s4.countFrame(); });
    data.counts = { webglDraws: counts.webglDraws, infoCalls: counts.infoCalls, framesRendered: counts.framesRendered, shadowPassDraws: counts.shadowPassDraws, viewport: counts.env.viewport, coarse: counts.env.coarsePointer, shadowsOff: counts.env.quality.shadowsOff };
    const cOk = counts.webglDraws <= CALL_LIMIT[device] && counts.webglDraws === counts.infoCalls && counts.framesRendered === 1 && counts.env.shadowEnabled && !counts.env.quality.shadowsOff && counts.shadowPassDraws.length > 0;
    rep.crit(`S7-12 ${device} overview 11:00 shadows on, ${CALL_LIMIT[device]} or fewer draw calls`, cOk,
      `${counts.webglDraws} WebGL draws (renderer.info ${counts.infoCalls}, shadow passes ${JSON.stringify(counts.shadowPassDraws)}), ${counts.env.viewport.join('x')}, coarse pointer ${counts.env.coarsePointer}`);
    // the same view at night, when the lamp glare and the insects add their draws; then back to 11:00
    const night = await P.evaluate(async () => { window.__s4.setView('overview', 22, true); const c = await window.__s4.countFrame(); window.__s4.setView('overview', 11, true); return c; });
    data.nightCounts = { webglDraws: night.webglDraws, infoCalls: night.infoCalls };
    rep.crit(`S7-12 ${device} overview 22:00 shadows on, ${CALL_LIMIT[device]} or fewer draw calls`,
      night.webglDraws <= CALL_LIMIT[device] && night.webglDraws === night.infoCalls && night.framesRendered === 1 && night.env.shadowEnabled && !night.env.quality.shadowsOff && night.shadowPassDraws.length > 0,
      `${night.webglDraws} WebGL draws (renderer.info ${night.infoCalls})`);

    // layout: as loaded (phone sheet closed), then open and closed, and scrolled to the bottom when open
    await P.evaluate(async () => { const a = window.rig.animator; a.reset(); a.paused = false; window.rig.animator.setMode('drilling'); await window.__s4.release(2); });
    const layouts = [];
    const cyc = async (label, fn) => { layouts.push(await P.evaluate(async ({ label, fn }) => { new Function(fn)(); await window.__s4.release(2); return window.__s7.layout(label); }, { label, fn })); };
    await cyc('as loaded', '');
    const startCollapsed = layouts[0].collapsed;
    await cyc(startCollapsed ? 'opened' : 'closed', "document.querySelector('#ui .head-top').click()");
    await cyc('scrolled to the bottom of the panel', "const u = document.getElementById('ui'); u.scrollTop = u.scrollHeight;");
    await cyc(startCollapsed ? 'closed again' : 'opened again', "const u = document.getElementById('ui'); u.scrollTop = 0; document.querySelector('#ui .head-top').click()");
    // a refusal shown in the notice must not push the readings out of view
    await cyc('with a refusal notice', "window.rig.animator.refusal = 'Build stands needs the bit inside casing (made-up check text for the layout run).';");
    await P.evaluate(() => { window.rig.animator.refusal = null; });
    data.layouts = layouts;
    data.startCollapsed = startCollapsed;
    rep.crit(`S7-10 ${device} panel starts ${phone ? 'closed (bottom sheet)' : 'open'}`, phone ? startCollapsed : !startCollapsed, `collapsed ${startCollapsed}`);
    const lBad = [];
    for (const L of layouts) {
      for (const key of ['line', ...Object.keys(REQUIRED)]) {
        const it = L.items[key];
        const tag = `${L.label}: ${key}`;
        if (!it || it.missing) { lBad.push(`${tag} missing`); continue; }
        if (!it.inView) lBad.push(`${tag} out of the viewport ${JSON.stringify(it.rect)}`);
        if (it.clippedBy) lBad.push(`${tag} clipped by ${it.clippedBy}`);
        if (it.truncated.length) lBad.push(`${tag} text cut off: ${it.truncated.join(', ')}`);
        if (it.covered) lBad.push(`${tag} covered by another element`);
        if (!it.visible) lBad.push(`${tag} hidden`);
        if (!(it.fontPx >= MIN_PX)) lBad.push(`${tag} text ${it.fontPx} px`);
        if (!(it.contrast >= MIN_CONTRAST)) lBad.push(`${tag} contrast ${it.contrast}`);
      }
    }
    const worst = (f) => Math.min(...layouts.flatMap((L) => ['line', ...Object.keys(REQUIRED)].map((k) => L.items[k]?.[f] ?? 0)));
    rep.crit(`S7-10 ${device} line and five readings in view, not clipped or covered, at least ${MIN_PX} px, contrast at least ${MIN_CONTRAST}, panel closed, open and scrolled (${layouts.length} states)`,
      lBad.length === 0, `smallest text ${worst('fontPx')} px, lowest contrast ${worst('contrast')}`, lBad.slice(0, 8).join(' | '));

    // frame runs through the panel
    await P.evaluate(async () => { await window.__s7.start(); });
    const runs = [];
    const go = async (name, setup, fps, n, until = null, rendered = 3, live = false) => {
      const recs = await P.evaluate(({ setup, fps, n, until, rendered, live, msgs }) => {
        const S7 = window.__s7;
        new Function('S7', setup)(S7);
        let feed = null;
        if (live) {
          const v = window.rig.live.validator;
          const t0 = S7.t;
          let k = 0;
          feed = (t) => { while (k < msgs.length && t0 + msgs[k].at <= t) { const m = JSON.parse(msgs[k].text); m.ts = Math.round(1.7e12 + (t - t0)); v.ingest(JSON.stringify(m), t); k++; } };
        }
        return S7.run(fps, n, until, rendered, feed);
      }, { setup, fps, n, until, rendered, live, msgs: live ? msgs : [] });
      runs.push({ name, recs });
      log(device, name, recs.length, 'frames', recs.length ? `sim ${recs[0].sim.toFixed(1)} to ${recs[recs.length - 1].sim.toFixed(1)}` : '');
      return recs;
    };
    await go('Drilling from reset, sim speed 1, 30 fps', "S7.button('Reset'); S7.speed(1); S7.mode('drilling');", 30, 3600);
    await go('Drilling, sim speed 0.25, 60 fps', 'S7.speed(0.25);', 60, 1800);
    await go('Pause while drilling, 30 fps', "S7.speed(1); S7.button('Pause');", 30, 60);
    await go('Resume, then Idle (stop rotation, pumps down, then manual), sim speed 4, 30 fps', "S7.button('Resume'); S7.speed(4); S7.mode('idle');", 30, 1500, 'return !an.busy && r.act === "idle"');
    await go('Idle hoisting by hand at sim speed 4, 30 fps', "const a = window.rig.animator; a.setHoistTarget(a.state.q + 15);", 30, 120);
    await go('Trip out from reset until halted, sim speed 4, 10 fps', "S7.button('Reset'); S7.speed(4); S7.mode('hoisting');", 10, 4000, 'return !an.busy && r.sim > 1');
    await go('After the trip out halted', '', 30, 30);
    await go('Trip in back to bottom, sim speed 4, 30 fps', "S7.button('Trip in');", 30, 8000, 'return !an.busy && r.sim > 1');
    await go('Build stands refused with the bit on bottom', "S7.button('Build stands');", 30, 30);
    await go('Trip out from reset stopped after 8 racked, sim speed 4, 10 fps', "S7.button('Reset'); S7.mode('hoisting');", 10, 4000, 'if (window.rig.animator.state.standsRacked >= 8 && !an.pending) S7.mode("idle"); return !an.busy && r.sim > 1 && window.rig.animator.state.standsRacked >= 8');
    await go('Build stands, sim speed 1, 60 fps', "S7.speed(1); S7.button('Build stands');", 60, 4800);
    await go('Live from the simulated feed, sim speed 4, 30 fps', "S7.speed(4); S7.mode('live');", 30, 1500, null, 3, true);
    const changes = await P.evaluate(() => window.__s7.changes);
    // plain text: a refusal carrying HTML shows as characters, never as an element
    const xss = await P.evaluate(() => {
      const S7 = window.__s7;
      window.rig.animator.refusal = '<img id="s7x" src="x" onerror="window.__s7xss=1"><b>bold</b>';
      S7.run(30, 3, null, 0);
      const n = document.querySelector('#ui .notice');
      const out = { text: n.textContent, elements: n.querySelectorAll('*').length, img: !!document.getElementById('s7x'), ran: !!window.__s7xss };
      window.rig.animator.refusal = null;
      S7.stop();
      return out;
    });
    data.runs = runs.map((r) => ({ name: r.name, frames: r.recs.length, rendered: r.recs.filter((x) => x.rendered).length, first: r.recs[0], last: r.recs[r.recs.length - 1], acts: [...new Set(r.recs.map((x) => x.act))] }));

    const all = runs.flatMap((r) => r.recs);
    const empty = runs.filter((r) => r.recs.length < 20).map((r) => r.name);
    rep.crit(`S7-10 ${device} every run has frames`, empty.length === 0 && all.length > 1000, `${all.length} frames, ${all.filter((r) => r.rendered).length} fully rendered`, empty.join(' | '));
    const lb = runs.flatMap((r) => lineFails(r.recs, r.name));
    const acts = [...new Set(all.map((r) => r.act))];
    rep.crit(`S7-10 ${device} panel line on every frame: present, not empty, names the activity, states timeFactor x sim speed (real time for Idle, Live and Stopped), says paused when paused`,
      lb.length === 0 && all.length > 1000, `${all.length} frames, ${acts.length} activities: ${acts.join(', ')}`, lb.slice(0, 8).join(' | '));
    const need = ['drilling', 'pulling', 'running', 'idle', 'live', 'halt', 'rotation', 'buildStand', 'flowCheck'];
    const missing = need.filter((a) => !acts.includes(a));
    rep.crit(`S7-10 ${device} the runs reach drilling, pulling, running, Idle, Live, Stopped, rotation, building and the flow check`, missing.length === 0, `missing: ${missing.join(', ') || 'none'}`);
    const pausedRecs = all.filter((r) => r.paused);
    rep.crit(`S7-10 ${device} paused frames keep the activity name and say paused`, pausedRecs.length >= 30 && pausedRecs.every((r) => NAMES[r.act] && typeof r.line === 'string' && r.line.startsWith(NAMES[r.act]) && /paused/i.test(r.line)),
      `${pausedRecs.length} paused frames, e.g. "${pausedRecs[0]?.line}"`);
    const idleHand = runs.find((r) => r.name.startsWith('Idle hoisting')).recs;
    rep.crit(`S7-10 ${device} Idle and Live say real time at sim speed 4`,
      idleHand.length > 0 && idleHand.every((r) => r.act === 'idle' && /real time/.test(r.line ?? '') && r.speed === 4)
      && all.filter((r) => r.act === 'live' || r.act === 'liveDrilling').length > 100 && all.filter((r) => r.act === 'live' || r.act === 'liveDrilling').every((r) => /real time/.test(r.line ?? '')),
      `Idle by hand: "${idleHand[idleHand.length - 1]?.line}" at sim speed ${idleHand[0]?.speed}; Live: "${all.find((r) => r.act === 'live' || r.act === 'liveDrilling')?.line}"`);
    const lag = lagFails(all, changes, device);
    rep.crit(`S7-10 ${device} line follows every activity change within ${TOL_LAG} s of simulated time`, lag.bad.length === 0 && lag.measured > 100,
      `${lag.measured} changes, worst ${lag.worst.toFixed(3)} s`, lag.bad.slice(0, 5).join(' | '));
    const ro = runs.map((r) => readoutFails(r.recs, r.name));
    const roBad = ro.flatMap((x) => x.bad);
    const roN = ro.reduce((s, x) => s + x.n, 0);
    rep.crit(`S7-10 ${device} five readings with units match the state to the shown precision on every frame`, roBad.length === 0 && roN >= 5 * all.length,
      `${roN} readings checked`, roBad.slice(0, 6).join(' | '));
    const halted = runs.find((r) => r.name === 'After the trip out halted').recs;
    const haltText = halted.length ? halted[halted.length - 1].notice : '';
    rep.crit(`S7-10 ${device} halt message reaches the panel`, halted.length > 0 && /^Stopped: .{10,}/.test(haltText), `"${haltText}"`);
    const refused = runs.find((r) => r.name.startsWith('Build stands refused')).recs;
    const refText = refused.length ? refused[refused.length - 1].notice : '';
    rep.crit(`S7-10 ${device} refusal reason reaches the panel`, refused.length > 0 && /^Refused: .{10,}/.test(refText), `"${refText}"`);
    rep.crit(`S7-10 ${device} notice text is plain text, never HTML`, xss.text.includes('<img id="s7x"') && xss.elements === 0 && !xss.img && !xss.ran, `text "${xss.text.slice(0, 60)}", ${xss.elements} child elements, script ran ${xss.ran}`);
    data.lag = { worst: lag.worst, measured: lag.measured };
    data.layoutWorst = { fontPx: worst('fontPx'), contrast: worst('contrast') };
    data.frames = all.length;
    data.errors = pg.errors;
    rep.crit(`S7-10 ${device} no uncaught page errors`, pg.errors.length === 0, `${pg.errors.length} errors`, pg.errors.slice(0, 3).join(' | '));
  } finally {
    await pg.close();
  }
  return data;
}

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`${DIST}/index.html not found: run "npm run build" first (npm run check:browser does this).`);
  process.exit(1);
}
const rep = new Report(OUT, 'stage7-browser');
let browser = null;
let srv = null;
try {
  srv = await serve(DIST);
  browser = await launch();
  for (const device of ['desktop', 'phone']) {
    if (args.only && args.only !== device) continue;
    rep.data[device] = await runSize(browser, srv.base, device, rep);
  }
} catch (err) {
  rep.crit('stage 7 browser check ran to the end', false, String(err?.message ?? err).split('\n')[0]);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (srv) await srv.close();
}
const ok = rep.failed.length === 0 && rep.items.length > 0;
if (ok && !KEEP_OUT) {
  fs.rmSync(path.join(OUT, `${rep.name}.json`), { force: true });
  for (const dir of [OUT, path.dirname(OUT), path.dirname(path.dirname(OUT))]) {
    try { fs.rmdirSync(dir); } catch { break; }
  }
  console.log(`\n${rep.items.length}/${rep.items.length} stage 7 browser checks passed`);
} else {
  const file = rep.save();
  console.log(`\n${rep.items.length - rep.failed.length}/${rep.items.length} stage 7 browser checks passed  ${path.relative(process.cwd(), file)}`);
}
process.exit(ok ? 0 : 1);
