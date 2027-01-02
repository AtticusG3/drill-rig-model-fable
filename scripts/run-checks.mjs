import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  VALID_SUITES,
  formatEntryLabel,
  resolveChecks,
} from './lib/check-manifest.mjs';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const WORKER_MEM_BUDGET_BYTES = 512 * 1024 * 1024; // 512 MiB per worker (peak RSS <= ~342 MiB)
const DEFAULT_MAX_WORKERS = 6;
const DEFAULT_TIMEOUT_SEC = 900;
const SIGKILL_GRACE_MS = 2000;

export function defaultConcurrency(
  cpus = typeof os.availableParallelism === 'function'
    ? os.availableParallelism()
    : os.cpus().length,
  totalMemBytes = os.totalmem(),
) {
  const cpuCap = Math.max(1, cpus);
  const memCap = Math.max(
    1,
    Math.floor((totalMemBytes * 0.5) / WORKER_MEM_BUDGET_BYTES),
  );
  return Math.max(1, Math.min(cpuCap, memCap, DEFAULT_MAX_WORKERS));
}

function parsePositiveInt(raw, label) {
  const trimmed = String(raw).trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new Error(`Invalid ${label}: "${raw}". Expected a positive integer.`);
  }
  return Number.parseInt(trimmed, 10);
}

export function parseArgs(argv, env = process.env) {
  const suites = [];
  let cliConcurrency = null;
  let cliTimeoutSec = null;
  let listOnly = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--list') {
      listOnly = true;
    } else if (arg === '--concurrency' || arg === '-j') {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${arg}`);
      }
      cliConcurrency = parsePositiveInt(argv[++i], arg);
    } else if (arg.startsWith('--concurrency=')) {
      cliConcurrency = parsePositiveInt(
        arg.slice('--concurrency='.length),
        '--concurrency',
      );
    } else if (arg === '--timeout') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --timeout');
      }
      cliTimeoutSec = parsePositiveInt(argv[++i], '--timeout');
    } else if (arg.startsWith('--timeout=')) {
      cliTimeoutSec = parsePositiveInt(
        arg.slice('--timeout='.length),
        '--timeout',
      );
    } else if (arg === '--suite') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --suite');
      }
      for (const s of argv[++i].split(',').filter(Boolean)) {
        suites.push(s);
      }
    } else if (arg.startsWith('--suite=')) {
      for (const s of arg.slice('--suite='.length).split(',').filter(Boolean)) {
        suites.push(s);
      }
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      for (const s of arg.split(',').filter(Boolean)) {
        suites.push(s);
      }
    }
  }

  let concurrency;
  if (cliConcurrency !== null) {
    concurrency = cliConcurrency;
  } else if (env.CHECK_CONCURRENCY !== undefined && env.CHECK_CONCURRENCY !== '') {
    concurrency = parsePositiveInt(env.CHECK_CONCURRENCY, 'CHECK_CONCURRENCY');
  } else {
    concurrency = defaultConcurrency();
  }

  let timeoutSec;
  if (cliTimeoutSec !== null) {
    timeoutSec = cliTimeoutSec;
  } else if (env.CHECK_TIMEOUT_SEC !== undefined && env.CHECK_TIMEOUT_SEC !== '') {
    timeoutSec = parsePositiveInt(env.CHECK_TIMEOUT_SEC, 'CHECK_TIMEOUT_SEC');
  } else {
    timeoutSec = DEFAULT_TIMEOUT_SEC;
  }

  return {
    suites: suites.length ? suites : ['check'],
    concurrency,
    timeoutSec,
    listOnly,
    help,
  };
}

function usageText() {
  return [
    'Usage: node scripts/run-checks.mjs [suite...] [options]',
    '',
    `Suites: ${VALID_SUITES.join(', ')} (default: check)`,
    'Multiple suites may be passed to run their deduplicated union.',
    '',
    'Options:',
    '  -j, --concurrency <n>  Max parallel workers (env: CHECK_CONCURRENCY)',
    '  --timeout <seconds>    Per-script timeout in seconds (env: CHECK_TIMEOUT_SEC, default: 900)',
    '  --suite <name[,name]>  Add suite(s) to run',
    '  --list                 Print scheduled scripts without running them',
    '  -h, --help             Show this help message',
  ].join('\n');
}

function runSingleCheck(entry, { timeoutMs, cwd = REPO_ROOT }) {
  return new Promise((resolve) => {
    const startMs = performance.now();
    const nodeArgs = [...(entry.nodeArgs ?? []), entry.script, ...(entry.args ?? [])];
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let spawnError = null;
    let killTimer = null;

    const child = spawn(process.execPath, nodeArgs, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        }
      }, SIGKILL_GRACE_MS);
    }, timeoutMs);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      spawnError = err;
    });

    child.on('close', (code, signal) => {
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      const durationSec = (performance.now() - startMs) / 1000;
      const ok = !timedOut && !spawnError && code === 0 && signal === null;
      resolve({
        entry,
        label: formatEntryLabel(entry),
        ok,
        timedOut,
        spawnError,
        exitCode: code,
        signal,
        durationSec,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });
}

function printGroupedResult(result, writeOut, writeErr) {
  const timeStr = `${result.durationSec.toFixed(2)}s`;
  let statusLine;
  if (result.ok) {
    statusLine = `[PASS] ${result.label} (${timeStr})`;
  } else if (result.timedOut) {
    statusLine = `[TIMEOUT] ${result.label} (${timeStr})`;
  } else if (result.spawnError) {
    statusLine = `[FAIL] ${result.label} (spawn error: ${result.spawnError.message}, ${timeStr})`;
  } else if (result.signal) {
    statusLine = `[FAIL] ${result.label} (signal ${result.signal}, ${timeStr})`;
  } else {
    statusLine = `[FAIL] ${result.label} (exit ${result.exitCode}, ${timeStr})`;
  }

  const outStream = result.ok ? writeOut : writeErr;
  outStream(`${statusLine}\n`);
  if (result.stdout.trim().length > 0) {
    for (const line of result.stdout.replace(/\r?\n$/, '').split(/\r?\n/)) {
      outStream(`  ${line}\n`);
    }
  }
  if (result.stderr.trim().length > 0) {
    for (const line of result.stderr.replace(/\r?\n$/, '').split(/\r?\n/)) {
      writeErr(`  [stderr] ${line}\n`);
    }
  }
}

export async function runChecks(
  entries,
  {
    concurrency = defaultConcurrency(),
    timeoutSec = DEFAULT_TIMEOUT_SEC,
    cwd = REPO_ROOT,
    suiteLabel = 'custom',
    writeOut = (s) => process.stdout.write(s),
    writeErr = (s) => process.stderr.write(s),
  } = {},
) {
  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, entries.length));
  const timeoutMs = timeoutSec * 1000;

  writeOut(
    `Running ${entries.length} check(s) [${suiteLabel}] with concurrency ${workerCount} (timeout ${timeoutSec}s)...\n`,
  );

  const wallStart = performance.now();
  const results = [];
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < entries.length) {
      const idx = nextIndex++;
      const entry = entries[idx];
      const result = await runSingleCheck(entry, { timeoutMs, cwd });
      results.push(result);
      printGroupedResult(result, writeOut, writeErr);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const wallSec = (performance.now() - wallStart) / 1000;
  const totalScriptSec = results.reduce((sum, r) => sum + r.durationSec, 0);
  const passed = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  const timedOut = results.filter((r) => r.timedOut);

  writeOut('\n--- Summary ---\n');
  writeOut(
    `Passed: ${passed.length}/${results.length}` +
      (failed.length ? ` | Failed: ${failed.length}` : '') +
      (timedOut.length ? ` (Timed out: ${timedOut.length})` : '') +
      '\n',
  );
  writeOut(
    `Wall time: ${wallSec.toFixed(2)}s | Cumulative script time: ${totalScriptSec.toFixed(2)}s` +
      (wallSec > 0 ? ` (${(totalScriptSec / wallSec).toFixed(2)}x speedup)` : '') +
      '\n',
  );

  const slowest = [...results]
    .sort((a, b) => b.durationSec - a.durationSec)
    .slice(0, Math.min(5, results.length));
  if (slowest.length > 0) {
    writeOut('Slowest scripts:\n');
    for (const r of slowest) {
      writeOut(`  ${r.durationSec.toFixed(2).padStart(7)}s  ${r.label}\n`);
    }
  }

  if (failed.length > 0) {
    writeErr('\nFailed checks:\n');
    for (const r of failed) {
      const reason = r.timedOut
        ? `timed out after ${timeoutSec}s`
        : r.spawnError
          ? `spawn error: ${r.spawnError.message}`
          : r.signal
            ? `signal ${r.signal}`
            : `exit ${r.exitCode}`;
      writeErr(`  - ${r.label} (${reason})\n`);
    }
  }

  return {
    ok: failed.length === 0,
    wallSec,
    totalScriptSec,
    results,
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n\n${usageText()}\n`);
    process.exit(1);
  }

  if (opts.help) {
    process.stdout.write(`${usageText()}\n`);
    process.exit(0);
  }

  let entries;
  try {
    entries = resolveChecks(opts.suites);
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }

  if (opts.listOnly) {
    process.stdout.write(
      `Scheduled ${entries.length} check(s) [${opts.suites.join(', ')}] (concurrency ${opts.concurrency}, timeout ${opts.timeoutSec}s):\n`,
    );
    for (const entry of entries) {
      const tier = entry.tier ?? '-';
      process.stdout.write(
        `  [${tier.padEnd(4)}] ${String(entry.estimatedSec.toFixed(1)).padStart(5)}s  ${formatEntryLabel(entry)}\n`,
      );
    }
    process.exit(0);
  }

  const summary = await runChecks(entries, {
    concurrency: opts.concurrency,
    timeoutSec: opts.timeoutSec,
    suiteLabel: opts.suites.join(', '),
  });

  process.exit(summary.ok ? 0 : 1);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(`Fatal runner error: ${err?.stack || err}\n`);
    process.exit(1);
  });
}
