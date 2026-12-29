import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { mulberry32, GATE_X } from './terrain.js';
import { setFinish, finish, KIND } from '../finish/shader.js';

/*
 * The windrow round the pad edge: the low bank of red earth and gravel a grader leaves when it
 * cuts and trims a lease pad. One continuous mesh (one draw call, as the old row of instanced
 * lumps was), following a rounded rectangle 2.3 m outside the pad edge and open at the gateway.
 *
 * Height, width, lean and line all wander on several unrelated length scales, so nothing repeats
 * and no stretch is ruler straight. Some stretches are worn down nearly flat and a few are broken
 * right through, as where a loader has cut it or water has run over it. The slopes start and end
 * with zero slope, so the bank grows out of the pad on one side and out of the red soil on the
 * other. The surface takes the pad's own finish (KIND.pad): gravel grading into red earth over the
 * same ragged band as the ground round it, so the two meet without a seam.
 *
 * It has its own seeded generator, so the rest of the site does not move.
 */

const SEED = 4711;
const OFFSET = 2.3;          // m, centreline outside the pad edge
const CORNER_R = 6;          // m, the grader rounds the corners
const STEP = 0.5;            // m along the bank
const ACROSS = 11;           // vertices across the bank
const GATE_HALF = 8.5;       // m, open either side of GATE_X, as before
const GATE_TAPER = 4;        // m over which the bank runs down to nothing at the gateway

/** 1D value noise with a seeded table, smooth, period long enough never to show. */
function noise1(rnd) {
  const N = 1024, t = new Float32Array(N);
  for (let i = 0; i < N; i++) t[i] = rnd();
  return (x) => {
    const i = Math.floor(x), f = x - i;
    const a = t[((i % N) + N) % N], b = t[(((i + 1) % N) + N) % N];
    const s = f * f * (3 - 2 * f);
    return a + (b - a) * s;
  };
}

/** Point and outward normal at arc length s round the rounded rectangle, starting at the gate. */
function makePath() {
  const hx = LAYOUT.siteX / 2 + OFFSET, hz = LAYOUT.siteZ / 2 + OFFSET, r = CORNER_R;
  // pieces, anticlockwise seen from above, starting on the +Z edge at the gate's +X side
  const segs = [];
  const line = (ax, az, bx, bz, nx, nz) => segs.push({ kind: 'l', ax, az, bx, bz, nx, nz, len: Math.hypot(bx - ax, bz - az) });
  const arc = (cx, cz, a0) => segs.push({ kind: 'a', cx, cz, a0, len: (Math.PI / 2) * r });
  const gx = GATE_X + GATE_HALF;
  line(gx, hz, hx - r, hz, 0, 1);
  arc(hx - r, hz - r, Math.PI / 2);
  line(hx, hz - r, hx, -hz + r, 1, 0);
  arc(hx - r, -hz + r, 0);
  line(hx - r, -hz, -hx + r, -hz, 0, -1);
  arc(-hx + r, -hz + r, -Math.PI / 2);
  line(-hx, -hz + r, -hx, hz - r, -1, 0);
  arc(-hx + r, hz - r, Math.PI);
  line(-hx + r, hz, GATE_X - GATE_HALF, hz, 0, 1);
  const total = segs.reduce((a, s) => a + s.len, 0);
  const at = (s) => {
    for (const g of segs) {
      if (s <= g.len || g === segs[segs.length - 1]) {
        const f = Math.min(1, s / g.len);
        if (g.kind === 'l') return { x: g.ax + (g.bx - g.ax) * f, z: g.az + (g.bz - g.az) * f, nx: g.nx, nz: g.nz };
        // arcs turn clockwise seen from above, as the path runs (angle decreasing)
        const a = g.a0 - f * (Math.PI / 2);
        return { x: g.cx + Math.cos(a) * r, z: g.cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) };
      }
      s -= g.len;
    }
    return null;
  };
  return { total, at };
}

/** Build the windrow mesh. */
export function buildPadWindrow() {
  const rnd = mulberry32(SEED);
  const nH1 = noise1(rnd), nH2 = noise1(rnd), nH3 = noise1(rnd), nW = noise1(rnd), nC = noise1(rnd);
  const nLean = noise1(rnd), nWear = noise1(rnd), nBreak = noise1(rnd), nSurf = noise1(rnd), nSurf2 = noise1(rnd);
  const { total, at } = makePath();
  const rows = Math.ceil(total / STEP) + 1;
  const pos = new Float32Array(rows * ACROSS * 3);
  const uv = new Float32Array(rows * ACROSS * 2);
  for (let j = 0; j < rows; j++) {
    const s = Math.min(total, j * STEP);
    const p = at(s);
    // height: three unrelated scales (about 31 m, 11 m and 4.3 m), 0.35 to 1.0 m
    let H = 0.35 + 0.45 * nH1(s / 31 + 3.1) + 0.15 * nH2(s / 11 + 7.7) + 0.06 * nH3(s / 4.3 + 1.9);
    // worn low over long stretches where traffic and wind have taken it down
    H *= 0.35 + 0.65 * THREE.MathUtils.smoothstep(nWear(s / 23 + 5.0), 0.22, 0.5);
    // broken right through in a few places, a few metres across each
    H *= THREE.MathUtils.smoothstep(nBreak(s / 9 + 11.0), 0.1, 0.2);
    // runs down to nothing at each side of the gateway
    H *= THREE.MathUtils.smoothstep(Math.min(s, total - s), 0, GATE_TAPER);
    // half width about 0.8 to 2.1 m, wider where it is higher, as a spread bank
    const Wd = 0.8 + 0.5 * nW(s / 17 + 2.3) + 0.8 * H;
    // the pad-side toe may come no nearer the pad edge than 0.2 to 0.8 m, wandering, so where it is
    // held back it does not make a straight line
    const toeLimit = -OFFSET + 0.2 + 0.6 * nLean(s / 5.3 + 21.0);
    // the centreline wanders up to about 0.8 m in and out, and the bank leans one way or the other
    const c = (nC(s / 27 + 9.1) - 0.5) * 1.6;
    const lean = (nLean(s / 13 + 4.4) - 0.5) * 0.7;
    for (let i = 0; i < ACROSS; i++) {
      const t = (i / (ACROSS - 1)) * 2 - 1;                  // -1 pad side .. 1 soil side
      // the pad-side toe stops 0.2 to 0.8 m short of the pad edge, so the pad stays flat to its edge
      const off = t < 0 ? Math.max(c + t * Wd, toeLimit) : c + t * Wd;
      // a soft bank: cos-squared across, so both toes meet the ground with zero slope
      const tt = THREE.MathUtils.clamp((t - lean * (1 - t * t)) , -1, 1);
      const prof = Math.pow(Math.cos(tt * Math.PI / 2), 2);
      // crumbly surface at a few tens of centimetres, kept small so it never reads as lumps
      const rough = (nSurf(s / 0.9 + t * 3.1 + 17) - 0.5) * 0.06 + (nSurf2(s / 0.37 + t * 7.3 + 5) - 0.5) * 0.025;
      const y = H * prof + rough * prof - 0.035;   // toes sit just under the pad and ground
      const x = p.x + p.nx * off, z = p.z + p.nz * off;
      const k = j * ACROSS + i;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 1800 + 0.5; uv[k * 2 + 1] = 0.5 - z / 1800;
    }
  }
  const idx = [];
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < ACROSS - 1; i++) {
    const a = j * ACROSS + i, b = a + 1, c = a + ACROSS, d = c + 1;
    // with the path's turn and i going outward, a, b, c winds anticlockwise seen from above (faces up)
    idx.push(a, b, c, b, d, c);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  // the pad's own finish, so the bank takes the same gravel, red earth and tyre wear as the ground
  // round it and meets it without a seam
  setFinish(mat, finish(0, 0, 0, KIND.pad));
  mat.name = 'padWindrow';
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'PadWindrow';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Draw from `rnd` exactly as the old berm loop did, so every later rnd() in buildEnvironment()
 * gets the same value it always had (plants, rocks, mats, hills and the site trace).
 */
export function skipOldBermDraws(rnd) {
  const hx = LAYOUT.siteX / 2, hz = LAYOUT.siteZ / 2;
  let kept = 0;
  const edge = (ax, az, bx, bz) => {
    const n = Math.round(Math.hypot(bx - ax, bz - az) / 2.6);
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const x = ax + (bx - ax) * f + (rnd() - 0.5) * 0.9;
      const z = az + (bz - az) * f + (rnd() - 0.5) * 0.9;
      if (Math.abs(x - GATE_X) < 8.5 && z > 0) continue;
      rnd(); rnd();
      kept++;
    }
  };
  edge(-hx - 2, -hz - 2, hx + 2, -hz - 2);
  edge(hx + 2, -hz - 2, hx + 2, hz + 2);
  edge(hx + 2, hz + 2, -hx - 2, hz + 2);
  edge(-hx - 2, hz + 2, -hx - 2, -hz - 2);
  for (let i = 0; i < kept; i++) { rnd(); rnd(); rnd(); }
  return kept;
}
