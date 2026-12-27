import { catalogues } from './holidays.js';

/** Days the site knows about: the Australian list without Friday the 13th, because bad luck is the
 * wrong lesson about safety (docs/specs/0003-site-life-and-safety.md). */
export const SITE_DAYS = catalogues.au.filter((h) => h.id !== 'friday13');
