import * as THREE from 'three';
import { MATERIALS } from '../../../materials.js';
import { once, paint, mesh, face, print } from '../kit.js';

/*
 * Earth Hour: the windows of the toolpusher's and directional driller's offices go dim from 20:30 to
 * 21:30 on the site clock, and a notice by the door says so all day. Only the office windows change.
 * The door lights, floodlights, mast lights, the MWD unit and the driller's cabin stay as they are:
 * nobody turns off work or safety lighting.
 *
 * For the hour, the two offices' window meshes wear a dim material of their own. The shared window
 * material is never touched. Do not go back to covers over the lit windows: the thin sides of the window
 * boxes, a pixel or two wide on screen, still showed at the edge of a cover, even one 60 mm further out.
 */
const FROM = 20.5, TO = 21.5;       // site time, hours
const NOTICE = [-25.5, 1.62, 25.52];     // m, on the wall between two windows

export default {
  id: 'earth-hour',
  check: { date: '2026-03-28', hour: 20.6, seconds: 20 },
  start({ group, clock, offices }) {
    const dim = once('window-dimmed', () => new THREE.MeshStandardMaterial({ color: 0x0f1a22, roughness: 0.12, metalness: 0.9, emissive: 0xffc878, emissiveIntensity: 0 }));
    const windows = [];
    for (const office of offices) office.traverse((o) => { if (o.isMesh && o.material === MATERIALS.glassDark) windows.push(o); });
    let dimmed = false;
    const setDimmed = (on) => {
      if (on === dimmed) return;
      dimmed = on;
      for (const w of windows) w.material = on ? dim : MATERIALS.glassDark;
    };

    const back = mesh(new THREE.BoxGeometry(0.44, 0.32, 0.012), paint(0x2c4a3a, 0.7), NOTICE[0], NOTICE[1], NOTICE[2]);
    back.castShadow = false;
    const notice = face('earth-hour', 0.42, 0.3, (x, w, h) => print(x, w, h, '#f1efe6', [
      ['Earth Hour tonight', 0.2, 0.13, '#2c4a3a', 700], ['Office lights down', 0.42, 0.1], ['8:30 to 9:30 pm', 0.56, 0.1], ['All site lighting stays on', 0.8, 0.085, '#1c2226', 700],
    ]));
    notice.position.set(NOTICE[0], NOTICE[1], NOTICE[2] + 0.0075);
    group.add(back, notice);

    return {
      active: true,
      get dimmed() { return dimmed; },
      update() {
        setDimmed(clock.hours >= FROM && clock.hours < TO);
        dim.emissiveIntensity = 0.035 * clock.lights;        // a tenth or less of the usual glow
      },
      stop() { setDimmed(false); },
    };
  },
};
