import * as THREE from 'three';

/*
 * Insects around the floodlights at night: moths, beetles and flying ants drawn to the lamps from
 * the dark paddocks. One Points cloud, a single draw call, shown only while the lights are on.
 * Each insect circles its lamp on a wobbling orbit 0.4 to 3 m out, faster and tighter nearer the
 * glass, lit by the lamp itself (they are drawn bright, with no shading or shadow).
 *
 * The lamp positions are the floodlight bars on the four towers at the pad corners (src/rig/auxiliary.js)
 * and the racking board light; they are copied here, not read from the rig, so the rig is untouched.
 */
const LAMPS = [[-46, 18.8, -36], [46, 18.8, -36], [-46, 18.8, 36], [46, 18.8, 36]];
const PER_LAMP = 70;

export function buildInsects(group, rnd) {
  const n = LAMPS.length * PER_LAMP;
  const pos = new Float32Array(n * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 18, 0), 80);
  const mat = new THREE.PointsMaterial({ color: 0xfff4d8, size: 0.06, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, fog: true });
  // round and soft at the edge: a plain point is drawn as a hard square. They fade out from 25 to 60 m
  // away, where an insect is too small to see and a one pixel dot would read as a spark
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float vNear;\nvoid main() {')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n  vNear = 1.0 - smoothstep(25.0, 60.0, -mvPosition.z);');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vNear;\nvoid main() {')
      .replace('#include <color_fragment>',
        '#include <color_fragment>\n  diffuseColor.a *= vNear * (1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - 0.5)));');
  };
  const pts = new THREE.Points(geom, mat);
  pts.name = 'LampInsects';
  pts.visible = false;
  pts.frustumCulled = false;
  group.add(pts);
  const bugs = [];
  for (let l = 0; l < LAMPS.length; l++) {
    for (let i = 0; i < PER_LAMP; i++) {
      const r = 0.4 + Math.pow(rnd(), 1.6) * 2.6;
      bugs.push({ l, r, a: rnd() * 6.3, b: rnd() * 6.3, w: (1.6 + rnd() * 2.4) / Math.sqrt(r) * (rnd() < 0.5 ? 1 : -1), tilt: rnd() * 6.3, wob: 1 + rnd() * 3 });
    }
  }
  let on = 0;
  function update(dt, t) {
    pts.visible = on > 0.05;
    if (!pts.visible) return;
    mat.opacity = Math.min(1, on * 1.2);
    for (let i = 0; i < bugs.length; i++) {
      const q = bugs[i], L = LAMPS[q.l];
      q.a += q.w * dt;
      const r = q.r * (1 + 0.25 * Math.sin(t * q.wob + q.b));
      pos[i * 3] = L[0] + Math.cos(q.a) * r;
      pos[i * 3 + 1] = L[1] + Math.sin(q.a * 0.7 + q.tilt) * r * 0.6 + Math.sin(t * q.wob * 1.7 + q.tilt) * 0.15;
      pos[i * 3 + 2] = L[2] + Math.sin(q.a) * r;
    }
    geom.attributes.position.needsUpdate = true;
  }
  return { update, setLights: (k) => { on = k; }, points: pts };
}
