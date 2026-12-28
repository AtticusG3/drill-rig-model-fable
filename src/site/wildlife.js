import * as THREE from 'three';
import { registerMaterial } from '../materials.js';
import { terrainHeight, WIND, mulberry32, insidePad, nearRoad } from './terrain.js';
import { STOCK_BORE } from '../environment.js';
import { buildCattle, BREEDS, cattleCoat, strideLength } from './animals/cattle.js';
import { buildHorses, STOCK_HORSE_COATS, BRUMBY_COATS, horseCoat } from './animals/horses.js';
import { buildKangaroos, buildEmus, ROO_COATS, rooCoat, EMU_COATS, emuCoat, HOP_RATE, emuStride } from './animals/natives.js';

const UNLIT = [];      // unlit materials that must be dimmed by hand at night

/*
 * A mob of cattle on a station. Breeds from the owner's list, in the mix a commercial mob near
 * Alpha might carry: mostly Droughtmaster and Brahman-type, with some Santa Gertrudis and Brangus.
 */
/* Brumbies run wild well out on the far side of the road, only ever seen a long way off. */
const BRUMBY_N = 5;

const MOB = [
  ['droughtmaster', 7], ['brahman', 6], ['santa', 4], ['brangus', 4],
];

/** Wandering herd inside a rectangular paddock zone (convex, so straight walks never leave it). */
class Herd {
  constructor(kind, count, zone, rnd, make) {
    this.kind = kind;
    this.zone = zone;
    this.rnd = rnd;
    this.animals = [];
    this.center = new THREE.Vector2(zone.cx, zone.cz);
    this.centerTarget = this.center.clone();
    this.moveTimer = 20 + rnd() * 30;
    this.spook = 0;
    this.held = false;           // true while something else directs the animals (see sendTo)
    this.restBias = 0;           // how much the herd wants to lie down now (heat of the day, night)
    for (let i = 0; i < count; i++) {
      const a = make(i);
      const p = this.pickNear(this.center, 16);
      a.x = p.x;
      a.z = p.y;
      a.heading = rnd() * Math.PI * 2;
      a.state = 'graze';
      a.timer = rnd() * 12;
      a.phase = rnd() * 6;
      a.cyc = a.phase;
      a.neckPitch = 0.9;
      a.headPitch = -0.25;
      a.headYaw = 0;
      a.graze = 1;
      a.rest = 0;
      a.speed = 0;
      a.tx = a.x;
      a.tz = a.z;
      a.tailPhase = rnd() * 6;
      a.side = rnd() < 0.5 ? 1 : -1;
      a.creep = rnd() * 4;
      this.animals.push(a);
    }
  }

  ok(x, z) {
    const zn = this.zone;
    if (x < zn.x0 || x > zn.x1 || z < zn.z0 || z > zn.z1) return false;
    if (insidePad(x, z, 12) || nearRoad(x, z, 6)) return false;
    if (Math.abs(x - (STOCK_BORE.x + 6.5)) < 4.5 && Math.abs(z - (STOCK_BORE.z + 1.5)) < 4.5) return false;   // stock tank
    if (Math.abs(x - STOCK_BORE.x) < 2.2 && Math.abs(z - STOCK_BORE.z) < 2.2) return false;                   // windmill
    if (Math.abs(x - (STOCK_BORE.x + 7)) < 3.9 && Math.abs(z - (STOCK_BORE.z - 5)) < 1.3) return false;             // trough
    return true;
  }

  pickNear(c, radius) {
    for (let k = 0; k < 30; k++) {
      const a = this.rnd() * Math.PI * 2;
      const r = Math.sqrt(this.rnd()) * radius;
      const x = c.x + Math.cos(a) * r;
      const z = c.y + Math.sin(a) * r;
      if (this.ok(x, z)) return new THREE.Vector2(x, z);
    }
    return c.clone();
  }

  /** Send one animal to a point at up to `speed` m/s. Set `held` first so the herd does not wander off. */
  sendTo(a, x, z, speed) {
    a.tx = x;
    a.tz = z;
    a.state = 'walk';
    a.run = 1;
    a.topSpeed = speed;
    a.timer = 0;
  }

  /** Hand the animals back to their own routine, from wherever they are. */
  release() {
    if (!this.held) return;
    this.held = false;
    for (const a of this.animals) {
      a.topSpeed = 0;
      if (a.state !== 'walk') continue;
      a.tx = a.x;                 // pull up here and go back to grazing
      a.tz = a.z;
    }
  }

  update(dt, t, particles, dustColor) {
    const rnd = this.rnd;
    const horse = this.kind === 'horse';
    const cattle = this.kind === 'cattle';
    // the herd centre drifts to a new spot every so often; horses sometimes canter there together
    if (!this.held) this.moveTimer -= dt;
    if (this.moveTimer <= 0) {
      const zn = this.zone;
      for (let k = 0; k < 30; k++) {
        const x = zn.x0 + 14 + rnd() * (zn.x1 - zn.x0 - 28);
        const z = zn.z0 + 14 + rnd() * (zn.z1 - zn.z0 - 28);
        if (this.ok(x, z)) { this.centerTarget.set(x, z); break; }
      }
      this.moveTimer = (horse ? 35 : 70) + rnd() * 60;
      this.spook = horse && rnd() < 0.7 ? 1 : 0;
      for (const a of this.animals) {
        if (a.state === 'rest' && rnd() < 0.7) continue;      // most of the lying cattle stay put
        if (rnd() < (horse ? 1 : 0.6)) {
          const p = this.pickNear(this.centerTarget, horse ? 12 : 18);
          a.tx = p.x;
          a.tz = p.y;
          a.state = a.state === 'rest' ? 'rise' : 'walk';
          a.run = this.spook;
          a.timer = rnd() * (horse ? 1.5 : 6);     // staggered start
        }
      }
    }
    this.center.lerp(this.centerTarget, Math.min(1, dt * 0.05));

    // keep a body length apart: nudge any pair that has drifted into each other
    const gap = horse ? 2.2 : 2.0;
    for (let i = 0; i < this.animals.length; i++) {
      const a = this.animals[i];
      for (let j = i + 1; j < this.animals.length; j++) {
        const b = this.animals[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > gap || d < 1e-6 || this.held) continue;
        const push = Math.min(0.5, (gap - d) * 0.5) * dt;
        const ux = dx / d, uz = dz / d;
        if (this.ok(a.x - ux * push, a.z - uz * push)) { a.x -= ux * push; a.z -= uz * push; }
        if (this.ok(b.x + ux * push, b.z + uz * push)) { b.x += ux * push; b.z += uz * push; }
      }
    }

    for (const a of this.animals) {
      a.timer -= dt;
      let wantSpeed = 0;
      if (a.state === 'graze' || a.state === 'idle') {
        if (a.timer <= 0 && !this.held) {
          const r = rnd();
          const lie = cattle ? 0.12 + 0.35 * this.restBias : 0;
          if (r < 0.45 * (1 - lie)) {
            const p = this.pickNear(new THREE.Vector2(a.x, a.z).lerp(this.centerTarget, 0.35), 9);
            a.tx = p.x;
            a.tz = p.y;
            a.state = 'walk';
            a.run = 0;
            a.timer = 0;
          } else if (r > 1 - lie) {
            a.state = 'rest';
            a.timer = 40 + rnd() * 90;
          } else {
            a.state = r < 0.8 ? 'graze' : 'idle';
            a.timer = 5 + rnd() * 14;
          }
        }
        // grazing cattle step forward a pace or two at a time, head still down
        if (a.state === 'graze' && cattle) {
          a.creep -= dt;
          if (a.creep < 0) {
            if (a.creep < -1.6) a.creep = 3 + rnd() * 6;
            const nx = a.x + Math.sin(a.heading) * 0.8, nz = a.z + Math.cos(a.heading) * 0.8;
            if (this.ok(nx, nz)) wantSpeed = 0.3;
            else a.heading += dt * 0.8;
          }
        }
      } else if (a.state === 'rest') {
        if (a.timer <= 0 && !this.held) { a.state = 'rise'; a.timer = 0; }
      } else if (a.state === 'rise') {
        // stands up first, then goes wherever it was sent
        if (a.rest <= 0.001 && a.timer <= 0) { a.state = Math.hypot(a.tx - a.x, a.tz - a.z) > 0.6 ? 'walk' : 'idle'; a.timer = a.state === 'idle' ? 4 + rnd() * 6 : 0; }
      } else if (a.timer <= 0) {
        const dx = a.tx - a.x;
        const dz = a.tz - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.6) {
          a.state = rnd() < 0.75 ? 'graze' : 'idle';
          a.timer = 6 + rnd() * 16;
          a.run = 0;
        } else {
          const want = Math.atan2(dx, dz);
          let dh = want - a.heading;
          dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          a.heading += THREE.MathUtils.clamp(dh, -dt * (a.run ? 2.4 : 1.3), dt * (a.run ? 2.4 : 1.3));
          const top = a.topSpeed ? a.topSpeed : a.run ? 6.5 : horse ? 1.35 : 0.95;
          wantSpeed = Math.min(top, 0.4 + dist * 0.8) * (Math.abs(dh) > 1 ? 0.35 : 1);
        }
      }
      // lying down and getting up take a few seconds
      const restWant = a.state === 'rest' ? 1 : 0;
      a.rest = THREE.MathUtils.clamp(a.rest + Math.sign(restWant - a.rest) * dt / 3.2, 0, 1);
      if (a.rest > 0) wantSpeed = 0;
      a.speed += THREE.MathUtils.clamp(wantSpeed - a.speed, -dt * 3, dt * (a.run ? 3 : 1));
      if (a.speed > 0.01) {
        a.x += Math.sin(a.heading) * a.speed * dt;
        a.z += Math.cos(a.heading) * a.speed * dt;
        a.cyc += (a.speed * dt) / strideLength(this.kind, a.speed, a.scale);      // a gallop is a longer stride, not just a faster one
      }
      a.phase = a.cyc;

      // head carriage: down on the grass, up to look about, level when walking
      const grazing = a.state === 'graze' && a.speed < 0.5 ? 1 : 0;
      a.graze += (grazing - a.graze) * Math.min(1, dt * 1.6);
      const run = a.speed > 3;
      const neckRest = horse ? (a.state === 'idle' ? -0.15 : 0.05) : a.state === 'idle' ? -0.25 : -0.1;      // negative pitch raises the head
      const neckWant = run ? neckRest + 0.3 : neckRest;
      a.neckPitch += (neckWant - a.neckPitch) * Math.min(1, dt * 2.2);
      const headWant = grazing ? (horse ? -0.2 : -0.25) + Math.sin(t * 0.8 + a.tailPhase) * 0.06 : horse ? 0.25 : 0;
      a.headPitch += (headWant - a.headPitch) * Math.min(1, dt * 2.2);
      const yawWant = a.state === 'idle' || a.state === 'rest' ? Math.sin(t * 0.25 + a.tailPhase) * 0.55 : grazing ? Math.sin(t * 0.5 + a.tailPhase * 2) * 0.25 : 0;
      a.headYaw += (yawWant - a.headYaw) * Math.min(1, dt * 1.5);

      a.group.position.set(a.x, terrainHeight(a.x, a.z), a.z);

      if (run && particles && rnd() < dt * 9) {
        particles.emit(a.x - Math.sin(a.heading) * 0.8, a.group.position.y + 0.2, a.z - Math.cos(a.heading) * 0.8, WIND.x + (rnd() - 0.5), 0.5 + rnd() * 0.5, WIND.z + (rnd() - 0.5), { life: 2 + rnd(), size: 0.7, grow: 3, alpha: 0.22, color: dustColor });
      }
    }
  }
}

/**
 * A brumby mob far out to the south-east, 300 to 420 m from the rig: grazing, walking on, and now
 * and then trotting off. They are never part of `herds`, so the Melbourne Cup leaves them alone.
 */
function buildBrumbies(kind, rnd) {
  const centre = new THREE.Vector2(330, 260);
  const target = centre.clone();
  const mob = [];
  for (let i = 0; i < BRUMBY_N; i++) {
    mob.push(kind.add({
      kind: 'horse', brumby: true, x: centre.x + (rnd() - 0.5) * 20, z: centre.y + (rnd() - 0.5) * 20, heading: rnd() * 6.3,
      speed: 0, cyc: rnd(), neckPitch: 0, headPitch: 0.25, headYaw: 0, graze: 1, tailPhase: rnd() * 6, side: rnd() < 0.5 ? 1 : -1,
      scale: 0.9 + rnd() * 0.1, state: 'graze', timer: rnd() * 10, lodScale: 0.2,
      colours: horseCoat(BRUMBY_COATS[i % BRUMBY_COATS.length]),
    }));
  }
  let moveIn = 30 + rnd() * 40, trot = false;
  function update(dt) {
    moveIn -= dt;
    if (moveIn <= 0) {
      const a = rnd() * Math.PI * 2, r = 330 + rnd() * 80;
      // well east of the access road and south of the horse paddock, 300 m or more from the rig
      target.set(Math.max(170, Math.cos(a) * r * 0.6 + 260), 180 + Math.abs(Math.sin(a)) * 160);
      trot = rnd() < 0.4;
      moveIn = 50 + rnd() * 60;
    }
    centre.lerp(target, Math.min(1, dt * (trot ? 0.06 : 0.02)));
    for (const b of mob) {
      b.timer -= dt;
      const dx = centre.x - b.x + Math.sin(b.tailPhase) * 9, dz = centre.y - b.z + Math.cos(b.tailPhase) * 9;
      const d = Math.hypot(dx, dz);
      const want = d > 4 ? Math.min(trot ? 3.2 : 1.3, d * 0.3) : 0;
      b.speed += Math.max(-dt * 2, Math.min(dt, want - b.speed));
      if (b.speed > 0.05) {
        const h = Math.atan2(dx, dz);
        let dh = Math.atan2(Math.sin(h - b.heading), Math.cos(h - b.heading));
        b.heading += Math.max(-dt, Math.min(dt, dh));
        b.x += Math.sin(b.heading) * b.speed * dt;
        b.z += Math.cos(b.heading) * b.speed * dt;
        b.cyc += (b.speed * dt) / strideLength('horse', b.speed, b.scale);
      }
      b.graze += ((b.speed < 0.3 ? 1 : 0) - b.graze) * Math.min(1, dt * 1.5);
      placeItem(b);
    }
  }
  return { mob, update };
}

/*
 * Red kangaroos: a mob of seven, a big red male, does and a young one. They lie up in the shade by
 * day and come out to graze in the open at dusk and dawn, crawling slowly on all fours with the
 * tail as a fifth leg, sitting up to look about, and hopping off now and then. At night they keep
 * grazing (they are mostly nocturnal), and in the morning they hop back to the trees.
 *
 * Emus: a group of three walking the fence line west of the pad, pecking at the ground as they go,
 * sometimes breaking into a run.
 *
 * Both keep at least 25 m off the pad and clear of the road, and never enter the cattle or horse
 * herd logic, so trucks, herds and the Melbourne Cup are not affected.
 */
const ROO_N = 7;
const EMU_N = 3;
const ROO_SHADE = new THREE.Vector2(-150, -150);     // a stand of trees to the south-west where they lie up
const ROO_FEED = new THREE.Vector2(-110, -40);       // open grass they come out to at dusk
const EMU_LINE = [[-90, -120], [-90, 60]];           // the line they walk along, west of the pad

/** Daylight 1 at noon to 0 at night; dusk and dawn are the in-between. */
const activeRoo = (daylight) => daylight < 0.55;

function okWild(x, z) {
  return !insidePad(x, z, 25) && !nearRoad(x, z, 10) && Math.hypot(x - STOCK_BORE.x, z - STOCK_BORE.z) > 15;
}

function buildNatives(roos, emus, rnd) {
  const mob = [];
  for (let i = 0; i < ROO_N; i++) {
    const male = i === 0, joey = i === ROO_N - 1;
    const coats = male ? ROO_COATS.male : ROO_COATS.female;
    mob.push(roos.add({
      kind: 'kangaroo', male, x: ROO_SHADE.x + (rnd() - 0.5) * 20, z: ROO_SHADE.y + (rnd() - 0.5) * 20, heading: rnd() * 6.3,
      speed: 0, cyc: rnd(), mode: 'rest', alert: 0, look: 0, headYaw: 0, phase0: rnd() * 6, t: 0,
      scale: male ? 1.12 : joey ? 0.55 : 0.75 + rnd() * 0.1, timer: rnd() * 8, tx: 0, tz: 0, off: new THREE.Vector2((rnd() - 0.5) * 26, (rnd() - 0.5) * 26),
      colours: rooCoat(coats[Math.floor(rnd() * coats.length)]),
    }));
  }
  const birds = [];
  for (let i = 0; i < EMU_N; i++) {
    birds.push(emus.add({
      kind: 'emu', x: EMU_LINE[0][0] + (rnd() - 0.5) * 6, z: EMU_LINE[0][1] + 40 + i * 6, heading: 0, speed: 0, cyc: rnd(), peck: 0, headYaw: 0,
      scale: 0.92 + rnd() * 0.12, u: 0.2 + i * 0.03, dir: 1, timer: rnd() * 5, state: 'walk', run: 0,
      colours: emuCoat(EMU_COATS[i % EMU_COATS.length]),
    }));
  }
  let daylight = 1;

  function steer(a, tx, tz, top, dt, turn = 1.5) {
    const dx = tx - a.x, dz = tz - a.z;
    const d = Math.hypot(dx, dz);
    const want = d > 0.8 ? Math.min(top, 0.3 + d * 0.6) : 0;
    a.speed += THREE.MathUtils.clamp(want - a.speed, -dt * 3, dt * 2);
    if (d > 0.3) {
      const h = Math.atan2(dx, dz);
      const dh = Math.atan2(Math.sin(h - a.heading), Math.cos(h - a.heading));
      a.heading += THREE.MathUtils.clamp(dh, -dt * turn, dt * turn);
    }
    const nx = a.x + Math.sin(a.heading) * a.speed * dt, nz = a.z + Math.cos(a.heading) * a.speed * dt;
    if (okWild(nx, nz)) { a.x = nx; a.z = nz; } else a.speed *= 0.5;
    return d;
  }

  function update(dt, t) {
    const night = activeRoo(daylight);
    for (const r of mob) {
      r.t = t;
      r.timer -= dt;
      const home = night ? ROO_FEED : ROO_SHADE;
      const gx = home.x + r.off.x, gz = home.y + r.off.y;
      const far = Math.hypot(gx - r.x, gz - r.z);
      if (far > 20) {
        // hop over to the feeding ground at dusk, or back to the shade in the morning
        r.mode = 'hop';
        const v = r.male ? 6.5 : 5.5;
        steer(r, gx, gz, v * r.scale + 1, dt, 2);
        r.cyc += dt * HOP_RATE;
        r.alert = 0;
      } else if (!night) {
        // lying up in the shade: sitting, sometimes standing tall to look about
        if (r.timer <= 0) { r.alert = rnd() < 0.25 ? 1 : 0; r.timer = 6 + rnd() * 14; r.headYaw = (rnd() - 0.5) * 1.2; }
        r.mode = 'rest';
        r.speed = Math.max(0, r.speed - dt * 3);
      } else {
        // grazing: crawl on a step at a time, sit up and look, or hop a few metres
        if (r.timer <= 0) {
          const k = rnd();
          if (k < 0.5) { r.mode = 'graze'; r.timer = 4 + rnd() * 8; r.look = 0; }
          else if (k < 0.75) { r.mode = 'crawl'; r.timer = 2 + rnd() * 3; r.tx = r.x + (rnd() - 0.5) * 4; r.tz = r.z + (rnd() - 0.5) * 4; }
          else if (k < 0.92) { r.mode = 'rest'; r.alert = rnd() < 0.5 ? 1 : 0; r.timer = 3 + rnd() * 5; r.headYaw = (rnd() - 0.5) * 1.2; }
          else { r.mode = 'hop'; r.timer = 1.2 + rnd(); r.tx = gx + (rnd() - 0.5) * 16; r.tz = gz + (rnd() - 0.5) * 16; }
        }
        if (r.mode === 'crawl') { steer(r, r.tx, r.tz, 0.35 * r.scale, dt); r.cyc += dt * 0.9; }
        else if (r.mode === 'hop') { steer(r, r.tx, r.tz, 4.5 * r.scale, dt, 2); r.cyc += dt * HOP_RATE; }
        else r.speed = Math.max(0, r.speed - dt * 3);
        r.look += ((r.mode === 'graze' && Math.sin(t * 0.5 + r.phase0) > 0.85 ? 1 : 0) - r.look) * Math.min(1, dt * 2);
      }
      placeItem(r);
    }
    for (const e of birds) {
      e.timer -= dt;
      if (e.timer <= 0) {
        const k = rnd();
        e.state = k < 0.55 ? 'walk' : k < 0.9 ? 'peck' : 'run';
        e.timer = e.state === 'run' ? 3 + rnd() * 3 : 3 + rnd() * 8;
      }
      // walk up and down the fence line, turning at each end
      const top = e.state === 'run' ? 7 + rnd() * 0.5 : e.state === 'walk' ? 1.2 : 0;
      e.u += (e.dir * e.speed * dt) / 180;
      if (e.u > 0.95) e.dir = -1;
      if (e.u < 0.05) e.dir = 1;
      const tx = EMU_LINE[0][0] + (EMU_LINE[1][0] - EMU_LINE[0][0]) * (e.u + e.dir * 0.05) + Math.sin(e.u * 20 + e.scale * 9) * 3;
      const tz = EMU_LINE[0][1] + (EMU_LINE[1][1] - EMU_LINE[0][1]) * (e.u + e.dir * 0.05);
      if (top > 0) steer(e, tx, tz, top, dt, 2.5);
      else e.speed = Math.max(0, e.speed - dt * 3);
      e.peck += ((e.state === 'peck' && Math.sin(t * 2.5 + e.scale * 30) > 0 ? 1 : 0) - e.peck) * Math.min(1, dt * 5);
      e.cyc += (e.speed * dt) / (emuStride(e.speed) * e.scale);
      placeItem(e);
    }
  }
  return { mob, birds, update, setDaylight: (f) => { daylight = f; } };
}

/** Copy a herd animal's state into the fields its instanced kind draws from. */
function placeItem(a) {
  a.px = a.x;
  a.pz = a.z;
  a.py = terrainHeight(a.x, a.z);
  const s = Math.sin(a.heading), c = Math.cos(a.heading);
  const half = 0.8 * a.scale;
  a.pitch = Math.atan2(terrainHeight(a.x - s * half, a.z - c * half) - terrainHeight(a.x + s * half, a.z + c * half), 2 * half);
}

/* ---------------- Tumbleweeds ---------------- */
function buildTumbleweed() {
  const g = new THREE.Group();
  const twig = new THREE.LineBasicMaterial({ color: 0x8a744e });
  const twig2 = new THREE.LineBasicMaterial({ color: 0xb09a6c });
  for (const m of [twig, twig2]) UNLIT.push({ m, base: m.color.clone() });
  // irregular twig ball: jitter each vertex radially (same offset for coincident vertices)
  const ragged = (geom, amount, seed) => {
    const p = geom.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const h = Math.sin(p.getX(i) * 12.9898 + p.getY(i) * 78.233 + p.getZ(i) * 37.719 + seed) * 43758.5453;
      const k = 1 - amount + (h - Math.floor(h)) * amount * 1.6;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    return new THREE.WireframeGeometry(geom);
  };
  const a = new THREE.LineSegments(ragged(new THREE.IcosahedronGeometry(1, 3), 0.3, 1), twig);
  const b = new THREE.LineSegments(ragged(new THREE.IcosahedronGeometry(0.85, 2), 0.35, 2), twig2);
  b.rotation.set(0.6, 0.4, 0.2);
  const c = new THREE.LineSegments(ragged(new THREE.OctahedronGeometry(0.62, 3), 0.4, 3), twig);
  c.rotation.set(0.2, 1.1, 0.7);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), registerMaterial(new THREE.MeshStandardMaterial({ color: 0x8f7a54, roughness: 1, transparent: true, opacity: 0.35, depthWrite: false })));
  g.add(a, b, c, core);
  return g;
}

/* ---------------- Birds (kites circling on the thermals) ---------------- */
function buildBird() {
  const g = new THREE.Group();
  const m = registerMaterial(new THREE.MeshStandardMaterial({ color: 0x3a2e26, roughness: 1, side: THREE.DoubleSide }));
  const wingGeom = new THREE.BufferGeometry();
  wingGeom.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, 0, 0, -0.3, 1.25, 0, -0.05, 1.25, 0, -0.05, 0, 0, 0.25, 0.9, 0, 0.2], 3));
  wingGeom.computeVertexNormals();
  const wl = new THREE.Group();
  const wr = new THREE.Group();
  wl.add(new THREE.Mesh(wingGeom, m));
  const r = new THREE.Mesh(wingGeom, m);
  r.scale.x = -1;
  wr.add(r);
  g.add(wl, wr);
  const bodyM = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.9, 5), m);
  bodyM.rotation.x = Math.PI / 2;
  g.add(bodyM);
  const tailGeom = new THREE.BufferGeometry();
  tailGeom.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.3, -0.22, 0, -0.75, 0.22, 0, -0.75], 3));
  tailGeom.computeVertexNormals();
  g.add(new THREE.Mesh(tailGeom, m));
  return { group: g, wl, wr };
}

export function buildWildlife(particles) {
  const group = new THREE.Group();
  group.name = 'Wildlife';
  const rnd = mulberry32(4242);
  const DUST = new THREE.Color(0xc98e68);

  const clock = { t: 0 };
  const cattleN = MOB.reduce((n, [, k]) => n + k, 0);
  const cattleKind = buildCattle(cattleN, clock);
  const breedOf = MOB.flatMap(([b, k]) => Array(k).fill(b));
  const cattle = new Herd('cattle', cattleN, { x0: -210, x1: -68, z0: -70, z1: 160, cx: STOCK_BORE.x + 18, cz: STOCK_BORE.z - 14 }, rnd, (i) => {
    const breed = BREEDS[breedOf[i]];
    const calf = i > 0 && rnd() < 0.2;
    const bull = i === 0 || i === 7;          // a Droughtmaster and a Brahman bull run with the mob
    const a = cattleKind.add({
      kind: 'cattle', breed, breedName: breedOf[i], calf, bull, group: new THREE.Object3D(),
      scale: breed.scale * (calf ? 0.56 : bull ? 1.12 : 0.93 + rnd() * 0.12),
      humpK: bull ? 1.35 : calf ? 0.45 : 0.85 + rnd() * 0.3,
      horned: !calf && rnd() < breed.horned,
      colours: cattleCoat(breed, rnd()),
    });
    return a;
  });
  group.add(...cattleKind.meshes);
  // the station's Australian Stock Horses: 14.2 to 16 hands, so 0.95 to 1.07 of the 15 hand model
  const horseKind = buildHorses(4 + BRUMBY_N, clock);
  const horses = new Herd('horse', 4, { x0: 68, x1: 210, z0: -130, z1: 26, cx: 96, cz: -22 }, rnd, (i) => horseKind.add({
    kind: 'horse', group: new THREE.Object3D(), scale: 0.95 + rnd() * 0.12,
    colours: horseCoat(STOCK_HORSE_COATS[(i * 2 + Math.floor(rnd() * 2)) % STOCK_HORSE_COATS.length]),
  }));
  group.add(...horseKind.meshes);
  const herds = [cattle, horses];
  const brumbies = buildBrumbies(horseKind, rnd);
  const rooKind = buildKangaroos(ROO_N);
  const emuKind = buildEmus(EMU_N);
  const natives = buildNatives(rooKind, emuKind, mulberry32(7171));      // own random stream: the herds see no change
  group.add(...rooKind.meshes, ...emuKind.meshes);

  // soft blob shadows (the sun shadow map only covers the pad)
  const all = [...cattle.animals, ...horses.animals];
  const TUMBLE_N = 5;
  const blobGeom = new THREE.CircleGeometry(1, 14);
  blobGeom.rotateX(-Math.PI / 2);
  const blobs = new THREE.InstancedMesh(blobGeom, new THREE.MeshBasicMaterial({ color: 0x2a1408, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), all.length + TUMBLE_N);
  blobs.frustumCulled = false;
  blobs.renderOrder = 2;
  group.add(blobs);
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  // tumbleweeds roll downwind on lines that pass either side of the pad
  const perp = new THREE.Vector3(-WIND.z, 0, WIND.x);
  const rollAxis = new THREE.Vector3().crossVectors(UP, WIND).normalize();
  const weeds = [];
  for (let i = 0; i < TUMBLE_N; i++) {
    const w = { group: buildTumbleweed(), active: false, u: 0, l: 0, r: 0.5, speed: 5, bounce: 0, wob: 0, spin: 0 };
    w.group.visible = false;
    group.add(w.group);
    weeds.push(w);
  }
  let nextWeed = 3;
  function spawnWeed(t) {
    const w = weeds.find((x) => !x.active);
    if (!w) return;
    w.active = true;
    w.group.visible = true;
    w.r = 0.35 + rnd() * 0.45;
    w.l = (rnd() < 0.65 ? 1 : -1) * (80 + rnd() * 120);      // lateral offset: never crosses the pad
    w.u = -260;
    w.speed = 4 + rnd() * 3.5;
    w.bounce = rnd() * 6;
    w.wob = rnd() * 6;
    w.spin = 0;
    w.group.scale.setScalar(w.r);
    nextWeed = t + 5 + rnd() * 16;
  }

  const birds = [];
  for (let i = 0; i < 3; i++) {
    const b = buildBird();
    b.radius = 45 + rnd() * 60;
    b.height = 55 + rnd() * 40;
    b.angle = rnd() * 6;
    b.rate = (0.07 + rnd() * 0.05) * (rnd() < 0.5 ? 1 : -1);
    b.cx = -60 + rnd() * 200;
    b.cz = 60 + rnd() * 120;
    b.group.scale.setScalar(1.5);
    group.add(b.group);
    birds.push(b);
  }

  function update(dt, t) {
    clock.t = t;
    for (const h of herds) h.update(dt, t, particles, DUST);
    for (const a of cattle.animals) placeItem(a);
    for (const a of horses.animals) placeItem(a);
    brumbies.update(dt, t);
    natives.update(dt, t);
    cattleKind.prepare();
    horseKind.prepare();
    rooKind.prepare();
    emuKind.prepare();

    if (t >= nextWeed) spawnWeed(t);
    const gust = 1 + 0.45 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 1.3);
    weeds.forEach((w, i) => {
      const bi = all.length + i;
      if (!w.active) {
        blobs.setMatrixAt(bi, _m.makeScale(0, 0, 0));
        return;
      }
      const v = w.speed * Math.max(0.35, gust);
      w.u += v * dt;
      w.bounce += dt * (2.5 + v * 0.5);
      w.spin += (v * dt) / w.r;
      const lat = w.l + Math.sin(w.u * 0.03 + w.wob) * 6;
      const x = perp.x * lat + WIND.x * w.u;
      const z = perp.z * lat + WIND.z * w.u;
      const hop = Math.pow(Math.abs(Math.sin(w.bounce)), 0.7) * w.r * (0.5 + v * 0.14);
      const y0 = terrainHeight(x, z);
      w.group.position.set(x, y0 + w.r * 0.9 + hop, z);
      w.group.quaternion.setFromAxisAngle(rollAxis, w.spin);
      const sh = w.r * (1 - Math.min(0.5, hop * 0.3));
      blobs.setMatrixAt(bi, _m.compose(_p.set(x, y0 + 0.06, z), _q.identity(), _s.set(sh, 1, sh)));
      if (w.u > 260) {
        w.active = false;
        w.group.visible = false;
      }
    });

    all.forEach((a, i) => {
      const len = a.kind === 'cattle' ? 1.25 : 1.2;
      _q.setFromAxisAngle(UP, a.heading);
      const sc = a.scale * (a.kind === 'cattle' ? 1 + 0.25 * a.rest : 1);
      blobs.setMatrixAt(i, _m.compose(_p.set(a.x + 0.25, a.group.position.y + 0.07, a.z - 0.15), _q, _s.set(0.55 * sc, 1, len * sc)));
    });
    blobs.instanceMatrix.needsUpdate = true;

    for (const b of birds) {
      b.angle += b.rate * dt;
      b.cx += WIND.x * dt * 0.4;
      b.cz += WIND.z * dt * 0.4;
      if (Math.abs(b.cx) > 260) b.cx *= -0.9;
      if (Math.abs(b.cz) > 260) b.cz *= -0.9;
      const x = b.cx + Math.cos(b.angle) * b.radius;
      const z = b.cz + Math.sin(b.angle) * b.radius;
      b.group.position.set(x, b.height + Math.sin(t * 0.2 + b.radius) * 4, z);
      const dir = Math.sign(b.rate);
      b.group.rotation.set(0, Math.atan2(-Math.sin(b.angle) * dir, Math.cos(b.angle) * dir), 0);
      b.group.rotateZ(-0.35 * dir);                       // bank into the turn
      const flap = Math.sin(t * 0.9 + b.radius) > 0.93 ? Math.sin(t * 9) * 0.5 : 0.12;
      b.wl.rotation.z = flap;
      b.wr.rotation.z = -flap;
    }
  }
  update(0, 0);

  function setDaylight(f) {
    // cattle camp in the heat of the middle of the day and at night
    cattle.restBias = f < 0.2 ? 1 : 0;
    natives.setDaylight(f);
    const k = 0.06 + 0.94 * f;
    for (const u of UNLIT) u.m.color.copy(u.base).multiplyScalar(k);
    blobs.material.opacity = 0.32 * f;
    for (const b of birds) b.group.visible = f > 0.35;      // kites roost at night
  }

  return { group, update, herds, brumbies: brumbies.mob, kangaroos: natives.mob, emus: natives.birds, weeds, birds, setDaylight };
}
