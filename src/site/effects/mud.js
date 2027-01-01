import * as THREE from 'three';
import { STUMP_Y } from '../../sim/rigState.js';
import { STEP_LABELS } from '../../sim/stepLabels.js';
import { LAMP_COUNT, STREAK_W } from './pool.js';

/*
 * Flowing mud, shown only when the rig state says mud is moving or pipe is wet.
 *
 *   Returns (s.pumpsOn and s.flow > 0, which in Live is set only when the feed reports pumping):
 *     - mud runs along the open top of the header box from the flowline, over its weir in a
 *       dark glossy sheet onto the feed end of each shaker screen, with a few heavier gouts
 *     - each screen holds a pool of wet mud at the feed end that thins to a beach, then a drier
 *       band of cuttings to the discharge end; the screens buzz unless the visitor asks for
 *       reduced motion
 *     - strands of mud fall through the wet half of the screens into the tank below
 *     - cuttings are many small irregular chips carried down the dry half by the shaker's
 *       motion, about a quarter of a metre a second, over the discharge lip into a chute that takes
 *       them over the tank wall into an open cuttings bin on the ground: they leave the mud system.
 *       Each chip is one particle at a time, handed on from stage to stage (deck, falling onto the
 *       chute, sliding down it, falling into the bin, lying on the cuttings); the chute and bins are
 *       in src/rig/mudSystem.js
 *     - the tank surfaces are dark wet mud: a soft reflection of the sky, a sun glint, and slow
 *       heavy swells (about 3 m across, drifting a couple of centimetres a second), with a darker wet
 *       line where the mud meets the tank side
 *     all scaled by the flow, building as the pumps ramp up and draining off in about four seconds
 *     after they stop
 *   Wet pipe (the string hanging in the elevator and coming up, slips out, top drive broken out):
 *     - mud drips off the pipe as it comes through the rotary, and splashes on the rotary
 *     - when a connection is broken out on a trip, a short spill from the joint at the stump
 *
 * The moving surfaces sit just above the static mud surface in src/rig/mudSystem.js, level with
 * the tank rim. They cannot sit lower: the tanks are solid boxes with the static mud surface on top,
 * so a lower surface would be hidden inside them. Lowering the level means changing that geometry.
 *
 * Positions come from rig.mud.effectPoints, built from the layout in src/rig/mudSystem.js, so moved
 * equipment brings its mud with it. One mesh for every moving surface (one draw call while mud
 * flows, none when it does not) and the shared mud particle pool, sized from the chip rate so it is
 * never full. Turning Show mud system off clears every mud particle at once.
 */

const MUD = new THREE.Color(0.16, 0.085, 0.035);       // wet drilling mud, linear
// cuttings on the screen: coated in mud. Where they join the screen, nearly the colour of the mud;
// towards the lip a little drier and lighter, never the pale dry rock
const CUTTINGS_WET = new THREE.Color(0.085, 0.055, 0.035);
const CUTTINGS = new THREE.Color(0.12, 0.082, 0.052);
const SPLASH = new THREE.Color(0.2, 0.11, 0.05);
const FILM = new THREE.Color(0.11, 0.06, 0.025);       // a thin wet film on the pipe: darker, half see-through

// cuttings at full returns on a desktop, chips a second over both screens (phones take a share of it).
// Each chip is one particle at a time, so the mud pool holds the rate times the longest route
const CHIP_RATE = 100;
const CHIP_SPEED = [0.2, 0.3];          // m/s down the screen deck, from the shaker's motion
const CHIP_START = [0.35, 0.5];         // where a chip starts along the screen, 0 feed end to 1 discharge
const SLIDE = [1.5, 2.2];               // m/s down the chute floor: wet cuttings on steel at 50 degrees, model value
const REST = 1.5;                       // s a chip lies on the heap before it is lost among the rest (the heap itself is fixed)

/** Seconds from a chip starting down the deck to it being lost on the heap, at the longest. */
export function routeSeconds(P) {
  const ch = P.chutes && P.chutes[0], sc = P.screens[0];
  if (!ch) return ((1 - CHIP_START[0]) * sc.width) / CHIP_SPEED[0] + 2;
  const deck = ((1 - CHIP_START[0]) * sc.width + ch.lip) / CHIP_SPEED[0];
  const slide = (ch.z0 - ch.z1) / Math.cos(ch.slope) / SLIDE[0];
  const fall = (h) => Math.sqrt((2 * h) / 9.8);
  // off the lip onto the chute (under 1 m), and from the mouth onto the cuttings at the lowest
  return deck + fall(1.0) + slide + fall(ch.y1) + REST;
}

/** Mud pool size for the rate: every chip on its way, and room for the gouts, runs, drips and spill. */
export function mudPoolSize(P, phone) {
  const rate = phone ? 0.6 : 1;
  return Math.ceil(CHIP_RATE * rate * routeSeconds(P)) + (phone ? 150 : 250);
}

function surfaceMaterial(light) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { uTime: { value: 0 }, uFlow: { value: 0 }, uBuzz: { value: 1 }, ...light },
    vertexShader: `
      attribute vec3 aFlow;            // x: kind (0 tank, 1 screen, 2 sheet off the header, 3 falling through, 4 header box); y along the flow 0..1; z across 0..1
      varying vec3 vFlow; varying vec3 vWorld;
      void main() {
        vFlow = aFlow;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uFlow; uniform float uBuzz;
      uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec3 uSkyZen; uniform vec3 uSkyHor;
      uniform vec3 uLampPos[${LAMP_COUNT}]; uniform vec3 uLampCol;
      varying vec3 vFlow; varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      // height of the mud surface: two broad octaves, so its slopes are gentle
      float swell(vec2 p) { return noise(p) + 0.45 * noise(p * 2.1 + 3.7); }
      // a wet surface: the mud's own colour lit by sun, sky and lamps, plus a sheen of the sky it
      // reflects (greyed: the surface is not a mirror), a broad sun lobe where swells face the sun, and
      // a sharp glint
      vec3 wetShade(vec3 base, vec3 n, vec3 v, vec3 light, float wet) {
        vec3 r = reflect(-v, n);
        vec3 sky = mix(uSkyHor, uSkyZen, smoothstep(0.0, 0.8, r.y));
        sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.8);
        float c = max(dot(n, v), 0.0);
        // a thick, slightly rough surface: the sheen rises at grazing angles but never to a mirror
        float fres = 0.07 + 0.6 * pow(1.0 - c, 5.0);
        float rs = max(dot(r, uSunDir), 0.0);
        vec3 spec = sky * fres + uSunCol * (pow(rs, 10.0) * 0.08 + pow(rs, 80.0) * 0.6 + pow(rs, 800.0) * 8.0);
        return base * light + wet * spec;
      }
      void main() {
        vec3 light = uAmb * 0.7 + uSunCol * max(uSunDir.y, 0.0) * 0.8;
        for (int i = 0; i < ${LAMP_COUNT}; i++) { vec3 d = uLampPos[i] - vWorld; light += uLampCol * (500.0 / (dot(d, d) + 500.0)); }
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 wetMud = vec3(0.045, 0.028, 0.017);
        vec3 dryCut = vec3(0.3, 0.235, 0.165);
        float kind = vFlow.x;
        float a; vec3 c;
        if (kind < 0.5) {
          // tank: thick mud, slow heavy swells drifting a couple of centimetres a second
          // (wavelength about 3 m, slopes under 3 degrees: the reflection wobbles, it does not break up)
          vec2 p = vWorld.xz * 0.33 + vec2(uTime * 0.018, -uTime * 0.013);
          float e = 0.06;
          float h0 = swell(p), hx = swell(p + vec2(e, 0.0)), hz = swell(p + vec2(0.0, e));
          vec3 n = normalize(vec3(-(hx - h0) / e * 0.05, 1.0, -(hz - h0) / e * 0.05));
          // the mud meets the tank side in a darker wet line
          float edge = smoothstep(0.0, 0.05, min(vFlow.z, 1.0 - vFlow.z)) * smoothstep(0.0, 0.015, min(vFlow.y, 1.0 - vFlow.y));
          c = wetShade(wetMud * (0.95 + 0.1 * h0) * mix(0.55, 1.0, edge), n, v, light, 1.0);
          a = 0.98;
        } else if (kind < 1.5) {
          // screen: a pool of mud at the feed end thins down the screen to a beach, then drier cuttings
          float along = vFlow.y, across = vFlow.z;
          vec2 p = vec2(across * 4.0, along * 3.0 - uTime * 0.9);
          float h0 = swell(p), hx = swell(p + vec2(0.08, 0.0)), hz = swell(p + vec2(0.0, 0.08));
          float buzz = uBuzz * 0.04 * sin(uTime * 90.0 + along * 40.0);
          vec3 n = normalize(vec3(-(hx - h0) * 0.9, 1.0, -(hz - h0) * 0.9 + buzz));
          // the wet mud thins out down the screen: no straight edge between two materials. The front
          // is ragged (two scales of noise across the screen, slowly moving), the wet sheen fades out
          // over a long band, and beyond it the cuttings stay damp and mud coated, drying only a little
          // towards the lip
          float rag = 0.26 * (noise(vec2(across * 5.0, uTime * 0.12)) - 0.5)
                    + 0.14 * (noise(vec2(across * 17.0, along * 3.0 - uTime * 0.4)) - 0.5);
          // fingers of mud reaching down the screen between the cuttings, along the flow
          float finger = smoothstep(0.55, 0.85, noise(vec2(across * 26.0, along * 1.5 - uTime * 0.35)));
          float beach = 0.46 + rag + 0.22 * finger;
          float wet = 1.0 - smoothstep(beach - 0.14, beach + 0.08, along);
          // islands of mud left on the drier part, and fingers of dry coming into the wet part
          float patchy = noise(vec2(across * 11.0, along * 8.0 - uTime * 0.7));
          wet = clamp(wet + (patchy - 0.55) * 0.5 * wet * (1.0 - wet) * 4.0, 0.0, 1.0);
          float damp = mix(1.0, 0.85, smoothstep(0.5, 1.0, along));       // still damp at the lip
          // the fine grain scrolls with the buzz: still under reduced motion (it reads as a fast shimmer)
          float grain = noise(vec2(across * 60.0, along * 50.0 - uTime * 5.5 * uBuzz)) * 0.6 + noise(vec2(across * 140.0, along * 120.0 - uTime * 13.0 * uBuzz)) * 0.4;
          // the drier bed: mud coated cuttings, a dull dark grey brown, a little lighter in the grain
          vec3 dry = mix(dryCut, wetMud * 1.6, damp) * (0.6 + 0.6 * grain);
          // damp cuttings still catch a little sky and sun
          c = mix(wetShade(dry, n, v, light, 0.45 * damp), wetShade(wetMud, n, v, light, 1.0), wet);
          a = mix(0.8 + 0.18 * step(0.45, grain), 0.98, wet);
          a *= smoothstep(0.0, 0.04, across) * smoothstep(1.0, 0.96, across) * smoothstep(1.0, 0.95, along);
          // the mud front runs down the screen as the pumps come up
          a *= smoothstep(0.15, 0.0, along - uFlow * 1.15);
        } else if (kind < 2.5) {
          // sheet over the header weir onto the feed end: fast streaky flow, glossy
          float along = vFlow.y, across = vFlow.z;
          float s = noise(vec2(across * 26.0, along * 2.0 - uTime * 3.5));
          float s2 = noise(vec2(across * 70.0, along * 5.0 - uTime * 6.0));
          vec3 n = normalize(vec3((s - 0.5) * 0.4, 0.6, 0.8));
          if (dot(n, v) < 0.0) n = -n;          // two-sided: shade the side the camera sees
          c = wetShade(wetMud * (0.85 + 0.3 * s2), n, v, light * 0.85, 1.0);
          a = 0.98 * smoothstep(0.0, 0.03, across) * smoothstep(1.0, 0.97, across);
          a *= 1.0 - smoothstep(0.7, 1.0, along) * step(s2, 0.25);       // breaks into strands just above the screen
        } else if (kind > 3.5) {
          // the open top of the header box: mud running from the flowline outlet to both ends
          float along = vFlow.y, across = vFlow.z;
          vec2 p = vec2(across * 2.5, along * 6.0 - uTime * 1.2);
          float h0 = swell(p), hx = swell(p + vec2(0.08, 0.0)), hz = swell(p + vec2(0.0, 0.08));
          vec3 n = normalize(vec3(-(hx - h0) * 1.4, 1.0, -(hz - h0) * 1.4));
          c = wetShade(wetMud, n, v, light, 1.0);
          a = 0.97 * smoothstep(0.0, 0.06, across) * smoothstep(1.0, 0.94, across) * smoothstep(1.0, 0.97, along);
        } else {
          // falling through the screens into the tank: thin strands, falling fast
          float along = vFlow.y, across = vFlow.z;
          float strand = smoothstep(0.35, 0.6, noise(vec2(across * 40.0, 0.0)));
          float brk = noise(vec2(across * 40.0, along * 4.0 - uTime * 7.0));
          // round strands: lit on the side facing the camera, a highlight down the middle
          float roll = fract(across * 40.0);
          vec3 n = normalize(vec3(roll * 2.0 - 1.0, 0.0, 1.0));
          if (dot(n, v) < 0.0) n.z = -n.z;
          c = wetShade(wetMud, n, v, light * 0.7, 1.0);
          a = 0.9 * strand * smoothstep(0.2, 0.45, brk) * smoothstep(0.0, 0.05, along) * smoothstep(1.0, 0.92, along);
        }
        a *= uFlow;
        if (a < 0.004) discard;
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
/** A point on a shaker basket, from its local frame (x across, y up, z from discharge -Z to feed +Z). */
function onBasket(sc, lx, ly, lz, out) {
  out.set(lx, ly, lz).applyAxisAngle(X_AXIS, sc.tilt);
  return out.set(sc.x + out.x, sc.y + out.y, sc.z + out.z);
}

/**
 * One mesh for every moving mud surface: the shaker screens, the tank tops (clear of the grating
 * walkway), the sheet off the header weir onto each screen, and the strands falling through each
 * screen into the tank below.
 */
function buildSurfaces(points, light) {
  const pos = [], flow = [], index = [];
  const _a = new THREE.Vector3();
  // a strip of `rows` quads; corner(u, w, out) gives the point at along u and across w
  const strip = (kind, rows, corner) => {
    const base = pos.length / 3;
    for (let r = 0; r <= rows; r++) for (const w of [0, 1]) {
      corner(r / rows, w, _a);
      pos.push(_a.x, _a.y, _a.z);
      flow.push(kind, r / rows, w);
    }
    for (let r = 0; r < rows; r++) {
      const k = base + r * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  };
  const pb = points.possumBelly;
  for (const s of points.screens) {
    const lx = s.length / 2, lz = s.width / 2;
    // screen deck: along from the feed end (+Z) to the discharge end
    strip(1, 1, (u, w, o) => onBasket(s, (w - 0.5) * s.length, s.deck + 0.025, lz - u * s.width, o));
    // sheet over the header weir: leaves the lip and falls in a curve onto the feed end
    const lipZ = pb.z - pb.width / 2 - 0.015;
    const feed = onBasket(s, 0, s.deck + 0.03, lz * 0.92, new THREE.Vector3());
    strip(2, 6, (u, w, o) => o.set(s.x + (w - 0.5) * s.length * 0.92, pb.y + (feed.y - pb.y) * u * u, lipZ + (feed.z - lipZ) * u));
    // strands falling through the wet half of the screen into the tank
    const bottom = points.tankTops[0].y + 0.01;
    for (const fz of [0.6, 0.2]) {
      const top = onBasket(s, 0, -s.under, lz * fz, new THREE.Vector3());
      strip(3, 1, (u, w, o) => o.set(s.x + (w - 0.5) * (s.length - 0.3), top.y + (bottom - top.y) * u, top.z));
    }
    void lx;
  }
  // the open top of the header box, in two halves running from the flowline outlet to each end
  const inlet = points.flowlineOutlet ? points.flowlineOutlet.x : pb.x;
  for (const end of [pb.x - pb.length / 2 + 0.05, pb.x + pb.length / 2 - 0.05]) {
    const w = pb.width / 2 - 0.05;
    strip(4, 1, (u, ww, o) => o.set(inlet + (end - inlet) * u, pb.y + 0.012, pb.z + (ww - 0.5) * 2 * w));
  }
  for (const t of points.tankTops) {
    // clear of the walkway along the +Z edge
    const w0 = t.z - t.width / 2, w1 = t.z + t.width / 2 - (t.walkway || 0);
    strip(0, 1, (u, w, o) => o.set(t.x - t.length / 2 + u * t.length, t.y + 0.012, w0 + w * (w1 - w0)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, surfaceMaterial(light));
  m.name = 'MudSurfaces';
  m.renderOrder = 3;
  m.visible = false;
  return m;
}

export function createMud({ rig, pools, rnd, state, phone, reducedMotion, L, light, group }) {
  const mud = pools.mud;
  const P = rig.mud.effectPoints;
  const surfaces = buildSurfaces(P, light);
  group.add(surfaces);
  const u = surfaces.material.uniforms;
  const rate = phone ? 0.6 : 1;
  let flow = 0;              // smoothed flow fraction shown
  let carrySpill = 0, carryCut = 0, carryJoint = 0;
  let dripGap = 0;           // s of pulling until the next streak lets go
  let filmGap = 0;           // s until the next run in the wet film on the pipe
  let jointSpill = 0;        // s of spill left after a break out on a trip
  let lastConnLabel = '';
  const rotY = L.rotaryTopY;
  const rotFloor = Math.fround(rotY);        // floors are kept as 32-bit floats
  const BREAK_OUT = new Set([STEP_LABELS.breakOutStand.text, STEP_LABELS.breakOutLower.text]);
  const col = new THREE.Color();
  const _c = new THREE.Color();
  const _p = new THREE.Vector3(), _q = new THREE.Vector3();
  const CHIPS_PER_S = CHIP_RATE;             // at full returns, desktop; phones take `rate` of it (once)
  // chips on their way off the screen, one entry per chip from the moment it starts down the deck:
  // the stage it is in (1 on the deck and the lip plate, 2 falling off the lip onto the chute, 3 sliding
  // down the chute, 4 flying from the chute mouth onto the heap in the bin, 5 lying on the heap), seconds
  // left in that stage, where the next stage starts and with what velocity, its colour and which chute.
  // Sized from the rate and the longest route, so it can never be full. Fixed arrays (no allocation)
  const ROUTE_S = routeSeconds(P);
  const ROUTE = Math.ceil(CHIPS_PER_S * rate * ROUTE_S) + 4;
  const rT = new Float32Array(ROUTE), rS = new Uint8Array(ROUTE), rK = new Uint8Array(ROUTE);
  const rP = new Float32Array(ROUTE * 3), rV = new Float32Array(ROUTE * 3), rC = new Float32Array(ROUTE * 3);
  const rRun = new Uint8Array(ROUTE);        // a thin run of mud comes off the lip with this chip
  const rSize = new Float32Array(ROUTE);
  const free = new Int32Array(ROUTE);        // free route entries, a stack
  let nFree = ROUTE, rLive = 0;
  for (let i = 0; i < ROUTE; i++) free[i] = ROUTE - 1 - i;
  const routeStats = { scheduled: 0, refused: 0, peak: 0, cap: ROUTE };
  const CH = P.chutes || [], BINS = P.bins || [];
  const TAN = CH.length ? Math.tan(CH[0].slope) : 1;
  const chuteFloor = (ch, z) => ch.y0 - (ch.z0 - z) * TAN;
  const chuteCentre = (ch, z) => ch.x0 + (ch.x1 - ch.x0) * (ch.z0 - z) / (ch.z0 - ch.z1);
  const chuteHalf = (ch, z) => ch.halfWidth0 + (ch.halfWidth1 - ch.halfWidth0) * (ch.z0 - z) / (ch.z0 - ch.z1);
  const LIP_RUN = CH.length ? CH[0].lip : 0;  // the discharge lip plate past the end of the screen deck

  /** A free route entry, or -1 (counted) when every entry holds a chip on its way. Never takes a busy one. */
  function takeRoute() {
    if (nFree === 0) { routeStats.refused++; return -1; }
    const k = free[--nFree];
    rLive++;
    routeStats.scheduled++;
    if (rLive > routeStats.peak) routeStats.peak = rLive;
    return k;
  }
  const endRoute = (k) => { rS[k] = 0; rT[k] = 0; rLive--; free[nFree++] = k; };

  /** Time for a chip leaving (y, z) with velocity (vy, vz) to come down onto the chute floor (its centre 2 cm over it). */
  function fallOntoChute(ch, y, z, vy, vz) {
    const b = vz * TAN - vy, c = chuteFloor(ch, z) + 0.02 - y;      // 4.9 t^2 + b t + c = 0
    return (-b + Math.sqrt(Math.max(0, b * b - 19.6 * c))) / 9.8;
  }
  /** Height of the cuttings in a bin at (x, z): the level fill, or the heap's sloping sides and flat top. */
  function heapHeight(hp, x, z) {
    const tx = x < hp.tx0 ? (x - hp.x0) / (hp.tx0 - hp.x0) : x > hp.tx1 ? (hp.x1 - x) / (hp.x1 - hp.tx1) : 1;
    const tz = z < hp.tz0 ? (z - hp.z0) / (hp.tz0 - hp.z0) : z > hp.tz1 ? (hp.z1 - z) / (hp.z1 - hp.tz1) : 1;
    return hp.fill + (hp.peak - hp.fill) * Math.min(1, Math.max(0, Math.min(tx, tz)));
  }
  /** Time for a chip leaving the chute mouth to come down onto the cuttings (its centre 2 cm over them). */
  function fallIntoBin(bin, x, y, z, vx, vy, vz) {
    // bisection on the height above the heap along the fall: positive at the mouth, negative at the bin floor
    let lo = 0, hi = (vy + Math.sqrt(vy * vy + 19.6 * Math.max(0, y))) / 9.8;
    for (let n = 0; n < 24; n++) {
      const t = (lo + hi) / 2;
      const above = y + vy * t - 4.9 * t * t - (heapHeight(bin.heap, x + vx * t, z + vz * t) + 0.02);
      if (above > 0) lo = t; else hi = t;
    }
    return (lo + hi) / 2;
  }

  // the pool moves a particle by semi-implicit Euler steps of the frame time: velocity first, then
  // position, so under gravity it drops g dt t / 2 further than the true parabola by time t (17 cm
  // after a 0.35 s fall at 0.1 s steps). Starting the fall g dt / 2 faster upward puts it on the
  // parabola at every step. `late` is the time the stage started before this tick ended (its
  // overshoot), so a stage starts where the last one ended, with no frame lost or repeated
  let stepDt = 1 / 30;
  function emitStage(k, x, y, z, vx, vy, vz, life, g, late, fade = 0) {
    const j = k * 3;
    _c.setRGB(rC[j], rC[j + 1], rC[j + 2]);
    // the state at (late - stepDt) after the stage start: the pool steps it once more this tick
    const s = late - stepDt;
    mud.emit(x + vx * s, y + vy * s - 0.5 * g * s * s, z + vz * s, vx, vy - g * s + 0.5 * g * stepDt, vz,
      { life: life - s, size: rSize[k], grow: 0, alpha: 1, color: _c, gravity: g, floor: -1e3, shape: 1, fade });
  }

  /** A chip's stage has ended `late` seconds ago where its next one starts: emit the particle for the next stage. */
  function nextStage(k, late) {
    const j = k * 3;
    const x = rP[j], y = rP[j + 1], z = rP[j + 2];
    const ch = CH[rK[k]], bin = BINS[rK[k]];
    if (!ch || !bin) { endRoute(k); return; }
    let t;
    if (rS[k] === 1) {
      // off the end of the lip plate, onto the chute floor below
      const vx = rV[j], vy = rV[j + 1], vz = rV[j + 2];
      t = fallOntoChute(ch, y, z, vy, vz);
      emitStage(k, x, y, z, vx, vy, vz, t, 9.8, late);
      // now and then the mud coating comes off with it as a thin run, landing on the chute floor too
      if (rRun[k]) mud.emit(x, y - 0.02, z, 0, 0, vz * 0.5, { life: t * 1.2, size: 0.04 + rnd() * 0.05, grow: 0, alpha: 0.9, color: MUD, gravity: 9.8, floor: chuteFloor(ch, z + vz * 0.5 * t) + 0.01, shape: 2 });
      rS[k] = 2;
      rP[j] = x + vx * t; rP[j + 1] = y + vy * t - 4.9 * t * t; rP[j + 2] = z + vz * t;
    } else if (rS[k] === 2) {
      // down the chute floor to the mouth, drawn in toward the middle as the chute narrows
      const zm = ch.z1, run = (z - zm) / Math.cos(ch.slope);
      t = run / (SLIDE[0] + rnd() * (SLIDE[1] - SLIDE[0]));
      const rel = (x - chuteCentre(ch, z)) * chuteHalf(ch, zm) / chuteHalf(ch, z) * 0.85;
      const xm = chuteCentre(ch, zm) + rel, ym = chuteFloor(ch, zm) + 0.02;
      const vx = (xm - x) / t, vy = (ym - y) / t, vz = (zm - z) / t;
      emitStage(k, x, y, z, vx, vy, vz, t, 0, late);
      rS[k] = 3;
      rP[j] = xm; rP[j + 1] = ym; rP[j + 2] = zm;
      // the narrowing sides take most of the sideways speed off before the mouth
      rV[j] = vx * 0.2; rV[j + 1] = vy; rV[j + 2] = vz;
    } else if (rS[k] === 3) {
      // off the chute mouth, down into the bin onto the cuttings
      const vx = rV[j], vy = rV[j + 1], vz = rV[j + 2];
      t = fallIntoBin(bin, x, y, z, vx, vy, vz);
      emitStage(k, x, y, z, vx, vy, vz, t, 9.8, late);
      rS[k] = 4;
      rP[j] = x + vx * t; rP[j + 1] = y + vy * t - 4.9 * t * t; rP[j + 2] = z + vz * t;
    } else if (rS[k] === 4) {
      // lying on the cuttings, until it is lost among the rest (the heap itself is a fixed shape)
      t = REST;
      emitStage(k, x, y, z, 0, 0, 0, t, 0, late, 1);
      rS[k] = 5;
    } else { endRoute(k); return; }
    rT[k] = t - late;
  }

  // a streak landing on the rotary leaves a small splash: one or two specks, true size
  mud.onLand = (x, y, z) => {
    if (y !== rotFloor || x * x + z * z > 2.5) return;
    const n = rnd() < 0.6 ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, v = 0.3 + rnd() * 0.5;
      mud.emit(x, rotY + 0.01, z, Math.cos(a) * v, 0.4 + rnd() * 0.5, Math.sin(a) * v,
        { life: 0.4, size: 0.008 + rnd() * 0.008, grow: 0, alpha: 0.95, color: SPLASH, gravity: 9.8, floor: rotY - 0.001 });
    }
  };

  const counts = { drips: 0, joint: 0, spill: 0, dropMin: Infinity, dropMax: 0, streakLen: 0 };     // particles raised, for the checks
  let wasShown = true;
  function update(dt, s) {
    const shown = rig.mud.group.visible;
    // Show mud system turned off: every mud particle and surface goes with it at once
    if (wasShown && !shown) { clear(); mud.clear(); }
    wasShown = shown;
    // returns: the pumps are on (in Live only when the feed reports pumping) and the well returns to the active system
    // in Live mode, only while the feed itself reports pumping (also while the model hands over to it)
    const an = rig.animator;
    const fed = an.mode !== 'live' || !!(an.live && an.live.snap && an.live.snap.pumpsOn);
    const want = shown && fed && s.pumpsOn && s.flow > 0 && s.returnsTo === 'active' ? Math.min(1, s.flow / L.drillingFlow) : 0;
    // returns build over a couple of seconds and drain off the screens in about four
    flow += (want - flow) * Math.min(1, dt * (want > flow ? 0.7 : 1.3));
    if (flow < 0.01 && want === 0) flow = 0;
    state.mudFlow = flow;
    u.uFlow.value = flow;
    u.uTime.value = state.time;
    u.uBuzz.value = reducedMotion() ? 0 : 1;
    surfaces.visible = flow > 0;

    if (flow > 0.05) {
      // a few heavier gouts in the sheet off the header weir: the sheet itself is drawn as a surface
      const pb = P.possumBelly;
      carrySpill += flow * 24 * dt * rate;
      while (carrySpill >= 1) {
        carrySpill -= 1;
        counts.spill++;
        const sc = P.screens[rnd() < 0.5 ? 0 : 1];
        const x = sc.x + (rnd() - 0.5) * sc.length * 0.85;
        const zLip = pb.z - pb.width / 2 - 0.02;
        const feedY = sc.y + sc.deck + Math.sin(-sc.tilt) * sc.width / 2;
        // thrown off the weir far enough to come down on the feed half of the screen, under the sheet's
        // wet pool, with room for a long frame (the pool's steps land a fall up to a step early)
        const feedZ = sc.z + Math.cos(sc.tilt) * sc.width / 2 * (0.35 + rnd() * 0.35);
        const tFall = (-0.1 + Math.sqrt(0.01 + 19.6 * (pb.y - feedY))) / 9.8;
        mud.emit(x, pb.y, zLip, 0, -0.1, (feedZ - zLip) / tFall,
          { life: 1.2, size: 0.06 + rnd() * 0.05, grow: 0.3, alpha: 0.95, color: MUD, gravity: 9.8, floor: feedY });
      }
      // cuttings: small irregular chips carried down the drier half of each screen by the shaker's
      // motion (about 0.25 m/s), over the discharge lip and down the chute into the cuttings bin
      carryCut += flow * CHIPS_PER_S * dt * rate;
      while (carryCut >= 1) {
        carryCut -= 1;
        const k = takeRoute();
        if (k < 0) continue;                                    // the route is full: this chip is not drawn
        const si = rnd() < 0.5 ? 0 : 1;
        const sc = P.screens[si];
        const lz = sc.width / 2;
        const start = CHIP_START[0] + rnd() * (CHIP_START[1] - CHIP_START[0]);
        const lx = (rnd() - 0.5) * sc.length * 0.92;
        onBasket(sc, lx, sc.deck + 0.035, lz - start * sc.width, _p);
        const v = CHIP_SPEED[0] + rnd() * (CHIP_SPEED[1] - CHIP_SPEED[0]);
        // down the screen and on over the discharge lip plate, at the same speed
        const run = ((1 - start) * sc.width + LIP_RUN) / v;
        // mud coated and damp: dark, a little lighter the further down the screen it starts (drier)
        col.copy(CUTTINGS_WET).lerp(CUTTINGS, (start - 0.35) * 1.2).multiplyScalar(0.75 + rnd() * 0.45);
        const size = 0.028 + rnd() * 0.03;
        // down the slope toward the discharge end (-Z): the basket's tilt turns the deck's -Z into down
        const vy = v * Math.sin(sc.tilt), vz = -v * Math.cos(sc.tilt);
        // on the deck the chip follows the slope (no gravity)
        mud.emit(_p.x, _p.y, _p.z, 0, vy, vz, { life: run, size, grow: 0, alpha: 1, color: col, floor: -1e3, shape: 1, fade: CH.length ? 0 : 1 });
        // the route loop below counts this tick off, as the pool does for the particle: both end together
        rS[k] = 1; rT[k] = run; rK[k] = si;
        rP[k * 3] = _p.x; rP[k * 3 + 1] = _p.y + vy * run; rP[k * 3 + 2] = _p.z + vz * run;
        rV[k * 3] = 0; rV[k * 3 + 1] = vy; rV[k * 3 + 2] = vz;
        rC[k * 3] = col.r; rC[k * 3 + 1] = col.g; rC[k * 3 + 2] = col.b;
        rSize[k] = size;
        rRun[k] = rnd() < 0.3 ? 1 : 0;
      }
    }
    // each chip on its way: when one stage ends the next begins where it ended, carrying the time
    // left over, so a long frame does not hold a chip back
    stepDt = dt;
    if (rLive > 0) for (let k = 0; k < ROUTE; k++) {
      if (rS[k] === 0) continue;
      rT[k] -= dt;
      for (let n = 0; rS[k] !== 0 && rT[k] <= 0 && n < 6; n++) nextStage(k, -rT[k]);
    }

    // wet pipe coming up through the rotary: string in the elevator, slips out, block rising
    const pulling = shown && s.stringInElevator && !s.connected && s.slips < 0.5 && state.hoistSpeed > 0.05;
    if (pulling) {
      // mud left on the pipe runs down it and lets go in thin streaks close to the pipe wall: true
      // size, not scaled up to be seen from a distance. Each streak is 4 to 11 cm long and STREAK_W
      // of that wide (0.6 to 1.8 cm), drawn upright, so stretched along its fall. They come
      // irregularly, in short bunches, up to about 5 a second at full pulling speed
      dripGap -= dt * Math.min(1, state.hoistSpeed / 0.6) * rate;
      while (dripGap <= 0) {
        dripGap += 0.14 + rnd() * rnd() * 0.6;          // mostly short gaps, now and then a long one (never more than 7 a second)
        counts.drips++;
        const a = rnd() * Math.PI * 2, r = L.pipeOD / 2 + 0.004 + rnd() * 0.006;
        const len = 0.04 + rnd() * rnd() * 0.07;
        counts.dropMin = Math.min(counts.dropMin, len * STREAK_W); counts.dropMax = Math.max(counts.dropMax, len * STREAK_W);
        counts.streakLen = Math.max(counts.streakLen, len);
        // it leaves the pipe in the first metre above the rotary, still moving up a little with the pipe
        mud.emit(Math.cos(a) * r, rotY + 0.15 + rnd() * 0.9, Math.sin(a) * r, 0, Math.min(0.6, state.hoistSpeed) * 0.3, 0,
          { life: 2, size: len, grow: 0, alpha: 0.92, color: MUD, gravity: 9.8, floor: rotY, shape: 2 });
      }
      // a wet film on the pipe: slow runs on the pipe wall itself, sliding down a few centimetres a
      // second relative to the pipe as it comes up, in the metre and a half above the rotary. They sit
      // a few millimetres off the wall so the pipe does not hide the ones facing the camera
      filmGap -= dt * rate;
      while (filmGap <= 0) {
        filmGap += 0.025 + rnd() * 0.04;
        const a = rnd() * Math.PI * 2, r = L.pipeOD / 2 + 0.006;
        const up = Math.min(0.6, state.hoistSpeed) - 0.04 - rnd() * 0.06;
        mud.emit(Math.cos(a) * r, rotY + 0.1 + rnd() * 1.4, Math.sin(a) * r, 0, up, 0,
          { life: 0.6 + rnd() * 0.8, size: 0.04 + rnd() * 0.07, grow: 0, alpha: 0.6, color: FILM, gravity: 0, floor: rotY, shape: 2 });
      }
    }

    // a connection broken out on a trip spills the mud left in the stand, for a few seconds
    const breaking = BREAK_OUT.has(s.label);
    if (breaking && s.label !== lastConnLabel) jointSpill = 3;
    lastConnLabel = breaking ? s.label : '';
    if (shown && jointSpill > 0) {
      jointSpill -= dt;
      carryJoint += 40 * Math.max(0, jointSpill / 3) * dt * rate;
      while (carryJoint >= 1) {
        carryJoint -= 1;
        counts.joint++;
        // the mud left in the stand pours out of the joint as thin runs, not balls
        const a = rnd() * Math.PI * 2, v = 0.3 + rnd() * 0.5;
        mud.emit(Math.cos(a) * 0.09, STUMP_Y + 0.05, Math.sin(a) * 0.09, Math.cos(a) * v, 0.1 + rnd() * 0.3, Math.sin(a) * v,
          { life: 1.2, size: 0.04 + rnd() * 0.06, grow: 0, alpha: 0.95, color: MUD, gravity: 9.8, floor: rotY, shape: 2 });
      }
    }
  }

  function clear() {
    carrySpill = carryCut = carryJoint = 0;
    dripGap = 0;
    filmGap = 0;
    rS.fill(0); rT.fill(0);
    for (let i = 0; i < ROUTE; i++) free[i] = ROUTE - 1 - i;
    nFree = ROUTE;
    rLive = 0;
    jointSpill = 0;
    flow = 0;
    u.uFlow.value = 0;
    surfaces.visible = false;
  }

  return { name: 'mud', update, clear, surfaces, counts, routeStats, get routeLive() { return rLive; }, get flow() { return flow; } };
}
