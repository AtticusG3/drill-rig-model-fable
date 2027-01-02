// Simulated rig telemetry source: runs the model's own procedures headless through the mode controller
// and reports what a rig's sensors would report. Bit depth, hole depth, flow and standpipe pressure are
// the simulator's own values. Used by the WebSocket simulator (telemetry-sim.mjs) and by the checks.
import { ModeController } from '../../src/sim/controller.js';
import { LAYOUT as L } from '../../src/layout.js';

const MODE_OF = { drilling: 'drilling', trip: 'hoisting', tripIn: 'tripIn' };
// cycle: drill until the setback is empty, trip out until it is full, trip in back to bottom, repeat
const NEXT = { drilling: 'trip', trip: 'tripIn', tripIn: 'drilling' };

export const DEFAULT_EPOCH_MS = 1.7e12;

export class RigFeed {
  /** program: 'drilling' | 'trip' | 'cycle' (drilling, trip out, trip in, repeat) */
  constructor({ program = 'cycle', blockWeight = 250, noise = true, seed = 7, epochMs = DEFAULT_EPOCH_MS, clock = null } = {}) {
    this.mode = program;
    this.blockWeight = blockWeight;
    this.noise = noise;
    this.rig = new ModeController();
    this.state = this.rig.state;
    this.current = program === 'trip' ? 'trip' : 'drilling';
    this.time = 0;
    this.seed = seed;
    this.epochMs = epochMs;
    this.clock = clock;
    this.startProgram();
  }

  get seq() {
    return this.rig.seq;
  }

  rnd() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296 - 0.5;
  }

  startProgram() {
    this.rig.setMode(MODE_OF[this.current]);
  }

  step(dt) {
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(left, 1 / 30);
      left -= h;
      if (!this.rig.busy) {
        if (this.mode === 'cycle') this.current = NEXT[this.current];
        this.startProgram();
      }
      this.rig.update(h);
      this.time += h;
    }
  }

  get onBottom() {
    const s = this.state;
    return s.connected && s.slips < 0.01 && s.activity === 'drilling' && s.q > L.hoistMin + 1e-3;
  }

  /** One telemetry message in SI units. */
  sample() {
    const s = this.state;
    const n = (amp) => (this.noise ? this.rnd() * 2 * amp : 0);
    const onBottom = this.onBottom;
    const wob = onBottom ? 110 + n(8) : 0;
    const onHook = (s.connected || s.stringInElevator) ? 1 - s.slips : 0;
    const stringWeight = s.stringLength * 0.25;                         // kN, buoyed
    const handled = (s.stand && s.stand.latched ? 9 : 0) + (s.single && s.single.latched ? 3 : 0);
    const ts = this.clock ? this.clock(this.time) : this.epochMs + Math.round(this.time * 1000);
    return {
      ts,
      blockHeight: +(s.q - L.rotaryTopY + n(0.004)).toFixed(3),
      rpm: +(s.rpm > 0.5 ? s.rpm + n(0.6) : 0).toFixed(1),
      slips: s.slips > 0.5,
      hookload: +(this.blockWeight + onHook * (stringWeight - wob) + handled + n(4)).toFixed(1),
      wob: +wob.toFixed(1),
      torque: +(s.rpm > 1 ? 6 + s.rpm * 0.02 + (onBottom ? 9 : 0) + n(0.6) : 0).toFixed(2),
      spp: +(s.spp + (s.spp > 100 ? n(120) : 0)).toFixed(0),
      flow: +(s.flow + (s.flow > 50 ? n(15) : 0)).toFixed(0),
      bitDepth: +s.bitDepth.toFixed(3),
      holeDepth: +s.holeDepth.toFixed(3),
      rop: +(onBottom ? 28 + n(3) : 0).toFixed(1),
    };
  }
}

/** Convert an SI message to oilfield units, tagged with unitSystem. */
export function toImperial(m) {
  return {
    ...m,
    unitSystem: 'imperial',
    blockHeight: +(m.blockHeight / 0.3048).toFixed(2),
    hookload: +(m.hookload / 4.4482216).toFixed(1),
    wob: +(m.wob / 4.4482216).toFixed(1),
    torque: +(m.torque / 1.3558179).toFixed(2),
    spp: +(m.spp / 6.894757).toFixed(0),
    flow: +(m.flow / 3.785412).toFixed(0),
    bitDepth: +(m.bitDepth / 0.3048).toFixed(1),
    holeDepth: +(m.holeDepth / 0.3048).toFixed(1),
    rop: +(m.rop / 0.3048).toFixed(1),
  };
}
