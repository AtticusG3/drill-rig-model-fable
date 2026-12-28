[Docs home](README.md) › Calendar easter eggs

# Calendar easter eggs

> **Type:** Reference · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-28 · **Owner:** @kevyn

On certain days of the year something small changes on site. The eggs reward people who look around. They never move the camera, make a sound, show a message or touch the rig.

## Every day in the catalogue

The catalogue has 33 days. 29 are built and 4 are waiting for crew.

### Built

| Day | Preview id | Dates | What you see | When, on the site clock | Extra draw calls at its hour | At 20:00 |
|---|---|---|---|---|---|---|
| Australia Day | `australia` | 26 January | Cricket stumps, bat and ball beside the car park | All day | 2 | 2 |
| Valentine's Day | `valentine` | 14 February | A red rose in a drink bottle and an envelope on the directional driller's landing | All day | 2 | 2 |
| Lunar New Year | `lunar` | The day, and a day each side. Dates are listed to 2037 | Two red lanterns by the toolpusher's door, with a soft steady glow at night | All day | 4 | 4 |
| Leap Day | `leapday` | 29 February | A life-size green tree frog on the wall by the directional driller's door | All day | 2 | 2 |
| International Women's Day | `womens-day` | 8 March | Purple, white and green cloth pennants under the toolpusher's office eave | All day | 2 | 2 |
| Pi Day | `pi` | 14 March | A pie with the Greek letter in pastry, on a folding table | All day | 2 | 2 |
| St Patrick's Day | `stpatrick` | 17 March | A bucket of shamrock beside the MWD unit's landing | All day | 2 | 2 |
| Earth Hour | `earth-hour` | Usually the last Saturday in March, except at Easter | Windows of the toolpusher's and directional driller's offices go dim, and a notice says so. No other light changes | Windows 20:30 to 21:30, notice all day | 2 | 2 |
| Easter | `easter` | Good Friday to Easter Monday | A bilby comes out of its burrow, 7 m outside the front fence | Dusk, 17:21 to 19:42 | 7 | 2 |
| April Fools' Day | `aprilfools` | 1 April, except at Easter | A plastic lawn flamingo against the toolpusher's office | All day | 2 | 2 |
| Anzac Day | `anzac` | 25 April | Flag at half mast until midday, then raised slowly to full mast. Rosemary at the base | All day | 4 | 4 |
| May the 4th | `may4` | 4 May | A bin with a domed lid, feet and one round window. Our own shape | All day | 4 | 4 |
| Mother's Day | `mothers` | Second Sunday in May | A wrapped pot of white chrysanthemums by the toolpusher's steps | All day | 3 | 3 |
| Towel Day | `towel` | 25 May | A striped towel on a peg rail on the MWD unit | All day | 4 | 4 |
| Men's Health Week | `mens-health-week` | Monday to the third Sunday in June | A folding sign about booking a check-up, near the toolpusher's steps | All day | 3 | 3 |
| Father's Day | `fathers` | First Sunday in September | A red toolbox with a ribbon and tag beside the MWD unit's landing | All day | 3 | 3 |
| World Suicide Prevention Day | `suicide-prevention` | 10 September, as an overlay | One small steady yellow light and a plain line on the toolpusher's office: "Worried about a mate? Just check in on him." Lifeline's number, 13 11 14, is under it | All day | 4 | 4 |
| Programmers' Day | `programmers` | Day 256: 13 September, or 12 in a leap year | A rubber duck and a card on a shelf under the MWD unit's window | All day | 3 | 3 |
| Talk Like a Pirate Day | `pirate` | 19 September | A small chest of brass coins under the directional driller's window. No skull, which means poison on site | All day | 2 | 2 |
| Driftmas | `driftmas` | 23 to 27 September | A ute tows a sports coupe up the access road, turns outside the gate and leaves. No skids | Any time, 150 s between passes | 5 | 7 |
| Grandparents Day | `grandparents` | Last Sunday in October, except 31 October | An old timber chair with a crochet rug, against the toolpusher's office | All day | 4 | 4 |
| Halloween | `halloween` | 25 to 31 October | A carved pumpkin on the directional driller's office landing. Battery light, no flame | All day | 6 | 6 |
| Melbourne Cup | `melbourne-cup` | First Tuesday in November | The four paddock horses race along the fence, then go back to grazing. Rests of 70 to 80 s | 06:30 to 17:30 | 0 | 0 |
| Remembrance Day | `remembrance` | 11 November | One red poppy on the toolpusher's office door. No words | All day | 2 | 2 |
| World Kindness Day | `kindness` | 13 November | An open tin of biscuits on an esky, with a card saying to help yourself | All day | 3 | 3 |
| International Men's Day | `mens-day` | 19 November | A flask, two mugs and a card on a crate by the toolpusher's office | All day | 3 | 3 |
| International Day of People with Disability | `disability` | 3 December | An accessible parking sign at the free bay beside the utes | All day | 3 | 3 |
| Christmas | `christmas` | 18 to 30 December | Light strings on two site offices and a 1.55 m tree in a pot | All day | 3 | 3 |
| New Year | `newyear` | 31 December and 1 January | Fireworks low on the horizon, about 690 m from the well. No red, which could pass for a distress flare. Each burst opens with one short flash and outshines the stars. Bursts are at least 1.4 s apart, so it never strobes. 32 s shows, 40 to 70 s of dark between | Night only | 1 | 1 |

### Waiting for crew

| Day | Id | Dates | Why it waits |
|---|---|---|---|
| R U OK? Day | `ruok` | Second Thursday in September | Two workers share a cuppa and a talk |
| World Mental Health Day | `mental-health` | 10 October | Two workers share a cuppa and a talk |
| Movember | `movember` | November, as an overlay | Moustaches grow through the month |
| Remembrance Day's minute | `remembrance-minute` | 11 November, 11:00 to 11:01 | Crew who are not on a task stand still |

### Draw calls

Draw calls are the most the egg can add with shadows on. `npm run check:eggs` counts each day twice and prints both figures: at the hour the day's own `check` sets, and at 20:00, so a lamp that only lights after dusk is counted too. The limit is 8 for any one day. An ordinary day adds none.

## Reduced motion

Some visitors set their device to ask for reduced motion. For them the eggs hold still:

| Day | With reduced motion |
|---|---|
| Anzac Day | The flag holds one shape. It is at half mast before midday and at full mast after, with no slow hoist between |
| Easter | The bilby sits beside its burrow for the whole of dusk |
| Driftmas | The ute and trailer are parked on the verge outside the gate, all day. Their lamps still come on after dark, and the trucks drive as on any other day |
| Melbourne Cup | No race. The horses graze as usual |
| New Year | No fireworks, so there is nothing to see |
| Every other day | No change: nothing on those days moves |

- Lighting that follows the simulator clock still works, such as the Christmas lights and Earth Hour's dimmed windows.
- Changing the setting takes effect at once, with no reload. The egg is removed and started again in its other form.
- Only the eggs follow the setting. Trucks, animals and the rig move as usual.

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
- An egg that throws an error is dropped for the session with a console warning. The simulator carries on. This covers its `start`, `update` and `stop`, and any function the egg leaves in site code (the Driftmas traffic hooks) through the controller's `guard`: a fault there drops the egg and the trucks fall back to driving as normal.
- Friday the 13th is left out on purpose. See [spec 0003](specs/0003-site-life-and-safety.md).

One base day runs at a time. The order is:

1. Anzac Day and Driftmas come first.
2. Halloween keeps 31 October, and Easter keeps Good Friday to Easter Monday, whatever other day falls on them. For example, 31 October 2027 is also Grandparents Day, 27 March 2027 is also Earth Hour and 1 April 2029 is also April Fools' Day.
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
- leaves the rig state identical, tick by tick, with the egg on and off
- leaves the trucks and animals identical too. A day marked `onRoad` may slow the trucks, but only through `state.roadUser`. A day marked `herd` may direct the animals
- holds still with reduced motion on, raises no dust and leaves the trucks and animals alone. A day that moves is marked `moves`, and is also checked for the setting changing while the page is open
- throws no error in any of those runs, nor in one that steps through all 24 hours.

Some days have checks of their own in `scripts/seasonal/`. For example, printed cards must show from behind, and the Driftmas headlamps must not be buried in the ute.

It does not draw a picture. Look at the egg in a browser before you merge it.

## Adding a day

1. Find the day's id in `src/site/seasonal/holidays.js`.
2. Add `src/site/seasonal/days/<id>.js`. Copy the shape of `kindness.js` for a still prop, or `easter.js` for something that moves. The interface is described at the top of `controller.js`.
3. If the day has rules of its own, add `scripts/seasonal/<id>.mjs`.
4. If anything moves, set `moves: true` in the day's `check`, and use `still` in `start` to show the prop at rest. Add `restsHidden: true` if it shows nothing at rest.
5. Run `npm run check:eggs -- <id>`, then preview it in a browser, with reduced motion on and off.
6. Move it to the built table on this page.

The page picks up new files by itself, so there is no list to edit. Never add a light: it makes the renderer rebuild every shader on site. Use a glowing material instead. `kit.js` has helpers for painted parts, signs, printed cards, petals, cloth and wire. Use `card` or `tentCard` for a card people can see from behind, because `face` alone shows from the front only.

## Where the sizes live

`src/layout.js` holds the rig's sizes and positions. Egg sizes and positions do not go there. Each day keeps its own as named constants at the top of its module, because they matter to nothing else and the day can then be added or removed in one piece. If an office, fence or road moves in the layout, check the constants in the day modules that stand beside it. All the office props, the bilby and the Driftmas turning loop use fixed positions. Earth Hour finds the office windows by their material, so only its notice has a fixed position.

## Code the eggs share with site life

| File | What was added | On other days |
|---|---|---|
| `src/site/wildlife.js` | `sendTo` and `release` on a herd, so the horses can be sent along the fence and handed back | Not used |
| `src/site/vehicles.js` | `state.roadUser`, so site trucks follow and give way to the Driftmas ute | `null`, trucks drive as before |

Earth Hour gives the window meshes of two offices a dim material from 20:30 to 21:30, then gives the shared one back. It also gives it back if the day is cut short. The shared material itself never changes.

## Limitations

- No people. Crew, two-up and the other crew scenes in spec 0003 come later.
- The site has no crib hut yet, so props the spec puts there are at the offices.
- Earth Hour dates can move. The organiser picks them, so check the date in `holidays.js` each year. The Lunar New Year table ends in 2037.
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
