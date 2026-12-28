import * as THREE from 'three';
import { paint, mesh, bake, loft, tube } from '../kit.js';

/*
 * Leap Day: a green tree frog on the wall by the directional driller's door, where the light brings the
 * insects. A real one, life size, holding on with its toe pads.
 */
const AT = [-16.32, 1.62, 16.505];  // m, on the wall between the window and the door

export default {
  id: 'leapday',
  check: { date: '2028-02-29', hour: 19, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.z = 0.38;            // climbing up and to the left
    const green = paint(0x5f9c33, 0.38);
    const light = paint(0x74ad42, 0.4);
    const cream = paint(0xe6e2c4, 0.5);
    // body with the back outward: length runs up the wall, so the loft's z becomes y
    const body = mesh(loft([
      { z: -0.046, y: 0, w: 0.006, h: 0.005 }, { z: -0.04, y: 0, w: 0.016, h: 0.011 }, { z: -0.022, y: 0.001, w: 0.0235, h: 0.0155 }, { z: 0.0, y: 0.002, w: 0.025, h: 0.0175 },
      { z: 0.018, y: 0.002, w: 0.0225, h: 0.016 }, { z: 0.032, y: 0.001, w: 0.022, h: 0.0145 }, { z: 0.044, y: -0.001, w: 0.0165, h: 0.0105 }, { z: 0.0505, y: -0.002, w: 0.006, h: 0.004 },
    ], 28), green, 0, 0, 0.0165);
    body.rotation.x = -Math.PI / 2;
    body.scale.y = -1;                  // back away from the wall
    body.scale.x = -1;
    group.add(body);
    for (const s of [-1, 1]) {
      // eye with a flat pupil, on a raised lid
      group.add(mesh(new THREE.SphereGeometry(0.0072, 14, 10), light, s * 0.0155, 0.032, 0.0275));
      const iris = mesh(new THREE.SphereGeometry(0.0058, 14, 10), paint(0xc8a53a, 0.2), s * 0.0185, 0.0335, 0.0292);
      const pupil = mesh(new THREE.SphereGeometry(0.0042, 12, 8), paint(0x121212, 0.15), s * 0.0212, 0.0342, 0.0308);
      pupil.scale.set(0.7, 0.45, 1);
      group.add(iris, pupil);
      const lip = mesh(new THREE.SphereGeometry(1, 12, 8), cream, s * 0.0165, 0.029, 0.0115);
      lip.scale.set(0.006, 0.014, 0.003);
      lip.rotation.z = s * 0.35;
      group.add(lip);

      // back leg folded at the flank, front leg reaching up
      const back = [[s * 0.013, -0.036, 0.013], [s * 0.043, -0.02, 0.0125], [s * 0.025, -0.052, 0.009], [s * 0.044, -0.07, 0.005]];
      const front = [[s * 0.019, 0.02, 0.0115], [s * 0.038, 0.012, 0.011], [s * 0.043, 0.034, 0.005]];
      const limb = (pts, r0, r1) => pts.slice(1).forEach((q, i) => {
        const [a, b] = [new THREE.Vector3(...pts[i]), new THREE.Vector3(...q)];
        const k = (n) => r0 + (r1 - r0) * (n / (pts.length - 1));
        const c = mesh(new THREE.CylinderGeometry(k(i + 1), k(i), a.distanceTo(b), 12), green);
        c.position.copy(a).lerp(b, 0.5);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        group.add(c, mesh(new THREE.SphereGeometry(k(i + 1), 12, 8), green, ...q));
      });
      limb(back, 0.0095, 0.0036);
      limb(front, 0.0062, 0.0034);
      // fingers and toes with round pads
      const toes = (at, dir, n, len) => {
        for (let i = 0; i < n; i++) {
          const a = dir + (i - (n - 1) / 2) * 0.48;
          const tip = [at[0] + Math.cos(a) * len, at[1] + Math.sin(a) * len, 0.0022];
          group.add(tube([at, tip], 0.0016, light, { sides: 6, steps: 2 }));
          const pad = mesh(new THREE.SphereGeometry(0.0036, 10, 8), light, ...tip);
          pad.scale.z = 0.5;
          group.add(pad);
        }
      };
      toes(back[3], s > 0 ? -0.75 : Math.PI + 0.75, 5, 0.017);
      toes(front[2], s > 0 ? 1.15 : Math.PI - 1.15, 4, 0.014);
    }
    bake(group);
    return { active: true };
  },
};
