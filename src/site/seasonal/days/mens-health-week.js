import * as THREE from 'three';
import { paint, mesh, bake, face, print, tube } from '../kit.js';

/*
 * Men's Health Week: a folding A-frame sign near the toolpusher's steps with a plain nudge to book a
 * check-up.
 */
const AT = [-24.35, 0.02, 27.15];   // m, on the gravel left of the steps, clear of the way in
const W = 0.56, H = 0.86;           // m, one panel
const LEAN = 0.2;                   // rad

export default {
  id: 'mens-health-week',
  check: { date: '2026-06-16', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.16;
    const frame = paint(0x2f5f7a, 0.55);
    const steel = paint(0x9fa5a8, 0.4, 0.75);
    const foot = Math.sin(LEAN) * H;
    for (const s of [-1, 1]) {
      const panel = new THREE.Group();
      panel.add(mesh(new THREE.BoxGeometry(W - 0.03, H - 0.09, 0.008), paint(0xe9ebe6, 0.7), 0, H / 2 + 0.03, 0));
      for (const x of [-1, 1]) panel.add(mesh(new THREE.BoxGeometry(0.03, H, 0.026), frame, x * (W / 2 - 0.015), H / 2, 0));
      for (const y of [0.075, H - 0.015]) panel.add(mesh(new THREE.BoxGeometry(W - 0.06, 0.03, 0.026), frame, 0, y, 0));
      panel.position.z = s * foot;
      panel.rotation.x = -s * LEAN;
      group.add(panel);
      group.add(tube([[s * (W / 2 + 0.004), 0.32, -foot * 0.62], [s * (W / 2 + 0.004), 0.29, 0], [s * (W / 2 + 0.004), 0.32, foot * 0.62]], 0.004, steel));
      const hinge = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.07, 10), steel, s * 0.17, Math.cos(LEAN) * H + 0.002, 0);
      hinge.rotation.z = Math.PI / 2;
      group.add(hinge);
    }
    bake(group);

    const sign = face('mens-health-week', W - 0.06, H - 0.12, (x, w, h) => {
      print(x, w, h, '#f2f3ee', [
        ['Been putting off', 0.4, 0.07], ['that check-up?', 0.485, 0.07], ['Book it this week.', 0.66, 0.072, '#2f5f7a', 700], ['Your body needs', 0.83, 0.05, '#4a5358', 500], ['servicing too.', 0.89, 0.05, '#4a5358', 500],
      ]);
      x.fillStyle = '#2f5f7a';
      x.fillRect(0, 0, w, h * 0.28);
      x.fillStyle = '#ffffff';
      x.font = `700 ${Math.round(h * 0.085)}px "Segoe UI", Arial, sans-serif`;
      x.fillText("Men's", w / 2, h * 0.095);
      x.fillText('Health Week', w / 2, h * 0.19);
    });
    const holder = new THREE.Group();
    holder.position.z = foot;
    holder.rotation.x = -LEAN;
    sign.position.set(0, H / 2 + 0.03, 0.0055);
    holder.add(sign);
    group.add(holder);
    return { active: true };
  },
};
