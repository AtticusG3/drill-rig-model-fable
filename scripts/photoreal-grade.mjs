// Automated photorealism grading script for Spec 0002 (V1, V2, V8, V9).
// Reuses the headless Chromium harness from scripts/lib/stage4-browser.mjs.
//
// Usage:
//   node scripts/photoreal-grade.mjs --dir dist [--out <dir>] [--write-baseline [path]]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import {
  DESKTOP,
  LOW_SUN,
  Report,
  frameBuf,
  launch,
  log,
  openPage,
  parseArgs,
  serve,
  writePng,
} from './lib/stage4-browser.mjs';
import {
  THRESHOLDS,
  evaluateMetrics,
  measureV1,
  measureV2,
  measureV8,
  measureV9,
} from './lib/photoreal-metrics.mjs';
import { LAYOUT } from '../src/layout.js';

const DEFAULT_BASELINE = 'docs/baselines/photoreal-metrics.json';

const VIEWS = Object.freeze({
  dayTop: { name: 'day-top', preset: 'top', hours: 11, shadows: true },
  lowFloor: { name: 'low-floor', preset: 'floor', hours: LOW_SUN, shadows: true },
  nightOverview: { name: 'night-overview', preset: 'overview', hours: 22, shadows: true },
});

/** World-space sample coordinates derived from src/layout.js and scene geometry. */
function buildSamplePlan() {
  const hx = LAYOUT.siteX / 2;
  const hz = LAYOUT.siteZ / 2;
  const [cx, cy, cz] = LAYOUT.cabinPos;

  return {
    dayTop: {
      // Exposed, sunlit rig mats around the substructure (x in [-22.8, 22.8], z in [-12, 16], top y = 0.2)
      mats: [
        { label: 'mat-fl', world: [-10, 0.2, 10] },
        { label: 'mat-fr', world: [18, 0.2, 6] },
        { label: 'mat-er', world: [18, 0.2, -4] },
        { label: 'mat-rr', world: [14, 0.2, -10] },
      ],
      // Open compacted gravel pad away from mats, racks, tanks, containers, and shadows (y = 0.02)
      pad: [
        { label: 'pad-se', world: [36, 0.02, 20] },
        { label: 'pad-e', world: [38, 0.02, 0] },
        { label: 'pad-ne', world: [42, 0.02, -20] },
        { label: 'pad-sw', world: [-14, 0.02, 34] },
        { label: 'pad-nw', world: [-38, 0.02, -26] },
      ],
    },
    lowFloor: {
      // Sunlit painted wall of the driller's cabin (LAYOUT.cabinPos, avoiding tinted windows)
      cabin: [
        { label: 'cabin-east-low', world: [cx + 1.52, cy + 0.65, cz + 0.6] },
        { label: 'cabin-east-high', world: [cx + 1.52, cy + 2.7, cz + 0.4] },
        { label: 'cabin-south-low', world: [cx + 0.3, cy + 0.65, cz + 1.52] },
        { label: 'cabin-south-high', world: [cx - 0.5, cy + 2.7, cz + 1.52] },
      ],
    },
    nightOverview: {
      // Bright pools cast onto the pad by the corner floodlight towers
      pools: [
        { label: 'pool-se', world: [28, 0.02, 22] },
        { label: 'pool-ne', world: [38, 0.02, -26] },
        { label: 'pool-sw', world: [-28, 0.02, 22] },
        { label: 'pool-nw', world: [-28, 0.02, -22] },
      ],
      // Darker pad areas between floodlight tower pools
      darkPad: [
        { label: 'dark-south', world: [0, 0.02, hz - 4] },
        { label: 'dark-east', world: [hx - 4, 0.02, 0] },
        { label: 'dark-west', world: [-(hx - 4), 0.02, 0] },
        { label: 'dark-north', world: [0, 0.02, -(hz - 4)] },
      ],
      // Country ground off the pad visible beyond the far pad edges (-X / -Z from overview camera)
      offPad: [
        { label: 'off-nw-far', world: [-(hx + 30), 0, -(hz + 25)] },
        { label: 'off-sw-far', world: [-(hx + 30), 0, 15] },
        { label: 'off-west', world: [-(hx + 35), 0, -10] },
        { label: 'off-ne-far', world: [20, 0, -(hz + 35)] },
      ],
    },
  };
}

/**
 * In-page helper: set view, release one frame, read drawing buffer, and project
 * all requested world-space points through the active camera.
 */
async function captureViewInPage(page, view, pointGroups) {
  return page.evaluate(async ({ view, pointGroups }) => {
    window.__s4.setView(view.preset, view.hours, view.shadows);
    await window.__s4.release(1);
    const frame = window.__s4.readFrame();
    const cam = window.rigApp.camera;
    cam.updateMatrixWorld(true);
    const W = frame.w;
    const H = frame.h;

    const project = ([wx, wy, wz]) => {
      const v = cam.position.clone().set(wx, wy, wz).project(cam);
      return {
        x: Math.round(((v.x + 1) / 2) * W),
        y: Math.round(((1 - v.y) / 2) * H),
        ndcZ: v.z,
      };
    };

    const projected = {};
    for (const [groupName, pts] of Object.entries(pointGroups)) {
      projected[groupName] = pts.map((p) => ({
        label: p.label,
        world: p.world,
        ...project(p.world),
      }));
    }
    return { frame, projected };
  }, { view, pointGroups });
}

function assertInViewport(points, w, h, viewName) {
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.ndcZ)) {
      throw new Error(`${viewName}/${p.label}: non-finite projection from world [${p.world.join(', ')}]`);
    }
    if (p.ndcZ < -1 || p.ndcZ > 1 || p.x < 0 || p.x >= w || p.y < 0 || p.y >= h) {
      throw new Error(
        `${viewName}/${p.label}: world [${p.world.join(', ')}] projected to (${p.x}, ${p.y}, ndcZ=${p.ndcZ.toFixed(3)}) outside ${w}x${h} viewport`,
      );
    }
  }
}

function getGitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

function compactSamples(samples) {
  return samples.map((s) => ({
    label: s.label,
    px: [s.x, s.y],
    rgb: [+s.r.toFixed(1), +s.g.toFixed(1), +s.b.toFixed(1)],
    lum: +s.lum.toFixed(2),
    sat: +s.sat.toFixed(4),
  }));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = typeof args.dir === 'string' ? args.dir : 'dist';
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    console.error(`ERROR: ${path.join(root, 'index.html')} not found. Build the project first (npm run build) or pass --dir <built-folder>.`);
    process.exit(2);
  }

  const outDir = typeof args.out === 'string' ? path.resolve(args.out) : null;
  const writeBaseline = args['write-baseline'];
  const baselinePath = writeBaseline
    ? path.resolve(typeof writeBaseline === 'string' ? writeBaseline : DEFAULT_BASELINE)
    : null;

  const plan = buildSamplePlan();
  const rep = new Report(outDir || os.tmpdir(), 'photoreal-grade');
  let srv = null;
  let browser = null;
  let pg = null;

  try {
    srv = await serve(root);
    browser = await launch();
    pg = await openPage(browser, srv.base);

    // Common deterministic state with UI chrome and labels hidden (Spec 0002 Grading views)
    await pg.page.evaluate(() => {
      window.__s4.common();
      const ui = document.getElementById('ui');
      if (ui) ui.style.display = 'none';
      const hint = document.getElementById('hint');
      if (hint) hint.style.display = 'none';
    });

    log('capturing day-top (11:00)');
    const dayTopCap = await captureViewInPage(pg.page, VIEWS.dayTop, plan.dayTop);
    const dayTopFrame = frameBuf(dayTopCap.frame);
    assertInViewport(dayTopCap.projected.mats, dayTopFrame.w, dayTopFrame.h, 'day-top');
    assertInViewport(dayTopCap.projected.pad, dayTopFrame.w, dayTopFrame.h, 'day-top');
    if (outDir) writePng(path.join(outDir, 'day-top.png'), dayTopFrame.w, dayTopFrame.h, dayTopFrame.px);

    log('capturing low-floor (17:24)');
    const lowFloorCap = await captureViewInPage(pg.page, VIEWS.lowFloor, plan.lowFloor);
    const lowFloorFrame = frameBuf(lowFloorCap.frame);
    assertInViewport(lowFloorCap.projected.cabin, lowFloorFrame.w, lowFloorFrame.h, 'low-floor');
    if (outDir) writePng(path.join(outDir, 'low-floor.png'), lowFloorFrame.w, lowFloorFrame.h, lowFloorFrame.px);

    log('capturing night-overview (22:00)');
    const nightCap = await captureViewInPage(pg.page, VIEWS.nightOverview, plan.nightOverview);
    const nightFrame = frameBuf(nightCap.frame);
    assertInViewport(nightCap.projected.pools, nightFrame.w, nightFrame.h, 'night-overview');
    assertInViewport(nightCap.projected.darkPad, nightFrame.w, nightFrame.h, 'night-overview');
    assertInViewport(nightCap.projected.offPad, nightFrame.w, nightFrame.h, 'night-overview');
    if (outDir) writePng(path.join(outDir, 'night-overview.png'), nightFrame.w, nightFrame.h, nightFrame.px);

    const v1 = measureV1(dayTopFrame, dayTopCap.projected.mats, dayTopCap.projected.pad);
    const v2 = measureV2(dayTopFrame, dayTopCap.projected.pad);
    const v8 = measureV8(lowFloorFrame, lowFloorCap.projected.cabin);
    const v9 = measureV9(nightFrame, nightCap.projected.pools, nightCap.projected.darkPad, nightCap.projected.offPad);

    const evaluated = evaluateMetrics({ v1, v2, v8, v9 });

    rep.crit('V1 (Mats: mat/pad brightness >= 45%)', evaluated.results.V1.pass, evaluated.results.V1.summary);
    rep.crit('V2 (Pad colour: HSV saturation >= 0.15)', evaluated.results.V2.pass, evaluated.results.V2.summary);
    rep.crit('V8 (Low sun colour: cabin red >= 25% above blue)', evaluated.results.V8.pass, evaluated.results.V8.summary);
    rep.crit('V9 (Night: pool contrast >= 3.0x and off-pad <= 3.0%)', evaluated.results.V9.pass, evaluated.results.V9.summary);

    if (pg.errors.length > 0) {
      rep.crit('No page errors during grading capture', false, `${pg.errors.length} error(s)`, pg.errors.join(' | '));
    }

    const record = {
      spec: 'docs/specs/0002-photoreal-picture.md',
      commit: getGitCommit(),
      recordedAt: new Date().toISOString(),
      viewport: DESKTOP.viewport,
      views: VIEWS,
      thresholds: THRESHOLDS,
      overallPass: evaluated.pass,
      metrics: {
        V1: {
          pass: evaluated.results.V1.pass,
          matToPadPct: v1.matToPadPct,
          matLum: v1.matLum,
          padLum: v1.padLum,
          samples: { mats: compactSamples(v1.matSamples), pad: compactSamples(v1.padSamples) },
        },
        V2: {
          pass: evaluated.results.V2.pass,
          padSaturation: v2.padSaturation,
          meanRgb: v2.meanRgb,
          samples: compactSamples(v2.padSamples),
        },
        V8: {
          pass: evaluated.results.V8.pass,
          redAboveBluePct: v8.redAboveBluePct,
          meanRgb: v8.meanRgb,
          samples: compactSamples(v8.cabinSamples),
        },
        V9: {
          pass: evaluated.results.V9.pass,
          poolContrastRatio: v9.poolContrastRatio,
          minPoolContrastRatio: v9.minPoolContrastRatio,
          poolLumMean: v9.poolLumMean,
          poolLumMin: v9.poolLumMin,
          darkPadLum: v9.darkPadLum,
          offPadLum: v9.offPadLum,
          offPadLumPct: v9.offPadLumPct,
          samples: {
            pools: compactSamples(v9.poolSamples),
            darkPad: compactSamples(v9.darkPadSamples),
            offPad: compactSamples(v9.offPadSamples),
          },
        },
      },
    };

    rep.data = record;
    if (outDir) {
      const saved = rep.save();
      log(`saved grading report and PNGs to ${outDir} (${saved})`);
    }
    if (baselinePath) {
      fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
      fs.writeFileSync(baselinePath, `${JSON.stringify(record, null, 2)}\n`);
      log(`wrote baseline record to ${baselinePath}`);
    }

    if (!writeBaseline && rep.failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (pg) await pg.close();
    if (browser) await browser.close().catch(() => {});
    if (srv) await srv.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(`ERROR: ${err?.stack ?? err}`);
  process.exit(1);
});
