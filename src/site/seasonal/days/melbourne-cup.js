import { mulberry32 } from '../../terrain.js';

/*
 * Melbourne Cup: now and then the four paddock horses line up, race along the pad's east fence, pull
 * up and go back to grazing. It moves horses that are already there, so it adds no draw calls.
 * Horses only: no riders, colours, names or betting. With reduced motion they are left to graze.
 */
const START_Z = 21;                 // m, just inside the south end of the paddock
const FINISH_Z = -62;               // m, past the north end of the pad
const LANE_X = 69;                  // m, nearest lane: 14 m outside the pad fence, inside the paddock
const LANE_GAP = 1.9;               // m between horses
const MUSTER_SPEED = 5;             // m/s, a trot to the start
const RACE_SPEED = 11.5;            // m/s, a paddock gallop (a racehorse does 16 to 18)
const FIRST_AFTER = 12;             // s after the day starts
const REST = [70, 80];              // s between races: least, and random extra
const MUSTER_LIMIT = 45;            // s, give up and go back to grazing if they will not line up
const DAY_HOURS = [6.5, 17.5];

export default {
  id: 'melbourne-cup',
  check: { date: '2026-11-03', hour: 8, seconds: 150, event: true, herd: true, moves: true, restsHidden: true },
  start({ clock, wildlife, still }) {
    if (still) return { active: false };
    const herd = wildlife.herds.find((h) => h.kind === 'horse');
    const rnd = mulberry32(1103);
    let phase = 'graze';
    let wait = FIRST_AFTER;
    const arrived = () => herd.animals.every((a) => a.state !== 'walk');
    const rest = () => { herd.release(); phase = 'graze'; wait = REST[0] + rnd() * REST[1]; };

    return {
      get active() { return phase !== 'graze'; },
      get phase() { return phase; },
      update(dt) {
        wait -= dt;
        if (phase === 'graze') {
          if (wait > 0 || clock.hours < DAY_HOURS[0] || clock.hours > DAY_HOURS[1]) return;
          herd.held = true;
          // the horse nearest the fence takes the inside lane, so nobody crosses on the way over
          [...herd.animals].sort((a, b) => a.x - b.x).forEach((a, i) => { a.lane = i; herd.sendTo(a, LANE_X + i * LANE_GAP, START_Z, MUSTER_SPEED); });
          phase = 'muster';
          wait = MUSTER_LIMIT;
        } else if (phase === 'muster') {
          if (arrived()) {
            for (const a of herd.animals) herd.sendTo(a, LANE_X + a.lane * LANE_GAP, FINISH_Z - rnd() * 9, RACE_SPEED * (0.94 + rnd() * 0.12));
            phase = 'race';
            wait = MUSTER_LIMIT;
          } else if (wait <= 0) rest();
        } else if (arrived() || wait <= 0) rest();
      },
      stop: () => herd.release(),
    };
  },
};
