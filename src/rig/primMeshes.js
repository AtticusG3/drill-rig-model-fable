import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sharedPaint } from '../merge.js';

/*
 * Meshes for shapes made of plain primitives (src/sim/elevatorShape.js, src/sim/slipsShape.js).
 * A shape is { parts: [{ name, kind, group, prims }] }. Parts that share a group move as one, so
 * buildGroupMeshes() makes one mesh per group and material, built once in the frame of the group's
 * first primitive, and placeGroupMeshes() then only moves those meshes. Primitive types:
 *  - box  { centre, axes: [3 unit vectors], half: [3] }
 *  - arc  { centre, u, v, radius, tube, a0, a1 }: a torus segment
 *  - ring { centre, u, v, n, a0, a1, profile: [[r, h], ...] }: a closed profile swept about n
 *  - rod  { a, b, r }: a round bar from a to b
 */

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const ROD_SIDES = 12;

/** Whether a ring's basis is mirrored (u, v, n left handed). */
export function primFlip(pr) {
  return pr.type === 'ring' && _c.crossVectors(pr.v, pr.n).dot(pr.u) < 0;
}

/** Geometry of one primitive in its own frame, and whether its basis is mirrored. */
export function primMesh(pr) {
  let geom;
  let flip = false;
  if (pr.type === 'box') {
    geom = new THREE.BoxGeometry(2 * pr.half[0], 2 * pr.half[1], 2 * pr.half[2]);
  } else if (pr.type === 'arc') {
    const segs = Math.max(8, Math.ceil((pr.a1 - pr.a0) / (Math.PI / 24)));
    geom = new THREE.TorusGeometry(pr.radius, pr.tube, 12, segs, pr.a1 - pr.a0);
  } else if (pr.type === 'rod') {
    // thick bars get more sides so the flats stay within 0.002 m of the true round (r (1 - cos(pi / n)))
    geom = new THREE.CylinderGeometry(pr.r, pr.r, pr.a.distanceTo(pr.b), pr.r > 0.06 ? 32 : ROD_SIDES);
  } else {
    // lathe about local y: local x is v, local z is u. A ring whose u, v, n turn the other way
    // is swept over the mirrored angles with v reversed, so the basis stays right handed.
    flip = primFlip(pr);
    const pts = pr.profile.map(([r, h]) => new THREE.Vector2(r, h));
    pts.push(pts[0].clone());
    const len = pr.a1 - pr.a0;
    const segs = Math.max(8, Math.ceil(len / (Math.PI / 24)));
    geom = new THREE.LatheGeometry(pts, segs, flip ? -pr.a1 : pr.a0, len);
    // flat shading normals per face so the chamfers and flats read as forged facets
    geom = geom.toNonIndexed();
    geom.computeVertexNormals();
  }
  return { geom, flip };
}

/** World matrix of a primitive's frame (into `out`). */
export function primMatrix(pr, flip, out) {
  if (pr.type === 'box') {
    _u.copy(pr.axes[0]); _v.copy(pr.axes[1]); _n.copy(pr.axes[2]);
    if (_c.crossVectors(_u, _v).dot(_n) < 0) _u.negate();   // the box is symmetric: keep the basis right handed
    out.makeBasis(_u, _v, _n);
    out.setPosition(pr.centre);
  } else if (pr.type === 'arc') {
    _u.copy(pr.u).multiplyScalar(Math.cos(pr.a0)).addScaledVector(pr.v, Math.sin(pr.a0));
    _v.copy(pr.v).multiplyScalar(Math.cos(pr.a0)).addScaledVector(pr.u, -Math.sin(pr.a0));
    _n.crossVectors(_u, _v);
    out.makeBasis(_u, _v, _n);
    out.setPosition(pr.centre);
  } else if (pr.type === 'rod') {
    // local y along the bar; the side axes are fixed from the bar's direction alone
    _v.subVectors(pr.b, pr.a).normalize();
    _c.set(Math.abs(_v.x) < 0.9 ? 1 : 0, Math.abs(_v.x) < 0.9 ? 0 : 1, 0);
    _n.crossVectors(_c, _v).normalize();
    _u.crossVectors(_v, _n);
    out.makeBasis(_u, _v, _n);
    out.setPosition(_c.addVectors(pr.a, pr.b).multiplyScalar(0.5));
  } else {
    _v.copy(pr.v);
    if (flip) _v.negate();
    out.makeBasis(_v, pr.n, pr.u);
    out.setPosition(pr.centre);
  }
  return out;
}

function plainAttrs(q) {
  for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
  return q;
}

/** Give every vertex the material's own colour, roughness and metalness, as the shared paint reads them. */
function paintAttrs(q, m) {
  const n = q.attributes.position.count;
  const col = new Float32Array(n * 3);
  const surface = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    col[i * 3] = m.color.r; col[i * 3 + 1] = m.color.g; col[i * 3 + 2] = m.color.b;
    surface[i * 2] = m.roughness; surface[i * 2 + 1] = m.metalness;
  }
  q.setAttribute('color', new THREE.BufferAttribute(col, 3));
  q.setAttribute('surface', new THREE.BufferAttribute(surface, 2));
  return q;
}

/**
 * Build one mesh per rigid group, paint setting and shadow setting from the first shape, into `parent`.
 * Plain painted materials share one mesh (src/merge.js); any other material keeps a mesh of its own.
 * `matFor(part, prim)` gives the material, `skip(part)` leaves a part out (drawn some other way).
 * Returns { meshes: [{ mesh, group, ranges: Map(part name -> [[start, count]]) }], frames }.
 */
export function buildGroupMeshes(shape, parent, { prefix, matFor, skip = () => false, castShadow = () => true }) {
  const frames = new Map();   // group -> { pr, flip } of its first primitive
  const bins = new Map();     // `${group}|${paint or material}|${casts}` -> { group, mat, cast, items: [{ part, geom }] }
  for (const part of shape.parts) {
    if (skip(part)) continue;
    const g = part.group || part.name;
    if (!frames.has(g)) frames.set(g, { pr: part.prims[0], flip: primFlip(part.prims[0]) });
    const gf = frames.get(g);
    const inv = primMatrix(gf.pr, gf.flip, new THREE.Matrix4()).invert();
    for (const pr of part.prims) {
      const { geom, flip } = primMesh(pr);
      geom.applyMatrix4(_m2.multiplyMatrices(inv, primMatrix(pr, flip, new THREE.Matrix4())));
      const mat = matFor(part, pr);
      const paint = sharedPaint(mat);
      const cast = castShadow(mat);
      const key = `${g}|${paint ? `p${paint.key}` : mat.uuid}|${cast ? 1 : 0}`;
      if (!bins.has(key)) bins.set(key, { group: g, mat: paint ? paint.material : mat, cast, items: [] });
      const flat = plainAttrs(geom.index ? geom.toNonIndexed() : geom);
      bins.get(key).items.push({ part: part.name, geom: paint ? paintAttrs(flat, mat) : flat });
    }
  }
  const meshes = [];
  for (const { group: g, mat, cast, items } of bins.values()) {
    const geom = mergeGeometries(items.map((it) => it.geom));
    const ranges = new Map();
    let at = 0;
    for (const it of items) {
      const n = it.geom.attributes.position.count;
      const r = ranges.get(it.part);
      if (r) r.push([at, n]); else ranges.set(it.part, [[at, n]]);
      at += n;
      it.geom.dispose();
    }
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = `${prefix}_${g}_${meshes.filter((e) => e.group === g).length}`;
    mesh.userData.shapeGroup = g;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    meshes.push({ mesh, group: g, ranges });
  }
  return { meshes, frames };
}

/** Move each group mesh to the frame of its group's first primitive in `shape`. */
export function placeGroupMeshes(shape, { meshes, frames }) {
  const firsts = new Map();
  for (const part of shape.parts) { const g = part.group || part.name; if (!firsts.has(g)) firsts.set(g, part.prims[0]); }
  for (const e of meshes) {
    primMatrix(firsts.get(e.group), frames.get(e.group).flip, _m);
    _m.decompose(e.mesh.position, e.mesh.quaternion, e.mesh.scale);
  }
}

/** Drawn pieces by part name, each { mesh, start, count } (for the drawn-against-shape checks). */
export function groupParts(meshes, out = new Map()) {
  for (const e of meshes) {
    for (const [part, rs] of e.ranges) {
      if (!out.has(part)) out.set(part, []);
      for (const [start, count] of rs) out.get(part).push({ mesh: e.mesh, start, count });
    }
  }
  return out;
}

/**
 * A chain of rods whose ends move each frame (a hose): one mesh in world space with a fixed vertex
 * count, its positions and normals rewritten by update(rods).
 */
export class RodChain {
  constructor(count, r, material, name) {
    this.r = r;
    this.template = new THREE.CylinderGeometry(r, r, 1, ROD_SIDES, 1, true);
    const one = this.template.index ? this.template.toNonIndexed() : this.template;
    this.one = one;
    this.per = one.attributes.position.count;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * this.per * 3), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * this.per * 3), 3));
    geom.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
    geom.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(geom, material);
    this.mesh.name = name;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.count = count;
    this._p = new THREE.Vector3();
    this._s = new THREE.Matrix4();
    this._nm = new THREE.Matrix3();
  }
  /** rods: [{ a, b, r }] in world space, `count` of them. A rod thinner or thicker than the chain's r is drawn at its own r. */
  update(rods) {
    const pos = this.mesh.geometry.attributes.position;
    const nor = this.mesh.geometry.attributes.normal;
    const sp = this.one.attributes.position;
    const sn = this.one.attributes.normal;
    for (let i = 0; i < this.count; i++) {
      const pr = rods[i];
      primMatrix(pr, false, _m);
      const k = pr.r / this.r;
      this._s.makeScale(k, pr.a.distanceTo(pr.b), k);
      _m.multiply(this._s);
      this._nm.getNormalMatrix(_m);
      for (let j = 0; j < this.per; j++) {
        const k = i * this.per + j;
        this._p.fromBufferAttribute(sp, j).applyMatrix4(_m);
        pos.setXYZ(k, this._p.x, this._p.y, this._p.z);
        this._p.fromBufferAttribute(sn, j).applyMatrix3(this._nm).normalize();
        nor.setXYZ(k, this._p.x, this._p.y, this._p.z);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
    this.mesh.geometry.computeBoundingBox();
  }
}
