import * as THREE from 'three';
import { paint, mesh, bake, loft, tube } from '../kit.js';

/*
 * April Fools' Day: a plastic lawn flamingo has moved in by the toolpusher's office. It stands against
 * the wall, off every path, and looks like nothing on a rig that could be broken or dangerous.
 */
const AT = [-31.1, 0.02, 26.3];     // m, gravel at the far end of the office front

export default {
  id: 'aprilfools',
  check: { date: '2026-04-01', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.35;
    const pink = paint(0xe8718f, 0.42);
    const deep = paint(0xd95578, 0.45);
    const wire = paint(0x4a4e50, 0.5, 0.6);
    // two bent wire legs pushed into the ground
    for (const s of [-1, 1]) group.add(tube([[-0.01 + s * 0.035, 0, s * 0.03], [-0.01 + s * 0.03, 0.25, s * 0.03], [-0.01 + s * 0.015, 0.5, s * 0.025]], 0.0045, wire));

    // body, tail to chest along +X
    const body = mesh(loft([
      { z: -0.25, y: 0.05, w: 0.004, h: 0.006 }, { z: -0.2, y: 0.045, w: 0.03, h: 0.025 }, { z: -0.12, y: 0.02, w: 0.068, h: 0.062 },
      { z: -0.02, y: 0, w: 0.092, h: 0.092 }, { z: 0.08, y: 0.005, w: 0.088, h: 0.092 }, { z: 0.15, y: 0.025, w: 0.06, h: 0.07 }, { z: 0.19, y: 0.05, w: 0.03, h: 0.036 },
    ], 28), pink, 0, 0.56, 0);
    body.rotation.y = Math.PI / 2;
    group.add(body);
    // moulded wing feathers on each side
    for (const s of [-1, 1]) for (let r = 0; r < 3; r++) {
      const f = mesh(new THREE.SphereGeometry(1, 16, 10), r % 2 ? pink : deep, 0.02 - r * 0.062, 0.575 - r * 0.012, s * (0.08 - r * 0.014));
      f.scale.set(0.085 - r * 0.008, 0.055 - r * 0.009, 0.018);
      f.rotation.set(0, s * 0.16, 0.12);
      group.add(f);
    }
    // S-shaped neck, head and hooked beak
    const neck = [[0.16, 0.6, 0], [0.225, 0.66, 0], [0.225, 0.76, 0], [0.16, 0.84, 0], [0.145, 0.93, 0], [0.2, 0.985, 0], [0.245, 0.965, 0]];
    group.add(tube(neck, 0.021, pink, { sides: 14, steps: 48 }));
    const head = mesh(new THREE.SphereGeometry(1, 18, 12), pink, 0.243, 0.963, 0);
    head.scale.set(0.038, 0.03, 0.026);
    head.rotation.z = -0.5;
    group.add(head);
    const beak = (pts, r, m) => pts.slice(1).forEach((b, i) => {
      const [p, q] = [new THREE.Vector3(...pts[i], 0), new THREE.Vector3(...b, 0)];
      const c = mesh(new THREE.CylinderGeometry(r[i + 1], r[i], p.distanceTo(q) + 0.002, 12), m);
      c.position.copy(p).lerp(q, 0.5);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
      group.add(c);
    });
    beak([[0.268, 0.95], [0.295, 0.926], [0.306, 0.905]], [0.018, 0.0145, 0.013], paint(0xf0d9b0, 0.5));
    beak([[0.306, 0.905], [0.308, 0.882], [0.3, 0.862]], [0.013, 0.01, 0.003], paint(0x1d1d20, 0.4));
    for (const s of [-1, 1]) group.add(mesh(new THREE.SphereGeometry(0.0048, 10, 8), paint(0x141416, 0.2), 0.253, 0.971, s * 0.0235));
    bake(group);
    return { active: true };
  },
};
