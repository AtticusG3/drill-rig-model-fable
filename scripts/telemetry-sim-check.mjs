// Headless regression checks for scripts/telemetry-sim.mjs hardening:
// loopback default bind, Origin allow-list, concurrent client cap, and slow-reader eviction.
// Exit code 1 on any failure.
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIM_PATH = path.join(__dirname, 'telemetry-sim.mjs');
const WS_KEY = 'dGhlIHNhbXBsZSBub25jZQ==';
const MAX_CLIENTS = 16;

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function startSim(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SIM_PATH, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let started = false;
    const listeners = new Set();
    const timer = setTimeout(() => {
      if (!started) {
        child.kill('SIGKILL');
        reject(new Error(`simulator failed to start in time. stdout=${stdout} stderr=${stderr}`));
      }
    }, 5000);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      for (const fn of listeners) fn(text);
      if (!started && stdout.includes('Rig telemetry simulator on ')) {
        started = true;
        clearTimeout(timer);
        resolve({
          child,
          getStdout: () => stdout,
          getStderr: () => stderr,
          onStdout: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          stop: () => new Promise((res) => {
            if (child.exitCode !== null || child.killed) { res(); return; }
            child.once('exit', () => res());
            child.kill('SIGTERM');
            setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } res(); }, 1000).unref();
          }),
        });
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.once('exit', (code) => {
      if (!started) {
        clearTimeout(timer);
        reject(new Error(`simulator exited early (${code}). stderr=${stderr}`));
      }
    });
  });
}

function upgradeRequest({ host = '127.0.0.1', port, origin, key = WS_KEY, pauseAfterUpgrade = false }) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let headerBuf = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sock.destroy();
        reject(new Error('upgrade handshake timed out'));
      }
    }, 5000);

    sock.on('connect', () => {
      const lines = [
        'GET / HTTP/1.1',
        `Host: ${host}:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
      ];
      if (origin !== undefined) lines.push(`Origin: ${origin}`);
      sock.write(`${lines.join('\r\n')}\r\n\r\n`);
    });

    const onData = (chunk) => {
      headerBuf = Buffer.concat([headerBuf, chunk]);
      const idx = headerBuf.indexOf('\r\n\r\n');
      if (idx === -1) return;
      sock.off('data', onData);
      clearTimeout(timer);
      settled = true;
      const head = headerBuf.subarray(0, idx).toString('utf8');
      const rest = headerBuf.subarray(idx + 4);
      const statusMatch = head.match(/^HTTP\/1\.1\s+(\d+)/);
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      if (pauseAfterUpgrade && status === 101) sock.pause();
      resolve({ status, head, sock, rest });
    };

    sock.on('data', onData);
    sock.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    sock.on('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ status: 0, head: headerBuf.toString('utf8'), sock, rest: Buffer.alloc(0) });
      }
    });
  });
}

function readOneTextFrame(sock, initialBuf = Buffer.alloc(0), timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.from(initialBuf);
    const tryParse = () => {
      if (buf.length < 2) return null;
      const opcode = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return null;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return null;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (buf.length < offset + len) return null;
      const payload = buf.subarray(offset, offset + len).toString('utf8');
      buf = buf.subarray(offset + len);
      return { opcode, payload };
    };
    const immediate = tryParse();
    if (immediate) { resolve(immediate); return; }
    const timer = setTimeout(() => {
      sock.off('data', onData);
      reject(new Error('timed out waiting for WebSocket frame'));
    }, timeoutMs);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const frame = tryParse();
      if (frame) {
        clearTimeout(timer);
        sock.off('data', onData);
        resolve(frame);
      }
    };
    sock.on('data', onData);
  });
}

function waitSocketClose(sock, timeoutMs = 3000) {
  return new Promise((resolve) => {
    if (sock.destroyed || sock.closed) { resolve(true); return; }
    const timer = setTimeout(() => resolve(false), timeoutMs);
    sock.once('close', () => { clearTimeout(timer); resolve(true); });
    sock.resume();
  });
}

/* ---------------- 1. Default loopback bind, Origin validation, and client cap ---------------- */
{
  const port = await getFreePort();
  const sim = await startSim(['--port', String(port)]);
  const openSockets = [];
  try {
    const banner = sim.getStdout();
    const bannerLoopback = banner.includes(`ws://127.0.0.1:${port}`);

    let ssChecked = false;
    let ssLoopbackOnly = true;
    let ssDetail = '';
    try {
      const out = execFileSync('ss', ['-H', '-lnt', `sport = :${port}`], { encoding: 'utf8' }).trim();
      ssChecked = true;
      ssDetail = out;
      const lines = out ? out.split('\n').map((l) => l.trim()).filter(Boolean) : [];
      const hasLoopback = lines.some((l) => l.includes(`127.0.0.1:${port}`));
      const hasWildcard = lines.some((l) => l.includes(`*:${port}`) || l.includes(`0.0.0.0:${port}`) || l.includes(`[::]:${port}`));
      ssLoopbackOnly = hasLoopback && !hasWildcard;
    } catch {
      // ss unavailable on this host; fall back to IPv6 loopback connect refusal check
    }

    const ipv6Refused = await new Promise((resolve) => {
      const s = net.createConnection({ host: '::1', port });
      s.on('connect', () => { s.destroy(); resolve(false); });
      s.on('error', () => resolve(true));
    });

    check(
      'Simulator binds to 127.0.0.1 by default (no wildcard bind)',
      bannerLoopback && ssLoopbackOnly && ipv6Refused,
      ssChecked ? `ss: ${ssDetail}` : `banner=${bannerLoopback}, ipv6Refused=${ipv6Refused}`,
    );

    // Untrusted origins must be rejected with 403 Forbidden
    const badOrigins = [
      'https://untrusted.example',
      'http://localhost.evil.example',
      'https://rig.bhatracker.com.evil.example',
      'http://rig.bhatracker.com',
      'http://127.0.0.1/extra',
      'null',
      '',
    ];
    const badResults = [];
    for (const origin of badOrigins) {
      const res = await upgradeRequest({ port, origin });
      const closed = await waitSocketClose(res.sock);
      if (res.status !== 403 || !closed) badResults.push(`${JSON.stringify(origin)} -> status=${res.status}, closed=${closed}`);
    }
    check(
      'Untrusted Origin headers are rejected with HTTP 403 Forbidden',
      badResults.length === 0,
      badResults.join('; ') || `${badOrigins.length} untrusted origins rejected`,
    );

    // Allowed origins and non-browser clients (no Origin) must succeed and stream valid JSON
    const goodOrigins = [
      undefined,
      'http://localhost:5173',
      'http://localhost',
      'http://127.0.0.1:4173',
      'http://[::1]:5173',
      'https://rig.bhatracker.com',
    ];
    const goodFailures = [];
    for (const origin of goodOrigins) {
      const res = await upgradeRequest({ port, origin });
      if (res.status !== 101) {
        goodFailures.push(`${origin ?? '<none>'} -> status=${res.status}`);
        res.sock.destroy();
        continue;
      }
      try {
        const frame = await readOneTextFrame(res.sock, res.rest);
        const parsed = JSON.parse(frame.payload);
        if (frame.opcode !== 0x1 || typeof parsed.blockHeight !== 'number') {
          goodFailures.push(`${origin ?? '<none>'} -> unexpected frame`);
        }
      } catch (err) {
        goodFailures.push(`${origin ?? '<none>'} -> ${err.message}`);
      }
      res.sock.destroy();
      await waitSocketClose(res.sock);
    }
    check(
      'Loopback origins, https://rig.bhatracker.com, and non-browser clients connect and receive telemetry',
      goodFailures.length === 0,
      goodFailures.join('; ') || `${goodOrigins.length} allowed origin cases passed`,
    );

    // Wait briefly for server close handlers to finish removing test sockets
    await new Promise((r) => setTimeout(r, 100));

    // Concurrent client cap (MAX_CLIENTS = 16)
    const batch = await Promise.all(
      Array.from({ length: MAX_CLIENTS + 4 }, () => upgradeRequest({ port, origin: 'http://localhost:5173' })),
    );
    const accepted = batch.filter((r) => r.status === 101);
    const rejected503 = batch.filter((r) => r.status === 503);
    for (const r of accepted) {
      r.sock.on('data', () => {});
      openSockets.push(r.sock);
    }
    for (const r of batch) {
      if (r.status !== 101) await waitSocketClose(r.sock);
    }
    let slotFreed = false;
    if (openSockets.length > 0) {
      const victim = openSockets.pop();
      victim.destroy();
      await waitSocketClose(victim);
      await new Promise((r) => setTimeout(r, 100));
      const replacement = await upgradeRequest({ port, origin: 'http://localhost:5173' });
      slotFreed = replacement.status === 101;
      replacement.sock.destroy();
    }
    check(
      `Concurrent clients are capped at ${MAX_CLIENTS} with HTTP 503 Service Unavailable for excess`,
      accepted.length === MAX_CLIENTS && rejected503.length === 4 && slotFreed,
      `accepted=${accepted.length}, rejected503=${rejected503.length}, slotFreed=${slotFreed}`,
    );
  } finally {
    for (const s of openSockets) s.destroy();
    await sim.stop();
  }
}

/* ---------------- 2. Stalled-socket backpressure eviction ---------------- */
{
  const port = await getFreePort();
  const sim = await startSim(['--port', String(port), '--hz', '1000']);
  const sockets = [];
  try {
    let dropPromiseResolve;
    const dropPromise = new Promise((resolve) => { dropPromiseResolve = resolve; });
    const unsub = sim.onStdout((chunk) => {
      if (chunk.includes('client dropped (slow/closed')) dropPromiseResolve(true);
    });

    const stalled = await upgradeRequest({ port, pauseAfterUpgrade: true });
    sockets.push(stalled.sock);
    const healthy = await upgradeRequest({ port, origin: 'http://localhost:5173' });
    sockets.push(healthy.sock);
    let healthyFrames = 0;
    healthy.sock.on('data', () => { healthyFrames++; });

    const evicted = await Promise.race([
      dropPromise,
      new Promise((resolve) => setTimeout(() => resolve(false), 35000)),
    ]);
    unsub();

    // Verify healthy reader still receives fresh frames after the stalled socket is evicted
    const framesBefore = healthyFrames;
    await new Promise((r) => setTimeout(r, 150));
    const healthyStillStreaming = healthyFrames > framesBefore && !healthy.sock.destroyed;
    const stalledClosed = await waitSocketClose(stalled.sock, 3000);

    check(
      'Stalled reader exceeding outbound buffer limit is evicted while healthy clients continue streaming',
      stalled.status === 101 && healthy.status === 101 && evicted && stalledClosed && healthyStillStreaming,
      `evicted=${evicted}, stalledClosed=${stalledClosed}, healthyFrames=${healthyFrames}`,
    );
  } finally {
    for (const s of sockets) s.destroy();
    await sim.stop();
  }
}

let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `\n      ${r.detail}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} telemetry simulator checks passed`);
process.exit(failed ? 1 : 0);
