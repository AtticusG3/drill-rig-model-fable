/*
 * The far distance: a broken tree line that hides most of the horizon, and the low, worn ranges of
 * the Great Dividing Range to the west and the Drummond Range to the east showing over it in places.
 * Near Alpha the land is gently undulating (about 380 to 420 m), with the Divide about 10 km west and
 * the Drummond Range about 60 km east (sources in docs/country.md), so the ranges are long, low and
 * blue-grey with haze, never domes or mesas. Each is one mesh; the fog fades them.
 */
import * as THREE from 'three';
import { registerMaterial } from '../../materials.js';
import { mulberry32 } from '../terrain.js';
import { fbm } from './noise.js';

/** Ring strip at radius r: height h(angle) above base y. Vertex colours bottom and top. */
function ringStrip(r, segs, height, bottomHex, topHex, yBase, jitterR = 0, seed = 1) {
  const pos = [];
  const col = [];
  const idx = [];
  const cb = new THREE.Color(bottomHex);
  const ct = new THREE.Color(topHex);
  const rnd = mulberry32(seed);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const h = height(a);
    const rr = r + (rnd() - 0.5) * jitterR;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    pos.push(x, yBase, z, x, yBase + Math.max(0.01, h), z);
    col.push(cb.r, cb.g, cb.b, ct.r, ct.g, ct.b);
    if (i < segs) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // light the skyline as if it faced the viewer: normals point to the centre and up a little
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    const x = pos[i * 3];
    const z = pos[i * 3 + 2];
    const l = Math.hypot(x, z);
    n.setXYZ(i, (-x / l) * 0.6, 0.8, (-z / l) * 0.6);
  }
  return g;
}

/**
 * Skyline material: fog applies only in part, so the far line still shows through the haze. The strips
 * stand for land many kilometres off, so the haze never drops below what the site centre sees
 * (SKYLINE_DEPTH), even when the camera flies out towards them.
 */
const SKYLINE_DEPTH = 1100;   // m
function skylineMaterial(fogShare, key) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
  float fogFactor = smoothstep(fogNear, fogFar, max(vFogDepth, ${SKYLINE_DEPTH.toFixed(1)})) * ${fogShare.toFixed(2)};
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`);
  };
  m.customProgramCacheKey = () => key;
  return registerMaterial(m);
}

export function buildHorizon() {
  const meshes = [];
  const rangeMat = skylineMaterial(0.92, 'country-skyline-ranges');
  const farTreeMat = skylineMaterial(0.86, 'country-skyline-trees');
  const nearTreeMat = skylineMaterial(0.76, 'country-skyline-trees-near');

  // Ranges: low and long. West (the Divide) is nearer and a little higher; east is a faint line.
  // Angle 0 is +x (east), so west is about pi. Heights in metres at 1150 m read as about 0.5 to 1.5
  // degrees, which matches worn ranges tens of kilometres off.
  const range = (a) => {
    const west = Math.exp(-(((a - Math.PI + 0.15) / 0.75) ** 2));
    const east = Math.exp(-((Math.atan2(Math.sin(a + 0.2), Math.cos(a + 0.2)) / 0.5) ** 2));
    const ridge = fbm(Math.cos(a) * 40, Math.sin(a) * 40, 6, 401, 4);
    const fine = fbm(Math.cos(a) * 160, Math.sin(a) * 160, 5, 402, 2);
    return (west * 26 + east * 14) * (0.25 + ridge * 1.25) + fine * 6 * (west + east);
  };
  const ranges = new THREE.Mesh(ringStrip(1170, 720, range, 0x7d7c82, 0x6f7786, -4, 0, 3), rangeMat);
  ranges.name = 'HorizonRanges';
  meshes.push(ranges);

  // Broken tree line: crowns of uneven height with gaps where the paddocks open to the sky.
  const crowns = (a) => {
    const gaps = fbm(Math.cos(a) * 18, Math.sin(a) * 18, 4, 411, 3);
    const open = THREE.MathUtils.smoothstep(gaps, 0.42, 0.56);
    const big = fbm(Math.cos(a) * 90, Math.sin(a) * 90, 3, 412, 3);
    const leaf = fbm(Math.cos(a) * 900, Math.sin(a) * 900, 3, 413, 2);
    // a low continuous scrub line under the gaps, so the ground's far edge never shows against the haze
    return 3.5 + open * (4 + big * 10 + (leaf - 0.5) * 8);
  };
  const trees = new THREE.Mesh(ringStrip(1100, 2400, crowns, 0x58603f, 0x6c7448, -3, 20, 4), farTreeMat);
  trees.name = 'HorizonTreeLine';
  meshes.push(trees);
  // a nearer, sparser line to break the edge and give depth
  const near = (a) => {
    const g = fbm(Math.cos(a) * 30, Math.sin(a) * 30, 3, 421, 3);
    const on = THREE.MathUtils.smoothstep(g, 0.5, 0.58);
    return on * (6 + 10 * fbm(Math.cos(a) * 600, Math.sin(a) * 600, 4, 422, 2));
  };
  const trees2 = new THREE.Mesh(ringStrip(1000, 2600, near, 0x4c5636, 0x646d42, -3, 30, 5), nearTreeMat);
  trees2.name = 'HorizonTreeLineNear';
  meshes.push(trees2);

  for (const m of meshes) { m.castShadow = false; m.receiveShadow = false; }
  return meshes;
}
