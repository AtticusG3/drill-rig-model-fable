import * as THREE from 'three';
import { terrainHeight, WIND, mulberry32, insidePad } from '../terrain.js';
import { SPECIES, buildBirdKind, birdCoat } from './birds.js';
import { buildBrolgaKind, brolgaCoat, brolgaPair } from './brolga.js';
import { STOCK_BORE } from '../../environment.js';

/*
 * The birds of the site, by flock. Numbers and hours are what a visitor to a western Queensland
 * station sees on an ordinary day, scaled down to what reads at this distance:
 *
 *   black kite          3, soaring on thermals 55 to 95 m up, mid morning to late afternoon
 *   galah               a flock of 24, out to feed in the morning and late afternoon, roost at noon
 *   sulphur-crested
 *     cockatoo          a flock of 10, morning and evening, screeching overhead between trees
 *   red-tailed black
 *     cockatoo          a group of 5, slow and high, morning and late afternoon
 *   budgerigar          a flock of 60 in fast, twisting flights to the stock bore to drink,
 *                       early morning and late afternoon
 *   cockatiel           a group of 8, fast and direct, morning and afternoon
 *   Bourke's parrot     a group of 6, drinking at the bore in the half light of dawn and dusk
 *   brolga              a pair on open ground below the bore, walking and feeding; they fly off
 *                       now and then, circle and come back in to land (src/site/animals/brolga.js)
 *
 * Every flock moves on its own path and never comes lower than 6 m over the pad. Flocks are drawn
 * one instanced kind per body plan (parrot, cockatoo, kite, crane), so four draw calls carry every
 * bird. They have their own random stream and do not touch the herds or the site trace. The
 * brolgas walk, feed and fly from a stream of their own (brolgaPair); they still make the draws
 * from the flocks' stream that they always made, at the same moments, so no other flock changes.
 */

const H = (h) => h;      // hours, for readability
const FLOCKS = [
  { sp: 'kite', n: 3, hours: [[H(8.5), H(17.5)]], style: 'soar', alt: [55, 95], radius: [45, 105] },
  { sp: 'galah', n: 24, hours: [[6.3, 9.5], [15.5, 18.6]], style: 'flock', alt: [14, 30], speed: 11 },
  { sp: 'sulphur', n: 10, hours: [[6.0, 9.0], [16.0, 18.8]], style: 'flock', alt: [18, 34], speed: 10 },
  { sp: 'blackCockatoo', n: 5, hours: [[6.5, 9.0], [15.8, 18.4]], style: 'flock', alt: [26, 45], speed: 8 },
  { sp: 'budgerigar', n: 60, hours: [[5.9, 8.8], [16.2, 18.5]], style: 'swarm', alt: [6, 18], speed: 15 },
  { sp: 'cockatiel', n: 8, hours: [[6.5, 10], [15, 18]], style: 'flock', alt: [10, 24], speed: 14 },
  { sp: 'bourkes', n: 6, hours: [[5.4, 6.6], [18.3, 19.4]], style: 'drink', alt: [3, 8], speed: 9 },
  { sp: 'brolga', n: 2, hours: [[0, 24]], style: 'crane', alt: [12, 25], speed: 9 },
];
const SHAPE_OF = (sp) => SPECIES[sp].shape;
const WATER = new THREE.Vector2(STOCK_BORE.x + 7, STOCK_BORE.z - 5);       // the trough where the parrots drink
/*
 * The brolgas' feeding ground: open ground below the bore, 13 m or more from any tree, sapling or
 * termite mound (country/plants.js), nearly flat (under 0.5 degrees), at the far edge of the
 * cattle's usual ground, and 30 m or more from the windmill, tank and trough. The pair feed on
 * patches 4.75 m either side of it and take off and land into the wind.
 */
const BROLGA_GROUND = { x: STOCK_BORE.x + 2, z: STOCK_BORE.z + 34 };
const INTO_WIND = { x: -WIND.x, z: -WIND.z };

const inHours = (hours, h) => hours.some(([a, b]) => h >= a && h < b);

/*
 * The site only tells wildlife the daylight (0 night to 1 day), not the clock. The flocks keep their
 * own clock: it is set each time the daylight crosses one half (about 6.2 h at dawn and 18.1 h at
 * dusk on the day/night curve) and runs on at the default day length of 600 s between. Good to
 * within half an hour, which is all a flock's timetable needs.
 */
const HOURS_PER_SECOND = 24 / 600;
const DAWN_HALF = 6.2, DUSK_HALF = 18.1;

export function buildBirds(group) {
  const rnd = mulberry32(5150);
  const kinds = {};
  for (const shape of ['parrot', 'cockatoo', 'kite', 'crane']) {
    const rows = FLOCKS.filter((f) => SHAPE_OF(f.sp) === shape).reduce((n, f) => n + f.n, 0);
    // the brolgas have their own skeleton, with knees, toes and a jointed neck
    kinds[shape] = shape === 'crane' ? buildBrolgaKind(rows, { nearDistance: 60 })
      : buildBirdKind(shape, rows, { castShadow: shape === 'kite', nearDistance: 35 });
    group.add(...kinds[shape].meshes);
  }
  const flocks = FLOCKS.map((f) => {
    const sp = SPECIES[f.sp];
    const fl = {
      ...f, spec: sp, centre: new THREE.Vector3((rnd() - 0.5) * 300, 0, (rnd() - 0.5) * 300), goal: new THREE.Vector3(), vel: new THREE.Vector3(),
      timer: 0, out: false, birds: [],
    };
    for (let i = 0; i < f.n; i++) {
      const b = kinds[sp.shape].add({
        species: f.sp, scale: sp.length * (0.92 + rnd() * 0.16), flap: rnd(), glideNow: 0, bank: 0, climb: 0, perch: 0,
        px: 0, py: -100, pz: 0, heading: 0, hidden: true,
        off: new THREE.Vector3((rnd() - 0.5), (rnd() - 0.5) * 0.4, (rnd() - 0.5)), phase: rnd() * 6.3,
        pos: new THREE.Vector3(), v: new THREE.Vector3(), colours: sp.shape === 'crane' ? brolgaCoat(i) : birdCoat(sp),
        // soaring kites: their own circle
        radius: f.radius ? f.radius[0] + rnd() * (f.radius[1] - f.radius[0]) : 0, alt: f.alt[0] + rnd() * (f.alt[1] - f.alt[0]),
        angle: rnd() * 6.3, rate: (0.07 + rnd() * 0.05) * (rnd() < 0.5 ? 1 : -1), cx: -60 + rnd() * 200, cz: 60 + rnd() * 120,
      });
      // the brolga model is drawn at a real bird's size: scale it by the bird's size, not its length
      if (sp.shape === 'crane') b.scale /= sp.length;
      fl.birds.push(b);
    }
    return fl;
  });
  let hour = 10;
  // the brolga pair, on its own stream; see BROLGA_GROUND
  const brolgas = brolgaPair(flocks.find((f) => f.style === 'crane').birds, { centre: BROLGA_GROUND, into: INTO_WIND, seed: 6161 });

  // a goal somewhere across the paddocks, away from the rig, for a flock to fly to
  function pickGoal(fl) {
    const a = rnd() * Math.PI * 2, r = 140 + rnd() * 220;
    fl.goal.set(Math.cos(a) * r, fl.alt[0] + rnd() * (fl.alt[1] - fl.alt[0]), Math.sin(a) * r);
    if (fl.style === 'drink' || (fl.style === 'swarm' && rnd() < 0.5)) fl.goal.set(WATER.x + (rnd() - 0.5) * 8, 2, WATER.y + (rnd() - 0.5) * 8);
    fl.timer = 20 + rnd() * 30;
  }

  const _d = new THREE.Vector3();
  function steerBird(b, target, speed, dt, agility) {
    _d.subVectors(target, b.pos);
    const d = _d.length();
    if (d > 1e-3) _d.multiplyScalar(Math.min(speed, d * 2) / d);
    b.v.lerp(_d, Math.min(1, dt * agility));
    const prevHeading = b.heading;
    b.pos.addScaledVector(b.v, dt);
    const horiz = Math.hypot(b.v.x, b.v.z);
    if (horiz > 0.3) b.heading = Math.atan2(b.v.x, b.v.z);
    const turn = Math.atan2(Math.sin(b.heading - prevHeading), Math.cos(b.heading - prevHeading)) / Math.max(dt, 1e-3);
    b.bank += (THREE.MathUtils.clamp(-turn * 0.35, -1, 1) - b.bank) * Math.min(1, dt * 4);
    b.climb = THREE.MathUtils.clamp(-Math.atan2(b.v.y, Math.max(horiz, 0.1)), -0.6, 0.6);
    return d;
  }
  // keep birds off the pad: never lower than 6 m over it
  const floor = (p) => terrainHeight(p.x, p.z) + (insidePad(p.x, p.z, 20) ? 6 : 1.2);

  function update(dt, t) {
    hour = (hour + dt * HOURS_PER_SECOND) % 24;
    for (const fl of flocks) {
      const active = inHours(fl.hours, hour);
      const sp = fl.spec;
      if (fl.style === 'soar') {
        for (const b of fl.birds) {
          b.hidden = !active;
          if (!active) continue;
          b.angle += b.rate * dt;
          b.cx += WIND.x * dt * 0.4; b.cz += WIND.z * dt * 0.4;
          if (Math.abs(b.cx) > 260) b.cx *= -0.9;
          if (Math.abs(b.cz) > 260) b.cz *= -0.9;
          b.px = b.cx + Math.cos(b.angle) * b.radius;
          b.pz = b.cz + Math.sin(b.angle) * b.radius;
          b.py = b.alt + Math.sin(t * 0.2 + b.radius) * 4;
          const dir = Math.sign(b.rate);
          b.heading = Math.atan2(-Math.sin(b.angle) * dir, Math.cos(b.angle) * dir);
          b.bank = -0.35 * dir;
          // kites hang on the thermal, with a few slow beats now and then
          b.glideNow = Math.sin(t * 0.9 + b.radius) > 0.93 ? 0 : 1;
          b.flap += dt * sp.beat;
        }
        continue;
      }
      if (fl.style === 'crane') {
        // The pair walks, feeds and flies in brolga.js on its own stream and a fixed step. The old
        // take-off timer still runs here only to make the same draws from the flocks' stream at the
        // same ticks as before, so no other flock's numbers move.
        fl.timer -= dt;
        if (fl.timer <= 0) { fl.out = !fl.out && rnd() < 0.3; fl.timer = fl.out ? 40 + rnd() * 30 : 60 + rnd() * 120; fl.angle = rnd() * 6.3; }
        brolgas.update(t);
        continue;
      }
      // flocks: the centre flies to a goal, each bird follows its place in the flock with a lag,
      // so the flock stretches on turns; swarms (budgerigars) wheel together in tight, fast turns
      if (!active && !fl.out) { for (const b of fl.birds) b.hidden = true; continue; }
      if (active && !fl.out) {
        fl.out = true;
        const a = rnd() * 6.3;
        // a site hour is only 25 s, so flocks arrive from the near edge of the paddocks
        const r0 = fl.style === 'drink' ? 120 : 240;
        fl.centre.set(Math.cos(a) * r0, fl.alt[1], Math.sin(a) * r0);
        pickGoal(fl);
        for (const b of fl.birds) { b.pos.copy(fl.centre).addScaledVector(b.off, 10); b.v.set(0, 0, 0); b.hidden = false; }
      }
      fl.timer -= dt;
      if (!active && fl.timer > 0 && fl.centre.length() < 500) {
        // time to go to roost: fly away past the edge of the map
        fl.goal.copy(fl.centre).setY(0).normalize().multiplyScalar(650).setY(fl.alt[1]);
        if (Math.hypot(fl.goal.x, fl.goal.z) < 1) fl.goal.set(650, fl.alt[1], 0);
        fl.timer = 999;
      }
      if (fl.timer <= 0) pickGoal(fl);
      _d.subVectors(fl.goal, fl.centre);
      const dist = _d.length();
      if (dist < 4 && fl.style !== 'swarm') fl.timer = Math.min(fl.timer, 4 + rnd() * 4);
      fl.vel.lerp(_d.multiplyScalar(Math.min(fl.speed, dist) / Math.max(dist, 1e-3)), Math.min(1, dt * 0.6));
      if (fl.style === 'swarm') {
        // budgerigars wheel: the centre swings round a loop as it travels
        fl.vel.x += Math.cos(t * 0.9) * fl.speed * 0.5 * dt * 4;
        fl.vel.z += Math.sin(t * 0.9) * fl.speed * 0.5 * dt * 4;
      }
      fl.centre.addScaledVector(fl.vel, dt);
      fl.centre.y = Math.max(fl.centre.y, floor(fl.centre) + 2);
      if (!active && fl.centre.length() > 600) { fl.out = false; continue; }
      const spread = fl.style === 'swarm' ? 7 : 4 + Math.sqrt(fl.n) * 1.5;
      for (const b of fl.birds) {
        b.hidden = false;
        const tgt = new THREE.Vector3().copy(fl.centre).addScaledVector(b.off, spread);
        tgt.y += Math.sin(t * 0.7 + b.phase) * 1.5;
        steerBird(b, tgt, fl.speed * 1.25, dt, fl.style === 'swarm' ? 3 : 1.6);
        b.pos.y = Math.max(b.pos.y, floor(b.pos));
        const fast = b.v.length();
        // landing at the water: perch on the ground, wings folded
        const down = fl.style !== 'flock' && fast < 1.5 && b.pos.y < terrainHeight(b.pos.x, b.pos.z) + 2.5;
        b.perch = down ? 1 : 0;
        if (down) { b.pos.y = terrainHeight(b.pos.x, b.pos.z) + sp.length * 0.25; b.bank = 0; b.climb = 0; }
        b.glideNow = down ? 0 : Math.sin(t * 1.3 + b.phase) < -1 + 2 * sp.glide ? 1 : 0;
        b.flap += dt * sp.beat * (0.9 + 0.2 * Math.sin(b.phase));
        b.px = b.pos.x; b.py = b.pos.y; b.pz = b.pos.z;
      }
    }
    for (const k of Object.values(kinds)) k.prepare();
  }
  let lastF = null;
  /** Daylight from the day/night cycle: keeps the flocks' clock in step with dawn and dusk. */
  function setDaylight(f) {
    if (lastF !== null) {
      if (lastF < 0.5 && f >= 0.5) hour = DAWN_HALF;
      else if (lastF >= 0.5 && f < 0.5) hour = DUSK_HALF;
    }
    // a jump in the light (the time set by hand) puts the clock in the right half of the day
    if (lastF === null || Math.abs(f - lastF) > 0.3) hour = f >= 0.5 ? (hour > 6 && hour < 18.2 ? hour : 10) : hour < 6 || hour > 18 ? hour : 22;
    lastF = f;
  }
  return { kinds, flocks, update, setDaylight, setHour: (h) => { hour = h; }, brolgas };
}
