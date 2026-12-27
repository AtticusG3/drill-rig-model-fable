[Docs home](README.md) › Calendar easter eggs

# Calendar easter eggs

> **Type:** Reference · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-27 · **Owner:** @kevyn

On certain days of the year something small changes on site. The eggs reward people who look around. They never move the camera, make a sound, show a message or touch the rig.

## What is built

| Day | Preview id | Dates | What you see | When, on the site clock | Extra draw calls |
|---|---|---|---|---|---|
| Melbourne Cup | `melbourne-cup` | First Tuesday in November | The four paddock horses race along the fence, then go back to grazing. Rests of 70 to 80 s | 06:30 to 17:30 | 0 |
| New Year | `newyear` | 31 December and 1 January | Fireworks low on the horizon, about 690 m from the well. No red, which could pass for a distress flare. Each burst opens with one short flash and outshines the stars. Bursts are at least 1.4 s apart, so it never strobes. 32 s shows, 40 to 70 s of dark between | Night only | 1 |
| Christmas | `christmas` | 18 to 30 December | Light strings on two site offices and a 1.55 m tree in a pot | All day | 3 |
| Easter | `easter` | Good Friday to Easter Monday | A bilby comes out of its burrow, 7 m outside the front fence | Dusk, 17:21 to 19:42 | 7 |
| Halloween | `halloween` | 25 to 31 October | A carved pumpkin on the directional driller's office landing. Battery light, no flame | All day | 6 |
| Driftmas | `driftmas` | 23 to 27 September | A ute tows a sports coupe up the access road, turns outside the gate and leaves. No skids | Any time, 150 s between passes | 5 |
| Anzac Day | `anzac` | 25 April | Flag at half mast until midday, then raised slowly to full mast. Rosemary at the base | All day | 4 |

Draw calls are the most the egg can add with shadows on, counted by the seasonal check in daylight. The limit is 8 for any one day. An ordinary day adds none. Driftmas was also counted in a browser at 20:00 with its lamps on: 5 at most.

## How a day is picked

The visitor's own local date picks the day. The simulator's clock sets the time of day, so the *Time of day* slider changes what you see.

```mermaid
flowchart TD
  A[Visitor's local date] --> B{Day with an egg built?}
  B -- No --> N[Nothing added]
  B -- Yes --> C{Live telemetry on, or site life off?}
  C -- Yes --> N
  C -- No --> E[Egg runs, timed by the site clock]
  E --> F[Day ends: egg stopped and removed]
```

- The date is checked again every 30 s, so a page left open changes day by itself.
- Switching to Live telemetry, or turning site life off, removes the egg in the same frame.
- An egg that throws an error is dropped for the session with a console warning. The simulator carries on.
- Friday the 13th is left out on purpose. See [spec 0003](specs/0003-site-life-and-safety.md).

One base day runs at a time. The order is:

1. Anzac Day and Driftmas come first.
2. Halloween keeps 31 October, and Easter keeps Good Friday to Easter Monday, whatever else falls on them. For example, 31 October 2027 is also Grandparents Day, 27 March 2027 is also Earth Hour and 1 April 2029 is also April Fools' Day.
3. Any other single day beats a longer season. Grandparents Day takes the last Sunday in October in other years.

Easter Sunday falls on Anzac Day in 2038, and Anzac Day wins. Catalogue days with no egg yet are ignored, so they cannot hide one that has.

An overlay day runs alongside the base day instead of competing with it. World Suicide Prevention Day is the only one built.

## Previewing a day

Add these to the page address:

| Address ending | Effect |
|---|---|
| `?egg=easter` | Runs that egg today |
| `?egg=off` | Runs no egg |
| `?egg_overlay=suicide-prevention` | Adds that overlay to whatever is on |
| `?egg_date=2026-04-25` | Treats that as today's date, from midday |
| `?egg_date=2026-12-31T21:30` | The same, with a time |

A preview still follows the site clock. For the bilby, set *Time of day* to dusk. For the fireworks, set it to night.

## Checking

`npm run check:eggs` runs every egg in Node, with no browser. Add an id to run one, for example `npm run check:eggs -- easter`. It checks that a day with no egg does not hide one that has. It also proves that each egg:

- starts, finishes and leaves the scene as it found it
- stays within 8 extra draw calls, off the drill floor and clear of the truck routes
- shows nothing in Live telemetry mode or with site life off
- leaves the rig state identical, tick by tick, with the egg on and off.

It does not draw a picture. Look at the egg in a browser before you merge it.

## Adding a day

1. Find the day's id in `src/site/seasonal/holidays.js`.
2. Add `src/site/seasonal/days/<id>.js`. Copy the shape of `halloween.js` for a still prop, or `easter.js` for something that moves. The interface is described at the top of `controller.js`.
3. If the day has rules of its own, add `scripts/seasonal/<id>.mjs`.
4. Run `npm run check:eggs -- <id>`, then preview it in a browser.
5. Add it to the table on this page.

The page picks up new files by itself, so there is no list to edit. Never add a light: it makes the renderer rebuild every shader on site. Use a glowing material instead.

## Where the sizes live

`src/layout.js` holds the rig's sizes and positions. Egg sizes and positions do not go there. Each day keeps its own as named constants at the top of its module, because they matter to nothing else and the day can then be added or removed in one piece. If an office, fence or road moves in the layout, check the constants in the day modules that stand beside it. The Christmas lights, tree, pumpkin, flagpole, bilby and Driftmas turning loop all use fixed positions.

## Code the eggs share with site life

| File | What was added | On other days |
|---|---|---|
| `src/site/wildlife.js` | `sendTo` and `release` on a herd, so the horses can be sent along the fence and handed back | Not used |
| `src/site/vehicles.js` | `state.roadUser`, so site trucks follow and give way to the Driftmas ute | `null`, trucks drive as before |

## Limitations

- No people. Crew, two-up and the other crew scenes in spec 0003 come later.
- The flag starts at half mast if the page is opened before midday, and at full mast after it. There is no lowering ceremony.
- Phones and other browsers have not been tested with the eggs.

## See also

- [Spec 0003: site life and safety](specs/0003-site-life-and-safety.md): the full list of days and the tone rules.
- [Project README](../README.md): site life, controls and the other checks.

## Linked from

<!-- backlinks:start -->
- [Docs home](README.md)
- [Project README](../README.md)
- [Spec 0003: site life and safety](specs/0003-site-life-and-safety.md)
<!-- backlinks:end -->
