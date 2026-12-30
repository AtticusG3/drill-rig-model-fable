[Docs home](README.md) › Rig effects

# Rig effects

> **Type:** Reference · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-28 · **Owner:** @kevyn

The rig effects show what the rig is doing: smoke from the engines, dust in the wind, mud in the returns. Each one is driven by the rig state and the light, and none of them changes the rig.

## What each effect shows and what drives it

| Effect | Shows | Driven by |
|---|---|---|
| Generator exhaust | A plume from each generator stack that is densest at the outlet and thins as it rises and spreads, bending with the wind. At a steady load it is a thin pale haze, a little greyer the higher the load. A step up in load (pumps coming up, the block starting to lift) gives a short dark burst. The three sets differ in exit speed, rhythm, tint and share of the load. At night the smoke darkens with height, out of reach of the floodlights | Generator load from the rig state: a house load, the mud pumps by flow, the top drive by RPM, and the drawworks while the block lifts the string |
| Truck exhaust | Puffs from the truck's stack, harder as it pulls away, a thin haze while it stands | The truck's speed and acceleration |
| Wind dust | Low, wide, soft sheets of red dust lifted off the bare ground round the pad and off the access road, running with the wind | Wind speed: the same gusts as the tumbleweeds, stronger in the afternoon. Nothing lifts below 2.8 m/s. None rises on the gravel pad |
| Mud returns | Mud running along the open top of the header box from the flowline and over its weir in a dark glossy sheet onto each shaker screen. Each screen holds wet mud at the feed end that thins out down the screen with a ragged, broken front, with islands of mud left beyond it. Strands of mud fall through the wet half into the tank. Cuttings are many small irregular chips, dark and coated in mud, drying only a little towards the discharge lip, carried there at about 0.25 m/s; most drop off it, now and then with a thin run of mud. The tank surfaces are dark wet mud with a soft sky reflection, a sun glint and slow heavy swells about 3 m across. It builds over a couple of seconds and drains off in about four | Returns: the pumps on (`state.pumpsOn` and `state.flow`), returns going to the active system, scaled by flow. In Live mode only while the feed reports pumping. Hidden with the mud system |
| Wet pipe | Mud off the pipe coming up through the rotary, at true size: thin streaks close to the pipe wall, 4 to 11 cm long and 0.6 to 1.8 cm wide, drawn upright so they are stretched along their fall, in irregular bunches of up to about 5 a second. A thin half see-through wet film slides down the pipe wall in the metre and a half above the rotary. Each streak leaves one or two specks on the rotary. A short spill of thin runs at the stump when a connection is broken out on a trip. From the Drill Floor view, about 17 m away, the streaks are only a pixel or two wide: that is their true size | The string in the elevator with the slips out and the block rising, or a break-out step on the trip |
| Truck dust | A soft low skirt behind the truck's wheels, lighter on the pad than on the road. The truck's own dust and spray in `src/site/vehicles.js` are unchanged | The truck's speed |

The code is in `src/site/effects/`: `index.js` runs the effects and sets their light, `pool.js` holds the particle pools and their shaders, and each effect has its own file. The plume colours, rates and sizes are model values, chosen by eye.

## Rules

- **One-way link.** The effects read the rig state, the layout, the trucks and the light. They never write to any of them. Every random number comes from the effects' own seeded generator.
- **Positions come from the layout.** Mud surfaces and spill points come from `rig.mud.effectPoints`, built from the layout in `src/rig/mudSystem.js`. Generator stacks come from `LAYOUT.generatorX` and `LAYOUT.generatorZs`, the pad from `LAYOUT.siteX` and `LAYOUT.siteZ`, the road and ground from `src/site/terrain.js`, and the wind from `WIND` in `src/site/terrain.js`, so moved equipment and a turned wind need no change here.
- **Cheap.** Each pool is one `Points` draw call while it has live particles, and none when it is empty. The moving mud on the screens and tanks is one more mesh, drawn only while returns flow. Nothing is drawn in the shadow pass. Nothing is allocated per frame.
- **Soft at the ground.** Every particle keeps the ground height under the point it was emitted, rests on it, and fades out toward it, so no puff has a hard edge where the ground cuts it. This applies to the shared particles used by the trucks, animals and eggs too (`src/site/particles.js`). Their `particles.emit` interface is unchanged: the ground height is worked out when they do not give one.
- **Reduced motion.** With the visitor's reduced motion setting on, the shaker screens do not buzz. The mud still runs slowly down them.
- **Lit like the scene.** Smoke takes the sun's colour and direction, scatters it forward when you look toward the sun, takes the sky colour by day, and is lit by the floodlights at night only near the ground they light.

## Checks

`npm run check` runs `scripts/effects-check.mjs`. With no browser, it runs every built-in mode and Live in one scripted session with trucks and animals, then checks:

| Id | Pass when |
|---|---|
| FX-1 | Rig state, trucks and animals are identical on every tick with the effects not built and with them on |
| FX-2 | They are still identical with the effects switched off part way and back on |
| FX-3 | A planted effect that adds 1e-9 L/min to the flow once is caught on that tick. This shows the comparison can fail |
| FX-4 | The effects add at most 6 draw calls on any tick, and none cast a shadow |
| FX-5 | Particles stay within their pools, and every position is finite |
| FX-6 | Switching the effects off empties every pool at once |
| FX-7 | Generator load is low in Idle and in a flow check, high while drilling, and raised while pulling a stand |
| FX-8 | The load rule raises the load for pumping and hoisting, and never writes to the state |
| FX-9 | There is one exhaust plume per generator, at the stack read from the layout |
| FX-10 | Wind dust rises only in gusts over the lift speed, never in the calm between them, and never on the pad |
| FX-11 | No dust particle ever sits below the ground under it |
| FX-12 | Shared particles keep the ground height where they were emitted and rest on it, on the pad and off it |
| FX-13 | Mud shows on the screens and tanks on every tick returns flow, and is gone within 8 s of the pumps stopping |
| FX-14 | Drips show only while wet pipe is pulled, or for 3 s after a connection is broken out on a trip |
| FX-15 | In Live mode, mud flows only while the feed reports pumping |
| FX-16 | Mud surfaces and spill points are read from the layout |
| FX-17 | At full returns the cuttings are many small chips: at least 100 at every sample, none over 7 cm |
| FX-18 | No mud surface, sheet or strand draws more than 8 s after returns stop |
| FX-19 | An exhaust puff is most opaque in the first tenth of its life, near the outlet, and thins as it rises |
| FX-20 | The three generator plumes are not copies: each has its own share of the load, exit speed, tint and rhythm |
| FX-21 | At a steady load, plume opacity at the outlet is under 0.3 |
| FX-22 | Dark bursts only follow a step up in load: none after 20 s at a steady load, and one within 4 s of the pumps coming up |
| FX-23 | Drips at the rotary are true to life: no wider than 2 cm, stretched along the fall (length at least 3 times the width), varied in size, and at most 8 a second. Measured from the mud pool itself. (It used to ask for drops at least 3 px across from the Drill Floor preset; that requirement was dropped because it made the drops as wide as the pipe) |
| FX-24 | Cuttings on the screens are mud coated: mean linear luminance under 0.12 (wet mud is about 0.10), and some are falling off the discharge lip in at least 80% of samples at full returns |

`npm run check:effects` runs this check alone. It does not render anything, so look at the effects in a browser before you merge a change to them.

## Known limits

- The moving mud sits level with the tank rim. It cannot sit lower without changing the tank geometry in `src/rig/mudSystem.js`: each tank is a solid box with the static mud surface on its top face, so any surface below the rim is hidden inside the box. Lowering the level means hollowing the tanks, which changes the parts that the start-up checks and the merged-mesh part boxes count.
- Smoke is drawn as soft round sprites. It casts no shadow and does not shadow itself.
- Software rendering in the checks shows whether a picture is right, not how fast it is.

## See also

- [Spec 0002: photoreal picture](specs/0002-photoreal-picture.md): budgets and the motion items.
- [Spec 0003: site life and safety](specs/0003-site-life-and-safety.md): the one-way rule for site life.

## Linked from

<!-- backlinks:start -->
- [Docs home](README.md)
<!-- backlinks:end -->
