import * as THREE from 'three';

/*
 * Pooled particles for the rig effects (exhaust, dust, mud, vapour), drawn as one Points object per
 * pool: one draw call while anything is alive, none when the pool is empty.
 *
 * Every array is made once. emit() writes into the next free slot of a ring (never over a live
 * particle: a full pool refuses and counts it), update() moves the live particles, so nothing is
 * allocated per frame.
 *
 * Each particle carries its own floor height. A soft particle fades out where the sprite reaches
 * the floor, so a puff on the ground has no hard edge where the ground cuts it. A mud particle
 * that reaches its floor is gone (it has landed), and can hand its landing point to `onLand`.
 *
 * Kinds (one shader per kind):
 *   smoke  soft, lit by the sun with forward scattering, by the sky and by the floodlights
 *   dust   soft, lit like smoke with a weaker forward glow, for red dust
 *   mud    small round wet drops: shaded as little spheres with a highlight
 */

const SHADER_DEFS = {
  smoke: { g: 0.55, mud: 0, smoke: 1 },
  dust: { g: 0.35, mud: 0, smoke: 0 },
  mud: { g: 0.0, mud: 1, smoke: 0 },
};

export const LAMP_COUNT = 4;
/** Width of a falling mud streak (shape 2 in the mud pool) as a share of its length: the sprite's size is the length. */
export const STREAK_W = 0.16;

/** Light shared by every pool, set once per frame by the effects controller. */
export function createEffectLight() {
  return {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) },
    uLampPos: { value: Array.from({ length: LAMP_COUNT }, () => new THREE.Vector3(0, -1000, 0)) },
    uLampCol: { value: new THREE.Color(0, 0, 0) },
    uSunView: { value: new THREE.Vector3(0, 1, 0) },
    uNight: { value: 0 },                                    // 0 by day, 1 at night
    uSkyZen: { value: new THREE.Color(0.2, 0.35, 0.7) },     // sky at the zenith and the horizon, for reflections
    uSkyHor: { value: new THREE.Color(0.55, 0.7, 0.85) },
  };
}

const vertexShader = `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor; attribute float aFloor; attribute float aShape;
  uniform float uScale;
  uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb;
  uniform vec3 uLampPos[${LAMP_COUNT}]; uniform vec3 uLampCol; uniform float uNight;
  varying float vAlpha; varying vec3 vColor; varying float vAbove; varying float vSpan; varying float vSeed; varying float vShape;
  void main() {
    vAlpha = aAlpha;
    vShape = aShape;
    vSeed = fract(float(gl_VertexID) * 0.618034);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec4 mv = viewMatrix * wp;
    gl_PointSize = aAlpha > 0.0 ? aSize * uScale / max(0.5, -mv.z) : 0.0;
    gl_Position = projectionMatrix * mv;
    // height above the floor of the sprite's top, and how much height the sprite covers on screen:
    // row 1 of the view matrix is the camera's up direction in the world
    float upY = abs(viewMatrix[1][1]);
    vAbove = wp.y - aFloor;
    vSpan = aSize * upY;
    // light at the particle: sky, sun (forward scattering for smoke and dust), floodlights
    vec3 light = uAmb;
#if MUD_KIND == 0
    vec3 v = normalize(wp.xyz - cameraPosition);
    float c = dot(v, uSunDir);
    float g = G_VALUE;
    float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
    light += uSunCol * (0.45 + 0.35 * min(hg, 6.0));
#else
    light += uSunCol * 0.25;
#endif
    // floodlights aim down at the pad: they light what is low and near, not smoke high above them
#if SMOKE_KIND == 1
    float lampReach = 1.0 - smoothstep(5.0, 16.0, wp.y);
#else
    float lampReach = 1.0 - smoothstep(6.0, 26.0, wp.y);
#endif
    for (int i = 0; i < ${LAMP_COUNT}; i++) {
      vec3 d = uLampPos[i] - wp.xyz;
      light += uLampCol * lampReach * (500.0 / (dot(d, d) + 500.0));
    }
#if SMOKE_KIND == 1
    // at night the only light on smoke is the floodlights below and a little moon and sky: smoke
    // higher above the pad gets less of both, so it darkens with height (none of this by day)
    light *= mix(1.0, 1.0 - 0.75 * smoothstep(7.0, 22.0, wp.y), uNight);
#endif
    vColor = aColor * light;
  }`;

const fragmentShader = `
  uniform vec3 uSunView; uniform vec3 uSunCol;
  varying float vAlpha; varying vec3 vColor; varying float vAbove; varying float vSpan; varying float vSeed; varying float vShape;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    // fragment height above the floor, from the sprite centre and the row in the sprite
    float above = vAbove + (0.5 - gl_PointCoord.y) * vSpan;
#if MUD_KIND == 0
    // soft puff with a lumpy edge, turned by the particle's own seed so no two puffs match
    float ang = atan(p.y, p.x) + vSeed * 6.2832;
    float r = length(p) * 2.0 * (1.0 + 0.16 * sin(ang * 3.0) + 0.08 * sin(ang * 5.0 + vSeed * 17.0));
    float a = exp(-r * r * 3.2) - 0.04;
    a *= smoothstep(0.0, max(0.15, vSpan * 0.35), above);
    a *= vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
#else
    if (above < 0.0) discard;
    if (vShape > 1.5) {
      // a falling streak of mud: a thin rounded run, its length along the fall (the sprite's height)
      // and its width STREAK_W of that; wet, so a bright line down the side the light comes from
      float hw = STREAK_W * 0.5;
      float y = abs(p.y) - (0.5 - hw);
      float d = y > 0.0 ? length(vec2(p.x, y)) : abs(p.x);
      if (d > hw) discard;
      float sx = p.x / hw;
      float lit = 0.6 + 0.4 * sqrt(max(0.0, 1.0 - sx * sx));
      float gl = pow(max(0.0, 1.0 - abs(sx + 0.35) * 2.5), 3.0);
      gl_FragColor = vec4(vColor * lit + uSunCol * gl * 0.25, vAlpha * smoothstep(hw, hw * 0.6, d));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    if (vShape > 0.5) {
      // a cutting: an irregular chip with a few facets, turned by its own seed, coated in mud: a
      // darker wet rim where the coating is thickest, and a small wet highlight on the facet facing up
      float ang = atan(p.y, p.x) + vSeed * 6.2832;
      float r = length(p) * 2.0 * (1.0 + 0.28 * sin(ang * 3.0 + vSeed * 5.0) + 0.16 * sin(ang * 5.0 + vSeed * 11.0));
      if (r > 1.0) discard;
      float facet = fract(sin(floor((ang + 3.1416) * 0.95) * 12.9898 + vSeed * 78.233) * 43758.5453);
      // the mud coating spreads past the rock as a soft dark skirt, so the chip sits in the mud
      // rather than on top of it; the coating catches the light in broken streaks along the facets
      // facing up, not one spot
      float rim = smoothstep(0.45, 0.85, r);
      float up = smoothstep(0.1, -0.3, p.y + 0.2 * p.x);
      float wetHi = up * step(0.62, facet) * smoothstep(0.75, 0.35, r);
      vec3 col = vColor * (0.85 + 0.25 * facet) * (1.0 - 0.35 * rim) + uSunCol * wetHi * 0.07;
      gl_FragColor = vec4(col, vAlpha * smoothstep(1.0, 0.8, r));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    float r2 = dot(p, p) * 4.0;
    if (r2 > 1.0) discard;
    vec3 n = vec3(p.x * 2.0, -p.y * 2.0, sqrt(1.0 - r2));
    float lit = 0.55 + 0.45 * max(dot(n, uSunView), 0.0);
    float spec = pow(max(dot(reflect(-uSunView, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0);
    gl_FragColor = vec4(vColor * lit + uSunCol * spec * 0.35, vAlpha * smoothstep(1.0, 0.7, r2));
#endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class EffectPool {
  /**
   * @param {number} capacity most particles alive at once
   * @param {'smoke'|'dust'|'mud'} kind
   * @param {object} light uniforms from createEffectLight()
   * @param {{ value: number }} uScale the shared point size scale (ParticleSystem.material.uniforms.uScale)
   */
  constructor(capacity, kind, light, uScale, name) {
    this.capacity = capacity;
    this.kind = kind;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.floor = new Float32Array(capacity);
    this.shape = new Float32Array(capacity);     // mud pool: 0 a round drop, 1 a cutting chip, 2 a falling streak
    this.life = new Float32Array(capacity);
    this.span = new Float32Array(capacity);
    this.size0 = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.alpha0 = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);      // 1/s: how fast the particle takes up the wind
    this.lift = new Float32Array(capacity);      // m/s: rise the particle settles to (warm smoke, vapour)
    this.fade = new Uint8Array(capacity);        // mud: 1 fades out at the end of its life, 0 stays solid (a chip handed on to its next stage)
    this.cursor = 0;                             // the slot the last emit took
    this.live = 0;
    this.emitted = 0;                            // every particle ever emitted, for the checks
    this.refused = 0;                            // particles refused because every slot was alive
    // free slots, a stack: emit takes the top one, update and clear give slots back as they die
    this.free = new Int32Array(capacity);
    for (let i = 0; i < capacity; i++) this.free[i] = capacity - 1 - i;
    this.nFree = capacity;
    this.order = new Int32Array(capacity);       // the slots of the last `capacity` emits, oldest overwritten: order[emitted % capacity]
    this.onLand = null;                          // (x, y, z) when a mud drop reaches its floor
    this.wind = new THREE.Vector3();             // m/s, set by the controller each frame

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geom.setAttribute('aFloor', new THREE.BufferAttribute(this.floor, 1));
    geom.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 1));
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha', 'aFloor', 'aShape']) geom.attributes[k].setUsage(THREE.DynamicDrawUsage);
    const def = SHADER_DEFS[kind];
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      defines: { MUD_KIND: def.mud, SMOKE_KIND: def.smoke, STREAK_W: STREAK_W.toFixed(3) },
      uniforms: { uScale, ...light },
      vertexShader: vertexShader.replace('G_VALUE', def.g.toFixed(3)),
      fragmentShader,
    });
    this.points = new THREE.Points(geom, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = kind === 'mud' ? 4 : 6;
    this.points.name = name;
    this.points.visible = false;
  }

  /**
   * Emit one particle. `color` is a THREE.Color (linear). Returns the slot, or -1 when every slot holds
   * a live particle: emit never writes over a live one, it skips to the next free slot, and when there
   * is none it refuses the new particle and counts the refusal.
   */
  emit(x, y, z, vx, vy, vz, { life = 2, size = 1, grow = 1, alpha = 0.4, color, gravity = 0, drag = 0, lift = 0, floor = 0, shape = 0, fade = 1 }) {
    // free slots are kept on a stack, so taking one costs the same however full the pool is, and a
    // live slot is never taken: with none free the particle is refused and counted
    if (!(life > 0)) return -1;
    if (this.nFree === 0) { this.refused++; return -1; }
    const i = this.free[--this.nFree];
    this.cursor = i;
    this.live++;
    this.order[this.emitted % this.capacity] = i;
    const j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = color.r; this.col[j + 1] = color.g; this.col[j + 2] = color.b;
    this.life[i] = life; this.span[i] = life;
    this.size0[i] = size; this.grow[i] = grow; this.alpha0[i] = alpha; this.gravity[i] = gravity;
    this.drag[i] = drag; this.lift[i] = lift; this.floor[i] = floor; this.shape[i] = shape; this.fade[i] = fade;
    this.size[i] = size; this.alpha[i] = 0;
    this.emitted++;
    return i;
  }

  update(dt) {
    let live = 0;
    const W = this.wind;
    const mud = this.kind === 'mud';
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.life[i] = 0; this.alpha[i] = 0; this.free[this.nFree++] = i; continue; }
      const j = i * 3;
      const k = 1 - this.life[i] / this.span[i];        // 0 -> 1 over the lifetime
      const d = Math.min(1, this.drag[i] * dt);
      if (d > 0) {
        this.vel[j] += (W.x - this.vel[j]) * d;
        this.vel[j + 2] += (W.z - this.vel[j + 2]) * d;
        this.vel[j + 1] += (this.lift[i] - this.vel[j + 1]) * d * 0.6;
      }
      this.vel[j + 1] -= this.gravity[i] * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < this.floor[i]) {
        if (mud) {
          if (this.onLand) this.onLand(this.pos[j], this.floor[i], this.pos[j + 2]);
          this.life[i] = 0; this.alpha[i] = 0;
          this.free[this.nFree++] = i;
          continue;
        }
        this.pos[j + 1] = this.floor[i];
        if (this.vel[j + 1] < 0) this.vel[j + 1] = 0;
      }
      live++;
      this.size[i] = this.size0[i] * (1 + this.grow[i] * k);
      if (mud) this.alpha[i] = this.fade[i] ? this.alpha0[i] * Math.min(1, (1 - k) * 6) : this.alpha0[i];
      else if (this.kind === 'smoke') {
        // exhaust is densest at the outlet: full strength almost at once, then thinning as the puff
        // spreads (opacity falls with the area it covers) and mixes away toward the end of its life
        const spread = 1 + this.grow[i] * k;
        this.alpha[i] = this.alpha0[i] * Math.min(1, k * 40) * (1 - k) / (spread * Math.sqrt(spread)) * 2.2;
      } else this.alpha[i] = this.alpha0[i] * Math.min(1, k * 7) * (1 - k) * (1 - k * 0.5);
    }
    this.live = live;
    this.points.visible = live > 0;
    if (live > 0 || this.dirty) {
      const a = this.points.geometry.attributes;
      a.position.needsUpdate = true;
      a.aSize.needsUpdate = true;
      a.aAlpha.needsUpdate = true;
      a.aColor.needsUpdate = true;
      a.aFloor.needsUpdate = true;
      a.aShape.needsUpdate = true;
    }
    this.dirty = live > 0;
  }

  /** Remove every particle at once (effects switched off). */
  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
    for (let i = 0; i < this.capacity; i++) this.free[i] = this.capacity - 1 - i;
    this.nFree = this.capacity;
    this.live = 0;
    this.points.visible = false;
    this.dirty = true;
  }
}
