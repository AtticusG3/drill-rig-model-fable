// New Year: fireworks at night only, far from the rig.
export default function ({ makeSite, check, eggGroups }) {
  for (const [hour, want] of [[10, false], [17, false], [23, true], [2, true]]) {
    const s = makeSite({ search: '?egg=newyear', hour });
    s.rig.dayNight.state.auto = false;
    let shown = 0;
    s.run(30, () => { if (s.rig.seasonal.state.active) shown++; });
    check(`fireworks at ${hour}:00: ${want ? 'yes' : 'none'}`, want ? shown > 0 : shown === 0, `${shown} frames`);
    if (hour !== 23) continue;
    const at = eggGroups(s.rig)[0].children[0].material.uniforms.uShell.value.filter((v) => v.w > 0).map((v) => Math.hypot(v.x, v.z));
    check('every burst is at least 550 m from the well', at.length > 0 && at.every((d) => d > 550), at.map((d) => `${d.toFixed(0)} m`).join(', '));
  }
}
