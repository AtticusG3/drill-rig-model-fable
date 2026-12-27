import * as THREE from 'three';
import { mulberry32 } from '../../terrain.js';
import { paint, once, mesh, bake } from '../kit.js';

/*
 * Christmas: a string of coloured festoon lights along the front of the toolpusher's office and the
 * directional driller's office, and a small tree in a pot between two office windows. The lights stay
 * steady and come on with the site lights. They are painted to look lit and cast no light.
 */
const OFFICE = { x0: -31.9, x1: -20.1, y: 3.06, z: 25.6, wall: 25.5 };       // toolpusher's office, front eave, m
const OFFICE_END = { z0: 25.4, z1: 22.6, x: -19.9, wall: -20 };              // and round its rig end
const DD_OFFICE = { x0: -22.95, x1: -14.05, y: 3.17, z: 16.66, wall: 16.5 }; // directional driller's office, under the roof edge
const HOOK_STEP = 1.95;             // m between hooks
const SAG = 0.16;                   // m, dip of the wire between hooks
const BULB_STEP = 0.3;              // m along the wire
const BULB_R = 0.034;               // m
const TREE_AT = [-25.5, 0.02, 26.25];   // m, against the office wall, clear of the door and steps
const TREE_H = 1.55;                // m, tree without the pot
const TREE_R = 0.46;                // m, widest branch
const POT_H = 0.3;                  // m
const COLOURS = [0xd8231c, 0xf0a020, 0x1f8f3a, 0x2456c8, 0xf4ead0].map((c) => new THREE.Color(c));

export default {
  id: 'christmas',
  check: { date: '2026-12-24', hour: 19, seconds: 20 },
  start({ group, clock }) {
    const rnd = mulberry32(2512);
    const wire = paint(0x1d2a20, 0.8);
    const bulbs = [];

    /* ---- strings of lights: wire in short straight lengths, bulbs hanging just under it ---- */
    // `back` runs from the wire to the wall behind it: each hook is on a bracket that long
    const hang = (from, to, back) => {
      const spans = Math.max(1, Math.round(from.distanceTo(to) / HOOK_STEP));
      const at = (f) => {
        const k = (f * spans) % 1;
        const p = from.clone().lerp(to, f);
        p.y -= SAG * 4 * k * (1 - k);
        return p;
      };
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: spans * 6 + 1 }, (_, i) => at(i / (spans * 6))));
      group.add(mesh(new THREE.TubeGeometry(curve, spans * 6, 0.007, 4), wire));
      for (let i = 0; i <= spans; i++) {
        const h = from.clone().lerp(to, i / spans);
        group.add(mesh(new THREE.BoxGeometry(0.02, 0.05, 0.02), wire, h.x, h.y + 0.02, h.z));
        group.add(mesh(new THREE.BoxGeometry(Math.abs(back.x) + 0.016, 0.016, Math.abs(back.z) + 0.016), wire, h.x + back.x / 2, h.y + 0.035, h.z + back.z / 2));
      }
      const n = Math.round(from.distanceTo(to) / BULB_STEP);
      for (let i = 0; i < n; i++) {
        const p = at((i + 0.5) / n);
        group.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.035, 6), wire, p.x, p.y - 0.017, p.z));
        bulbs.push({ p: p.setY(p.y - 0.06), c: COLOURS[i % COLOURS.length], r: BULB_R });
      }
    };
    hang(new THREE.Vector3(OFFICE.x0, OFFICE.y, OFFICE.z), new THREE.Vector3(OFFICE.x1, OFFICE.y, OFFICE.z), new THREE.Vector3(0, 0, OFFICE.wall - OFFICE.z));
    hang(new THREE.Vector3(OFFICE_END.x, OFFICE.y, OFFICE_END.z0), new THREE.Vector3(OFFICE_END.x, OFFICE.y, OFFICE_END.z1), new THREE.Vector3(OFFICE_END.wall - OFFICE_END.x, 0, 0));
    hang(new THREE.Vector3(DD_OFFICE.x0, DD_OFFICE.y, DD_OFFICE.z), new THREE.Vector3(DD_OFFICE.x1, DD_OFFICE.y, DD_OFFICE.z), new THREE.Vector3(0, 0, DD_OFFICE.wall - DD_OFFICE.z));

    /* ---- tree: whorls of drooping branches, each a flat spray of needles ---- */
    const [tx, ty, tz] = TREE_AT;
    const base = ty + POT_H;
    group.add(mesh(new THREE.CylinderGeometry(0.17, 0.12, POT_H, 20), paint(0xa4553a, 0.85), tx, ty + POT_H / 2, tz));
    group.add(mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.05, 20), paint(0xa4553a, 0.85), tx, ty + POT_H - 0.025, tz));
    group.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 16), paint(0x3a2a1e, 1), tx, base, tz));
    group.add(mesh(new THREE.CylinderGeometry(0.008, 0.03, TREE_H, 8), paint(0x5a4230, 0.95), tx, base + TREE_H / 2, tz));
    const greens = [paint(0x24462a, 0.9), paint(0x2f5a34, 0.9), paint(0x3b6a3c, 0.9)];
    const spray = new THREE.ConeGeometry(1, 1, 5);
    spray.translate(0, 0.5, 0);
    const UP = new THREE.Vector3(0, 1, 0);
    const out = new THREE.Vector3();
    const WHORLS = 15;
    for (let w = 0; w < WHORLS; w++) {
      const f = w / (WHORLS - 1);
      const y = base + 0.16 + (TREE_H - 0.26) * f;
      const reach = TREE_R * (1 - f) ** 0.85 + 0.05;
      const n = Math.round(13 - 7 * f);
      for (let i = 0; i < n; i++) {
        const a = ((i + rnd() * 0.5) / n) * Math.PI * 2 + w * 1.1;
        const len = reach * (0.82 + rnd() * 0.25);
        out.set(Math.cos(a), -0.28 + f * 0.9 + (rnd() - 0.5) * 0.15, Math.sin(a)).normalize();
        const branch = mesh(spray, greens[Math.floor(rnd() * 3)], tx, y, tz);
        branch.quaternion.setFromUnitVectors(UP, out);
        branch.scale.set(0.055 + len * 0.1, len, 0.05 + len * 0.06);
        group.add(branch);
        for (const side of [-1, 1]) {                       // side shoots, so the outline is broken up
          const shoot = mesh(spray, greens[Math.floor(rnd() * 3)], tx + out.x * len * 0.5, y + out.y * len * 0.5, tz + out.z * len * 0.5);
          shoot.quaternion.setFromUnitVectors(UP, out.clone().applyAxisAngle(UP, side * 0.65));
          shoot.scale.set(0.03 + len * 0.04, len * 0.5, 0.03 + len * 0.03);
          group.add(shoot);
        }
        // a bauble or a light on the tip of some branches
        const tip = new THREE.Vector3(tx + out.x * len * 0.9, y + out.y * len * 0.9 - 0.035, tz + out.z * len * 0.9);
        if (rnd() < 0.24) {
          group.add(mesh(new THREE.SphereGeometry(0.026 + rnd() * 0.012, 12, 8), [paint(0xb01c1c, 0.22, 0.4), paint(0xc9a040, 0.25, 0.8), paint(0xc8ccd0, 0.2, 0.8)][Math.floor(rnd() * 3)], tip.x, tip.y, tip.z));
        } else if (rnd() < 0.3) bulbs.push({ p: tip.setY(tip.y + 0.03), c: COLOURS[4], r: 0.012 });
      }
    }
    // plain gold star on top: two flat five-point outlines would be lost at this size, so it is solid
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? 0.034 : 0.085;
      star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    group.add(mesh(new THREE.ExtrudeGeometry(star, { depth: 0.014, bevelEnabled: false }), paint(0xd2a63c, 0.3, 0.8), tx, base + TREE_H + 0.04, tz - 0.007));
    bake(group);

    /* ---- all the bulbs in one draw ---- */
    const material = once('festoon', () => new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), material, bulbs.length);
    lights.name = 'FestoonLights';
    const m = new THREE.Matrix4();
    bulbs.forEach((b, i) => {
      lights.setMatrixAt(i, m.makeScale(b.r, b.r * 1.25, b.r).setPosition(b.p));
      lights.setColorAt(i, b.c);
    });
    group.add(lights);

    return {
      active: true,
      update() { material.color.setScalar(0.1 + 0.45 * clock.daylight + 2.6 * clock.lights); },
    };
  },
};
