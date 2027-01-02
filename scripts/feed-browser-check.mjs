// Browser check for feed safety: serves the production build (dist/), opens it in headless
// Chromium, connects Live Telemetry to a mocked WebSocket feed (no real feed server) that sends
// HTML in a unit, a slips value, a channel value, a setting name and a setting value, then checks:
//   - no feed script ran, no feed element is in the page, the feed text shows as literal
//     characters in the flags, the console configure() route still works, no uncaught page errors.
// The feed pushes one frame type at a time on demand and waits via page.waitForFunction until that
// frame's text shows in a visible flag (or an XSS / injected feed element is detected, or FRAME_MS
// passes), then moves to the next. Software rendering can freeze the page for tens of seconds, so
// each frame gets its own time limit; a frame whose text never shows fails the check.
// Run by hand: npm run check:browser   (builds first). Not part of CI.
// Browser: set CHROMIUM_PATH to a Chromium or chrome-headless-shell binary, otherwise
// Playwright's own installed browser is used. Exit code 1 on any failure.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const DIST = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const FEED_URL = 'ws://127.0.0.1:9/feed';     // never contacted: Playwright answers it inside the browser
const READY_MS = 120000;                       // page load, and again for the app to start
const FRAME_MS = 240000;                       // per contract frame: time for its text to show
// Overall guard: page ready (twice READY_MS at most), five frame windows, and two minutes for the
// connect step, the final checks and closing the browser.
const GUARD_MS = 2 * READY_MS + 5 * FRAME_MS + 120000;

// Exact frames from the stage 1 contract (S1-01).
const FRAMES = [
  '{"blockHeight":10,"units":{"blockHeight":"<img src=x onerror=\'window.__xss=1\'>"}}',
  '{"blockHeight":10,"slips":"<svg onload=__xss=2>"}',
  '{"blockHeight":"<b id=feedb>x</b>"}',
  '{"config":{"<img src=x onerror=__xss=3>":1}}',
  '{"config":{"blockWeight":"<details open ontoggle=__xss=4>"}}',
];
// Feed text each flag must show as literal characters (flags may shorten long values), in the same
// order as FRAMES: LITERALS entry k is the text that FRAMES[k] puts in a flag.
const LITERALS = {
  unit: "<img src=x onerror='window.__xss=1'>",
  slips: '<svg onload=__xss',
  channel: '<b id=feedb>x</b',
  'setting name': '<img src=x onerror=__xss',
  'setting value': '<details open on',
};

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found: run "npm run build" first (npm run check:browser does this).');
  process.exit(1);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(DIST)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

let browser = null;
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (browser) await browser.close().catch(() => {});
  await new Promise((ok) => server.close(() => ok()));
}
const bail = async (why) => {
  console.error(`FAIL  ${why}`);
  await cleanup();
  process.exit(1);
};
process.on('SIGINT', () => bail('interrupted'));
process.on('SIGTERM', () => bail('terminated'));
const guard = setTimeout(() => bail(`timed out after ${GUARD_MS / 60000} minutes`), GUARD_MS);
guard.unref();

try {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e?.message ?? e).slice(0, 200)));
  // Record every feed element ever inserted, not only those present at the end: the flag panel
  // is rebuilt on each refresh, so an injected element may exist only briefly.
  await page.addInitScript(() => {
    window.__feedNodes = [];
    const feedTags = new Set(['IMG', 'SVG', 'B', 'DETAILS']);
    const isFeed = (n) => n.nodeType === 1 && (feedTags.has(n.tagName.toUpperCase()) || n.id === 'feedb' || [...n.attributes].some((a) => a.name.startsWith('on')));
    const visit = (n) => {
      if (n.nodeType !== 1) return;
      if (isFeed(n) && n.closest('#ui')) window.__feedNodes.push(n.outerHTML.slice(0, 80));
      for (const c of n.children) visit(c);
    };
    new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) visit(n); })
      .observe(document, { childList: true, subtree: true });
  });

  // Capture the mocked WebSocket route so the loop below pushes each frame on demand.
  let sent = 0;
  const sentPer = FRAMES.map(() => 0);
  let resolveWs;
  const wsReady = new Promise((ok) => { resolveWs = ok; });
  await page.routeWebSocket(FEED_URL, (ws) => {
    resolveWs(ws);
  });

  await page.goto(base, { waitUntil: 'load', timeout: READY_MS });
  await page.waitForFunction(() => typeof window.rigApp !== 'undefined', null, { timeout: READY_MS });
  await page.fill('#ui input.text', FEED_URL);
  await page.getByRole('button', { name: 'Connect' }).click();

  let wsTimer;
  const ws = await Promise.race([
    wsReady,
    new Promise((_, fail) => {
      wsTimer = setTimeout(() => fail(new Error(`Mocked WebSocket did not connect within ${READY_MS} ms`)), READY_MS);
    }),
  ]).finally(() => clearTimeout(wsTimer));

  // Prevent slow SwiftShader frames (>6 s) from expiring a pushed flag before ui.update() renders it.
  const prevFlagHoldMs = await page.evaluate((ms) => {
    const prev = window.rig.live.validator.config.flagHoldMs;
    window.rig.live.validator.configure({ flagHoldMs: ms });
    return prev;
  }, FRAME_MS);

  // Push each contract frame on demand and wait via page.waitForFunction until its text appears in
  // a visible flag or an XSS / injected feed element is detected (immediate early exit).
  const seen = new Set();
  const visibleSeen = new Set();
  const waited = {};
  const literals = Object.entries(LITERALS);
  let fault = null;
  for (let current = 0; current < FRAMES.length && !fault; current++) {
    const [what, literal] = literals[current];
    const start = Date.now();
    ws.send(FRAMES[current]);
    sent++;
    sentPer[current]++;

    let res = null;
    try {
      const handle = await page.waitForFunction((lit) => {
        const hasFault = window.__xss !== undefined || window.__feedNodes.length > 0;
        const shown = [...document.querySelectorAll('#ui .tele-flags .flag')].map((f) => {
          const r = f.getBoundingClientRect();
          return { text: f.textContent, visible: r.width > 0 && r.height > 0 && getComputedStyle(f).visibility !== 'hidden' };
        });
        if (!hasFault && !shown.some((f) => f.visible && f.text.includes(lit))) return false;
        return { hasFault, shown };
      }, literal, { timeout: FRAME_MS });
      res = await handle.jsonValue();
    } catch (err) {
      if (err?.name !== 'TimeoutError' && !String(err?.message ?? err).includes('Timeout')) throw err;
      res = await page.evaluate(() => ({
        hasFault: window.__xss !== undefined || window.__feedNodes.length > 0,
        shown: [...document.querySelectorAll('#ui .tele-flags .flag')].map((f) => {
          const r = f.getBoundingClientRect();
          return { text: f.textContent, visible: r.width > 0 && r.height > 0 && getComputedStyle(f).visibility !== 'hidden' };
        }),
      }));
    }
    for (const { text, visible } of res.shown) {
      seen.add(text);
      if (visible) visibleSeen.add(text);
    }
    if (res.hasFault) fault = 'feed script ran or feed element inserted';
    waited[what] = Date.now() - start;
  }
  await page.evaluate((ms) => window.rig.live.validator.configure({ flagHoldMs: ms }), prevFlagHoldMs);

  const state = await page.evaluate(() => ({
    client: window.rig.live.client.state,
    received: window.rig.live.validator.stats.received,
    xss: window.__xss ?? null,
    fromFeed: [...window.__feedNodes, ...[...document.querySelectorAll('#feedb, #ui [onerror], #ui [onload], #ui [ontoggle], #ui img, #ui svg, #ui details, #ui b')].map((e) => e.outerHTML.slice(0, 80))],
  }));
  check('Mocked feed connected and frames reached the validator', state.client === 'open' && state.received >= FRAMES.length && sentPer.every((n) => n > 0),
    `client ${state.client}, frames sent ${sent} (per frame ${sentPer.join(', ')}), received ${state.received}`);
  check('No feed script ran', state.xss === null, `window.__xss = ${JSON.stringify(state.xss)}`);
  check('No element from the feed is in the page', state.fromFeed.length === 0, state.fromFeed.join(' | '));
  for (const [what, literal] of Object.entries(LITERALS)) {
    const hit = [...visibleSeen].find((t) => t.includes(literal));
    const how = what in waited ? `within ${(waited[what] / 1000).toFixed(0)} s` : `(frame not sent: the check stopped early, ${fault})`;
    check(`Feed text in a ${what} shows as literal characters in a visible flag`, hit, hit ? `${hit}  (seen ${how})` : `"${literal}" not seen ${how}; flags seen: ${[...seen].map((t) => t.slice(0, 60)).join(' | ') || 'none'}`);
  }
  const stale = await page.evaluate(() => { window.rig.live.validator.configure({ staleAfterMs: 4321 }); return window.rig.live.validator.config.staleAfterMs; });
  check('Console route rig.live.validator.configure({ staleAfterMs: 4321 }) still works', stale === 4321, `staleAfterMs ${stale}`);
  const xssAtEnd = await page.evaluate(() => window.__xss ?? null);
  check('No feed script ran by the end of the run', xssAtEnd === null, `window.__xss = ${JSON.stringify(xssAtEnd)}`);
  check('No uncaught page errors from load to the end of the run', pageErrors.length === 0, pageErrors.join(' | '));
} catch (err) {
  check('Browser check ran to the end', false, String(err?.message ?? err).split('\n')[0]);
} finally {
  await cleanup();
}

let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed || results.length === 0 ? 1 : 0);
