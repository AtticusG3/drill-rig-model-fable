import * as THREE from 'three';
import { mulberry32 } from '../../terrain.js';
import { paint, mesh, bake, sheet, tube } from '../kit.js';

/*
 * St Patrick's Day: a galvanised bucket full of shamrock by the MWD unit's steps, with a green ribbon
 * on the handle.
 */
const AT = [-27.55, 0.02, 17.0];    // m, on the gravel beside the landing
const H = 0.26, R0 = 0.105, R1 = 0.15;                    // m, bucket
const SPRIGS = 150;

export default {
  id: 'stpatrick',
  check: { date: '2026-03-17', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const rnd = mulberry32(1703);
    const zinc = paint(0xa9b0b3, 0.42, 0.75);
    const wall = [[0, 0.012], [R0, 0.012], [R0, 0], [R0 + 0.003, 0], [R1, H], [R1 - 0.004, H], [R1 - 0.008, H - 0.03]].map(([r, y]) => new THREE.Vector2(r, y));
    group.add(mesh(new THREE.LatheGeometry(wall, 40), zinc));
    for (const [y, t] of [[H, 0.0055], [H * 0.62, 0.003], [H * 0.3, 0.003]]) {
      const ring = mesh(new THREE.TorusGeometry(R0 + (R1 - R0) * (y / H) + 0.001, t, 6, 40), zinc, 0, y, 0);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
    }
    group.add(mesh(new THREE.CylinderGeometry(R1 - 0.008, R1 - 0.008, 0.01, 32), paint(0x33261b, 1), 0, H - 0.03, 0));
    // handle dropped to the front
    group.add(tube([[-R1 - 0.004, H - 0.02, 0], [-0.13, H - 0.08, 0.1], [0, H - 0.125, 0.152], [0.13, H - 0.08, 0.1], [R1 + 0.004, H - 0.02, 0]], 0.004, zinc));

    const ribbon = paint(0x1f7a3d, 0.5);
    for (const s of [-1, 1]) {
      const loop = mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 18), ribbon, s * 0.028, H - 0.12, 0.16);
      loop.scale.y = 0.65;
      loop.rotation.z = s * 0.3;
      group.add(loop, tube([[0, H - 0.125, 0.16], [s * 0.016, H - 0.16, 0.154], [s * 0.028, H - 0.2, 0.142]], 0.0045, ribbon));
    }
    group.add(mesh(new THREE.SphereGeometry(0.01, 10, 8), ribbon, 0, H - 0.122, 0.162));

    // three heart-shaped leaflets to a stem
    const leaflet = sheet((u, v) => {
      const s = u * 2 - 1;
      const w = 0.0165 * Math.sin(Math.PI * (0.06 + 0.74 * v)) ** 0.8;
      return [s * w, v * 0.027 - 0.0065 * v * v * (1 - Math.abs(s)) ** 1.2, 0.004 * Math.abs(s) * v];
    }, 4, 3);
    const greens = [paint(0x2f7a35, 0.8), paint(0x3c8c3e, 0.8), paint(0x276a30, 0.8), paint(0x55a04c, 0.8)];
    const stalk = paint(0x4c8a44, 0.8);
    for (let i = 0; i < SPRIGS; i++) {
      const f = Math.sqrt((i + 0.5) / SPRIGS);
      const a = i * 2.39996;
      const r = f * (R1 + 0.012);
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const y = H + 0.055 * (1 - f * f) + 0.012 + rnd() * 0.022 - (f > 0.92 ? 0.012 : 0);
      group.add(tube([[x * 0.72, H - 0.03, z * 0.72], [x, y, z]], 0.0011, stalk, { sides: 3, steps: 2 }));
      const head = new THREE.Group();
      const m = greens[Math.floor(rnd() * 4)];
      for (let k = 0; k < 3; k++) {
        const l = mesh(leaflet, m);
        l.rotation.order = 'YXZ';
        l.rotation.set(Math.PI / 2 - 0.16, (k / 3) * Math.PI * 2, 0);
        head.add(l);
      }
      head.position.set(x, y, z);
      head.rotation.set(Math.sin(a) * f * 0.55 + (rnd() - 0.5) * 0.3, rnd() * 6, -Math.cos(a) * f * 0.55 + (rnd() - 0.5) * 0.3, 'XZY');
      head.scale.setScalar(0.85 + rnd() * 0.4);
      group.add(head);
    }
    bake(group);
    return { active: true };
  },
};
