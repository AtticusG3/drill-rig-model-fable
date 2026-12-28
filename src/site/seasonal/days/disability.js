import * as THREE from 'three';
import { paint, mesh, bake, face, print } from '../kit.js';

/*
 * International Day of People with Disability: an accessible parking bay sign at the head of the free
 * bay beside the site utes. It is the real thing, not a decoration.
 */
const AT = [-34.9, 0.02, 28.7];     // m, end of the row of parked utes, clear of the windsock and toilets
const POST_H = 2.05;                // m
const W = 0.45, H = 0.6;            // m, sign plate
const BLUE = '#1b4f9c';

/** The access symbol, drawn as a person in a wheelchair in plain strokes. */
function symbol(x, cx, cy, s) {
  x.strokeStyle = '#ffffff';
  x.fillStyle = '#ffffff';
  x.lineCap = 'round';
  x.lineJoin = 'round';
  x.beginPath();
  x.arc(cx - 0.08 * s, cy - 0.41 * s, 0.075 * s, 0, Math.PI * 2);
  x.fill();
  x.lineWidth = 0.085 * s;
  x.beginPath();
  x.moveTo(cx - 0.07 * s, cy - 0.27 * s);
  x.lineTo(cx - 0.05 * s, cy + 0.05 * s);
  x.lineTo(cx + 0.19 * s, cy + 0.05 * s);
  x.lineTo(cx + 0.3 * s, cy + 0.34 * s);
  x.lineTo(cx + 0.4 * s, cy + 0.31 * s);
  x.stroke();
  x.lineWidth = 0.06 * s;
  x.beginPath();
  x.moveTo(cx - 0.06 * s, cy - 0.12 * s);
  x.lineTo(cx + 0.15 * s, cy - 0.12 * s);
  x.stroke();
  x.beginPath();
  x.arc(cx - 0.02 * s, cy + 0.17 * s, 0.25 * s, 0.32, Math.PI * 1.36);
  x.stroke();
}

export default {
  id: 'disability',
  check: { date: '2026-12-03', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const steel = paint(0x9da3a6, 0.45, 0.7);
    group.add(mesh(new THREE.BoxGeometry(0.42, 0.09, 0.42), paint(0x9c9a94, 0.95), 0, 0.045, 0));
    group.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, POST_H, 16), steel, 0, POST_H / 2 + 0.05, 0));
    group.add(mesh(new THREE.SphereGeometry(0.027, 12, 8), steel, 0, POST_H + 0.05, 0));
    group.add(mesh(new THREE.BoxGeometry(W, H, 0.006), steel, 0, POST_H - 0.32, 0.034));
    for (const dy of [-0.18, 0.18]) {
      const clamp = mesh(new THREE.TorusGeometry(0.029, 0.006, 6, 16), steel, 0, POST_H - 0.32 + dy, 0);
      clamp.rotation.x = Math.PI / 2;
      group.add(clamp);
    }
    bake(group);
    const front = face('disability', W - 0.012, H - 0.012, (x, w, h) => {
      print(x, w, h, BLUE, [['RESERVED', 0.1, 0.085, '#ffffff', 700], ['Accessible parking', 0.8, 0.065, '#ffffff', 600], ['Permit holders', 0.89, 0.05, '#ffffff', 400]]);
      symbol(x, w / 2, h * 0.45, h * 0.5);
      x.strokeStyle = '#ffffff';
      x.lineWidth = w * 0.012;
      x.strokeRect(w * 0.03, w * 0.03, w * 0.94, h - w * 0.06);
    }, { roughness: 0.5 });
    front.position.set(0, POST_H - 0.32, 0.0375);
    group.add(front);
    return { active: true };
  },
};
