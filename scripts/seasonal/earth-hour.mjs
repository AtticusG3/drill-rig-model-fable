// Earth Hour: office windows only, 20:30 to 21:30. Work and safety lighting must not change.
import { MATERIALS } from '../../src/materials.js';

export default function ({ makeSite, check, eggGroups }) {
  const lighting = (s) => JSON.stringify([
    ...[...s.rig.dayNight.spots, ...s.rig.dayNight.points].map((l) => [l.visible, l.intensity]),
    ...['lightFixture', 'glassDark'].map((k) => [MATERIALS[k].emissiveIntensity, MATERIALS[k].opacity, MATERIALS[k].color.getHex()]),
  ]);
  for (const [hour, want] of [[12, false], [20.4, false], [20.6, true], [21.4, true], [21.6, false]]) {
    const run = (search) => { const s = makeSite({ search, hour }); s.rig.dayNight.state.auto = false; s.run(1); return s; };
    const on = run('?egg=earth-hour');
    const lit = lighting(on);
    const panes = eggGroups(on.rig)[0].children.find((o) => o.name === 'DimmedWindows');
    check(`office windows at ${hour}: ${want ? 'dimmed' : 'as usual'}`, panes.visible === want);
    check(`every lamp and shared light material at ${hour} is the same as without the egg`, lit === lighting(run('?egg=off')));
  }
}
