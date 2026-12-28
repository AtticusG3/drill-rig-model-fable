import * as THREE from 'three';
import { mulberry32 } from '../../terrain.js';
import { paint, mesh, bake, petal, sheet, tube, card, print } from '../kit.js';

/*
 * Mother's Day: a pot of white chrysanthemums, the flower Australians give their mums, wrapped in
 * paper by the toolpusher's steps and ready to take home.
 */
const AT = [-21.3, 0.02, 26.02];    // m, on the gravel to the right of the steps
const POT_H = 0.17;                 // m
const BLOOMS = 17;

export default {
  id: 'mothers',
  check: { date: '2026-05-10', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const rnd = mulberry32(1005);
    const whites = [paint(0xf4f1e6, 0.85), paint(0xebe6d6, 0.85), paint(0xf8f6ee, 0.85)];
    const heart = paint(0xd9cf7a, 0.9);
    const greens = [paint(0x3c5f35, 0.85), paint(0x4b7040, 0.85)];
    group.add(mesh(new THREE.CylinderGeometry(0.1, 0.075, POT_H, 24), paint(0x9a5a40, 0.9), 0, POT_H / 2, 0));

    // wrapping paper: a flared cone with a folded edge, tied with ribbon
    const paper = paint(0xc9b8d6, 0.9);
    group.add(mesh(sheet((u, v) => {
      const a = u * Math.PI * 2;
      const fold = Math.sin(a * 9) * 0.008 * v + Math.sin(a * 4 + 1) * 0.008 * v * v;
      const r = 0.112 + 0.02 * Math.min(1, v * 2) + 0.055 * Math.max(0, v - 0.45) ** 1.3 + fold;
      return [Math.cos(a) * r, v * (0.262 + 0.014 * Math.sin(a * 6)), -Math.sin(a) * r];
    }, 72, 10), paper));
    const ribbon = paint(0x6a4a86, 0.6);
    const tie = mesh(new THREE.TorusGeometry(0.133, 0.006, 6, 32), ribbon, 0, 0.115, 0);
    tie.rotation.x = Math.PI / 2;
    group.add(tie);
    for (const s of [-1, 1]) {
      const loop = mesh(new THREE.TorusGeometry(0.024, 0.0055, 6, 18), ribbon, s * 0.026, 0.12, 0.136);
      loop.scale.y = 0.62;
      loop.rotation.z = s * 0.3;
      group.add(loop, tube([[0, 0.115, 0.136], [s * 0.02, 0.08, 0.136], [s * 0.03, 0.045, 0.13]], 0.004, ribbon));
    }

    // blooms on a dome, three rings of petals each
    const long = petal(0.044, 0.0165, 0.22, 0, 2, 3);
    const leaf = petal(0.085, 0.045, 0.2, 0.05, 4, 3);
    const UP = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < BLOOMS; i++) {
      const f = Math.sqrt((i + 0.4) / BLOOMS);
      const a = i * 2.4;
      const out = new THREE.Vector3(Math.cos(a) * f * 0.85, 1.05 - f * 0.45, Math.sin(a) * f * 0.85).normalize();
      const bloom = new THREE.Group();
      const m = whites[i % 3];
      for (const [n, lean, scale] of [[13, 1.35, 1], [11, 0.95, 0.85], [8, 0.5, 0.65]]) {
        for (let k = 0; k < n; k++) {
          const p = mesh(long, m);
          p.rotation.order = 'ZXY';
          p.rotation.set(Math.PI / 2 - lean, 0, (k / n) * Math.PI * 2 + lean * 3);
          p.scale.setScalar(scale * (0.92 + rnd() * 0.16));
          bloom.add(p);
        }
      }
      bloom.add(mesh(new THREE.SphereGeometry(0.0085, 10, 8), heart, 0, 0, 0.006));
      bloom.position.set(Math.cos(a) * f * 0.125, 0.3 + 0.075 * (1 - f * f) + rnd() * 0.012, Math.sin(a) * f * 0.125);
      bloom.quaternion.setFromUnitVectors(UP, out);
      group.add(bloom);
      group.add(tube([[Math.cos(a) * f * 0.04, POT_H, Math.sin(a) * f * 0.04], [Math.cos(a) * f * 0.09, 0.24, Math.sin(a) * f * 0.09], bloom.position.toArray()], 0.0028, greens[0], { sides: 5 }));
    }
    for (let i = 0; i < 34; i++) {
      const a = i * 2.4 + 0.7;
      const r = 0.05 + 0.1 * Math.sqrt(i / 34);
      const l = mesh(leaf, greens[i % 2], Math.cos(a) * r * 0.75, 0.235 + rnd() * 0.05, Math.sin(a) * r * 0.75);
      l.rotation.order = 'YXZ';
      l.rotation.set(0.95 - rnd() * 0.5, Math.PI / 2 - a, 0);
      group.add(l);
    }
    // card stake: planted in the pot, inside the paper, leaning out to the back of the card
    group.add(tube([[0.05, POT_H - 0.01, 0.045], [0.0925, 0.2475, 0.0775], [0.135, 0.335, 0.1114]], 0.0018, paint(0xb0a080, 0.9), { sides: 5 }));
    const note = card('mothers', 0.085, 0.058, 0xfbf8f0, (x, w, h) => print(x, w, h, '#fbf8f0', [['For Mum', 0.5, 0.25, '#5a3f74', 600]]), { px: 256 });
    note.position.set(0.135, 0.335, 0.114);
    note.rotation.set(-0.15, 0.1, 0.05);
    group.add(note);
    bake(group);
    return { active: true };
  },
};
