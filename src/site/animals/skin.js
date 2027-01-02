import * as THREE from 'three';
import { registerMaterial } from '../../materials.js';

/*
 * Instanced rigid skinning for the wildlife.
 *
 * Every animal of a kind shares one geometry. Each vertex belongs to one bone (aBone), carries six
 * coat masks (aMask, aMask2) and an optional fixed paint colour (aPaint, used where its alpha is 1:
 * hooves, eyes, horns, beaks). Per animal, the bone matrices and seven coat colours sit
 * in one row of a float texture, and the vertex shader reads them by gl_InstanceID. A whole herd is
 * then one draw call, and the shadow pass uses a matching depth material.
 *
 * A geometry may also carry aBlend [second bone, weight]: those vertices follow a mix of the two
 * bones, so a body that bends at a joint keeps one smooth outline. Kinds without it are drawn as
 * before, with their own shader.
 *
 * Each kind has a near and a far geometry with the same skeleton. Animals beyond `nearDistance` from
 * the last camera that drew the scene use the far one. Rows are written in near-then-far order, and
 * the far mesh starts reading at the near count.
 *
 * Bones and colours are only written when the renderer is about to draw a kind (onBeforeShadow or
 * onBeforeRender), so checks that run the site in Node without rendering pay nothing for them.
 */

/* ---------------- shared view state ---------------- */

/** Where the last camera that rendered the scene was. Animals choose near or far from this. */
export const VIEW = { camera: new THREE.Vector3(72, 46, 84), frame: 0 };
export function noteCamera(camera) {
  VIEW.camera.setFromMatrixPosition(camera.matrixWorld);
}

/* ---------------- geometry building ---------------- */

const _v = new THREE.Vector3();

/**
 * Smooth tube through rings, capped at both ends. Each ring: c centre [x, y, z], rx half width
 * (rxd on the lower side, if different), ry half height on the `up` side of the centre line, ryd on
 * the other side, n superellipse power (2 is an ellipse, larger is boxier). Cross-sections are
 * square to the path. `up` must not run along the path: use [0, 0, 1] for a leg, where `ry` is then
 * the front.
 */
export function loft(rings, seg = 12, { up = [0, 1, 0], capStart = true, capEnd = true } = {}) {
  const N = rings.length;
  const pos = [];
  const idx = [];
  const cs = rings.map((r) => new THREE.Vector3(...r.c));
  const t = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), ref = new THREE.Vector3(...up).normalize();
  for (let i = 0; i < N; i++) {
    t.subVectors(cs[Math.min(N - 1, i + 1)], cs[Math.max(0, i - 1)]).normalize();
    w.copy(ref).addScaledVector(t, -ref.dot(t)).normalize();
    u.crossVectors(w, t).normalize();
    const r = rings[i];
    const n = r.n ?? 2.2;
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ex = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n);
      const ey = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
      const ry = sa >= 0 ? (r.ry ?? r.rx) : (r.ryd ?? r.ry ?? r.rx);
      const rx = sa >= 0 ? r.rx : (r.rxd ?? r.rx);
      _v.copy(cs[i]).addScaledVector(u, ex * rx).addScaledVector(w, ey * ry);
      pos.push(_v.x, _v.y, _v.z);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const a = i * seg + k, b = i * seg + ((k + 1) % seg), c = (i + 1) * seg + k, d = (i + 1) * seg + ((k + 1) % seg);
      idx.push(a, b, c, b, d, c);
    }
  }
  // caps: a centre point pushed a little past each end ring
  for (const [ring, dir, on] of [[0, -1, capStart], [N - 1, 1, capEnd]]) {
    if (!on) continue;
    const other = cs[Math.max(0, Math.min(N - 1, ring - dir))];
    const r = rings[ring];
    const tip = cs[ring].clone().addScaledVector(_v.subVectors(cs[ring], other).normalize(), (r.cap ?? 0.4) * Math.min(r.rx, r.ry ?? r.rx));
    const ci = pos.length / 3;
    pos.push(tip.x, tip.y, tip.z);
    for (let k = 0; k < seg; k++) {
      const a = ring * seg + k, b = ring * seg + ((k + 1) % seg);
      if (dir < 0) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  }
  return finish(pos, idx);
}

function finish(pos, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  orientOutward(g);
  g.computeVertexNormals();
  return g;
}

/** Flip the winding if the signed volume is negative, so normals face out. */
function orientOutward(g) {
  const p = g.attributes.position.array, ix = g.index.array;
  let vol = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    vol += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  if (vol < 0) for (let i = 0; i < ix.length; i += 3) { const s = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = s; }
}

/** Ellipsoid at c with radii r, optionally reshaped point by point by `shape(v)` (unit sphere in, metres out). */
export function blob(c, r, ws = 10, hs = 7, shape = null) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  const pos = [];
  const map = new Map();
  const remap = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let j = map.get(key);
    if (j === undefined) {
      j = pos.length / 3;
      map.set(key, j);
      _v.set(p.getX(i), p.getY(i), p.getZ(i));
      const unit = _v.clone();
      _v.set(unit.x * r[0], unit.y * r[1], unit.z * r[2]);
      if (shape) shape(_v, unit);
      pos.push(_v.x + c[0], _v.y + c[1], _v.z + c[2]);
    }
    remap.push(j);
  }
  const idx = [];
  const src = g.index.array;
  for (let i = 0; i < src.length; i += 3) {
    const a = remap[src[i]], b = remap[src[i + 1]], d = remap[src[i + 2]];
    if (a !== b && b !== d && a !== d) idx.push(a, b, d);
  }
  g.dispose();
  return finish(pos, idx);
}

/**
 * Flat, slightly thick blade (an ear, a wing, a tail fan). `outline` is a list of [u, v] points
 * around a shape that is star-shaped from its first point's opposite side (convex is safest);
 * `toWorld(u, v, n)` maps it into place, n being the offset through the blade.
 */
export function blade(outline, thick, toWorld, bulge = 0.9) {
  const n = outline.length;
  const pos = [];
  const idx = [];
  for (const side of [1, -1]) for (const [a, b] of outline) { const q = toWorld(a, b, side * thick * 0.5); pos.push(q[0], q[1], q[2]); }
  const cx = outline.reduce((s, q) => s + q[0], 0) / n, cy = outline.reduce((s, q) => s + q[1], 0) / n;
  for (const side of [1, -1]) { const q = toWorld(cx, cy, side * thick * bulge); pos.push(q[0], q[1], q[2]); }
  const c0 = 2 * n, c1 = 2 * n + 1;
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    idx.push(c0, k, k1);
    idx.push(c1, n + k1, n + k);
    idx.push(k, n + k, k1, k1, n + k, n + k1);
  }
  return finish(pos, idx);
}

/**
 * Collects parts into one skinned geometry. `paint(x, y, z)` returns [m1, m2, m3, m4, colour, fixed,
 * m5, m6]: the strengths of coat colours 1 to 4 over the base, a fixed colour and how much of it to
 * use, then the strengths of coat colours 5 and 6.
 */
export class PartSet {
  constructor() {
    this.pos = []; this.nrm = []; this.bone = []; this.mask = []; this.mask2 = []; this.paint = []; this.idx = []; this.blend = []; this.blended = false;
  }
  /**
   * `blend(i, x, y, z)`, if given, returns [second bone, weight] for vertex i of `geom`, or
   * [second bone, weight, first bone] to bind that vertex to another first bone than `bone`.
   */
  add(geom, bone, paint = null, blend = null) {
    const p = geom.attributes.position, n = geom.attributes.normal;
    const base = this.pos.length / 3;
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      this.pos.push(x, y, z);
      this.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      const w = blend ? blend(i, x, y, z) : null;
      const b0 = w && w[2] !== undefined ? w[2] : bone;
      this.bone.push(b0);
      if (w && w[1] > 0) { this.blend.push(w[0], w[1]); this.blended = true; } else this.blend.push(b0, 0);
      const q = paint ? paint(x, y, z) : null;
      this.mask.push(q ? q[0] || 0 : 0, q ? q[1] || 0 : 0, q ? q[2] || 0 : 0, q ? q[3] || 0 : 0);
      this.mask2.push(q && q[6] ? q[6] : 0, q && q[7] ? q[7] : 0);
      if (q && q[5]) { c.set(q[4]); this.paint.push(c.r, c.g, c.b, q[5]); } else this.paint.push(0, 0, 0, 0);
    }
    for (const i of geom.index.array) this.idx.push(base + i);
    geom.dispose();
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aBone', new THREE.Float32BufferAttribute(this.bone, 1));
    g.setAttribute('aMask', new THREE.Float32BufferAttribute(this.mask, 4));
    g.setAttribute('aMask2', new THREE.Float32BufferAttribute(this.mask2, 2));
    g.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 4));
    if (this.blended) g.setAttribute('aBlend', new THREE.Float32BufferAttribute(this.blend, 2));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/* ---------------- skeleton ---------------- */

/** Bones: [{ name, parent, pivot: [x, y, z] }] in bind pose, parents before children. */
export class Skeleton {
  constructor(bones) {
    this.bones = bones;
    this.index = Object.fromEntries(bones.map((b, i) => [b.name, i]));
    this.parent = bones.map((b) => (b.parent == null ? -1 : this.index[b.parent]));
    this.n = bones.length;
  }
  /** Fresh pose: per bone rotation (Euler XYZ), offset and scale, in the parent's frame. */
  pose() {
    const p = this.bones.map(() => ({ rx: 0, ry: 0, rz: 0, ox: 0, oy: 0, oz: 0, sx: 1, sy: 1, sz: 1 }));
    for (const [i, b] of this.bones.entries()) p[b.name] = p[i];
    return p;
  }
}

/** Put every bone of a pose back to rest. */
export function resetPose(pose) {
  for (const q of pose) { q.rx = q.ry = q.rz = q.ox = q.oy = q.oz = 0; q.sx = q.sy = q.sz = 1; }
}

/* ---------------- one instanced kind ---------------- */

const _world = [];
const _l = new THREE.Matrix4(), _t = new THREE.Matrix4(), _f = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _box = new THREE.Box3();

export class SkinnedKind {
  /**
   * @param {object} o
   * @param {string} o.name
   * @param {Skeleton} o.skeleton
   * @param {THREE.BufferGeometry} o.near   close-up geometry (from PartSet.build)
   * @param {THREE.BufferGeometry} [o.far]  simpler geometry for far animals
   * @param {number} o.rows                 most animals of this kind
   * @param {number} [o.nearDistance]       metres from the camera where the far version takes over
   * @param {boolean} [o.castShadow]        near version casts a sun shadow
   * @param {number} [o.reach]              metres an animal can reach from its position (bounds)
   * @param {(item, pose, root: THREE.Matrix4) => void} o.poser  fills the pose and root matrix of an item
   */
  constructor({ name, skeleton, near, far = null, rows, nearDistance = 80, castShadow = true, reach = 3, roughness = 0.85, poser }) {
    this.name = name;
    this.skeleton = skeleton;
    this.rows = rows;
    this.nearDistance = nearDistance;
    this.reach = reach;
    this.poser = poser;
    this.colBase = skeleton.n * 3;
    this.width = this.colBase + COLOURS;
    this.data = new Float32Array(this.width * rows * 4);
    this.texture = new THREE.DataTexture(this.data, this.width, rows, THREE.RGBAFormat, THREE.FloatType);
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
    this.items = [];
    this.order = [];
    this.dirty = true;
    const poseLen = skeleton.n * 9;
    this._rowCache = Array.from({ length: rows }, () => ({
      item: null,
      pose: new Float64Array(poseLen),
      root: new Float64Array(16),
    }));
    const ensure = () => this.ensure();
    const blend = !!near.attributes.aBlend;
    this.meshes = [near, far].filter(Boolean).map((geom, d) => {
      const uniforms = { uBones: { value: this.texture }, uColBase: { value: this.colBase }, uRow0: { value: 0 } };
      const material = registerMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0 }));
      material.onBeforeCompile = (sh) => patchShader(sh, uniforms, false, blend);
      material.customProgramCacheKey = () => (blend ? 'wildlife-skin-blend' : 'wildlife-skin');
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = (sh) => patchShader(sh, uniforms, true, blend);
      depth.customProgramCacheKey = () => (blend ? 'wildlife-skin-blend-depth' : 'wildlife-skin-depth');
      const m = new THREE.InstancedMesh(geom, material, rows);
      for (let i = 0; i < rows; i++) m.setMatrixAt(i, _l.identity());
      m.customDepthMaterial = depth;
      m.castShadow = castShadow && d === 0;
      m.receiveShadow = false;
      m.count = 0;
      m.visible = false;
      m.name = `${name}${d ? 'Far' : 'Near'}`;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
      m.userData.uniforms = uniforms;
      m.onBeforeShadow = ensure;
      m.onBeforeRender = (renderer, scene, camera) => { noteCamera(camera); ensure(); };
      return m;
    });
  }

  /** Add an animal: `item` needs px, py, pz (where it is) and colours (from setCoat); `hidden` skips it. */
  add(item) {
    item.pose = this.skeleton.pose();
    item.colours = item.colours || new Float32Array(COLOURS * 4);
    this.items.push(item);
    return item;
  }

  /** Choose near or far for every animal, and size the bounds. Call once per site update. */
  prepare() {
    const near = [], far = [];
    const cam = VIEW.camera;
    const hasFar = this.meshes.length > 1;
    for (const it of this.items) {
      if (it.hidden) continue;
      const d = Math.hypot(it.px - cam.x, it.py - cam.y, it.pz - cam.z);
      (hasFar && d > this.nearDistance * (it.lodScale || 1) ? far : near).push(it);
    }
    this.order = near.concat(far);
    const lists = [near, far];
    this.meshes.forEach((m, d) => {
      const list = lists[d];
      m.count = list.length;
      m.visible = list.length > 0;
      m.userData.uniforms.uRow0.value = d ? near.length : 0;
      if (!list.length) return;
      _box.makeEmpty();
      for (const it of list) _box.expandByPoint(_p.set(it.px, it.py, it.pz));
      _box.getBoundingSphere(m.boundingSphere);
      m.boundingSphere.radius += this.reach;
    });
    this.dirty = true;
  }

  /** Write the bones and colours of every shown animal, once per site update. */
  ensure() {
    if (!this.dirty) return;
    this.dirty = false;
    const root = _f;
    const re = root.elements;
    const nBones = this.skeleton.n;
    const colLen = COLOURS * 4;
    let changed = false;
    for (let row = 0; row < this.order.length; row++) {
      const it = this.order[row];
      root.identity();
      this.poser(it, it.pose, root);
      const cache = this._rowCache[row];
      const rowMoved = !cache || cache.item !== it;
      let poseChanged = rowMoved;
      if (!poseChanged) {
        const cr = cache.root;
        for (let i = 0; i < 16; i++) {
          if (cr[i] !== re[i]) { poseChanged = true; break; }
        }
        if (!poseChanged) {
          const cp = cache.pose;
          for (let i = 0, o = 0; i < nBones; i++, o += 9) {
            const q = it.pose[i];
            if (cp[o] !== q.rx || cp[o + 1] !== q.ry || cp[o + 2] !== q.rz
              || cp[o + 3] !== q.ox || cp[o + 4] !== q.oy || cp[o + 5] !== q.oz
              || cp[o + 6] !== q.sx || cp[o + 7] !== q.sy || cp[o + 8] !== q.sz) {
              poseChanged = true;
              break;
            }
          }
        }
      }
      if (poseChanged) {
        this.writeRow(row, it.pose, root);
        if (cache) {
          const cp = cache.pose;
          for (let i = 0, o = 0; i < nBones; i++, o += 9) {
            const q = it.pose[i];
            cp[o] = q.rx; cp[o + 1] = q.ry; cp[o + 2] = q.rz;
            cp[o + 3] = q.ox; cp[o + 4] = q.oy; cp[o + 5] = q.oz;
            cp[o + 6] = q.sx; cp[o + 7] = q.sy; cp[o + 8] = q.sz;
          }
          cache.root.set(re);
        }
        changed = true;
      }
      const colOff = (row * this.width + this.colBase) * 4;
      const cols = it.colours;
      let colsChanged = rowMoved;
      if (!colsChanged) {
        const d = this.data;
        for (let k = 0; k < colLen; k++) {
          if (d[colOff + k] !== cols[k]) { colsChanged = true; break; }
        }
      }
      if (colsChanged) {
        this.data.set(cols, colOff);
        changed = true;
      }
      if (cache) cache.item = it;
    }
    if (changed) this.texture.needsUpdate = true;
  }

  writeRow(row, pose, root) {
    if (this._rowCache && this._rowCache[row]) this._rowCache[row].item = null;
    const sk = this.skeleton;
    const o0 = row * this.width * 4;
    const d = this.data;
    for (let i = 0; i < sk.n; i++) {
      const b = sk.bones[i], q = pose[i];
      const parent = sk.parent[i];
      const pv = parent < 0 ? null : sk.bones[parent].pivot;
      _q.setFromEuler(_e.set(q.rx, q.ry, q.rz));
      _p.set(b.pivot[0] - (pv ? pv[0] : 0) + q.ox, b.pivot[1] - (pv ? pv[1] : 0) + q.oy, b.pivot[2] - (pv ? pv[2] : 0) + q.oz);
      _l.compose(_p, _q, _s.set(q.sx, q.sy, q.sz));
      if (!_world[i]) _world[i] = new THREE.Matrix4();
      _world[i].multiplyMatrices(parent < 0 ? root : _world[parent], _l);
      _t.makeTranslation(-b.pivot[0], -b.pivot[1], -b.pivot[2]);
      const m = _l.multiplyMatrices(_world[i], _t).elements;
      const o = o0 + i * 12;
      d[o] = m[0]; d[o + 1] = m[4]; d[o + 2] = m[8]; d[o + 3] = m[12];
      d[o + 4] = m[1]; d[o + 5] = m[5]; d[o + 6] = m[9]; d[o + 7] = m[13];
      d[o + 8] = m[2]; d[o + 9] = m[6]; d[o + 10] = m[10]; d[o + 11] = m[14];
    }
  }
}

/** Coat colours per animal: a base and six more, each with a strength. */
export const COLOURS = 7;

/**
 * Set an item's coat: base, then up to six [colour, strength] pairs (or a bare colour at full
 * strength) for the six masks. Returns a Float32Array to keep on the item.
 */
export function setCoat(colours, base, ...more) {
  colours = colours || new Float32Array(COLOURS * 4);
  const c = new THREE.Color();
  const put = (k, hex, a) => { c.set(hex); colours[k * 4] = c.r; colours[k * 4 + 1] = c.g; colours[k * 4 + 2] = c.b; colours[k * 4 + 3] = a; };
  put(0, base, 1);
  for (let k = 1; k < COLOURS; k++) {
    const m = more[k - 1];
    if (m === undefined) put(k, base, 0);
    else if (Array.isArray(m)) put(k, m[0], m[1]);
    else put(k, m, 1);
  }
  return colours;
}

function patchShader(sh, uniforms, depth, blend = false) {
  Object.assign(sh.uniforms, uniforms);
  const head = /* glsl */`
    attribute float aBone;
    uniform highp sampler2D uBones;
    uniform int uColBase;
    uniform int uRow0;
    mat4 wlBone(int b, int row) {
      vec4 r0 = texelFetch(uBones, ivec2(b * 3, row), 0);
      vec4 r1 = texelFetch(uBones, ivec2(b * 3 + 1, row), 0);
      vec4 r2 = texelFetch(uBones, ivec2(b * 3 + 2, row), 0);
      return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
    }
  ` + (blend ? 'attribute vec2 aBlend;\n' : '') + (depth ? '' : /* glsl */`
    attribute vec4 aMask;
    attribute vec2 aMask2;
    attribute vec4 aPaint;
    varying vec3 vWlColour;
  `);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${head}`);
  let bone = 'int wlRow = uRow0 + gl_InstanceID; mat4 wlM = wlBone(int(aBone + 0.5), wlRow);';
  if (blend) bone += ' if (aBlend.y > 0.0) wlM = wlM * (1.0 - aBlend.y) + wlBone(int(aBlend.x + 0.5), wlRow) * aBlend.y;';
  if (depth) {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${bone}\ntransformed = (wlM * vec4(transformed, 1.0)).xyz;`);
  } else {
    sh.vertexShader = sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${bone}\nobjectNormal = normalize(mat3(wlM) * objectNormal);`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        transformed = (wlM * vec4(transformed, 1.0)).xyz;
        vec3 wlC = texelFetch(uBones, ivec2(uColBase, wlRow), 0).rgb;
        for (int k = 0; k < 6; k++) {
          vec4 wlK = texelFetch(uBones, ivec2(uColBase + 1 + k, wlRow), 0);
          float wlA = k < 4 ? aMask[k] : aMask2[k - 4];
          wlC = mix(wlC, wlK.rgb, clamp(wlA * wlK.a, 0.0, 1.0));
        }
        vWlColour = mix(wlC, aPaint.rgb, aPaint.a);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWlColour;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vWlColour, opacity );');
  }
}

/* ---------------- gaits ---------------- */

export const smooth01 = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
/** Soft step from 0 at e0 to 1 at e1. */
export const band = (x, e0, e1) => smooth01((x - e0) / (e1 - e0));
const frac = (x) => x - Math.floor(x);

/**
 * Footfall offsets in a stride (0..1) for [left fore, right fore, left hind, right hind], and the
 * fraction of the stride each foot is on the ground.
 */
export const GAITS = {
  walk: { offs: [0.25, 0.75, 0, 0.5], duty: 0.7 },             // lateral four-beat: LH, LF, RH, RF
  trot: { offs: [0, 0.5, 0.5, 0], duty: 0.45 },                 // diagonal pairs
  canter: { offs: [0.3, 0.6, 0, 0.3], duty: 0.4 },              // right lead: LH, then RH with LF, then RF
  gallop: { offs: [0.5, 0.6, 0, 0.1], duty: 0.3 },              // transverse four-beat, right lead
};

/**
 * Swing of one leg at stride phase `p`: { a } the upper leg angle (positive is back) and
 * { k } joint fold (0 straight, 1 fully lifted). Stance sweeps the foot back at constant speed so it
 * does not slide on the ground; swing brings it forward lifted.
 */
export function legSwing(p, duty, amp) {
  const s = frac(p);
  if (s < duty) return { a: amp * (-1 + (2 * s) / duty), k: 0 };
  const u = (s - duty) / (1 - duty);
  return { a: amp * (1 - 2 * smooth01(u)), k: Math.sin(Math.PI * u) };
}

/** Hash of a position in 0..1, for mottled coats and feather tips. */
export function vnoise(x, y, z, s = 1) {
  const h = Math.sin(x * 12.9898 * s + y * 78.233 * s + z * 37.719 * s) * 43758.5453;
  return h - Math.floor(h);
}
