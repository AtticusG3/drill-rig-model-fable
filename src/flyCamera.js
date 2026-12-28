import * as THREE from 'three';

/** Fly camera settings. Metres, seconds and radians. All are judged by feel, not sourced. */
export const FLY = {
  speed: 14,             // cruising speed
  fast: 4,               // times faster with Shift held
  ease: 7,               // how quickly the speed builds and dies away, per second
  eye: 1.7,              // least height above the ground: a standing person's eye level
  ceiling: 260,          // greatest height above the pad
  range: 700,            // furthest from the well, level distance
  maxPitch: Math.PI / 2 - 0.001,   // straight up and straight down, short of flipping over
  look: 0.0032,          // turn per pixel dragged
  wheelStep: 0.035,      // metres moved per unit of wheel travel
  pinchStep: 0.12,       // metres moved per pixel the fingers spread
  levelRate: 2.4,        // turn rate back to level when leaving, per second
  orbitPitch: -0.012,    // orbit controls cannot look above this
  orbitAhead: 30,        // distance to the new orbit point when leaving
};

const KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyE: 'up', KeyQ: 'down',
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** True where a key press belongs to a form control, not the camera. */
export function isTyping(target, code = '') {
  if (!target) return false;
  if (target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName || '')) return true;
  if (target.tagName !== 'INPUT' || target.type === 'checkbox') return false;
  return target.type === 'range' ? code.startsWith('Arrow') : true;      // a slider uses the arrows only
}

/**
 * Free camera: look any way, straight up included, and move along the line of sight.
 * It takes over from the orbit controls while active. No rig state is read or written.
 * @param {(x: number, z: number) => number} groundAt  ground height, m
 */
export class FlyCamera {
  constructor(camera, controls, groundAt) {
    this.camera = camera;
    this.controls = controls;
    this.groundAt = groundAt;
    this.active = false;
    this.leaving = false;
    this.yaw = 0;
    this.pitch = 0;
    this.held = new Set();
    this.fast = false;
    this.velocity = new THREE.Vector3();
    this.onChange = () => {};
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._v = new THREE.Vector3();
  }

  enter() {
    this.leaving = false;
    if (this.active) return;
    this._e.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = this._e.y;
    this.pitch = clamp(this._e.x, -FLY.maxPitch, FLY.maxPitch);
    this.velocity.set(0, 0, 0);
    this.active = true;
    this.controls.enabled = false;
    this.onChange(true);
  }

  /** Back to orbiting. The view levels off first if it is above the horizon, so nothing jumps. */
  leave() {
    if (!this.active) return;
    this.release();
    this.velocity.set(0, 0, 0);
    this.leaving = true;
  }

  /** Stop at once, for a camera preset that is about to take over. */
  cancel() {
    if (!this.active) return;
    this.release();
    this.finish();
  }

  finish() {
    this.direction(this._v, Math.min(this.pitch, FLY.orbitPitch));
    this.controls.target.copy(this.camera.position).addScaledVector(this._v, FLY.orbitAhead);
    this.active = false;
    this.leaving = false;
    this.controls.enabled = true;
    this.onChange(false);
  }

  release() {
    this.held.clear();
    this.fast = false;
  }

  hold(move, on) {
    if (on) this.held.add(move);
    else this.held.delete(move);
  }

  direction(out, pitch = this.pitch) {
    const c = Math.cos(pitch);
    return out.set(-Math.sin(this.yaw) * c, Math.sin(pitch), -Math.cos(this.yaw) * c);
  }

  /** Turn by a drag in pixels: the scene follows the pointer, as it does when orbiting. */
  turn(dx, dy) {
    if (!this.active || this.leaving) return;
    this.yaw += dx * FLY.look;
    this.pitch = clamp(this.pitch + dy * FLY.look, -FLY.maxPitch, FLY.maxPitch);
  }

  /** Move straight along the line of sight, metres. */
  nudge(metres) {
    if (!this.active || this.leaving) return;
    this.camera.position.addScaledVector(this.direction(this._v), metres);
    this.keepInside();
  }

  keepInside() {
    const p = this.camera.position;
    const r = Math.hypot(p.x, p.z);
    if (r > FLY.range) { p.x *= FLY.range / r; p.z *= FLY.range / r; }
    p.y = clamp(p.y, this.groundAt(p.x, p.z) + FLY.eye, FLY.ceiling);
  }

  update(dt) {
    if (!this.active) return;
    const step = Math.min(dt, 0.1);      // a stalled frame must not throw the camera across the site
    const h = this.held;
    const axis = (a, b) => (h.has(a) ? 1 : 0) - (h.has(b) ? 1 : 0);
    const want = this.direction(this._v).multiplyScalar(axis('forward', 'back'));
    const side = axis('right', 'left');
    want.x += Math.cos(this.yaw) * side;
    want.z -= Math.sin(this.yaw) * side;
    want.y += axis('up', 'down');
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(FLY.speed * (this.fast ? FLY.fast : 1));
    this.velocity.lerp(want, 1 - Math.exp(-FLY.ease * step));
    if (want.lengthSq() === 0 && this.velocity.lengthSq() < 1e-4) this.velocity.set(0, 0, 0);
    this.camera.position.addScaledVector(this.velocity, step);
    this.keepInside();
    if (this.leaving) this.pitch = Math.max(Math.min(this.pitch, FLY.orbitPitch), this.pitch - FLY.levelRate * step);
    this.camera.quaternion.setFromEuler(this._e.set(this.pitch, this.yaw, 0, 'YXZ'));
    if (this.leaving && this.pitch <= FLY.orbitPitch) this.finish();
  }

  /** Mouse, touch, wheel and keyboard. A movement key starts flying from the orbit view. */
  listen(dom, win = window) {
    const pointers = new Map();
    let spread = 0;
    const gap = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    // pointers are followed while orbiting too, so a drag carries on as a look when flying starts
    dom.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.active) dom.setPointerCapture?.(e.pointerId);
      if (pointers.size === 2) spread = gap();
    });
    dom.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 1) this.turn(dx, dy);
      else if (pointers.size === 2) {
        const now = gap();
        this.nudge((now - spread) * FLY.pinchStep);
        spread = now;
      }
    });
    const drop = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 2) spread = gap();
    };
    dom.addEventListener('pointerup', drop);
    dom.addEventListener('pointercancel', drop);
    dom.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    dom.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;    // some browsers report lines, not pixels
      this.nudge(-clamp(px, -200, 200) * FLY.wheelStep);
    }, { passive: false });

    win.addEventListener('keydown', (e) => {
      this.fast = e.shiftKey;
      if (isTyping(e.target, e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Escape') { this.leave(); return; }
      const move = KEYS[e.code];
      if (!move) return;
      e.preventDefault();
      this.enter();
      this.hold(move, true);
    });
    win.addEventListener('keyup', (e) => {
      this.fast = e.shiftKey;
      if (KEYS[e.code]) this.hold(KEYS[e.code], false);
    });
    // a key let go while another window has the focus never sends its keyup
    win.addEventListener('blur', () => this.release());
  }
}
