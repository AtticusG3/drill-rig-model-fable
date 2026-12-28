import * as THREE from 'three';
import { terrainHeight, roadCenterX, WIND, GATE_X } from '../../terrain.js';
import { paint, once, mesh, loft, bake } from '../kit.js';

/*
 * Driftmas: now and then a ute tows a sports coupe on a car trailer down the access road, turns round
 * on the dirt outside the gate and goes back the way it came. Normal driving at road speed: no skids.
 * It never enters the pad. The site trucks and the ute give way to each other. With reduced motion the
 * ute and trailer are parked on the verge outside the gate, and the trucks drive as on any other day.
 * The ute, trailer and coupe are made up: no maker's shape, badge or livery.
 */
const LANE = 2.3;                   // m from the road centreline, keep left: a little wider than the site trucks, so they pass easily
const FAR_Z = 480;                  // m, where vehicles come and go
const LOOP = [[21.2, 79], [20.6, 72], [22.2, 66.6], [26.6, 64], [31.2, 65.6], [32.9, 70], [30.9, 74.8], [28.3, 79.5], [27.3, 87]];   // turn round outside the gate, clear of the guide posts, sign and rocks
const ZONE = [60, 94];              // m, z range the turn uses; a truck waits outside it
const DS = 0.5;                     // m between route samples
const ROAD_SPEED = 11;              // m/s, about 40 km/h
const TURN_SPEED = 2.6;             // m/s
const CORNER = 0.9;                 // m/s2 sideways, gentle with a load on
const BRAKE = 1.5;                  // m/s2
const PULL = 0.9;                   // m/s2
const FIRST_AFTER = 2;              // s after the day starts
const REST = 150;                   // s between passes
const PARK = { x: 31, z: 63.5 };    // m, back of the trailer when parked on the outbound verge: clear of the trucks, posts, signs and rocks
const PARK_TAIL = 9.8;              // m, back of the trailer to the ute's origin in a straight line
const WHEELBASE = 3.1;              // m, ute; origin midway between its axles
const HITCH = -2.75;                // m, tow ball behind the ute's origin
const DRAWBAR = 4.3;                // m, tow ball to the middle of the trailer axles
const DECK_Y = 0.62;                // m, trailer deck
const WHEEL_R = 0.38;               // m, ute wheel; the trailer's are smaller
const UTE_REACH = 2.6;              // m, origin to front bumper
const TRUCK_FRONT = 4.7;            // m, site truck origin to front bumper
const TRUCK_REAR = 4.7;             // m
const DUST = new THREE.Color(0xc98e68);

/* ---------------- models ---------------- */
const glass = () => paint(0x10161a, 0.08, 0.3);
const dark = () => paint(0x17191b, 0.8, 0.1);
const chrome = () => paint(0xb8bdc0, 0.3, 0.8);

/** Tyre and five-spoke rim, 1 m radius and 1 m wide, axle along X, as one mesh to draw many times. */
function buildWheel() {
  const g = new THREE.Group();
  const tyre = mesh(new THREE.LatheGeometry([[0.62, -0.5], [0.9, -0.5], [0.98, -0.4], [1, -0.25], [1, 0.25], [0.98, 0.4], [0.9, 0.5], [0.62, 0.5]].map(([r, y]) => new THREE.Vector2(r, y)), 28), paint(0x151515, 0.92));
  tyre.rotation.z = Math.PI / 2;
  const barrel = mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.7, 24), dark());
  barrel.rotation.z = Math.PI / 2;
  g.add(tyre, barrel);
  for (const s of [-1, 1]) {
    const lip = mesh(new THREE.TorusGeometry(0.62, 0.035, 6, 28), chrome(), s * 0.44);
    lip.rotation.y = Math.PI / 2;
    g.add(lip);
    for (let i = 0; i < 5; i++) {
      const spoke = mesh(new THREE.BoxGeometry(0.1, 0.6, 0.15), chrome(), s * 0.4);
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      spoke.translateY(0.3);
      g.add(spoke);
    }
  }
  bake(g);
  return g.children[0];
}

/** Dark half-round wheel arch on both sides of a body. */
function arches(g, halfWidth, y, z, r) {
  for (const s of [-1, 1]) {
    const a = mesh(new THREE.CylinderGeometry(r, r, 0.05, 28), dark(), s * halfWidth, y, z);
    a.rotation.z = Math.PI / 2;
    g.add(a);
  }
}

function buildUte() {
  const g = new THREE.Group();
  const body = paint(0xd9dad6, 0.32, 0.25);
  g.add(mesh(loft([
    { z: -0.62, y: 0.84, w: 0.88, h: 0.3, p: 8 }, { z: -0.6, y: 0.84, w: 0.92, h: 0.34, p: 7 }, { z: 1.0, y: 0.84, w: 0.93, h: 0.35, p: 6 }, { z: 1.25, y: 0.83, w: 0.93, h: 0.34, p: 5.5 },
    { z: 2.0, y: 0.8, w: 0.92, h: 0.32, p: 5 }, { z: 2.4, y: 0.77, w: 0.88, h: 0.27, p: 4.5 }, { z: 2.52, y: 0.75, w: 0.8, h: 0.2, p: 4 },
  ], 40), body));
  // dual cab: dark glass all round, painted roof and pillars over it
  g.add(mesh(loft([
    { z: -0.56, y: 1.42, w: 0.78, h: 0.34, p: 6 }, { z: -0.4, y: 1.43, w: 0.79, h: 0.36, p: 6 }, { z: 0.45, y: 1.43, w: 0.79, h: 0.37, p: 6 }, { z: 0.8, y: 1.36, w: 0.79, h: 0.29, p: 6 }, { z: 1.25, y: 1.18, w: 0.78, h: 0.1, p: 5 },
  ], 36), glass()));
  g.add(mesh(loft([{ z: -0.6, y: 1.77, w: 0.72, h: 0.03, p: 4 }, { z: -0.5, y: 1.785, w: 0.77, h: 0.045, p: 4 }, { z: 0.42, y: 1.795, w: 0.77, h: 0.045, p: 4 }, { z: 0.56, y: 1.76, w: 0.73, h: 0.03, p: 4 }], 28), body));
  for (const s of [-1, 1]) {
    for (const [z, t] of [[-0.55, 0], [0.12, 0]]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.62, z < 0 ? 0.13 : 0.08), body, s * 0.785, 1.45, z + t));
    const a = mesh(new THREE.BoxGeometry(0.045, 0.045, 0.92), body, s * 0.775, 1.47, 0.86);
    a.rotation.x = 0.68;
    g.add(a);
    g.add(mesh(new THREE.BoxGeometry(0.16, 0.16, 0.09), dark(), s * 1.02, 1.28, 0.98));                 // mirrors
    g.add(mesh(new THREE.BoxGeometry(0.02, 0.03, 0.14), chrome(), s * 0.935, 0.98, -0.32), mesh(new THREE.BoxGeometry(0.02, 0.03, 0.14), chrome(), s * 0.935, 0.98, 0.4));
    for (const z of [-0.58, 0.14, 1.08]) g.add(mesh(new THREE.BoxGeometry(0.012, 0.52, 0.012), dark(), s * 0.931, 0.88, z));   // door gaps
    g.add(mesh(new THREE.BoxGeometry(0.1, 0.07, 1.7), dark(), s * 0.9, 0.47, 0.25));                       // side step
    // headlamp: chrome surround and pale lens, each standing out from the nose, which ends at z 2.52
    g.add(mesh(new THREE.BoxGeometry(0.3, 0.13, 0.09), chrome(), s * 0.6, 0.84, 2.487), mesh(new THREE.BoxGeometry(0.25, 0.095, 0.06), paint(0xdfe6ea, 0.12, 0.4), s * 0.6, 0.84, 2.51));
    g.add(mesh(new THREE.BoxGeometry(0.09, 0.16, 0.05), paint(0x8c1414, 0.35), s * 0.84, 0.86, -2.62));
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.26, 1.98), chrome(), s * 0.9, 1.12, -1.62));                 // tray sides
  }
  g.add(mesh(new THREE.BoxGeometry(0.86, 0.17, 0.05), dark(), 0, 0.84, 2.51));                              // grille
  g.add(mesh(new THREE.BoxGeometry(1.76, 0.2, 0.16), dark(), 0, 0.56, 2.5));                                // bumper
  for (const x of [-0.42, 0.42]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), dark(), x, 0.8, 2.62)); // bull bar
  for (const y of [0.74, 1.04]) { const b = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 10), dark(), 0, y, 2.63); b.rotation.z = Math.PI / 2; g.add(b); }
  g.add(mesh(new THREE.BoxGeometry(1.82, 0.07, 2.02), chrome(), 0, 0.99, -1.62));                           // tray
  g.add(mesh(new THREE.BoxGeometry(1.82, 0.26, 0.03), chrome(), 0, 1.12, -2.62), mesh(new THREE.BoxGeometry(1.82, 0.62, 0.04), chrome(), 0, 1.3, -0.68));
  g.add(mesh(new THREE.BoxGeometry(0.9, 0.42, 0.5), paint(0x3a3f42, 0.6, 0.3), 0, 1.23, -1.0));            // toolbox
  g.add(mesh(new THREE.BoxGeometry(0.8, 0.16, 4.7), dark(), 0, 0.56, -0.1));                                // chassis
  g.add(mesh(new THREE.BoxGeometry(0.09, 0.09, 0.4), dark(), 0, 0.5, -2.6), mesh(new THREE.SphereGeometry(0.04, 10, 8), chrome(), 0, 0.56, HITCH));
  g.add(mesh(new THREE.BoxGeometry(1.7, 0.08, 0.06), dark(), 0, 0.62, -2.6));
  arches(g, 0.905, 0.5, WHEELBASE / 2, 0.47);
  return bake(g);
}

/** Low two-door coupe, 4.35 m long. Local origin on the ground between its axles, +Z forward. */
function buildCoupe() {
  const g = new THREE.Group();
  const body = paint(0x1d4f8c, 0.2, 0.35);
  g.add(mesh(loft([
    { z: -2.14, y: 0.63, w: 0.66, h: 0.16, p: 4 }, { z: -2.08, y: 0.6, w: 0.78, h: 0.27, p: 4.5 }, { z: -1.85, y: 0.57, w: 0.86, h: 0.34, p: 4.2 }, { z: -1.25, y: 0.56, w: 0.905, h: 0.37, p: 3.8 },
    { z: -0.5, y: 0.52, w: 0.88, h: 0.34, p: 4 }, { z: 0.5, y: 0.51, w: 0.875, h: 0.33, p: 4 }, { z: 1.25, y: 0.51, w: 0.89, h: 0.32, p: 3.8 }, { z: 1.75, y: 0.47, w: 0.85, h: 0.27, p: 3.8 },
    { z: 2.08, y: 0.42, w: 0.74, h: 0.2, p: 3.6 }, { z: 2.2, y: 0.39, w: 0.56, h: 0.12, p: 3.2 },
  ], 48), body));
  g.add(mesh(loft([
    { z: -1.62, y: 0.84, w: 0.58, h: 0.03, p: 4 }, { z: -1.2, y: 0.93, w: 0.64, h: 0.15, p: 4 }, { z: -0.7, y: 0.98, w: 0.67, h: 0.26, p: 4 }, { z: -0.2, y: 0.99, w: 0.68, h: 0.29, p: 4 },
    { z: 0.15, y: 0.97, w: 0.68, h: 0.26, p: 4 }, { z: 0.6, y: 0.88, w: 0.68, h: 0.13, p: 4 }, { z: 0.95, y: 0.8, w: 0.66, h: 0.03, p: 4 },
  ], 40), glass()));
  g.add(mesh(loft([{ z: -0.86, y: 1.2, w: 0.5, h: 0.02, p: 3.4 }, { z: -0.7, y: 1.22, w: 0.55, h: 0.035, p: 3.4 }, { z: -0.2, y: 1.262, w: 0.57, h: 0.035, p: 3.4 }, { z: 0.06, y: 1.243, w: 0.55, h: 0.03, p: 3.4 }, { z: 0.16, y: 1.215, w: 0.5, h: 0.015, p: 3.4 }], 28), body));
  for (const s of [-1, 1]) {
    // pillars: windscreen, and a broad one behind the door
    const foot = new THREE.Vector3(s * 0.635, 0.825, 0.93);
    const top = new THREE.Vector3(s * 0.56, 1.195, 0.1);
    const a = mesh(new THREE.BoxGeometry(0.05, 0.04, foot.distanceTo(top)), body);
    a.position.addVectors(foot, top).multiplyScalar(0.5);
    a.lookAt(top);
    const c = mesh(loft([{ z: -0.5, y: 0, w: 0.03, h: 0.03, p: 3 }, { z: 0, y: 0, w: 0.035, h: 0.1, p: 3 }, { z: 0.42, y: 0, w: 0.03, h: 0.06, p: 3 }], 14), body, s * 0.625, 1.0, -0.98);
    c.rotation.set(-0.42, -s * 0.1, 0);
    g.add(a, c);
    g.add(mesh(new THREE.BoxGeometry(0.17, 0.1, 0.09), body, s * 0.9, 0.9, 0.42));                          // mirrors
    g.add(mesh(new THREE.BoxGeometry(0.02, 0.025, 0.13), chrome(), s * 0.882, 0.68, -0.42));                // door handle
    for (const z of [-0.6, 0.62]) g.add(mesh(new THREE.BoxGeometry(0.012, 0.42, 0.01), dark(), s * 0.876, 0.56, z));
    g.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 1.7), dark(), s * 0.86, 0.22, 0));                          // sill
    const lamp = mesh(new THREE.BoxGeometry(0.3, 0.07, 0.1), paint(0xdfe6ea, 0.12, 0.4), s * 0.52, 0.52, 2.06);
    lamp.rotation.y = s * 0.42;
    const tail = mesh(new THREE.BoxGeometry(0.34, 0.07, 0.05), paint(0x9c1212, 0.25), s * 0.5, 0.68, -2.11);
    tail.rotation.y = -s * 0.16;
    g.add(lamp, tail);
    g.add(mesh(new THREE.BoxGeometry(0.04, 0.17, 0.1), dark(), s * 0.55, 0.98, -1.86));                      // wing stays
    const pipe = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 14), chrome(), s * 0.42, 0.31, -2.1);
    pipe.rotation.x = Math.PI / 2;
    g.add(pipe);
    for (const z of [-1.25, 1.27]) {                                                                         // wheels, strapped down
      const tyre = mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.22, 26), paint(0x151515, 0.92), s * 0.8, 0.315, z);
      const rim = mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.225, 22), dark(), s * 0.8, 0.315, z);
      tyre.rotation.z = rim.rotation.z = Math.PI / 2;
      g.add(tyre, rim);
      for (let i = 0; i < 5; i++) {
        const spoke = mesh(new THREE.BoxGeometry(0.012, 0.2, 0.05), chrome(), s * 0.915, 0.315, z);
        spoke.rotation.x = (i / 5) * Math.PI * 2;
        spoke.translateY(0.1);
        g.add(spoke);
      }
    }
  }
  arches(g, 0.862, 0.34, -1.25, 0.365);
  arches(g, 0.856, 0.34, 1.27, 0.365);
  g.add(mesh(new THREE.BoxGeometry(1.42, 0.03, 0.2), body, 0, 1.08, -1.88));                                 // wing
  g.add(mesh(new THREE.BoxGeometry(0.8, 0.1, 0.06), dark(), 0, 0.36, 2.17), mesh(new THREE.BoxGeometry(1.3, 0.03, 0.2), dark(), 0, 0.22, 2.08));
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.13, 0.08), dark(), 0, 0.32, -2.08));
  return g;
}

/** Twin-axle car trailer with the coupe on it. Origin on the ground between its axles, +Z toward the ute. */
function buildTrailer() {
  const g = new THREE.Group();
  const steel = paint(0x8f9598, 0.45, 0.7);
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.1, 0.12, 4.9), steel, s * 1.0, DECK_Y - 0.08, 0.25));
    g.add(mesh(new THREE.BoxGeometry(0.48, 0.04, 4.9), steel, s * 0.79, DECK_Y - 0.01, 0.25));                // wheel tracks
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.05, 1.78), dark(), s * 1.17, 0.74, 0), mesh(new THREE.BoxGeometry(0.04, 0.12, 1.78), dark(), s * 1.29, 0.7, 0));   // mudguards
    const bar = mesh(new THREE.BoxGeometry(0.08, 0.1, 1.95), steel, s * 0.5, 0.55, 3.42);                     // drawbar
    bar.rotation.y = -s * 0.52;
    g.add(bar);
    const ramp = mesh(new THREE.BoxGeometry(0.42, 0.05, 1.0), steel, s * 0.79, 1.05, -2.26);                  // ramps, stowed up
    ramp.rotation.x = Math.PI / 2 - 0.12;
    g.add(ramp);
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.1, 0.05), paint(0x8c1414, 0.35), s * 0.86, 0.5, -2.24));
    for (const [z, dz] of [[1.95, 0.5], [-1.95, -0.3]]) {                                                    // tie-down straps
      const strap = mesh(new THREE.BoxGeometry(0.05, 0.012, 0.62), paint(0xd8781c, 0.8), s * 0.8, DECK_Y + 0.17, z * 0.93 + dz * 0.2);
      strap.rotation.x = Math.sign(z) * 0.5;
      g.add(strap);
    }
  }
  for (const z of [-2.15, -1.1, 0, 1.1, 2.2, 2.68]) g.add(mesh(new THREE.BoxGeometry(2.0, 0.08, 0.08), steel, 0, DECK_Y - 0.09, z));
  for (const z of [-0.42, 0.42]) { const axle = mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 10), dark(), 0, 0.31, z); axle.rotation.z = Math.PI / 2; g.add(axle); }
  g.add(mesh(new THREE.BoxGeometry(0.12, 0.1, 0.36), dark(), 0, 0.56, DRAWBAR - 0.1));
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 10), steel, 0.2, 0.55, DRAWBAR - 0.7));               // jockey wheel post
  g.add(mesh(new THREE.BoxGeometry(1.5, 0.12, 0.04), paint(0xe8e8e0, 0.5), 0, 0.42, -2.25));                   // lamp board
  const car = buildCoupe();
  car.position.set(0, DECK_Y, 0.22);
  g.add(car);
  return bake(g);
}

/** Lamps that glow after dark, one mesh for each vehicle. Hidden by day, when the painted lenses show. */
function buildLamps(material, list) {
  const g = new THREE.Group();
  for (const [w, h, d, x, y, z] of list) for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(w, h, d), material, s * x, y, z));
  bake(g);
  g.children.forEach((m) => { m.castShadow = m.receiveShadow = false; });
  return g;
}

/* ---------------- route ---------------- */
function buildRoute() {
  const pts = [];
  for (let z = FAR_Z; z > 100; z -= 14) pts.push(new THREE.Vector3(roadCenterX(z) - LANE, 0, z));
  pts.push(new THREE.Vector3(roadCenterX(92) - LANE, 0, 92));
  for (const [x, z] of LOOP) pts.push(new THREE.Vector3(x, 0, z));
  for (let z = 100; z <= FAR_Z; z += 14) pts.push(new THREE.Vector3(roadCenterX(z) + LANE, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = pts.length * 40;
  const length = curve.getLength();
  const n = Math.ceil(length / DS);
  const ds = length / n;
  const at = curve.getSpacedPoints(n);
  const vmax = at.map((b, i) => {
    const a = at[Math.max(0, i - 6)], c = at[Math.min(n, i + 6)];
    let dh = Math.abs(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z));
    if (dh > Math.PI) dh = 2 * Math.PI - dh;
    return Math.min(b.z < ZONE[1] ? TURN_SPEED * 1.6 : ROAD_SPEED, Math.max(TURN_SPEED, Math.sqrt(CORNER / Math.max(1e-4, dh / (6 * ds)))));
  });
  for (let i = n - 1; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] ** 2 + 2 * BRAKE * ds));
  const inZone = at.map((p, i) => p.z < ZONE[1] && i > 0);
  return { at, n, ds, length, vmax, sIn: inZone.indexOf(true) * ds, sOut: inZone.lastIndexOf(true) * ds };
}

export default {
  id: 'driftmas',
  check: { date: '2026-09-25', hour: 10, seconds: 150, event: true, onRoad: true, moves: true },
  start({ group, clock, particles, traffic, still, guard }) {
    const route = still ? null : buildRoute();
    const ute = buildUte();
    const trailer = buildTrailer();
    const wheelMesh = buildWheel();
    const wheels = new THREE.InstancedMesh(wheelMesh.geometry, wheelMesh.material, 8);
    wheels.name = 'Wheels';
    wheels.frustumCulled = false;
    const head = buildLamps(once('lamp-white', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.7, 3) })), [[0.254, 0.099, 0.03, 0.6, 0.84, 2.53]]);      // over the lens
    const tail = buildLamps(once('lamp-red', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.05, 0.03) })), [[0.18, 0.08, 0.03, 0.86, 0.5, -2.27]]);
    ute.add(head);
    trailer.add(tail);
    group.add(ute, trailer, wheels);
    group.visible = false;

    const front = new THREE.Vector3(), rear = new THREE.Vector3(), hitch = new THREE.Vector3(), axle = new THREE.Vector3();
    const point = (s, out) => {
      const f = THREE.MathUtils.clamp(s / route.ds, 0, route.n - 1e-6);
      return out.copy(route.at[Math.floor(f)]).lerp(route.at[Math.floor(f) + 1], f % 1);
    };
    const ground = (x, z) => terrainHeight(x, z) + 0.05;
    let running = false;
    let wait = FIRST_AFTER;
    let s = 0, v = 0, spin = 0;

    const stopWithin = (gap) => Math.sqrt(2 * BRAKE * Math.max(0, gap));
    const turning = () => s > route.sIn - 1 && s < route.sOut + 12;

    /** Safe speed for a site truck at `p` heading `h` (it drives toward the gate when cos(h) < 0). */
    function truckSpeed(p, h) {
      if (!running) return Infinity;
      const inbound = Math.cos(h) < 0;
      let gap = Infinity;
      if (inbound) {
        // follow the trailer in, and wait up the road while it turns round
        const back = axle.z + 2.8;
        if (s < route.sOut && ute.position.z < p.z) gap = Math.min(gap, p.z - TRUCK_FRONT - back - 8);
        if (turning() && p.z > ZONE[1]) gap = Math.min(gap, p.z - TRUCK_FRONT - ZONE[1] - 4);
      } else {
        if (turning() && p.z < ZONE[0]) gap = Math.min(gap, ZONE[0] - 4 - p.z - TRUCK_FRONT);
        if (s >= route.sOut && axle.z > p.z) gap = Math.min(gap, axle.z - 2.8 - p.z - TRUCK_FRONT - 8);
      }
      return gap === Infinity ? Infinity : stopWithin(gap);
    }

    /** True when a truck can appear at `p` in the inbound lane without crowding the ute or trailer. */
    const clear = (p) => !running || s > route.sOut || ute.position.z > p.z + 55 || ute.position.z < p.z - 35;

    /** Safe speed for the ute given the truck on site, if any. */
    function safeSpeed() {
      const a = traffic.state.active;
      if (!a) return Infinity;
      const p = a.truck.group.position;
      const inbound = Math.cos(a.heading) < 0;
      let limit = Infinity;
      if (inbound && s < route.sOut && p.z < ute.position.z) limit = stopWithin(ute.position.z - UTE_REACH - p.z - TRUCK_REAR - 10);
      if (!inbound && s > route.sOut && p.z > ute.position.z) limit = stopWithin(p.z - TRUCK_REAR - ute.position.z - UTE_REACH - 10);
      // do not start the turn while a truck is in it or about to come out of the gate
      const ahead = inbound ? p.z < ute.position.z : true;
      if (s < route.sIn && ahead && p.z > 24 && p.x > GATE_X - 8 && p.z < ZONE[1] + 25) limit = Math.min(limit, stopWithin(route.sIn - s - UTE_REACH - 1));
      return limit;
    }

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), size = new THREE.Vector3(), at = new THREE.Vector3();
    const setWheel = (i, owner, x, z, r, width) => {
      q.setFromEuler(e.set(spin / r, 0, 0));
      m.compose(at.set(x, r, z), q, size.set(width, r, r));
      wheels.setMatrixAt(i, m.premultiply(owner.matrix));
    };

    /** Stand the ute on `front` and `rear`, the middle of its axles on the ground, with the trailer behind it. */
    function pose(first) {
      const heading = Math.atan2(front.x - rear.x, front.z - rear.z);
      ute.position.addVectors(front, rear).multiplyScalar(0.5);
      const yf = ground(front.x, front.z), yr = ground(rear.x, rear.z);
      ute.position.y = (yf + yr) / 2;
      ute.rotation.set(-Math.atan2(yf - yr, WHEELBASE), heading, 0, 'YXZ');
      ute.updateMatrix();

      // the trailer is pulled by the tow ball: its axles always roll toward it
      hitch.set(0, 0, HITCH).applyMatrix4(ute.matrix);
      if (first) axle.set(hitch.x - Math.sin(heading) * DRAWBAR, 0, hitch.z - Math.cos(heading) * DRAWBAR);
      const dx = hitch.x - axle.x, dz = hitch.z - axle.z, d = Math.hypot(dx, dz);
      axle.x = hitch.x - (dx / d) * DRAWBAR;
      axle.z = hitch.z - (dz / d) * DRAWBAR;
      const ya = ground(axle.x, axle.z);
      trailer.position.set(axle.x, ya, axle.z);
      trailer.rotation.set(-Math.atan2(hitch.y - ya, DRAWBAR), Math.atan2(dx, dz), 0, 'YXZ');
      trailer.updateMatrix();

      let i = 0;
      for (const sx of [-1, 1]) {
        for (const z of [WHEELBASE / 2, -WHEELBASE / 2]) setWheel(i++, ute, sx * 0.8, z, WHEEL_R, 0.26);
        for (const z of [-0.42, 0.42]) setWheel(i++, trailer, sx * 1.16, z, 0.31, 0.2);
      }
      wheels.instanceMatrix.needsUpdate = true;
    }
    const setLamps = () => { head.visible = tail.visible = clock.lights > 0.3; };

    if (still) {
      const heading = Math.atan2(roadCenterX(PARK.z + 12) - roadCenterX(PARK.z), 12);      // along the road
      for (const [p, d] of [[front, PARK_TAIL + WHEELBASE / 2], [rear, PARK_TAIL - WHEELBASE / 2]]) p.set(PARK.x + Math.sin(heading) * d, 0, PARK.z + Math.cos(heading) * d);
      pose(true);
      group.visible = true;
      return { active: true, vehicles: { ute, trailer }, update: setLamps };
    }

    function place(dt, first) {
      point(s + WHEELBASE / 2, front);
      point(s - WHEELBASE / 2, rear);
      spin += v * dt;
      pose(first);
      setLamps();
    }

    const puffs = [];                   // [slot, life] of the dust raised, to take it away with the egg
    const clearDust = () => { for (const [i, life] of puffs) if (particles.span[i] === life) particles.life[i] = particles.alpha[i] = 0; };

    // the trucks call these from their own update, so a fault here must drop the egg, not stop the site
    traffic.state.roadUser = { safeSpeed: guard(truckSpeed, Infinity), clear: guard(clear, true) };
    return {
      get active() { return running; },
      vehicles: { ute, trailer },
      update(dt) {
        if (!running) {
          wait -= dt;
          const truck = traffic.state.active;
          if (wait > 0 || (truck && truck.truck.group.position.z > FAR_Z - 70)) return;       // leave a gap to a truck at the far end
          running = true;
          s = WHEELBASE / 2;
          v = ROAD_SPEED * 0.9;
          group.visible = true;
          place(0, true);
          return;
        }
        const want = Math.min(route.vmax[Math.min(route.n, Math.floor(s / route.ds))], safeSpeed());
        v = Math.max(0, v + THREE.MathUtils.clamp(want - v, -3 * dt, PULL * dt));
        s += v * dt;
        place(dt, false);
        if (v > 1.5 && Math.random() < v * 1.3 * dt) {      // the same road dust the site trucks raise, a little less
          const side = Math.random() < 0.5 ? -1 : 1;
          const h = trailer.rotation.y;
          const slot = particles.cursor;
          particles.emit(axle.x + Math.cos(h) * side - Math.sin(h) * 1.4, trailer.position.y + 0.25, axle.z - Math.sin(h) * side - Math.cos(h) * 1.4,
            WIND.x * 1.3 + (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.7, WIND.z * 1.3 + (Math.random() - 0.5) * 0.8,
            { life: 2.5 + Math.random() * 2, size: 0.8 + Math.random() * 0.7, grow: 3.6, alpha: 0.24, color: DUST });
          puffs.push([slot, particles.span[slot]]);
          if (puffs.length > 120) puffs.shift();             // the oldest has long settled
        }
        if (s >= route.length - 4) {
          running = false;
          group.visible = false;
          wait = REST;
        }
      },
      stop() { traffic.state.roadUser = null; clearDust(); },
    };
  },
};
