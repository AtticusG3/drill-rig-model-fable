// Fast Node unit checks for src/telemetry/client.js (TelemetryClient).
// Uses deterministic fake WebSocket, fake timers, and a fake performance.now clock.
// Exit code 1 on any failure.
import { TelemetryClient } from '../src/telemetry/client.js';

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

/* ---------------- deterministic fakes ---------------- */
const origWS = globalThis.WebSocket;
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
const origPerfNow = performance.now.bind(performance);

let fakeNow = 0;
let nextTimerId = 1;
const timers = new Map();
const sockets = [];
let nextSocketThrows = null;

class FakeWebSocket {
  constructor(url) {
    if (nextSocketThrows) {
      const err = nextSocketThrows;
      nextSocketThrows = null;
      throw err;
    }
    this.url = url;
    this.binaryType = '';
    this.closed = false;
    this.throwOnClose = false;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    sockets.push(this);
  }
  close() {
    this.closed = true;
    if (this.throwOnClose) throw new Error('already closed');
  }
}

function fakeSetTimeout(fn, delay) {
  const id = nextTimerId++;
  timers.set(id, { id, fn, delay });
  return id;
}

function fakeClearTimeout(id) {
  timers.delete(id);
}

function runNextTimer() {
  const first = timers.values().next().value;
  if (!first) return null;
  timers.delete(first.id);
  first.fn();
  return first;
}

try {
  globalThis.WebSocket = FakeWebSocket;
  globalThis.setTimeout = fakeSetTimeout;
  globalThis.clearTimeout = fakeClearTimeout;
  performance.now = () => fakeNow;

  /* 1. Initial state and connection lifecycle */
  {
    const ingested = [];
    const states = [];
    let resetCalls = 0;
    const validator = {
      ingest: (text, now) => ingested.push({ text, now }),
      reset: () => { resetCalls++; },
    };
    const client = new TelemetryClient(validator);
    client.onChange = (s) => states.push(s);

    check('Initial state is disconnected', client.state === 'disconnected' && client.frames === 0 && client.rate === 0);

    client.connect('ws://rig.example:8787/feed');
    const ws1 = sockets.at(-1);
    check(
      'connect() resets validator, transitions to connecting, and configures arraybuffer binaryType',
      resetCalls === 1 && client.state === 'connecting' && ws1.url === 'ws://rig.example:8787/feed' && ws1.binaryType === 'arraybuffer',
      `resetCalls=${resetCalls}, state=${client.state}, binaryType=${ws1.binaryType}`,
    );

    ws1.onerror();
    check('onerror sets Connection error', client.lastError === 'Connection error', client.lastError);

    ws1.onopen();
    check(
      'onopen transitions to open, clears lastError, and resets retryMs to 1000',
      client.state === 'open' && client.lastError === '' && client.retryMs === 1000,
      `state=${client.state}, lastError="${client.lastError}", retryMs=${client.retryMs}`,
    );

    /* 2. Text and ArrayBuffer binary frame decoding + rate smoothing */
    fakeNow = 500;
    ws1.onmessage({ data: '{"blockHeight":12.5}' });
    fakeNow = 1000;
    ws1.onmessage({ data: new TextEncoder().encode('{"blockHeight":13.0}').buffer });
    check(
      'Text and ArrayBuffer binary frames decode and hand off to validator.ingest',
      ingested.length === 2
        && ingested[0].text === '{"blockHeight":12.5}' && ingested[0].now === 500
        && ingested[1].text === '{"blockHeight":13.0}' && ingested[1].now === 1000
        && client.frames === 2 && client.rate === 0,
      `frames=${client.frames}, rate=${client.rate}`,
    );

    // Cross the > 1000 ms window boundary from t=0 to t=1250 with 3 frames -> 3 * 1000 / 1250 = 2.4 msg/s
    fakeNow = 1250;
    ws1.onmessage({ data: '{"blockHeight":13.5}' });
    const rate1 = client.rate;
    // Next window: 2 frames in 2000 ms (1250 -> 3250) -> 1.0 msg/s
    fakeNow = 2000;
    ws1.onmessage({ data: '{"blockHeight":14.0}' });
    fakeNow = 3250;
    ws1.onmessage({ data: '{"blockHeight":14.5}' });
    const rate2 = client.rate;
    check(
      'Frame rate smoothing updates across >1000 ms windows',
      near(rate1, 2.4) && near(rate2, 1.0) && client.frames === 5,
      `rate1=${rate1}, rate2=${rate2}, frames=${client.frames}`,
    );

    /* 3. Exponential backoff capped at 10,000 ms and reset on onopen */
    const delays = [];
    for (let i = 0; i < 7; i++) {
      const cur = sockets.at(-1);
      cur.onclose();
      if (i === 0) {
        check('onclose while wanted transitions to retrying and zeroes rate', client.state === 'retrying' && client.rate === 0);
      }
      const scheduled = runNextTimer();
      delays.push(scheduled.delay);
    }
    const expectedDelays = [1000, 1700, 2890, 4913, 8352.1, 10000, 10000];
    const delaysMatch = delays.length === expectedDelays.length && delays.every((d, i) => near(d, expectedDelays[i], 1e-6));
    check('Exponential backoff grows by 1.7x and caps at 10,000 ms', delaysMatch, `delays=${delays.join(', ')}`);

    // Backoff resets on successful open
    const wsAfterRetry = sockets.at(-1);
    wsAfterRetry.onopen();
    wsAfterRetry.onclose();
    const afterReset = runNextTimer();
    check('Backoff resets to 1000 ms after onopen', afterReset && near(afterReset.delay, 1000), `delay=${afterReset?.delay}`);

    /* 4. Stale socket guards */
    const activeWs = sockets.at(-1);
    const prevIngested = ingested.length;
    const prevState = client.state;
    const prevSockets = sockets.length;
    ws1.onopen();
    ws1.onmessage({ data: '{"blockHeight":99}' });
    ws1.onerror();
    ws1.onclose();
    check(
      'Stale socket callbacks (onopen/onmessage/onerror/onclose) are ignored',
      ingested.length === prevIngested && client.state === prevState && client.lastError === '' && sockets.length === prevSockets && client.ws === activeWs,
      `ingested=${ingested.length}/${prevIngested}, state=${client.state}, lastError="${client.lastError}"`,
    );

    /* 5. disconnect() clears retry timer, handles close throws, and returns to disconnected */
    activeWs.throwOnClose = true;
    activeWs.onopen();
    activeWs.onclose(); // schedules retry timer
    const pendingBeforeDisconnect = timers.size;
    client.disconnect();
    check(
      'disconnect() clears pending retry timer and transitions to disconnected',
      pendingBeforeDisconnect === 1 && timers.size === 0 && client.state === 'disconnected' && client.wanted === false && client.rate === 0,
      `timers=${timers.size}, state=${client.state}`,
    );

    // Also verify disconnect() closes active socket cleanly even if ws.close() throws
    client.connect('ws://rig.example:8787/feed2');
    const wsThrow = sockets.at(-1);
    wsThrow.throwOnClose = true;
    client.disconnect();
    check('disconnect() closes active socket and ignores close() errors', wsThrow.closed && client.ws === null && client.state === 'disconnected');

    // Verify all expected state transitions were observed via onChange
    const seen = new Set(states);
    check(
      'onChange reports disconnected, connecting, open, and retrying states',
      seen.has('disconnected') && seen.has('connecting') && seen.has('open') && seen.has('retrying'),
      `states=${[...seen].join(', ')}`,
    );
  }

  /* 6. Bad URL constructor error */
  {
    const client = new TelemetryClient({ ingest() {}, reset() {} });
    nextSocketThrows = new SyntaxError('Invalid WebSocket URL');
    client.connect('not-a-valid-url');
    check(
      'Bad URL sets lastError, clears wanted, and transitions to disconnected',
      client.state === 'disconnected' && client.wanted === false && client.lastError === 'Bad address: Invalid WebSocket URL' && timers.size === 0,
      `state=${client.state}, lastError="${client.lastError}"`,
    );
  }

  /* 7. Ingest errors are caught and reported without breaking the socket */
  {
    const raised = [];
    const validator = {
      stats: { malformed: 0 },
      reset() {},
      ingest() { throw new Error('boom'); },
      raise: (code, msg, sev, now) => raised.push({ code, msg, sev, now }),
    };
    const client = new TelemetryClient(validator);
    client.connect('ws://rig.example:8787/feed3');
    const ws = sockets.at(-1);
    ws.onopen();
    fakeNow = 4200;
    ws.onmessage({ data: '{"bad":1}' });
    check(
      'validator.ingest errors are caught, increment malformed count, and raise frame.error',
      client.lastError === 'Ingest error: boom'
        && validator.stats.malformed === 1
        && raised.length === 1 && raised[0].code === 'frame.error' && raised[0].sev === 'warn' && raised[0].now === 4200,
      `lastError="${client.lastError}", malformed=${validator.stats.malformed}, raised=${raised.length}`,
    );
  }
} finally {
  globalThis.WebSocket = origWS;
  globalThis.setTimeout = origSetTimeout;
  globalThis.clearTimeout = origClearTimeout;
  performance.now = origPerfNow;
}

let failed = 0;
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  if (!r.pass) failed++;
}
console.log(`\n${results.length - failed}/${results.length} telemetry client checks passed.`);
if (failed > 0) process.exit(1);
