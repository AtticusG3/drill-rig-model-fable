// Unit tests for scripts/lib/photoreal-metrics.mjs (runs in pure Node, no browser required).
import assert from 'node:assert/strict';
import {
  THRESHOLDS,
  rgbLuminance,
  rgbToHsvSaturation,
  redAboveBluePct,
  safeRatio,
  samplePatch,
  measureV1,
  measureV2,
  measureV8,
  measureV9,
  evaluateMetrics,
} from './lib/photoreal-metrics.mjs';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

/** Build a synthetic RGBA frame (bottom-up readPixels order by default). */
function makeFrame(w, h, fill = [0, 0, 0, 255]) {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = fill[0];
    px[i * 4 + 1] = fill[1];
    px[i * 4 + 2] = fill[2];
    px[i * 4 + 3] = fill[3];
  }
  return { w, h, px };
}

/** Paint a rectangle in top-left screen coordinates onto a bottom-up readPixels buffer. */
function paintRect(frame, x0, y0, rw, rh, [r, g, b, a = 255], { bottomUp = true } = {}) {
  for (let sy = y0; sy < y0 + rh; sy++) {
    const row = bottomUp ? frame.h - 1 - sy : sy;
    for (let sx = x0; sx < x0 + rw; sx++) {
      const k = (row * frame.w + sx) * 4;
      frame.px[k] = r;
      frame.px[k + 1] = g;
      frame.px[k + 2] = b;
      frame.px[k + 3] = a;
    }
  }
}

test('rgbLuminance follows Rec. 709 weights', () => {
  assert.equal(rgbLuminance(0, 0, 0), 0);
  assert.ok(Math.abs(rgbLuminance(255, 255, 255) - 255) < 1e-6);
  assert.ok(Math.abs(rgbLuminance(100, 0, 0) - 21.26) < 1e-6);
  assert.ok(Math.abs(rgbLuminance(0, 100, 0) - 71.52) < 1e-6);
  assert.ok(Math.abs(rgbLuminance(0, 0, 100) - 7.22) < 1e-6);
});

test('rgbToHsvSaturation handles black, grey, and saturated colours', () => {
  assert.equal(rgbToHsvSaturation(0, 0, 0), 0);
  assert.equal(rgbToHsvSaturation(128, 128, 128), 0);
  assert.equal(rgbToHsvSaturation(255, 0, 0), 1);
  assert.ok(Math.abs(rgbToHsvSaturation(200, 150, 100) - 0.5) < 1e-6);
});

test('samplePatch respects bottom-up readPixels order and rejects out-of-bounds points', () => {
  const f = makeFrame(20, 20, [10, 10, 10, 255]);
  // Paint top-left screen coordinates (4..8, 2..6) bright red
  paintRect(f, 4, 2, 5, 5, [200, 50, 40, 255], { bottomUp: true });
  const s = samplePatch(f, 6, 4, 1, { bottomUp: true, label: 'top-left-patch' });
  assert.equal(s.pixels, 9);
  assert.equal(s.r, 200);
  assert.equal(s.g, 50);
  assert.equal(s.b, 40);

  // Out-of-bounds and non-finite coordinates must throw clearly
  assert.throws(() => samplePatch(f, -1, 5, 1), /outside 20x20 viewport/);
  assert.throws(() => samplePatch(f, 20, 5, 1), /outside 20x20 viewport/);
  assert.throws(() => samplePatch(f, 5, 25, 1), /outside 20x20 viewport/);
  assert.throws(() => samplePatch(f, Number.NaN, 5, 1), /non-finite/);
});

test('V1 mat-to-pad brightness passes >= 45% and guards zero pad luminance', () => {
  const f = makeFrame(30, 30, [0, 0, 0, 255]);
  paintRect(f, 2, 2, 7, 7, [100, 100, 100, 255]);   // mat lum = 100
  paintRect(f, 15, 2, 7, 7, [200, 200, 200, 255]);  // pad lum = 200
  const v1Pass = measureV1(f, [[5, 5]], [[18, 5]], { radius: 2 });
  assert.equal(v1Pass.matToPadPct, 50);

  // Zero pad luminance must not produce NaN or Infinity
  const fZero = makeFrame(20, 20, [0, 0, 0, 255]);
  paintRect(fZero, 2, 2, 5, 5, [80, 80, 80, 255]);
  const v1Zero = measureV1(fZero, [[4, 4]], [[15, 15]], { radius: 1 });
  assert.equal(Number.isNaN(v1Zero.matToPadPct), false);
  assert.equal(Number.isFinite(v1Zero.matToPadPct), true);
  assert.equal(v1Zero.matToPadPct, 0);
});

test('V2 pad HSV saturation distinguishes red-brown pad from grey pad', () => {
  const f = makeFrame(30, 30, [0, 0, 0, 255]);
  paintRect(f, 2, 2, 7, 7, [180, 110, 80, 255]);    // sat = (180-80)/180 = 0.5556
  paintRect(f, 15, 2, 7, 7, [150, 148, 145, 255]);  // sat = 5/150 = 0.0333
  const warm = measureV2(f, [[5, 5]], { radius: 2 });
  const grey = measureV2(f, [[18, 5]], { radius: 2 });
  assert.ok(warm.padSaturation >= THRESHOLDS.V2_MIN_PAD_SATURATION);
  assert.ok(grey.padSaturation < THRESHOLDS.V2_MIN_PAD_SATURATION);
});

test('V8 red-above-blue computes percentage and guards zero blue channel', () => {
  assert.equal(redAboveBluePct(125, 100), 25);
  assert.equal(redAboveBluePct(106, 100), 6);
  assert.equal(redAboveBluePct(200, 0), 0);
  assert.equal(Number.isNaN(redAboveBluePct(0, 0)), false);

  const f = makeFrame(30, 30, [0, 0, 0, 255]);
  paintRect(f, 2, 2, 7, 7, [200, 170, 150, 255]);   // (200-150)/150 = 33.33%
  paintRect(f, 15, 2, 7, 7, [200, 100, 0, 255]);    // zero blue channel
  const v8Warm = measureV8(f, [[5, 5]], { radius: 2 });
  assert.ok(Math.abs(v8Warm.redAboveBluePct - 33.33) < 0.05);
  assert.equal(v8Warm.zeroBlueDenominator, false);

  const v8Zero = measureV8(f, [[18, 5]], { radius: 2 });
  assert.equal(v8Zero.zeroBlueDenominator, true);
  assert.equal(v8Zero.redAboveBluePct, 0);
  assert.equal(Number.isNaN(v8Zero.redAboveBluePct), false);
});

test('V9 pool contrast and off-pad luminance pass/fail and guard zero dark pad', () => {
  assert.equal(safeRatio(100, 0), 0);
  assert.equal(Number.isNaN(safeRatio(0, 0)), false);

  const f = makeFrame(40, 40, [5, 5, 5, 255]);       // off-pad lum = 5/255 = 1.96%
  paintRect(f, 2, 2, 7, 7, [120, 120, 120, 255]);    // pool 1 = 120
  paintRect(f, 12, 2, 7, 7, [90, 90, 90, 255]);      // pool 2 = 90
  paintRect(f, 22, 2, 7, 7, [20, 20, 20, 255]);      // dark pad = 20 -> mean ratio 5.25x, min 4.5x
  const v9 = measureV9(f, [[5, 5], [15, 5]], [[25, 5]], [[35, 35]], { radius: 2 });
  assert.equal(v9.poolContrastRatio, 5.25);
  assert.equal(v9.minPoolContrastRatio, 4.5);
  assert.ok(Math.abs(v9.offPadLumPct - (5 / 255) * 100) < 0.05);
  assert.equal(v9.zeroDarkPadDenominator, false);

  // Zero dark pad luminance must not produce NaN or Infinity
  const fZero = makeFrame(30, 30, [0, 0, 0, 255]);
  paintRect(fZero, 2, 2, 7, 7, [100, 100, 100, 255]);
  const v9Zero = measureV9(fZero, [[5, 5]], [[15, 15]], [[25, 25]], { radius: 2 });
  assert.equal(v9Zero.zeroDarkPadDenominator, true);
  assert.equal(v9Zero.poolContrastRatio, 0);
  assert.equal(Number.isNaN(v9Zero.poolContrastRatio), false);
});

test('evaluateMetrics checks Spec 0002 thresholds consistently', () => {
  const passing = evaluateMetrics({
    v1: { matLum: 120, padLum: 160, matToPadPct: 75 },
    v2: { padSaturation: 0.42 },
    v8: { redAboveBluePct: 28, meanRgb: { r: 192, g: 165, b: 150 }, zeroBlueDenominator: false },
    v9: { poolContrastRatio: 6.5, minPoolContrastRatio: 5.0, darkPadLum: 15, offPadLumPct: 2.1, zeroDarkPadDenominator: false },
  });
  assert.equal(passing.pass, true);
  assert.equal(passing.results.V1.pass, true);
  assert.equal(passing.results.V2.pass, true);
  assert.equal(passing.results.V8.pass, true);
  assert.equal(passing.results.V9.pass, true);

  const failing = evaluateMetrics({
    v1: { matLum: 40, padLum: 180, matToPadPct: 22.2 },
    v2: { padSaturation: 0.04 },
    v8: { redAboveBluePct: 8.1, meanRgb: { r: 162, g: 155, b: 150 }, zeroBlueDenominator: false },
    v9: { poolContrastRatio: 2.5, minPoolContrastRatio: 2.0, darkPadLum: 20, offPadLumPct: 4.0, zeroDarkPadDenominator: false },
  });
  assert.equal(failing.pass, false);
  assert.equal(failing.results.V1.pass, false);
  assert.equal(failing.results.V2.pass, false);
  assert.equal(failing.results.V8.pass, false);
  assert.equal(failing.results.V9.pass, false);

  // Zero-denominator cases fail safely
  const zeroDenom = evaluateMetrics({
    v1: { matLum: 50, padLum: 0, matToPadPct: 0 },
    v2: { padSaturation: 0.3 },
    v8: { redAboveBluePct: 0, meanRgb: { r: 200, g: 100, b: 0 }, zeroBlueDenominator: true },
    v9: { poolContrastRatio: 0, minPoolContrastRatio: 0, darkPadLum: 0, offPadLumPct: 1.0, zeroDarkPadDenominator: true },
  });
  assert.equal(zeroDenom.results.V1.pass, false);
  assert.equal(zeroDenom.results.V8.pass, false);
  assert.equal(zeroDenom.results.V9.pass, false);
});

console.log(`All ${passed} photoreal-metrics unit tests passed.`);
