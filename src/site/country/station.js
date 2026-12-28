/*
 * Fictional cattle station in the distance, after the general pattern of a central Queensland
 * homestead: long low grey sheds with open bays at the hub, steel yards beside them, the house and
 * cottage among shade trees and lawn, a round corrugated tank on a stand, a big muddy tan dam well
 * away from the houses, dark two-rail timber fencing at the house paddock and along the tracks.
 * Everything is far from the camera, so parts are plain boxes and cylinders merged into a few
 * meshes. Not a copy of any real property.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { registerMaterial } from '../../materials.js';
import { terrainHeight } from '../terrain.js';
import { STATION, DAM, stationPoint } from './layout.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();

/** Collects coloured boxes and cylinders in world space, then merges them into one mesh. */
class Kit {
  constructor() { this.parts = []; }
  _push(g, hex, x, y, z, rotY, sx = 1, sy = 1, sz = 1, rotX = 0, rotZ = 0) {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const ng = g.index ? g.toNonIndexed() : g;
    _q.setFromEuler(_e.set(rotX, rotY, rotZ, 'YXZ'));
    ng.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
    const c = new THREE.Color(hex);
    const n = ng.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(ng);
  }
  box(hex, x, y, z, w, h, d, rotY = 0, rotX = 0, rotZ = 0) { this._push(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rotY, 1, 1, 1, rotX, rotZ); }
  cyl(hex, x, y, z, r, h, seg = 12, open = false) { this._push(new THREE.CylinderGeometry(r, r, h, seg, 1, open), hex, x, y, z, 0); }
  /** Gable roof as two sloping slabs over a w by d footprint, ridge along d, eaves at y. */
  gable(hex, x, y, z, w, d, rise, rotY) {
    const half = w / 2;
    const len = Math.hypot(half, rise);
    const ang = Math.atan2(rise, half);
    for (const s of [-1, 1]) {
      const ox = (s * half) / 2;
      const c = Math.cos(rotY);
      const sn = Math.sin(rotY);
      this._push(new THREE.BoxGeometry(len + 0.3, 0.08, d + 0.4), hex, x + ox * c, y + rise / 2, z - ox * sn, rotY, 1, 1, 1, 0, -s * ang);
    }
  }
  build(material, name) {
    const g = mergeGeometries(this.parts, false);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Station-local (e, n) to world, with the ground height. */
function at(e, n) {
  const p = stationPoint(e, n);
  return { x: p.x, z: p.z, y: terrainHeight(p.x, p.z) };
}

/** Building on the station grid: walls, gable roof, open bays drawn as dark openings. */
function shed(kit, e, n, w, d, wallH, { wall = 0xb9bec2, roof = 0xc8ccce, bays = 0, rise = 1.0 } = {}) {
  const p = at(e, n);
  const r = STATION.rot;
  kit.box(wall, p.x, p.y + wallH / 2, p.z, w, wallH, d, -r);
  kit.gable(roof, p.x, p.y + wallH, p.z, w, d, rise, -r);
  // open bays along one long side: dark recesses with posts between
  if (bays) {
    const c = Math.cos(-r);
    const s = Math.sin(-r);
    const side = w / 2 + 0.03;
    for (let i = 0; i < bays; i++) {
      const u = -d / 2 + (d / bays) * (i + 0.5);
      // local (side, u) -> world with the same turn as the building
      const lx = side;
      const lz = u;
      const wx = p.x + lx * c + lz * s;
      const wz = p.z - lx * s + lz * c;
      kit.box(0x2a2724, wx, p.y + wallH * 0.45, wz, 0.08, wallH * 0.85, d / bays - 0.5, -r);
    }
  }
}

/** Steel yard panels: rust-red rails around a rectangle on the station grid. */
function yard(kit, e0, n0, e1, n1, hex = 0x8a3f2a) {
  const pts = [[e0, n0], [e1, n0], [e1, n1], [e0, n1], [e0, n0]];
  for (let i = 0; i < 4; i++) {
    const [ae, an] = pts[i];
    const [be, bn] = pts[i + 1];
    const len = Math.hypot(be - ae, bn - an);
    const nseg = Math.max(1, Math.round(len / 2.5));
    for (let k = 0; k <= nseg; k++) {
      const p = at(ae + ((be - ae) * k) / nseg, an + ((bn - an) * k) / nseg);
      kit.box(hex, p.x, p.y + 0.9, p.z, 0.08, 1.8, 0.08);
    }
    const mid = at((ae + be) / 2, (an + bn) / 2);
    const ang = Math.atan2(bn - an, be - ae);
    for (const y of [0.55, 1.05, 1.55]) {
      kit.box(hex, mid.x, mid.y + y, mid.z, len, 0.06, 0.06, -(ang + STATION.rot));
    }
  }
}

/** Dark two-rail timber fence along world points [x, z]. Posts every `gap` m. */
function timberFence(kit, pts, gap = 3.2, hex = 0x3b3029) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / gap));
    const ang = Math.atan2(bz - az, bx - ax);
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const z = az + ((bz - az) * k) / n;
      kit.box(hex, x, terrainHeight(x, z) + 0.6, z, 0.16, 1.2, 0.16);
    }
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * (k + 0.5)) / n;
      const z = az + ((bz - az) * (k + 0.5)) / n;
      const y = terrainHeight(x, z);
      for (const h of [0.55, 1.0]) kit.box(hex, x, y + h, z, len / n + 0.1, 0.12, 0.07, -ang);
    }
  }
}

/** Plain wire fence: steel star posts with a timber strainer now and then. Thin, so it shows only near. */
function wireFence(kit, pts, gap = 8) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / gap));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const z = az + ((bz - az) * k) / n;
      const strainer = k % 25 === 0;
      kit.box(strainer ? 0x4a3d32 : 0x3a3a38, x, terrainHeight(x, z) + 0.55, z, strainer ? 0.16 : 0.05, 1.1, strainer ? 0.16 : 0.05);
    }
  }
}

export function buildStation() {
  const kit = new Kit();

  /* ---- working sheds at the hub ---- */
  shed(kit, 10, 44, 14, 32, 4.2, { bays: 6, rise: 1.1 });          // long machinery shed, open bays to the east
  shed(kit, 40, 30, 10, 15, 3.6, { rise: 0.9 });                    // smaller workshop
  shed(kit, -24, 52, 7, 9, 3.0, { wall: 0xa6aaa8, roof: 0x9fa4a6, rise: 0.6 });   // hay and feed shed
  /* ---- yards close by: holding pens, a laneway and a loading race ---- */
  yard(kit, -30, 82, 6, 116);
  yard(kit, 6, 82, 34, 104);
  yard(kit, 6, 104, 34, 122);
  yard(kit, -42, 92, -30, 110);
  {
    const a = at(34, 92);
    kit.box(0x8a3f2a, a.x, a.y + 0.9, a.z, 1.2, 1.8, 7, -STATION.rot + Math.PI / 2);   // loading race
  }
  /* ---- the house: verandah all round, dark hipped roof, set in lawn ---- */
  {
    const p = at(-4, -20);
    const r = -STATION.rot;
    kit.box(0xe9e4da, p.x, p.y + 1.7, p.z, 16, 3.0, 11, r);
    kit.box(0x3d4043, p.x, p.y + 3.7, p.z, 20, 0.25, 15, r);           // verandah roof edge
    kit.gable(0x44484b, p.x, p.y + 3.8, p.z, 16, 11, 2.0, r);
    kit.box(0xdedbd2, p.x, p.y + 0.35, p.z, 20, 0.7, 15, r);           // raised floor and verandah deck
  }
  /* ---- the older house, among dense trees, and the cottage ---- */
  {
    const p = at(64, -10);
    kit.box(0xd9d2c4, p.x, p.y + 1.6, p.z, 12, 2.8, 9, -STATION.rot);
    kit.gable(0xc9ccca, p.x, p.y + 3.0, p.z, 12, 9, 1.6, -STATION.rot);
    const q = at(82, -24);
    kit.box(0xe5e0d6, q.x, q.y + 1.4, q.z, 8, 2.6, 6, -STATION.rot);
    kit.gable(0xb8bcbd, q.x, q.y + 2.7, q.z, 8, 6, 1.2, -STATION.rot);
  }
  /* ---- round corrugated tank on a timber stand beside the house, and a rainwater tank ---- */
  {
    const p = at(-4, -42);
    for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]]) kit.box(0x5a4a3c, p.x + dx, p.y + 1.6, p.z + dz, 0.25, 3.2, 0.25);
    kit.box(0x5a4a3c, p.x, p.y + 3.25, p.z, 4.0, 0.2, 4.0);
    kit.cyl(0xb4b9bb, p.x, p.y + 4.6, p.z, 2.3, 2.5, 18);
    kit.cyl(0x9fa5a8, p.x, p.y + 5.9, p.z, 2.35, 0.12, 18);
    const t = at(18, 36);
    kit.cyl(0xa9aeb0, t.x, t.y + 1.3, t.z, 3.6, 2.6, 20);                // big ground tank at the sheds
  }
  /* ---- ute and a tractor parked at the shed ---- */
  {
    const u = at(26, 52);
    kit.box(0xf1f1ee, u.x, u.y + 0.85, u.z, 1.9, 1.0, 5.0, -STATION.rot);
    kit.box(0xf1f1ee, u.x, u.y + 1.55, u.z + 0.6, 1.8, 0.7, 2.0, -STATION.rot);
    const t = at(-2, 30);
    kit.box(0x2f6a3a, t.x, t.y + 1.2, t.z, 2.2, 1.6, 3.6, -STATION.rot);
  }
  /* ---- house paddock fence: dark two-rail timber ---- */
  const hp = [[-40, -48], [36, -48], [36, 10], [-40, 10], [-40, -48]].map(([e, n]) => { const p = stationPoint(e, n); return [p.x, p.z]; });
  timberFence(kit, hp);
  // timber fence along the entrance track to the station
  const entry = [[60, 46], [118, 50], [150, 60]].map(([e, n]) => { const p = stationPoint(e, n + 4); return [p.x, p.z]; });
  timberFence(kit, entry, 3.6);

  /* ---- boundary and paddock fences with star pickets, along the tracks ---- */
  wireFence(kit, [[-372, 251], [-60, 252], [36, 251]]);
  wireFence(kit, [[-375, 640], [-375, 236], [-376, -40], [-387, -96], [-393, -420], [-399, -700]]);

  const mat = registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.1 }));
  const buildings = kit.build(mat, 'Station');

  return [buildings, buildDam()];
}

/**
 * The dam: a dug, near-square pit with a spoil bank pushed up on the east and north sides, as one
 * mesh draped on the ground. It is lit like the ground and coloured per vertex: muddy tan water in
 * the middle, a dark wet rim, then the pale spoil.
 */
function buildDam() {
  const N = 44;
  const ext = 1.75;                       // how far past the water the mesh reaches, as a share of the half size
  const pos = [];
  const col = [];
  const idx = [];
  const wetness = [];
  const water = new THREE.Color(0xa08668);
  const wet = new THREE.Color(0x7a5e46);
  const spoil = new THREE.Color(0xc99a74);
  const soil = new THREE.Color(0xb35a35);
  const c = new THREE.Color();
  const cr = Math.cos(DAM.rot);
  const sr = Math.sin(DAM.rot);
  // rises from 0 at e0 to 1 at e1 (e0 < e1)
  const ss = (e0, e1, v) => THREE.MathUtils.smoothstep(v, e0, e1);
  const fall = (e0, e1, v) => 1 - ss(e0, e1, v);
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const u = ((i / N) * 2 - 1) * ext;
      const v = ((j / N) * 2 - 1) * ext;
      const e = u * DAM.hx;
      const n = v * DAM.hz;
      const x = DAM.x + e * cr - n * sr;
      const z = DAM.z + e * sr + n * cr;
      // square-ish distance from the water edge, rounded corners
      const q = Math.pow(Math.pow(Math.abs(u), 4) + Math.pow(Math.abs(v), 4), 0.25);
      const inside = q < 1;
      const bankE = Math.max(0, 1 - Math.abs(u - 1.28) / 0.3) * fall(1.1, 1.5, Math.abs(v)) * (u > 0 ? 1 : 0);
      const bankN = Math.max(0, 1 - Math.abs(v - 1.3) / 0.3) * fall(1.1, 1.5, Math.abs(u)) * (v > 0 ? 1 : 0);
      const bank = Math.max(bankE, bankN);
      const ground = terrainHeight(x, z);
      const lip = 0.25 * ss(0.85, 1.0, q) * fall(1.0, 1.25, q);
      const y = inside ? ground + 0.08 : ground + 0.04 + lip + 2.4 * bank * bank * (3 - 2 * bank);
      pos.push(x, y, z);
      if (inside) c.copy(water).lerp(wet, ss(0.8, 1.0, q));
      else {
        c.copy(wet).lerp(spoil, ss(1.0, 1.1, q));
        // the far fringe fades into the soil colour, under the transparent edge
        c.lerp(soil, ss(1.35, 1.7, q) * (1 - bank));
      }
      // alpha fades to nothing at the outer fringe, so the mesh has no hard edge on the ground
      const a = bank > 0.05 ? 1 : 1 - ss(1.45, 1.72, q);
      col.push(c.r, c.g, c.b, inside ? 1 : a);
      wetness.push(inside ? 1 - ss(0.85, 1.0, q) : 0);
      if (i < N && j < N) {
        const k = j * (N + 1) + i;
        idx.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = registerMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  // the water is smooth and catches the sky; the banks stay matte
  const wetAttr = new Float32Array(pos.length / 3);
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wet;\nvarying float vWet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = wet;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWet;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, vWet);');
  };
  mat.customProgramCacheKey = () => 'country-dam-1';
  for (let i = 0; i < wetAttr.length; i++) wetAttr[i] = wetness[i];
  g.setAttribute('wet', new THREE.BufferAttribute(wetAttr, 1));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'StationDam';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

// The station's planted and remnant trees are scattered by plants.js from STATION_TREES.
/** Where the station's planted and remnant trees stand: [e, n, spread, count] on the station grid. */
export const STATION_TREES = [
  [-62, 40, 22, 18],    // windbreak west of the sheds
  [64, -10, 16, 14],    // dense ring round the older house
  [-4, -20, 30, 10],    // shade trees in the house lawn
  [82, -24, 10, 5],     // round the cottage
  [20, 100, 40, 5],     // a few paddock trees at the yards
];

