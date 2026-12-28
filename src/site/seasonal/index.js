import { createSeasonal } from './controller.js';

// Every file in ./days/ is one day. Vite collects them at build time, so a new day needs no edit here.
const days = Object.values(import.meta.glob('./days/*.js', { eager: true, import: 'default' }));

// `matches` is live, so a change to the setting while the page is open is seen on the next frame.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Calendar easter eggs for the page. The controller is in ./controller.js, which also runs in Node. */
export const buildSeasonal = (rig, particles) => createSeasonal({ rig, particles, days, search: window.location.search, reducedMotion: () => reduce.matches });
