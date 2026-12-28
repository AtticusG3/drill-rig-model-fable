import * as THREE from 'three';
import { paint, mesh, bake, tube } from '../kit.js';

/*
 * Pi Day: a pie cooling on a folding table outside the toolpusher's office, with the Greek letter in
 * pastry on the lid.
 */
const AT = [-30.0, 0.02, 26.25];    // m, against the wall under a window
const TOP = 0.72;                   // m, table height
const PIE_R = 0.125;                // m

export default {
  id: 'pi',
  check: { date: '2026-03-14', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const white = paint(0xe2e2dc, 0.6);
    const steel = paint(0x8d9396, 0.4, 0.75);
    group.add(mesh(new THREE.BoxGeometry(0.76, 0.028, 0.5), white, 0, TOP - 0.014, 0));
    for (const s of [-1, 1]) {
      group.add(tube([[s * 0.34, 0.012, -0.21], [s * 0.3, TOP - 0.03, 0.17]], 0.011, steel, { sides: 10 }));
      group.add(tube([[s * 0.32, 0.012, 0.21], [s * 0.28, TOP - 0.03, -0.17]], 0.011, steel, { sides: 10 }));
    }
    for (const z of [-0.21, 0.21]) {
      const bar = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.67, 10), steel, 0, 0.012, z);
      bar.rotation.z = Math.PI / 2;
      group.add(bar);
    }
    // checked tea towel under the pie: a grid of thin strips
    const cloth = paint(0xf2efe6, 0.95);
    const check = paint(0x3f6f9a, 0.95);
    group.add(mesh(new THREE.BoxGeometry(0.44, 0.003, 0.36), cloth, 0, TOP + 0.0015, 0.02));
    for (let i = 0; i < 8; i++) group.add(mesh(new THREE.BoxGeometry(0.014, 0.0012, 0.36), check, -0.19 + i * 0.054, TOP + 0.0034, 0.02));
    for (let i = 0; i < 6; i++) group.add(mesh(new THREE.BoxGeometry(0.44, 0.0012, 0.014), check, 0, TOP + 0.0039, -0.12 + i * 0.056));

    const pie = new THREE.Group();
    const dish = paint(0xb7bcbe, 0.35, 0.8);
    const crust = [paint(0xc98f45, 0.8), paint(0xb97a33, 0.82), paint(0xd9a557, 0.8)];
    const side = [[0, 0.002], [PIE_R - 0.03, 0.002], [PIE_R + 0.004, 0.034], [PIE_R + 0.012, 0.034]].map(([r, y]) => new THREE.Vector2(r, y));
    pie.add(mesh(new THREE.LatheGeometry(side, 48), dish));
    const lid = mesh(new THREE.SphereGeometry(1, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2), crust[0], 0, 0.032, 0);
    lid.scale.set(PIE_R - 0.004, 0.026, PIE_R - 0.004);
    pie.add(lid);
    for (let i = 0; i < 34; i++) {                  // crimped edge
      const a = (i / 34) * Math.PI * 2;
      const c = mesh(new THREE.SphereGeometry(0.0125, 10, 7), crust[i % 3], Math.cos(a) * PIE_R, 0.038, Math.sin(a) * PIE_R);
      c.scale.set(1.15, 0.7, 0.72);
      c.rotation.y = -a + 0.5;
      pie.add(c);
    }
    // the letter, laid on the dome in rolled pastry
    const on = (x, z) => [x, 0.0325 + 0.026 * Math.sqrt(Math.max(0, 1 - (x * x + z * z) / (PIE_R - 0.004) ** 2)) + 0.003, z];
    const roll = (pts, r) => pie.add(tube(pts.map(([x, z]) => on(x, z)), r, crust[1], { sides: 10, steps: 24 }));
    roll([[-0.063, -0.022], [-0.048, -0.038], [-0.01, -0.037], [0.03, -0.037], [0.064, -0.042]], 0.0085);
    roll([[-0.022, -0.036], [-0.025, 0.0], [-0.032, 0.035], [-0.044, 0.055]], 0.0085);
    roll([[0.024, -0.036], [0.022, 0.0], [0.024, 0.036], [0.038, 0.052], [0.053, 0.044]], 0.0085);
    pie.position.set(0, TOP + 0.0045, 0.03);
    pie.scale.setScalar(1.15);
    group.add(pie);

    // cake slice beside it
    const blade = mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.002, 3), steel, 0.27, TOP + 0.003, 0.03);
    blade.scale.z = 1.7;
    group.add(blade, mesh(new THREE.BoxGeometry(0.018, 0.012, 0.11), paint(0x5b3a22, 0.6), 0.27, TOP + 0.008, -0.055));
    bake(group);
    return { active: true };
  },
};
