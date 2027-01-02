// Headless checks of the live-telemetry path: validation of out-of-spec data, and the
// live driver mirroring a simulated rig (clean feed, then a feed with injected faults).
// Exit code 1 on any failure.
import { TelemetryValidator } from '../src/telemetry/validator.js';
import { TelemetryClient } from '../src/telemetry/client.js';
import { LiveDriver } from '../src/telemetry/liveDriver.js';
import { createState, deriveState, tickHandler } from '../src/sim/rigState.js';
import { tickRotation } from '../src/sim/sequencer.js';
import { LAYOUT as L } from '../src/layout.js';
import { RigFeed, toImperial } from './lib/rig-feed.mjs';

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const hasFlag = (snap, code) => snap.flags.some((f) => f.code === code);
const T0 = 1.7e12;      // epoch ms base for message timestamps

/* ---------------- validator unit checks ---------------- */
{
  const v = new TelemetryValidator();
  v.ingest({ ts: T0 + 1000, blockHeight: 50, hookload: 200, spp: 2000, flow: 500, unitSystem: 'imperial' }, 0);
  const s = v.snapshot(10);
  check('Units: imperial message converted to SI', near(s.channels.blockHeight.value, 15.24, 1e-3) && near(s.channels.hookload.value, 889.6, 0.1) && near(s.channels.spp.value, 13789.5, 1) && near(s.channels.flow.value, 1892.7, 0.1),
    `block ${s.channels.blockHeight.value.toFixed(2)} m, hookload ${s.channels.hookload.value.toFixed(0)} kN`);
  v.ingest({ ts: T0 + 1200, BPOS: 52, units: { BPOS: 'ft' } }, 200);
  check('Aliases and per-channel units', near(v.snapshot(210).channels.blockHeight.value, 52 * 0.3048, 1e-3));
}
{
  // Prototype-property unit names, whitespace/case variants, non-string unit values, and LiveDriver defense in depth
  const v = new TelemetryValidator();
  const d = new LiveDriver(v);
  const state = createState();
  deriveState(state);
  d.attach(state);

  v.ingest(JSON.stringify({ ts: T0 + 1000, blockHeight: 10, rpm: 60, slips: false }), 100);
  d.update(state, 0.05, 100);

  v.ingest(JSON.stringify({
    ts: T0 + 1500, blockHeight: 10, rpm: 60, slips: false,
    units: { blockHeight: 'constructor', rpm: '__proto__' },
  }), 600);
  const snap1 = d.update(state, 0.05, 600);
  check('Prototype-property units (constructor, __proto__) keep channels and live state finite and raise unit flags',
    Number.isFinite(snap1.channels.blockHeight.value) && Number.isFinite(snap1.channels.rpm.value)
    && Number.isFinite(state.q) && Number.isFinite(state.rpm)
    && hasFlag(snap1, 'blockHeight.unit') && hasFlag(snap1, 'rpm.unit'),
    `block=${snap1.channels.blockHeight.value}, rpm=${snap1.channels.rpm.value}, q=${state.q}, s.rpm=${state.rpm}`);

  // Whitespace-padded / uppercased prototype names and non-string unit values must not throw or produce NaN
  const edgeUnits = [
    { blockHeight: ' constructor ', rpm: '__PROTO__', spp: 'toString' },
    { blockHeight: 123, rpm: 0, hookload: ['klbf'], torque: { a: 1 }, flow: false },
  ];
  let edgeOk = true;
  let t = 1100;
  for (const units of edgeUnits) {
    t += 500;
    v.ingest(JSON.stringify({ ts: T0 + t, blockHeight: 10, rpm: 60, spp: 5000, hookload: 400, torque: 10, flow: 1000, slips: false, units }), t);
    const snap = d.update(state, 0.05, t);
    if (!Number.isFinite(snap.channels.blockHeight.value) || !Number.isFinite(snap.channels.rpm.value)
      || !Number.isFinite(state.q) || !Number.isFinite(state.rpm)
      || !hasFlag(snap, 'blockHeight.unit') || !hasFlag(snap, 'rpm.unit')) {
      edgeOk = false;
    }
  }
  check('Padded/uppercased prototype units and non-string unit values are safely flagged without NaN', edgeOk);

  // Unknown prototype unit on an uninitialized channel must not store NaN
  const v2 = new TelemetryValidator();
  v2.ingest(JSON.stringify({ ts: T0 + 1000, blockHeight: 10, rpm: 60, units: { blockHeight: 'constructor', rpm: 'valueOf' } }), 100);
  const s2 = v2.snapshot(110);
  check('Prototype-property unit on uninitialized channel never stores NaN',
    Number.isFinite(s2.channels.blockHeight.value) && Number.isFinite(s2.channels.rpm.value)
    && hasFlag(s2, 'blockHeight.unit') && hasFlag(s2, 'rpm.unit'));

  // Overflow during unit conversion is rejected and holds the last good value
  v2.ingest(JSON.stringify({ ts: T0 + 1500, spp: 5000 }), 600);
  v2.ingest(JSON.stringify({ ts: T0 + 2000, spp: 1e308, units: { spp: 'mpa' } }), 1100);
  const s3 = v2.snapshot(1110);
  check('Non-finite value after unit conversion is rejected and holds last good value',
    s3.channels.spp.value === 5000 && s3.channels.spp.quality === 'held' && hasFlag(s3, 'spp.invalid'));

  // Defense in depth: LiveDriver ignores NaN q/rpm targets from a snapshot
  const prevQ = state.q;
  const prevRpm = state.rpm;
  const fakeDriver = new LiveDriver({
    snapshot: () => ({
      link: 'live', ageMs: 0, channels: {}, q: Number.NaN, blockFresh: true,
      slips: false, slipsSource: 'reported', rpm: Number.NaN, rpmReported: 0,
      pumpsOn: false, onBottom: false, flags: [], stats: {},
    }),
  });
  fakeDriver.attach(state);
  fakeDriver.update(state, 0.05, 2000);
  check('LiveDriver guards against non-finite snapshot q and rpm targets',
    Number.isFinite(state.q) && Number.isFinite(state.rpm) && state.q === prevQ && state.rpm === prevRpm);
}
{
  const v = new TelemetryValidator();
  v.ingest({ ts: T0 + 1, blockHeight: 12, rpm: 80 }, 0);
  v.ingest({ ts: T0 + 200, blockHeight: 'abc', rpm: null }, 200);
  let s = v.snapshot(210);
  check('Non-numeric values are rejected and the last good value is held', s.channels.blockHeight.value === 12 && s.channels.rpm.value === 80 && s.channels.blockHeight.quality === 'held' && hasFlag(s, 'blockHeight.invalid'));
  v.ingest({ ts: T0 + 400, blockHeight: 500 }, 400);
  s = v.snapshot(410);
  check('Implausible value (block 500 m) is rejected as a sensor fault', s.channels.blockHeight.value === 12 && hasFlag(s, 'blockHeight.range'));
  v.ingest('{not json', 500);
  check('Malformed frame is ignored', v.stats.malformed === 1 && hasFlag(v.snapshot(510), 'frame.malformed'));
}
{
  const v = new TelemetryValidator();
  let t = 0;
  const send = (bh) => { t += 200; v.ingest({ ts: T0 + t, blockHeight: bh }, t); return v.snapshot(t + 1); };
  send(10); send(10.2);
  let s = send(28);                       // single-sample spike
  const held = s.channels.blockHeight.value === 10.2 && hasFlag(s, 'blockHeight.spike');
  s = send(10.4);
  check('Single-sample spike is rejected, normal data resumes', held && s.channels.blockHeight.value === 10.4, `after spike ${s.channels.blockHeight.value}`);
  send(25); send(25.1);
  s = send(25.2);                         // third agreeing sample
  check('A jump that persists for 3 samples is accepted as a step change', near(s.channels.blockHeight.value, 25.2) && hasFlag(s, 'blockHeight.step'));
  s = send(25.3); send(25.4);
  t += 200; v.ingest({ ts: T0 + t, blockHeight: 26.0, rpm: -3 }, t);
  check('Small negative RPM noise snaps to zero', v.snapshot(t + 1).channels.rpm.value === 0);
}
{
  const v = new TelemetryValidator();
  let t = 0;
  let s;
  for (const bh of [28, 29.5, 31, 32.5, 33]) { t += 500; v.ingest({ ts: T0 + t, blockHeight: bh }, t); s = v.snapshot(t + 1); }
  check('Value beyond model travel is clamped to the crown-saver limit and flagged', near(s.channels.blockHeight.value, L.hoistMax - L.rotaryTopY) && s.channels.blockHeight.quality === 'clamped' && hasFlag(s, 'blockHeight.clamp'), `shown ${s.channels.blockHeight.value.toFixed(2)} m`);
  v.ingest({ ts: T0 + t - 2000, blockHeight: 5 }, t + 100);
  check('Out-of-order sample is dropped', v.stats.dropped === 1 && near(v.snapshot(t + 110).channels.blockHeight.value, L.hoistMax - L.rotaryTopY));
  check('Link goes stale after 3 s and lost after 10 s without data', v.snapshot(t + 2000).link === 'live' && v.snapshot(t + 4000).link === 'stale' && v.snapshot(t + 11000).link === 'lost');
}
{
  const v = new TelemetryValidator();
  v.ingest({ ts: T0 + 1, blockHeight: 10, hookload: 255, rpm: 0 }, 0);
  let s = v.snapshot(10);
  const inferredIn = s.slips === true && s.slipsSource === 'inferred';
  v.ingest({ ts: T0 + 500, blockHeight: 10, hookload: 720, rpm: 0 }, 500);
  s = v.snapshot(510);
  check('Slips inferred from hookload when no slips signal is sent', inferredIn && s.slips === false && s.slipsSource === 'inferred');
  v.ingest({ ts: T0 + 1000, blockHeight: 10, hookload: 720, rpm: 90, slips: 'SET' }, 1000);
  s = v.snapshot(1010);
  check('Slips sensor contradicted by hookload and rotation is overridden', s.slips === false && s.slipsSource === 'overridden' && s.rpm === 90 && hasFlag(s, 'slips.override'));
  v.ingest({ ts: T0 + 1500, blockHeight: 10, hookload: 255, rpm: 90, slips: true }, 1500);
  s = v.snapshot(1510);
  check('RPM reported with slips set is not applied to the string', s.slips === true && s.rpm === 0 && s.rpmReported === 90 && hasFlag(s, 'rpm.slips'));
  v.ingest({ ts: T0 + 2000, slips: 'maybe' }, 2000);
  s = v.snapshot(2010);
  check('Unreadable slips status holds the last state', s.slips === true && hasFlag(s, 'slips.invalid'));
}

/* ---------------- feed settings (feed safety) ---------------- */
// Shown block height and slips inferred from hookload after the given raw config frames.
const afterConfig = (frames, hookload = 500) => {
  const v = new TelemetryValidator();
  let t = 0;
  for (const f of frames) { t += 100; v.ingest(f, t); }
  t += 100;
  v.ingest({ ts: T0 + t, blockHeight: 16, hookload, rpm: 0 }, t);
  return { v, s: v.snapshot(t + 1) };
};
const flagText = (snap, code) => snap.flags.find((f) => f.code === code)?.text ?? '';
{
  const shown = [-15, 0, 15].map((d) => afterConfig([`{"config":{"blockDatum":${d}}}`]).s.channels.blockHeight.value);
  check('Feed block offset -15, 0 and 15 m moves block height 16 to 1, 16 and 31 m', near(shown[0], 1) && near(shown[1], 16) && near(shown[2], 31), `shown ${shown.join(', ')} m`);
  const light = afterConfig(['{"config":{"blockWeight":50}}'], 250).s;
  const heavy = afterConfig(['{"config":{"blockWeight":1000}}'], 900).s;
  const lightDefault = afterConfig([], 250).s;
  const heavyDefault = afterConfig([], 900).s;
  check('Feed block weight 50 and 1000 kN change the slips state inferred from hookload',
    light.slipsSource === 'inferred' && light.slips === false && heavy.slipsSource === 'inferred' && heavy.slips === true && lightDefault.slips === true && heavyDefault.slips === false,
    `weight 50, hookload 250: ${light.slips ? 'SET' : 'out'}; weight 1000, hookload 900: ${heavy.slips ? 'SET' : 'out'} (default weight: ${lightDefault.slips ? 'SET' : 'out'}, ${heavyDefault.slips ? 'SET' : 'out'})`);
}
{
  const common = ['"3"', '"x"', 'null', 'true', '[5]', '{}', '1e999'];
  const bad = { blockDatum: [...common, '15.01', '-15.01'], blockWeight: [...common, '49.9', '1000.1'] };
  const good = { blockDatum: 7, blockWeight: 600 };
  const fails = [];
  let cases = 0;
  for (const [key, values] of Object.entries(bad)) {
    for (const raw of values) {
      for (const start of [null, good[key]]) {
        cases++;
        const frames = start === null ? [] : [`{"config":{"${key}":${start}}}`];
        frames.push(`{"config":{"${key}":${raw}}}`);
        // hookload 500 reads slips out with the default 250 kN weight and SET with 600 kN
        const { v, s } = afterConfig(frames, 500);
        const expect = start ?? (key === 'blockDatum' ? 0 : 250);
        const kept = key === 'blockDatum' ? near(s.channels.blockHeight.value, 16 + expect) : s.slipsSource === 'inferred' && s.slips === (expect === 600);
        const flagged = flagText(s, `config.${key}`).includes(key);
        if (!kept || !flagged) fails.push(`${key}=${raw} after ${start ?? 'default'}: ${kept ? '' : `not kept (config ${JSON.stringify(v.config[key])}) `}${flagged ? '' : 'no flag'}`);
      }
    }
  }
  check('Invalid or out-of-range block offset and weight are refused, flagged by name, previous value kept', fails.length === 0, fails.slice(0, 6).join('; ') || `${cases} cases`);
  const { v, s } = afterConfig(['{"config":{"blockDatum":2,"blockWeight":"x"}}'], 500);
  check('A valid setting in the same message still applies when the other is refused', near(s.channels.blockHeight.value, 18) && s.slips === false && flagText(s, 'config.blockWeight').includes('blockWeight'),
    `block ${s.channels.blockHeight.value} m, blockWeight ${JSON.stringify(v.config.blockWeight)}`);
}
{
  const fails = [];
  const ignored = (frame, test, flagCode = 'config.ignored') => {
    const { v, s } = afterConfig([frame], 500);
    const why = test(v, s);
    if (why) fails.push(`${frame}: ${why}`);
    if (!hasFlag(s, flagCode)) fails.push(`${frame}: no ${flagCode} flag`);
  };
  ignored('{"config":{"staleAfterMs":1e12}}', (v) => (v.snapshot(4000).link !== 'stale' ? 'link not stale after 4 s' : ''));
  ignored('{"config":{"spikeConfirm":1}}', (v) => {
    v.ingest({ ts: T0 + 500, blockHeight: 30 }, 500);
    return v.snapshot(501).channels.blockHeight.value !== 16 ? 'single spike accepted' : '';
  });
  ignored('{"config":{"flagHoldMs":0}}', (v, s) => (s.flags.length === 0 ? 'flags no longer shown' : ''));
  ignored('{"config":{"__proto__":{"blockWeight":5000}}}', (v, s) => (v.config.blockWeight !== 250 || s.slips !== false || Object.getPrototypeOf(v.config) !== Object.prototype || {}.blockWeight !== undefined ? 'block weight or prototype changed' : ''));
  ignored('{"config":{"foo":1}}', (v) => ('foo' in v.config ? 'foo stored in config' : ''));
  for (const k of ['data', 'values']) {
    ignored(`{"${k}":{"config":{"blockDatum":5}}}`, (v, s) => (!near(s.channels.blockHeight.value, 16) ? 'nested block offset applied' : ''), 'config.nested');
  }
  // a feed sending endless different setting names must not grow the flag list
  const v = new TelemetryValidator();
  for (let i = 0; i < 500; i++) v.ingest(`{"config":{"name${i}":1}}`, i);
  const longest = Math.max(0, ...[...v.flags.values()].map((f) => f.text.length));
  if (v.flags.size > 3 || longest > 200) fails.push(`500 names: ${v.flags.size} flags, longest ${longest} chars`);
  check('Other feed settings and config under data or values are ignored with a flag and change nothing', fails.length === 0, fails.slice(0, 6).join('; '));

  // hostile feed: many unique unknown keys and huge/non-string unknown unit values must stay bounded
  const hv = new TelemetryValidator();
  const hFails = [];
  for (let f = 0; f < 20; f++) {
    const frame = { blockHeight: 10 };
    for (let k = 0; k < 100; k++) frame[`unknown_key_${f}_${k}_${'x'.repeat(80)}`] = k;
    hv.ingest(frame, f * 100);
  }
  const longestKey = Math.max(0, ...[...hv.unknownKeys].map((k) => k.length));
  if (hv.unknownKeys.size > 64 || longestKey > 33) hFails.push(`unknownKeys size ${hv.unknownKeys.size}, longest key ${longestKey}`);
  let longestFlag = 0;
  for (const badUnit of ['U'.repeat(100000), [1, 2, 3], { a: 1 }, Object.create(null), 'toString']) {
    hv.ingest({ blockHeight: 10.5, units: { blockHeight: badUnit } }, 2100);
    const snap = hv.snapshot(2150);
    const unitFlag = snap.flags.find((fl) => fl.code === 'blockHeight.unit');
    if (!unitFlag) hFails.push(`missing blockHeight.unit flag for ${typeof badUnit}`);
    longestFlag = Math.max(longestFlag, ...[...hv.flags.values()].map((fl) => fl.text.length));
  }
  if (longestFlag > 200) hFails.push(`longest flag ${longestFlag} chars`);
  const uv = new TelemetryValidator();
  uv.ingest({ blockHeight: 50, hookload: 200, torque: 10, units: { blockHeight: 'ft', hookload: 'klbf', torque: 'kft.lbf' } }, 100);
  const uSnap = uv.snapshot(110);
  if (hasFlag(uSnap, 'blockHeight.unit') || hasFlag(uSnap, 'hookload.unit') || hasFlag(uSnap, 'torque.unit')) hFails.push('valid short units raised unit flag');
  if (!near(uSnap.channels.blockHeight.value, 50 * 0.3048, 1e-3) || !near(uSnap.channels.hookload.value, 200 * 4.4482216, 0.1) || !near(uSnap.channels.torque.value, 10 * 1.3558179, 1e-3)) hFails.push('valid short units did not convert');
  check('Unknown telemetry keys stay bounded and unknown/non-string unit flags stay clipped', hFails.length === 0, hFails.join('; ') || `unknownKeys ${hv.unknownKeys.size}, longest key ${longestKey}, longest flag ${longestFlag}`);

  const c = new TelemetryValidator();
  c.configure({ staleAfterMs: 4321, spikeConfirm: 5 });
  c.ingest({ ts: T0, blockHeight: 10 }, 0);
  check('Console configure() still sets any limit', c.config.staleAfterMs === 4321 && c.config.spikeConfirm === 5 && c.snapshot(4000).link === 'live' && c.snapshot(4400).link === 'stale');
}

/* ---------------- non-primitive JSON coercion safety ---------------- */
{
  const payloads = [
    ['unitSystem object', '{"unitSystem":{"toString":1},"blockHeight":10}', null, true],
    ['unitSystem null-proto-like', '{"unitSystem":{"toString":null,"valueOf":null},"blockHeight":10}', null, true],
    ['unitSystem nested array', '{"unitSystem":[[1,2]],"blockHeight":10}', null, true],
    ['ts object', '{"ts":{"toString":1},"blockHeight":10}', 'ts.invalid', true],
    ['ts null-proto-like', '{"ts":{"toString":null,"valueOf":null},"blockHeight":10}', 'ts.invalid', true],
    ['ts nested array', '{"ts":[[1,2]],"blockHeight":10}', 'ts.invalid', true],
    ['slips object', '{"slips":{"toString":1}}', 'slips.invalid', false],
    ['slips null-proto-like', '{"slips":{"toString":null,"valueOf":null}}', 'slips.invalid', false],
    ['slips nested array', '{"slips":[[true]]}', 'slips.invalid', false],
    ['mixed blockHeight before bad rpm', '{"blockHeight":10,"rpm":{"toString":1}}', 'rpm.invalid', true],
    ['mixed bad rpm before blockHeight', '{"rpm":{"toString":null,"valueOf":null},"blockHeight":10}', 'rpm.invalid', true],
    ['numeric nested array', '{"blockHeight":10,"rpm":[[1,2]]}', 'rpm.invalid', true],
    ['units object', '{"blockHeight":10,"units":{"blockHeight":{"toString":1}}}', 'blockHeight.unit', true],
    ['units null-proto-like', '{"blockHeight":10,"units":{"blockHeight":{"toString":null,"valueOf":null}}}', 'blockHeight.unit', true],
    ['units nested array', '{"blockHeight":10,"units":{"blockHeight":[["ft"]]}}', 'blockHeight.unit', true],
    ['units prototype key', '{"blockHeight":10,"units":{"blockHeight":"constructor"}}', 'blockHeight.unit', true],
  ];
  const fails = [];
  for (const [label, payload, expectedFlag, expectBlock] of payloads) {
    const v = new TelemetryValidator();
    try {
      v.ingest(payload, 1000);
      const s = v.snapshot(1010);
      if (expectedFlag && !hasFlag(s, expectedFlag)) fails.push(`${label}: missing ${expectedFlag}`);
      if (expectBlock) {
        if (!near(s.channels.blockHeight.value, 10)) fails.push(`${label}: blockHeight=${s.channels.blockHeight.value}`);
        if (v.stats.accepted !== 1 || v.lastRx !== 1000) fails.push(`${label}: accepted=${v.stats.accepted} lastRx=${v.lastRx}`);
      } else if (v.stats.accepted !== 0 || v.lastRx !== -Infinity) {
        fails.push(`${label}: unexpected accept (${v.stats.accepted}, ${v.lastRx})`);
      }
    } catch (err) {
      fails.push(`${label}: threw ${err?.name || 'error'}: ${err?.message || ''}`);
    }
  }
  check('Non-primitive JSON objects and arrays in unitSystem, ts, slips, channels and units never throw and keep valid channels', fails.length === 0, fails.slice(0, 6).join('; ') || `${payloads.length} cases`);
}
{
  const origWebSocket = globalThis.WebSocket;
  let fakeWs = null;
  globalThis.WebSocket = class FakeWebSocket {
    constructor(url) { this.url = url; fakeWs = this; }
    close() {}
  };
  try {
    let calls = 0;
    const v = new TelemetryValidator();
    const realIngest = v.ingest.bind(v);
    v.ingest = (text, now) => {
      calls++;
      if (calls === 1) throw new TypeError('simulated ingest failure');
      return realIngest(text, now);
    };
    const client = new TelemetryClient(v);
    client.connect('ws://127.0.0.1:9/feed');
    fakeWs.onopen();
    let threw = false;
    try {
      fakeWs.onmessage({ data: '{"blockHeight":10}' });
      fakeWs.onmessage({ data: '{"blockHeight":12}' });
    } catch {
      threw = true;
    }
    const snap = v.snapshot(performance.now() + 10);
    client.disconnect();
    check('TelemetryClient catches unexpected validator.ingest errors without crashing the WebSocket handler',
      !threw && client.lastError.includes('simulated ingest failure') && v.stats.malformed === 1 && hasFlag(snap, 'frame.error') && near(snap.channels.blockHeight.value, 12),
      `threw=${threw}, lastError=${JSON.stringify(client.lastError)}, malformed=${v.stats.malformed}, blockHeight=${snap.channels.blockHeight.value}`);
  } finally {
    globalThis.WebSocket = origWebSocket;
  }
}

/* ---------------- live driver mirroring a simulated rig ---------------- */
function mirror({ program, seconds, hz = 5, imperial = false, faults = null, until }) {
  const feed = new RigFeed({ program });
  const v = new TelemetryValidator();
  const d = new LiveDriver(v);
  const s = createState();
  deriveState(s);
  d.attach(s);
  const startSetback = s.setback.filter(Boolean).length;
  const out = { maxErr: 0, bad: [], flags: new Set(), s, feed, startSetback, t: 0, modelInElevator: false, feedInElevator: false };
  const dt = 1 / 60;
  let now = 0;
  let nextSample = 0;
  let k = 0;
  for (let i = 0; i < seconds * 60; i++) {
    feed.step(dt);
    now += dt * 1000;
    if (now >= nextSample) {
      nextSample += 1000 / hz;
      k++;
      let m = feed.sample();
      m.ts = T0 + Math.round(now);
      if (imperial) m = toImperial(m);
      const send = faults ? faults(m, now / 1000, k) : m;
      if (send !== null) v.ingest(typeof send === 'string' ? send : JSON.stringify(send), now);
    }
    const snap = d.update(s, dt, now);
    tickRotation(s, dt);
    tickHandler(s, dt);          // as the controller does on every Live tick
    deriveState(s);
    for (const f of snap.flags) out.flags.add(f.code);
    for (const f of d.activeFlags(now)) out.flags.add(f.code);
    // invariants the model must keep whatever the feed says
    if (![s.q, s.rpm, s.slips, s.stringTopY, s.linkTilt].every(Number.isFinite)) out.bad.push('non-finite state');
    if (s.q < L.hoistMin - 1e-6 || s.q > L.hoistMax + 1e-6) out.bad.push('hoist outside limits');
    if (!s.connected && s.slips < 0.99 && !(s.stringInElevator && s.elevator >= 0.99)) out.bad.push('string unsupported');
    if (s.rpm > 0.5 && (!s.connected || s.slips > 0.01)) out.bad.push('rotating in slips / broken out');
    if (!s.connected && !s.stringInElevator && s.q - 0.5 < s.stringTopY - 1e-3) out.bad.push('top drive inside the string');
    if (snap.link === 'live') out.maxErr = Math.max(out.maxErr, Math.abs(s.q - feed.state.q));
    if (s.stringInElevator) out.modelInElevator = true;
    if (feed.state.stringInElevator) out.feedInElevator = true;
    out.t = now / 1000;
    if (until && until(feed, s)) break;
  }
  out.bad = [...new Set(out.bad)];
  return out;
}

{
  const r = mirror({ program: 'drilling', seconds: 200, until: (feed) => feed.state.connections >= 1 && feed.onBottom });
  const delta = r.s.setback.filter(Boolean).length - r.startSetback;
  check('Live driver mirrors a drilling connection (clean 5 Hz feed)', r.bad.length === 0 && delta === -1 && r.s.connected && !r.s.stand && r.maxErr < 1.0 && r.s.rpm > 60 && r.s.pumpsOn,
    `${r.t.toFixed(0)} s, setback change ${delta}, max block tracking error ${r.maxErr.toFixed(2)} m, violations: ${r.bad.join(', ') || 'none'}`);
}
{
  const r = mirror({ program: 'drilling', seconds: 200, hz: 1, imperial: true, until: (feed) => feed.state.connections >= 1 && feed.onBottom });
  const delta = r.s.setback.filter(Boolean).length - r.startSetback;
  check('Same connection from a 1 Hz feed in imperial units', r.bad.length === 0 && delta === -1 && r.s.connected && !r.s.stand,
    `setback change ${delta}, max tracking error ${r.maxErr.toFixed(2)} m, violations: ${r.bad.join(', ') || 'none'}`);
}
{
  // Rewritten in fix round 1: the stage 7 trip out racks the stand above the slips first (mid-stand
  // start), so stopping after one stand racked never pulled a stand on elevators. It now runs on
  // through a real pull and racks that stand too (two racked, block back down), and requires that the
  // string hung in the elevator in both the simulator and the model.
  const r = mirror({ program: 'trip', seconds: 400, until: (feed) => feed.state.standsRacked >= 2 && feed.state.q < 12 });
  const delta = r.s.setback.filter(Boolean).length - r.startSetback;
  check('Live driver mirrors pulling and racking a stand (trip out)', r.bad.length === 0 && delta === 2 && r.feed.state.standsRacked >= 2 && r.feedInElevator && r.modelInElevator && !r.s.connected && r.s.slips > 0.99 && Math.abs(r.s.stringTopY - (L.rotaryTopY + L.stickup)) < 0.3 && r.flags.size === 0,
    `${r.t.toFixed(0)} s, simulator racked ${r.feed.state.standsRacked}, setback change ${delta}, string in the elevator seen in the simulator ${r.feedInElevator} and in the model ${r.modelInElevator}, stump at ${r.s.stringTopY.toFixed(2)} m, flags raised: ${[...r.flags].join(', ') || 'none'}, violations: ${r.bad.join(', ') || 'none'}`);
}
{
  // faulty feed: spike, bad values, 5 s dropout, stuck slips sensor while drilling, corrupt frame, missing slips channel
  const faults = (m, t, k) => {
    if (k === 40) m.blockHeight += 18;
    if (t > 12 && t < 15) m.rpm = k % 2 ? null : 'NaN';
    if (t > 20 && t < 25) return null;
    if (k === 150) return '<<corrupt>>';
    if (t > 4 && t < 9) m.slips = true;
    if (t > 60 && t < 70) delete m.slips;
    if (k === 200) m.hookload = -9999;
    return m;
  };
  const r = mirror({ program: 'drilling', seconds: 240, faults, until: (feed) => feed.state.connections >= 1 && feed.onBottom });
  const delta = r.s.setback.filter(Boolean).length - r.startSetback;
  const expected = ['blockHeight.spike', 'rpm.invalid', 'link.stale', 'frame.malformed', 'slips.override', 'slips.inferred', 'hookload.range'];
  const missing = expected.filter((c) => !r.flags.has(c));
  check('Faulty feed: model stays consistent, every fault is flagged, the spike is not followed', r.bad.length === 0 && delta === -1 && r.s.connected && missing.length === 0 && r.maxErr < 6,
    `setback change ${delta}, max tracking error ${r.maxErr.toFixed(2)} m (5 s dropout while drilling), unflagged: ${missing.join(', ') || 'none'}, violations: ${r.bad.join(', ') || 'none'}`);
}

let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} telemetry checks passed`);
process.exit(failed ? 1 : 0);
