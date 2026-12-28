import * as THREE from 'three';
import { paint, mesh, bake, tube } from '../kit.js';

/*
 * Australia Day: a set of cricket stumps beside the car park with a bat leaning on them and a ball.
 */
const AT = [-34.7, 0.02, 33.6];     // m, gravel beside the parked utes
const STUMP_H = 0.711;              // m, laws of cricket
const STUMP_R = 0.0175;             // m
const SPREAD = 0.2286;              // m, outside to outside
const BLADE_W = 0.108, BLADE_L = 0.56, HANDLE = 0.29;     // m, full-size bat

export default {
  id: 'australia',
  check: { date: '2026-01-26', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.5;
    const ash = paint(0xd3b27c, 0.6);
    const willow = paint(0xdcc593, 0.65);
    const black = paint(0x1c1d20, 0.8);
    // spring-back base, because gravel will not take a stump
    group.add(mesh(new THREE.BoxGeometry(0.32, 0.03, 0.09), black, 0, 0.015, 0));
    const step = SPREAD / 2 - STUMP_R;
    for (const i of [-1, 0, 1]) {
      const x = i * step;
      group.add(mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.05, 12), black, x, 0.05, 0));
      group.add(mesh(new THREE.CylinderGeometry(STUMP_R, STUMP_R, STUMP_H - 0.05, 16), ash, x, 0.05 + (STUMP_H - 0.05) / 2, 0));
      group.add(mesh(new THREE.SphereGeometry(STUMP_R, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), ash, x, STUMP_H, 0));
    }
    for (const s of [-1, 1]) {
      const bail = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.105, 10), ash, (s * step) / 2, STUMP_H + 0.02, 0);
      const barrel = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10), ash, (s * step) / 2, STUMP_H + 0.02, 0);
      bail.rotation.z = barrel.rotation.z = Math.PI / 2;
      group.add(bail, barrel);
    }

    // bat: flat face, ridged back, rounded toe and a bound handle
    const bat = new THREE.Group();
    const outline = new THREE.Shape();
    outline.moveTo(-BLADE_W / 2, 0.03);
    outline.quadraticCurveTo(-BLADE_W / 2, 0, 0, 0);
    outline.quadraticCurveTo(BLADE_W / 2, 0, BLADE_W / 2, 0.03);
    outline.lineTo(BLADE_W / 2, BLADE_L - 0.03);
    outline.quadraticCurveTo(BLADE_W / 2, BLADE_L, 0.018, BLADE_L + 0.03);
    outline.lineTo(-0.018, BLADE_L + 0.03);
    outline.quadraticCurveTo(-BLADE_W / 2, BLADE_L, -BLADE_W / 2, BLADE_L - 0.03);
    bat.add(mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.02, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }), willow, 0, 0, -0.01));
    const ridge = mesh(new THREE.CylinderGeometry(0.03, 0.044, BLADE_L - 0.08, 4, 1), willow, 0, BLADE_L / 2, -0.014);
    ridge.scale.z = 0.7;
    bat.add(ridge);
    bat.add(mesh(new THREE.CylinderGeometry(0.0165, 0.0175, HANDLE, 14), paint(0x2b4c8c, 0.9), 0, BLADE_L + 0.02 + HANDLE / 2, 0));
    for (let i = 0; i < 9; i++) {
      const ring = mesh(new THREE.TorusGeometry(0.017, 0.0018, 5, 14), paint(0x24407a, 0.9), 0, BLADE_L + 0.05 + i * 0.029, 0);
      ring.rotation.x = Math.PI / 2;
      bat.add(ring);
    }
    bat.position.set(0.235, 0.0078, 0.1406);     // toe on the gravel, handle resting on the right-hand stump
    bat.rotation.order = 'YXZ';
    bat.rotation.set(-0.2, 0.25, 0.17);
    group.add(bat);

    // ball with a raised seam
    const ball = new THREE.Group();
    ball.add(mesh(new THREE.SphereGeometry(0.036, 24, 16), paint(0x8f1d1d, 0.35)));
    for (const o of [-0.004, 0, 0.004]) ball.add(tube(Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2) * 0.0362, o, Math.sin((i / 16) * Math.PI * 2) * 0.0362]), 0.0009, paint(0xe8dcc0, 0.8), { closed: true, sides: 4 }));
    ball.position.set(-0.2, 0.036, 0.24);
    ball.rotation.set(0.7, 0.2, 0.5);
    group.add(ball);
    bake(group);
    return { active: true };
  },
};
