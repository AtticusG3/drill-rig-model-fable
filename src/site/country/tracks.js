/*
 * Station tracks: two pale wheel ruts with a grassy centre strip and ragged edges, laid as a thin
 * ribbon on the ground (photos of graded dirt station tracks, docs/country.md). One mesh for every
 * track. trackDistance() keeps plants off them.
 */
import * as THREE from 'three';
import { registerMaterial } from '../../materials.js';
import { stationPoint } from './layout.js';
import { vnoise } from './noise.js';

const P = (e, n) => { const p = stationPoint(e, n); return [p.x, p.z]; };

/** Track centrelines, world [x, z] corners. Straight runs with a few bends, as a grazier grades them. */
const TRACKS = [
  // from the access road west along the north fence, then south down the boundary fence to the station
  { w: 3.4, pts: [[44, 252], [-60, 258], [-230, 262], [-372, 256], [-380, 236], [-381, -40], [-392, -96], [-430, -140], P(150, 60), P(118, 50), P(60, 46)] },
  // the boundary fence line runs on north and south of the junction
  { w: 3.0, pts: [[-380, 236], [-379, 640]] },
  { w: 3.0, pts: [[-392, -96], [-398, -420], [-404, -700]] },
  // station: sheds to yards, sheds to the houses, houses to the cottage
  { w: 3.2, pts: [P(10, 46), P(-6, 78), P(-8, 100)] },
  { w: 3.0, pts: [P(60, 46), P(46, 12), P(28, -4), P(-6, -6)] },
  { w: 2.8, pts: [P(46, 12), P(76, 8)] },
  // sheds to the dam, past the dam to the south paddocks
  { w: 3.0, pts: [P(150, 60), P(190, -20), P(232, -110), [-398, -420]] },
];

const segs = [];
for (const t of TRACKS) {
  for (let i = 0; i < t.pts.length - 1; i++) {
    const [ax, az] = t.pts[i];
    const [bx, bz] = t.pts[i + 1];
    segs.push({ a: t.pts[i], b: t.pts[i + 1], w: t.w, x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
  }
}

/**
 * Distance from a point to the nearest track centreline, and that track's width. With `within`,
 * segments further than that are skipped and the answer is `within` when none is nearer.
 */
export function trackDistance(x, z, within = Infinity) {
  let best = within;
  let w = 3;
  for (const s of segs) {
    // bounding box test first: most segments are far away
    const bx0 = s.x0 - x;
    const bx1 = x - s.x1;
    const bz0 = s.z0 - z;
    const bz1 = z - s.z1;
    const ox = Math.max(bx0, bx1, 0);
    const oz = Math.max(bz0, bz1, 0);
    if (ox * ox + oz * oz >= best * best) continue;
    const [ax, az] = s.a;
    const [bx, bz] = s.b;
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    let t = ((x - ax) * dx + (z - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d < best) { best = d; w = s.w; }
  }
  return { d: best, w };
}

/**
 * One ribbon per track, following the drawn ground (`groundY`), merged into one mesh. Vertex
 * colour carries the alpha, so the ruts are solid and the verge and centre strip fade into the grass.
 */
export function buildTracks(groundY) {
  const pos = [];
  const col = [];
  const idx = [];
  // cross-section: offset across the track as a share of the half width, colour, alpha
  // THREE.Color takes sRGB hex and stores linear values, which is what vertex colours want
  const rutC = new THREE.Color(0xd8a68e);
  const midC = new THREE.Color(0xb89a72);
  const edgeC = new THREE.Color(0xc89276);
  const SECTION = [[-1.25, edgeC, 0], [-0.88, rutC, 0.85], [-0.25, rutC, 0.8], [-0.12, midC, 0.35], [0.12, midC, 0.35], [0.25, rutC, 0.8], [0.88, rutC, 0.85], [1.25, edgeC, 0]];
  const NS = SECTION.length;
  for (const t of TRACKS) {
    // walk the polyline at 4 m steps
    const pts = [];
    for (let i = 0; i < t.pts.length - 1; i++) {
      const [ax, az] = t.pts[i];
      const [bx, bz] = t.pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      const [px, pz] = pts[Math.max(0, i - 1)];
      const [qx, qz] = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(qx - px, qz - pz) || 1;
      const nx = -(qz - pz) / len;
      const nz = (qx - px) / len;
      const half = t.w / 2;
      for (let s = 0; s < NS; s++) {
        const [u, c, a] = SECTION[s];
        // ragged verge and a wandering wheel line
        const rag = (vnoise(x / 3 + s, z / 3, 90 + s) - 0.5) * (Math.abs(u) > 1 ? 0.9 : 0.25);
        const off = u * half + rag;
        const vx = x + nx * off;
        const vz = z + nz * off;
        pos.push(vx, groundY(vx, vz) + 0.05, vz);
        const fadeA = a * (0.75 + 0.25 * vnoise(x / 7, z / 7, 95));
        col.push(c.r, c.g, c.b, fadeA);
      }
      if (i < pts.length - 1) {
        const r0 = base + i * NS;
        const r1 = r0 + NS;
        for (let s = 0; s < NS - 1; s++) idx.push(r0 + s, r1 + s, r0 + s + 1, r0 + s + 1, r1 + s, r1 + s + 1);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  const mat = registerMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, depthWrite: false, roughness: 1, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'StationTracks';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}
