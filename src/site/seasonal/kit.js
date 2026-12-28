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

/** A tube along `points` ([x, y, z] each), for wire, rope, stems and handles. */
export function tube(points, radius, material, { closed = false, sides = 6, steps = points.length * 6 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return mesh(new THREE.TubeGeometry(curve, steps, radius, sides, closed), material);
}

/**
 * A thin sheet seen from both sides, for petals, leaves and cloth. `shape(u, v)` gives [x, y, z] for u
 * and v from 0 to 1; the front faces the side where u runs right as v runs up.
 */
export function sheet(shape, nu = 6, nv = 6) {
  const pos = [];
  const uv = [];
  const idx = [];
  const count = (nu + 1) * (nv + 1);
  for (const back of [0, 1]) {
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      pos.push(...shape(i / nu, j / nv));
      uv.push(i / nu, j / nv);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = back * count + j * (nu + 1) + i;
      const [b, c, d] = [a + 1, a + nu + 1, a + nu + 2];
      if (back) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A petal growing along +Y from the origin, facing +Z and cupped toward it. `ruffle` waves the tip. */
export const petal = (length, width, cup = 0.2, ruffle = 0, nu = 6, nv = 5) => sheet((u, v) => {
  const s = u * 2 - 1;
  const half = (width / 2) * Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.8)) ** 0.7;
  const tip = v * length * (1 - 0.16 * s * s * v);
  return [s * half, tip, cup * length * (v * v * 0.7 + s * s * 0.35 * v) + ruffle * length * Math.sin(s * 7) * v * v];
}, nu, nv);

/** A flat printed or painted face, `w` by `h` m, drawn in code. `draw(ctx, width, height)` works in pixels. */
export function face(key, w, h, draw, { px = 512, roughness = 0.75 } = {}) {
  const material = once(`face|${key}`, () => {
    const c = document.createElement('canvas');
    c.width = px;
    c.height = Math.round((px * h) / w);
    draw(c.getContext('2d'), c.width, c.height);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map, roughness });
  });
  const m = mesh(new THREE.PlaneGeometry(w, h), material);
  m.castShadow = false;
  return m;
}

const CARD = 0.001;                  // m, thickness of printed card
const PROUD = 0.0005;                // m, printing in front of the card it is on

/**
 * A printed card: `face` on a sheet of plain card in `colour`, so it shows from behind with nothing
 * written there. The origin is the middle of the printed side. Add it before `bake`, which takes the
 * plain sheet into the group's paint, and the card costs one draw call.
 */
export function card(key, w, h, colour, draw, options) {
  const g = new THREE.Group();
  g.add(face(key, w, h, draw, options), mesh(new THREE.BoxGeometry(w, h, CARD), paint(colour, 0.8), 0, 0, -PROUD - CARD / 2));
  return g;
}

/**
 * A card folded into a tent, printed on the front and plain on the back and inside. Each half is `w` by
 * `h` m and leans `lean` rad from upright. The origin is on the surface it stands on, under the fold.
 * Add it before `bake`, as for `card`.
 */
export function tentCard(key, w, h, lean, colour, draw) {
  const g = new THREE.Group();
  const foot = h * Math.sin(lean);
  const top = h * Math.cos(lean);
  // the fold seen from its end, in one piece: up the outside and down the inside
  const s = new THREE.Shape();
  s.moveTo(-foot, 0);
  s.lineTo(0, top);
  s.lineTo(foot, 0);
  s.lineTo(foot - CARD / Math.cos(lean), 0);
  s.lineTo(0, top - CARD / Math.sin(lean));
  s.lineTo(-foot + CARD / Math.cos(lean), 0);
  s.closePath();
  const sheet = mesh(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }), paint(colour, 0.8), -w / 2);
  sheet.rotation.y = Math.PI / 2;
  const front = face(key, w, h, draw);
  front.position.set(0, top / 2 + PROUD * Math.sin(lean), foot / 2 + PROUD * Math.cos(lean));
  front.rotation.x = -lean;
  g.add(sheet, front);
  return g;
}

/** Centred lines of text for `face`. Each row is [text, height as a share of the face, size likewise, colour, weight].
 * A line wider than 90% of the face gets squeezed. Leave a few per cent spare: fonts differ between machines. */
export function print(x, width, height, background, rows) {
  x.fillStyle = background;
  x.fillRect(0, 0, width, height);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (const [text, y, size, colour = '#1c2226', weight = 600] of rows) {
    x.font = `${weight} ${Math.round(size * height)}px "Segoe UI", Arial, sans-serif`;
    x.fillStyle = colour;
    x.fillText(text, width / 2, y * height, width * 0.9);
  }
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
