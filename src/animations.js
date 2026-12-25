import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { ModeController, MODES } from './sim/controller.js';

export { MODES };

const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Drives the scene objects from the rig simulation every frame. The rig state, the step sequencer
 * and the mode rules live in the shared mode controller (src/sim/controller.js), which the checks run
 * headless. Mode changes requested while an operation runs are deferred to the next safe point
 * (string made up, or string in the slips with an empty elevator), never mid-lift.
 *
 * State the panel reads (all on `animator.state`): activity, timeFactor (factor of the running step
 * before the sim speed setting) and timeBasis ('real', 'speed' or 'time'), bitDepth, holeDepth, flow (L/min), spp (kPa), tripTankVolume, pillTankVolume (m3),
 * tripTankLinedUp, and halt. A refused mode leaves its reason in `animator.refusal`.
 */
export class RigAnimator extends ModeController {
  constructor(rig) {
    super();
    this.rig = rig;
    this.simSpeed = 1;
    this.paused = false;
    this.lastQ = this.state.q;
    this.applyView(0);
  }

  get operation() {
    if (this.seq.active) return this.seq.label;
    if (this.mode === 'live' && this.live) return this.live.activity;
    return this.mode === 'idle' ? 'Manual control' : 'Stopped';
  }

  setRPM(v) {
    this.state.rpmSet = THREE.MathUtils.clamp(v, 0, 200);
  }

  toggleRotation() {
    const s = this.state;
    if (this.mode === 'live') {
      this.status('Rotation follows the live feed in Live telemetry mode.', 'warn');
      return false;
    }
    if (this.seq.active) {
      this.status('Rotation is controlled by the running operation.', 'warn');
      return false;
    }
    if (!s.manualRotation) {
      if (!s.connected) {
        this.status('Top drive is broken out from the string: make up (Drilling mode) before rotating.', 'warn');
        return false;
      }
      if (s.slips > 0) {
        this.status('Cannot rotate: the string is in the slips.', 'warn');
        return false;
      }
      if (s.rpmSet <= 0) s.rpmSet = 60;
    }
    s.manualRotation = !s.manualRotation;
    this.status(s.manualRotation ? `Rotating the string off bottom at ${Math.round(s.rpmSet)} RPM.` : 'Rotation stopping.');
    return true;
  }

  startTransfer() {
    const s = this.state;
    if (!this.seq.active && s.manualRotation && s.rpm > 0.5) {
      this.status('Cannot start building stands while the string is rotating. Stop rotation first.', 'warn');
      return false;
    }
    if (this.seq.active && this.mode === 'pipe') {
      this.status('Stand building is already running.', 'warn');
      return false;
    }
    return this.setMode('pipe');
  }

  reset() {
    const rpmSet = this.state.rpmSet;
    super.reset();
    this.state.rpmSet = rpmSet;
    this.applyView(0);
    this.status('Reset: string made up, off bottom, setback and pipe rack restocked.');
  }

  /* -------------------------- per frame -------------------------- */
  update(rawDt) {
    if (this.mode === 'live' && this.live && !this.seq.active) {
      // live feed runs in real time, independent of the sim-speed slider
      const dtl = this.paused ? 0 : Math.min(rawDt, 1);
      super.update(dtl, performance.now());
      this.applyView(dtl);
      return;
    }
    const dt = this.paused ? 0 : Math.min(rawDt, 0.1) * this.simSpeed;
    super.update(dt);
    this.applyView(dt);
  }

  /** Push the simulation state into the scene objects. */
  applyView(dt) {
    const r = this.rig;
    const s = this.state;
    let bore = null;
    if (s.stand && (s.stand.latched || (s.elevator > 0.5 && s.stand.attach === 'none' && s.stand.axis.y < -0.999))) bore = s.stand.axis;
    else if (s.single && (s.single.latched || (s.elevator > 0.5 && s.single.attach === 'none' && s.single.axis.y < -0.999))) bore = s.single.axis;
    else if (s.build && s.build.latched) bore = s.build.axis;
    else if (s.stringInElevator || (s.elevator > 0.5 && s.connected)) bore = DOWN;
    r.hoist.update(s.q, s.quillAngle, s.linkTilt, s.elevator, bore);
    const dq = s.q - this.lastQ;
    if (dq !== 0) {
      r.mud.updateHose();
      // 10 lines strung: the drum spools 10x block travel; scaled down 4x so it reads at 60 fps
      r.drawworks.spin((-dq * 10) / r.drawworks.drumRadius / 4);
      this.lastQ = s.q;
    }
    r.string.update(s.stringTopY, s.stringSpin);
    r.floor.update(s);
    r.pipe.update(s);
    r.mud.setCirculating(s.pumpsOn);
    if (s.pumpsOn && dt > 0) {
      r.mud.updateFlow(dt);
      r.mud.updatePumps(dt, 1.1 * Math.min(1, s.flow / LAYOUT.drillingFlow));
    }
  }
}
