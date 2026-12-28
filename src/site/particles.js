import * as THREE from 'three';
import { terrainHeight } from './terrain.js';

/**
 * Small pooled soft-particle system (dust, water spray) drawn as one Points object.
 * Each particle has position, velocity, life, size growth and a colour.
 *
 * Each particle also keeps the ground height under the point where it was emitted (or `floor` if
 * the emitter gives one). It rests on that ground, and the sprite fades out toward it, so a puff
 * on the ground has no hard edge where the ground cuts it.
 */
export class ParticleSystem {
  constructor(capacity = 700) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.life = new Float32Array(capacity);      // remaining
    this.span = new Float32Array(capacity);      // total
    this.size0 = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.alpha0 = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.floor = new Float32Array(capacity);
    this.cursor = 0;
    this.live = 0;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geom.setAttribute('aFloor', new THREE.BufferAttribute(this.floor, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 1000 }, uLight: { value: 1 } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor; attribute float aFloor;
        uniform float uScale;
        varying float vAlpha; varying vec3 vColor; varying float vAbove; varying float vSpan;
        void main() {
          vAlpha = aAlpha; vColor = aColor;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vAbove = wp.y - aFloor;
          vSpan = aSize * abs(viewMatrix[1][1]);     // how much height the sprite covers, seen from this camera
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aAlpha > 0.0 ? aSize * uScale / max(0.5, -mv.z) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uLight;
        varying float vAlpha; varying vec3 vColor; varying float vAbove; varying float vSpan;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          // fade toward the ground under the particle instead of being cut by it
          float above = vAbove + (0.5 - gl_PointCoord.y) * vSpan;
          float a = smoothstep(1.0, 0.15, d) * smoothstep(0.0, max(0.12, vSpan * 0.3), above) * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor * uLight, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geom, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.name = 'Particles';
  }

  /** Emit one particle. `color` is a THREE.Color (linear). */
  emit(x, y, z, vx, vy, vz, { life = 2, size = 1, grow = 1, alpha = 0.4, color, gravity = 0, floor = terrainHeight(x, z) }) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.life[i] = life; this.span[i] = life;
    this.size0[i] = size; this.grow[i] = grow; this.alpha0[i] = alpha; this.gravity[i] = gravity;
    this.floor[i] = floor;
    this.size[i] = size; this.alpha[i] = 0;
  }

  update(dt) {
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      live++;
      const k = 1 - this.life[i] / this.span[i];          // 0 -> 1 over the lifetime
      this.vel[i * 3 + 1] -= this.gravity[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fl = this.floor[i] + 0.05;
      if (this.pos[i * 3 + 1] < fl) { this.pos[i * 3 + 1] = fl; this.vel[i * 3 + 1] = 0; }
      this.size[i] = this.size0[i] * (1 + this.grow[i] * k);
      this.alpha[i] = this.alpha0[i] * Math.min(1, k * 8) * (1 - k) * (1 - k);
    }
    this.live = live;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true;
    a.aSize.needsUpdate = true;
    a.aAlpha.needsUpdate = true;
    a.aColor.needsUpdate = true;
    a.aFloor.needsUpdate = true;
  }

  /** Keep point sizes in world metres: call when the viewport or camera FOV changes. */
  setViewport(heightPx, fovDeg) {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }
}
