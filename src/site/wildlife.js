import * as THREE from 'three';
import { registerMaterial } from '../materials.js';
import { terrainHeight, WIND, mulberry32, insidePad, nearRoad } from './terrain.js';
import { STOCK_BORE } from '../environment.js';
import { buildCattle, BREEDS, cattleCoat, strideLength } from './animals/cattle.js';
import { buildHorses, STOCK_HORSE_COATS, BRUMBY_COATS, horseCoat } from './animals/horses.js';
import { buildBirds } from './animals/flocks.js';
import { buildInsects } from './animals/insects.js';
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
 * Each kangaroo has its own spot at the resting ground and at the feeding ground, on its own lane
 * across the line between the two, so the mob never piles up: the trips there and back run side by
 * side, a lane apart. While feeding, a kangaroo only sets off for a place it can reach without
 * coming within a body length of another, and while moving it eases off behind one in its way
 * rather than pushing past. Nothing is ever pushed sideways.
 *
 * Emus: a group of three walking the fence line west of the pad, pecking at the ground as they go,
 * sometimes breaking into a run.
 *
 * Both keep at least 25 m off the pad and clear of the road, and never enter the cattle or horse
 * herd logic, so trucks, herds and the Melbourne Cup are not affected.
 */
const ROO_N = 7;
const EMU_N = 3;
const ROO_SHADE = new THREE.Vector2(-168, -104);     // near flat ground by a few trees to the north-west, south of the dry creek, where they lie up
const ROO_FEED = new THREE.Vector2(-110, -40);       // open grass they come out to at dusk
const EMU_LINE = [[-90, -120], [-90, 60]];           // the line they walk along, west of the pad
/**
 * An emu's drawn body on the ground at scale 1 (natives.js emuGeometry, the feather body): 1.24 m
 * long and 0.54 m wide, centred 0.12 m behind the legs. Emus keep their bodies, so taken (a capsule
 * along the heading, length and width both), at least EMU_GAP apart, and pass a body width and a
 * half to the side: close enough to read as a mob, never through each other.
 */
const EMU_BODY = { length: 1.24, width: 0.54, back: 0.12 };
const EMU_GAP = 0.2;
const EMU_FLOOR = 0.13;                              // never closer than this, whatever the turn
/** Nose to tail tip of a kangaroo at scale 1 (natives.js), in metres. */
export const ROO_LENGTH = 1.75;
/** Closest two kangaroos may stand, centre to centre: a body length suited to the two of them. */
export const rooGap = (a, b) => 0.5 * ROO_LENGTH * (a.scale + b.scale);
const ROO_RINGS = ['body', 'tail'];              // contact shadow: one soft blob under each
/** Middle darkness of a kangaroo's contact shadow, as a share of the blob mesh's opacity (0.32). */
const ROO_SHADOW = 1.7;
/*
 * Ground footprints of the three resting shapes (natives.js LIE_SHAPE, the crouched rest), side 1,
 * at scale 1: body and tail as [forward of the root, across towards the side the tail curves to,
 * half length, half width, turn towards that side], measured from the posed model.
 */
const LIE_PRINTS = [
  { body: [0.11, -0.01, 0.4, 0.19, 0.02], tail: [-0.73, -0.26, 0.47, 0.11, 0.68] },
  { body: [0.13, -0.01, 0.39, 0.2, 0.03], tail: [-0.79, -0.09, 0.46, 0.08, 0.14] },
  { body: [0.11, -0.01, 0.4, 0.18, 0.02], tail: [-0.79, 0.04, 0.47, 0.12, -0.26] },
];
const ROO_KEEP = 0.15;                              // metres a moving kangaroo keeps outside the gap
const ROO_LANE = 3;                                  // metres between lanes, across the trip line
const ROO_ROAM = 8;                                  // how far from its spot a kangaroo feeds

/** Daylight 1 at noon to 0 at night; dusk and dawn are the in-between. */
const activeRoo = (daylight) => daylight < 0.55;

function okWild(x, z) {
  return !insidePad(x, z, 25) && !nearRoad(x, z, 10) && Math.hypot(x - STOCK_BORE.x, z - STOCK_BORE.z) > 15;
}

/** Closest distance between segments ab and cd in plan. */
function segSeg(ax, az, bx, bz, cx, cz, dx, dz) {
  const pt = (px, pz, x0, z0, x1, z1) => {
    const ux = x1 - x0, uz = z1 - z0, L = ux * ux + uz * uz;
    const t = L > 1e-9 ? Math.max(0, Math.min(1, ((px - x0) * ux + (pz - z0) * uz) / L)) : 0;
    return Math.hypot(px - x0 - t * ux, pz - z0 - t * uz);
  };
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  if (o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0) return 0;
  return Math.min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz));
}

/** Plan footprint of a kangaroo lying or sitting at (x, z) facing h: toes to tail tip, and its half width. */
const footprint = (x, z, h, s) => [x + Math.sin(h) * 1.1 * s, z + Math.cos(h) * 1.1 * s, x - Math.sin(h) * 1.4 * s, z - Math.cos(h) * 1.4 * s, 0.5 * s];
/*
 * Where they lie up: in the midday shade of three trees south of the resting ground, by the dry
 * creek north-west of the pad (the trees are placed by country/plants.js from its own seeded stream;
 * each point is the middle of the tree's shade at noon, 3.5 m south of the trunk). They are 14 to
 * 17 m from the creek centreline, so a kangaroo up to 3.5 m from one is still clear of the banks.
 */
const ROO_TREE_SHADE = [[-173.3, -123.0], [-160.4, -122.6], [-152.8, -119.2]];

function buildNatives(roos, emus, rnd, rooSeed = 7272) {
  const mob = [];
  for (let i = 0; i < ROO_N; i++) {
    const male = i === 0, joey = i === ROO_N - 1;
    const coats = male ? ROO_COATS.male : ROO_COATS.female;
    // the same draws from the shared stream as before, so the emus after them start as they did
    const x = ROO_SHADE.x + (rnd() - 0.5) * 20, z = ROO_SHADE.y + (rnd() - 0.5) * 20, heading = rnd() * 6.3;
    const cyc = rnd(), phase0 = rnd() * 6;
    const scale = male ? 1.12 : joey ? 0.55 : 0.75 + rnd() * 0.1;
    const timer = rnd() * 8;
    rnd(); rnd();
    mob.push(roos.add({
      kind: 'kangaroo', male, x, z, heading,
      speed: 0, cyc, mode: 'rest', alert: 0, alertWant: 0, lie: 0, lieWant: 0, side: 1, lieVariant: 0, doze: 0, dozeWant: 0, look: 0, headYaw: 0, yawWant: 0, phase0, t: 0,
      scale, timer, tx: 0, tz: 0,
      colours: rooCoat(coats[Math.floor(rnd() * coats.length)]),
    }));
  }
  // the spots and every later choice draw on the kangaroos' own stream
  const rr = mulberry32(rooSeed);
  const U = new THREE.Vector2().subVectors(ROO_FEED, ROO_SHADE).normalize();      // shade to feed
  const V = new THREE.Vector2(U.y, -U.x);                                         // across the trip line
  const lanes = mob.map((_, i) => i - (ROO_N - 1) / 2);
  for (let i = lanes.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
  const toShade = Math.atan2(-U.x, -U.y);
  mob.forEach((r, i) => {
    const lane = lanes[i] * ROO_LANE;
    const a = (rr() - 0.5) * 12, b = (rr() - 0.5) * 12;
    r.shadeSpot = new THREE.Vector2(ROO_SHADE.x + V.x * lane + U.x * a, ROO_SHADE.y + V.y * lane + U.y * a);
    r.feedSpot = new THREE.Vector2(ROO_FEED.x + V.x * lane + U.x * b, ROO_FEED.y + V.y * lane + U.y * b);
    r.delay = rr() * 6;                    // they do not all leave on the same second
  });
  // each lies up in the shade of one of the trees, three, two and two to a tree, in the same order
  // across the trip line as their lanes so their ways in and out do not cross. A spot and the way it
  // lies are chosen together: at least a body length (and a little) from every body already placed,
  // at every point of its turn from the way it came in, and not lying parallel to a near neighbour
  // (side by side, parallel bodies merge into one striped shape from a distance)
  const angle = (p, q) => { const d = Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q))); return Math.min(d, Math.PI - d); };
  const byLane = mob.map((r, i) => i).sort((p, q) => lanes[p] - lanes[q]);
  const trees = ROO_TREE_SHADE.map(([x, z]) => ({ x, z, v: V.x * x + V.y * z })).sort((p, q) => p.v - q.v);
  const share = [3, 2, 2];
  const placed = [];
  const sweepClear = (r, x, z, h) => {
    for (const o of placed) {
      for (let k = 0; k <= 4; k++) for (let m = 0; m <= 4; m++) {
        const ha = toShade + (h - toShade) * k / 4, hb = toShade + (o.restHeading - toShade) * m / 4;
        const A = footprint(x, z, ha, r.scale), B = footprint(o.shadeSpot.x, o.shadeSpot.y, hb, o.scale);
        if (segSeg(A[0], A[1], A[2], A[3], B[0], B[1], B[2], B[3]) < A[4] + B[4] + 0.3) return false;
      }
      if (Math.hypot(x - o.shadeSpot.x, z - o.shadeSpot.y) < 6 && angle(h, o.restHeading) < 0.6) return false;
    }
    return true;
  };
  let t = 0, n = 0;
  for (const i of byLane) {
    const r = mob[i], tr = trees[t];
    let best = null;
    for (let k = 0; k < 400 && !best; k++) {
      const rad = 1 + 2.6 * Math.sqrt(rr()), a = rr() * Math.PI * 2, h = rr() * Math.PI * 2;
      const x = tr.x + Math.cos(a) * rad, z = tr.z + Math.sin(a) * rad;
      if (okWild(x, z) && sweepClear(r, x, z, h)) best = [x, z, h];
    }
    // (never needed with these trees and seeds; kept so a spot is always set)
    if (!best) best = [tr.x + 4 * n, tr.z, toShade];
    r.shadeSpot.set(best[0], best[1]);
    r.restHeading = best[2];
    placed.push(r);
    if (++n >= share[t]) { t++; n = 0; }
  }
  mob.forEach((r, i) => {
    r.x = r.tx = r.shadeSpot.x;
    r.z = r.tz = r.shadeSpot.y;
    r.heading = r.restHeading;
    r.side = rr() < 0.5 ? 1 : -1;
    r.lieVariant = i % 3;           // each lies a little differently (legs and tail, natives.js LIE_SHAPE)
    r.trip = null;
    r.blocked = 0;
  });
  // in the heat of the day most of the mob settle into a low crouched rest; one or two sit up and keep watch
  const watch = new Set();
  while (watch.size < 2) watch.add(Math.floor(rr() * ROO_N));
  mob.forEach((r, i) => { r.lieUp = !watch.has(i); r.lie = r.lieWant = r.lieUp ? 1 : 0; r.doze = r.dozeWant = r.lieUp && rr() < 0.4 ? 1 : 0; });
  // the three resting shapes dealt out in turn among the ones that rest (dealt by place in the mob,
  // two of the shapes could go only to watchers and never be seen resting)
  { let n = 0; mob.forEach((r) => { if (r.lieUp) r.lieVariant = n++ % 3; }); }
  // the emus draw on a stream of their own, so nothing the kangaroos do can move them
  const er = mulberry32(5151);
  const birds = [];
  for (let i = 0; i < EMU_N; i++) {
    birds.push(emus.add({
      kind: 'emu', x: EMU_LINE[0][0] + (er() - 0.5) * 6, z: EMU_LINE[0][1] + 40 + i * 6, heading: 0, speed: 0, cyc: er(), peck: 0, headYaw: 0,
      scale: 0.92 + er() * 0.12, u: 0.2 + i * 0.03, dir: 1, timer: er() * 5, state: 'walk', run: 0, lane: 0, laneWant: 0, held: 0,
      colours: emuCoat(EMU_COATS[i % EMU_COATS.length]),
    }));
  }
  let daylight = 1;
  let wasNight = activeRoo(daylight);
  const stats = { held: 0 };            // steps a kangaroo was stopped short of another (for the checks)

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

  /** The gap between two emus' drawn bodies (capsules along their headings), e taken at (x, z) facing h. */
  function emuGap(e, x, z, o, h = e.heading) {
    const cap = (a, ax, az, ah) => {
      const s = a.scale, r = 0.5 * EMU_BODY.width * s, half = 0.5 * EMU_BODY.length * s - r;
      const fx = Math.sin(ah), fz = Math.cos(ah);
      const cx = ax - fx * EMU_BODY.back * s, cz = az - fz * EMU_BODY.back * s;
      return [cx - fx * half, cz - fz * half, cx + fx * half, cz + fz * half, r];
    };
    const p = cap(e, x, z, h), q = cap(o, o.x, o.z, o.heading);
    return segSeg(p[0], p[1], p[2], p[3], q[0], q[1], q[2], q[3]) - p[4] - q[4];
  }
  /** Did e's step (and turn) from (x0, z0, h0) bring it within EMU_FLOOR of another emu's body, or within EMU_GAP and closing on it fast (more than 2 cm a tick)? */
  function emus2close(e, x0, z0, h0) {
    for (const o of birds) {
      if (o === e) continue;
      const g = emuGap(e, e.x, e.z, o);
      if (g >= EMU_GAP) continue;
      const was = emuGap(e, x0, z0, o, h0);
      if (g < EMU_FLOOR && g < was - 1e-6) return true;
      if (g < was - 0.02) return true;
    }
    return false;
  }
  /**
   * How far to the side of its line an emu wants to walk: out round any emu ahead on its way that
   * it is closing on (overtaking, meeting head on, or one standing to peck), on the side that one
   * is not, and back to its line once past. Two meeting head on each go round the other's far side,
   * so they always step apart, never into each other's way. Also sets e.passAim, how far ahead it
   * aims while passing (near, so it turns out in time), or Infinity when nothing is in the way.
   */
  function emuLane(e, wx, top) {
    e.passAim = Infinity;
    if (top <= 0) return e.lane;
    let want = null;
    for (const o of birds) {
      if (o === e) continue;
      const ahead = (o.z - e.z) * e.dir;                                     // along the line, + ahead
      const closing = e.speed - o.speed * Math.cos(o.heading) * e.dir;
      const len = 0.5 * EMU_BODY.length * (e.scale + o.scale);
      if (ahead < -len || ahead > 3 + Math.max(0, closing) * 2 + len) continue;
      if (ahead > len && closing < 0.2) continue;                           // ahead and not being caught
      const clear = 1.5 * 0.5 * EMU_BODY.width * (e.scale + o.scale) + EMU_GAP;
      const dx = e.x - o.x;
      // the side away from the other; when nearly in line, the side its own walk already swings
      // to (so it does not cut back across the other), and failing that, to its left
      const side = Math.abs(dx) > 0.3 ? Math.sign(dx) : Math.sign(wx - o.x) || e.dir;
      // aim to pass with the other's body a clear width to that side (its own walk may already
      // swing it further out, which is kept)
      const lane = side > 0 ? Math.max(0, o.x + clear - wx) : Math.min(0, o.x - clear - wx);
      if (want === null || Math.abs(lane) > Math.abs(want)) want = lane;
      e.passAim = Math.min(e.passAim, Math.max(1.5, Math.min(4, Math.abs(ahead))));
    }
    if (want === null) want = 0;
    // stay within 6.5 m of the line (the walk itself swings 3 m either side)
    const at = wx - EMU_LINE[0][0];
    return THREE.MathUtils.clamp(want, -6.5 - at, 6.5 - at);
  }

  /** Is the straight way from r to (x, z) at least a body length (and a little) from every other kangaroo's way? */
  function wayClear(r, x, z) {
    if (!okWild(x, z)) return false;
    for (const o of mob) {
      if (o === r) continue;
      if (segSeg(r.x, r.z, x, z, o.x, o.z, o.tx, o.tz) < rooGap(r, o) + 0.4) return false;
    }
    return true;
  }

  /** Would a kangaroo at (x, z) moving to (nx, nz) come inside the gap of any other, or closer to one already inside it? */
  function pathHits(r, x, z, nx, nz, margin) {
    for (const o of mob) {
      if (o === r) continue;
      const g = rooGap(r, o) + margin, now = Math.hypot(x - o.x, z - o.z);
      const ux = nx - x, uz = nz - z, L = ux * ux + uz * uz;
      const k = L > 1e-9 ? Math.max(0, Math.min(1, ((o.x - x) * ux + (o.z - z) * uz) / L)) : 0;
      const d = Math.hypot(x + k * ux - o.x, z + k * uz - o.z);
      if (d < g && d < now - 1e-6) return true;
    }
    return false;
  }

  const DODGE = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25, 1.6, -1.6, 2.1, -2.1];

  /**
   * One step of a kangaroo towards (tx, tz). It heads for the clear direction nearest the way to
   * its goal, going round any kangaroo in the way (always passing on the same side, so two coming
   * head on both give way), turns at its own pace and only moves off once facing the way it goes.
   * If no way is clear it waits. A last check stops any step that would close inside the gap.
   */
  function rooStep(r, tx, tz, top, dt, turn = 2) {
    const dx = tx - r.x, dz = tz - r.z;
    const d = Math.hypot(dx, dz);
    const look = Math.min(d, Math.max(1.2, r.speed * 0.9));
    let want = d > 0.8 ? Math.min(top, 0.3 + d * 0.6) : 0;
    let wantH = r.heading;
    if (d > 0.3) {
      const hg = Math.atan2(dx, dz);
      let found = false;
      for (const off of DODGE) {
        const h = hg + off;
        if (pathHits(r, r.x, r.z, r.x + Math.sin(h) * look, r.z + Math.cos(h) * look, 0.3)) continue;
        wantH = h; found = true; break;
      }
      if (!found) want = 0;
    }
    const dh = Math.atan2(Math.sin(wantH - r.heading), Math.cos(wantH - r.heading));
    r.heading += THREE.MathUtils.clamp(dh, -dt * turn, dt * turn);
    want *= THREE.MathUtils.clamp(1.6 * Math.cos(dh) - 0.6, 0, 1);
    r.speed += THREE.MathUtils.clamp(want - r.speed, -dt * 4, dt * 2);
    const s = Math.sin(r.heading), c = Math.cos(r.heading);
    const nx = r.x + s * r.speed * dt, nz = r.z + c * r.speed * dt;
    // the last check keeps a margin outside the gap too, so a pair never closes right up to it
    const held = r.speed > 0 && (!okWild(nx, nz) || pathHits(r, r.x, r.z, nx, nz, ROO_KEEP));
    if (held) { r.speed = 0; stats.held++; } else { r.x = nx; r.z = nz; }
    r.blocked = want === 0 && d > 0.8 ? r.blocked + dt : 0;
    return d;
  }

  /** Set off on a trip to its own spot at the other ground. */
  function startTrip(r, night) {
    r.trip = { goal: night ? r.feedSpot : r.shadeSpot, wait: r.delay };
    r.alertWant = 0;
    r.lieWant = 0;
    r.dozeWant = 0;
  }

  function update(dt, t) {
    const night = activeRoo(daylight);
    if (night !== wasNight) { for (const r of mob) startTrip(r, night); wasNight = night; }
    for (const r of mob) {
      r.t = t;
      r.timer -= dt;
      if (r.trip) {
        // hop over to the feeding ground at dusk, or back to the shade in the morning
        if (r.trip.wait > 0 || r.lie > 0) {
          // getting up out of its rest first, then off when its turn comes
          r.trip.wait -= dt;
          r.mode = 'rest';
          r.speed = Math.max(0, r.speed - dt * 3);
        } else {
          const goal = r.trip.goal;
          r.tx = goal.x; r.tz = goal.y;
          const d = rooStep(r, goal.x, goal.y, (r.male ? 6.5 : 5.5) * r.scale + 1, dt);
          // waiting for another to pass: sit up and watch, rather than hop on the spot
          r.mode = r.blocked > 0.3 && r.speed < 0.05 ? 'rest' : 'hop';
          r.alertWant = r.mode === 'rest' ? 1 : 0;
          if (r.mode === 'hop') r.cyc += dt * HOP_RATE;
          // arrived, or near enough with its spot taken by one feeding there
          if ((d < 0.8 && r.speed < 0.05) || (d < 5 && r.blocked > 4)) {
            r.trip = null;
            r.mode = 'rest';
            r.speed = 0;
            r.tx = r.x; r.tz = r.z;
            r.timer = 2 + rr() * 4;
          }
        }
      } else if (!night) {
        // lying up in the shade: it turns round to settle, then most crouch down low to rest, now and
        // then dozing with the head down; the watchers sit up and sometimes stand tall to look about
        const dh = Math.atan2(Math.sin(r.restHeading - r.heading), Math.cos(r.restHeading - r.heading));
        if (r.lie <= 0) r.heading += THREE.MathUtils.clamp(dh, -dt * 0.6, dt * 0.6);
        if (r.timer <= 0) {
          r.timer = 6 + rr() * 14;
          r.yawWant = (rr() - 0.5) * (r.lieUp ? 0.6 : 1.2);
          if (r.lieUp) { r.alertWant = 0; r.dozeWant = rr() < 0.5 ? 1 : 0; } else r.alertWant = rr() < 0.25 ? 1 : 0;
        }
        r.lieWant = r.lieUp && Math.abs(dh) < 0.05 ? 1 : 0;
        r.mode = 'rest';
        r.speed = 0;
      } else {
        // grazing: crawl on a step at a time, sit up and look, or hop a few metres, but only where
        // the way there is clear of the others
        const moving = r.mode === 'crawl' || r.mode === 'hop';
        if (r.timer <= 0 && !moving) {
          const k = rr();
          if (k < 0.5) { r.mode = 'graze'; r.timer = 4 + rr() * 8; }
          else if (k < 0.75 || k >= 0.92) {
            const hop = k >= 0.92;
            let ok = false;
            for (let n = 0; n < 8 && !ok; n++) {
              const a = rr() * Math.PI * 2, len = hop ? 3 + rr() * 4 : 1 + rr() * 1.5;
              let x = r.x + Math.sin(a) * len, z = r.z + Math.cos(a) * len;
              const off = Math.hypot(x - r.feedSpot.x, z - r.feedSpot.y);
              if (off > ROO_ROAM) { x = r.feedSpot.x + (x - r.feedSpot.x) * ROO_ROAM / off; z = r.feedSpot.y + (z - r.feedSpot.y) * ROO_ROAM / off; }
              if (wayClear(r, x, z)) { r.tx = x; r.tz = z; ok = true; }
            }
            if (ok) { r.mode = hop ? 'hop' : 'crawl'; r.timer = 0; }
            else { r.mode = 'graze'; r.timer = 2 + rr() * 3; }
          } else { r.mode = 'rest'; r.alertWant = rr() < 0.5 ? 1 : 0; r.timer = 3 + rr() * 5; r.yawWant = (rr() - 0.5) * 1.2; }
        }
        if (r.mode === 'crawl' || r.mode === 'hop') {
          const hop = r.mode === 'hop';
          const d = rooStep(r, r.tx, r.tz, hop ? 4.5 * r.scale : 0.35 * r.scale, dt, hop ? 2 : 1.5);
          r.cyc += dt * (hop ? HOP_RATE : 0.9);
          if ((d < 0.8 && r.speed < 0.05) || r.blocked > 2.5) {
            r.mode = 'graze'; r.timer = 3 + rr() * 6; r.speed = 0; r.tx = r.x; r.tz = r.z; r.blocked = 0;
          }
        } else r.speed = 0;
        if (r.mode !== 'rest') r.alertWant = 0;
        r.look += ((r.mode === 'graze' && Math.sin(t * 0.5 + r.phase0) > 0.85 ? 1 : 0) - r.look) * Math.min(1, dt * 2);
      }
      // sitting up tall and back down takes a moment; lying down or getting up a few seconds
      if (night && !r.trip) r.lieWant = 0;
      r.alert += THREE.MathUtils.clamp((r.lie > 0 ? 0 : r.alertWant) - r.alert, -dt * 1.5, dt * 1.5);
      // the head turns to where it wants to look over a moment, as it sits up, rather than at once
      r.headYaw += THREE.MathUtils.clamp(r.yawWant - r.headYaw, -dt * 1.5, dt * 1.5);
      if (r.alert <= 0.001) r.lie += THREE.MathUtils.clamp(r.lieWant - r.lie, -dt / 2.5, dt / 3.5);
      r.doze += THREE.MathUtils.clamp((r.lie >= 1 ? r.dozeWant : 0) - r.doze, -dt / 1.5, dt / 2.5);
      placeItem(r);
    }
    for (const e of birds) {
      e.timer -= dt;
      if (e.timer <= 0) {
        const k = er();
        e.state = k < 0.55 ? 'walk' : k < 0.9 ? 'peck' : 'run';
        e.timer = e.state === 'run' ? 3 + er() * 3 : 3 + er() * 8;
      }
      // walk up and down the fence line, turning at each end. Where it is along the line is read
      // from where it actually stands, so stepping round another never leaves its aim behind it
      const top = e.state === 'run' ? 7 + er() * 0.5 : e.state === 'walk' ? 1.2 : 0;
      e.u = THREE.MathUtils.clamp((e.z - EMU_LINE[0][1]) / (EMU_LINE[1][1] - EMU_LINE[0][1]), 0, 1);
      if (e.u > 0.95) e.dir = -1;
      if (e.u < 0.05) e.dir = 1;
      const wx = EMU_LINE[0][0] + (EMU_LINE[1][0] - EMU_LINE[0][0]) * (e.u + e.dir * 0.05) + Math.sin(e.u * 20 + e.scale * 9) * 3;
      const tz = EMU_LINE[0][1] + (EMU_LINE[1][1] - EMU_LINE[0][1]) * (e.u + e.dir * 0.05);
      // another emu ahead on its way (one it is catching, one coming the other way, or one
      // standing to peck): it steps out to the side away from it, and back in once past
      e.laneWant = emuLane(e, wx, top);
      e.lane += THREE.MathUtils.clamp(e.laneWant - e.lane, -dt * 1.2, dt * 1.2);
      if (top > 0) {
        const x0 = e.x, z0 = e.z, h0 = e.heading;
        // passing, it aims at a point a few metres ahead and out to the side, so it turns out in
        // time; otherwise at its point on the line as before. It walks at least a slow pace while
        // it steps round, so it does not stand turning on the spot.
        const aimZ = Number.isFinite(e.passAim) ? e.z + e.dir * e.passAim : tz;
        if (Number.isFinite(e.passAim)) e.speed = Math.max(e.speed, 0.4);
        steer(e, wx + e.lane, aimZ, top, dt, 0.6 + 1.9 * THREE.MathUtils.clamp(e.speed / 1.2, 0, 1));
        // last, never into another: a step that would bring the two bodies closer than EMU_FLOOR,
        // or within EMU_GAP and closing fast, is not taken (nor the turn); it may close a little
        // between the two while it turns out, so two side by side can still walk apart.
        if (emus2close(e, x0, z0, h0)) {
          e.x = x0; e.z = z0; e.heading = h0;
          // held: of a small turn either way or none, with a short step or none, it takes the one
          // that leaves the most room to the others, if that is no less than it has now; so it
          // works its way out round rather than waiting nose to tail
          const room = (x, z, h) => { let g = Infinity; for (const o of birds) if (o !== e) g = Math.min(g, emuGap(e, x, z, o, h)); return g; };
          const now = room(x0, z0, h0);
          let best = null, bestRoom = now - 1e-6, bestStep = 0;
          for (const dh of [-1, 0, 1]) for (const step of [0, 0.3 * dt]) {
            const h = h0 + dh * dt * 0.6, x = x0 + Math.sin(h) * step, z = z0 + Math.cos(h) * step;
            if (!okWild(x, z)) continue;
            const r = room(x, z, h);
            if (r > bestRoom) { bestRoom = r; best = [x, z, h]; bestStep = step; }
          }
          if (best) { [e.x, e.z, e.heading] = best; }
          // its legs walk at the pace it actually moves, so it never slides or treads on the spot
          e.speed = bestStep / dt; e.held = (e.held || 0) + dt;
          // one standing to peck in its way for a second moves on along its own line
          if (e.held > 1) for (const o of birds) if (o !== e && o.state === 'peck' && emuGap(e, e.x, e.z, o) < EMU_GAP + 0.1) { o.state = 'walk'; o.timer = Math.max(o.timer, 3); }
        } else e.held = 0;
      } else { e.speed = Math.max(0, e.speed - dt * 3); e.held = 0; }
      e.peck += ((e.state === 'peck' && Math.sin(t * 2.5 + e.scale * 30) > 0 ? 1 : 0) - e.peck) * Math.min(1, dt * 5);
      e.cyc += (e.speed * dt) / (emuStride(e.speed) * e.scale);
      placeItem(e);
    }
  }
  return { mob, birds, update, stats, setDaylight: (f) => { daylight = f; } };
}

/** Copy a herd animal's state into the fields its instanced kind draws from. */
function placeItem(a) {
  a.px = a.x;
  a.pz = a.z;
  a.py = terrainHeight(a.x, a.z);
  const s = Math.sin(a.heading), c = Math.cos(a.heading);
  const half = 0.8 * a.scale;
  a.pitch = Math.atan2(terrainHeight(a.x - s * half, a.z - c * half) - terrainHeight(a.x + s * half, a.z + c * half), 2 * half);
  // a kangaroo lying down lies across the slope too
  if (a.kind === 'kangaroo') a.roll = Math.atan2(terrainHeight(a.x + c * 0.4, a.z - s * 0.4) - terrainHeight(a.x - c * 0.4, a.z + s * 0.4), 0.8);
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


export function buildWildlife(particles, opts = {}) {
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
  const natives = buildNatives(rooKind, emuKind, mulberry32(opts.nativesSeed ?? 7171), opts.rooSeed ?? 7272);      // own random stream: the herds see no change
  group.add(...rooKind.meshes, ...emuKind.meshes);

  // soft blob shadows (the sun shadow map only covers the pad); the kangaroos' rows come after the
  // tumbleweeds, in the same mesh, so they cost no extra draw call
  const all = [...cattle.animals, ...horses.animals];
  const TUMBLE_N = 5;
  const ROO0 = all.length + TUMBLE_N;
  const blobGeom = new THREE.CircleGeometry(1, 14);
  blobGeom.rotateX(-Math.PI / 2);
  // each blob vertex's distance from the middle (0 at the centre, 1 on the rim), for the kangaroos'
  // soft-edged shadows; the other blobs ignore it and draw as before
  const rim = new Float32Array(blobGeom.attributes.position.count);
  for (let i = 0; i < rim.length; i++) rim[i] = Math.hypot(blobGeom.attributes.position.getX(i), blobGeom.attributes.position.getZ(i));
  blobGeom.setAttribute('aRim', new THREE.BufferAttribute(rim, 1));
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x2a1408, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // instance colour carries, per blob, how dark it is at the middle (red) and whether its edge is
  // soft (green 0) or hard as before (green 1, the default for every other animal and tumbleweed)
  blobMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRim;\nvarying float vRim;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRim = aRim;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRim;')
      .replace('#include <color_fragment>', `#if defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR )
        float soft = 1.0 - vColor.g;
        float fall = 1.0 - smoothstep( 0.2, 1.0, vRim );
        diffuseColor.a = min( 0.75, diffuseColor.a * vColor.r * mix( 1.0, fall, soft ) );
      #endif`);
  };
  blobMat.customProgramCacheKey = () => 'blob-soft-1';
  const blobs = new THREE.InstancedMesh(blobGeom, blobMat, ROO0 + ROO_N * ROO_RINGS.length);
  for (let i = 0; i < blobs.count; i++) blobs.setColorAt(i, new THREE.Color(1, 1, 1));
  blobs.frustumCulled = false;
  blobs.renderOrder = 2;
  group.add(blobs);
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  /*
   * A kangaroo's contact shadow: two soft blobs with no hard edge (darkest in the middle, fading to
   * nothing at the rim), one under the body and one along the tail, each sized, placed and turned to
   * that part's footprint on the ground as measured from the posed model, so a lying kangaroo's
   * shadow runs along its body and curved tail, a sitting one's is short under the haunch with the
   * tail behind, and a hopping one's is only under the feet, shrinking and fading as it leaves the
   * ground. In the middle it is a little lighter than a real cast shadow in the same sun (see the
   * commit), fading out over the outer 80% of its radius. The mesh's opacity follows the daylight, so they fade
   * out at night. Same instanced mesh as the tumbleweeds' blobs: no extra draw call.
   */
  const _rc = new THREE.Color();
  function rooShadow(r, row) {
    const y = r.py ?? terrainHeight(r.x, r.z);
    const up = Math.min(1, (r.flight || 0) / 0.6);
    const hop = r.mode === 'hop', low = r.mode === 'graze' || r.mode === 'crawl';
    const lie = hop || low ? 0 : r.lie || 0, s1 = r.side || 1;
    // footprints at scale 1, from the posed model (tools/footprint.mjs in the notes): body and tail
    // as [forward, sideways (towards the down side), half length, half width, turn] each
    const sit = { body: [0.07, 0, 0.3, 0.24, 0], tail: [-0.95, 0, 0.45, 0.11, 0] };
    const lying = LIE_PRINTS[(r.lieVariant || 0) % LIE_PRINTS.length];
    const fp = hop ? { body: [0.24, 0, 0.36, 0.2, 0], tail: null } : low ? { body: [0.15, 0, 0.5, 0.3, 0], tail: [-0.86, 0, 0.6, 0.13, 0] }
      : { body: sit.body.map((v, k) => THREE.MathUtils.lerp(v, lying.body[k], lie)), tail: sit.tail.map((v, k) => THREE.MathUtils.lerp(v, lying.tail[k], lie)) };
    const sh = Math.sin(r.heading), ch = Math.cos(r.heading);
    const k = (r.hidden ? 0 : r.scale) * (1 - 0.35 * up);
    [fp.body, fp.tail].forEach((f, j) => {
      if (!f || !k) { blobs.setMatrixAt(row + j, _m.makeScale(0, 0, 0)); return; }
      const [fwd, side, len, wid, turn] = f;
      const lat = -side * s1;                       // to the animal's left is +x at heading 0
      const cx = r.x + (sh * fwd + ch * lat) * r.scale, cz = r.z + (ch * fwd - sh * lat) * r.scale;
      _q.setFromAxisAngle(UP, r.heading - turn * s1);
      // the soft blob fades to nothing at its rim, so it is drawn a little larger than the print
      blobs.setMatrixAt(row + j, _m.compose(_p.set(cx, y + 0.05 + 0.004 * j, cz), _q, _s.set((wid + 0.1) * 1.25 * k, 1, (len + 0.1) * 1.25 * k)));
      blobs.setColorAt(row + j, _rc.setRGB(ROO_SHADOW * (j ? 0.85 : 1) * (1 - 0.6 * up), 0, 1));
    });
  }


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

  // the flocks: kites, cockatoos, parrots, budgerigars and brolgas, on their own random stream
  const flocks = buildBirds(group);
  // the old kites drew seven numbers each from the shared stream here; draw them still, so the
  // herds and tumbleweeds after them do exactly what they did before
  for (let i = 0; i < 3 * 7; i++) rnd();
  const insects = buildInsects(group, mulberry32(9393));
  const birds = flocks.flocks.find((f) => f.sp === 'kite').birds;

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
    natives.mob.forEach((r, i) => rooShadow(r, ROO0 + i * ROO_RINGS.length));
    blobs.instanceMatrix.needsUpdate = true;
    blobs.instanceColor.needsUpdate = true;

    flocks.update(dt, t);
    insects.update(dt, t);
  }
  update(0, 0);

  function setDaylight(f) {
    // cattle camp in the heat of the middle of the day and at night
    cattle.restBias = f < 0.2 ? 1 : 0;
    natives.setDaylight(f);
    const k = 0.06 + 0.94 * f;
    for (const u of UNLIT) u.m.color.copy(u.base).multiplyScalar(k);
    blobs.material.opacity = 0.32 * f;
    flocks.setDaylight(f);
    insects.setLights(1 - THREE.MathUtils.smoothstep(f, 0.25, 0.6));      // the floodlights come on at dusk
  }

  return { group, update, herds, brumbies: brumbies.mob, kangaroos: natives.mob, emus: natives.birds, flocks: flocks.flocks, weeds, birds, setDaylight };
}
