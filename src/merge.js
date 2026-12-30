import * as THREE from 'three';
import { registerMaterial, getMaterialRegistry } from './materials.js';
import { hasFinishHook, patchMergedFinish, encodeFinish, FINISH_QUALITY } from './finish/shader.js';
import { finishForMerge } from './finish/assign.js';

/*
 * Static mesh merging.
 *
 * Every part of the model is built as its own mesh, which costs one draw call
 * per part in the main pass and another in the shadow pass. mergeStatic()
 * bakes the parts under an owner group that never move relative to it into
 * one mesh per material, in the owner's own frame, and puts that mesh in the
 * owner, so it still moves, hides and shows with it. The original meshes are
 * removed and any geometry no longer used by a remaining mesh is disposed.
 *
 * Parts in plain painted materials that differ only in colour, roughness and metalness share one
 * mesh per owner, with those values per vertex (see plainKey below). Parts in any other material
 * merge with parts in the same material.
 *
 * Each merged mesh keeps the bounding box and transform of every part it was
 * made from in userData.mergedParts, so collectBoxes() (src/validation.js)
 * still sees one box per original part. Its geometry.boundingBox is the union
 * of the parts' boxes as Box3.setFromObject() would have measured them.
 *
 * Left alone: anything in `keep` (moving or separately animated parts) and
 * its subtree, named meshes (code refers to them), meshes with children or
 * userData, transparent materials that skip the depth write, materials outside the
 * wireframe registry, non-default renderOrder or culling, instanced meshes with
 * per-instance colour, hidden parts, and any material used by a single part only.
 */

const shared = new WeakSet();

/** Mark a geometry as shared by many meshes, so a merge never disposes it. */
export function markShared(geometry) {
  shared.add(geometry);
  return geometry;
}

const _ownerInv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();
const _inst = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _box = new THREE.Box3();

/*
 * Transparent materials are merged only when they write depth and draw front faces (window
 * glass, oil stains). Each pane sits on an opaque body or on the ground, so no pane is seen
 * through another of the same material and their draw order inside the merged mesh cannot
 * show. Transparent materials that skip the depth write (road, tracks, dust) are left alone.
 */
function materialOk(m) {
  if (!m || m.visible === false) return false;
  return !m.transparent || (m.depthWrite && m.side === THREE.FrontSide && m.blending === THREE.NormalBlending);
}

/*
 * Plain painted materials: opaque MeshStandardMaterial with no texture, no glow and no vertex
 * colours. Parts in these differ only in colour, roughness and metalness, so the parts of one
 * owner that share every other setting are drawn as one mesh. Each vertex carries its part's
 * colour (as a vertex colour) and its roughness and metalness (attribute `surface`), and a
 * small patch to the standard shader reads those in place of the uniforms. The values are
 * the same as the part's own material, so the lighting is unchanged. Materials whose colour,
 * roughness or metalness change at run time must not be plain: none of those are merged here
 * (the lamps and windows glow, the wildlife is not merged).
 */
const TEXTURE_SLOTS = ['map', 'lightMap', 'aoMap', 'emissiveMap', 'bumpMap', 'normalMap', 'displacementMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'envMap'];
function plainKey(m) {
  if (!m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent || m.vertexColors) return null;
  if (TEXTURE_SLOTS.some((k) => m[k])) return null;
  // the stage 5 finish (src/finish/shader.js) goes per vertex too, so a finished material is still plain
  if (m.emissive.getHex() !== 0 || (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && !hasFinishHook(m))) return null;
  if (m.alphaTest || m.wireframe || m.polygonOffset || !m.depthWrite || !m.depthTest || !m.colorWrite) return null;
  return [m.side, m.shadowSide, m.flatShading ? 1 : 0, m.fog ? 1 : 0, m.toneMapped ? 1 : 0, m.envMapIntensity, m.opacity, m.dithering ? 1 : 0, m.blending].join(',');
}

const plainMaterials = new Map();
/** One shared, registered material per plain-material setting; it reads colour and surface per vertex. */
function plainMaterial(src, key) {
  if (plainMaterials.has(key)) return plainMaterials.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 1, vertexColors: true,
    side: src.side, shadowSide: src.shadowSide, flatShading: src.flatShading, fog: src.fog,
    toneMapped: src.toneMapped, envMapIntensity: src.envMapIntensity, opacity: src.opacity,
    dithering: src.dithering, blending: src.blending,
  });
  m.name = 'MergedPaint';
  m.onBeforeCompile = (shader) => {
    patchMergedFinish(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surface;\nvarying vec2 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurface;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;');
  };
  m.customProgramCacheKey = () => (FINISH_QUALITY.lite ? 'merged-paint-finish-lite' : 'merged-paint-finish');
  // parts without uv read the middle of the face, away from its edges
  m.defaultAttributeValues = { ...(m.defaultAttributeValues || {}), uv: [0.5, 0.5] };
  registerMaterial(m);
  plainMaterials.set(key, m);
  return m;
}

/**
 * The shared paint for a plain material, for code that builds its own merged meshes: { key, material }.
 * The geometry must carry `color` and `surface` per vertex. Null when the material is not plain.
 */
export function sharedPaint(m) {
  const key = plainKey(m);
  return key === null ? null : { key, material: plainMaterial(m, key) };
}

/** A group made by makePipeRun: static, and only its userData.points is read. */
function isPipeRun(o) {
  const k = Object.keys(o.userData);
  return k.length === 1 && k[0] === 'points';
}

function attrSignature(g) {
  const parts = [];
  for (const k of ['normal', 'uv', 'color']) {
    const a = g.getAttribute(k);
    if (a) parts.push(`${k}${a.itemSize}`);
  }
  return parts.join('+');
}

function eligible(o, registered) {
  if (!o.isMesh || o.isSkinnedMesh || o.isBatchedMesh) return false;
  if (o.name || o.children.length || Object.keys(o.userData).length) return false;
  if (!o.visible || o.renderOrder !== 0 || o.frustumCulled === false && !o.isInstancedMesh) return false;
  const g = o.geometry;
  if (!g || !g.getAttribute('position') || Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (o.isInstancedMesh && (o.instanceColor || o.morphTexture)) return false;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  // only materials that wireframe mode reaches, so merging never changes what it reaches
  return mats.every((m) => materialOk(m) && registered.has(m));
}

/**
 * Merge the static parts under `root`.
 * @param {THREE.Object3D} root   owner of every part not claimed by a nested owner
 * @param {object} opts
 *   owners: groups inside root that keep their own merged meshes: groups that move, turn or
 *           change visibility, groups a panel toggle hides, and groups that code measures
 *           with Box3.setFromObject. Groups with userData are owners too, apart from pipe
 *           runs. A part goes to its nearest owner and its merged mesh is added to that
 *           owner. Other groups hand their parts up and stay in the scene, empty.
 *   keep:   objects left exactly as they are, with their whole subtree (moving parts)
 * @returns {{ merged: number, removed: number }}
 */
export function mergeStatic(root, { owners = [], keep = [] } = {}) {
  const finishRoot = root;
  const ownerSet = new Set([root, ...owners]);
  const keepSet = new Set(keep);
  const registered = new Set(getMaterialRegistry());
  root.updateWorldMatrix(true, true);

  // geometry users in the whole subtree, to know what can be disposed afterwards
  const users = new Map();
  root.traverse((o) => { if (o.geometry) users.set(o.geometry, (users.get(o.geometry) || 0) + 1); });

  // collect candidate pieces (one per material group) by nearest owner
  const pieces = [];
  const visit = (node, owner) => {
    for (const child of node.children) {
      if (keepSet.has(child)) continue;
      // Groups with userData own their parts (tubulars that move, slips segments, cabins), apart
      // from pipe runs, which are static. Other groups, named or not, hand their parts up to the
      // nearest owner and stay in the scene with their name, so lookups by name still work.
      const ownsParts = ownerSet.has(child) || (!child.isMesh && !isPipeRun(child) && Object.keys(child.userData).length > 0);
      if (ownsParts) { ownerSet.add(child); visit(child, child); continue; }
      if (child.isMesh) {
        if (!eligible(child, registered)) continue;
        const g = child.geometry;
        const sig = attrSignature(g);
        if (Array.isArray(child.material)) {
          const total = g.index ? g.index.count : g.getAttribute('position').count;
          const groups = g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
          groups.forEach((gr, i) => {
            const mat = child.material[gr.materialIndex];
            if (mat) pieces.push({ o: child, owner, mat, sig, start: gr.start, count: Math.min(gr.count, total - gr.start), first: i === 0, multi: true });
          });
        } else {
          const total = g.index ? g.index.count : g.getAttribute('position').count;
          pieces.push({ o: child, owner, mat: child.material, sig, start: 0, count: total, first: true, multi: false });
        }
        continue;
      }
      if (!child.visible) continue;           // a hidden group would show its parts once merged
      visit(child, owner);
    }
  };
  visit(root, root);

  // bucket by owner, material (or plain-paint setting), shadow flags and vertex layout
  const buckets = new Map();
  for (const p of pieces) {
    p.paint = plainKey(p.mat);
    // painted parts need only position and normal: their colour and surface go per vertex
    const layout = p.paint === null ? p.sig : p.sig.includes('normal') ? 'normal3' : '';
    const mat = p.paint === null ? `m${p.mat.id}` : `p${p.paint}`;
    const key = `${p.owner.id}|${mat}|${p.o.castShadow ? 1 : 0}${p.o.receiveShadow ? 1 : 0}|${layout}`;
    p.layout = layout;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }
  // A bucket with two or more pieces saves calls, whether they come from different meshes or
  // from repeated material groups of one mesh; a mesh whose every piece is alone is left as
  // it is. A multi-material mesh is merged whole or not at all.
  const mergedMeshes = new Set();
  for (const list of buckets.values()) {
    if (list.length > 1) for (const p of list) mergedMeshes.add(p.o);
  }

  let merged = 0;
  for (const list of buckets.values()) {
    const use = list.filter((p) => mergedMeshes.has(p.o));
    if (!use.length) continue;
    const owner = use[0].owner;
    _ownerInv.copy(owner.matrixWorld).invert();
    merged++;
    owner.add(buildMerged(use, owner, finishRoot));
  }

  // remove the originals; dispose geometry nothing else uses
  let removed = 0;
  const emptied = new Set();
  for (const o of mergedMeshes) {
    const parent = o.parent;
    parent.remove(o);
    removed++;
    emptied.add(parent);
    const g = o.geometry;
    const n = users.get(g) - 1;
    users.set(g, n);
    if (n === 0 && !shared.has(g)) g.dispose();
  }
  // drop unnamed groups that the merge left empty (never owners or kept objects)
  for (let p of emptied) {
    while (p && p.parent && p !== root && !ownerSet.has(p) && !keepSet.has(p) && p.isGroup && !p.name && !p.children.length && !Object.keys(p.userData).length) {
      const up = p.parent;
      up.remove(p);
      p = up;
    }
  }
  return { merged, removed };
}

/** One mesh from a list of pieces that share owner, material (or paint setting), shadow flags and vertex layout. */
function buildMerged(list, owner, root) {
  const paint = list[0].paint;
  const sig = list[0].layout;
  const hasNormal = sig.includes('normal');
  // painted parts also carry uv (for worn edges) and their finish; a part without uv gets the face middle
  const uvSize = paint === null ? (/uv(\d)/.exec(sig) || [])[1] | 0 : 2;
  const colSize = paint === null ? (/color(\d)/.exec(sig) || [])[1] | 0 : 3;

  // expand instances into one transform each. Three.js chooses the front face from the mesh's
  // own world matrix only (never the instance matrix), so the flip follows that matrix.
  const items = [];
  for (const p of list) {
    _rel.multiplyMatrices(_ownerInv, p.o.matrixWorld);
    const flip = _rel.determinant() < 0;
    if (p.o.isInstancedMesh) {
      for (let i = 0; i < p.o.count; i++) {
        p.o.getMatrixAt(i, _inst);
        items.push({ p, matrix: _rel.clone().multiply(_inst), flip });
      }
    } else items.push({ p, matrix: _rel.clone(), flip });
  }

  let nVert = 0;
  let nIndex = 0;
  for (const it of items) {
    nVert += it.p.o.geometry.getAttribute('position').count;
    nIndex += it.p.count;
  }
  const pos = new Float32Array(nVert * 3);
  const nor = hasNormal ? new Float32Array(nVert * 3) : null;
  const uv = uvSize ? new Float32Array(nVert * uvSize) : null;
  const col = colSize ? new Float32Array(nVert * colSize) : null;
  const surface = paint === null ? null : new Float32Array(nVert * 2);
  const fin = paint === null ? null : new Uint8Array(nVert * 4);
  const index = nVert > 65535 ? new Uint32Array(nIndex) : new Uint16Array(nIndex);

  let vOff = 0;
  let iOff = 0;
  if (fin) for (const p of list) p.fin = Uint8Array.from(encodeFinish(finishForMerge(p.mat, root)).toArray(), (v) => Math.round(v * 255));
  for (const { p, matrix, flip } of items) {
    const g = p.o.geometry;
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    const U = g.getAttribute('uv');
    const C = g.getAttribute('color');
    _nm.getNormalMatrix(matrix);
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(matrix);
      pos[(vOff + i) * 3] = _v.x; pos[(vOff + i) * 3 + 1] = _v.y; pos[(vOff + i) * 3 + 2] = _v.z;
      if (nor) {
        _v.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
        nor[(vOff + i) * 3] = _v.x; nor[(vOff + i) * 3 + 1] = _v.y; nor[(vOff + i) * 3 + 2] = _v.z;
      }
      if (uv) for (let c = 0; c < uvSize; c++) uv[(vOff + i) * uvSize + c] = U ? U.getComponent(i, c) : 0.5;
      if (surface) {
        // the part's own colour (linear, as the material holds it), roughness and metalness
        const m = p.mat;
        col[(vOff + i) * 3] = m.color.r; col[(vOff + i) * 3 + 1] = m.color.g; col[(vOff + i) * 3 + 2] = m.color.b;
        surface[(vOff + i) * 2] = m.roughness; surface[(vOff + i) * 2 + 1] = m.metalness;
        fin.set(p.fin, (vOff + i) * 4);
      } else if (col) for (let c = 0; c < colSize; c++) col[(vOff + i) * colSize + c] = C.getComponent(i, c);
    }
    // a mirrored transform turns the triangles over: swap two corners to keep the same front face
    const I = g.index;
    for (let k = 0; k < p.count; k += 3) {
      const a = I ? I.getX(p.start + k) : p.start + k;
      const b = I ? I.getX(p.start + k + 1) : p.start + k + 1;
      const c = I ? I.getX(p.start + k + 2) : p.start + k + 2;
      index[iOff + k] = vOff + a;
      index[iOff + k + 1] = vOff + (flip ? c : b);
      index[iOff + k + 2] = vOff + (flip ? b : c);
    }
    vOff += P.count;
    iOff += p.count;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (nor) geom.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) geom.setAttribute('uv', new THREE.BufferAttribute(uv, uvSize));
  if (col) geom.setAttribute('color', new THREE.BufferAttribute(col, colSize));
  if (surface) geom.setAttribute('surface', new THREE.BufferAttribute(surface, 2));
  if (fin) geom.setAttribute('finish', new THREE.BufferAttribute(fin, 4, true));
  geom.setIndex(new THREE.BufferAttribute(index, 1));
  geom.computeBoundingSphere();

  // part boxes for collectBoxes: one per original mesh, one per instance, as on the unmerged scene
  const boxes = [];
  const matrices = [];
  const bbox = new THREE.Box3();
  for (const p of list) {
    if (!p.first) continue;                 // a multi-material mesh is one part
    const g = p.o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    _rel.multiplyMatrices(_ownerInv, p.o.matrixWorld);
    if (p.o.isInstancedMesh) {
      if (!p.o.boundingBox) p.o.computeBoundingBox();
      if (!p.o.boundingBox.isEmpty()) bbox.union(_box.copy(p.o.boundingBox).applyMatrix4(_rel));
    } else if (!g.boundingBox.isEmpty()) bbox.union(_box.copy(g.boundingBox).applyMatrix4(_rel));
    if (g.boundingBox.isEmpty()) continue;
    const box = g.boundingBox.clone();
    if (p.o.isInstancedMesh) {
      for (let i = 0; i < p.o.count; i++) {
        p.o.getMatrixAt(i, _inst);
        boxes.push(box);
        matrices.push(..._m.multiplyMatrices(_rel, _inst).elements);
      }
    } else {
      boxes.push(box);
      matrices.push(..._rel.elements);
    }
  }
  // the union of the parts' own boxes, which is what Box3.setFromObject measured before the merge
  geom.boundingBox = bbox.isEmpty() ? null : bbox;
  if (!geom.boundingBox) geom.computeBoundingBox();

  const first = list[0];
  const mesh = new THREE.Mesh(geom, paint === null ? first.mat : plainMaterial(first.mat, paint));
  mesh.name = 'MergedStatic';
  mesh.castShadow = first.o.castShadow;
  mesh.receiveShadow = first.o.receiveShadow;
  mesh.userData.mergedParts = { boxes, matrices: Float64Array.from(matrices) };
  return mesh;
}
