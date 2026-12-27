import * as THREE from 'three';
import { paint, once, mesh, bake, face, print } from '../kit.js';

/*
 * World Suicide Prevention Day, 10 September: one small yellow light on the wall of the toolpusher's
 * office and a plain line asking how people are going. It stays on and steady all day. It is an
 * overlay, so it runs alongside any other day.
 */
const AT = [-25.5, 1.64, 25.505];   // m, on the wall between two windows, at eye height
const W = 0.46, H = 0.2;            // m, sign

export default {
  id: 'suicide-prevention',
  check: { date: '2026-09-10', hour: 19, seconds: 20 },
  start({ group, clock }) {
    group.position.fromArray(AT);
    const grey = paint(0x5d6468, 0.55, 0.4);
    group.add(mesh(new THREE.BoxGeometry(W + 0.02, H + 0.02, 0.012), grey, 0, 0, 0.004));
    // small round bulkhead fitting above the sign
    const plate = mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.022, 32), grey, 0, 0.225, 0.011);
    plate.rotation.x = Math.PI / 2;
    group.add(plate);
    bake(group);
    const glow = once('yellow-light', () => new THREE.MeshStandardMaterial({ color: 0xe8b62a, roughness: 0.35, emissive: 0xffc21f, emissiveIntensity: 1 }));
    const lamp = mesh(new THREE.SphereGeometry(0.05, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), glow, 0, 0.225, 0.02);
    lamp.rotation.x = Math.PI / 2;
    lamp.scale.y = 0.75;
    lamp.castShadow = false;
    group.add(lamp);
    const sign = face('suicide-prevention', W, H, (x, w, h) => print(x, w, h, '#f4f2ea', [['How are you going?', 0.36, 0.24, '#22282c', 600], ['Come in for a talk, any time.', 0.7, 0.14, '#22282c', 500]]));
    sign.position.z = 0.0115;
    group.add(sign);
    return { active: true, update() { glow.emissiveIntensity = 0.7 + 1.1 * clock.lights; } };
  },
};
