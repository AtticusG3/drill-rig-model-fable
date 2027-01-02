import * as THREE from 'three';
import { LAYOUT as L } from '../layout.js';

/**
 * Soft rounded-rectangle contact shadow DataTexture (64x64 RGBA).
 * Uses a DataTexture rather than a CanvasTexture so S4-09's canvas texture count stays unchanged.
 */
function makeContactCardTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      // Rounded-box SDF in UV space: solid dark core under the footprint, smooth fade to 0 at the edges
      const dx = Math.max(Math.abs(u) - 0.58, 0);
      const dz = Math.max(Math.abs(v) - 0.58, 0);
      const d = Math.hypot(dx, dz);
      const alpha = 1 - smooth(0.0, 0.42, d);
      const k = (y * size + x) * 4;
      data[k] = 10;
      data[k + 1] = 9;
      data[k + 2] = 8;
      data[k + 3] = Math.round(255 * alpha);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = 'finish:floorContactCard';
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight baked dark contact cards under elevated drill-floor equipment and skids
 * (Spec 0002 V4 on touch/phone devices where screen-space AO is omitted).
 * Built as a single merged BufferGeometry (1 draw call, 16 kB DataTexture).
 */
export function buildFloorContactCards() {
  const [cabX, , cabZ] = L.cabinPos;
  const [dwX, , dwZ] = L.drawworksPos;
  const xs = L.setbackXs.map(Math.abs);
  const zs = L.setbackZs;
  const sbX = (Math.min(...xs) - 0.2 + Math.max(...xs) + 0.2) / 2;
  const sbW = Math.max(...xs) - Math.min(...xs) + 0.4;
  const sbZ = (Math.min(...zs) - 0.25 + Math.max(...zs) + 0.25) / 2;
  const sbD = Math.max(...zs) - Math.min(...zs) + 0.5;
  const rnX = (L.roughneckParkX + 0.9 + L.roughneckWorkX - 0.6) / 2;
  const rnW = L.roughneckParkX + 0.9 - (L.roughneckWorkX - 0.6);

  // [cx, cz, width, depth, margin] for each static skid / box standing on the 8 m drill floor
  const footprints = [
    [cabX, cabZ, 3.0, 3.0, 0.55],                          // Driller's cabin
    [dwX, dwZ, 3.4, 2.4, 0.55],                            // Drawworks skid
    [5.0, -5.2, 2.2, 1.0, 0.35],                           // Rear equipment box (rust)
    [6.6, 4.9, 1.6, 0.8, 0.35],                            // Front-right tool box (red)
    [3.2, 5.2, 1.0, 1.0, 0.3],                             // Front tool box (blue)
    [6.5, 0.95, 0.9, 0.9, 0.3],                            // Deadline anchor
    [-sbX, sbZ, sbW, sbD, 0.3],                            // Setback drip pan (-X)
    [sbX, sbZ, sbW, sbD, 0.3],                             // Setback drip pan (+X)
    [rnX, 0, rnW, 0.82, 0.28],                             // Iron roughneck track
    [-L.mastBaseHalfX, -L.mastHalfZ, 0.6, 0.6, 0.32],      // Mast leg boots (4 corners)
    [L.mastBaseHalfX, -L.mastHalfZ, 0.6, 0.6, 0.32],
    [-L.mastBaseHalfX, L.mastHalfZ, 0.6, 0.6, 0.32],
    [L.mastBaseHalfX, L.mastHalfZ, 0.6, 0.6, 0.32],
  ];

  const y = L.floorY + 0.008;
  const count = footprints.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const indices = new Uint16Array(count * 6);

  for (let i = 0; i < count; i++) {
    const [cx, cz, w, d, margin] = footprints[i];
    const hx = w / 2 + margin;
    const hz = d / 2 + margin;
    const v = i * 4;
    const p = v * 3;
    positions.set([
      cx - hx, y, cz - hz,
      cx + hx, y, cz - hz,
      cx + hx, y, cz + hz,
      cx - hx, y, cz + hz,
    ], p);
    normals.set([
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
    ], p);
    uvs.set([
      0, 0,
      1, 0,
      1, 1,
      0, 1,
    ], v * 2);
    indices.set([v, v + 3, v + 2, v, v + 2, v + 1], i * 6);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));

  const tex = makeContactCardTexture(64);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'FloorContactCards';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return mesh;
}
