import * as THREE from 'three';
import { paint, mesh, bake, petal, tube } from '../kit.js';

/*
 * Remembrance Day: one red poppy on the door of the toolpusher's office. Still, with no words.
 */
const AT = [-22.5, 1.66, 25.556];   // m, middle of the flower: its back lies on the door face at z 25.555

export default {
  id: 'remembrance',
  check: { date: '2026-11-11', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const red = paint(0xb3121a, 0.85);
    const deep = paint(0x96101a, 0.9);
    const black = paint(0x17161a, 0.9);
    const green = paint(0x3f5a2e, 0.85);
    // two broad petals behind, two in front across them
    for (const [turn, z, m] of [[Math.PI / 2, 0, deep], [-Math.PI / 2, 0, deep], [0, 0.006, red], [Math.PI, 0.006, red]]) {
      const p = mesh(petal(0.078, 0.13, 0.22, 0.025), m, 0, 0, z);
      p.rotation.z = turn + 0.12;
      group.add(p);
    }
    const heart = mesh(new THREE.SphereGeometry(0.015, 16, 10), black, 0, 0, 0.014);
    heart.scale.z = 0.6;
    group.add(heart);
    for (let i = 0; i < 22; i++) {
      const a = i * 2.4;
      const r = 0.019 + (i % 3) * 0.003;
      group.add(mesh(new THREE.SphereGeometry(0.0022, 6, 5), black, Math.cos(a) * r, Math.sin(a) * r, 0.018));
    }
    group.add(tube([[0, -0.01, 0.002], [0.006, -0.09, 0.006], [0.0, -0.19, 0.004]], 0.0028, green));
    const leaf = mesh(petal(0.085, 0.03, 0.15), green, 0.005, -0.11, 0.004);
    leaf.rotation.z = -0.9;
    group.add(leaf);
    bake(group);
    return { active: true };
  },
};
