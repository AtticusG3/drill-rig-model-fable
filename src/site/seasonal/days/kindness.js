import * as THREE from 'three';
import { paint, mesh, bake, face, print, tube } from '../kit.js';

/*
 * World Kindness Day: an esky by the directional driller's steps with an open tin of biscuits on it and
 * a card telling anyone passing to help themselves.
 */
const AT = [-17.05, 0.02, 17.05];   // m, on the gravel beside the landing, off the walk line to the steps
const W = 0.6, H = 0.36, D = 0.36;  // m, esky
const TIN_R = 0.115;                // m

/** A box with rounded upright edges. */
function rounded(w, h, d, r) {
  const s = new THREE.Shape();
  const [a, b] = [w / 2 - r, d / 2 - r];
  s.absarc(a, b, r, 0, Math.PI / 2);
  s.absarc(-a, b, r, Math.PI / 2, Math.PI);
  s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5);
  s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export default {
  id: 'kindness',
  check: { date: '2026-11-13', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = -0.1;
    const body = paint(0x2c6f8f, 0.5);
    const white = paint(0xe9e8e2, 0.5);
    group.add(mesh(rounded(W, H - 0.07, D, 0.05), body));
    group.add(mesh(rounded(W + 0.02, 0.065, D + 0.02, 0.055), white, 0, H - 0.065, 0));
    for (const s of [-1, 1]) group.add(tube([[s * 0.31, 0.2, -0.09], [s * 0.345, 0.2, -0.06], [s * 0.345, 0.2, 0.06], [s * 0.31, 0.2, 0.09]], 0.01, white));
    group.add(mesh(new THREE.BoxGeometry(0.07, 0.06, 0.014), white, 0, H - 0.09, D / 2 + 0.007));

    // round tin, its lid leaning on it, and two rings of biscuits
    const tin = paint(0x7a2f3a, 0.35, 0.4);
    const inside = paint(0xc9b377, 0.35, 0.7);
    const tx = -0.13;
    const side = [[0, 0.004], [TIN_R, 0.004], [TIN_R, 0.06], [TIN_R - 0.003, 0.06], [TIN_R - 0.003, 0.01], [0, 0.01]].map(([r, y]) => new THREE.Vector2(r, y));
    group.add(mesh(new THREE.LatheGeometry(side, 36), tin, tx, H, 0));
    group.add(mesh(new THREE.CylinderGeometry(TIN_R - 0.004, TIN_R - 0.004, 0.012, 36), inside, tx, H + 0.012, 0));
    const lid = mesh(new THREE.CylinderGeometry(TIN_R + 0.002, TIN_R + 0.002, 0.016, 36), tin, tx - 0.02, H + 0.1, -0.135);
    lid.rotation.x = Math.PI / 2 - 0.22;
    group.add(lid);
    const bake1 = [paint(0xb98242, 0.95), paint(0xa9712f, 0.95), paint(0xc4924f, 0.95)];
    const biscuit = new THREE.SphereGeometry(0.03, 14, 8);
    for (let i = 0; i < 13; i++) {
      const outer = i < 9;
      const a = (i / (outer ? 9 : 4)) * Math.PI * 2 + (outer ? 0 : 0.5);
      const r = outer ? 0.076 : 0.03;
      const b = mesh(biscuit, bake1[i % 3], tx + Math.cos(a) * r, H + (outer ? 0.047 : 0.056), Math.sin(a) * r);
      b.scale.y = 0.34;
      b.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      group.add(b);
    }
    bake(group);

    // a folded card in a tent on the esky lid: front and back lean on each other along the fold
    const paper = paint(0xf6f1df, 0.8);
    const lean = 0.3, cw = 0.23, ch = 0.15, cx = 0.155, cz = 0.06, fy = H + ch * Math.cos(lean);   // m, apex of the fold
    const card = face('kindness', cw, ch, (x, w, h) => print(x, w, h, '#f6f1df', [['Help yourself', 0.3, 0.2, '#2c5f7a', 700], ['and leave a few', 0.58, 0.13], ['for the next crew', 0.76, 0.13]]));
    card.position.set(cx, fy - (ch / 2) * Math.cos(lean), cz + (ch / 2) * Math.sin(lean));
    card.rotation.x = -lean;
    group.add(card);
    const back = mesh(new THREE.BoxGeometry(cw, ch, 0.001), paper, cx, fy - (ch / 2) * Math.cos(lean), cz - (ch / 2) * Math.sin(lean));
    back.rotation.x = lean;
    group.add(back);
    return { active: true };
  },
};
