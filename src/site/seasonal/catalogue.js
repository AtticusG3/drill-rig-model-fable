import { catalogues, rules } from './holidays.js';

/** Days the site knows about: the Australian list without Friday the 13th, because bad luck is the
 * wrong lesson about safety (docs/specs/0003-site-life-and-safety.md). */
const days = catalogues.au.filter((h) => h.id !== 'friday13');

/** Dates an egg keeps when another day falls on them: Halloween itself, and Good Friday to Easter
 * Monday. Only Anzac Day and the other overrides still come first. */
const HELD = { halloween: rules.fixed(10, 31), easter: rules.easter(-2, 1) };

/** A held date is a second entry for the same day, ranked above every other single day. */
export const SITE_DAYS = [
  ...days,
  ...Object.entries(HELD).map(([id, rule]) => ({ ...days.find((h) => h.id === id), rule, tier: 'day', rank: 0 })),
];
