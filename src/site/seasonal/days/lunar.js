import * as THREE from 'three';
import { paint, once, mesh, bake, tube } from '../kit.js';

/*
 * Lunar New Year: a pair of red silk lanterns with gold caps and tassels, one each side of the
 * toolpusher's door. They glow softly after dark and cast no light.
 */
const HANG = [[-23.18, 25.95], [-21.82, 25.95]];          // m, x and z of the two lanterns, clear of anyone on the steps
const EAVE = 3.12;                  // m, bracket height on the wall
const Y = 2.66;                     // m, middle of the lantern
const R = 0.17, HALF = 0.125;       // m, widest radius and half height
const RIBS = 20;

export default {
  id: 'lunar',
  check: { date: '2027-02-06', hour: 19, seconds: 20 },
  start({ group, clock }) {
    const silk = once('lantern-silk', () => new THREE.MeshStandardMaterial({ color: 0xb5141a, roughness: 0.62, emissive: 0xe0301a, emissiveIntensity: 0 }));
    const gold = paint(0xcfa03a, 0.32, 0.8);
    const thread = paint(0xd8a62c, 0.85);
    const iron = paint(0x3a3d40, 0.55, 0.5);
    const profile = Array.from({ length: 17 }, (_, i) => {
      const f = (i / 16) * 2 - 1;
      return new THREE.Vector2(R * Math.sqrt(1 - (f * 0.86) ** 2), f * HALF);
    });
    const skin = new THREE.LatheGeometry(profile, RIBS * 4);
    const p = skin.attributes.position;
    for (let i = 0; i < p.count; i++) {           // silk pulls in between the ribs
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const k = 1 - 0.028 * Math.abs(Math.sin((a * RIBS) / 2));
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    skin.computeVertexNormals();
    const cap = profile[0].x;
    for (const [x, z] of HANG) {
      const l = new THREE.Group();
      l.add(mesh(skin, silk));
      for (let i = 0; i < RIBS; i++) {
        const a = (i / RIBS) * Math.PI * 2;
        l.add(tube(profile.filter((_, j) => j % 2 === 0).map((q) => [Math.cos(a) * (q.x + 0.0008), q.y, Math.sin(a) * (q.x + 0.0008)]), 0.0011, thread, { sides: 4, steps: 16 }));
      }
      for (const s of [-1, 1]) {
        l.add(mesh(new THREE.CylinderGeometry(cap + 0.004, cap + 0.004, 0.026, 32), gold, 0, s * (HALF + 0.009), 0));
        l.add(mesh(new THREE.CylinderGeometry(cap * 0.72, cap * 0.72, 0.012, 28), gold, 0, s * (HALF + 0.026), 0));
      }
      // tassel: a knot and a skirt of threads
      l.add(mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.05, 6), thread, 0, -HALF - 0.055, 0));
      l.add(mesh(new THREE.SphereGeometry(0.013, 12, 8), gold, 0, -HALF - 0.082, 0));
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        l.add(tube([[Math.cos(a) * 0.006, -HALF - 0.09, Math.sin(a) * 0.006], [Math.cos(a) * 0.013, -HALF - 0.13, Math.sin(a) * 0.013], [Math.cos(a) * 0.015, -HALF - 0.2, Math.sin(a) * 0.015]], 0.0017, thread, { sides: 4, steps: 4 }));
      }
      l.position.set(x, Y, z);
      group.add(l);
      // cord up to a bracket on the wall under the eave
      group.add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, EAVE - Y - HALF - 0.03, 6), iron, x, (EAVE + Y + HALF + 0.03) / 2, z));
      group.add(mesh(new THREE.BoxGeometry(0.018, 0.018, z - 25.5), iron, x, EAVE, (z + 25.5) / 2));
      group.add(mesh(new THREE.BoxGeometry(0.05, 0.09, 0.012), iron, x, EAVE - 0.02, 25.506));
    }
    bake(group);
    return { active: true, update() { silk.emissiveIntensity = 0.34 * clock.lights; } };
  },
};
