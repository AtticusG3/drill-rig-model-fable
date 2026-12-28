// Earth Hour: office windows only, 20:30 to 21:30. Work and safety lighting must not change.
import { MATERIALS } from '../../src/materials.js';

/** How many windows each part of the site has, and whether they wear the shared, lit window material. */
function windows(rig) {
  const out = {};
  for (const [name, root] of Object.entries({ toolpusher: rig.aux.group, driller: rig.thirdParty.dd, mwd: rig.thirdParty.mwd, mudLab: rig.thirdParty.mudLab, cabin: rig.sub.group })) {
    out[name] = { lit: 0, dim: 0 };
    root.traverse((o) => {
      if (!o.isMesh || o.material.emissive?.getHex() !== 0xffc878) return;
      out[name][o.material === MATERIALS.glassDark ? 'lit' : 'dim'] += o.userData.mergedParts ? o.userData.mergedParts.boxes.length : 1;
    });
  }
  return out;
}
const say = (w) => Object.entries(w).map(([k, v]) => `${k} ${v.lit} lit ${v.dim} dim`).join(', ');

export default function ({ makeSite, check }) {
  const lighting = (s) => JSON.stringify([
    ...[...s.rig.dayNight.spots, ...s.rig.dayNight.points].map((l) => [l.visible, l.intensity]),
    ...['lightFixture', 'glassDark'].map((k) => [MATERIALS[k].emissiveIntensity, MATERIALS[k].opacity, MATERIALS[k].color.getHex(), MATERIALS[k].emissive.getHex()]),
  ]);
  const run = (search, hour, reduced = false) => { const s = makeSite({ search, hour, reduced }); s.rig.dayNight.state.auto = false; s.run(1); return s; };
  const plain = windows(run('?egg=off', 21).rig);
  const hourOn = { ...plain, toolpusher: { lit: 0, dim: 4 }, driller: { lit: 0, dim: 4 } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const [hour, want] of [[12, false], [20.4, false], [20.49, false], [20.5, true], [20.6, true], [21.4, true], [21.49, true], [21.5, false], [21.6, false]]) {
    const on = run('?egg=earth-hour', hour);
    const lit = lighting(on);
    const got = windows(on.rig);
    check(`office windows at ${hour}: ${want ? 'dimmed, and no others' : 'all as usual'}`, same(got, want ? hourOn : plain), say(got));
    check(`every lamp and shared light material at ${hour} is the same as without the egg`, lit === lighting(run('?egg=off', hour)));
  }

  // dimming is slow lighting, not motion
  const calm = run('?egg=earth-hour', 21, true);
  const during = windows(calm.rig);
  calm.rig.dayNight.setTime(21.6);
  calm.run(1);
  check('reduced motion: the windows still dim and come back', same(during, hourOn) && same(windows(calm.rig), plain), say(during));

  // the windows belong to the offices, so they must be handed back however the hour is cut short
  for (const [name, cut] of [['Live telemetry mode', (s) => s.rig.animator.setMode('live')], ['site life switched off', (s) => { s.rig.site.enabled = false; }], ['the next day', (s) => { s.calendar.date = new Date(2026, 2, 29, 12); }]]) {
    const s = makeSite({ date: '2026-03-28', hour: 21 });
    s.rig.dayNight.state.auto = false;
    s.run(1);
    const during = windows(s.rig);
    cut(s);
    s.run(1);
    check(`${name} at 21:00 gives the windows back`, same(during, hourOn) && same(windows(s.rig), plain), say(windows(s.rig)));
  }
}
