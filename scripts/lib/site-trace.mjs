// Hash of what the trucks and animals do on every tick of one scripted session. scripts/seasonal-check.mjs
// compares it with a recorded value, so an egg cannot change how an ordinary day runs without anyone noticing.
// It also compares `trucks` and `animals`, the two halves by themselves, with each egg on and off.
import crypto from 'node:crypto';

const DT = 1 / 30;
const r = (v) => Math.round(v * 1e4) / 1e4;
const SCRIPT = [['drilling', 120], ['hoisting', 60, 'water'], ['idle', 90, 'fuel'], ['siteoff', 20], ['siteon', 200, 'water'], ['drilling', 200, 'fuel']];

export function siteTrace(rig) {
  const [hash, trucks, animals] = [0, 1, 2].map(() => crypto.createHash('sha256'));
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
      const road = [a ? [a.truck.name, r(a.s), r(a.v), r(a.hold), a.stopIdx, r(a.heading)] : null, r(t.nextAt), t.nextKind, t.status, t.trips];
      const paddock = rig.wildlife.herds.map((h) => [r(h.moveTimer), h.animals.map((x) => [r(x.x), r(x.z), r(x.speed), r(x.heading), r(x.phase), x.state])]);
      hash.update(JSON.stringify([...road, paddock]));
      // where the truck is drawn too, in case something moves the model and not the route
      const p = a && a.truck.group.position;
      trucks.update(JSON.stringify([...road, p && [r(p.x), r(p.y), r(p.z)], a && a.truck.group.visible]));
      animals.update(JSON.stringify(paddock));
      ticks++;
    }
  }
  return { hash: hash.digest('hex'), trucks: trucks.digest('hex'), animals: animals.digest('hex'), ticks, trips: rig.traffic.state.trips };
}
