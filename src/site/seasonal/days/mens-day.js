import * as THREE from 'three';
import { paint, mesh, bake, face, print, tube } from '../kit.js';

/*
 * International Men's Day: an upturned crate against the toolpusher's office with a flask, two enamel
 * mugs and a card asking people to sit down for a yarn.
 */
const AT = [-25.5, 0.02, 26.0];     // m, on the gravel under the wall between two windows
const W = 0.52, H = 0.34, D = 0.36; // m, crate

function mug(colour, x, z, turn) {
  const g = new THREE.Group();
  const out = paint(colour, 0.35);
  const rim = paint(0x1d2b4a, 0.4);
  const wall = [[0.034, 0], [0.04, 0.004], [0.041, 0.078], [0.038, 0.078], [0.037, 0.012], [0, 0.012]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(mesh(new THREE.LatheGeometry(wall, 24), out));
  const lip = mesh(new THREE.TorusGeometry(0.0395, 0.0022, 6, 24), rim, 0, 0.078, 0);
  lip.rotation.x = Math.PI / 2;
  g.add(lip, mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.002, 20), paint(0x3a2415, 0.3), 0, 0.062, 0));
  g.add(tube([[0.039, 0.064, 0], [0.066, 0.06, 0], [0.066, 0.026, 0], [0.04, 0.018, 0]], 0.0045, out));
  g.position.set(x, H, z);
  g.rotation.y = turn;
  return g;
}

export default {
  id: 'mens-day',
  check: { date: '2026-11-19', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.09;
    const wood = [paint(0xa98658, 0.92), paint(0x9c7a4e, 0.92), paint(0xb39264, 0.92)];
    const paper = paint(0xf3efe4, 0.8);
    // slatted sides, corner posts and top
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const y = 0.055 + i * 0.113;
      group.add(mesh(new THREE.BoxGeometry(W, 0.095, 0.012), wood[i], 0, y, s * (D / 2 - 0.006)));
      group.add(mesh(new THREE.BoxGeometry(0.012, 0.095, D - 0.026), wood[(i + 1) % 3], s * (W / 2 - 0.006), y, 0));
    }
    for (let i = 0; i < 4; i++) group.add(mesh(new THREE.BoxGeometry(W, 0.014, 0.084), wood[i % 3], 0, H - 0.007, -D / 2 + 0.045 + i * 0.09));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(mesh(new THREE.BoxGeometry(0.03, H - 0.02, 0.03), wood[1], sx * (W / 2 - 0.028), H / 2, sz * (D / 2 - 0.028)));

    // steel flask with a cup for a lid and a carry handle
    const green = paint(0x2d5140, 0.42, 0.35);
    const steel = paint(0xb8bcbf, 0.28, 0.85);
    const fx = -0.15, fz = -0.05;
    group.add(mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.23, 28), green, fx, H + 0.121, fz));
    group.add(mesh(new THREE.CylinderGeometry(0.0495, 0.0495, 0.008, 28), steel, fx, H + 0.004, fz));
    group.add(mesh(new THREE.CylinderGeometry(0.034, 0.048, 0.025, 28), green, fx, H + 0.248, fz));
    group.add(mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.062, 28), steel, fx, H + 0.291, fz));
    group.add(tube([[fx - 0.046, H + 0.2, fz], [fx - 0.088, H + 0.19, fz], [fx - 0.088, H + 0.08, fz], [fx - 0.046, H + 0.07, fz]], 0.007, green));
    group.add(mug(0xeeeae0, 0.06, -0.07, 0.5), mug(0x33557f, 0.18, 0.03, -0.5));
    bake(group);

    // a folded card in a tent on the crate top: front and back lean on each other along the fold
    const lean = 0.28, cw = 0.17, ch = 0.112, cx = -0.04, cz = 0.125, fy = H + ch * Math.cos(lean);   // m, apex of the fold
    const front = face('mens-day', cw, ch, (x, w, h) => print(x, w, h, '#f3efe4', [["International Men's Day", 0.24, 0.13, '#2d5140', 700], ['Pull up a crate.', 0.52, 0.14], ['Have a yarn.', 0.74, 0.14]]));
    front.position.set(cx, fy - (ch / 2) * Math.cos(lean), cz + (ch / 2) * Math.sin(lean));
    front.rotation.x = -lean;
    group.add(front);
    const back = mesh(new THREE.BoxGeometry(cw, ch, 0.001), paper, cx, fy - (ch / 2) * Math.cos(lean), cz - (ch / 2) * Math.sin(lean));
    back.rotation.x = lean;
    group.add(back);
    return { active: true };
  },
};
