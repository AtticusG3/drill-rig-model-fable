// Browser check for feed safety: serves the production build (dist/), opens it in headless
// Chromium, connects Live Telemetry to a mocked WebSocket feed (no real feed server) that sends
// HTML in a unit, a slips value, a channel value, a setting name and a setting value, then checks:
//   - no feed script ran, no feed element is in the page, the feed text shows as literal
//     characters in the flags, the console configure() route still works, no uncaught page errors.
// The feed sends one frame type at a time, every 150 ms, until that frame's text shows in a visible
// flag or FRAME_MS passes, then moves to the next. Software rendering can freeze the page for tens
// of seconds, so each frame gets its own time limit; a frame whose text never shows fails the check.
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
const SEND_MS = 150;                           // how often the current frame is sent
const POLL_MS = 500;                           // how often the flag panel is read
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
let feedTimer = null;
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  clearInterval(feedTimer);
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

  // The mocked feed keeps sending FRAMES[current]; the watch loop below moves `current` on.
  let sent = 0;
  let current = 0;
  const sentPer = FRAMES.map(() => 0);
  await page.routeWebSocket(FEED_URL, (ws) => {
    clearInterval(feedTimer);
    feedTimer = setInterval(() => {
      if (current >= FRAMES.length) return;
      try { ws.send(FRAMES[current]); sent++; sentPer[current]++; } catch { clearInterval(feedTimer); }
    }, SEND_MS);
  });

  await page.goto(base, { waitUntil: 'load', timeout: READY_MS });
  await page.waitForFunction(() => typeof window.rigApp !== 'undefined', null, { timeout: READY_MS });
  await page.fill('#ui input.text', FEED_URL);
  await page.getByRole('button', { name: 'Connect' }).click();

  // Watch the flag panel. It shows at most six flags and refreshes only a few times a second (far
  // less while software rendering stalls the page), so keep sending one frame type until its text
  // has been seen in a visible flag, then move to the next. Every text shown is collected.
  const seen = new Set();
  const visibleSeen = new Set();
  const waited = {};
  const literals = Object.entries(LITERALS);
  let fault = null;
  for (current = 0; current < FRAMES.length && !fault; current++) {
    const literal = literals[current][1];
    const start = Date.now();
    const until = start + FRAME_MS;
    while (Date.now() < until && ![...visibleSeen].some((t) => t.includes(literal))) {
      await page.waitForTimeout(POLL_MS);
      const shown = await page.evaluate(() => [...document.querySelectorAll('#ui .tele-flags .flag')].map((f) => {
        const r = f.getBoundingClientRect();
        return { text: f.textContent, visible: r.width > 0 && r.height > 0 && getComputedStyle(f).visibility !== 'hidden' };
      }));
      for (const { text, visible } of shown) {
        seen.add(text);
        if (visible) visibleSeen.add(text);
      }
      // A script that ran or an inserted feed element already fails the check: stop waiting.
      fault = await page.evaluate(() => (window.__xss !== undefined || window.__feedNodes.length > 0 ? 'feed script ran or feed element inserted' : null));
      if (fault) break;
    }
    waited[literals[current][0]] = Date.now() - start;
  }
  current = FRAMES.length;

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

  // Accessibility checks: button hints (no title, valid aria-describedby) and WCAG 1.4.13 fly-hint
  const hints = await page.evaluate(() => {
    const tripBtn = [...document.querySelectorAll('#ui button')].find((b) => b.textContent.trim() === 'Trip in');
    const flyBtn = document.querySelector('#fly > button.btn');
    const describe = (btn) => {
      if (!btn) return null;
      const id = btn.getAttribute('aria-describedby');
      const target = id ? document.getElementById(id) : null;
      return {
        hasTitle: btn.hasAttribute('title'),
        describedBy: id,
        targetText: target ? target.textContent.trim() : '',
        targetVisible: target ? getComputedStyle(target).display !== 'none' : false,
      };
    };
    return { trip: describe(tripBtn), fly: describe(flyBtn) };
  });
  check('Trip in button has no title and exposes visible aria-describedby target',
    hints.trip && !hints.trip.hasTitle && hints.trip.describedBy === 'trip-in-hint' && hints.trip.targetText.length > 0 && hints.trip.targetVisible,
    JSON.stringify(hints.trip));
  check('Fly button has no title and exposes valid aria-describedby target',
    hints.fly && !hints.fly.hasTitle && hints.fly.describedBy === 'fly-hint' && hints.fly.targetText.length > 0,
    JSON.stringify(hints.fly));

  const flyBtnBox = await page.evaluate(() => {
    const r = document.querySelector('#fly > button.btn').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(flyBtnBox.x, flyBtnBox.y);
  const flyHover = await page.evaluate(() => {
    const hint = document.getElementById('fly-hint');
    const r = hint.getBoundingClientRect();
    return { open: getComputedStyle(hint).display !== 'none', x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(flyHover.x, flyHover.y, { steps: 5 });
  const flyHintHoverOpen = await page.evaluate(() => getComputedStyle(document.getElementById('fly-hint')).display !== 'none');
  await page.mouse.move(0, 0);
  const flyAfterLeave = await page.evaluate(() => getComputedStyle(document.getElementById('fly-hint')).display === 'none');
  check('Fly hint appears on hover, stays open when hovered, and hides on pointer leave',
    flyHover.open && flyHintHoverOpen && flyAfterLeave,
    `hoverBtn=${flyHover.open}, hoverHint=${flyHintHoverOpen}, afterLeave=${flyAfterLeave}`);

  await page.keyboard.press('Shift');
  await page.evaluate(() => document.querySelector('#fly > button.btn').focus());
  const flyFocusOpen = await page.evaluate(() => {
    const btn = document.querySelector('#fly > button.btn');
    const hint = document.getElementById('fly-hint');
    return { focusVisible: btn.matches(':focus-visible'), visible: getComputedStyle(hint).display !== 'none' };
  });
  await page.keyboard.press('Escape');
  const flyAfterEsc = await page.evaluate(() => {
    const btn = document.querySelector('#fly > button.btn');
    const hint = document.getElementById('fly-hint');
    return { hidden: getComputedStyle(hint).display === 'none', focusKept: document.activeElement === btn };
  });
  check('Fly hint appears on keyboard focus-visible and Escape dismisses it without moving focus',
    flyFocusOpen.focusVisible && flyFocusOpen.visible && flyAfterEsc.hidden && flyAfterEsc.focusKept,
    `focus=${JSON.stringify(flyFocusOpen)}, afterEsc=${JSON.stringify(flyAfterEsc)}`);

  // Accessibility checks: telemetry quality text badges (WCAG 1.4.1) and no title attribute
  const badges = await page.evaluate(() => {
    const v = window.rig.live.validator;
    const ui = window.rigApp.ui;
    const readRows = () => Object.fromEntries([...document.querySelectorAll('#ui .tele .row')].map((r) => {
      const label = r.children[0].textContent.trim();
      const val = r.children[1];
      const badge = val.querySelector('.q-badge');
      return [label, {
        text: val.textContent.trim(),
        cls: val.className,
        badge: badge ? badge.textContent.trim() : null,
        hasTitle: val.hasAttribute('title'),
      }];
    }));

    // Pause live client so no further WS frames interfere while checking validator states
    window.rig.live.client.disconnect();
    window.rig.animator.setMode('idle');
    v.reset();
    let t = performance.now() + 10000;
    ui.update(0.016, t);
    const missing = readRows();

    v.ingest({ blockHeight: 15, rpm: 120, slips: false, hookload: 720, wob: 100, spp: 17500, flow: 2300 }, t);
    t += 500;
    ui.update(0.016, t);
    const mixed = readRows();

    // Held rpm (non-numeric while fresh)
    v.ingest({ rpm: 'bad' }, t);
    t += 500;
    ui.update(0.016, t);
    const held = readRows();

    // Clamped blockHeight (above crown-saver oper max) and stale wob (after channelStaleMs)
    v.ingest({ blockHeight: 39, flow: 2300 }, t + 7000);
    t += 7500;
    ui.update(0.016, t);
    const states = readRows();

    // Inferred slips (no slips reported, hookload carries string)
    v.reset();
    v.ingest({ blockHeight: 15, hookload: 720 }, t);
    t += 500;
    ui.update(0.016, t);
    const inferred = readRows();

    return { missing, mixed, held, states, inferred };
  });
  const noTitles = [badges.missing, badges.mixed, badges.held, badges.states, badges.inferred]
    .every((m) => Object.values(m).every((r) => !r.hasTitle));
  check('Telemetry rows have no title attributes', noTitles);
  check('Missing telemetry channels and slips render "– (missing)" badge',
    badges.missing['Block height'].text === '– (missing)' && badges.missing['Block height'].badge === '(missing)'
    && badges.missing.Slips.text === '– (missing)' && badges.missing.Slips.badge === '(missing)',
    `block=${JSON.stringify(badges.missing['Block height'])}, slips=${JSON.stringify(badges.missing.Slips)}`);
  check('Good telemetry channels render plain value with no badge, while missing channels show (missing)',
    badges.mixed['Block height'].cls === 'q-good' && badges.mixed['Block height'].badge === null && badges.mixed['Block height'].text === '15.00 m'
    && badges.mixed.Torque.cls === 'q-missing' && badges.mixed.Torque.badge === '(missing)' && badges.mixed.Torque.text === '– (missing)',
    `block=${JSON.stringify(badges.mixed['Block height'])}, torque=${JSON.stringify(badges.mixed.Torque)}`);
  check('Non-good telemetry states (clamped, held, stale, inferred) render explicit text badges',
    badges.states['Block height'].cls === 'q-clamped' && badges.states['Block height'].badge === '(clamped)'
    && badges.held['String RPM'].cls === 'q-held' && badges.held['String RPM'].badge === '(held)'
    && badges.states['Weight on bit'].cls === 'q-stale' && badges.states['Weight on bit'].badge === '(stale)'
    && badges.inferred.Slips.cls === 'q-clamped' && badges.inferred.Slips.badge === '(inferred)',
    `clamped=${badges.states['Block height'].text} | held=${badges.held['String RPM'].text} | stale=${badges.states['Weight on bit'].text} | slips=${badges.inferred.Slips.text}`);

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
