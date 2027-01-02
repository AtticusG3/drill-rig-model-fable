import * as THREE from 'three';
import { roadCenterX } from './terrain.js';

/**
 * Build a road route with inbound and outbound approach lanes, caller-supplied
 * middle waypoints, centripetal spline sampling, 6-sample curvature speed
 * limits, an optional pre-braking hook, and a reverse braking pass.
 */
export function buildRoadRoute({
  startZ,
  inboundEndZ,
  outboundStartZ,
  stepZ,
  lane,
  middlePoints,
  sampleSpacing,
  divisionsPerPoint,
  baseSpeed,
  minSpeed,
  cornerAccel,
  brakeDecel,
  beforeBrake,
}) {
  const pts = [];
  for (let z = startZ; z > inboundEndZ; z -= stepZ) pts.push(new THREE.Vector3(roadCenterX(z) - lane, 0, z));
  for (const [x, z] of middlePoints) pts.push(new THREE.Vector3(x, 0, z));
  for (let z = outboundStartZ; z <= startZ; z += stepZ) pts.push(new THREE.Vector3(roadCenterX(z) + lane, 0, z));

  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = pts.length * divisionsPerPoint;
  const length = curve.getLength();
  const n = Math.ceil(length / sampleSpacing);
  const samples = curve.getSpacedPoints(n);
  const ds = length / n;

  const vmax = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const a = samples[Math.max(0, i - 6)];
    const b = samples[i];
    const c = samples[Math.min(n, i + 6)];
    const h1 = Math.atan2(b.x - a.x, b.z - a.z);
    const h2 = Math.atan2(c.x - b.x, c.z - b.z);
    let dh = Math.abs(h2 - h1);
    if (dh > Math.PI) dh = 2 * Math.PI - dh;
    const kappa = dh / (6 * ds);
    const base = baseSpeed(b, i);
    vmax[i] = Math.max(minSpeed, Math.min(base, kappa > 1e-4 ? Math.sqrt(cornerAccel / kappa) : 99));
  }

  if (beforeBrake) beforeBrake({ samples, n, ds, length, vmax });

  for (let i = n - 1; i >= 0; i--) {
    vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] * vmax[i + 1] + 2 * brakeDecel * ds));
  }

  return { samples, n, ds, length, vmax };
}

/** Linearly interpolate a point along a route at arc length `s`. */
export function pointAtRoute(route, s, out) {
  const f = THREE.MathUtils.clamp(s / route.ds, 0, route.n - 1e-6);
  const i = Math.floor(f);
  return out.copy(route.samples[i]).lerp(route.samples[i + 1], f - i);
}
