import * as THREE from 'three';
import { floodlightHeads } from '../rig/auxiliary.js';

/*
 * Glare round the floodlight heads at night: one soft additive sprite per head, all in one Points
 * cloud (a single draw call, none by day). It is strongest looking into the lenses and gone from the
 * side and behind, where only the dark housing shows. It lights nothing: the spotlights do that.
 */
const GLOW_SIZE = 3.2;      // metres across
const MIN_PIXELS = 7;       // so a far head still reads as one lamp, not a few broken specks
const PULL = 0.6;           // metres the sprite is drawn nearer the camera, clear of its own housing

export function createLampGlow(uScale = { value: 800 }) {
  const heads = floodlightHeads();
  const pos = new Float32Array(heads.length * 3);
  const dir = new Float32Array(heads.length * 3);
  heads.forEach((h, i) => {
    h.position.clone().addScaledVector(h.direction, 0.2).toArray(pos, i * 3);   // just clear of the lenses
    h.direction.toArray(dir, i * 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    uniforms: { uScale, uOn: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aDir;
      uniform float uScale; uniform float uOn;
      varying float vGlow;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * wp;
        float facing = dot(normalize(cameraPosition - wp.xyz), aDir);
        vGlow = uOn * smoothstep(0.0, 0.5, facing);
        gl_PointSize = vGlow > 0.0 ? max(${MIN_PIXELS.toFixed(1)}, ${GLOW_SIZE.toFixed(1)} * uScale / max(1.0, -mv.z)) : 0.0;
        // a sprite has one depth, so draw it a little nearer along the line of sight: otherwise the
        // housing corners that lean towards the camera cut black wedges out of it
        mv.xyz *= 1.0 - min(0.5, ${PULL.toFixed(1)} / max(0.001, length(mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r >= 1.0 || vGlow <= 0.0) discard;
        float edge = 1.0 - r;
        float glow = 0.5 * exp(-r * r * 22.0) + 0.16 * edge * edge;
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * glow * vGlow, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'LampGlow';
  points.visible = false;
  points.frustumCulled = false;
  points.renderOrder = 4;
  return {
    points,
    setLights(on) {
      material.uniforms.uOn.value = on;
      points.visible = on > 0.02;
    },
  };
}
