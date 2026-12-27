import * as THREE from 'three';
import { paint, once, mesh, bake, sheet } from '../kit.js';

/*
 * Towel Day: somebody knows where their towel is. It hangs from a peg rail on the MWD unit, between the
 * window and the door.
 */
const AT = [-27.6, 1.86, 16.52];    // m, middle of the rail on the front wall
const PEGS = [-0.33, -0.11, 0.11, 0.33];
const W = 0.52, L = 0.98;           // m, towel, hung from two pegs

function stripes() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#e8e0cc';
  x.fillRect(0, 0, 256, 512);
  const band = (y, h, col) => { x.fillStyle = col; x.fillRect(0, y, 256, h); };
  for (const [y, h, col] of [[28, 26, '#2a6f7c'], [62, 8, '#d08a3a'], [400, 8, '#d08a3a'], [416, 38, '#2a6f7c'], [462, 8, '#d08a3a']]) band(y, h, col);
  x.fillStyle = 'rgba(90,70,40,0.10)';             // terry loops
  for (let y = 0; y < 512; y += 5) for (let k = (y / 5) % 2 ? 3 : 0; k < 256; k += 6) x.fillRect(k, y, 3, 2);
  x.fillStyle = '#2a6f7c';                         // stitched number in one corner
  x.font = '700 44px Georgia, serif';
  x.textAlign = 'center';
  x.fillText('42', 200, 380);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export default {
  id: 'towel',
  check: { date: '2026-05-25', hour: 10, seconds: 20 },
  start({ group }) {
    group.position.fromArray(AT);
    const timber = paint(0x9a7444, 0.75);
    const steel = paint(0x9fa5a8, 0.35, 0.8);
    group.add(mesh(new THREE.BoxGeometry(0.84, 0.085, 0.02), timber, 0, 0, 0));
    for (const x of PEGS) {
      const peg = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 10), steel, x, 0.01, 0.05);
      peg.rotation.x = Math.PI / 2 - 0.25;
      group.add(peg, mesh(new THREE.SphereGeometry(0.013, 12, 8), steel, x, 0.02, 0.09));
    }
    bake(group);

    // hung by two loops: it sags between the pegs and falls in soft folds
    const cloth = once('towel', () => new THREE.MeshStandardMaterial({ map: stripes(), roughness: 1 }));
    const [a, b] = [PEGS[1], PEGS[2]];         // the high points sit a quarter of the width in from each side
    const towel = mesh(sheet((u, v) => {
      const s = u * 2 - 1;
      const d = 1 - v;                                     // 0 at the top edge, 1 at the hem
      const inner = Math.abs(s) < 0.5 ? 1 - (s / 0.5) ** 2 : 0;
      const outer = Math.max(0, Math.abs(s) - 0.5) / 0.5;
      const top = 0.024 - 0.055 * inner - 0.11 * outer ** 1.3;     // between and outside the pegs
      const gather = 0.86 + 0.1 * d;
      const fold = Math.cos(s * Math.PI * 2) * 0.02 * (1 - 0.35 * d) + Math.sin(s * 7 + 0.8) * 0.009 * d;
      return [(a + b) / 2 + s * (W / 2) * gather, top * (1 - d * 0.75) - d * L, 0.06 + fold * (0.4 + 0.6 * Math.min(1, d * 4)) - 0.012 * d];
    }, 40, 30), cloth);
    group.add(towel);
    return { active: true };
  },
};
