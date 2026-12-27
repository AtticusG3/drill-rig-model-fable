// Easter: the bilby is out at dusk only, keeps off the pad and road, and is never left half way.
import { insidePad, nearRoad } from '../../src/site/terrain.js';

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
}
