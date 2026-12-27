import * as THREE from 'three';
import { paint, once, mesh, bake, sheet } from '../kit.js';

/*
 * Grandparents Day: an old timber kitchen chair in the shade of the toolpusher's office with a crochet
 * rug folded over its back.
 */
const AT = [-28.5, 0.02, 26.15];    // m, against the wall between two windows
const SEAT = 0.45, W = 0.42, D = 0.4, BACK = 0.9;         // m

/** Granny squares: rings of colour inside a cream border. Drawn in code. */
function crochet() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const x = c.getContext('2d');
  const wool = ['#8f3f4a', '#d6a24a', '#3f6f73', '#7a8f4e', '#a86a3c', '#5b5684'];
  x.fillStyle = '#e9e0c9';
  x.fillRect(0, 0, 512, 1024);
  const S = 128;
  for (let r = 0; r < 8; r++) for (let k = 0; k < 4; k++) {
    const [px, py] = [k * S, r * S];
    for (let ring = 0; ring < 4; ring++) {
      const inset = 9 + ring * 14;
      x.fillStyle = ring === 1 ? '#efe7d3' : wool[(r * 5 + k * 3 + ring) % wool.length];
      x.fillRect(px + inset, py + inset, S - 2 * inset, S - 2 * inset);
    }
    // stitches: short dark gaps round every ring
    x.fillStyle = 'rgba(60,40,30,0.32)';
    for (let ring = 0; ring < 4; ring++) {
      const inset = 9 + ring * 14;
      for (let q = inset + 5; q < S - inset - 3; q += 11) {
        x.fillRect(px + q, py + inset + 3, 4, 8);
        x.fillRect(px + q, py + S - inset - 11, 4, 8);
        x.fillRect(px + inset + 3, py + q, 8, 4);
        x.fillRect(px + S - inset - 11, py + q, 8, 4);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export default {
  id: 'grandparents',
  check: { date: '2026-10-25', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    group.rotation.y = 0.32;
    const wood = paint(0x6e4527, 0.6);
    const worn = paint(0x855a36, 0.65);
    const leg = (x, z, h, lean = 0) => {
      const l = mesh(new THREE.CylinderGeometry(0.017, 0.013, h, 12), wood, x, h / 2, z);
      l.rotation.x = lean;
      group.add(l);
    };
    for (const s of [-1, 1]) {
      leg(s * (W / 2 - 0.03), D / 2 - 0.03, SEAT);
      leg(s * (W / 2 - 0.03), -D / 2 + 0.03, BACK, -0.035);
      const rung = mesh(new THREE.CylinderGeometry(0.009, 0.009, D - 0.06, 8), wood, s * (W / 2 - 0.03), 0.17, 0);
      rung.rotation.x = Math.PI / 2;
      group.add(rung);
    }
    for (const [y, z] of [[0.23, D / 2 - 0.03], [0.2, -D / 2 + 0.035]]) {
      const rung = mesh(new THREE.CylinderGeometry(0.009, 0.009, W - 0.06, 8), wood, 0, y, z);
      rung.rotation.z = Math.PI / 2;
      group.add(rung);
    }
    group.add(mesh(new THREE.BoxGeometry(W, 0.024, D), worn, 0, SEAT, 0));
    group.add(mesh(new THREE.BoxGeometry(W - 0.05, 0.05, D - 0.05), wood, 0, SEAT - 0.035, 0));
    const zb = -D / 2 + 0.015;
    group.add(mesh(new THREE.BoxGeometry(W, 0.075, 0.02), worn, 0, BACK - 0.03, zb));
    group.add(mesh(new THREE.BoxGeometry(W - 0.04, 0.03, 0.016), wood, 0, SEAT + 0.13, zb + 0.012));
    for (const x of [-0.1, 0, 0.1]) group.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 8), wood, x, SEAT + 0.28, zb + 0.006));
    bake(group);

    // the rug: over the top rail, 0.36 m down the front and 0.3 m down the back
    const top = BACK + 0.014;
    const rug = mesh(sheet((u, v) => {
      const s = (v - 0.45) * 0.72;                // m along the cloth from the top rail, front positive
      const r = 0.02;
      const bend = Math.PI * r / 2;
      const x = (u - 0.5) * 0.37;
      const fold = 0.007 * Math.sin(u * 13 + 0.6) * Math.min(1, Math.abs(s) * 6);
      if (Math.abs(s) < bend) { const a = s / r; return [x, top + r * Math.cos(a) - r * 0.2, zb + r * Math.sin(a)]; }
      const d = Math.sign(s);
      return [x * (1 + 0.04 * Math.abs(s)), top - r * 0.2 - (Math.abs(s) - bend), zb + d * (r + 0.004) + fold + (d > 0 ? 0.02 * Math.abs(s) : 0)];
    }, 24, 40), once('crochet', () => new THREE.MeshStandardMaterial({ map: crochet(), roughness: 1 })));
    group.add(rug);
    return { active: true };
  },
};
