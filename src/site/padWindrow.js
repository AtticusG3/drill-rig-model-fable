import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { mulberry32, terrainHeight, GATE_X } from './terrain.js';
import { setFinish, finish, KIND } from '../finish/shader.js';

/*
 * The windrow round the pad edge: the low bank of red earth and gravel a grader leaves when it
 * cuts and trims a lease pad. One continuous mesh (one draw call, as the old row of instanced
 * lumps was), following a rounded rectangle 2.3 m outside the pad edge and open at the gateway.
 *
 * Height, width, lean and line all wander on several unrelated length scales, so nothing repeats
 * and no stretch is ruler straight, but the crest holds between about 0.4 and 0.7 m all the way
 * round, so it reads as one graded bank. It is open only at the gateway. The slopes start and end
 * with zero slope, so the bank grows out of the pad on one side and out of the red soil on the
 * other. The surface takes the pad's own finish (KIND.pad): gravel grading into red earth over the
 * same ragged band as the ground round it, so the two meet without a seam.
 *
 * Short-scale wander in line, width and crest (a few metres) keeps any run from reading as a kerb,
 * strongest along the front edge west of the gate, the run the opening view looks along. Loose
 * clods, small lumps of clay the grader blade dropped, lie on the slopes and at the toes. They are
 * part of the same geometry (one draw call), after the bank's own vertices, so the bank's rows
 * stay first: geometry.userData.bankVertices says where they end.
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
const OUTER_TOE_SCALE = 1.35; // gentler outer batter slope for the raised 0.5-0.95 m shoulder
const CLODS = 260;           // loose clods along the whole bank, more of them on the front-left run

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
  // the front edge west of the gate is the last straight piece, from its start to its end
  const last = segs[segs.length - 1];
  return { total, at, frontLeft: [total - last.len, total] };
}

/** An irregular low lump: a squashed octahedron with jittered corners, 6 vertices and 8 faces. */
function clodShape(rnd) {
  const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -0.35, 0], [0, 0, 1], [0, 0, -1]];
  return v.map(([x, y, z]) => [x * (0.7 + 0.6 * rnd()), y * (0.6 + 0.5 * rnd()), z * (0.7 + 0.6 * rnd())]);
}
const CLOD_FACES = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];

/** Build the windrow mesh. */
export function buildPadWindrow() {
  const rnd = mulberry32(SEED);
  const nH1 = noise1(rnd), nH2 = noise1(rnd), nH3 = noise1(rnd), nW = noise1(rnd), nC = noise1(rnd);
  const nLean = noise1(rnd), nWear = noise1(rnd), nSurf = noise1(rnd), nSurf2 = noise1(rnd);
  // drawn after the tables above, so the bank's long-scale shape is what it was
  const nLine2 = noise1(rnd), nLine3 = noise1(rnd), nW2 = noise1(rnd), nH4 = noise1(rnd), nH5 = noise1(rnd), nLine4 = noise1(rnd);
  const { total, at, frontLeft } = makePath();
  // how much short-scale roughness: full on the front-left run, easing in over 10 m, 0.55 elsewhere
  const flK = (s) => THREE.MathUtils.smoothstep(s, frontLeft[0] - 10, frontLeft[0] + 4);
  const roughK = (s) => 0.55 + 0.45 * flK(s);
  const rows = Math.ceil(total / STEP) + 1;
  const pos = new Float32Array(rows * ACROSS * 3);
  const uv = new Float32Array(rows * ACROSS * 2);
  for (let j = 0; j < rows; j++) {
    const s = Math.min(total, j * STEP);
    const p = at(s);
    const [hMin, hMax] = LAYOUT.padShoulderHeight;
    const hSpan = hMax - hMin;
    // height: three unrelated scales (about 31 m, 11 m and 4.3 m), spanning LAYOUT.padShoulderHeight (0.5 to 0.95 m).
    // The crest never drops away between the gate ends, or the bank reads as a row of separate mounds from a distance
    let H = hMin + hSpan * (0.64 * nH1(s / 31 + 3.1) + 0.24 * nH2(s / 11 + 7.7) + 0.12 * nH3(s / 4.3 + 1.9));
    // worn a little lower over long stretches where traffic and wind have taken it down, staying above hMin
    H = hMin + (H - hMin) * (0.72 + 0.28 * THREE.MathUtils.smoothstep(nWear(s / 23 + 5.0), 0.2, 0.8));
    const k = roughK(s);
    // short-scale crest wander (about 2.6 m and 1.3 m), bounded within LAYOUT.padShoulderHeight
    const dH = ((nH4(s / 3.1 + 3.3) - 0.5) * 0.22 + (nH5(s / 1.3 + 8.1) - 0.5) * 0.08) * k;
    H = THREE.MathUtils.clamp(H + (dH < 0 ? dH * Math.min(1, (H - hMin) / 0.12) : dH), hMin, hMax);
    // runs down to nothing at each side of the gateway
    const gateFactor = THREE.MathUtils.smoothstep(Math.min(s, total - s), 0, GATE_TAPER);
    H *= gateFactor;
    // half width about 1.0 to 2.4 m on the pad side, extended on the outer batter slope
    const Wd = 0.8 + 0.5 * nW(s / 17 + 2.3) + 0.8 * H + (nW2(s / 4.1 + 6.6) - 0.5) * 0.9 * k;
    // the pad-side toe may come no nearer the pad edge than 0.2 to 0.8 m, wandering, so where it is
    // held back it does not make a straight line
    const toeLimit = -OFFSET + 0.2 + 0.6 * nLean(s / 5.3 + 21.0);
    // the centreline wanders up to about 0.8 m in and out, and the bank leans one way or the other
    // plus a short-scale kink in the line (about 6 m and 2.2 m) where the blade was lifted or angled
    // and on the front-left run a slower swing as well (about 13 m), the one that reads from the gate
    const c = (nC(s / 27 + 9.1) - 0.5) * 1.6 + ((nLine2(s / 7.3 + 1.7) - 0.5) * 1.5 + (nLine3(s / 2.6 + 4.2) - 0.5) * 0.4) * k
      + (nLine4(s / 13 + 2.9) - 0.5) * 2.0 * flK(s);
    const lean = (nLean(s / 13 + 4.4) - 0.5) * 0.7;
    for (let i = 0; i < ACROSS; i++) {
      const t = (i / (ACROSS - 1)) * 2 - 1;                  // -1 pad side .. 1 soil side
      // the pad-side toe stops 0.2 to 0.8 m short of the pad edge, so the pad stays flat to its edge;
      // the outer toe extends wider to form a graded batter slope down to CountryGround
      const off = t < 0 ? Math.max(c + t * Wd, toeLimit) : c + t * Wd * OUTER_TOE_SCALE;
      // a soft bank: cos-squared across, so both toes meet the ground with zero slope
      const tt = THREE.MathUtils.clamp((t - lean * (1 - t * t)) , -1, 1);
      const prof = Math.pow(Math.cos(tt * Math.PI / 2), 2);
      // crumbly surface at a few tens of centimetres, kept small so it never reads as lumps
      const rough = (nSurf(s / 0.9 + t * 3.1 + 17) - 0.5) * 0.06 + (nSurf2(s / 0.37 + t * 7.3 + 5) - 0.5) * 0.025;
      const x = p.x + p.nx * off, z = p.z + p.nz * off;
      const toeY = t > 0 ? terrainHeight(x, z) - 0.02 : -0.02;
      const y = toeY + (H - toeY * gateFactor) * prof + rough * prof * gateFactor;
      const q = j * ACROSS + i;
      pos[q * 3] = x; pos[q * 3 + 1] = y; pos[q * 3 + 2] = z;
      uv[q * 2] = x / 1800 + 0.5; uv[q * 2 + 1] = 0.5 - z / 1800;
    }
  }
  // the bank surface at arc length s and across t (-1 pad side .. 1 soil side), read back from the rows
  const surfAt = (s, t) => {
    const j = Math.min(rows - 2, Math.floor(s / STEP)), f = s / STEP - j;
    const ti = (t + 1) / 2 * (ACROSS - 1), i = Math.min(ACROSS - 2, Math.floor(ti)), g = ti - i;
    const P = (jj, ii) => [pos[(jj * ACROSS + ii) * 3], pos[(jj * ACROSS + ii) * 3 + 1], pos[(jj * ACROSS + ii) * 3 + 2]];
    const a = P(j, i), b = P(j, i + 1), c = P(j + 1, i), d = P(j + 1, i + 1);
    return [0, 1, 2].map((m) => (a[m] * (1 - g) + b[m] * g) * (1 - f) + (c[m] * (1 - g) + d[m] * g) * f);
  };
  // loose clods: about half of them on the front-left run, the rest spread round; on the slopes and
  // toes, a few on the crest. Drawn from the bank's own generator, after everything above
  const clodPos = [], clodIdx = [];
  for (let n = 0; n < CLODS; n++) {
    const s = n < CLODS / 2 ? frontLeft[0] + rnd() * (frontLeft[1] - frontLeft[0] - GATE_TAPER) : GATE_TAPER + rnd() * (total - 2 * GATE_TAPER);
    const side = rnd() < 0.6 ? 1 : -1;
    const t = side * (0.15 + 1.1 * rnd());                                    // on the slopes, near the crest, and a few spilled past the toes
    const r = 0.06 + 0.2 * Math.pow(rnd(), 1.8);                              // half size 0.06 to 0.26 m
    const yaw = rnd() * Math.PI * 2, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const shape = clodShape(rnd);
    const [x0, y0, z0] = surfAt(s, Math.max(-1, Math.min(1, t)));
    // past a toe: carried straight on out along the row, on the ground
    const past = Math.abs(t) > 1 ? (Math.abs(t) - 1) * 1.6 : 0;
    const P0 = at(s), sgn = Math.sign(t);
    const xs = x0 + P0.nx * past * sgn, zs = z0 + P0.nz * past * sgn, ys = past > 0 ? -0.02 : y0;
    const base = clodPos.length / 3 + rows * ACROSS;
    for (const [x, y, z] of shape) clodPos.push(xs + (x * cy - z * sy) * r, Math.max(ys, -0.02) + y * r * 0.8 + r * 0.15, zs + (x * sy + z * cy) * r);
    for (const f of CLOD_FACES) clodIdx.push(base + f[0], base + f[1], base + f[2]);
  }
  const idx = [];
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < ACROSS - 1; i++) {
    const a = j * ACROSS + i, b = a + 1, c = a + ACROSS, d = c + 1;
    // with the path's turn and i going outward, a, b, c winds anticlockwise seen from above (faces up)
    idx.push(a, b, c, b, d, c);
  }
  idx.push(...clodIdx);
  const allPos = new Float32Array(pos.length + clodPos.length);
  allPos.set(pos); allPos.set(clodPos, pos.length);
  // clods take the face middle for uv: the pad finish places everything by world position anyway
  const allUv = new Float32Array(allPos.length / 3 * 2).fill(0.5);
  allUv.set(uv);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(allPos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(allUv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  geom.userData.bankVertices = rows * ACROSS;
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
