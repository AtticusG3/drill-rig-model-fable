import * as THREE from 'three';
import { paint, mesh, bake, petal, tube, sheet } from '../kit.js';

/*
 * Valentine's Day: one red rose in a steel drink bottle on the directional driller's landing, with an
 * envelope leaning on it. Nobody has owned up.
 */
const AT = [-14.69, 0.58, 16.72];   // m, landing corner: the envelope's edge is 20 mm clear of the door's, at x -14.825

export default {
  id: 'valentine',
  check: { date: '2026-02-14', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const steel = paint(0xaeb4b8, 0.3, 0.85);
    const profile = [[0, 0], [0.034, 0], [0.036, 0.004], [0.036, 0.15], [0.031, 0.17], [0.021, 0.182], [0.021, 0.2], [0.019, 0.2], [0.019, 0.17]].map(([r, y]) => new THREE.Vector2(r, y));
    group.add(mesh(new THREE.LatheGeometry(profile, 32), steel));
    group.add(mesh(new THREE.CylinderGeometry(0.0365, 0.0365, 0.05, 32), paint(0x33506b, 0.6), 0, 0.075, 0));

    const green = paint(0x365a33, 0.8);
    const stemTop = [0.022, 0.39, 0.02];
    group.add(tube([[-0.012, 0.06, -0.006], [0.004, 0.2, 0.004], [0.016, 0.31, 0.012], stemTop], 0.0032, green));
    const leaf = petal(0.06, 0.036, 0.12);
    for (const [y, a, tilt] of [[0.25, 0.4, 0.9], [0.29, 3.6, 0.6], [0.325, 5.4, 0.7]]) {
      const l = mesh(leaf, green, 0.01, y, 0.008);
      l.rotation.order = 'YXZ';
      l.rotation.set(tilt, a, 0);
      group.add(l);
    }

    // the flower: petals wound round a bud, opening outward
    const rose = new THREE.Group();
    const reds = [paint(0x8e0f1c, 0.75), paint(0xa31524, 0.75), paint(0xb31c2b, 0.75)];
    rose.add(mesh(new THREE.SphereGeometry(0.013, 14, 10), reds[0], 0, 0.028, 0));
    for (let i = 0; i < 18; i++) {
      const k = i / 17;
      const a = i * 2.4;
      const r = 0.006 + 0.012 * k;
      const h = 0.046 - 0.004 * k;
      const span = 1.15 - 0.2 * k;                 // rad, half the arc a petal wraps
      const p = mesh(sheet((u, v) => {
        const s = (u * 2 - 1) * span * Math.sin(Math.PI * Math.min(1, 0.22 + v * 0.62)) ** 0.6;
        const flare = r + (0.004 + 0.021 * k) * v ** 1.6 + 0.008 * k * Math.max(0, v - 0.75) * 4;
        return [Math.sin(s) * flare, v * h * (1 - 0.1 * (u * 2 - 1) ** 2) - 0.007 * k * Math.max(0, v - 0.8) * 5, Math.cos(s) * flare];
      }, 8, 7), reds[Math.min(2, Math.floor(k * 3))], 0, 0.006 - 0.004 * k, 0);
      p.rotation.y = a;
      rose.add(p);
    }
    for (let i = 0; i < 5; i++) {
      const s = mesh(petal(0.026, 0.009, 0.25), green, 0, 0.003, 0);
      s.rotation.order = 'YXZ';
      s.rotation.set(1.25, i * 1.257, 0);
      rose.add(s);
    }
    rose.position.fromArray(stemTop);
    rose.rotation.set(0.32, 0, -0.16);
    rose.scale.setScalar(1.15);
    group.add(rose);

    // envelope with a wax-red heart
    const env = new THREE.Group();
    env.add(mesh(new THREE.BoxGeometry(0.115, 0.08, 0.003), paint(0xefe6d2, 0.9)));
    const line = paint(0xc8bb9c, 0.9);
    for (const s of [-1, 1]) {
      const fold = mesh(new THREE.BoxGeometry(0.068, 0.0012, 0.001), line, s * 0.0287, 0.0205, 0.002);
      fold.rotation.z = s * 0.56;
      env.add(fold);
    }
    const heart = new THREE.Shape();
    heart.moveTo(0, -0.011);
    heart.bezierCurveTo(-0.018, 0.002, -0.011, 0.014, 0, 0.006);
    heart.bezierCurveTo(0.011, 0.014, 0.018, 0.002, 0, -0.011);
    env.add(mesh(new THREE.ExtrudeGeometry(heart, { depth: 0.002, bevelEnabled: false, curveSegments: 8 }), reds[1], 0, 0.002, 0.0015));
    env.position.set(-0.055, 0.042, 0.05);
    env.rotation.set(-0.25, -0.2, 0.0);
    group.add(env);
    bake(group);
    return { active: true };
  },
};
