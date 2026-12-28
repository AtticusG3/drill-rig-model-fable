import * as THREE from 'three';
import { paint, mesh, bake, loft, card, print } from '../kit.js';

/*
 * Programmers' Day, day 256 of the year: a rubber duck, the best debugging tool there is, on a small
 * shelf under the MWD unit's window, with the day number in hexadecimal.
 */
const AT = [-28.9, 1.36, 16.6];     // m, middle of the shelf, under the window by the door

export default {
  id: 'programmers',
  check: { date: '2026-09-13', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const steel = paint(0x8f9699, 0.45, 0.7);
    group.add(mesh(new THREE.BoxGeometry(0.56, 0.018, 0.18), paint(0xa98658, 0.7), 0, 0, 0));
    for (const x of [-0.21, 0.21]) {
      group.add(mesh(new THREE.BoxGeometry(0.02, 0.1, 0.008), steel, x, -0.055, -0.084));
      const arm = mesh(new THREE.BoxGeometry(0.02, 0.008, 0.155), steel, x, -0.05, -0.02);
      arm.rotation.x = -0.6;
      group.add(arm);
    }

    const yellow = paint(0xf2c21a, 0.38);
    const orange = paint(0xe07a1c, 0.4);
    const duck = new THREE.Group();
    // body from tail to breast along +Z, head on top
    duck.add(mesh(loft([
      { z: -0.07, y: 0.056, w: 0.004, h: 0.004 }, { z: -0.062, y: 0.05, w: 0.014, h: 0.01 }, { z: -0.045, y: 0.036, w: 0.032, h: 0.024 }, { z: -0.02, y: 0.03, w: 0.044, h: 0.03 },
      { z: 0.012, y: 0.029, w: 0.046, h: 0.029 }, { z: 0.038, y: 0.031, w: 0.036, h: 0.027 }, { z: 0.053, y: 0.034, w: 0.018, h: 0.016 }, { z: 0.057, y: 0.035, w: 0.003, h: 0.003 },
    ], 28), yellow));
    const head = mesh(new THREE.SphereGeometry(0.031, 26, 18), yellow, 0, 0.079, 0.022);
    head.scale.set(0.96, 0.98, 1);
    duck.add(head);
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.SphereGeometry(1, 16, 10), yellow, s * 0.042, 0.037, -0.012);
      wing.scale.set(0.009, 0.017, 0.031);
      wing.rotation.set(0.32, s * 0.12, 0);
      duck.add(wing);
      const white = mesh(new THREE.SphereGeometry(0.0062, 12, 8), paint(0xf6f4ec, 0.3), s * 0.0135, 0.088, 0.047);
      const pupil = mesh(new THREE.SphereGeometry(0.0038, 10, 8), paint(0x141416, 0.2), s * 0.0145, 0.0885, 0.0512);
      duck.add(white, pupil);
    }
    for (const [y, tilt] of [[0.0765, -0.16], [0.0725, 0.16]]) {
      const bill = mesh(new THREE.SphereGeometry(1, 16, 8), orange, 0, y, 0.056);
      bill.scale.set(0.0145, 0.0036, 0.0145);
      bill.rotation.x = tilt;
      duck.add(bill);
    }
    duck.scale.setScalar(1.2);
    duck.position.set(-0.1, 0.008, 0.0);
    duck.rotation.y = 0.45;
    group.add(duck);
    group.add(mesh(new THREE.BoxGeometry(0.17, 0.008, 0.022), paint(0x6b4a2a, 0.7), 0.14, 0.013, 0.02));

    const note = card('programmers', 0.16, 0.1, 0x1b2430, (x, w, h) => {
      print(x, w, h, '#1b2430', [['Day 0x100', 0.42, 0.23, '#8fe0a0', 700], ['Explain it to the duck', 0.76, 0.13, '#c9d3dc', 500]]);
    });
    note.position.set(0.14, 0.063, 0.015);
    note.rotation.x = -0.16;
    group.add(note);
    bake(group);
    return { active: true };
  },
};
