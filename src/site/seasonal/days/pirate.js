import * as THREE from 'three';
import { mulberry32 } from '../../terrain.js';
import { paint, mesh, bake, tube } from '../kit.js';

/*
 * Talk Like a Pirate Day: a small treasure chest under the directional driller's window, lid up, full
 * of brass coins. No skull: on a site that means poison.
 */
const AT = [-20.2, 0.02, 17.0];     // m, on the gravel under the office windows
const W = 0.46, H = 0.2, D = 0.28;  // m, chest without the lid
const OPEN = 1.85;                  // rad

export default {
  id: 'pirate',
  check: { date: '2026-09-19', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.2;
    const rnd = mulberry32(1909);
    const oak = [paint(0x6a4324, 0.8), paint(0x5c391e, 0.82), paint(0x754c2a, 0.8)];
    const iron = paint(0x33363a, 0.5, 0.6);
    const brass = [paint(0xc99a35, 0.28, 0.9), paint(0xb5862a, 0.32, 0.9), paint(0xd9b04c, 0.25, 0.9)];
    const t = 0.018;
    for (let i = 0; i < 3; i++) {
      const y = H * ((i + 0.5) / 3);
      for (const s of [-1, 1]) {
        group.add(mesh(new THREE.BoxGeometry(W, H / 3 - 0.003, t), oak[i], 0, y, s * (D / 2 - t / 2)));
        group.add(mesh(new THREE.BoxGeometry(t, H / 3 - 0.003, D - t * 2), oak[(i + 1) % 3], s * (W / 2 - t / 2), y, 0));
      }
    }
    group.add(mesh(new THREE.BoxGeometry(W - 0.01, 0.012, D - 0.01), oak[1], 0, 0.008, 0));
    for (const x of [-0.15, 0.15]) {
      // front and back only, so nothing crosses the open top
      for (const s of [-1, 1]) group.add(mesh(new THREE.BoxGeometry(0.03, H, 0.004), iron, x, H / 2, s * (D / 2 + 0.001)));
      for (const y of [0.03, 0.1, 0.17]) group.add(mesh(new THREE.SphereGeometry(0.0055, 8, 6), brass[1], x, y, D / 2 + 0.004));
    }
    group.add(mesh(new THREE.BoxGeometry(0.06, 0.07, 0.008), brass[1], 0, H - 0.04, D / 2 + 0.004));
    group.add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.004, 12), iron, 0, H - 0.037, D / 2 + 0.009));
    group.children.at(-1).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) group.add(tube([[s * (W / 2 + 0.002), 0.13, -0.045], [s * (W / 2 + 0.026), 0.1, -0.03], [s * (W / 2 + 0.026), 0.1, 0.03], [s * (W / 2 + 0.002), 0.13, 0.045]], 0.006, iron));

    // barrel lid, hinged at the back: staves round a half circle, solid ends. Each colour of stave has its own
    // length and the ends are set in, so no two colours meet in one plane and show through each other
    const lid = new THREE.Group();
    const R = D / 2;
    for (let i = 0; i < 9; i++) {
      const a = ((i + 0.5) / 9) * Math.PI;
      const stave = mesh(new THREE.BoxGeometry(W - (i % 3) * 0.003, 2 * R * Math.sin(Math.PI / 18) + 0.002, 0.014), oak[i % 3], 0, Math.sin(a) * (R - 0.007), R + Math.cos(a) * (R - 0.007));
      stave.rotation.x = -a;
      lid.add(stave);
    }
    for (const x of [-W / 2 + 0.014, W / 2 - 0.014]) {
      const end = mesh(new THREE.CylinderGeometry(R - 0.004, R - 0.004, 0.014, 28, 1, false, 0, Math.PI), oak[1], x, 0, R);
      end.rotation.z = Math.PI / 2;
      lid.add(end);
    }
    for (const x of [-0.15, 0.15]) {
      const strap = mesh(new THREE.TorusGeometry(R + 0.001, 0.005, 4, 24, Math.PI), iron, x, 0, R);
      strap.rotation.y = Math.PI / 2;
      strap.scale.z = 3;
      lid.add(strap);
    }
    lid.position.set(0, H, -D / 2);
    lid.rotation.x = -OPEN;
    group.add(lid);

    // coins heaped on a rounded mound
    const heap = mesh(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), brass[1], 0, H - 0.055, 0);
    heap.scale.set(W / 2 - 0.024, 0.075, D / 2 - 0.024);
    group.add(heap);
    const coin = new THREE.CylinderGeometry(0.0165, 0.0165, 0.003, 18);
    for (let i = 0; i < 130; i++) {
      const [x, z] = [(rnd() * 2 - 1) * (W / 2 - 0.04), (rnd() * 2 - 1) * (D / 2 - 0.04)];
      const e = Math.min(1, (x / (W / 2 - 0.02)) ** 2 + (z / (D / 2 - 0.02)) ** 2);
      const c = mesh(coin, brass[i % 3], x, H - 0.052 + 0.075 * Math.sqrt(1 - e) + rnd() * 0.004, z);
      c.rotation.set((rnd() - 0.5) * 1.1 + z * 2.5, 0, (rnd() - 0.5) * 1.1 - x * 1.5);
      group.add(c);
    }
    for (const [x, z] of [[0.09, 0.2], [0.13, 0.225], [-0.18, 0.19]]) group.add(mesh(coin, brass[2], x, 0.0025, z));
    bake(group);
    return { active: true };
  },
};
