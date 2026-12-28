import * as THREE from 'three';
import { mulberry32, terrainHeight } from '../../terrain.js';
import { paint, mesh, loft, bake } from '../kit.js';

/*
 * Easter: a bilby comes out of its burrow outside the front fence at dusk, hops about digging for
 * food, and goes home. Life size, so it is easy to miss. The burrow is there all day. With reduced
 * motion it sits by the burrow for the whole of dusk.
 */
const BURROW = [7.6, 52.2];         // m, x and z: 7 m outside the front fence, 11 m west of the gate
const BURROW_YAW = 2.2;             // rad, way the mouth faces: along the fence toward the gate
const RANGE = { x0: 3, x1: 13.5, z0: 49.6, z1: 56.5 };     // m, ground it keeps to: off the pad, the bank and the road
const DUSK = [17.35, 19.7];         // site time, hours
const OUT_FOR = 80;                 // s it stays out at most
const HOME_FOR = 35;                // s underground before it may come out again
const HOP_SPEED = 0.85;             // m/s
const HOP_LENGTH = 0.32;            // m
const TURN_RATE = 4;                // rad/s
const SIT_AT = 1.3;                 // m from the burrow, where it sits with reduced motion: clear of the loose earth

function buildBurrow() {
  const g = new THREE.Group();
  const soil = [paint(0x8a4a2c, 1), paint(0x9c5836, 1)];
  // spoil heap: a low fan of loose earth in front, a hump over the hole, and the dark hole itself
  for (const [x, z, w, h, d, k] of [[0, -0.18, 0.42, 0.2, 0.36, 0], [0.24, 0.1, 0.24, 0.1, 0.32, 1], [-0.25, 0.08, 0.22, 0.09, 0.34, 0], [0.05, 0.6, 0.42, 0.045, 0.4, 1]]) {
    const m = mesh(new THREE.SphereGeometry(1, 18, 10), soil[k], x, 0, z);
    m.scale.set(w, h, d);
    g.add(m);
  }
  const hole = mesh(new THREE.SphereGeometry(1, 18, 10), paint(0x140c08, 1), 0, 0.045, 0.1);
  hole.scale.set(0.115, 0.1, 0.1);
  g.add(hole);
  g.position.set(BURROW[0], terrainHeight(...BURROW) - 0.02, BURROW[1]);
  g.rotation.y = BURROW_YAW;
  return bake(g);
}

/** Greater bilby, about 0.45 m nose to rump. Local +Z is forward, origin on the ground. */
function buildBilby() {
  const fur = paint(0x8d8a8c, 0.95);
  const furTan = paint(0x958c88, 0.95);
  const white = paint(0xe6e0d8, 0.95);
  const pink = paint(0xc99a90, 0.8);
  const black = paint(0x1c1a1c, 0.8);
  const g = new THREE.Group();
  const body = new THREE.Group();     // everything but the hind feet: pitches with each hop
  body.position.y = 0.15;
  g.add(body);

  body.add(mesh(loft([
    { z: -0.17, y: -0.02, w: 0.01, h: 0.01 }, { z: -0.155, y: -0.02, w: 0.05, h: 0.055 }, { z: -0.11, y: -0.01, w: 0.082, h: 0.092 }, { z: -0.05, y: 0, w: 0.088, h: 0.1 },
    { z: 0.03, y: -0.005, w: 0.072, h: 0.082 }, { z: 0.1, y: 0.005, w: 0.052, h: 0.062 }, { z: 0.15, y: 0.03, w: 0.042, h: 0.05 }, { z: 0.17, y: 0.04, w: 0.03, h: 0.036 },
  ], 20), fur));
  body.add(mesh(loft([{ z: -0.13, y: -0.05, w: 0.03, h: 0.03 }, { z: -0.05, y: -0.052, w: 0.07, h: 0.056 }, { z: 0.05, y: -0.045, w: 0.055, h: 0.048 }, { z: 0.12, y: -0.02, w: 0.03, h: 0.032 }], 16), white));
  for (const s of [-1, 1]) {
    const thigh = mesh(new THREE.SphereGeometry(1, 14, 10), furTan, s * 0.068, -0.045, -0.085);
    thigh.scale.set(0.036, 0.066, 0.07);
    const fore = mesh(new THREE.CylinderGeometry(0.014, 0.01, 0.1, 8), white, s * 0.034, -0.095, 0.095);
    fore.rotation.x = -0.18;
    body.add(thigh, fore);
  }

  const head = new THREE.Group();     // long tapering snout, long ears
  head.position.set(0, 0.045, 0.155);
  body.add(head);
  head.add(mesh(loft([
    { z: -0.03, y: 0, w: 0.02, h: 0.022 }, { z: -0.01, y: 0.002, w: 0.038, h: 0.041 }, { z: 0.03, y: 0, w: 0.037, h: 0.038 }, { z: 0.07, y: -0.01, w: 0.023, h: 0.023 },
    { z: 0.115, y: -0.021, w: 0.013, h: 0.013 }, { z: 0.14, y: -0.026, w: 0.009, h: 0.009 },
  ], 16), fur));
  head.add(mesh(new THREE.SphereGeometry(0.009, 8, 6), pink, 0, -0.026, 0.143));
  for (const s of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.007, 8, 6), black, s * 0.031, 0.013, 0.045));
    // each ear is a long shell: fur outside, bare pink skin in front
    const ear = new THREE.Group();
    ear.position.set(s * 0.022, 0.03, -0.005);
    ear.rotation.set(-0.38, s * 0.5, -s * 0.2);
    const back = mesh(new THREE.SphereGeometry(1, 14, 12), furTan, 0, 0.09, 0);
    back.scale.set(0.029, 0.1, 0.008);
    const front = mesh(new THREE.SphereGeometry(1, 14, 12), pink, 0, 0.09, 0.0035);
    front.scale.set(0.023, 0.089, 0.0065);
    ear.add(back, front);
    head.add(ear);
  }

  const tail = new THREE.Group();     // grey, then black, then a white brush, carried like a banner
  tail.position.set(0, 0.0, -0.155);
  tail.rotation.x = 0.35;
  body.add(tail);
  for (const [z0, z1, r0, r1, m] of [[0, -0.07, 0.016, 0.013, fur], [-0.065, -0.15, 0.014, 0.014, black], [-0.145, -0.235, 0.016, 0.004, white]]) {
    const t = mesh(new THREE.CylinderGeometry(r1, r0, z0 - z1, 10), m, 0, 0, (z0 + z1) / 2);
    t.rotation.x = -Math.PI / 2;
    tail.add(t);
  }

  const feet = new THREE.Group();     // long hind feet, moving together
  feet.position.set(0, 0.075, -0.07);
  g.add(feet);
  for (const s of [-1, 1]) {
    const foot = mesh(new THREE.BoxGeometry(0.022, 0.014, 0.1), white, s * 0.066, -0.067, 0.02);
    const shin = mesh(new THREE.CylinderGeometry(0.012, 0.01, 0.075, 7), furTan, s * 0.066, -0.035, -0.022);
    feet.add(foot, shin);
  }
  bake(feet);
  bake(head);
  bake(body, [head]);
  // shadows from the trunk and head only: the rest is under them
  g.traverse((o) => { if (o.isMesh && o.parent === feet) o.castShadow = false; });
  return { group: g, body, head, tail, feet };
}

export default {
  id: 'easter',
  check: { date: '2026-04-04', hour: 17.5, seconds: 130, event: true, moves: true },
  start({ group, clock, still }) {
    const rnd = mulberry32(405);
    const bilby = buildBilby();
    group.add(buildBurrow(), bilby.group);
    bilby.group.visible = false;
    const dusk = () => clock.hours >= DUSK[0] && clock.hours < DUSK[1];
    if (still) {
      const [x, z] = [BURROW[0] + Math.sin(BURROW_YAW) * SIT_AT, BURROW[1] + Math.cos(BURROW_YAW) * SIT_AT];
      bilby.group.position.set(x, terrainHeight(x, z) - 0.02, z);
      bilby.group.rotation.y = BURROW_YAW;
      bilby.head.rotation.x = -0.3;      // head up, as when it stops to look about
      return { get active() { return bilby.group.visible; }, update() { bilby.group.visible = dusk(); } };
    }
    const door = [BURROW[0] + Math.sin(BURROW_YAW) * 0.75, BURROW[1] + Math.cos(BURROW_YAW) * 0.75];

    let phase = 'home';               // home, out (leaving the hole), hop, dig, look, back, in
    let timer = 3;
    let outFor = 0;
    let x = BURROW[0], z = BURROW[1], heading = BURROW_YAW, stride = 0;
    let target = door;
    let nose = 0;                     // 0 level, 1 nose to the ground

    const forage = () => {
      const a = heading + (rnd() - 0.5) * 2.6;
      const r = 0.7 + rnd() * 2.2;
      target = [THREE.MathUtils.clamp(x + Math.sin(a) * r, RANGE.x0, RANGE.x1), THREE.MathUtils.clamp(z + Math.cos(a) * r, RANGE.z0, RANGE.z1)];
      // go round the burrow, not over it
      if (Math.hypot(target[0] - BURROW[0], target[1] - BURROW[1]) < 1.1) target = [...door];
      phase = 'hop';
    };
    /** Hop toward the target. True on arrival. */
    const hop = (dt) => {
      const dx = target[0] - x, dz = target[1] - z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.04) return true;
      let turn = Math.atan2(dx, dz) - heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      heading += THREE.MathUtils.clamp(turn, -TURN_RATE * dt, TURN_RATE * dt);
      const v = Math.abs(turn) > 0.7 ? 0 : Math.min(HOP_SPEED, 0.2 + dist * 2);
      const step = Math.min(v * dt, dist);
      x += (dx / dist) * step;
      z += (dz / dist) * step;
      stride += step / HOP_LENGTH;
      return false;
    };

    return {
      get active() { return bilby.group.visible; },
      get phase() { return phase; },
      update(dt, t) {
        timer -= dt;
        if (phase === 'home') {
          if (dusk() && timer <= 0) { phase = 'out'; outFor = OUT_FOR; [x, z] = BURROW; heading = BURROW_YAW; target = door; bilby.group.visible = true; }
        } else {
          outFor -= dt;
          const goHome = !dusk() || outFor <= 0;
          if (goHome && ['hop', 'dig', 'look'].includes(phase)) { phase = 'back'; target = door; }
          if (phase === 'out' && hop(dt)) { phase = 'look'; timer = 2.5; }
          else if (phase === 'hop' && hop(dt)) { phase = 'dig'; timer = 3 + rnd() * 4; }
          else if (phase === 'dig' && timer <= 0) { phase = 'look'; timer = 1.5 + rnd() * 2; }
          else if (phase === 'look' && timer <= 0) forage();
          else if (phase === 'back' && hop(dt)) { phase = 'in'; target = BURROW; }
          else if (phase === 'in' && hop(dt)) { phase = 'home'; timer = HOME_FOR; bilby.group.visible = false; }
        }
        if (!bilby.group.visible) return;

        const moving = phase !== 'dig' && phase !== 'look';
        const h = moving ? Math.abs(Math.sin(stride * Math.PI)) : 0;
        const inside = THREE.MathUtils.clamp(1 - Math.hypot(x - BURROW[0], z - BURROW[1]) / 0.55, 0, 1);
        nose += ((phase === 'dig' ? 1 : 0) - nose) * Math.min(1, dt * 5);
        const scratch = phase === 'dig' ? Math.sin(t * 17) * 0.05 : 0;
        bilby.group.position.set(x, terrainHeight(x, z) - 0.02 + h * 0.055 - inside * 0.34, z);
        bilby.group.rotation.set(inside * (phase === 'in' ? 0.7 : -0.7), heading, 0, 'YXZ');
        bilby.body.rotation.x = nose * 0.3 + (moving ? Math.cos(stride * Math.PI * 2) * 0.13 : 0) + scratch;
        bilby.head.rotation.x = nose * 0.5 - (phase === 'look' ? 0.3 : 0);
        bilby.head.rotation.y = phase === 'look' ? Math.sin(t * 1.6) * 0.55 : 0;
        bilby.feet.rotation.x = moving ? Math.sin(stride * Math.PI * 2) * 0.6 : 0;
      },
    };
  },
};
