import * as THREE from 'three';
import { paint, mesh, bake, tube, face, print } from '../kit.js';

/*
 * Father's Day: a red steel toolbox with a ribbon and a tag, left by the MWD unit's steps.
 */
const AT = [-25.0, 0.02, 17.0];     // m, on the gravel beside the landing
const W = 0.48, H = 0.2, D = 0.21;  // m, box without the lid
const LID = 0.075;                  // m

export default {
  id: 'fathers',
  check: { date: '2026-09-06', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = -0.22;
    const red = paint(0xa3201c, 0.35, 0.3);
    const steel = paint(0xb9bdbf, 0.3, 0.85);
    const dark = paint(0x2a2c2e, 0.6, 0.3);
    group.add(mesh(new THREE.BoxGeometry(W, H, D), red, 0, H / 2, 0));
    group.add(mesh(new THREE.BoxGeometry(W + 0.006, 0.008, D + 0.006), dark, 0, H, 0));
    // sloping lid
    const s = new THREE.Shape();
    s.moveTo(-D / 2 - 0.004, 0);
    s.lineTo(D / 2 + 0.004, 0);
    s.lineTo(D / 2 + 0.004, 0.02);
    s.lineTo(0.05, LID);
    s.lineTo(-0.05, LID);
    s.lineTo(-D / 2 - 0.004, 0.02);
    s.closePath();
    const lid = mesh(new THREE.ExtrudeGeometry(s, { depth: W + 0.008, bevelEnabled: false }), red, -(W + 0.008) / 2, H + 0.004, 0);
    lid.rotation.y = Math.PI / 2;
    group.add(lid);
    for (const x of [-0.15, 0.15]) {
      group.add(mesh(new THREE.BoxGeometry(0.036, 0.06, 0.008), steel, x, H, D / 2 + 0.006));
      group.add(mesh(new THREE.BoxGeometry(0.026, 0.02, 0.014), steel, x, H - 0.02, D / 2 + 0.01));
      group.add(mesh(new THREE.BoxGeometry(0.02, 0.022, 0.03), steel, x * 0.62, H + LID + 0.012, 0));
    }
    group.add(tube([[-0.093, H + LID + 0.01, 0], [-0.088, H + LID + 0.048, 0], [-0.05, H + LID + 0.056, 0], [0.05, H + LID + 0.056, 0], [0.088, H + LID + 0.048, 0], [0.093, H + LID + 0.01, 0]], 0.0085, dark, { sides: 10 }));

    // broad ribbon round the box, tied in a bow at the front
    const ribbon = paint(0x274b7d, 0.55);
    const rx = 0.0, t = 0.003, rw = 0.034;
    group.add(mesh(new THREE.BoxGeometry(rw, H + 0.02, t), ribbon, rx, H / 2 + 0.01, D / 2 + 0.006));
    group.add(mesh(new THREE.BoxGeometry(rw, H + 0.02, t), ribbon, rx, H / 2 + 0.01, -(D / 2 + 0.006)));
    group.add(mesh(new THREE.BoxGeometry(rw, t, D + 0.012), ribbon, rx, 0.004, 0));            // under the bottom
    const over = mesh(new THREE.BoxGeometry(rw, 0.086, t), ribbon, rx, H + 0.054, 0.082);     // up the slope of the lid
    over.rotation.x = -0.82;
    group.add(over);
    group.add(mesh(new THREE.BoxGeometry(W + 0.012, rw, t), ribbon, 0, 0.1, D / 2 + 0.004));
    group.add(mesh(new THREE.BoxGeometry(W + 0.012, rw, t), ribbon, 0, 0.1, -(D / 2 + 0.004)));
    for (const s of [-1, 1]) group.add(mesh(new THREE.BoxGeometry(t, rw, D + 0.008), ribbon, s * (W / 2 + 0.004), 0.1, 0));
    for (const k of [-1, 1]) {
      const loop = mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 20), ribbon, k * 0.038, 0.108, D / 2 + 0.018);
      loop.scale.set(1.15, 0.7, 0.8);
      loop.rotation.z = k * 0.35;
      const tail = mesh(new THREE.BoxGeometry(0.022, 0.075, t), ribbon, k * 0.026, 0.058, D / 2 + 0.013);
      tail.rotation.z = k * 0.42;
      group.add(loop, tail);
    }
    group.add(mesh(new THREE.SphereGeometry(0.014, 12, 8), ribbon, 0, 0.104, D / 2 + 0.018));
    bake(group);

    const tag = face('fathers', 0.1, 0.06, (x, w, h) => print(x, w, h, '#e9dcbd', [['For Dad', 0.5, 0.36, '#2a2c2e', 700]]), { px: 256 });
    tag.position.set(0.12, 0.125, D / 2 + 0.013);
    tag.rotation.set(-0.06, 0, -0.14);
    group.add(tag);
    return { active: true };
  },
};
