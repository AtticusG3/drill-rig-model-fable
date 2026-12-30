import * as THREE from 'three';

/*
 * Frames of the plain primitives drawn by src/rig/primMeshes.js. Pure maths with no materials or page,
 * so the checks that predict where the tools are drawn can use it outside a browser.
 */

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Whether a ring's basis is mirrored (u, v, n left handed). */
export function primFlip(pr) {
  return pr.type === 'ring' && _c.crossVectors(pr.v, pr.n).dot(pr.u) < 0;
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
