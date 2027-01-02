// Fast Node unit checks for src/ui.js (pure helpers, control bindings, mobile sheet, readouts,
// notices, and plain-text XSS escaping on hostile telemetry frames).
// Uses a lightweight in-memory DOM, matchMedia, and localStorage stub with zero external deps.
// Exit code 1 on any failure.
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { createState, deriveState } from '../src/sim/rigState.js';
import { LAYOUT } from '../src/layout.js';

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });

/* ---------------- lightweight in-memory DOM stub ---------------- */
const origDocument = globalThis.document;
const origWindow = globalThis.window;
const origLocalStorage = globalThis.localStorage;

const canvasCtx = new Proxy({}, {
  get(t, k) {
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray((w ?? x) * (h ?? y) * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return () => ({ width: 10 });
    return k in t ? t[k] : () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});

const unsafeInnerHTMLWrites = [];

class StubClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  _sync() { this.el._className = [...this.set].join(' '); }
  _fromString(s) {
    this.set.clear();
    for (const part of String(s || '').split(/\s+/)) if (part) this.set.add(part);
  }
  add(...names) { for (const n of names) if (n) this.set.add(n); this._sync(); }
  remove(...names) { for (const n of names) this.set.delete(n); this._sync(); }
  toggle(name, force) {
    const on = force === undefined ? !this.set.has(name) : Boolean(force);
    if (on) this.set.add(name);
    else this.set.delete(name);
    this._sync();
    return on;
  }
  contains(name) { return this.set.has(name); }
}

class StubElement {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this._className = '';
    this.classList = new StubClassList(this);
    this._textContent = '';
    this.id = '';
    this.type = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.title = '';
    this.width = 0;
    this.height = 0;
    this.rect = { width: 360, height: 420 };
    this.style = {
      props: new Map(),
      setProperty(k, v) { this.props.set(k, v); },
      getPropertyValue(k) { return this.props.get(k) || ''; },
    };
  }
  get className() { return this._className; }
  set className(v) { this._className = String(v || ''); this.classList._fromString(this._className); }
  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this.children.map((c) => c.textContent ?? '').join('');
  }
  set textContent(v) {
    this.children = [];
    this._textContent = String(v ?? '');
  }
  get innerHTML() { return this._textContent; }
  set innerHTML(v) {
    const s = String(v ?? '');
    if (s !== '') unsafeInnerHTMLWrites.push({ tag: this.tagName, className: this._className, html: s });
    this.children = [];
    this._textContent = s;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') this.children.push({ nodeType: 3, textContent: n });
      else if (n) this.children.push(n);
    }
  }
  appendChild(n) { this.children.push(n); return n; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) || []) fn(event);
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  getBoundingClientRect() { return this.rect; }
  getContext() { return canvasCtx; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel) {
    const out = [];
    const match = (el) => {
      if (el.nodeType !== 1) return false;
      if (sel.startsWith('#')) return el.id === sel.slice(1);
      if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
      return el.tagName === sel.toUpperCase();
    };
    const walk = (node) => {
      for (const c of node.children || []) {
        if (match(c)) out.push(c);
        if (c.children) walk(c);
      }
    };
    walk(this);
    return out;
  }
}

const mediaMatches = new Map();
const mediaListeners = new Map();
const windowListeners = new Map();
const storage = new Map();

const uiRoot = new StubElement('div');
uiRoot.id = 'ui';
const bodyEl = new StubElement('body');

globalThis.document = {
  body: bodyEl,
  activeElement: null,
  createElement: (tag) => new StubElement(tag),
  createElementNS: (_ns, tag) => new StubElement(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text ?? '') }),
  getElementById: (id) => (id === 'ui' ? uiRoot : null),
};
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  matchMedia(query) {
    return {
      get matches() { return Boolean(mediaMatches.get(query)); },
      addEventListener(type, fn) {
        if (!mediaListeners.has(query)) mediaListeners.set(query, []);
        mediaListeners.get(query).push({ type, fn });
      },
    };
  },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  dispatch(type, event = {}) {
    for (const fn of windowListeners.get(type) || []) fn(event);
  },
};
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => { storage.set(k, String(v)); },
};

// Exact hostile XSS frames from scripts/feed-browser-check.mjs (S1-01)
const HOSTILE_FRAMES = [
  '{"blockHeight":10,"units":{"blockHeight":"<img src=x onerror=\'window.__xss=1\'>"}}',
  '{"blockHeight":10,"slips":"<svg onload=__xss=2>"}',
  '{"blockHeight":"<b id=feedb>x</b>"}',
  '{"config":{"<img src=x onerror=__xss=3>":1}}',
  '{"config":{"blockWeight":"<details open ontoggle=__xss=4>"}}',
];
const EXPECTED_LITERALS = [
  "<img src=x onerror='window.__xss=1'>",
  '<svg onload=__xss',
  '<b id=feedb>x</b',
  '<img src=x onerror=__xss',
  '<details open on',
];

function makeHarness(opts = {}) {
  const s = createState();
  deriveState(s);
  s.activity = 'drilling';
  const calls = {
    modes: [], hoist: [], rpm: [], toggleRot: 0, transfer: 0, reset: 0,
    flyTo: [], time: [], labels: [], traffic: [], connect: [], disconnect: 0,
    flyEnter: 0, flyLeave: 0,
  };
  const animator = {
    state: s,
    mode: 'idle',
    pending: null,
    busy: false,
    paused: false,
    simSpeed: 1,
    shownFactor: 1,
    hoistTarget: s.q,
    operation: 'Manual control',
    refusal: null,
    onStatus: () => {},
    setMode(m) { calls.modes.push(m); this.mode = m; return true; },
    setHoistTarget(v) { calls.hoist.push(v); this.hoistTarget = v; return v; },
    setRPM(v) { calls.rpm.push(v); s.rpmSet = Math.max(0, Math.min(200, v)); },
    toggleRotation() { calls.toggleRot++; s.manualRotation = !s.manualRotation; return true; },
    startTransfer() { calls.transfer++; this.mode = 'pipe'; return true; },
    reset() { calls.reset++; },
  };
  const validator = new TelemetryValidator();
  const driver = new LiveDriver(validator);
  const client = {
    state: 'disconnected',
    url: '',
    rate: 5.0,
    lastError: '',
    connect(url) { calls.connect.push(url); this.url = url; this.state = 'connecting'; },
    disconnect() { calls.disconnect++; this.state = 'disconnected'; },
  };
  let shadowTraverseCount = 0;
  const rig = {
    dayNight: { state: { time: 11, auto: true }, setTime(v) { calls.time.push(v); this.state.time = v; } },
    mast: { bracing: { visible: true } },
    sub: { bracing: { visible: true } },
    string: { group: { visible: true } },
    mud: { group: { visible: true } },
    scene: { traverse(fn) { shadowTraverseCount++; fn({ material: { needsUpdate: false } }); } },
    site: { enabled: true, time: 42 },
    wildlife: { group: { visible: true } },
    traffic: {
      state: { status: 'clear' },
      call(kind, t) { calls.traffic.push({ kind, t }); return calls.traffic.length === 1; },
    },
    live: { client, validator, driver },
  };
  const cameraRig = { flyTo(p) { calls.flyTo.push(p.id); } };
  const labels = { visible: false, setVisible(on) { this.visible = on; calls.labels.push(on); } };
  const renderer = { shadowMap: { enabled: true }, info: { render: { triangles: 123456, calls: 210 } } };
  const fly = {
    active: false, leaving: false,
    enter() { calls.flyEnter++; this.active = true; },
    leave() { calls.flyLeave++; this.active = false; },
  };
  Object.assign(animator, opts.animator || {});
  return { animator, rig, cameraRig, labels, renderer, fly, calls, getShadowTraverseCount: () => shadowTraverseCount };
}

try {
  // Dynamic import after installing DOM/window/localStorage stubs
  const { factorWords, roundFactor, panelLine, createUI, SIM_SPEED_HINT } = await import('../src/ui.js');

  /* 1. Pure helpers */
  check(
    'roundFactor rounds >=10 to integers and <10 to one decimal',
    roundFactor(10) === '10' && roundFactor(143.6) === '144' && roundFactor(3.74) === '3.7' && roundFactor(1.25) === '1.3',
    `${roundFactor(10)}, ${roundFactor(143.6)}, ${roundFactor(3.74)}, ${roundFactor(1.25)}`,
  );
  check(
    'factorWords formats invalid, real time, faster, and slower factors',
    factorWords(NaN) === 'time factor unknown'
      && factorWords(0) === 'time factor unknown'
      && factorWords(1) === 'shown in real time'
      && factorWords(1.004) === 'shown in real time'
      && factorWords(144) === 'shown 144 times faster than real'
      && factorWords(0.25) === 'shown 4 times slower than real',
    factorWords(144),
  );
  check(
    'panelLine formats running, paused, colon separator, and fallback activity names',
    panelLine({ state: { activity: 'drilling' }, paused: false, shownFactor: 144 }) === `${LAYOUT.activities.drilling.name}: shown 144 times faster than real`
      && panelLine({ state: { activity: 'drilling' }, paused: true, shownFactor: 72 }) === `${LAYOUT.activities.drilling.name}: paused (shown 72 times faster than real when running)`
      && panelLine({ state: { activity: 'Custom: step' }, paused: false, shownFactor: 1 }) === 'Custom: step, shown in real time'
      && panelLine({ state: { activity: '' }, paused: false, shownFactor: 1 }) === 'Idle: shown in real time',
  );

  /* 2. Control bindings (desktop layout) */
  storage.set('rigTelemetryUrl', 'ws://saved.example:9000');
  const h = makeHarness();
  bodyEl.children = [];
  const ui = createUI(h);

  const selects = uiRoot.querySelectorAll('select');
  const modeSelect = selects[0];
  const camSelect = selects[1];
  const rangeInputs = uiRoot.querySelectorAll('input').filter((i) => i.type === 'range');
  const [hoistInput, rpmInput, speedInput, todInput] = rangeInputs;
  const buttons = uiRoot.querySelectorAll('button');
  const findBtn = (label) => buttons.find((b) => b.textContent === label);

  // Mode select
  modeSelect.value = 'hoisting';
  modeSelect.dispatch('change');
  check('Mode select invokes animator.setMode', h.calls.modes.includes('hoisting'));

  // Sliders
  hoistInput.value = '22.5';
  hoistInput.dispatch('input');
  rpmInput.value = '135';
  rpmInput.dispatch('input');
  speedInput.value = '2.5';
  speedInput.dispatch('input');
  todInput.value = '18.5';
  todInput.dispatch('input');
  const speedHintEl = uiRoot.querySelector('#sim-speed-hint');
  check(
    'Sliders update hoist, RPM, sim speed, time of day, and sim-speed hint',
    h.calls.hoist.at(-1) === 22.5
      && h.calls.rpm.at(-1) === 135
      && h.animator.simSpeed === 2.5
      && h.calls.time.at(-1) === 18.5
      && speedHintEl?.textContent === SIM_SPEED_HINT
      && speedInput.getAttribute('aria-describedby') === 'sim-speed-hint',
  );

  // Action buttons
  h.animator.mode = 'idle';
  h.animator.busy = false;
  ui.sync();
  const btnRot = findBtn('Start rotation');
  const btnPipe = findBtn('Build stands');
  const btnTripIn = findBtn('Trip in');
  const btnPause = findBtn('Pause');
  const btnReset = findBtn('Reset');

  btnRot.dispatch('click');
  const rotActive = btnRot.textContent === 'Stop rotation' && btnRot.classList.contains('active');
  btnPipe.dispatch('click');
  btnTripIn.dispatch('click');
  btnPause.dispatch('click');
  const pausedBtn = h.animator.paused === true && btnPause.textContent === 'Resume' && btnPause.classList.contains('active');
  btnPause.dispatch('click');
  btnReset.dispatch('click');
  check(
    'Action buttons wire rotation, build stands, trip in, pause/resume, and reset',
    h.calls.toggleRot === 1 && rotActive && h.calls.transfer === 1 && h.calls.modes.includes('tripIn') && pausedBtn && h.calls.reset === 1,
  );

  // Disabled button states when busy
  h.animator.busy = true;
  h.animator.mode = 'pipe';
  ui.sync();
  check(
    'sync() disables manual rotation, hoist slider, and active procedure buttons when busy',
    btnRot.disabled === true && hoistInput.disabled === true && btnPipe.disabled === true && btnTripIn.disabled === false,
  );

  // Camera preset + shadows + site truck buttons + fly toggle
  camSelect.value = 'floor';
  camSelect.dispatch('change');
  ui.setCameraPreset('top');
  ui.setShadows(false);
  const waterBtn = findBtn('Call water truck');
  const fuelBtn = findBtn('Call fuel truck');
  waterBtn.dispatch('click');
  fuelBtn.dispatch('click');
  const flyBtn = bodyEl.querySelector('#fly').querySelector('button');
  flyBtn.dispatch('click');
  ui.setFlying(true);
  const flyActive = flyBtn.textContent === 'Stop flying' && flyBtn.getAttribute('aria-pressed') === 'true';
  flyBtn.dispatch('click');
  ui.setFlying(false);
  check(
    'View, shadow, traffic, and fly controls update rig and UI state',
    h.calls.flyTo.includes('floor') && camSelect.value === 'top'
      && h.renderer.shadowMap.enabled === false && h.getShadowTraverseCount() > 0
      && h.calls.traffic.length === 2 && h.calls.flyEnter === 1 && h.calls.flyLeave === 1 && flyActive,
  );

  // Live telemetry connect/disconnect toggle & localStorage
  const urlInput = uiRoot.querySelectorAll('input').find((i) => i.type === 'text');
  const btnConn = findBtn('Connect');
  const initialSavedUrl = urlInput.value;
  urlInput.value = '  ws://new-rig.example:8787  ';
  btnConn.dispatch('click');
  const connectedCall = h.calls.connect.at(-1);
  const savedAfterConnect = storage.get('rigTelemetryUrl');
  btnConn.dispatch('click');
  check(
    'Live connect button loads/saves localStorage URL and toggles connect/disconnect',
    initialSavedUrl === 'ws://saved.example:9000'
      && connectedCall === 'ws://new-rig.example:8787'
      && savedAfterConnect === 'ws://new-rig.example:8787'
      && h.calls.modes.includes('live')
      && h.calls.disconnect === 1,
  );

  /* 3. Readouts and notice updates */
  h.animator.mode = 'drilling';
  h.animator.busy = true;
  h.animator.paused = false;
  h.animator.shownFactor = 144;
  h.animator.operation = 'Drilling ahead';
  h.animator.state.activity = 'drilling';
  h.animator.state.bitDepth = 999.5;
  h.animator.state.holeDepth = 1000.0;
  h.animator.state.flow = 2300.4;
  h.animator.state.spp = 17499.6;
  h.animator.state.tripTankVolume = 4.125;
  h.animator.state.pillTankVolume = NaN;
  h.animator.refusal = 'Setback is empty.';
  ui.update(0.016, 500);

  const readoutMap = {};
  for (const cell of uiRoot.querySelectorAll('.readout')) {
    readoutMap[cell.dataset.key] = cell.querySelector('dd').textContent;
  }
  const noticeEl = uiRoot.querySelector('.notice');
  const refusalShown = noticeEl.textContent === 'Refused: Setback is empty.' && noticeEl.hidden === false;

  h.animator.refusal = null;
  h.animator.state.halt = 'Setback full.';
  ui.update(0.016, 600);
  const haltShown = noticeEl.textContent === 'Stopped: Setback full.' && noticeEl.hidden === false;

  h.animator.state.halt = null;
  ui.update(0.016, 700);
  const noticeHidden = noticeEl.textContent === '' && noticeEl.hidden === true;

  check(
    'Readouts format to exact precision (and – for non-finite) and notice reflects refusal/halt/clear',
    readoutMap.bitDepth === '999.5 m'
      && readoutMap.holeDepth === '1000.0 m'
      && readoutMap.flow === '2300 L/min'
      && readoutMap.spp === '17500 kPa'
      && readoutMap.tripTankVolume === '4.13 m³'
      && readoutMap.pillTankVolume === '–'
      && refusalShown && haltShown && noticeHidden,
    JSON.stringify(readoutMap),
  );

  /* 4. Plain-text XSS escaping on hostile telemetry frames */
  unsafeInnerHTMLWrites.length = 0;
  h.animator.mode = 'live';
  h.rig.live.client.state = 'open';
  const flagBox = uiRoot.querySelector('.tele-flags');
  const missingLiterals = [];
  let injectedChildElements = 0;
  let now = 2000;
  for (let i = 0; i < HOSTILE_FRAMES.length; i++) {
    now += 400; // > 250 ms so update() refreshes updateLive(now)
    h.rig.live.validator.ingest(HOSTILE_FRAMES[i], now);
    h.rig.live.driver.snap = null;
    ui.update(0.016, now);
    const flagTexts = flagBox.children.map((c) => c.textContent);
    if (!flagTexts.some((t) => t.includes(EXPECTED_LITERALS[i]))) {
      missingLiterals.push(`frame ${i}: expected "${EXPECTED_LITERALS[i]}" in [${flagTexts.join(' | ')}]`);
    }
    for (const f of flagBox.children) {
      if (f.children.some((c) => c.nodeType === 1)) injectedChildElements++;
    }
  }
  check(
    'Hostile telemetry XSS payloads render as plain text via textContent with zero HTML injection',
    missingLiterals.length === 0 && injectedChildElements === 0 && unsafeInnerHTMLWrites.length === 0,
    missingLiterals.length ? missingLiterals.join('; ') : `unsafeInnerHTML=${unsafeInnerHTMLWrites.length}, injectedChildren=${injectedChildElements}`,
  );

  /* 5. Mobile sheet collapse and layout listener callbacks */
  const COMPACT_Q = '(max-width: 720px), (pointer: coarse) and (max-height: 520px)';
  const PORTRAIT_Q = '(max-width: 720px)';
  mediaMatches.set(COMPACT_Q, true);
  mediaMatches.set(PORTRAIT_Q, true);
  uiRoot.className = '';
  uiRoot.rect = { width: 390, height: 320 };
  const hm = makeHarness();
  const uiMobile = createUI(hm);
  const headTop = uiRoot.querySelector('.head-top');
  const collapseBtn = headTop.querySelector('button');
  const layoutEvents = [];
  uiMobile.setLayoutListener((dx, dy) => layoutEvents.push([dx, dy]));

  const startedCollapsed = uiRoot.classList.contains('collapsed') && collapseBtn.textContent === '+'
    && layoutEvents.at(-1)[0] === 0 && layoutEvents.at(-1)[1] === 0;

  // Tap header -> open in portrait -> (0, height/2)
  headTop.dispatch('click');
  const portraitOpen = !uiRoot.classList.contains('collapsed') && collapseBtn.textContent === '–'
    && layoutEvents.at(-1)[0] === 0 && layoutEvents.at(-1)[1] === 160;

  // Switch to landscape side sheet and fire resize -> (width/2, 0)
  mediaMatches.set(PORTRAIT_Q, false);
  uiRoot.rect = { width: 300, height: 400 };
  window.dispatch('resize');
  const landscapeOpen = layoutEvents.at(-1)[0] === 150 && layoutEvents.at(-1)[1] === 0;

  // Tap header again -> collapsed -> (0, 0)
  headTop.dispatch('click');
  const closedAgain = uiRoot.classList.contains('collapsed') && collapseBtn.textContent === '+'
    && layoutEvents.at(-1)[0] === 0 && layoutEvents.at(-1)[1] === 0;

  check(
    'Mobile sheet starts collapsed, toggles open/closed, and reports portrait/landscape layout offsets',
    startedCollapsed && portraitOpen && landscapeOpen && closedAgain,
    `events=${JSON.stringify(layoutEvents)}`,
  );
} finally {
  globalThis.document = origDocument;
  globalThis.window = origWindow;
  globalThis.localStorage = origLocalStorage;
}

let failed = 0;
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  if (!r.pass) failed++;
}
console.log(`\n${results.length - failed}/${results.length} UI checks passed.`);
if (failed > 0) process.exit(1);
