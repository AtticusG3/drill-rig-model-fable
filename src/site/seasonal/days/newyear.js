import * as THREE from 'three';
import { mulberry32 } from '../../terrain.js';
import { once } from '../kit.js';

/*
 * New Year: small silent fireworks far off, over a station homestead below the horizon. Night only.
 * One draw call: every spark is a point moved in the vertex shader, and each shell has one more point
 * for the flash as it bursts. No light is cast on the site. With reduced motion there are none.
 */
const HOMESTEAD = [-640, -250];     // m, x and z: about 690 m from the well, north-west, off the pad and road
const SPREAD = 45;                  // m, how far apart the shells are let off
const BURST_Y = [58, 112];          // m above the ground
const SHELLS = 4;                   // most in the sky at once
const SPARKS = 80;                  // per shell
const TRAIL = 3;                    // points drawn behind one another for each spark
const LIFE = 2.8;                   // s
const SPARK_SPEED = 38;             // m/s at the burst; air drag stops it at about 27 m
const SPARK_SIZE = 3.4;             // m, glow size: three or four pixels from the pad
const BRIGHT = 4.5;                 // spark brightness at the burst: well above the stars, which stop at 1
const GLOW_SIZE = 95;               // m, soft glow round each shell; the flash is its small bright core
const GLOW = 0.055;                 // glow brightness, as a share of the sparks
const FLASH_FADE = 0.12;            // s, the flash is all but gone in three of these
const GAP = [1.4, 2.6];             // s between shells, so between flashes: least, and random extra. Never a strobe
const SHOW = 32;                    // s, one display
const REST = [40, 30];              // s of dark between displays: least, and random extra
const DARK = 0.05;                  // daylight below this counts as night
const TINTS = [0xffc86a, 0xfff0d0, 0x7ad08a, 0x7fb0ff, 0xc9a6ff].map((c) => new THREE.Color(c));      // no red: it could pass for a distress flare

function sparkGeometry(rnd) {
  const dir = [];
  const info = [];
  for (let s = 0; s < SHELLS; s++) {
    for (let i = 0; i < SPARKS; i++) {
      const y = 1 - (2 * (i + 0.5)) / SPARKS;           // even spread over a ball, then roughened
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      const k = 0.82 + rnd() * 0.3;
      for (let t = 0; t < TRAIL; t++) {
        dir.push(Math.cos(a) * r * k, y * k, Math.sin(a) * r * k);
        info.push(s, t, rnd());
      }
    }
  }
  for (let s = 0; s < SHELLS; s++) { dir.push(0, 0, 0); info.push(s, -1, 0); }      // the flashes, marked by trail -1
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3));
  geometry.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  return geometry;
}

const sparkMaterial = (uScale) => once('fireworks', () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: {
    uScale,
    uShell: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(0, 0, 0, -1)) },   // where, and age in s
    uTint: { value: Array.from({ length: SHELLS }, () => new THREE.Color()) },
  },
  vertexShader: `
    attribute vec3 aInfo;
    uniform float uScale; uniform vec4 uShell[${SHELLS}]; uniform vec3 uTint[${SHELLS}];
    varying vec3 vGlow; varying float vFlash;
    void main() {
      int s = int(aInfo.x + 0.5);
      bool flash = aInfo.y < -0.5;
      float age = uShell[s].w - max(aInfo.y, 0.0) * 0.07;
      float k = age / ${LIFE.toFixed(2)};
      vec3 p = uShell[s].xyz + position * ${(SPARK_SPEED / 1.4).toFixed(3)} * (1.0 - exp(-1.4 * max(age, 0.0)));
      if (!flash) p.y -= 2.4 * age * age;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      bool lit = age > 0.0 && k < 1.0;
      float fade = pow(max(1.0 - k, 0.0), 2.0) * (0.85 + 0.15 * sin(age * 13.0 + aInfo.z * 40.0));
      vGlow = lit ? uTint[s] * fade * (1.0 - 0.3 * aInfo.y) : vec3(0.0);
      if (flash) vGlow = uTint[s] * ${GLOW.toFixed(3)} * (1.0 - k) * (1.0 - k);
      vFlash = flash ? exp(-max(age, 0.0) / ${FLASH_FADE.toFixed(2)}) : -1.0;
      gl_PointSize = lit ? (flash ? ${GLOW_SIZE.toFixed(1)} : ${SPARK_SIZE.toFixed(2)}) * uScale / max(1.0, -mv.z) : 0.0;
    }`,
  fragmentShader: `
    varying vec3 vGlow; varying float vFlash;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      vec3 c = vGlow * smoothstep(1.0, 0.1, d);
      if (vFlash >= 0.0) {
        float edge = max(1.0 - d, 0.0);
        c = (vGlow * (1.0 + 2.5 * vFlash) * exp(-d * d * 5.0) + vec3(5.0, 4.6, 4.0) * vFlash * exp(-d * d * 90.0)) * edge;
      }
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));

export default {
  id: 'newyear',
  check: { date: '2026-12-31', hour: 21, seconds: 120, event: true, moves: true, restsHidden: true },
  start({ group, clock, particles, still }) {
    if (still) return { active: false };
    const rnd = mulberry32(3112);
    const points = new THREE.Points(sparkGeometry(rnd), sparkMaterial(particles.material.uniforms.uScale));
    points.name = 'DistantFireworks';
    points.frustumCulled = false;
    points.renderOrder = 4;
    points.visible = false;
    group.add(points);
    const shells = points.material.uniforms.uShell.value;
    const tints = points.material.uniforms.uTint.value;
    for (const s of shells) s.w = -1;
    let left = SHOW;                 // s of this display still to come
    let rest = 4;                    // s until it starts
    let next = 0;                    // s until the next shell
    let showing = false;

    return {
      get active() { return showing; },
      update(dt) {
        const night = clock.daylight < DARK;
        let burning = false;
        for (const s of shells) {
          if (s.w < 0) continue;
          s.w += dt;
          if (s.w > LIFE + 0.2) s.w = -1; else burning = true;
        }
        if (rest > 0) rest -= dt;
        else if (left > 0) {
          left -= dt;
          next -= dt;
          const slot = shells.findIndex((s) => s.w < 0);
          if (night && next <= 0 && slot >= 0) {
            shells[slot].set(HOMESTEAD[0] + (rnd() - 0.5) * 2 * SPREAD, BURST_Y[0] + rnd() * (BURST_Y[1] - BURST_Y[0]), HOMESTEAD[1] + (rnd() - 0.5) * 2 * SPREAD, 0.001);
            tints[slot].copy(TINTS[Math.floor(rnd() * TINTS.length)]).multiplyScalar(BRIGHT);
            next = GAP[0] + rnd() * GAP[1];
            burning = true;
          }
        } else { left = SHOW; rest = REST[0] + rnd() * REST[1]; }
        points.visible = burning && night;
        showing = night && (burning || (rest <= 0 && left > 0 && showing));
      },
    };
  },
};
