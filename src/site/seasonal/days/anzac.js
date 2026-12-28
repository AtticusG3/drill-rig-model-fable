import * as THREE from 'three';
import { WIND, mulberry32 } from '../../terrain.js';
import { paint, once, mesh, bake } from '../kit.js';

/*
 * Anzac Day: the Australian flag on a pole by the site offices, at half mast until midday and then at
 * full mast, with rosemary laid at its base. Solemn: nothing else happens and nothing is a joke.
 *
 * The flag is drawn in code to the published construction in the Flags Act 1953 schedule. Half mast
 * follows the Commonwealth flag protocol: the top of the flag a third of the way down the pole.
 * With reduced motion the cloth holds one shape and changes height at midday without the slow hoist.
 */
const POLE_AT = [-28.5, 0.02, 30];  // m, open gravel in front of the toolpusher's office, clear of the utes and trucks
const POLE_H = 8;                   // m
const FLAG_W = 1.8;                 // m along the fly (twice the hoist)
const FLAG_H = 0.9;                 // m
const TOP_FULL = POLE_H - 0.12;     // m, top edge of the flag at full mast
const TOP_HALF = (POLE_H * 2) / 3;  // m, and at half mast
const MIDDAY = 12;                  // site time, hours
const HOIST_SPEED = 0.22;           // m/s, raised and lowered slowly
const NX = 28, NY = 10;             // cloth grid

/** The Australian flag, 2:1. Fractions are of the flag's height, from the Flags Act 1953 schedule. */
function flagTexture() {
  const H = 512;
  const W = H * 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const BLUE = '#012169', RED = '#e4002b', WHITE = '#ffffff';
  x.fillStyle = BLUE;
  x.fillRect(0, 0, W, H);

  // Union Flag in the canton: w x h, with the diagonals counterchanged
  const w = W / 2;
  const h = H / 2;
  const band = (x0, y0, x1, y1, from, to, colour) => {        // a strip beside a line, `from` to `to` across it
    const len = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    x.fillStyle = colour;
    x.beginPath();
    x.moveTo(x0 + nx * from, y0 + ny * from);
    x.lineTo(x1 + nx * from, y1 + ny * from);
    x.lineTo(x1 + nx * to, y1 + ny * to);
    x.lineTo(x0 + nx * to, y0 + ny * to);
    x.closePath();
    x.fill();
  };
  x.save();
  x.beginPath();
  x.rect(0, 0, w, h);
  x.clip();
  band(-w, -h, 2 * w, 2 * h, -h / 10, h / 10, WHITE);
  band(-w, 2 * h, 2 * w, -h, -h / 10, h / 10, WHITE);
  // red saltire: each arm lies on the trailing side of the white, going clockwise
  for (const [px, py] of [[0, 0], [w, 0], [w, h], [0, h]]) band(w / 2, h / 2, px + (px - w / 2), py + (py - h / 2), -h / 15, 0, RED);
  x.fillStyle = WHITE;
  x.fillRect(w / 2 - h / 6, 0, h / 3, h);
  x.fillRect(0, h / 2 - h / 6, w, h / 3);
  x.fillStyle = RED;
  x.fillRect(w / 2 - h / 10, 0, h / 5, h);
  x.fillRect(0, h / 2 - h / 10, w, h / 5);
  x.restore();

  const star = (cx, cy, diameter, points) => {
    const R = (diameter * H) / 2;
    x.fillStyle = WHITE;
    x.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? (R * 4) / 9 : R;
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      x[i ? 'lineTo' : 'moveTo'](cx * H + Math.cos(a) * r, cy * H + Math.sin(a) * r);
    }
    x.closePath();
    x.fill();
  };
  star(0.5, 0.75, 3 / 10, 7);                                 // Commonwealth Star
  star(1.5, 1 / 2 + 1 / 3, 1 / 7, 7);                         // Southern Cross: Alpha, Beta, Gamma, Delta, Epsilon
  star(1.5 - 1 / 4, 1 / 2 - 1 / 16, 1 / 7, 7);
  star(1.5, 1 / 2 - 1 / 3, 1 / 7, 7);
  star(1.5 + 2 / 9, 1 / 2 - 31 / 240, 1 / 7, 7);
  star(1.5 + 1 / 10, 1 / 2 + 1 / 24, 1 / 12, 5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Sprigs of rosemary tied with twine and laid on the footing. */
function layRosemary(group, rnd) {
  const greens = [paint(0x4a5f46, 0.9), paint(0x5d7257, 0.9), paint(0x74866c, 0.9)];
  const stem = paint(0x6a5640, 0.95);
  const flower = paint(0x8a92c4, 0.8);
  const leaf = new THREE.ConeGeometry(0.0028, 0.03, 4);
  leaf.translate(0, 0.015, 0);
  const UP = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const bunch = (cx, cz, yaw, sprigs) => {
    const g = new THREE.Group();
    for (let s = 0; s < sprigs; s++) {
      const fan = ((s + 0.5) / sprigs - 0.5) * 0.8;
      const lift = 0.02 + rnd() * 0.05;
      const len = 0.27 + rnd() * 0.08;
      const at = (f) => new THREE.Vector3(Math.sin(fan) * len * f, lift * (0.35 + f) + 0.01, Math.cos(fan) * len * f - 0.09);
      const curve = new THREE.LineCurve3(at(0), at(1));
      g.add(mesh(new THREE.TubeGeometry(curve, 1, 0.0028, 5), stem));
      for (let i = 0; i < 46; i++) {
        const f = 0.32 + (0.68 * i) / 46;
        const p = at(f);
        const a = i * 2.4;
        dir.set(Math.cos(a), Math.abs(Math.sin(a)) * 0.8 + 0.1, 0).applyAxisAngle(UP, fan).add(new THREE.Vector3(Math.sin(fan), 0.1, Math.cos(fan)).multiplyScalar(0.9)).normalize();
        const m = mesh(leaf, greens[Math.floor(rnd() * 3)], p.x, p.y, p.z);
        m.quaternion.setFromUnitVectors(UP, dir);
        m.scale.setScalar(1.15 - f * 0.35);
        g.add(m);
        if (rnd() < 0.05) g.add(mesh(new THREE.SphereGeometry(0.0045, 6, 5), flower, p.x + dir.x * 0.012, p.y + dir.y * 0.014, p.z + dir.z * 0.012));
      }
    }
    const twine = mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 14), paint(0xb79a68, 1), 0, 0.03, -0.01);
    twine.scale.set(1.3, 0.8, 1);
    g.add(twine);
    g.position.set(cx, 0.12, cz);
    g.rotation.y = yaw;
    group.add(g);
  };
  bunch(0.05, 0.19, 1.35, 7);
  bunch(-0.17, 0.02, 0.15, 6);
}

export default {
  id: 'anzac',
  check: { date: '2026-04-25', hour: 9, seconds: 20, moves: true },
  start({ group, clock, still }) {
    group.position.fromArray(POLE_AT);
    const white = paint(0xe8eaea, 0.35, 0.2);
    const steel = paint(0xa8adb0, 0.4, 0.7);
    group.add(mesh(new THREE.BoxGeometry(0.8, 0.12, 0.8), paint(0x9c9a94, 0.95), 0, 0.06, 0));
    group.add(mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.16, 20), steel, 0, 0.2, 0));
    group.add(mesh(new THREE.CylinderGeometry(0.028, 0.05, POLE_H - 0.12, 20), white, 0, 0.12 + (POLE_H - 0.12) / 2, 0));
    group.add(mesh(new THREE.SphereGeometry(0.06, 16, 12), paint(0xc8a24a, 0.3, 0.8), 0, POLE_H + 0.05, 0));

    const fly = Math.atan2(-WIND.z, WIND.x);          // yaw that points the cloth's +X downwind
    const line = new THREE.Vector3(Math.cos(fly), 0, -Math.sin(fly)).multiplyScalar(0.062);
    group.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, POLE_H - 1.2, 5), paint(0xd8d8d0, 0.9), line.x, 1.1 + (POLE_H - 1.2) / 2, line.z));     // halyard
    group.add(mesh(new THREE.BoxGeometry(0.025, 0.16, 0.05), steel, line.x, 1.15, line.z));                          // cleat
    layRosemary(group, mulberry32(2504));
    bake(group);

    const cloth = new THREE.PlaneGeometry(FLAG_W, FLAG_H, NX, NY);
    cloth.translate(FLAG_W / 2, -FLAG_H / 2, 0);      // hoist edge on the pole, top corner at the origin
    const rest = cloth.attributes.position.array.slice();
    const flag = mesh(cloth, once('flag', () => new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.85, side: THREE.DoubleSide })));
    flag.name = 'AustralianFlag';
    flag.position.set(line.x, 0, line.z);
    flag.rotation.y = fly;
    flag.frustumCulled = false;
    group.add(flag);

    const wanted = () => (clock.hours >= MIDDAY ? TOP_FULL : TOP_HALF);
    let top = wanted();
    let first = true;

    /** A steady breeze: ripples run from the hoist to the fly and grow, and the free corner sags. */
    const ripple = (t) => {
      const p = cloth.attributes.position;
      const breeze = 0.8 + 0.2 * Math.sin(t * 0.37);
      for (let i = 0; i < p.count; i++) {
        const u = rest[i * 3] / FLAG_W;
        const v = -rest[i * 3 + 1] / FLAG_H;
        const wave = Math.sin(u * 8.5 - t * 5.2 + v * 1.1) * 0.085 + Math.sin(u * 4.1 - t * 2.9 - v * 0.8) * 0.07;
        p.setXYZ(i, rest[i * 3] * (0.965 - 0.05 * (1 - breeze)), rest[i * 3 + 1] - u * u * (0.1 + 0.5 * (1 - breeze)), wave * u ** 0.8 * breeze);
      }
      p.needsUpdate = true;
      cloth.computeVertexNormals();
    };
    if (still) ripple(0);

    return {
      active: true,
      get top() { return top; },
      update(dt, t) {
        const want = wanted();
        top = first || still ? want : top + THREE.MathUtils.clamp(want - top, -HOIST_SPEED * dt, HOIST_SPEED * dt);
        first = false;
        flag.position.y = top;
        if (!still) ripple(t);
      },
    };
  },
};
