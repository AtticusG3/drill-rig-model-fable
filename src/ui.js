import { LAYOUT } from './layout.js';
import { CAMERA_PRESETS, IS_TOUCH } from './scene.js';
import { MODES } from './animations.js';
import { setWireframe } from './materials.js';
import { runValidation } from './validation.js';
import { RACK_PICK_LIST } from './sim/rigState.js';
import { formatTime } from './site/dayNight.js';

// Text is always written as plain text, never parsed as HTML (flags can carry feed text).
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * Readouts always in view at the top of the panel: state key, label, unit and shown decimals.
 * The browser check reads the same precision from the data attributes.
 */
const READOUTS = [
  { key: 'bitDepth', label: 'Bit depth', unit: 'm', digits: 1 },
  { key: 'holeDepth', label: 'Hole depth', unit: 'm', digits: 1 },
  { key: 'flow', label: 'Flow', unit: 'L/min', digits: 0 },
  { key: 'spp', label: 'Standpipe', unit: 'kPa', digits: 0 },
  { key: 'tripTankVolume', label: 'Trip tank', unit: 'm³', digits: 2 },
  { key: 'pillTankVolume', label: 'Pill tank', unit: 'm³', digits: 2 },
];

/**
 * Plain words under the Sim speed slider, shown without hovering. The panel line states the step's
 * own factor times this setting, so the hint says the figure there already includes it. Activities
 * shown in real time (Idle manual control, Live, a halt) ignore the setting.
 */
export const SIM_SPEED_HINT = "Multiplies each step's own speed-up. The \"times faster than real\" figure at the top already includes it. Idle manual control and Live always run in real time.";

/** How much faster than real a factor is, in plain words. */
export function factorWords(f) {
  if (!Number.isFinite(f) || f <= 0) return 'time factor unknown';
  if (Math.abs(f - 1) < 0.005) return 'shown in real time';
  if (f > 1) return `shown ${roundFactor(f)} times faster than real`;
  return `shown ${roundFactor(1 / f)} times slower than real`;
}
/** Shown precision of a factor: whole numbers from 10, one decimal below. */
export function roundFactor(f) {
  return f >= 10 ? String(Math.round(f)) : String(Math.round(f * 10) / 10);
}

/**
 * The panel line: the running activity and how much faster than real it is shown (its factor times
 * the sim speed applied to it). Activities shown in real time say so. Never empty.
 */
export function panelLine(animator) {
  const s = animator.state;
  const name = LAYOUT.activities[s.activity]?.name ?? (s.activity || 'Idle');
  const sep = name.includes(':') ? ',' : ':';
  if (animator.paused) return `${name}${sep} paused (${factorWords(animator.shownFactor)} when running)`;
  return `${name}${sep} ${factorWords(animator.shownFactor)}`;
}

function slider(label, min, max, step, value, onInput, format = (v) => v.toFixed(1)) {
  const row = el('div', 'row');
  const lab = el('label', null, label);
  const input = el('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.step = step;
  input.value = value;
  const val = el('span', 'value', format(value));
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    const applied = onInput(v);
    val.textContent = format(applied ?? v);
  });
  row.append(lab, input, val);
  return { row, input, val, format };
}

function select(label, options, onChange) {
  const row = el('div', 'row');
  row.append(el('label', null, label));
  const s = el('select');
  for (const o of options) {
    const opt = el('option', null, o.name);
    opt.value = o.id;
    s.append(opt);
  }
  s.addEventListener('change', () => onChange(s.value));
  row.append(s);
  return { row, select: s };
}

function checkbox(label, checked, onChange) {
  const lab = el('label', 'check');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  lab.append(input, document.createTextNode(label));
  return lab;
}

function button(label, onClick, cls = 'btn') {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function toggleButton(label, onClick, cls = 'btn') {
  const b = button(label, onClick, cls);
  b.setAttribute('aria-pressed', 'false');
  b.setPressed = (on, nextLabel) => {
    const active = Boolean(on);
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
    if (nextLabel !== undefined && b.textContent !== nextLabel) b.textContent = nextLabel;
  };
  return b;
}

function statusLine(initialText = '', { cls = '', live = true } = {}) {
  const baseClass = cls ? `status-line ${cls}` : 'status-line';
  const node = el('div', baseClass, initialText);
  if (live) {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
  }
  node.setLevel = (level = '') => {
    const mod = level === 'warn' ? 'warn' : level === 'ok' ? 'ok' : '';
    const nextClass = mod ? `${baseClass} ${mod}` : baseClass;
    if (node.className !== nextClass) node.className = nextClass;
  };
  node.set = (text, level = '') => {
    const nextText = text ?? '';
    if (node.textContent !== nextText) node.textContent = nextText;
    node.setLevel(level);
  };
  return node;
}

/**
 * Dark control-room panel: rig controls, view controls, diagnostics.
 */
export function createUI({ animator, rig, cameraRig, labels, renderer, fly }) {
  const root = document.getElementById('ui');
  root.innerHTML = '';
  const s = animator.state;

  const header = el('div', 'panel-header');
  const headTop = el('div', 'head-top');
  headTop.append(el('h1', null, 'Rig Control'));
  const headerOp = el('span', 'op', '');          // current operation, shown while the panel is collapsed
  headTop.append(headerOp);
  const collapse = el('button', null, '–');
  collapse.type = 'button';
  collapse.setAttribute('aria-label', 'Show or hide the control panel');
  collapse.setAttribute('aria-controls', 'panel-body');
  collapse.setAttribute('aria-expanded', 'true');
  headTop.append(collapse);
  header.append(headTop);

  // Always in view, also with the panel collapsed: what the rig is doing and how much faster than
  // real it is shown, the main readings, and the latest refusal or halt message.
  const now = el('div', 'now');
  const nowLine = el('div', 'now-line', '');
  nowLine.setAttribute('role', 'status');
  nowLine.setAttribute('aria-live', 'polite');
  nowLine.setAttribute('aria-atomic', 'true');
  nowLine.setAttribute('aria-label', 'Running activity and time factor');
  const readouts = el('dl', 'readouts');
  readouts.setAttribute('aria-label', 'Rig readings');
  const readCells = {};
  for (const r of READOUTS) {
    const cell = el('div', 'readout');
    cell.dataset.key = r.key;
    cell.dataset.digits = r.digits;
    const dt = el('dt', null, r.label);
    const dd = el('dd', null, '');
    cell.append(dt, dd);
    readouts.append(cell);
    readCells[r.key] = dd;
  }
  const notice = el('div', 'notice', '');
  notice.setAttribute('role', 'alert');
  now.append(nowLine, readouts, notice);
  header.append(now);
  root.append(header);
  const body = el('div', 'panel-body');
  body.id = 'panel-body';
  root.append(body);

  // small screens: the panel is a bottom sheet (or a side sheet on a landscape phone) and starts closed
  const compact = window.matchMedia('(max-width: 720px), (pointer: coarse) and (max-height: 520px)');
  const portraitSheet = window.matchMedia('(max-width: 720px)');
  let layoutListener = () => {};
  function notifyLayout() {
    // size of the open sheet, so the 3D view can be centred in the part of the screen it leaves free
    const open = compact.matches && !root.classList.contains('collapsed');
    const r = root.getBoundingClientRect();
    if (!open) layoutListener(0, 0);
    else if (portraitSheet.matches) layoutListener(0, r.height / 2);
    else layoutListener(r.width / 2, 0);
  }
  function setCollapsed(on) {
    root.classList.toggle('collapsed', on);
    collapse.textContent = on ? '+' : '–';
    collapse.setAttribute('aria-expanded', String(!on));
    notifyLayout();
  }
  collapse.addEventListener('click', () => setCollapsed(!root.classList.contains('collapsed')));
  headTop.addEventListener('click', (e) => {
    if (!collapse.contains(e.target)) collapse.click();
  });
  setCollapsed(compact.matches);
  window.addEventListener('resize', notifyLayout);

  /* ---------------- Rig controls ---------------- */
  const rigSec = el('div', 'section');
  rigSec.append(el('h2', null, 'Rig Controls'));
  const mode = select('Mode', MODES, (v) => {
    animator.setMode(v);
    sync();
  });
  const hoist = slider('Hoist position', LAYOUT.hoistMin, LAYOUT.hoistMax, 0.05, animator.hoistTarget, (v) => animator.setHoistTarget(v), (v) => `${v.toFixed(1)} m`);
  const rpm = slider('RPM set-point', 0, 200, 1, s.rpmSet, (v) => { animator.setRPM(v); return s.rpmSet; }, (v) => `${Math.round(v)} rpm`);
  const speed = slider('Sim speed', 0.25, 4, 0.25, animator.simSpeed, (v) => { animator.simSpeed = v; return v; }, (v) => `${v.toFixed(2)}×`);
  // Plain words, always shown (no hover on phones): the panel line already includes this setting.
  const speedHint = el('div', 'row-hint', SIM_SPEED_HINT);
  speedHint.id = 'sim-speed-hint';
  speed.input.setAttribute('aria-describedby', speedHint.id);
  rigSec.append(mode.row, hoist.row, rpm.row, speed.row, speedHint);

  const btnRot = toggleButton('Start rotation', () => { animator.toggleRotation(); sync(); });
  const btnPipe = button('Build stands', () => { animator.startTransfer(); sync(); });
  const btnTripIn = button('Trip in', () => { animator.setMode('tripIn'); sync(); });
  btnTripIn.title = 'Run racked stands back to bottom on the trip tank';
  const btnPause = toggleButton('Pause', () => { animator.paused = !animator.paused; sync(); });
  const btnReset = button('Reset', () => { animator.reset(); sync(); });
  const btns = el('div', 'btn-row');
  btns.append(btnRot, btnPipe, btnTripIn);
  const btns2 = el('div', 'btn-row');
  btns2.append(btnPause, btnReset);
  rigSec.append(btns, btns2);
  const opLine = statusLine('', { cls: 'op' });
  rigSec.append(opLine);
  const status = statusLine('Ready.');
  rigSec.append(status);
  body.append(rigSec);

  animator.onStatus = (msg, level) => {
    status.set(msg, level);
  };

  /* ---------------- View controls ---------------- */
  const viewSec = el('div', 'section');
  viewSec.append(el('h2', null, 'View'));
  const cam = select('Camera preset', CAMERA_PRESETS, (id) => {
    const p = CAMERA_PRESETS.find((c) => c.id === id);
    if (p) cameraRig.flyTo(p);
  });
  viewSec.append(cam.row);
  const dn = rig.dayNight;
  const tod = slider('Time of day', 0, 24, 0.25, dn.state.time, (v) => { dn.setTime(v); return v; }, formatTime);
  viewSec.append(tod.row);
  viewSec.append(checkbox('Day / night cycle (24 h in 10 min)', dn.state.auto, (on) => { dn.state.auto = on; }));
  viewSec.append(checkbox('Show structural bracing', true, (on) => { rig.mast.bracing.visible = on; rig.sub.bracing.visible = on; }));
  viewSec.append(checkbox('Show drill string', true, (on) => { rig.string.group.visible = on; }));
  viewSec.append(checkbox('Show mud system', true, (on) => { rig.mud.group.visible = on; }));
  viewSec.append(checkbox('Show equipment labels', labels.visible, (on) => labels.setVisible(on)));
  viewSec.append(checkbox('Wireframe mode', false, (on) => setWireframe(on)));
  const setShadows = (on) => { renderer.shadowMap.enabled = on; rig.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); };
  const shadowBox = checkbox('Shadows', true, setShadows);
  viewSec.append(shadowBox);
  body.append(viewSec);

  /* ---------------- Site activity ---------------- */
  const siteSec = el('div', 'section');
  siteSec.append(el('h2', null, 'Site Activity'));
  siteSec.append(checkbox('Traffic, livestock and tumbleweeds', true, (on) => {
    rig.site.enabled = on;
    rig.wildlife.group.visible = on;
  }));
  const callTruck = (kind, name) => {
    const ok = rig.traffic.call(kind, rig.site.time);
    siteLine.set(
      ok ? `${name} called: watch the access road.` : 'A truck is already on site; wait for it to leave.',
      ok ? 'ok' : 'warn',
    );
  };
  const siteBtns = el('div', 'btn-row');
  siteBtns.append(button('Call water truck', () => callTruck('water', 'Water truck')), button('Call fuel truck', () => callTruck('fuel', 'Fuel truck')));
  siteSec.append(siteBtns);
  const siteLine = statusLine('Trucks also arrive on their own every minute or two.');
  siteSec.append(siteLine);
  body.append(siteSec);

  /* ---------------- Live telemetry ---------------- */
  const live = rig.live;
  const liveSec = el('div', 'section');
  liveSec.append(el('h2', null, 'Live Telemetry'));
  const urlInput = el('input', 'text');
  urlInput.type = 'text';
  urlInput.spellcheck = false;
  let savedUrl = null;
  try { savedUrl = localStorage.getItem('rigTelemetryUrl'); } catch { /* storage unavailable */ }
  urlInput.value = savedUrl || 'ws://localhost:8787';
  const urlRow = el('div', 'row');
  urlRow.append(urlInput);
  const btnConn = toggleButton('Connect', () => {
    if (live.client.state === 'disconnected') {
      const url = urlInput.value.trim();
      try { localStorage.setItem('rigTelemetryUrl', url); } catch { /* storage unavailable */ }
      live.client.connect(url);
      animator.setMode('live');
    } else {
      live.client.disconnect();
    }
    sync();
  });
  urlRow.append(btnConn);
  liveSec.append(urlRow);
  const liveLine = statusLine('', { live: false });
  const liveStatus = el('span', null, 'Not connected. Run "npm run telemetry" for a simulated rig feed, then Connect.');
  liveStatus.setAttribute('role', 'status');
  liveStatus.setAttribute('aria-live', 'polite');
  liveStatus.setAttribute('aria-atomic', 'true');
  const liveMetrics = el('span', null, '');
  liveLine.append(liveStatus, liveMetrics);
  liveSec.append(liveLine);
  const tele = el('div', 'tele');
  const teleRows = {};
  for (const [key, label] of [['blockHeight', 'Block height'], ['rpm', 'String RPM'], ['slips', 'Slips'], ['hookload', 'Hookload'], ['wob', 'Weight on bit'], ['torque', 'Torque'], ['spp', 'Standpipe pressure'], ['flow', 'Flow in'], ['bitDepth', 'Bit depth'], ['holeDepth', 'Hole depth']]) {
    const row = el('div', 'row');
    const v = el('span', 'q-missing', '–');
    row.append(el('span', null, label), v);
    teleRows[key] = v;
    tele.append(row);
  }
  liveSec.append(tele);
  const flagBox = el('div', 'tele-flags');
  liveSec.append(flagBox);
  body.append(liveSec);

  function updateLive(now) {
    const c = live.client;
    const connected = c.state !== 'disconnected';
    btnConn.setPressed(connected, connected ? 'Disconnect' : 'Connect');
    const inLive = animator.mode === 'live';
    const snap = inLive && live.driver.snap ? live.driver.snap : live.validator.snapshot(now);
    let statusText;
    let metricsText = '';
    let cls = '';
    if (c.state === 'disconnected') {
      statusText = c.lastError ? `Not connected. ${c.lastError}.` : 'Not connected. Run "npm run telemetry" for a simulated rig feed, then Connect.';
    } else if (c.state === 'connecting') {
      statusText = `Connecting to ${c.url}…`;
    } else if (c.state === 'retrying') {
      statusText = 'Connection closed — retrying…';
      cls = 'warn';
    } else if (snap.link === 'none') {
      statusText = 'Connected — waiting for the first valid message.';
    } else if (snap.link === 'live') {
      statusText = 'LIVE';
      metricsText = `  ${c.rate.toFixed(1)} msg/s · ${snap.stats.rejectedValues} values rejected · ${snap.stats.clampedValues} clamped · ${snap.stats.dropped + snap.stats.malformed} frames dropped`;
      cls = 'ok';
    } else {
      statusText = snap.link === 'stale' ? 'STALE' : 'LOST';
      metricsText = snap.link === 'stale'
        ? `  no valid data for ${(snap.ageMs / 1000).toFixed(0)} s — holding`
        : `  no data for ${(snap.ageMs / 1000).toFixed(0)} s — position held`;
      cls = 'warn';
    }
    if (c.state === 'open' && !inLive) statusText += ' Mode is not Live: the model is not following the feed.';
    if (liveStatus.textContent !== statusText) liveStatus.textContent = statusText;
    if (liveMetrics.textContent !== metricsText) liveMetrics.textContent = metricsText;
    liveLine.setLevel(cls);
    for (const [key, span] of Object.entries(teleRows)) {
      if (key === 'slips') {
        span.textContent = snap.link === 'none' ? '–' : `${snap.slips ? 'SET' : 'out'}${snap.slipsSource === 'reported' ? '' : ` (${snap.slipsSource})`}`;
        span.className = snap.link === 'none' ? 'q-missing' : snap.slipsSource === 'reported' ? 'q-good' : snap.slipsSource === 'inferred' ? 'q-clamped' : 'q-held';
        continue;
      }
      const ch = snap.channels[key];
      span.textContent = ch.value === null ? '–' : `${ch.value.toFixed(ch.digits)} ${ch.unit}`;
      span.className = `q-${ch.quality}`;
      span.title = ch.note || ch.quality;
    }
    const flags = [...snap.flags, ...live.driver.activeFlags(now)].slice(0, 6);
    flagBox.innerHTML = '';
    for (const f of flags) flagBox.append(el('div', `flag ${f.severity}`, f.text));
  }

  /* ---------------- Diagnostics ---------------- */
  const diagSec = el('div', 'section diag');
  diagSec.append(el('h2', null, 'Diagnostics'));
  const fields = {};
  for (const [key, label] of [
    ['fps', 'FPS'], ['tris', 'Triangles'], ['calls', 'Draw calls'], ['hoist', 'Hoist position'], ['rpm', 'Drill string RPM'],
    ['mode', 'Mode'], ['string', 'String held by'], ['setback', 'Stands in setback'], ['rack', 'Joints left (catwalk row)'], ['conn', 'Connections / racked / built'], ['traffic', 'Site traffic'],
  ]) {
    const row = el('div', 'row');
    const v = el('span', null, '–');
    row.append(el('span', null, label), v);
    fields[key] = v;
    diagSec.append(row);
  }
  const btnValidate = button('Run validation', () => {
    const results = runValidation(rig);
    const passed = results.filter((r) => r.pass).length;
    validationLine.set(
      `${passed}/${results.length} checks passed — details in the browser console (F12).`,
      passed === results.length ? 'ok' : 'warn',
    );
  });
  const vrow = el('div', 'btn-row');
  vrow.append(btnValidate);
  diagSec.append(vrow);
  const validationLine = statusLine('Validation runs automatically at start-up; see console.');
  diagSec.append(validationLine);
  body.append(diagSec);

  const hint = el('div');
  hint.id = 'hint';
  let hintTimer = 0;
  function showHint(flying) {
    hint.textContent = flying
      ? (IS_TOUCH ? 'Drag: look around · Hold the buttons or pinch: fly' : 'Drag: look · W/S: forward and back · A/D: sideways · E/Q: up and down · Shift: faster · Esc: orbit')
      : (IS_TOUCH ? 'One finger: orbit · Two fingers: pan and zoom · Tap the bar for controls' : 'Drag: orbit · Right-drag: pan · Wheel: zoom · W/S: fly · Keys 1–9: camera presets');
    hint.classList.remove('faded');
    clearTimeout(hintTimer);
    if (IS_TOUCH) hintTimer = setTimeout(() => hint.classList.add('faded'), 8000);
  }
  showHint(false);
  document.body.append(hint);

  /* ---------------- Fly camera: a switch, and on touch screens buttons to hold ---------------- */
  const flyBox = el('div');
  flyBox.id = 'fly';
  const flyBtn = toggleButton('Fly', () => { if (fly.active && !fly.leaving) fly.leave(); else fly.enter(); });
  flyBtn.title = 'Look anywhere, including straight up, and fly around the site';
  const pad = el('div', 'fly-pad');
  pad.hidden = true;
  if (IS_TOUCH) {
    for (const [move, sign, name] of [['forward', 'Fwd', 'Fly forward'], ['up', 'Up', 'Fly up'], ['back', 'Back', 'Fly back'], ['down', 'Down', 'Fly down']]) {
      const b = el('button', 'btn', sign);
      b.type = 'button';
      b.setAttribute('aria-label', name);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); fly.hold(move, true); });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) b.addEventListener(end, () => fly.hold(move, false));
      // Space or Enter holds the button down like a finger; a screen reader sends only a click, which moves one step
      const isPress = (e) => e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter';
      b.addEventListener('keydown', (e) => { if (isPress(e)) { e.preventDefault(); if (!e.repeat) fly.hold(move, true); } });
      b.addEventListener('keyup', (e) => { if (isPress(e)) { e.preventDefault(); fly.hold(move, false); } });
      b.addEventListener('click', (e) => { if (e.detail === 0) fly.step(move); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      pad.append(b);
    }
  }
  flyBox.append(pad, flyBtn);
  document.body.append(flyBox);
  // keep the buttons above the bottom sheet, whatever height its text gives it
  const placeFly = () => flyBox.style.setProperty('--sheet', `${portraitSheet.matches ? Math.round(root.getBoundingClientRect().height) : 0}px`);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(placeFly).observe(root);
  portraitSheet.addEventListener?.('change', placeFly);
  placeFly();
  function setFlying(on) {
    flyBtn.setPressed(on, on ? 'Stop flying' : 'Fly');
    pad.hidden = !on || !IS_TOUCH;
    showHint(on);
  }

  /* ---------------- sync + per-frame diagnostics ---------------- */
  function sync() {
    const manual = !animator.busy && animator.mode === 'idle';
    btnRot.setPressed(s.manualRotation, s.manualRotation ? 'Stop rotation' : 'Start rotation');
    btnRot.disabled = !manual;
    btnPipe.disabled = animator.busy && animator.mode === 'pipe';
    btnTripIn.disabled = animator.busy && animator.mode === 'tripIn';
    btnPause.setPressed(animator.paused, animator.paused ? 'Resume' : 'Pause');
    hoist.input.disabled = !manual;
    if (document.activeElement !== mode.select) mode.select.value = animator.pending || animator.mode;
  }
  sync();

  /** Panel line, readouts and notice: every frame, so they follow the state within one frame. */
  function updateNow() {
    const line = panelLine(animator);
    if (nowLine.textContent !== line) nowLine.textContent = line;
    nowLine.classList.toggle('paused', animator.paused);
    for (const r of READOUTS) {
      const v = s[r.key];
      readCells[r.key].textContent = Number.isFinite(v) ? `${v.toFixed(r.digits)} ${r.unit}` : '–';
    }
    const msg = animator.refusal ? `Refused: ${animator.refusal}` : s.halt ? `Stopped: ${s.halt}` : '';
    if (notice.textContent !== msg) notice.textContent = msg;
    notice.hidden = !msg;
  }
  updateNow();

  let frames = 0;
  let acc = 0;
  let lastDiag = 0;
  function update(dt, now) {
    frames++;
    acc += dt;
    const manual = !animator.busy && animator.mode === 'idle';
    if (!manual || document.activeElement !== hoist.input) {
      hoist.input.value = manual ? animator.hoistTarget : s.q;
      hoist.val.textContent = hoist.format(manual ? animator.hoistTarget : s.q);
    }
    opLine.set(`▶ ${animator.operation}`);
    if (headerOp.textContent !== animator.operation) headerOp.textContent = animator.operation;
    updateNow();
    if (now - lastDiag > 250) {
      lastDiag = now;
      const fps = acc > 0 ? frames / acc : 0;
      frames = 0;
      acc = 0;
      const info = renderer.info.render;
      fields.fps.textContent = fps.toFixed(0);
      fields.tris.textContent = info.triangles.toLocaleString();
      fields.calls.textContent = info.calls.toString();
      fields.hoist.textContent = `${s.q.toFixed(2)} m`;
      fields.rpm.textContent = s.connected ? `${Math.round(s.rpm)}` : '0 (broken out)';
      fields.mode.textContent = MODES.find((m) => m.id === animator.mode)?.name ?? animator.mode;
      fields.string.textContent = s.connected ? (s.slips > 0.5 ? 'top drive + slips' : 'top drive') : s.stringInElevator ? 'elevator' : 'slips';
      fields.setback.textContent = `${s.setback.filter(Boolean).length} / ${s.setback.length}`;
      fields.rack.textContent = `${RACK_PICK_LIST.length - s.rackPicked}`;
      fields.conn.textContent = `${s.connections} / ${s.standsRacked} / ${s.standsBuilt}`;
      fields.traffic.textContent = rig.traffic.state.status;
      updateLive(now);
      if (document.activeElement !== tod.input) {
        tod.input.value = dn.state.time;
        tod.val.textContent = formatTime(dn.state.time);
      }
      sync();
    }
  }

  return {
    update,
    sync,
    validationLine,
    setFlying,
    setCameraPreset: (id) => { cam.select.value = id; },
    setLayoutListener: (fn) => { layoutListener = fn; notifyLayout(); },
    setShadows: (on) => { shadowBox.querySelector('input').checked = on; setShadows(on); },
  };
}
