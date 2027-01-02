// Pure pixel metrics and Spec 0002 threshold evaluation for photorealism grading.
// Operates on RGBA buffers returned by frameBuf() in scripts/lib/stage4-browser.mjs
// (bottom-row-first WebGL readPixels order by default).

export const THRESHOLDS = Object.freeze({
  V1_MIN_MAT_TO_PAD_PCT: 45,
  V2_MIN_PAD_SATURATION: 0.15,
  V8_MIN_RED_ABOVE_BLUE_PCT: 25,
  V9_MIN_POOL_CONTRAST: 3.0,
  V9_MAX_OFF_PAD_LUM_PCT: 3.0,
});

/** Rec. 709 luminance in [0, 255] for 8-bit RGB channels. */
export function rgbLuminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** HSV saturation in [0, 1] for RGB channels (any non-negative scale). */
export function rgbToHsvSaturation(r, g, b) {
  const max = Math.max(r, g, b);
  if (max <= 0) return 0;
  const min = Math.min(r, g, b);
  return (max - min) / max;
}

/**
 * Sample a square patch of pixels centred on top-left screen coordinates (x, y).
 * Throws if (x, y) is non-finite or outside the frame viewport.
 *
 * @param {{ w: number, h: number, px: Uint8Array | Buffer }} frame
 * @param {number} x - Screen X coordinate from left [0, w - 1]
 * @param {number} y - Screen Y coordinate from top [0, h - 1]
 * @param {number} [radius=2] - Half-width of square patch; total side is 2*radius + 1
 * @param {{ bottomUp?: boolean, label?: string }} [opts]
 */
export function samplePatch(frame, x, y, radius = 2, { bottomUp = true, label = 'sample' } = {}) {
  const { w, h, px } = frame;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`${label}: non-finite screen coordinates (${x}, ${y})`);
  }
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cx >= w || cy < 0 || cy >= h) {
    throw new Error(`${label}: projected point (${cx}, ${cy}) falls outside ${w}x${h} viewport`);
  }
  const rad = Math.max(0, Math.floor(radius));
  let sr = 0, sg = 0, sb = 0, sLum = 0, sSat = 0, n = 0;
  for (let dy = -rad; dy <= rad; dy++) {
    const sy = cy + dy;
    if (sy < 0 || sy >= h) continue;
    const row = bottomUp ? h - 1 - sy : sy;
    for (let dx = -rad; dx <= rad; dx++) {
      const sx = cx + dx;
      if (sx < 0 || sx >= w) continue;
      const k = (row * w + sx) * 4;
      const r = px[k], g = px[k + 1], b = px[k + 2];
      sr += r;
      sg += g;
      sb += b;
      sLum += rgbLuminance(r, g, b);
      sSat += rgbToHsvSaturation(r, g, b);
      n++;
    }
  }
  const r = sr / n;
  const g = sg / n;
  const b = sb / n;
  return {
    x: cx,
    y: cy,
    pixels: n,
    r,
    g,
    b,
    lum: sLum / n,
    sat: sSat / n,
    meanRgbSat: rgbToHsvSaturation(r, g, b),
  };
}

function samplePoints(frame, points, radius, opts) {
  if (!Array.isArray(points) || points.length === 0) {
    throw new Error(`${opts?.label ?? 'samples'}: at least one sample point is required`);
  }
  return points.map((pt, i) => {
    const x = Array.isArray(pt) ? pt[0] : pt.x;
    const y = Array.isArray(pt) ? pt[1] : pt.y;
    const label = (!Array.isArray(pt) && pt.label) || `${opts?.label ?? 'sample'}[${i}]`;
    return { label, ...samplePatch(frame, x, y, radius, { ...opts, label }) };
  });
}

function meanOf(items, key) {
  return items.reduce((acc, it) => acc + it[key], 0) / items.length;
}

/**
 * Red-above-blue percentage: ((r - b) / b) * 100.
 * Returns 0 when blue channel is <= 0 so callers never receive NaN or Infinity.
 */
export function redAboveBluePct(r, b) {
  if (!Number.isFinite(r) || !Number.isFinite(b) || b <= 0) return 0;
  return ((r - b) / b) * 100;
}

/**
 * Ratio helper guarded against zero/non-positive denominators.
 * Returns 0 when denominator <= 0 so callers never receive NaN or Infinity.
 */
export function safeRatio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return numerator / denominator;
}

/** V1 (Mats): mean mat brightness as a percentage of mean pad brightness in day-top. */
export function measureV1(frame, matPoints, padPoints, { radius = 3, bottomUp = true } = {}) {
  const matSamples = samplePoints(frame, matPoints, radius, { bottomUp, label: 'V1 mat' });
  const padSamples = samplePoints(frame, padPoints, radius, { bottomUp, label: 'V1 pad' });
  const matLum = meanOf(matSamples, 'lum');
  const padLum = meanOf(padSamples, 'lum');
  const matToPadPct = safeRatio(matLum, padLum) * 100;
  return {
    matLum: +matLum.toFixed(2),
    padLum: +padLum.toFixed(2),
    matToPadPct: +matToPadPct.toFixed(2),
    matSamples,
    padSamples,
  };
}

/** V2 (Pad colour): mean HSV saturation of the pad in day-top. */
export function measureV2(frame, padPoints, { radius = 3, bottomUp = true } = {}) {
  const padSamples = samplePoints(frame, padPoints, radius, { bottomUp, label: 'V2 pad' });
  const padSaturation = meanOf(padSamples, 'sat');
  const meanRgb = {
    r: +meanOf(padSamples, 'r').toFixed(2),
    g: +meanOf(padSamples, 'g').toFixed(2),
    b: +meanOf(padSamples, 'b').toFixed(2),
  };
  return {
    padSaturation: +padSaturation.toFixed(4),
    meanRgb,
    padSamples,
  };
}

/** V8 (Low sun colour): sunlit doghouse wall red percentage above blue in low-floor. */
export function measureV8(frame, cabinPoints, { radius = 2, bottomUp = true } = {}) {
  const cabinSamples = samplePoints(frame, cabinPoints, radius, { bottomUp, label: 'V8 cabin' });
  const r = meanOf(cabinSamples, 'r');
  const g = meanOf(cabinSamples, 'g');
  const b = meanOf(cabinSamples, 'b');
  const pct = redAboveBluePct(r, b);
  return {
    redAboveBluePct: +pct.toFixed(2),
    meanRgb: { r: +r.toFixed(2), g: +g.toFixed(2), b: +b.toFixed(2) },
    zeroBlueDenominator: b <= 0,
    cabinSamples,
  };
}

/**
 * V9 (Night): floodlight pool contrast ratio over darkest pad between towers,
 * plus off-pad ground luminance percentage in night-overview.
 */
export function measureV9(frame, poolPoints, darkPadPoints, offPadPoints, { radius = 3, bottomUp = true } = {}) {
  const poolSamples = samplePoints(frame, poolPoints, radius, { bottomUp, label: 'V9 pool' });
  const darkPadSamples = samplePoints(frame, darkPadPoints, radius, { bottomUp, label: 'V9 darkPad' });
  const offPadSamples = samplePoints(frame, offPadPoints, radius, { bottomUp, label: 'V9 offPad' });

  const poolLumMean = meanOf(poolSamples, 'lum');
  const poolLumMin = Math.min(...poolSamples.map((s) => s.lum));
  const darkPadLum = Math.min(...darkPadSamples.map((s) => s.lum));
  const darkPadLumMean = meanOf(darkPadSamples, 'lum');
  const offPadLum = meanOf(offPadSamples, 'lum');

  const poolContrastRatio = safeRatio(poolLumMean, darkPadLum);
  const minPoolContrastRatio = safeRatio(poolLumMin, darkPadLum);
  const offPadLumPct = (offPadLum / 255) * 100;

  return {
    poolLumMean: +poolLumMean.toFixed(2),
    poolLumMin: +poolLumMin.toFixed(2),
    darkPadLum: +darkPadLum.toFixed(2),
    darkPadLumMean: +darkPadLumMean.toFixed(2),
    poolContrastRatio: +poolContrastRatio.toFixed(2),
    minPoolContrastRatio: +minPoolContrastRatio.toFixed(2),
    offPadLum: +offPadLum.toFixed(2),
    offPadLumPct: +offPadLumPct.toFixed(2),
    zeroDarkPadDenominator: darkPadLum <= 0,
    poolSamples,
    darkPadSamples,
    offPadSamples,
  };
}

/** Evaluate V1, V2, V8, and V9 against Spec 0002 numeric thresholds. */
export function evaluateMetrics({ v1, v2, v8, v9 }) {
  const results = {
    V1: {
      pass: Number.isFinite(v1.matToPadPct) && v1.matToPadPct >= THRESHOLDS.V1_MIN_MAT_TO_PAD_PCT,
      value: v1.matToPadPct,
      threshold: `>= ${THRESHOLDS.V1_MIN_MAT_TO_PAD_PCT}%`,
      summary: `mat/pad brightness ${v1.matToPadPct.toFixed(1)}% (mat ${v1.matLum.toFixed(1)}, pad ${v1.padLum.toFixed(1)})`,
    },
    V2: {
      pass: Number.isFinite(v2.padSaturation) && v2.padSaturation >= THRESHOLDS.V2_MIN_PAD_SATURATION,
      value: v2.padSaturation,
      threshold: `>= ${THRESHOLDS.V2_MIN_PAD_SATURATION}`,
      summary: `pad HSV saturation ${v2.padSaturation.toFixed(4)}`,
    },
    V8: {
      pass: !v8.zeroBlueDenominator && Number.isFinite(v8.redAboveBluePct) && v8.redAboveBluePct >= THRESHOLDS.V8_MIN_RED_ABOVE_BLUE_PCT,
      value: v8.redAboveBluePct,
      threshold: `>= ${THRESHOLDS.V8_MIN_RED_ABOVE_BLUE_PCT}%`,
      summary: `cabin red above blue ${v8.redAboveBluePct.toFixed(1)}% (RGB ${v8.meanRgb.r.toFixed(1)}, ${v8.meanRgb.g.toFixed(1)}, ${v8.meanRgb.b.toFixed(1)})`,
    },
    V9: {
      pass: (
        !v9.zeroDarkPadDenominator
        && Number.isFinite(v9.poolContrastRatio)
        && v9.poolContrastRatio >= THRESHOLDS.V9_MIN_POOL_CONTRAST
        && Number.isFinite(v9.offPadLumPct)
        && v9.offPadLumPct <= THRESHOLDS.V9_MAX_OFF_PAD_LUM_PCT
      ),
      value: {
        poolContrastRatio: v9.poolContrastRatio,
        minPoolContrastRatio: v9.minPoolContrastRatio,
        offPadLumPct: v9.offPadLumPct,
      },
      threshold: `pool contrast >= ${THRESHOLDS.V9_MIN_POOL_CONTRAST.toFixed(1)}x and off-pad luminance <= ${THRESHOLDS.V9_MAX_OFF_PAD_LUM_PCT.toFixed(1)}%`,
      summary: `pool contrast ${v9.poolContrastRatio.toFixed(2)}x (min ${v9.minPoolContrastRatio.toFixed(2)}x, dark pad ${v9.darkPadLum.toFixed(2)}), off-pad luminance ${v9.offPadLumPct.toFixed(2)}%`,
    },
  };
  return {
    pass: Object.values(results).every((r) => r.pass),
    results,
  };
}
