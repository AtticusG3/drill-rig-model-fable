import { createSeasonal } from './controller.js';

// Every file in ./days/<id>.js is one day. Vite code-splits each day into its own chunk so ordinary
// days download none of them, and a holiday downloads only the active day's module.
const dayLoaders = Object.fromEntries(
  Object.entries(import.meta.glob('./days/*.js', { import: 'default' }))
    .map(([file, load]) => [file.replace(/^.*\/([^/]+)\.js$/, '$1'), load]),
);

// `matches` is live, so a change to the setting while the page is open is seen on the next frame.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Calendar easter eggs for the page. The controller is in ./controller.js, which also runs in Node. */
export const buildSeasonal = (rig, particles) => createSeasonal({ rig, particles, dayLoaders, search: window.location.search, reducedMotion: () => reduce.matches });
