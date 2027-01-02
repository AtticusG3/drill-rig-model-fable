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
  orbitClear: 1,         // least height of that point above the ground
  orbitNear: 2,          // least distance to it, the orbit controls' own minimum
  orbitFloor: 0.5,       // least height of the orbiting camera above the ground
  liftRate: 4,           // climb when leaving with the ground too close ahead, m/s
  orbitReach: 900,       // furthest the camera may be from the well, inside the 1000 m sky
  orbitTarget: 930,      // furthest the orbit point may be: orbitReach and orbitAhead, so leaving never moves it
  tapStep: 3,            // metres moved by one press of a button from a screen reader
};

const CHAR_KEYS = {
  KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
  KeyE: 'up', KeyQ: 'down',
};
const ARROW_KEYS = {
  ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
};
const KEYS = { ...CHAR_KEYS, ...ARROW_KEYS };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** True where a key press belongs to a form control, not the camera. */
export function isTyping(target, code = '') {
  if (!target) return false;
  if (target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName || '')) return true;
  if (target.tagName !== 'INPUT' || target.type === 'checkbox') return false;
  return target.type === 'range' ? code.startsWith('Arrow') : true;      // a slider uses the arrows only
}

/** Keep the orbiting camera above the ground and inside the sky. Call after the orbit controls update. */
export function keepOrbitInside(camera, controls, groundAt) {
  const p = camera.position;
  const far = p.length();
  const out = far > FLY.orbitReach;
  if (out) p.multiplyScalar(FLY.orbitReach / far);
  const low = p.y < groundAt(p.x, p.z) + FLY.orbitFloor;
  if (low) raiseOrbit(p, controls.target, groundAt);
  if (out || low) camera.lookAt(controls.target);
}

/** Swing a low camera up round its orbit point, at the same distance, until it just clears the ground. */
function raiseOrbit(p, target, groundAt) {
  const dx = p.x - target.x, dy = p.y - target.y, dz = p.z - target.z;
  const flat = Math.hypot(dx, dz), r = Math.hypot(flat, dy);
  const spare = (a) => target.y + Math.sin(a) * r
    - groundAt(target.x + (dx / flat) * Math.cos(a) * r, target.z + (dz / flat) * Math.cos(a) * r) - FLY.orbitFloor;
  if (flat > 1e-6) {
    let under = Math.atan2(dy, flat), clear = under;
    while (clear < 1.5 && spare(clear) < 0) { under = clear; clear += 0.02; }
    if (spare(clear) >= 0) {
      for (let i = 0; i < 24; i++) { const mid = (under + clear) / 2; if (spare(mid) < 0) under = mid; else clear = mid; }
      const c = (Math.cos(clear) * r) / flat;
      p.set(target.x + dx * c, target.y + Math.sin(clear) * r, target.z + dz * c);
      return;
    }
  }
  p.y = groundAt(p.x, p.z) + FLY.orbitFloor;      // the orbit point is too deep to swing clear of the ground
}

/** One frame of whichever camera is in charge. */
export function cameraFrame(fly, dt) {
  fly.update(dt);
  if (fly.active) return;
  fly.controls.update();
  keepOrbitInside(fly.camera, fly.controls, fly.groundAt);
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
    this.shortcutsEnabled = true;
    this.invertX = false;      // mouse only: drag right to turn right
    this.invertY = false;      // mouse only: drag down to look down
    this.range = FLY.range;
    this.ceiling = FLY.ceiling;
    this.floor = FLY.eye;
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
    this.settleOrbit();
    // an orbit view can start outside the limits: it may come in from there, but go no further out
    const p = this.camera.position;
    this.range = Math.max(FLY.range, Math.hypot(p.x, p.z));
    this.ceiling = Math.max(FLY.ceiling, p.y);
    this.floor = Math.min(FLY.eye, p.y - this.groundAt(p.x, p.z));
    this.active = true;
    this.controls.enabled = false;
    this.controls.state = -1;      // end any orbit drag, or it would carry on from its old start point after flying
    this.onChange(true);
  }

  /** Use up any orbit drag that is still coasting, so it does not carry on after flying. */
  settleOrbit() {
    const c = this.controls;
    if (!c.update) return;
    const at = this.camera.position.clone(), q = this.camera.quaternion.clone(), target = c.target.clone();
    const damping = c.enableDamping;
    c.enableDamping = false;
    c.update();
    c.enableDamping = damping;
    this.camera.position.copy(at);
    this.camera.quaternion.copy(q);
    c.target.copy(target);
  }

  /** The nearest view orbiting can take over from: not above the horizon, and with room for the orbit point
   *  above the ground at the least orbit distance. On a steep bank the camera must also climb by `lift`. */
  rest() {
    const p = this.camera.position, v = this._v;
    const lacking = (pitch) => {
      this.direction(v, pitch).multiplyScalar(FLY.orbitNear);
      return this.groundAt(p.x + v.x, p.z + v.z) + FLY.orbitClear - p.y - v.y;
    };
    let pitch = Math.min(this.pitch, FLY.orbitPitch);
    while (pitch < FLY.orbitPitch && lacking(pitch) > 1e-4) pitch = Math.min(FLY.orbitPitch, pitch + 0.01);
    return { pitch, lift: Math.max(0, lacking(pitch)) };
  }

  /** Back to orbiting. The view first turns, and climbs if it must, to one orbiting can hold, so nothing jumps. */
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
    // the new orbit point is ahead on the line of sight, short of the ground
    const p = this.camera.position;
    let ahead = FLY.orbitNear;
    for (let d = ahead; d <= FLY.orbitAhead; d += 0.25) {
      const x = p.x + this._v.x * d, z = p.z + this._v.z * d;
      if (p.y + this._v.y * d < this.groundAt(x, z) + FLY.orbitClear) break;
      ahead = d;
    }
    this.controls.target.copy(p).addScaledVector(this._v, ahead);
    this.release();
    this.active = false;
    this.leaving = false;
    this.controls.enabled = true;
    this.onChange(false);
  }

  release() {
    this.held.clear();
    this.fast = false;
  }

  setShortcutsEnabled(on) {
    this.shortcutsEnabled = Boolean(on);
    if (!this.shortcutsEnabled) this.release();
  }

  hold(move, on) {
    if (!on) this.held.delete(move);
    else if (!this.leaving) this.held.add(move);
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

  /** Turn by a pointer drag. The invert settings are for a mouse: a finger always drags the scene. */
  drag(dx, dy, pointerType) {
    const mouse = pointerType === 'mouse';
    this.turn(mouse && this.invertX ? -dx : dx, mouse && this.invertY ? -dy : dy);
  }

  /** Move straight along the line of sight, metres. */
  nudge(metres) {
    if (!this.active || this.leaving) return;
    this.camera.position.addScaledVector(this.direction(this._v), metres);
    this.keepInside();
  }

  /** Move one short step, for a button pressed by a screen reader, which cannot hold it. */
  step(move) {
    if (!this.active || this.leaving) return;
    const p = this.camera.position;
    if (move === 'up' || move === 'down') p.y += move === 'up' ? FLY.tapStep : -FLY.tapStep;
    else p.addScaledVector(this.direction(this._v), move === 'back' ? -FLY.tapStep : FLY.tapStep);
    this.keepInside();
  }

  keepInside() {
    const p = this.camera.position;
    const r = Math.hypot(p.x, p.z);
    if (r > this.range) { p.x *= this.range / r; p.z *= this.range / r; }
    p.y = clamp(p.y, this.groundAt(p.x, p.z) + this.floor, this.ceiling);
    if (p.length() > FLY.orbitReach) {      // far out and climbing: stay where orbiting may take over
      const k = Math.sqrt(Math.max(0, FLY.orbitReach ** 2 - p.y ** 2)) / Math.hypot(p.x, p.z);
      p.x *= k;
      p.z *= k;
    }
    // coming in from outside the limits, they close up behind the camera
    this.floor = Math.min(FLY.eye, Math.max(this.floor, p.y - this.groundAt(p.x, p.z)));
    this.range = Math.max(FLY.range, Math.min(this.range, r));
    this.ceiling = Math.max(FLY.ceiling, Math.min(this.ceiling, p.y));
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
    let ready = false;
    if (this.leaving) {
      const rest = this.rest(), turn = FLY.levelRate * step;
      ready = Math.abs(rest.pitch - this.pitch) <= turn && rest.lift <= FLY.liftRate * step;
      this.pitch += clamp(rest.pitch - this.pitch, -turn, turn);
      this.camera.position.y += Math.min(rest.lift, FLY.liftRate * step);
    }
    this.camera.quaternion.setFromEuler(this._e.set(this.pitch, this.yaw, 0, 'YXZ'));
    if (ready) this.finish();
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
      if (pointers.size === 1) this.drag(dx, dy, e.pointerType);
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
    dom.addEventListener('lostpointercapture', drop);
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
      const move = ARROW_KEYS[e.code] || (this.shortcutsEnabled ? CHAR_KEYS[e.code] : undefined);
      if (!move) return;
      e.preventDefault();
      this.enter();
      this.hold(move, true);
    });
    win.addEventListener('keyup', (e) => {
      this.fast = e.shiftKey;
      if (KEYS[e.code]) this.hold(KEYS[e.code], false);
    });
    // a key or finger let go while another window has the focus never tells this one
    win.addEventListener('blur', () => { this.release(); pointers.clear(); });
  }
}
