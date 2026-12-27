import * as THREE from 'three';
import { paint, once, mesh, bake } from '../kit.js';

/*
 * Halloween: a carved pumpkin on the top step of the directional driller's office, beside the door and
 * out of the way of anyone using the steps. It is lit by a battery light, because there are no naked
 * flames on a well site.
 */
const AT = [-14.69, 0.58, 16.83];   // m, middle of its base: between the door's edge at x -14.825 and the landing's at -14.55
const R = 0.122;                    // m, radius: the most that fits there with room on both sides
const SQUASH = 0.84;                // height over width
const RIBS = 11;
const WALL = 0.9;                   // inner skin as a share of the outer, for the thickness of the cut edges
const TURN = 0.18;                  // rad, turned a little toward the steps
const GLOW = 0xff9a30;

/** Ribbed pumpkin skin with the face at the middle of the texture. Local +Z is the front. */
function skin(scale) {
  const g = new THREE.SphereGeometry(1, 88, 44, -Math.PI / 2, Math.PI * 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.x, v.z);
    const out = Math.hypot(v.x, v.z);
    const rib = 1 - 0.075 * (1 - Math.abs(Math.cos((a * RIBS) / 2))) ** 1.6 * Math.min(1, out * 1.6);
    const dimple = 0.2 * Math.exp(-(out * out) / 0.05) * Math.sign(v.y);     // hollow at the stalk and the base
    p.setXYZ(i, v.x * rib * R * scale, (v.y * rib - dimple) * R * SQUASH * scale, v.z * rib * R * scale);
  }
  g.computeVertexNormals();
  return g;
}

/** Cut-out mask: white is skin, black is carved away. Drawn in code, 1024 x 512 round the whole pumpkin. */
function carvedMask() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 1024, 512);
  x.fillStyle = '#000';
  const cut = (pts) => { x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(512 + px, 240 + py) : x.moveTo(512 + px, 240 + py))); x.closePath(); x.fill(); };
  cut([[-92, -18], [-58, -82], [-28, -14]]);
  cut([[92, -18], [58, -82], [28, -14]]);
  cut([[-13, 20], [0, -8], [13, 20]]);
  // a plain grin with two teeth left in the top and one in the bottom
  cut([[-116, 34], [-78, 50], [-52, 56], [-52, 74], [-24, 77], [-24, 59], [24, 59], [24, 77], [52, 74], [52, 56], [78, 50], [116, 34], [92, 74], [58, 95], [16, 103], [16, 86], [-16, 86], [-16, 103], [-58, 95], [-92, 74]]);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export default {
  id: 'halloween',
  check: { date: '2026-10-31', hour: 19, seconds: 20 },
  start({ group, clock }) {
    const pumpkin = new THREE.Group();
    pumpkin.position.set(AT[0], AT[1] + R * SQUASH * 0.93, AT[2]);
    pumpkin.rotation.y = TURN;
    group.add(pumpkin);

    const rind = once('pumpkin-rind', () => new THREE.MeshStandardMaterial({ color: 0xc85a12, roughness: 0.48, alphaMap: carvedMask(), alphaTest: 0.5, side: THREE.DoubleSide }));
    const flesh = once('pumpkin-flesh', () => new THREE.MeshStandardMaterial({ color: 0xe0a24a, roughness: 0.8, alphaMap: rind.alphaMap, alphaTest: 0.5, emissive: GLOW, emissiveIntensity: 0, side: THREE.DoubleSide }));
    const inside = once('pumpkin-inside', () => new THREE.MeshStandardMaterial({ color: 0x9a5a1c, roughness: 0.95, emissive: GLOW, emissiveIntensity: 0, side: THREE.BackSide }));
    pumpkin.add(mesh(skin(1), rind));
    const wall = mesh(skin(WALL), flesh);
    const hollow = mesh(skin(WALL * 0.96), inside);
    wall.castShadow = hollow.castShadow = false;
    pumpkin.add(wall, hollow);

    // stalk: a bent, tapering stub with a flared foot
    const green = paint(0x5c6a34, 0.9);
    const top = R * SQUASH * 0.8;
    const lower = mesh(new THREE.CylinderGeometry(0.013, 0.026, 0.035, 7), green, 0, top + 0.012, 0);
    const upper = mesh(new THREE.CylinderGeometry(0.012, 0.0135, 0.04, 7), green, 0.007, top + 0.045, 0);
    upper.rotation.z = -0.38;
    pumpkin.add(lower, upper);
    bake(pumpkin);

    return {
      active: true,
      update() {
        flesh.emissiveIntensity = 0.5 * clock.lights;
        inside.emissiveIntensity = 1.9 * clock.lights;
      },
    };
  },
};
