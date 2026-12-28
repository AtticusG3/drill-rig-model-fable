// Easter: the bilby is out at dusk only, keeps off the pad and road, and is never left half way.
import { insidePad, nearRoad, terrainHeight } from '../../src/site/terrain.js';

export default function ({ makeSite, check, eggGroups }) {
  for (const [hour, want] of [[8, false], [13, false], [18, true], [22, false]]) {
    const s = makeSite({ search: '?egg=easter', hour });
    s.rig.dayNight.state.auto = false;
    let shown = 0, out = 0;
    s.run(60, () => {
      if (!s.rig.seasonal.state.active) return;
      shown++;
      const p = eggGroups(s.rig)[0].children[1].position;
      if (insidePad(p.x, p.z, 3) || nearRoad(p.x, p.z, 3)) out++;
    });
    check(`bilby at ${hour}:00: ${want ? 'yes' : 'none'}`, (want ? shown > 0 : shown === 0) && out === 0, `${shown} frames, ${out} too close to the pad or road`);
  }
  const s = makeSite({ search: '?egg=easter', hour: 18 });
  s.run(20);
  s.rig.dayNight.setTime(23);
  s.run(30);
  check('goes home when dusk is over', !s.rig.seasonal.state.active);

  const still = makeSite({ search: '?egg=easter', hour: 12, reduced: true });
  still.rig.dayNight.state.auto = false;
  const out = [12, 17.3, 17.4, 19.6, 19.8].filter((h) => { still.rig.dayNight.setTime(h); still.run(0.1); return still.rig.seasonal.state.active; });
  const [burrow, bilby] = eggGroups(still.rig)[0].children.map((o) => o.position);
  const gap = Math.hypot(bilby.x - burrow.x, bilby.z - burrow.z);
  const lift = bilby.y + 0.02 - terrainHeight(bilby.x, bilby.z);
  check('reduced motion: the bilby sits on the ground beside its burrow, at dusk only', out.join() === '17.4,19.6' && gap > 1 && gap < 2 && Math.abs(lift) < 0.001 && !insidePad(bilby.x, bilby.z, 3) && !nearRoad(bilby.x, bilby.z, 3), `out at ${out.join(', ')}, ${gap.toFixed(2)} m from the burrow, ${(lift * 1000).toFixed(1)} mm off the ground`);
}
