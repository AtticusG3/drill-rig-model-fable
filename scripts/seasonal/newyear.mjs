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

  // each burst flashes once: count them over three displays
  const s = makeSite({ search: '?egg=newyear', hour: 23 });
  s.rig.dayNight.state.auto = false;
  const flashes = [];
  const tints = new Set();
  let ages = [];
  s.run(300, (t) => {
    const g = eggGroups(s.rig)[0];
    if (!g) return;
    const u = g.children[0].material.uniforms;
    u.uShell.value.forEach((v, i) => { if (v.w > 0) tints.add((u.uTint.value[i].r / u.uTint.value[i].g).toFixed(2)); });
    const now = u.uShell.value.map((v) => v.w);
    now.forEach((w, i) => { if (w > 0 && !(ages[i] > 0 && ages[i] <= w)) flashes.push(t); });
    ages = now;
  });
  const gap = Math.min(...flashes.slice(1).map((t, i) => t - flashes[i]));
  check('never a strobe: at least 1 s between flashes', flashes.length > 20 && gap >= 1, `${flashes.length} bursts, closest ${gap.toFixed(2)} s apart`);
  // red could pass for a distress flare, so green must keep up with red in every shell
  const reddest = Math.max(...[...tints].map(Number));
  check('no red bursts', tints.size > 1 && reddest < 2, `${tints.size} colours, red at most ${reddest.toFixed(2)} times green`);
}
