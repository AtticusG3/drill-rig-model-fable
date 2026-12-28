// Anzac Day: half mast until midday by the site clock, then slowly to full mast, and back after midnight.
export default function ({ makeSite, check, eggGroups }) {
  const s = makeSite({ search: '?egg=anzac', hour: 6 });
  s.rig.dayNight.state.auto = false;
  const flag = () => eggGroups(s.rig)[0].getObjectByName('AustralianFlag').position.y;
  s.run(2);
  const dawn = flag();
  s.rig.dayNight.setTime(11.99);
  s.run(2);
  const late = flag();
  s.rig.dayNight.setTime(12);
  let prev = flag(), fastest = 0;
  s.run(30, () => { const y = flag(); fastest = Math.max(fastest, (y - prev) * 30); prev = y; });
  const full = flag();
  check('half mast until midday: top of the flag a third of the way down an 8 m pole', Math.abs(dawn - 16 / 3) < 0.01 && Math.abs(late - dawn) < 0.01, `${dawn.toFixed(2)} m at 06:00, ${late.toFixed(2)} m at 11:59`);
  check('full mast after midday, raised slowly', full > 7.8 && full < 8 && fastest < 0.3, `${full.toFixed(2)} m, at most ${fastest.toFixed(2)} m/s`);
  const pm = makeSite({ search: '?egg=anzac', hour: 15 });
  pm.run(0.1);
  check('a page opened in the afternoon shows it at full mast at once', eggGroups(pm.rig)[0].getObjectByName('AustralianFlag').position.y > 7.8);

  const still = makeSite({ search: '?egg=anzac', hour: 11.9, reduced: true });
  still.rig.dayNight.state.auto = false;
  still.run(1);
  const cloth = eggGroups(still.rig)[0].getObjectByName('AustralianFlag');
  const am = cloth.position.y;
  still.rig.dayNight.setTime(12);
  still.run(0.1);
  cloth.geometry.computeBoundingBox();
  const { min, max } = cloth.geometry.boundingBox;
  check('reduced motion: half mast before midday and full mast after, with no hoist between, and the cloth hangs in folds', Math.abs(am - 16 / 3) < 0.01 && cloth.position.y > 7.8 && max.z - min.z > 0.05, `${am.toFixed(2)} m, then ${cloth.position.y.toFixed(2)} m, folds ${((max.z - min.z) * 100).toFixed(0)} cm deep`);
}
