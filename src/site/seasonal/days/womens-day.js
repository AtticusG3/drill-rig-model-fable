import * as THREE from 'three';
import { paint, mesh, bake, sheet, tube } from '../kit.js';

/*
 * International Women's Day: a string of cloth pennants in purple, white and green, the day's own
 * colours, under the eave of the toolpusher's office.
 */
const FROM = [-31.6, 2.98, 25.62];  // m, front eave, left of the door
const TO = [-23.7, 2.98, 25.62];
const HOOKS = 4;                    // spans between hooks
const SAG = 0.15;                   // m
const FLAGS = 7;                    // to a span
const FLAG_W = 0.2, FLAG_H = 0.25;  // m

export default {
  id: 'womens-day',
  check: { date: '2026-03-08', hour: 10, seconds: 20 },
  start({ group }) {
    const cloth = [paint(0x5b2a86, 0.95), paint(0xf0eee6, 0.95), paint(0x2f7d4a, 0.95)];
    const tape = paint(0xe4e0d4, 0.95);
    const hook = paint(0x7c8286, 0.5, 0.6);
    const at = (f) => {
      const k = (f * HOOKS) % 1;
      return [THREE.MathUtils.lerp(FROM[0], TO[0], f), FROM[1] - SAG * 4 * k * (1 - k), FROM[2]];
    };
    group.add(tube(Array.from({ length: HOOKS * 8 + 1 }, (_, i) => at(i / (HOOKS * 8))), 0.005, tape, { steps: HOOKS * 16 }));
    for (let i = 0; i <= HOOKS; i++) group.add(mesh(new THREE.BoxGeometry(0.02, 0.05, 0.14), hook, THREE.MathUtils.lerp(FROM[0], TO[0], i / HOOKS), FROM[1] + 0.02, FROM[2] - 0.05));
    const n = HOOKS * FLAGS;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = at((i + 0.5) / n);
      const [x0, y0] = at((i + 0.2) / n);
      const [x1, y1] = at((i + 0.8) / n);
      const lift = 0.02 + 0.018 * Math.sin(i * 2.3);       // each one hangs a little differently
      const flag = mesh(sheet((u, v) => {
        const w = (u - 0.5) * FLAG_W * v;
        return [w, (v - 1) * FLAG_H, lift * (1 - v) + 0.012 * Math.sin(u * 5 + i) * (1 - v * 0.5)];
      }, 4, 6), cloth[i % 3], x, y, z);
      flag.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      group.add(flag);
    }
    bake(group);
    return { active: true };
  },
};
