import * as THREE from 'three';
import { paint, once, mesh, bake, face, print } from '../kit.js';

/*
 * May the 4th: the rubbish bin by the toolpusher's steps has a domed lid, stubby feet and one round
 * window, so it could pass for a small robot. It is our own shape and copies no film character.
 */
const AT = [-21.25, 0.02, 26.12];   // m, on the gravel to the right of the steps
const R = 0.2, H = 0.5;             // m, drum

export default {
  id: 'may4',
  check: { date: '2026-05-04', hour: 10, seconds: 20 },
  start({ group, clock }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.12;
    const zinc = paint(0xa4abae, 0.45, 0.7);
    const ochre = paint(0xc98a2b, 0.55);
    const dark = paint(0x2b2f32, 0.6, 0.2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      group.add(mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.07, 14), dark, Math.cos(a) * 0.15, 0.035, Math.sin(a) * 0.15));
    }
    const base = 0.07;
    group.add(mesh(new THREE.CylinderGeometry(R, R, H, 40), zinc, 0, base + H / 2, 0));
    for (const y of [0.03, 0.17, H - 0.17, H - 0.02]) {
      const rib = mesh(new THREE.TorusGeometry(R, 0.007, 8, 40), zinc, 0, base + y, 0);
      rib.rotation.x = Math.PI / 2;
      group.add(rib);
    }
    group.add(mesh(new THREE.CylinderGeometry(R + 0.002, R + 0.002, 0.045, 40), ochre, 0, base + H - 0.07, 0));
    // lid: a low dome with a rim, a push flap and a knob
    const lid = base + H + 0.012;
    group.add(mesh(new THREE.CylinderGeometry(R + 0.012, R + 0.012, 0.03, 40), dark, 0, lid, 0));
    const dome = mesh(new THREE.SphereGeometry(R + 0.004, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), zinc, 0, lid + 0.014, 0);
    dome.scale.y = 0.72;
    group.add(dome);
    group.add(mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.03, 16), ochre, 0, lid + 0.165, 0));
    // the round window sits in a collar on the front of the dome
    const eye = new THREE.Group();
    const collar = mesh(new THREE.CylinderGeometry(0.047, 0.052, 0.06, 28), dark);
    collar.rotation.x = Math.PI / 2;
    eye.add(collar);
    eye.position.set(0, lid + 0.075, R - 0.035);
    eye.rotation.x = -0.12;
    group.add(eye);
    // small arms: the lifting handles
    for (const s of [-1, 1]) {
      const h = mesh(new THREE.TorusGeometry(0.045, 0.009, 8, 18, Math.PI), dark, s * R, base + 0.33, 0);
      h.rotation.set(0, 0, -s * Math.PI / 2);
      group.add(h);
    }
    bake(group);
    const lens = once('bin-lens', () => new THREE.MeshStandardMaterial({ color: 0x14364a, roughness: 0.08, metalness: 0.3, emissive: 0x5cc4e8, emissiveIntensity: 0.05 }));
    const glass = mesh(new THREE.SphereGeometry(0.038, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens, 0, lid + 0.079, R - 0.006);
    glass.scale.y = 0.35;
    glass.rotation.x = Math.PI / 2 - 0.12;
    glass.castShadow = false;
    group.add(glass);
    const label = face('may4', 0.16, 0.07, (x, w, h) => print(x, w, h, '#a4abae', [['BIN 04', 0.52, 0.62, '#23282b', 800]]), { px: 256, roughness: 0.5 });
    label.position.set(0, base + 0.25, R + 0.003);
    group.add(label);
    return { active: true, update() { lens.emissiveIntensity = 0.05 + 0.5 * clock.lights; } };
  },
};
