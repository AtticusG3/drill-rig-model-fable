---
name: calendar-easter-eggs
description: Add, change or test calendar-driven easter eggs on the rig site. Use when a task touches holidays, seasonal dressing or special days.
---

# Calendar easter eggs

Small surprises on the right day that never get in the way of the drilling. What each day looks like, and the crew and incident rules, are in `docs/specs/0003-site-life-and-safety.md`. If this skill and the spec disagree, the spec wins.

## Rules

- **Drilling comes first.** An egg never changes `src/sim/`, rig timing, a telemetry value or a start-up check. It never hides equipment, a safety sign or a control.
- **Easy to miss.** Small, slow, silent, and in keeping with a real site. Put eggs at the offices, crib hut, gate, paddocks and sky, not on the drill floor or in a red zone.
- **It just happens.** Never move the camera, pop up a message, play a sound or highlight an egg. Captions sit behind the `siteCaptions` flag, off by default.
- **No unsafe jokes.** Costumes never replace or cover PPE. A fire, injury or breakdown is never a holiday gag. Incidents belong to the incident system in the spec, which always shows the consequence.
- **Tone is enforced in code,** not per theme:
  - `playful`: any egg.
  - `gentle`: calm eggs, no incidents.
  - `solemn`: no jokes or incidents. Drilling carries on. The day's own traditions are welcome: on Anzac Day that means a dawn service, gunfire breakfast, then two-up for off-shift crew from midday. Remembrance Day's minute stays still.
- **Cultural and commemorative days** use real traditions, colour or stillness, never borrowed artwork. Ask the owner before adding one.
- **Off switch.** The panel has one, and live telemetry mode turns eggs off.

## The engine

`scripts/holidays.js` holds the date rules, the Australian catalogue and the priority resolver. It has no dependencies.

- Priority: override, then day, week, month, filler. Lower `rank` wins inside a tier. Overlays such as Movember stack on top.
- Call `Holidays.resolve(date, catalogue, opts)` in the page, using the visitor's local date. Never resolve at build time.
- Resolve again every 30 seconds, so the 11:00 minute on 11 November works on a page that is already open.
- The date comes from the visitor's calendar. The simulator's fast day and night clock must not change it.
- The engine is a CommonJS and browser-global file, and this repo uses ES modules. When it moves into `src/`, port it to an ES module export and run the calendar test against the port.

## Preview

Use `Holidays.fromQuery` with these names: `?egg=<id>` or `?egg=off`, `&egg_date=YYYY-MM-DD` with optional `THH:MM`, and `&egg_overlay=<id>`.

## Test

1. Calendar: `node .agents/skills/calendar-easter-eggs/scripts/test_holidays.mjs .agents/skills/calendar-easter-eggs/scripts/holidays.js`. All cases must pass.
2. Every entry: load its preview, run it to the end and check that nothing is left behind.
3. Drilling: the rig state over a full run is identical with eggs on and off.
4. Collisions: preview dates that cover each priority rule, including 11 November at 11:00 and 14:00.
5. Expiry: `Holidays.expiring(catalogue, year)` lists dates that need new published values. The Lunar New Year table ends in 2037.
