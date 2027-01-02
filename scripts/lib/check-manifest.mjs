// Single source of truth for headless check scripts, suite tiers, and
// scheduling weights (estimatedSec, measured single-script wall time).

export const VALID_SUITES = ['check', 'fast', 'slow', 'elevator', 'switches'];

export const CHECK_MANIFEST = [
  // --- Slow tier (11 scripts from `check`, >= 15 s each) ---
  {
    id: 'brolga-check',
    script: 'scripts/brolga-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 67.0,
  },
  {
    id: 'telemetry-sim-check',
    script: 'scripts/telemetry-sim-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 27.0,
  },
  {
    id: 'effects-check',
    script: 'scripts/effects-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 173.0,
  },
  {
    id: 'stage71-live-unlatched',
    script: 'scripts/stage71-live-unlatched.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow', 'elevator'],
    estimatedSec: 159.2,
  },
  {
    id: 'stage7-handback',
    script: 'scripts/stage7-handback.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 128.5,
  },
  {
    id: 'stage71-elevator-view',
    script: 'scripts/stage71-elevator-view.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 87.1,
  },
  {
    id: 'emu-check',
    script: 'scripts/emu-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 52.8,
  },
  {
    id: 'rotation-check',
    script: 'scripts/rotation-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 48.2,
  },
  {
    id: 'kangaroo-ground-check',
    script: 'scripts/kangaroo-ground-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 39.7,
  },
  {
    id: 'stage7-string-speed',
    script: 'scripts/stage7-string-speed.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 16.3,
  },
  {
    id: 'kangaroo-check',
    script: 'scripts/kangaroo-check.mjs',
    args: [],
    tier: 'slow',
    suites: ['check', 'slow'],
    estimatedSec: 15.6,
  },

  // --- Fast tier (17 scripts from `check`, < 10 s each) ---
  {
    id: 'stage7-livefeed',
    script: 'scripts/stage7-livefeed.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 9.1,
  },
  {
    id: 'stage7-handmade',
    script: 'scripts/stage7-handmade.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 7.9,
  },
  {
    id: 'frame-tick-check',
    script: 'scripts/frame-tick-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 3.9,
  },
  {
    id: 'stage7-check',
    script: 'scripts/stage7-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 3.6,
  },
  {
    id: 'time-factor-starts',
    script: 'scripts/time-factor-starts.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 3.0,
  },
  {
    id: 'stage7-tank-check',
    script: 'scripts/stage7-tank-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 1.8,
  },
  {
    id: 'time-factor-check',
    script: 'scripts/time-factor-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 1.5,
  },
  {
    id: 'fly-check',
    script: 'scripts/fly-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 1.3,
  },
  {
    id: 'telemetry-check',
    script: 'scripts/telemetry-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.7,
  },
  {
    id: 'stage71-live-hoist',
    script: 'scripts/stage71-live-hoist.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast', 'elevator'],
    estimatedSec: 0.6,
  },
  {
    id: 'check',
    script: 'scripts/check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.5,
  },
  {
    id: 'sky-check',
    script: 'scripts/sky-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.3,
  },
  {
    id: 'pad-mask-check',
    script: 'scripts/pad-mask-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.4,
  },
  {
    id: 'ui-check',
    script: 'scripts/ui-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.3,
  },
  {
    id: 'textures-check',
    script: 'scripts/textures-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.2,
  },
  {
    id: 'animations-check',
    script: 'scripts/animations-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.1,
  },
  {
    id: 'telemetry-client-check',
    script: 'scripts/telemetry-client-check.mjs',
    args: [],
    tier: 'fast',
    suites: ['check', 'fast'],
    estimatedSec: 0.1,
  },

  // --- Secondary suites (not part of default `check`) ---
  {
    id: 'stage71-elevator',
    script: 'scripts/stage71-elevator.mjs',
    args: [],
    tier: null,
    suites: ['elevator'],
    estimatedSec: 540.0,
  },
  {
    id: 'stage7-switches',
    script: 'scripts/stage7-switches.mjs',
    args: [],
    tier: null,
    suites: ['switches'],
    estimatedSec: 60.0,
  },
  {
    id: 'stage7-switches3',
    script: 'scripts/stage7-switches3.mjs',
    args: [],
    tier: null,
    suites: ['switches'],
    estimatedSec: 60.0,
  },
  {
    // Kept distinct from default `stage7-livefeed.mjs` in `check` because
    // the 200-case sweep provides broader coverage.
    id: 'stage7-livefeed-200',
    script: 'scripts/stage7-livefeed.mjs',
    args: ['--cases', '200', '--seed', '20261227'],
    tier: null,
    suites: ['switches'],
    estimatedSec: 45.0,
  },
];

export function canonicalKey(entry) {
  return JSON.stringify({
    script: entry.script,
    args: entry.args ?? [],
    nodeArgs: entry.nodeArgs ?? [],
  });
}

export function formatEntryLabel(entry) {
  const args = entry.args?.length ? ` ${entry.args.join(' ')}` : '';
  return `${entry.script}${args}`;
}

/**
 * Resolve one or more suite names into a deduplicated list of check entries,
 * ordered slowest-first (LPT) to minimise parallel tail latency.
 */
export function resolveChecks(suiteNames = ['check']) {
  const requested = suiteNames.length ? suiteNames : ['check'];
  for (const name of requested) {
    if (!VALID_SUITES.includes(name)) {
      throw new Error(
        `Unknown suite "${name}". Valid suites: ${VALID_SUITES.join(', ')}`,
      );
    }
  }

  const wanted = new Set(requested);
  const seen = new Set();
  const resolved = [];

  for (const entry of CHECK_MANIFEST) {
    if (!entry.suites.some((s) => wanted.has(s))) continue;
    const key = canonicalKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push(entry);
  }

  // Schedule slowest scripts first to minimise tail latency.
  resolved.sort(
    (a, b) =>
      (b.estimatedSec ?? 0) - (a.estimatedSec ?? 0) ||
      a.id.localeCompare(b.id),
  );

  return resolved;
}
