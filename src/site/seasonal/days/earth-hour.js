import * as THREE from 'three';
import { once, paint, mesh, bake, face, print } from '../kit.js';

/*
 * Earth Hour: the windows of the toolpusher's and directional driller's offices go dim from 20:30 to
 * 21:30 on the site clock, and a notice by the door says so all day. Only the office windows change.
 * The door lights, floodlights, mast lights, the MWD unit and the driller's cabin stay as they are:
 * nobody turns off work or safety lighting. The panes go over the windows, so the shared window
 * material is never touched.
 */
const FROM = 20.5, TO = 21.5;       // site time, hours
const WINDOWS = [
  ...[-30, -27, -24, -21].map((x) => [x, 2.02, 25.561, 1.2, 1.0]),              // toolpusher's office: x, y, z, width, height, m
  // directional driller's office: the first two sit partly behind its name board, so those panes stop below it
  [-21.167, 1.9625, 16.561, 1.1, 0.525], [-19.3, 1.9625, 16.561, 1.1, 0.525], [-18.872, 2.3625, 16.561, 0.244, 0.275],
  [-17.433, 2.1, 16.561, 1.1, 0.8], [-15.3, 2.1, 16.571, 0.3, 0.4],
];
const NOTICE = [-25.5, 1.62, 25.52];     // m, on the wall between two windows

export default {
  id: 'earth-hour',
  check: { date: '2026-03-28', hour: 20.6, seconds: 20 },
  start({ group, clock }) {
    // the depth offset stops a hairline of the lit window behind showing at the cover's corners
    const glass = once('window-dimmed', () => new THREE.MeshStandardMaterial({ color: 0x0f1a22, roughness: 0.12, metalness: 0.9, emissive: 0xffc878, emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    const panes = new THREE.Group();
    for (const [x, y, z, w, h] of WINDOWS) {
      // a shallow box, not a flat pane: the windows stand proud of the wall and their sides glow too
      const p = mesh(new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.06), glass, x, y, z - 0.03);
      p.castShadow = false;
      panes.add(p);
    }
    bake(panes);
    panes.name = 'DimmedWindows';
    group.add(panes);

    const back = mesh(new THREE.BoxGeometry(0.44, 0.32, 0.012), paint(0x2c4a3a, 0.7), NOTICE[0], NOTICE[1], NOTICE[2]);
    back.castShadow = false;
    const notice = face('earth-hour', 0.42, 0.3, (x, w, h) => print(x, w, h, '#f1efe6', [
      ['Earth Hour tonight', 0.2, 0.13, '#2c4a3a', 700], ['Office lights down', 0.42, 0.1], ['8:30 to 9:30 pm', 0.56, 0.1], ['All site lighting stays on', 0.8, 0.085, '#1c2226', 700],
    ]));
    notice.position.set(NOTICE[0], NOTICE[1], NOTICE[2] + 0.0075);
    group.add(back, notice);

    return {
      active: true,
      get dimmed() { return panes.visible; },
      update() {
        panes.visible = clock.hours >= FROM && clock.hours < TO;
        glass.emissiveIntensity = 0.035 * clock.lights;        // a tenth or less of the usual glow
      },
    };
  },
};
