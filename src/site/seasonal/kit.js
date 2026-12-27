import * as THREE from 'three';
import { registerMaterial } from '../../materials.js';
import { mergeStatic } from '../../merge.js';

/*
 * Shared helpers for the day modules. Materials are made on first use and kept, so an ordinary day
 * makes none and a day that starts twice does not add to the wireframe registry twice.
 *
 * Never add a light in a day module: a new light makes three.js rebuild every shader on the site.
 */
const cache = new Map();

/** A material made once by `make` and reused under `key`. */
export function once(key, make) {
  if (!cache.has(key)) cache.set(key, registerMaterial(make()));
  return cache.get(key);
}

/** Plain painted finish. All plain finishes in one group merge into a single draw call. */
export const paint = (color, roughness = 0.7, metalness = 0) => once(`paint|${color}|${roughness}|${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness }));

/** A mesh placed at x, y, z that casts and takes shadow. */
export function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Bake the still parts of `group` into one mesh per finish. `keep` lists the parts that move. */
export function bake(group, keep = []) {
  mergeStatic(group, { keep });
  return group;
}

/** Take `group` out of the scene and free its geometry. */
export function discard(group) {
  group.removeFromParent();
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
}

/**
 * Smooth skin over a row of rounded cross-sections, for bodies that a box cannot fake. Each ring is
 * { z, y, w, h, p }: station along z, centre height, half width, half height, and corner squareness
 * (2 is an ellipse, 5 is nearly a box). Rings run from low z to high z and both ends are closed.
 */
export function loft(rings, segments = 24) {
  const pos = [];
  const idx = [];
  const row = segments + 1;
  for (const { z, y, w, h, p = 2 } of rings) {
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.push(w * Math.sign(c) * Math.abs(c) ** (2 / p), y + h * Math.sign(s) * Math.abs(s) ** (2 / p), z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * row + j;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  for (const [i, flip] of [[0, true], [rings.length - 1, false]]) {
    const centre = pos.length / 3;
    pos.push(0, rings[i].y, rings[i].z);
    for (let j = 0; j < segments; j++) idx.push(centre, i * row + j + (flip ? 1 : 0), i * row + j + (flip ? 0 : 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
