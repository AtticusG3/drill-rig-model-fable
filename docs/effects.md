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
| Mud returns | Mud running along the open top of the header box from the flowline and over its weir in a dark glossy sheet onto each shaker screen. Each screen holds wet mud at the feed end that thins out down the screen with a ragged, broken front, with islands of mud left beyond it. Strands of mud fall through the wet half into the shaker tank: the liquid stays in the mud system. Cuttings are many small irregular chips, dark and coated in mud, drying only a little towards the discharge end, carried down the screen at about 0.25 m/s. They go over a short discharge lip into a sloped galvanised chute, slide down it over the tank wall, now and then with a thin run of mud, and drop into an open cuttings bin on the ground outside the tank, where they lie on the cuttings already there: the cuttings leave the mud system. The tank surfaces are dark wet mud with a soft sky reflection, a sun glint and slow heavy swells about 3 m across. It builds over a couple of seconds and drains off in about four | Returns: the pumps on (`state.pumpsOn` and `state.flow`), returns going to the active system, scaled by flow. In Live mode only while the feed reports pumping. Hidden with the mud system, and cleared at once when it is hidden |
| Wet pipe | Mud off the pipe coming up through the rotary, at true size: thin streaks close to the pipe wall, 4 to 11 cm long and 0.6 to 1.8 cm wide, drawn upright so they are stretched along their fall, in irregular bunches of up to about 5 a second. A thin half see-through wet film slides down the pipe wall in the metre and a half above the rotary. Each streak leaves one or two specks on the rotary. A short spill of thin runs at the stump when a connection is broken out on a trip. From the Drill Floor view, about 17 m away, the streaks are only a pixel or two wide: that is their true size | The string in the elevator with the slips out and the block rising, or a break-out step on the trip |
| Truck dust | A soft low skirt behind the truck's wheels, lighter on the pad than on the road. The truck's own dust and spray in `src/site/vehicles.js` are unchanged | The truck's speed |

The code is in `src/site/effects/`: `index.js` runs the effects and sets their light, `pool.js` holds the particle pools and their shaders, and each effect has its own file. The plume colours, rates and sizes are model values, chosen by eye.

## Cuttings chute and bin

Drilled solids must leave the active mud system: that is what shakers are for. On a land rig the cuttings walk off the end of the screen deck into a chute, ditch, catch tank or skip beside the mud tanks, and the liquid that falls through the screens goes on to the tanks. References (read, not copied):

- DrillPro Rig Academy, Shale shaker: <https://drillpro.app/rig-academy/shale-shaker.html> (cuttings walked off the end of the deck into the cuttings chute; liquid through the mesh to the sump and the tanks)
- Drilling Contractor, triple-deck shale shaker article: <https://drillingcontractor.org/triple-deck-shale-shaker-mobile-processing-trucks-push-solids-control-capacity-efficiency-6941> (cuttings dropped into a cuttings box beside the system and dug out)
- Oil and Gas Journal, invert muds: <https://www.ogj.com/home/article/17223801/invert-muds-help-reduce-sloughing-shale-problems> (shaker discharge into a steel catch tank)

`src/rig/mudSystem.js` builds, for each shaker, from existing materials merged into the existing shaker meshes (no new draw call):

- a galvanised discharge lip 0.3 m long continuing the screen deck;
- a galvanised chute, its floor at 50 degrees, 2.4 m wide inside at the top (the basket width) tapering to 1.0 m at the mouth, with 0.4 m sides and a back plate. Its top end stands 6 cm clear of the vibrating basket, and the lip reaches 10 cm past its back plate, so chips drop inside it. A knee brace each side carries it from the tank wall;
- a gap in the tank's -Z handrail only as wide as the chute, a post each side, the top rail running on over it, a galvanised plate closing the gap from the top of the chute sides up to the top rail, and the toe board running on under the chute. The only opening left in the rail line is the inside of the chute itself;
- an open cuttings bin on the ground under the mouth, 1.3 m by 1.7 m by 1.0 m high, with a level fill of cuttings and a heap peaked under the stream, mounded 15 cm over the rim so it can be seen from the ground. The heap is a fixed shape: it does not grow.

The bin under the -X shaker is moved 0.36 m clear of the equaliser pipe at x -1.5. Both bins stand between the shaker tank and the next tank, clear of the walkways, the truck routes and the animal paddocks.

The positions are passed to the effects through `rig.mud.effectPoints.chutes`, `bins` and `shakerRail`.

## Rules

- **One-way link.** The effects read the rig state, the layout, the trucks and the light. They never write to any of them. Every random number comes from the effects' own seeded generator.
- **Positions come from the layout.** Mud surfaces and spill points come from `rig.mud.effectPoints`, built from the layout in `src/rig/mudSystem.js`. Generator stacks come from `LAYOUT.generatorX` and `LAYOUT.generatorZs`, the pad from `LAYOUT.siteX` and `LAYOUT.siteZ`, the road and ground from `src/site/terrain.js`, and the wind from `WIND` in `src/site/terrain.js`, so moved equipment and a turned wind need no change here.
- **Cheap.** Each pool is one `Points` draw call while it has live particles, and none when it is empty. The moving mud on the screens and tanks is one more mesh, drawn only while returns flow. Nothing is drawn in the shadow pass. Nothing is allocated per frame.
- **No particle written over.** A pool keeps its free slots on a stack. `emit` takes a free slot, never one holding a live particle, and costs the same however full the pool is. With no free slot it refuses the particle and counts it in `refused`. The mud pool is sized from the chip rate and the longest cuttings route, so at full returns it refuses nothing; the smoke and dust pools keep their sizes.
- **A jump is not hoisting.** The exhaust reads the block's travel from the hoist position. Reset, a state load, a mode change and the Live link can move the block in one go; the effects see what changed (the rig state replaced, the mode, the Live link), do not read that frame's jump as travel, and settle the exhaust to the new state, with no burst and no ramp. Any other move faster than 5 m/s times the sim speed setting, plus a quarter, is also not read as travel. Real block travel is at most 3 m/s times the setting (12 m/s at the top setting of 4) and 5 m/s in Live, so real hoisting always raises the load.
- **Soft at the ground.** Every particle keeps the ground height under the point it was emitted, rests on it, and fades out toward it, so no puff has a hard edge where the ground cuts it. This applies to the shared particles used by the trucks, animals and eggs too (`src/site/particles.js`). Their `particles.emit` interface is unchanged: the ground height is worked out when they do not give one.
- **Reduced motion.** With the visitor's reduced motion setting on, the shaker screens do not buzz and their fine grain does not scroll. The mud still runs slowly down them.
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
| FX-25 | Every chip on a screen deck at full returns moves down the slope toward the discharge lip (toward -Z and down) |
| FX-26 | Cuttings leave the mud system: no chip is ever inside a tank footprint below 15 cm over the rim or ends there, every chip at rest lies in a cuttings bin, and from 12 s into full returns chips lie in the bins at 95% of samples |
| FX-27 | Liquid falls through the screens into the shaker tank: every strand ends on the tank's mud under its screen, and every gout off the weir lands on a screen |
| FX-28 | At full returns, desktop and phone rates, 1/30 s and 0.1 s steps: no pool writes a particle over a live one, refusals are at most 0.1% of emits, and the cuttings route refuses none |
| FX-29 | Reset from a low block in Idle gives no dark burst: every set's puff stays at or under 0.05 for 6 s |
| FX-30 | A state load, a change to each built-in mode from a low block in Idle, and the Live hand-back give no dark burst (puff at or under 0.05) |
| FX-31 | At sim speed 4, block travel over 5 m/s is read as travel, the load pulling a stand rises at least 0.25 over the flow check, and no real travel is discarded as a jump |
| FX-32 | No dark burst on a drop in load: whenever a set is asked for less than it gives, its puff does not rise |
| FX-33 | Under reduced motion the screens do not buzz and every fast term in the screen shader stops with the buzz |
| FX-34 | No glow in the smoke at night: the smoke shader adds only the scene's lights, never a fixed colour, and at 01:00 the sun is off, the sky light dark and the night darkening on. The checks cannot render, so this reads the shader and the light; look at a night picture too |
| FX-35 | Turning Show mud system off at full returns leaves no mud particle and no mud surface on the next tick |
| FX-36 | Nothing flickers on top of the mud tanks: no two different level surfaces there are within 3 mm in height, and every tank top is covered by mud or walkway, with no hole showing the tank |
| FX-37 | Every floodlight head is held: bracket base on the lamp bar, arms against the housing and down to the base, pins through both, each within 1 mm |
| FX-38 | The lamp glare and the insects are hidden at 11:00 and shown at 22:00 |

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
