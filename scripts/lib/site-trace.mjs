// Hash of what the trucks and animals do on every tick of one scripted session. scripts/seasonal-check.mjs
// compares it with a recorded value, so an egg cannot change how an ordinary day runs without anyone noticing.
import crypto from 'node:crypto';

const DT = 1 / 30;
const r = (v) => Math.round(v * 1e4) / 1e4;
const SCRIPT = [['drilling', 120], ['hoisting', 60, 'water'], ['idle', 90, 'fuel'], ['siteoff', 20], ['siteon', 200, 'water'], ['drilling', 200, 'fuel']];

export function siteTrace(rig) {
  const hash = crypto.createHash('sha256');
  let ticks = 0;
  for (const [what, seconds, truck] of SCRIPT) {
    if (what === 'siteoff') rig.site.enabled = false;
    else if (what === 'siteon') rig.site.enabled = true;
    else rig.animator.setMode(what);
    if (truck) rig.traffic.call(truck, rig.site.time);
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      rig.step(DT);
      const t = rig.traffic.state;
      const a = t.active;
      hash.update(JSON.stringify([
        a ? [a.truck.name, r(a.s), r(a.v), r(a.hold), a.stopIdx, r(a.heading)] : null, r(t.nextAt), t.nextKind, t.status, t.trips,
        rig.wildlife.herds.map((h) => [r(h.moveTimer), h.animals.map((x) => [r(x.x), r(x.z), r(x.speed), r(x.heading), r(x.phase), x.state])]),
      ]));
      ticks++;
    }
  }
  return { hash: hash.digest('hex'), ticks, trips: rig.traffic.state.trips };
}
