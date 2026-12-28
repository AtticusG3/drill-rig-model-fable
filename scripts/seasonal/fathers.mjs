// Father's Day: the ribbon goes over the lid from front to back with no bare part.
import { hits, colourAt } from '../lib/look.mjs';

const RIBBON = 0x274b7d;
const H = 0.2, D = 0.21;            // m, box without the lid
// outline of box and lid from the front: height above the ground against distance forward
const OUTLINE = [[D / 2 + 0.004, 0.2], [D / 2 + 0.004, H + 0.024], [0.05, H + 0.079], [-0.05, H + 0.079], [-D / 2 - 0.004, H + 0.024], [-D / 2 - 0.004, 0.01]];
const NAMES = ['front', 'front slope', 'flat top', 'back slope', 'back'];

export default function ({ makeSite, check, eggGroups }) {
  const { rig, run } = makeSite({ search: '?egg=fathers', hour: 10 });
  run(0.1);
  rig.scene.updateMatrixWorld(true);
  const group = eggGroups(rig)[0];
  const bare = {};
  let points = 0;
  for (let i = 0; i < OUTLINE.length - 1; i++) {
    const [[z0, y0], [z1, y1]] = [OUTLINE[i], OUTLINE[i + 1]];
    const l = Math.hypot(z1 - z0, y1 - y0);
    const [nz, ny] = [(y1 - y0) / l, -(z1 - z0) / l];                 // straight out from the surface
    for (let d = 0.002; d < l - 0.001; d += 0.002) for (const x of [-0.012, 0, 0.012]) {
      const [z, y] = [z0 + ((z1 - z0) * d) / l, y0 + ((y1 - y0) * d) / l];
      points++;
      // start 25 mm out: outside the ribbon and, on the flat top, under the handle
      const hit = hits(group, [x, y + ny * 0.025, z + nz * 0.025], [0, -ny, -nz])[0];
      if (!hit || hit.distance > 0.0255 || colourAt(hit) !== RIBBON) bare[NAMES[i]] = (bare[NAMES[i]] || 0) + 1;
    }
  }
  check('the ribbon runs unbroken over the lid and under the handle', !Object.keys(bare).length, `${points} points, bare: ${Object.entries(bare).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
}
