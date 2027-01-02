import { createSeasonal } from './controller.js';

// Every file in ./days/ is one day, keyed by its filename stem (= exported id) and loaded only when active.
const days = Object.fromEntries(
  Object.entries(import.meta.glob('./days/*.js', { import: 'default' }))
    .map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1, -3), load]),
);

// `matches` is live, so a change to the setting while the page is open is seen on the next frame.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Calendar easter eggs for the page. The controller is in ./controller.js, which also runs in Node. */
export const buildSeasonal = (rig, particles) => createSeasonal({ rig, particles, days, search: window.location.search, reducedMotion: () => reduce.matches });
