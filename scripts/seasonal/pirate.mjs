// Talk Like a Pirate Day: no two colours share a plane on the ends of the lid, where they would show through each other.
import { hits, colourAt } from '../lib/look.mjs';

export default function ({ makeSite, check, eggGroups }) {
  const { rig, run } = makeSite({ search: '?egg=pirate', hour: 10 });
  run(0.1);
  rig.scene.updateMatrixWorld(true);
  const group = eggGroups(rig)[0];
  let met = 0, shared = 0;
  for (const s of [-1, 1]) for (let y = 0.205; y < 0.52; y += 0.004) for (let z = -0.35; z < 0.05; z += 0.004) {
    const [first, ...rest] = hits(group, [s, y, z], [-s, 0, 0]);
    if (!first || first.distance > 0.8) continue;                      // missed the end of the lid
    met++;
    if (rest.some((h) => h.distance - first.distance < 0.001 && colourAt(h) !== colourAt(first))) shared++;
  }
  check('no two colours share a plane on the ends of the lid', met > 1000 && shared === 0, `${met} points on the two ends, ${shared} with two colours less than 1 mm apart`);
}
