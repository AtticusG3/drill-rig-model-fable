import * as THREE from 'three';
import { STUMP_Y } from '../../sim/rigState.js';
import { STEP_LABELS } from '../../sim/stepLabels.js';
import { LAMP_COUNT } from './pool.js';

/*
 * Flowing mud, shown only when the rig state says mud is moving or pipe is wet.
 *
 *   Returns (s.pumpsOn and s.flow > 0, which in Live is set only when the feed reports pumping):
 *     - mud spills over the possum belly lip onto the feed end of the shaker screens
 *     - a moving sheet of mud runs down each screen and turns to drier cuttings toward the
 *       discharge end; the screens buzz unless the visitor asks for reduced motion
 *     - cuttings drop off the discharge lip
 *     - the tank surfaces turn over slowly round the agitators
 *     all scaled by the flow, and easing in and out as the pumps ramp
 *   Wet pipe (the string hanging in the elevator and coming up, slips out, top drive broken out):
 *     - mud drips off the pipe as it comes through the rotary, and splashes on the rotary
 *     - when a connection is broken out on a trip, a short spill from the joint at the stump
 *
 * Positions come from rig.mud.effectPoints, built from the layout in src/rig/mudSystem.js, so moved
 * equipment brings its mud with it. One mesh for every moving surface (one draw call while mud
 * flows, none when it does not) and the shared mud particle pool.
 */

const MUD = new THREE.Color(0.16, 0.085, 0.035);       // wet drilling mud, linear
const CUTTINGS = new THREE.Color(0.24, 0.17, 0.11);
const SPLASH = new THREE.Color(0.2, 0.11, 0.05);

function surfaceMaterial(light) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { uTime: { value: 0 }, uFlow: { value: 0 }, uBuzz: { value: 1 }, ...light },
    vertexShader: `
      attribute vec3 aFlow;            // x: 0 tank, 1 screen; y, z: along and across the surface 0..1
      varying vec3 vFlow; varying vec3 vWorld;
      void main() {
        vFlow = aFlow;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uFlow; uniform float uBuzz;
      uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb;
      uniform vec3 uLampPos[${LAMP_COUNT}]; uniform vec3 uLampCol;
      varying vec3 vFlow; varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        // a flat wet surface facing up: sun by its height, sky fill, floodlights near it
        vec3 light = uAmb * 0.7 + uSunCol * max(uSunDir.y, 0.0) * 0.8;
        for (int i = 0; i < ${LAMP_COUNT}; i++) { vec3 d = uLampPos[i] - vWorld; light += uLampCol * (500.0 / (dot(d, d) + 500.0)); }
        vec3 v = normalize(cameraPosition - vWorld);
        float a; vec3 col; float wet; float n;
        if (vFlow.x > 0.5) {
          // screen: mud runs from the feed end (y 0) to the discharge end (y 1), drying to cuttings
          float along = vFlow.y, across = vFlow.z;
          vec2 p = vec2(across * 9.0, along * 7.0 - uTime * 1.6);
          n = noise(p) * 0.6 + noise(p * 2.3 + 4.0) * 0.4;
          wet = smoothstep(0.95, 0.25, along + (n - 0.5) * 0.3);
          col = mix(vec3(0.2, 0.14, 0.09), vec3(0.13, 0.07, 0.03), wet) * (0.85 + 0.3 * n);
          a = (0.4 + 0.55 * wet) * smoothstep(0.02, 0.1, along) * smoothstep(1.0, 0.92, along) * smoothstep(0.0, 0.05, across) * smoothstep(1.0, 0.95, across);
          a *= smoothstep(0.2 + 0.6 * n, 0.0, along - uFlow * 1.2 + 0.2);
        } else {
          // tank: slow turning swirls, the same in every direction
          vec2 p = vWorld.xz * 0.9;
          n = noise(p + vec2(sin(uTime * 0.21) * 1.3, uTime * 0.13)) * 0.6 + noise(p * 2.3 - uTime * 0.17) * 0.4;
          wet = 1.0;
          col = vec3(0.12, 0.065, 0.03) * (0.9 + 0.2 * n);
          a = 0.85;
        }
        // wet sheen: sky reflection at grazing angles (Schlick, water-like) and a sun glint, with the
        // buzz of the screens breaking the glint up
        float buzz = vFlow.x > 0.5 ? uBuzz * 0.5 * sin(uTime * 90.0 + vFlow.y * 40.0) : 0.0;
        float fres = 0.02 + 0.98 * pow(1.0 - max(v.y, 0.0), 5.0);
        vec3 hv = normalize(v + uSunDir);
        float glint = pow(max(hv.y, 0.0), 120.0) * (0.6 + 0.4 * n + buzz);
        vec3 c = col * light + wet * (uAmb * fres * 0.5 + uSunCol * glint * 1.5);
        a *= uFlow;
        if (a < 0.004) discard;
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** One mesh with a quad for every shaker screen deck and tank top. */
function buildSurfaces(points, light) {
  const pos = [], flow = [], index = [];
  const _v = new THREE.Vector3();
  const quad = (kind, cx, cy, cz, lx, lz, tilt = 0) => {
    const base = pos.length / 3;
    // along: +Z to -Z (feed end to discharge end on the screens), across: -X to +X
    for (const [u, w] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      _v.set((w - 0.5) * lx, 0, (0.5 - u) * lz).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
      pos.push(cx + _v.x, cy + _v.y, cz + _v.z);
      flow.push(kind, u, w);
    }
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);     // counter-clockwise seen from above
  };
  for (const s of points.screens) {
    // the deck sits `deck` above the basket centre, in the tilted basket frame
    const off = new THREE.Vector3(0, s.deck + 0.025, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), s.tilt);
    quad(1, s.x + off.x, s.y + off.y, s.z + off.z, s.length, s.width, s.tilt);
  }
  for (const t of points.tankTops) quad(0, t.x, t.y + 0.012, t.z, t.length, t.width);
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
  let carrySpill = 0, carryCut = 0, carryDrip = 0, carryJoint = 0;
  let jointSpill = 0;        // s of spill left after a break out on a trip
  let lastConnLabel = '';
  const rotY = L.rotaryTopY;
  const rotFloor = Math.fround(rotY);        // floors are kept as 32-bit floats
  const BREAK_OUT = new Set([STEP_LABELS.breakOutStand.text, STEP_LABELS.breakOutLower.text]);
  const col = new THREE.Color();

  // a drip landing on the rotary splashes a little
  mud.onLand = (x, y, z) => {
    if (y !== rotFloor || x * x + z * z > 2.5) return;
    const n = rnd() < 0.5 ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, v = 0.6 + rnd() * 0.8;
      mud.emit(x, rotY + 0.01, z, Math.cos(a) * v, 0.8 + rnd() * 0.9, Math.sin(a) * v,
        { life: 0.6, size: 0.022, grow: 0, alpha: 0.95, color: SPLASH, gravity: 9.8, floor: rotY - 0.001 });
    }
  };

  const counts = { drips: 0, spill: 0 };     // particles raised, for the checks
  function update(dt, s) {
    const shown = rig.mud.group.visible;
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
      // over the possum belly lip onto the feed end of each screen
      const pb = P.possumBelly;
      carrySpill += flow * 160 * dt * rate;
      while (carrySpill >= 1) {
        carrySpill -= 1;
        counts.spill++;
        const sc = P.screens[rnd() < 0.5 ? 0 : 1];
        const x = sc.x + (rnd() - 0.5) * sc.length * 0.9;
        const zLip = pb.z - pb.width / 2 - 0.02;
        const feedY = sc.y + sc.deck + Math.sin(-sc.tilt) * sc.width / 2;
        mud.emit(x, pb.y, zLip, 0, -0.1, -0.35 - rnd() * 0.3,
          { life: 1.2, size: 0.09 + rnd() * 0.06, grow: 0.4, alpha: 0.95, color: MUD, gravity: 9.8, floor: feedY });
      }
      // cuttings off the discharge lip of each screen, onto the tank top below
      carryCut += flow * 90 * dt * rate;
      while (carryCut >= 1) {
        carryCut -= 1;
        const sc = P.screens[rnd() < 0.5 ? 0 : 1];
        const x = sc.x + (rnd() - 0.5) * sc.length * 0.9;
        const z = sc.z - sc.width / 2 - 0.03;
        const y = sc.y + sc.deck - Math.sin(-sc.tilt) * sc.width / 2;
        col.copy(CUTTINGS).multiplyScalar(0.8 + rnd() * 0.4);
        mud.emit(x, y, z, (rnd() - 0.5) * 0.1, 0.05, -0.25 - rnd() * 0.25,
          { life: 1.5, size: 0.06 + rnd() * 0.06, grow: 0, alpha: 1, color: col, gravity: 9.8, floor: P.tankTops[0].y });
      }
    }

    // wet pipe coming up through the rotary: string in the elevator, slips out, block rising
    const pulling = shown && s.stringInElevator && !s.connected && s.slips < 0.5 && state.hoistSpeed > 0.05;
    if (pulling) {
      carryDrip += Math.min(3, state.hoistSpeed) * 22 * dt * rate;
      while (carryDrip >= 1) {
        carryDrip -= 1;
        counts.drips++;
        const a = rnd() * Math.PI * 2, r = L.pipeOD / 2 + 0.01;
        mud.emit(Math.cos(a) * r, rotY + 0.4 + rnd() * 2.2, Math.sin(a) * r, Math.cos(a) * 0.05, -0.2, Math.sin(a) * 0.05,
          { life: 2, size: 0.03 + rnd() * 0.02, grow: 0, alpha: 0.95, color: MUD, gravity: 9.8, floor: rotY });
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
        counts.drips++;
        const a = rnd() * Math.PI * 2, v = 0.3 + rnd() * 0.5;
        mud.emit(Math.cos(a) * 0.09, STUMP_Y + 0.05, Math.sin(a) * 0.09, Math.cos(a) * v, 0.1 + rnd() * 0.3, Math.sin(a) * v,
          { life: 1.2, size: 0.035 + rnd() * 0.03, grow: 0, alpha: 0.95, color: MUD, gravity: 9.8, floor: rotY });
      }
    }
  }

  function clear() {
    carrySpill = carryCut = carryDrip = carryJoint = 0;
    jointSpill = 0;
    flow = 0;
    u.uFlow.value = 0;
    surfaces.visible = false;
  }

  return { name: 'mud', update, clear, surfaces, counts, get flow() { return flow; } };
}
