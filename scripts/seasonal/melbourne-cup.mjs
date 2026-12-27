// Melbourne Cup: the horses really gallop, stay in their paddock, and settle afterwards.
import { insidePad, nearRoad } from '../../src/site/terrain.js';

export default function ({ makeSite, check }) {
  const s = makeSite({ search: '?egg=melbourne-cup', hour: 8 });
  const herd = s.rig.wildlife.herds.find((h) => h.kind === 'horse');
  let top = 0, out = 0, races = 0, was = false, zMax = -Infinity, zMin = Infinity;
  s.run(200, () => {
    const on = s.rig.seasonal.state.active;
    if (was && !on) races++;
    was = on;
    for (const a of herd.animals) {
      top = Math.max(top, a.speed);
      if (a.speed > 8) { zMax = Math.max(zMax, a.z); zMin = Math.min(zMin, a.z); }
      if (insidePad(a.x, a.z, 8) || nearRoad(a.x, a.z, 3)) out++;
    }
  });
  check('horses gallop along the fence', top > 9 && zMax - zMin > 40, `top speed ${top.toFixed(1)} m/s over ${(zMax - zMin).toFixed(0)} m, ${races} races in 200 s`);
  check('horses keep 8 m off the pad and clear of the road', out === 0, `${out} samples out of bounds`);
  s.rig.site.enabled = true;
  while (!s.rig.seasonal.state.active) s.run(1);
  s.run(4);
  s.rig.animator.setMode('live');
  s.run(12);
  const fastest = Math.max(...herd.animals.map((a) => a.speed));
  check('a race cut short by Live mode ends in a normal paddock', !herd.held && herd.animals.every((a) => !a.topSpeed) && fastest <= 6.5, `fastest horse ${fastest.toFixed(1)} m/s, 12 s later`);
}
