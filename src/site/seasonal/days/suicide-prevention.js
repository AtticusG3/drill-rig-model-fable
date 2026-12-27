import * as THREE from 'three';
import { paint, once, mesh, bake, face, print } from '../kit.js';

/*
 * World Suicide Prevention Day, 10 September: one small yellow light on the wall of the toolpusher's
 * office, a plain line about checking in on a mate, and Lifeline's number. It stays on and steady all
 * day. It is an overlay, so it runs alongside any other day.
 *
 * 13 11 14 is Lifeline's 24 hour crisis line (lifeline.org.au, checked 27 December 2026).
 */
const AT = [-25.5, 1.64, 25.505];   // m, on the wall between two windows, at eye height
const W = 0.54, H = 0.26;           // m, sign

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
    const sign = face('suicide-prevention', W, H, (x, w, h) => print(x, w, h, '#f4f2ea', [['Worried about a mate?', 0.2, 0.15, '#22282c', 600], ['Just check in on him.', 0.41, 0.15, '#22282c', 500], ['Lifeline 13 11 14', 0.66, 0.165, '#22282c', 700], ['24 hours a day', 0.86, 0.12, '#22282c', 500]]));
    sign.position.z = 0.0115;
    group.add(sign);
    return { active: true, update() { glow.emissiveIntensity = 0.7 + 1.1 * clock.lights; } };
  },
};
