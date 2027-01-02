# Onshore Top-Drive Drilling Rig — Procedural Three.js Visualisation

An interactive, browser-based 3D model of a modern 1,500–2,000 hp AC triple land rig drilling a
directional well on a remote Australian wellsite. Every part of the site is generated procedurally
from Three.js geometry; there are no external model assets. The rig's operations (drilling
connections, tripping, picking up pipe) are driven by a step-by-step simulation of standard
top-drive rig procedures, and those procedures are dry-run and checked against mechanical rules
at start-up. Around the rig the site is alive: third-party service cabins (directional driller,
MWD/LWD, mud engineer), water and fuel trucks on the access road, cattle, horses, kangaroos, emus, flocks of
native birds and tumbleweeds.

![Overview](docs/overview.png)

| | |
|---|---|
| ![Trip in: a stand picked from the fingerboard on the V-door side](docs/stand-pickup.png) | ![Iron roughneck making up a stand](docs/iron-roughneck.png) |
| ![Catwalk presenting a joint to the elevator](docs/pipe-transfer.png) | ![Crown block on the water table](docs/crown.png) |
| ![DD office, MWD unit and toolpusher office](docs/service-cabins.png) | ![Water truck spraying the pad for dust](docs/water-truck.png) |
| ![Fuel truck on the access road](docs/fuel-truck.png) | ![Cattle near the stock bore](docs/livestock.png) |
| ![Dusk: floodlights on](docs/dusk.png) | ![Night operations](docs/night.png) |
| ![Double being lowered into the mousehole](docs/stand-building.png) | ![Live telemetry panel with flagged faults](docs/live-telemetry.png) |

---

## 1. Running it

```bash
npm install
npm run dev        # Vite dev server -> http://localhost:5173
npm run build      # production bundle in dist/
npm run preview    # serve the production bundle
npm run check      # all 23 headless procedure and telemetry checks in parallel (no browser; set CHECK_CONCURRENCY=n or pass -- --concurrency n to bound workers)
npm run check:fast # fast tier: 12 headless checks in parallel (< 15 s for local iteration)
npm run check:slow # slow tier: 11 heavy headless checks in parallel (all check scripts outside check:fast)
npm run telemetry  # simulated rig feed on ws://localhost:8787 (add -- --faults, -- --imperial)
npm run smoke      # headless build of the whole site, 12 simulated minutes of site life, all 18 start-up checks, 6 far-shadow checks, the merged-originals check and the maximum-zoom shadow check
npm run check:switches # seeded mode switches through the panel route: 30 pairs x 50 seeds, then three-mode sequences (about 2 min)
npm run check:clearance # clearance check, then the elevator, slips, roughneck and hydraulics checks below (about an hour)
npm run check:elevator  # stage 7 part B1 elevator against handled pipe (about 9 min)
npm run check:slips     # power slips: set, pulled, taper, cylinders and hose (about 1 min)
npm run check:roughneck # iron roughneck: grip, travel clearance, cylinders and hoses (about 1 min)
npm run check:hydraulics # elevator door and link tilt cylinders and hoses (about 2 min)
npm run check:eggs   # headless calendar easter egg checks; add -- <id> for one day (see docs/easter-eggs.md)
npm run check:sky    # night sky positions against the almanac, and the mirror test (see section 8)
npm run check:browser  # by hand: feed safety check of the production build in headless Chromium (see section 9)
node scripts/stage4-check.mjs <counts|hose|labels|seed|startup|longshadow|shots|all> --branch <dir> --out <dir> [--main <dir>]  # by hand: active stage 4 graphics checks (see section 9)
```

Requires Node 18+ (Node 20+ for `check:browser`) and a WebGL2 browser. Built against three r170 and Vite 6.

## 2. Architecture

The code is split into a **pure simulation** (no meshes, runs in Node) and a **view** that renders it.

| Layer | Files | Responsibility |
|---|---|---|
| Layout | `src/layout.js` | Single source of truth for dimensions, elevations, limits and positions |
| Simulation state | `src/sim/rigState.js` | Rig state (hoist, link tilt, elevator, slips, string, handled tubulars, catwalk, roughneck, setback slots), derived kinematics (elevator point, link-tilt clearance, trough pose, pick-up geometry) |
| Procedures | `src/sim/sequences.js` | Operating procedures as generator programs of timed steps: drilling + connection, trip out, single pick-up |
| Sequencer | `src/sim/sequencer.js` | Runs a program step by step; stops only at safe points; headless `simulate()` |
| Procedure checks | `src/sim/checks.js` | Per-tick mechanical rules and full dry runs of every procedure |
| Animator | `src/animations.js` | Owns state + sequencer, mode changes, manual control, pushes state into the scene each frame |
| Floor tool shapes | `src/sim/elevatorShape.js`, `slipsShape.js`, `roughneckShape.js`, `hydraulicsShape.js` | Pure shapes (boxes, rods, rings) of the elevator, power slips, iron roughneck and the elevator door and link tilt hydraulics for a rig state. The view draws them and the checks measure them, so both use the same geometry |
| Rig views | `src/rig/*.js` | `mast`, `substructure`, `topDrive` (block, top drive, links, elevator, drilling line), `drillString`, `floorEquipment` (slips, iron roughneck, setback stands), `drawworks`, `pipeHandling` (racks, catwalk, transfer joint), `mudSystem`, `wellControl`, `auxiliary`, `thirdParty` (DD office, MWD/LWD unit, mud engineer lab, utes, windsock, signage) |
| Night sky | `src/sky/*.js` | `astro` (sidereal time, precession, sun and moon), `starCodec` and `starData` (packed catalogue stars), `nightSky` (star points, moon, calendar day), `skyChunk` (Milky Way and moon in the sky dome shader) |
| Site | `src/site/*.js` | `terrain` (ground height, road centreline, wind), `vehicles` (truck models, routes, traffic controller, dust, spray, wet ground), `wildlife` (cattle, horses, kangaroos, emus, birds, tumbleweeds; the animal models and the bird flocks are in `src/site/animals/`), `dayNight` (sun / moon, sky colours, rig lighting), `particles`, `signs` |
| Calendar easter eggs | `src/site/seasonal/` | `holidays` (date rules), `catalogue`, `controller` (picks the day, stops and removes it), `kit` (shared helpers), `days/` (one module per day, holding its own sizes). Reads the rig state, never writes to it |
| Live telemetry | `src/telemetry/*.js` | `validator` (units, plausibility, spike filter, cross-checks, link state), `liveDriver` (maps the validated feed onto the rig state and infers pipe handling), `client` (WebSocket with reconnect) |
| Rendering | `src/scene.js`, `src/materials.js`, `src/environment.js`, `src/geometry.js` | Renderer, lights, procedural sky with drifting clouds (also baked into the image-based lighting), terrain, road, vegetation, stock bore, PBR materials and procedural textures, geometry helpers |
| UI / labels / checks | `src/ui.js`, `src/labels.js`, `src/validation.js` | Control panel, CSS2D labels, 18 spatial + procedural checks |

## 3. World layout

Y-up, metres. **Well centre = (0, 0, 0); the wellbore axis is X = 0, Z = 0.**

| Direction | Contents |
|---|---|
| +X | Iron roughneck track, pipe racks (X 3.8 → 15.2), deadline anchor, choke manifold, tool storage, truck lane, gate and access road (X 24) |
| −X | Drawworks, driller's cabin, standpipe (inside the mast on the drawworks face, behind well centre), VFD house, generators, fuel tank, toolpusher office, **DD office (−18.5, 15)** and **MWD/LWD unit (−29.5, 15)** |
| +Z (front) | V-door, setback and fingerboard (16 slots either side of a 1.33 m centre lane, Z 2.9 and 3.3, fingerboard and walkway off the open V-door face), hydraulic catwalk (Z 6.5 → 38.8) |
| −Z (rear) | Top drive guide rails, flowline, shakers, mud tanks, mud pumps, **mud engineer lab (14.5, −27)** |
| Off the pad | Access road south of the gate (cattle grid, entry board), stock bore with windmill to the south-west (cattle), horse paddock to the east, a dry creek to the north, and a fictional cattle station about 690 m north-west. Compass: north is −Z, east is +X (section 8). See [The country around the rig](docs/country.md) |

Key elevations: drill floor 8.0 · rotary 8.45 · string in slips: tool joint 0.7 m above the rotary ·
racking board 35 · water table / crown base 48 · crown sheaves ≈ 49.3 · hoist travel 9.35 → 39.8 m
(block top stays 0.5 m under the water table) · stands 3 × 9.5 = 28.5 m.

## 4. Operating procedures (desk study against published practice)

**The procedure has not been signed off for training by a qualified person.** Real times, speeds,
depths and volumes are assumptions for a generic well unless a source is given (see the table at the
end of this section). The simulator tracks bit depth, hole depth and string length; the hole deepens
only while drilling and the bit never goes below it.

**Drilling mode: drill a stand down, then make a connection.** Started off bottom, it washes down
and tags first; more than one stand off bottom it is refused (use Trip in). If bottom is further
below the bit than the top drive can lower the string (a string handed back by Live, for example),
it washes down to connection height and adds a stand from the setback first; with the setback
empty it is refused.
1. Drill ahead: rotating, circulating, links in the drill-down tilt so the elevator clears the floor.
2. Drilled down: stop rotation, pick up off bottom to connection height, ramp the pumps down and bleed off.
3. Set power slips; break out the saver sub (pipe-handler backup grips, quill turns left).
4. Hoist the empty elevator to the racking board, links tilting out toward the fingerboard.
5. Derrickman pulls the next stand out of the fingerboard into the elevator; elevator latches below the box tool joint.
6. Link tilt brings the stand top to well centre; pick the stand up off the setback; floor crew guides the pin over the stump.
7. Stab, then the iron roughneck travels in, spins in and torques the connection, and parks.
8. Top drive comes down (the elevator slides down the pipe), stabs the saver sub and makes it up.
9. Open the elevator and tilt links to drill-down; pull slips; ramp the pumps up; start rotation; wash down and tag bottom; drill ahead.

**Trip out mode (id `hoisting`).** Stop rotation and pick up off bottom; circulate clean; ramp the
pumps down and bleed off; flow check; pump and displace the slug; ramp down and bleed off; line up
the trip tank; set slips and break out; wait for the slug to settle (the trip tank rises); then pull
on elevators and rack each stand. From part way down a stand the string is picked up with the pumps
on to slip height plus one stand, the slips go under the lower connection, and that stand is racked
first. Flow checks follow the 5th stand racked and the first slips set inside casing. The trip tank
falls by the dry steel volume of each stand. Before a pull would take the trip tank below 1 m³ it
is refilled from the active system, and before a stand run or the slug settling would take it above
7 m³ it is dumped to the active system, each to 4 m³ as its own step with the string still (levels
and the 3 min transfer are assumptions in `src/layout.js`), so repeated trips without a reset stay
inside the 8 m³ tank. Each trip out pumps one 3.0 m³ slug from the pill tank. When the pill tank
holds less than one slug (a second trip out without a reset, or a trip stopped part way through the
slug), a new slug is mixed back to 3.0 m³ as its own step with the string still, before the pumps
come up for the circulation. The model has 16 setback slots and does not count
stands off screen, so a trip halts when the setback is full and says it shows only part of the trip.
A trip out stopped and resumed with nothing in between carries on from the next stand. If anything
else changes the string, connection or fluids in between (Live, Drilling, Trip in, Build stands from a
made-up string, or moving or rotating the made-up string by hand in Idle), the trip is no longer
prepared and starts again with the full preparation. The empty elevator is lowered to the rotary
table only with the string in the slips and the top drive broken out. Trip out is refused with the
bit on bottom and the top drive more than one stand above the slips (a state only Live can leave).

**Trip in mode.** Line up the trip tank; run racked stands on elevators (a float keeps the pipe empty,
so the tank rises by the closed-end volume); at the shoe, fill the pipe and break circulation with
returns to the active system; make up the top drive on the last stand; ramp the pumps up; wash down;
tag bottom; pick up 0.5 m; circulate. Drilling may then start. From a string made up to the top
drive more than one stand off bottom (after hoisting by hand in Idle, or a Live hand-back), Trip in
first stops rotation, ramps the pumps down, pulls the slips if set, lowers the string at the running
limit to connection height (never closer than 0.3 m to bottom), bleeds off, sets slips and breaks
out, then runs stands as above. Within one stand of bottom a made-up string is refused with
"Start Drilling", the same threshold at which Drilling starts, so one of the two always starts. With
no stand left in the setback to run in, Trip in is refused and names Trip out (or Build stands, with
the bit inside casing).

**Build stands mode.** Runs only with the bit inside the casing shoe (otherwise refused before
anything moves). A made-up string is first brought to connection height: a short pick-up from
below, or a lowering at the running limit from above. The string stays in the slips with the top drive broken out and the well on the
trip tank. For each joint: the rack indexer releases one joint, it
rolls along the rack and across the indexer arms, kicker arms tip it into the catwalk trough, the
catwalk lifts its rig end and runs forward to the V-door, the skate pushes the box end into the
elevator (links tilted 50°), the elevator latches, and the joint is hoisted while a floorhand tails
the pin in until it hangs plumb over the mousehole.
1. Joint 1 is lowered into the mousehole and the elevator opens.
2. Joint 2 is stabbed onto it; the iron roughneck slews and extends to the mousehole, spins in and
   torques the connection. The double is lowered into the (deep) mousehole and released.
3. Joint 3 is made up the same way. The triple is pulled out of the mousehole, the link tilt brings
   it back over well centre, the crew walks the pin to the setback, and the derrickman racks it in
   the fingerboard.

The mode repeats until the setback is full or the catwalk side of the rack runs out of joints.

Setback slots are worked from the lane outward, nearer row first (racking back fills the far row and
outer slots first) so a stand is never dragged through the stands still in the fingerboard. Mode
changes requested mid-operation wait for the next safe point (string made up, or string in the slips
with an empty elevator).

**Assumed values** (all in `src/layout.js`, each marked there):

| Value | Used | Basis |
|---|---|---|
| Hole 1,000 m, casing shoe 800 m, bit 0.5 m off bottom at reset | Depths | Assumption for a generic well |
| Drilling flow 2,300 L/min, 17,500 kPa at that flow, pressure rising with flow to the power 1.86 | Pumps | Assumption |
| Pump ramp 1 min real (5 s on screen); bleed-off 30 s real | Pumps | Assumption |
| Circulate 20 min real; flow check 15 min real | Trip out | One bottoms up or more (AER Directive 036 11.3); flow check minimum 10 min (AER 11.3.1) |
| Slug 3.0 m³ at 1.44 sg in 1.20 sg mud: settling rise 0.600 m³ | Trip tank | Assumption; formula from IWCF well control calculations |
| Trip tank 8 m³, 4.0 m³ at reset; pill tank 3.0 m³ | Tanks | Assumption |
| Mix a new slug in the pill tank, back to 3.0 m³, when it holds less than one slug: 30 min real (5 s on screen) | Trip out | Assumption |
| Trip tank dumped above 7 m³ and refilled below 1 m³, each to 4 m³ in 3 min real (3 s on screen) | Trip tank | Assumption |
| 5 in 19.5 lb/ft pipe: 0.105 m³ dry and 0.375 m³ closed end per 28.5 m stand | Trip tank | IWCF metal displacement table with tool joints (dry); closed end with tool joints from a pipe data sheet. Tool joint allowance is an assumption |
| Real trip speeds 0.30 m/s open hole, 0.60 m/s cased, 1.0 m/s empty elevator; on screen x4, x4, x3 | Speeds | Assumption; no published limit found |
| Fill the pipe 3 min, break circulation 5 min, pump the slug 15 min real, each covering its pump ramp and hold | Trip | Assumption; break circulation at least 5 min (SWPSC) |
| Pump ramps 1 min real for the full flow range, scaled by the size of the flow change (factor 12) | Pumps | Assumption |
| Short moves that never reach their speed limit, real: lower to connection height or to slip height plus one stand 20 s, pick up to slip height 6 s, pick up after the tag 10 s, short pick up to slip height plus one stand 6 s, short wash down 3 s, lower the empty elevator to the string 5 s, raise it clear of the mousehole pipe 6 s, short lower to the rotary 5 s, short hoist to the racking board 9 s | Handling | Assumption |
| Handling steps, real: slips 5 s each (8 s under the lower connection); break out the saver sub 12 s; lower the top drive onto the stand 8 s, spin in the saver sub 10 s; roughneck in or out 6 s (8 s to and from the mousehole); stab 8 s, spin in 12 s, torque 8 s, break out a stand 15 s; elevator latch 5 to 6 s, open 4 s, tilt to drill-down 6 s; derrickman pulls a stand 25 s, swing to centre 10 s, pick off the setback 8 s, guide the pin 15 s; rack back: seat 5 s, lift clear 4 s, walk the pin 12 s, set down 8 s, swing out 10 s, open 5 s, rack in the board 20 s | Handling | Assumption. Chosen so a drilling connection's handling (slips set to slips pulled) is about 3 min, the whole-job figure in the stage 7 procedure study, itself an assumption |
| Stand building steps, real: rack indexer 15 s, kicker arms 6 s, catwalk raise 40 s, skate push 12 s, hoist off the catwalk 25 s, catwalk lower 15 s, lower into the mousehole 20 s, land 5 s, stab 8 s, weight on the elevator 4 s, pull from the mousehole 30 s, swing to centre 8 s | Build stands | Assumption. Adds up to about 10 min per stand, the procedure study's whole-job figure, itself an assumption |
| Idle, Live and Stopped are real time (factor 1); drilling 144 (0.8 m/s on screen for 20 m/h real) | Time factor | Model choice; rate of penetration an assumption |

**Time factor.** The panel's factor (`state.timeFactor`, before the sim speed setting) is true for
every step. A timed step shows its real duration from the table over its on-screen duration. A move
long enough to reach its speed limit shows the fixed factor (pulling and running 4, empty elevator 3).
`npm run check` measures both on every tick of every built-in mode. Each rendered frame is split into
ticks of at most 1/30 s of simulated time (`LAYOUT.maxSimTick`), so the factor stays true at low frame
rates and at sim speed 4; `npm run check` also measures every step on the wall clock at 60, 30 and
10 fps with sim speeds 0.25, 1 and 4 through the same route the panel uses.
| Pick up 0.5 m after tagging bottom | Trip in | Drilling manual practice 0.3 to 0.6 m |
| Trapped standpipe pressure 200 kPa after the pumps stop, bled off at 50 kPa or less | Pumps | Assumption (bled-off level from the contract) |
| Fill the pipe at 30% and break circulation at 60% of drilling flow | Trip in | Assumption |
| Trip acceleration 0.3 m/s² real, multiplied by the factor squared on screen | Speeds | Assumption |
| Lowering a made-up string to connection height stops at least 0.3 m off bottom; a lowering too short to reach the running limit takes 20 s real | Handling | Assumption |
| A made-up string may rest on the hook 0.3 m off bottom with the slips open and the pumps off (where a hand-over from Live ends when bottom comes before connection height); Trip out lowers it no closer to bottom than that | Handling, Live | Assumption |
| Wash down ends 0.3 m off bottom, then the bit is tagged at 0.15 m/s with 0.3 m/s² on screen | Drilling, trip in | Assumption |
| Pick up after the tag at 0.3 m/s with 0.5 m/s² on screen | Trip in | Assumption |
| Trip in runs a full stand only while more than one stand plus 0.5 m is left to bottom | Trip in | Assumption |
| V-door face of the mast open to 40 m so stands swing between well centre and the fingerboard | Layout | Model value from the stage 7 layout study, an assumption |
| Rotary hose 26 m long with at least 2 m of sag (sag rule in `src/hoseSag.js`) | Layout | Assumption; sag rule is a model value |
| Pump discharge riser 1 m below the floor at z 0.6 m | Layout | Model value |
| Live: links start tilting to the fingerboard 4 m below the latch height, and swing a stand top at 3 rad/s | Live | Model values (the feed has no link tilt) |
| Live: a stand taken from the setback stays standing on it until the elevator is shut on it at its box shoulder. The doors close only with the elevator round its pipe body: seat within 0.04 m of the stand's axis and no more than 0.04 m above its seat. A stand is taken once for each visit of the block to the racking board, and only with the links out at the board; one not yet held goes back to its slot if the seat leaves its pipe body (0.25 m below its seat with the doors open). If the feed lifts the block off the seat first, with the bore within 10 degrees of the stand, the rig has the stand: the doors are shown shut and it is carried | Live | Assumptions (the feed has no elevator signal; the RigFeed block noise moves the seat up to 0.0343 m, measured) |
| Each tick at most 1/30 s of simulated time | Time factor | Model value |
| Setback, fingerboard and walkway sizes | Layout | Model values from the stage 7 layout study |
| Fingerboard steelwork: finger box section 0.08 m by 0.12 m, backbone, girders, knee braces, latches and walkway grating bar sizes | Layout | Assumption, chosen to read like a typical board (`src/layout.js`, fingerboard steelwork block) |
| Rotary hose end fittings: gooseneck elbow rise 0.1 m and radius 0.11 m, couplings 0.32 m by 0.135 m, hammer union nuts 0.1 m by 0.18 m with three lugs, safety clamps, 0.012 m safety cables and their anchors | Layout | Assumption, chosen to read like a typical 3 in rotary hose (`src/layout.js`, rotary hose end fittings block) |

### Floor tools and hydraulics

The floor tools are drawn from the pure shapes in `src/sim/`. Every size, position and speed they use
is in `src/layout.js`, down to bolt heads, pins and hose handle lengths, and each has a source or is
marked as an assumption there. Values that follow from another size (the door top from the elevator
section, the link bar radius, the slips die radius from the pipe body) are worked out from it, not
copied. Only plain maths factors (halves, angle conversions) stay in the shape files. The same holds
for what B1 added outside them: the pipe handler link ears (`handlerEarParts` in `src/structure.js`)
and the top drive hose inlet gooseneck (`topDriveInletMount`) take every size from `src/layout.js`,
and the view and the checks read those same functions.

- **Power slips.** Three tapered yellow segments with dies, each with one steel lifting handle, in a
  pale galvanised bowl in the rotary. Each segment spans 88 degrees, so the bowl wall shows in a
  32 degree gap between segments when set. Three lift cylinders, one behind each segment, raise and
  lower them on arms, and a hose runs to the first cylinder's crosshead.
- **Iron roughneck.** It runs on a floor track and has a slewing post with a bolted slew bearing, a
  telescoping boom with its cylinder pinned in clevises, and a fabricated head frame. The frame
  carries a lower backup wrench and an upper torque wrench, each with die-lined jaws closed by
  cylinders, and a spinner whose arms ride guide rails. Hoses run from a valve block on the post. The
  state value `roughneckGrip` closes the jaws inside the existing roughneck steps.
- **Elevator door cylinders.** One each side on top of the elevator: the barrel is pinned on a block
  over the body, and the rod on a pedestal on the door. The rod draws in as the door opens. A hose
  runs from the body to each barrel.
- **Link tilt cylinders.** One each side: the barrel hangs from a bracket under the pipe handler's
  link ear, and the rod is pinned to a clamp on the link. The rod extends as the links tilt out. A
  hose runs to each barrel.

Barrels and rods keep their length and stay on pins read from the parts they join. The checks
`check:slips`, `check:roughneck` and `check:hydraulics` measure this on every tick of the stage 7.1
contract runs.

## 5. Controls

| Control | Effect |
|---|---|
| Left-drag / right-drag / wheel | Orbit / pan / zoom |
| *Fly* button, or `W` `S` / up and down arrows | Fly forward and back along the line of sight. While flying: drag to look anywhere, straight up included; `A` `D` / left and right arrows go sideways, `E` `Q` up and down, `Shift` faster, wheel moves in steps, `Esc` or *Stop flying* goes back to orbiting, from where you are, about a point up to 30 m ahead and above the ground. Close to the ground the view tilts up, and on a steep bank climbs a little, to make room for that point. Any of the movement keys also starts flying |
| Keys `1`–`9` or *Camera preset* | Overview, Front, Side, Top, Drill Floor, Pipe Handling, Mud System, Service Cabins, Gate & Access Road |
| *Mode* | Drilling (default at start-up), Idle (manual), Trip out, Trip in, Build stands, Live telemetry |
| *Hoist position* | Manual hoist target, Idle only (string made up: 9.35–39.8 m). In real time at 3 m/s, except with the string made up and the bit below the casing shoe, where the block moves at the open-hole trip speed of 0.30 m/s up and down (approved by the owner) |
| *RPM set-point* | 0–200 rpm used when drilling or rotating manually |
| *Sim speed* / *Pause* | 0.25×–4× on top of each step's own speed-up, for the built-in procedures; freeze. The hint under the slider says so in plain words. Idle manual control and Live always run in real time |
| *Start/Stop rotation* | Idle only; refused when the string is in the slips or broken out. Rotation starts and stops over the real 10 s in the layout table's rotation row, because Idle is shown in real time |
| *Build stands* | Runs Pipe Handling; refused while rotating manually |
| *Time of day* / *Day / night cycle* | Set the clock by hand, or let 24 h run in 10 minutes |
| *Live Telemetry* → address + *Connect* | Connects to a WebSocket feed and switches to Live telemetry mode |
| *Reset* | String made up off bottom, setback and rack restocked |
| *Run validation* | Re-runs all checks; results in the browser console |
| *Traffic, livestock and tumbleweeds* | Turns the ambient site life on or off, including any calendar easter egg |
| *Call water truck* / *Call fuel truck* | Sends that truck in now (one truck on site at a time) |

**Panel line and readouts.** The top of the panel always shows what the rig is doing, for example
"Flow check: shown 90 times faster than real". The factor is the step's time factor times the sim
speed setting, so at the default 1.00× it is the step's own factor and at 2.00× the same step reads
180 times. The hint under the *Sim speed* slider says this in plain words without hovering. Idle,
Live and Stopped say "shown in real time" whatever the slider is set to, and a paused run says so
and keeps the activity name. Under it are bit depth, hole depth (m, one decimal), flow (L/min), standpipe
pressure (kPa), trip tank and pill tank volume (m³, two decimals), and the latest refusal or halt
message. All of it stays in view with the panel closed, so on a phone it shows without opening the
sheet. It is updated every frame.

<img src="docs/phone-panel.png" alt="Phone with the panel closed: the bar reads Drilling ahead: on bottom, rotating and circulating, above the line Drilling: shown 144 times faster than real and the six readouts" width="260">

**Phones and tablets.** One finger orbits, two fingers pan and zoom. Tap *Fly* to look around with one
finger, straight up included, and hold the on-screen arrows or pinch to move. On a narrow screen the control
panel is a bottom sheet (a side sheet on a landscape phone) that starts closed; its bar shows the
current operation in full, wrapping onto a second line when needed (the longest, the setback full
halt, takes three at 390 px wide), and tapping it opens the controls. The 3D view re-centres on the part of the
screen the open panel leaves free, and the camera backs off in portrait so the same width of the
site stays in view. On touch devices the render resolution is capped at 1.5x, shadows use a 2048
map, and if the frame rate stays under 24 fps the resolution steps down (and finally shadows
switch off; the *Shadows* box turns them back on).

## 6. Validation (runs at start-up; 19 checks)

Spatial checks on the scene: well-centre alignment; crown above block at max hoist; block above
top drive; top drive and drill-down elevator above the rotary/deck at min hoist; floor ≈ 8 m;
mast ≈ 48 m with the crown on the water table; racks +X; drawworks −X; tanks −Z; string rotates
about world Y without orbiting; hoist travel clamped; fast line and deadline clear the mast faces.

Procedure checks (headless dry runs, rules applied every 1/30 s tick): string always supported
(made up, in slips or latched); pumps only with the top drive made up; no rotation in the slips or
during pipe transfer; elevator never below the rotary clearance; saver sub never driven into a
tubular; anything latched sits exactly in the elevator; no tubular through the deck, the stump or a
racked stand; no tubular jumps between ticks; catwalk trough above deck height inside the floor
footprint. Runs: one drilling connection; a trip out from reset through its preparation, the stand
above the slips racked and one stand pulled and racked; stand building from reset refused with the
state untouched; one complete stand build inside casing (three joints from the rack through the
mousehole to the fingerboard); and a full cycle (drill until the setback is empty, then trip out until
it is full).

Site checks: the three third-party cabins sit on the pad and do not overlap any other equipment;
both truck routes are swept against every mesh on the pad and must keep more than 0.3 m clear
(currently 1.9 m for the water truck and 1.6 m for the fuel truck).

## 7. Site life

- **Third-party services.** Directional driller office and MWD/LWD unit (satellite dish, radio mast,
  tool rack, cable tray toward the rig) on the driller's side; mud engineer lab with test bench and
  sack pallets beside the mud tanks. Each has its own label and signage.
- **Water truck.** Comes in through the gate, loops the east side of the pad with the spray bar on,
  and drives back out. The wet ground it leaves darkens the gravel and dries out over about 80 s;
  wheel dust is suppressed on wet ground.
- **Fuel truck.** Drives round the rear of the pad to the fuel tank bund, connects a hose and unloads
  for 16 s, turns in the yard and leaves the way it came.
- **Timing.** The first water truck arrives a few seconds after loading; after that a truck arrives
  every 45–120 s, alternating fuel and water. Vehicles keep left and slow for corners and the gate.
- **Livestock.** A mob of 21 cattle around the stock bore (windmill, tank, trough): Droughtmaster,
  Brahman, Santa Gertrudis and Brangus, with two bulls and some calves. Each breed has its own hump,
  dewlap, ears, colour and size. They graze with their heads down, step on a pace at a time, look
  about, lie down to chew the cud (more at night), walk with a four-beat gait and swish at flies.
  Four Australian Stock Horses in the east paddock graze with one fore leg forward, doze with a
  hind leg cocked, wander and sometimes canter off together; a small mob of brumbies is only ever
  seen far out to the south-east. Paddocks are fenced off in logic: animals never enter the pad or
  the road corridor. A mob of red kangaroos lies up in the trees to the north-west by day and comes
  out at dusk to graze until dawn, crawling on all fours with the tail as a fifth leg, sitting up to
  look about and hopping off; three emus walk and peck their way along the west side, now and then
  breaking into a run. The animals are smooth bodies, one instanced mesh per kind with near and far
  versions, in `src/site/animals/`.
- **Birds.** Black kites soar on the thermals from mid morning; galahs, sulphur-crested and
  red-tailed black cockatoos and cockatiels fly over in flocks in the morning and late afternoon;
  a flock of budgerigars wheels in to drink at the bore; Bourke's parrots come down to the water in
  the half light; a pair of brolgas feeds on open ground below the bore all day. They walk with
  their feet planted, stop to dig with the bill, look about, and now and then run into the wind,
  take off, circle and land again. Brolgas have their own skeleton, with a jointed neck, knees and
  toes, and their own random stream (`src/site/animals/brolga.js`); `npm run check` runs
  `scripts/brolga-check.mjs` on them (feet, neck, heading, no snaps, clear of trees and the bore).
  No bird flies low over the pad.
  At night moths and beetles swarm round the floodlights.
- **Wind.** One wind direction drives the windsock, windmill, cloud drift, dust and the tumbleweeds,
  which roll through every 5–20 s on lines that pass either side of the pad.
- **Calendar easter eggs.** On certain days something small changes on site. The visitor's local date
  picks the day. Nothing shows in Live telemetry or with site life off, and nothing in them moves if
  the visitor's device asks for reduced motion. See
  [Calendar easter eggs](docs/easter-eggs.md) for the days and how to preview them.

## 8. Day and night

The clock runs 24 hours in 10 minutes by default (*Day / night cycle*), or set *Time of day* by
hand. The sun rises over the pipe-rack side (+X) at 06:00, peaks at 65° at noon and sets over the
drawworks side at 18:00; at night the same shadow-casting light becomes the moon. Its one shadow
map is refitted to the camera every frame, so a low sun's long mast shadow is drawn to its tip when
the view looks along it, and the pad and rig keep their shadows when zoomed all the way out. Sun shadows come from the pad and the ground within 60 m of its edge. Sky,
horizon haze, fog, clouds and the image-based lighting follow the sun, with a warm glow at dawn and
dusk and stars at night. At dusk the four floodlight towers, the mast and racking-board lights, the
cabin windows and the red crown beacon switch on; the kites and parrots roost and dust dims with the light.

**Night sky.** The site is set near Alpha, Queensland (23.65° S, 146.64° E, Australian Eastern
Standard Time). In the model **north is −Z and east is +X**, so the access road runs south from the
gate and the sun rises over the pipe racks. The stars, Milky Way and moon are the real sky over that
place on a calendar day, turning with the site clock about the south celestial pole, 23.65° above
the southern (+Z) horizon. The day starts as today's date at the site; add `?sky_date=YYYY-MM-DD`
to the address to see another, and the automatic cycle moves on one day at each midnight. Code is in
`src/sky/` (`astro` for the astronomy, `nightSky` for the star layer and moon, `skyChunk` for the
Milky Way and moon in the sky dome). Stars fade toward the horizon, behind the painted clouds, in
twilight, near a bright moon and a little under the rig's floodlights. `npm run check:sky` compares
the computed altitude and azimuth of 74 star positions, the moon and the sun on five dates with the
US Naval Observatory almanac and JPL Horizons, and fails if the sky is mirrored.

| Part | Source | Licence |
|---|---|---|
| 2,865 stars to magnitude 5.5 (`src/sky/starData.js`) | [HYG database](https://github.com/astronexus/HYG-Database) v4.1 by David Nash, from Hipparcos, Yale Bright Star and Gliese. Cut to magnitude 5.5, moved to epoch 2025 and packed by `scripts/build-star-data.mjs` | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); the packed table is shared under the same licence |
| Milky Way (`src/sky/milkyway.jpg`, 1024 × 512) | [Gaia EDR3 colour of the sky](https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection), ESA/Gaia/DPAC, acknowledgement A. Moitinho. Point stars removed with a median filter, black level lifted out, resized | [CC BY-SA 3.0 IGO](https://creativecommons.org/licenses/by-sa/3.0/igo/); the edited image is shared under the same licence |
| Reference positions (`scripts/sky/reference.json`) | [USNO celestial navigation data](https://aa.usno.navy.mil/data/celnav) and [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) | US government works, public domain |

## 9. Live telemetry (external rig control)

The model can be driven by a real rig's data instead of its built-in procedures. Enter the feed
address under *Live Telemetry* and press *Connect* (this also selects *Live telemetry* mode).
Try it without a rig: `npm run telemetry` serves a simulated rig on `ws://localhost:8787`;
`-- --faults` injects a different out-of-spec fault every ~15 s and prints each one.

**Message format.** One JSON object per WebSocket frame (or an array of them), sent at any rate:

```json
{ "ts": 1767225600000, "blockHeight": 12.4, "rpm": 120, "slips": false, "hookload": 720,
  "wob": 110, "torque": 17, "spp": 17500, "flow": 2300, "bitDepth": 1888.2, "holeDepth": 1888.2 }
```

| Channel | Meaning | Internal unit | Also accepted |
|---|---|---|---|
| `blockHeight` | Top-drive saver sub above the rotary table | m | `BPOS`, `blockPosition`, `hookHeight`; ft |
| `rpm` | String rotation | rpm | `rotarySpeed`, `topDriveRpm`, `RPMA` |
| `slips` | Slips set | boolean | `true/false`, `1/0`, `"set"/"out"`, `"in"/"pulled"` |
| `hookload` | Hook load including block and top drive | kN | `HKLD`, `weight`; klbf, t, kdaN |
| `wob`, `torque` | Weight on bit, surface torque | kN, kN·m | klbf, kft·lbf |
| `spp`, `flow` | Standpipe pressure, flow in | kPa, L/min | psi, bar, gpm |
| `bitDepth`, `holeDepth` | Depths | m | `DBTM`, `DMEA`; ft |

Only `blockHeight` is needed to move the model; everything else is optional. Units default to the
internal ones; send `"unitSystem": "imperial"` or `"units": { "blockHeight": "ft" }` to convert.

**Feed settings.** A feed may send two settings in a top-level `config` object, for example
`{"config": {"blockDatum": 1.2, "blockWeight": 310}}`:

| Setting | Meaning | Allowed values | Default |
|---|---|---|---|
| `blockDatum` | Block offset: metres added to the reported block height, to re-zero it | -15 to 15 m | 0 |
| `blockWeight` | Empty-hook weight (travelling block and top drive), used to infer slips | 50 to 1000 kN | 250 |

Both must be finite JSON numbers. Text such as `"3"`, `null`, `true`, lists and objects are refused.
A refused setting is flagged with its name and the previous value stays, whether that is the
default or a value the feed set earlier. A valid setting in the same message still applies. An
accepted setting stays until the feed changes it. Any other setting, and any `config` object under
`data` or `values`, is ignored and flagged.

**Out-of-spec data.** Nothing invalid reaches the model; every case below is flagged in the panel
with the channel, the value and what was done about it.

| Situation | Handling |
|---|---|
| Frame is not JSON, value is `null` / text / NaN | Ignored; the last good value is held |
| Value outside the plausible range (block 75 m, hookload −9999) | Rejected as a sensor fault; last good value held |
| Jump faster than the equipment can move (block +18 m in one sample) | Held back; accepted as a real step only if 3 consecutive samples agree |
| Real value beyond what the model can show (block above the crown-saver limit, reverse rotation) | Clamped to the limit, shown amber, original value in the tooltip |
| Out-of-order or duplicate timestamp | Dropped; a clock that jumps back more than a minute is treated as a feed restart |
| No valid data for 3 s / 10 s | STALE: model holds the block and the bit where they are. LOST: position held, rotation and pumps shown stopped. Reconnects automatically and moves on from where it held, at the block speed limit |
| One channel stops updating | That channel is flagged stale and held; the rest keep running |
| No slips signal | Slips inferred from hookload against the empty-hook weight |
| Slips read SET while the hook carries the string and the string turns | Slips sensor overridden (treated as OUT) |
| RPM reported with the slips set | Rotation is not applied to the string |
| Block height that would drive the top drive into pipe standing in the slips | Top drive held above the pipe |
| Bit depth deeper than hole depth; flow with no pressure | Flagged; hole depth used |
| Block height that would put the bit below the hole (any link state, any mix of depth channels) | Block stopped with the bit on bottom and flagged; the bit never goes below the hole |
| Bit depth or hole depth not sent, or stopped (no sample for 6 s) | The bit moves with the block; the hole deepens only while the model shows drilling with flow and rotation above 0, to the reported hole depth or, with none, an estimate from the feed's block and bit that can fall short (see below) |

**Hole depth and string length when the feed sends no depths.** A reported hole depth sets the hole
as before. With no fresh hole depth, the hole depth is an estimate and can fall short of what the
feed drilled (see Known limitations). It deepens over each spell of drilling by no more than
the feed itself shows being drilled: how far the feed's block has come down since the spell began
or, if the block height is not fresh, how far the reported bit has advanced. With both, the smaller
counts, so one noisy or jumping bit sample cannot deepen the hole for good. (The validator passes a
bit depth sample that differs from the last by up to 6 m/s times the sample interval plus 1 m, so
about 2.2 m at 5 samples a second; a larger jump passes only after three agreeing samples. Either
way the hole goes no further than the block shows, while the block height is fresh.) The model's
block catching up with the feed's is not drilling: if the model's block is above the feed's with
the bit on bottom and no depth reported, as after joining a feed with the slips open, after a
block was held at bottom, or after a low weight on bit reading breaks a spell of drilling, the bit stays on bottom while the block comes down to the feed's height,
and the string length above the floor is shortened to match. The feed never said how much string
is in the hole, so its block height is taken as the better evidence; the panel shows an info flag
that the string length was re-zeroed to the feed's block height. The length in that flag is the
change in the last tick, not the total.

**What the model infers.** Telemetry has no channel for pipe handling, so the model works it out
from the mechanics: with the slips set the string cannot move, so a block that moves away means
the top drive is broken out; a top drive hoisted to the racking board over a floor-height stump
is fetching a stand, which is shown in the elevator, swung in and stabbed; a block that comes
down past a tall stump means that stand was racked back; a string picked up with the block about
1.2 m higher than a made-up connection, with no rotation or pumps, is tripping on elevators. A
change in what stands above the floor (a stand added or racked back, the elevator latching up to
0.35 m from the box, joining a feed with the slips set) changes the string length, never the bit
depth. The
operation line shows the detected rig state (drilling, sliding, connection, tripping,
circulating). Leaving Live mode hands the rig back to the built-in procedures where the feed left
it: nothing jumps, and the operation line goes back to manual control at once, whether the next mode
starts or is refused. A string hanging in the elevator is taken over first: set slips, open the
elevator, lower the top drive onto the box and make it up, pull slips. It then hangs made up on the
hook. A string left in the slips with a stand still standing above the floor is made up, lowered to
connection height and broken out again. If bottom comes first, the lowering stops 0.3 m off bottom
and the string stays made up on the hook with the slips open: no slips, no break-out, and nothing to
take over on the next request. The requested mode, Idle included, starts or is refused only after
that hand-over. If the hand-over still leaves the string off the stump, the request is refused with
a reason and does not start. That happens for a string top out of reach of the top drive, which
Live cannot leave because the block it reports is held below the crown-saver limit, and for a top
so high that the top drive, once made up, cannot lift the bit 0.3 m off bottom under that limit
(slips set at the limit with the bit on bottom).

`rig.live.validator.configure({...})` in the browser console changes any limit, such as
`staleAfterMs`. That route is for developers; a feed cannot use it.

**Browser check.** `npm run check:browser` builds the site, opens `dist/` in headless Chromium and
feeds it HTML through a mocked WebSocket. That part passes when no feed script runs, no feed element enters
the page and the flags show the feed text as plain characters. Run it by hand before merging feed or
panel changes; CI does not run it. It needs a Chromium build: set `CHROMIUM_PATH` to a Chromium or
`chrome-headless-shell` binary, or install one with `npx playwright-core install chromium-headless-shell`.

**Stage 7 panel check.** `npm run check:browser` then runs `scripts/stage7-browser-check.mjs` on
the same build at 1280x720 and at 390x844 with touch. It drives the app's own frame loop on a held
clock through Drilling, pause, Idle, Trip out, Trip in, Build stands and Live, and checks on every
frame that the panel line names the running activity and states its factor times the sim speed,
that it follows each change within 0.5 s of simulated time, and that the readouts match the state to
their shown precision. It also checks the readouts are in view, not clipped, at least 12 px with
contrast at least 4.5 to 1 (panel closed, open and scrolled), that refusals and halts reach the panel
as plain text, and the draw calls at overview, 11:00, shadows on (440 or fewer on desktop, 560 or
fewer on the phone). Passing default runs remove `.stage/7/browser/stage7-browser.json` and its
empty folder; failures, `--keep-out`, or `--out <dir>` keep the report.

**Stage 4 graphics checks.** `scripts/stage4-check.mjs` runs the active stage 4 graphics checks
(`docs/plans/contracts/stage-4.json`). Run it by hand; CI does not run it. Build the branch (and
main when running `startup`, `shots`, `all`, or `longshadow --calibrate`) into separate folders
first (for example `git worktree` and `npx vite build --outDir <folder>`), then:

```bash
node scripts/stage4-check.mjs <check> --branch <branch build> --out <results folder> [--main <main build>]
```

| Check | Criteria | What it does |
|---|---|---|
| `counts` | S4-01 | Draw calls for one held animation frame on the branch, nine desktop presets and phone overview and floor, shadows on and off |
| `hose` | S4-06 | Hose run: geometry kept, ring ends on their end points, memory counts, and no merged original left in the scene (hidden originals are never uploaded or drawn, so memory counts cannot see them) |
| `labels` | S4-07 | Label work while hidden, label positions while shown |
| `seed` | S4-09 | Two fresh loads: every canvas texture and the held frame |
| `startup` | S4-10 | Start-up checks and moved-equipment box rules compared with main |
| `longshadow` | S4-14 | Mast shadow at 17:24 from a check camera; `--calibrate` also measures main with its shadow camera widened |
| `shots` | S4-04 | Before and after shots of every grading view for the art director |
| `all` | all of the above | Each active check in turn |

Five earlier stage 4 criteria that compared against main's pre-stage-7 layout were removed from
`scripts/stage4-check.mjs` once stage 7 checks replaced them (stage 7 contract S7-11):

- **S4-02** (draw calls and triangles vs main): replaced by `S7-12` draw-call limits in
  `scripts/stage7-browser-check.mjs` (440 desktop, 560 phone) and `S4-01` in `counts`.
- **S4-05** (motion and panel toggles vs main): replaced by procedure and motion checks in
  `scripts/stage7-check.mjs` and panel checks in `scripts/stage7-browser-check.mjs`.
- **S4-10 detail text identical to main**: replaced by start-up check name matching in `startup`
  (with S7-11 rewrites mapped) and per-procedure assertions in `scripts/stage7-check.mjs`.
- **S4-10 collectBoxes same boxes as main**: replaced by the moved-equipment box rules in
  `scripts/lib/moved-equipment.mjs` (run by `startup`), which require every box that differs from
  main to belong to equipment stage 7 moved on purpose and match `src/layout.js`.
- **S4-13** (texture-free picture comparison vs main): replaced by `scripts/lib/moved-equipment.mjs`
  for structural geometry and `shots` (`S4-04`) for visual review.

S4-07 reads the label count from `src/labels.js`. Three stage 7 decisions apply to the active
stage 4 checks above:

- **S4-10 moved equipment** (`scripts/lib/moved-equipment.mjs`): every box that differs from main
  must belong to equipment stage 7 moved on purpose (setback and pads, racking board and
  fingerboard, mast V-door face bracing, standpipe, clamps and rotary hose, top drive hose inlet,
  mousehole collar), matched by owning object and tight bounds from `src/layout.js`.
- **S4-10 start-up checks**: every branch check passes, and every check on main is still there,
  matched by name. The two rewritten and renamed under S7-11 (trip out, stand building) are mapped
  from their old names. Checks added since main are printed by name.
- **S4-06** starts from the reset state with the string two joints shorter, still made up. From reset
  the bit is 0.5 m off bottom, and the block may not go lower than that, so the contract travel
  (9.35 to 39.8 m) would not be reachable. Every tick of the run is checked against the simulator's
  own rules.

**Checks rewritten in stage 7 fix round 1.** Each is at least as strict as before unless it says
otherwise, and each was shown to fail with its fault put back:

- *Idle manual hoist* (`scripts/frame-tick-check.mjs`): the owner approved limiting manual hoisting
  to the open-hole trip speed (0.30 m/s) with the string made up and the bit below the shoe, so the
  old rows that expected 3 m/s there now expect 0.30 m/s. This is the one deliberate relaxation of an
  expected value. The check now follows the expected position on every frame at 60, 30 and 10 fps
  with sim speed 4, in open hole up and down, across the shoe both ways, inside casing (still 3 m/s)
  and with no string made up (still 3 m/s).
- *S4-06 hose run* (`scripts/stage4-check.mjs hose`): each leg now has 1,100 steps of 0.1 s instead of
  400, because the block moves at 0.30 m/s with the bit below the shoe. Every step is still checked
  and the same travel is required.
- *Time factor starts* (`scripts/time-factor-starts.mjs`): the hand-set hoist move may take 120 s
  instead of 30 s for the same reason, and the check now fails if the hand-set position is not reached.
- *S7-02 allowed steps* (`scripts/stage7-check.mjs`): the list now matches the contract wording.
  `stopRotation` is gone (the contract never allowed it; it was also never an activity id, so it had
  no effect). The connection activity is allowed only for breaking out the lower connection, and
  only in the mid-stand run between the slips and the top drive break-out; exactly one stand (mid-stand
  run) or none (drilled-down run) may be racked before the first pull.
- *Three-mode switches* (`scripts/stage7-switches3.mjs`): a third mode that never starts, because
  the second mode never reached a safe point, is now a failure instead of a note.
- *Live mirror depths* (`scripts/stage7-check.mjs`, new): Live drilling, Live trip and the whole feed
  cycle compare the model's bit depth and hole depth with the simulator's on every tick. Limits from
  the largest gaps measured on this build (drilling 0.172 m bit and 0.160 m hole; tripping 0.40 m
  bit, 0 hole): drilling 0.25 m for both, tripping 0.5 m bit and 0.05 m hole.
- *Live driver mirrors pulling and racking a stand (trip out)* (`scripts/telemetry-check.mjs`): the
  stage 7 trip out racks the stand above the slips first, so stopping after one racked stand never
  pulled a stand on elevators. It now runs until two stands are racked, through a real pull, and
  requires the string to hang in the elevator in both the simulator and the model.
- *Step label table* (`src/sim/stepLabels.js`, `scripts/stage7-check.mjs`): no label uses `always`
  any more. The nine working steps that did (iron roughneck spin-in and torque, skate push, lowering
  into the mousehole, stabbing in the mousehole, spinning in at the mousehole, lowering the double)
  now test the end position or the turns spun; halts test that the halt message is set. The unused
  `lowerToSlips` is gone. The slug label also checks that the pill tank fell by the slug volume at the
  end of its ramp and hold. Every label must now reach the end of a step in the runs (new runs end in
  a trip tank refill and the three halts of Trip in and Build stands). The self test passes a made-up
  label and a mousehole lowering that stops 0.6 m short through the checker itself and expects both
  to fail.
- *S4-10 moved equipment* (`scripts/stage4-check.mjs startup`, rules now in
  `scripts/lib/moved-equipment.mjs`): the collectBoxes replacement only bounded the moved equipment
  to a region, so racked stands or the rotary hose could vanish or move inside it. A new criterion
  compares each rule with what `src/layout.js` predicts: the count of setback stand, pad, clamp and
  hose boxes, and the position of every stand body and tool joint (0.01 m), finger, board beam,
  clamp, the standpipe and the hose outlet. Main's unchanged mast ring members (rear face at y 34 and
  36, V-door face at y 40) no longer count as moved, so their loss fails. The old criterion is kept.
  The racking board and standpipe predictions were later rewritten to match the parts as now built:
  the board was predicted as one box centred on each whole finger, but each finger is now a steel
  body plus a separate yellow tip box, so a correct board failed. Each part `src/structure.js` and
  `src/layout.js` give (finger bodies, tips, latches, backbones, girders, end plates, gussets, walkway
  frame, brace plates, grating bars by extent and pitch, railing posts, rails and toe boards, knee
  braces: 128 boxes) must now match one box on all six bounds within 0.015 m, and the box count must
  match. The standpipe rule likewise now predicts its 29 parts (riser, jog and standpipe, gooseneck
  elbow, fixed hose end fittings and safety cable, manifold and valves, flow arrows, clamps in the
  column). This is stricter than the old finger centres (0.05 m): deleting one finger, one girder or
  one grating bar, the gooseneck elbow or the fixed hose end fittings, or moving one finger tip
  0.05 m, now fails, as do the earlier faults.
  Fix round 2 closed four edits that still passed: a 0.2 m sideways shift of the rotary hose, a hose
  box of half its length, a deleted mousehole collar and a deleted ground run pipe at the standpipe.
  The hose rule now predicts the whole hose box from the shared sag rule (`src/hoseSag.js`), the hose
  end points at the reset hoist position, its radius and its 48 rings, and the built box must match
  on all six sides within 0.02 m (before: one point inside the box with 0.3 m to spare, still kept).
  The mousehole rule now predicts its two boxes (scabbard sleeve and yellow collar) from
  `L.mousehole` and `L.mouseholeCollarTop`, and the ground run rule its three (the pipe along the
  centre panel to the riser and a corner ball at each end) from `src/layout.js` and the ground run
  numbers in `src/rig/mudSystem.js`, each within 0.015 m and with the count. Nothing was loosened.
- *Pill tank over several trips* (`scripts/stage7-tank-check.mjs`, new): three trip out and trip in
  cycles without a reset, a trip out stopped part way through the slug and restarted, and a restart
  from a state saved part way through the slug. The pill tank must stay between 0 and 3.0 m³ on every
  tick and every slug must take 3.0 m³ within 5%. It failed before the slug was mixed again
  (the pill tank reached -6.0 m³ in three cycles).
- *S7-08 measured clearance* (`scripts/stage7-clearance.mjs`): the rotary hose now uses the view's
  sag rule from `src/hoseSag.js` and its length and least sag from `src/layout.js`, with 48 points as
  the view draws it, instead of a copy with 26 m and 2.0 m typed in and 32 points. Every run also
  measures, on every tick, the clear lane between the tool-joint surfaces of the racked stands either
  side of x = 0 and fails below 1.3 m. Before, a racked stand moved into the centre lane (inner slot
  at x 0.25 or -0.25) passed all 7 runs; only the static slot rule in `npm run check` caught it. Now
  5 of the 7 runs fail. Nothing in the old measurement was removed.
- *S7-08 clearance, hose fittings* (`scripts/stage7-clearance.mjs`): the standpipe now includes the
  steel gooseneck elbow from `src/structure.js` in place of the single straight gooseneck segment, the
  rotary hose includes its end fittings (coupling, hammer union, safety clamp and cable) at both ends,
  and the top drive includes the end fittings that ride on it. A new line measures every mover against
  the elbow and fittings alone, and the top drive fittings against the mast, stands, fingerboard,
  racking board and guide rails, across every run, and fails below 0.03 m. Stricter: the measured
  parts only grew.

**Checks added in stage 7 fix round 2.** *String speed from any start*
(`scripts/stage7-string-speed.mjs`, in `npm run check`): every mode is started from reset, from 10
seeded Live hand-backs (trip and cycle feeds), from those hand-backs followed by Idle manual
hoisting, and from Idle manual hoisting after drilling, at reset and part way through a trip out,
then run again after an Idle stop without a reset. On every tick with the string on the hook (made
up or in the elevator) q and bit depth stay within the S7-06 string limit times the factor shown for
that tick (factor 1 for Idle, shown in real time), within 2%. A pick-up or pulling label never lowers
the string and a running, washing down or tagging label never raises it; slips and elevator steps
move the string at most 0.3 m each (an allowance capped, not exempt); the string is never lowered
onto bottom outside drilling and tagging. It failed before the fix: after a Live hand-back or a
manual hoist the trip out preparation lowered the string as far as 28 m under "Pick up off bottom to
connection height" and "Pick up circulating to slip height plus one stand". The trip out
preparation now lowers the string from above at the running limit under "Lower the string to
connection height" or "Lower circulating to slip height plus one stand", pumps on. `npm run check`
also has a new run (trip out after a manual hoist to the top) so the new label's end condition is
evaluated.

*Interrupted hand-over* (`scripts/stage7-handback.mjs` part 3, new): after seeded Live hand-backs
that need hand-over steps, a second request (every other mode, Live, the same mode again, or Reset)
lands at every hand-over step, sometimes with a third a few ticks later. The string must stay held
and within the limit on every tick, the last request must win, and no built-in program may start
with the string in the elevator or with its top off the stump. It passed on the code before this
change: a request during the hand-over only replaces the pending mode, which starts when the
hand-over ends with the string made up or in the slips at the stump. Fix round 3 removed the one
exemption it had (a lowering stopped 0.3 m off bottom with the string free in the slips just above
the stump): the hand-over now ends made up on the hook there, so no program starts off the stump.

**Checks added in stage 7 fix round 3.** *Hand-made Live feeds* (`scripts/stage7-handmade.mjs`,
part 1 in `npm run check`, part 2 in `npm run check:switches`): Live is driven through the real
validator and driver by feeds written in the check, to leave a seeded sweep of states: string top
from below the stump to the highest Live can leave free in the slips (39.3 m: the crown-saver limit
less the saver sub, broken out by lowering the block 0.65 m), bit on bottom to about 43 m off, the string made up
(slips open or set), free in the slips or in the elevator (slips open or set), and the setback
empty, part full or full. Each mode is asked for, then asked for again once it has ended or been
refused. On every tick the bit stays in the hole and the S7-01 depth rules hold, the string is held,
and outside Live it moves within the S7-06 limits. After a hand-over the string needs no further
hand-over, or the mode is refused, and a second request repeats none. A hand-over that ends made up
leaves the bit at least 0.3 m off bottom: taking that margin out of the lowering fails this check
(it passed every other check). Every refusal names a mode that starts from the same state,
including after a trip out to a full setback, 240 or 420 s of the simulated trip feed, then Idle.
The 0.8 m break-out lift and the 0.65 m break-out drop at the crown-saver limit are the check's own
values (the driver reads a move of more than 0.6 m with the slips set as a break-out), not layout
values. Fix round 4 adds two checks to the same script. A string top out of reach of the top drive,
built directly, must be refused with the out-of-reach reason for every mode, with nothing moved
(HM-8: removing the end-of-hand-over guard and the out-of-reach return fails it). Trip out after a
hand-over must not lower a made-up string to less than 0.3 m off bottom (HM-9).

**Checks added in stage 7 fix round 4.** *Live feed sweep* (`scripts/stage7-livefeed.mjs`, 40 seeded
feeds in `npm run check`, 200 more with another seed in `npm run check:switches`): Live is driven
through the real validator and driver by seeded feeds that send, leave out, start or stop bit depth
and hole depth in every pairing; report the slips, leave them to hookload or send neither; join at
any block height with the slips set, open or unknown; lower onto bottom at 0.1 to 5 m/s, sometimes
with the feed stopping as the bit reaches bottom; drill, make connections (a stand from the setback,
or pipe added with no stand seen), rack stands back and trip on elevators; go stale or lost at
random moments, mid-move included; and send bit depth noisy, jumping or deeper than the hole and
hole depth rising, falling or jumping. Feeds start from reset, after drilling, part way through a
trip, with a full setback or with an empty one. Live is then left and each mode is asked for twice.
On every tick the S7-01 depth rules hold and the bit is never more than 0.001 m below the hole, the
string is held, the bit does not move while the string is in the slips, and a stale or lost link
holds the block and bit; outside Live the S7-06 limits hold, and each request starts or is refused
naming a mode that starts. The check prints how many feeds reached each situation. It failed before
the fix: joining with the slips set and no bit depth put the bit 9.85 m below the hole, a racked
stand or added pipe moved the bit 28.5 m, and the block kept moving after the link went stale.

None of the checks changed in the move of loose values into `src/layout.js` (tag and pick-up speeds,
Live link tilt, the riser position, the sequencer tick) or in deriving the open mast face from the
layout. A tick by tick state trace of every program and of Live drilling and tripping from reset, and
a hash of the built mast and mud system geometry, are identical before and after.

`hose`, `labels`, `seed` and `longshadow` need only `--branch`. Every check also fails on an
uncaught page error. Each prints PASS or FAIL per criterion with the measured value, writes JSON
and pictures to the results folder, serves only on 127.0.0.1 and exits 1 on any failure. Software
rendering is slow: `all` takes about 90 minutes. Set `CHROMIUM_PATH` as for the browser check.

`npm run smoke` adds two stage 4 checks that need no browser. *Merged originals removed* looks
under every merged mesh's owner for a mesh whose box and placement match a part recorded in the
merged mesh, visible or hidden, and repeats the search with every panel toggle off; parts hidden on
purpose are never merged, so they cannot match. *Sun shadow at maximum zoom* runs the app's own
shadow fit (`src/sunShadow.js`) for 1,800 cameras at the orbit controls' maximum distance (five
times of day including 17:24 and night, panned targets, desktop with and without the panel, phone
portrait) and fails if any pad or mast point in view falls outside the sun's shadow camera.

## 10. Known limitations

- Animation time is accelerated (drilling 0.8 m/s); the drawworks drum turns at a quarter of its true 10-line speed so it reads at 60 fps.
- Thread make-up advance (≈0.1 m) is not modelled; the derrickman and floor crew are implied by the motion, not modelled as figures.
- The drill string below ground is a fixed 95 m visual. The simulator tracks bit depth and hole depth, but there is no hookload or torque.
- Over-crown drilling-line wraps are straight links rather than arcs.
- Draw calls for one frame at the Overview preset, 11:00, pixel ratio 1, counted with `node scripts/stage4-check.mjs counts` (shadow pass and main pass): 403 with shadows on and 233 with shadows off at 1280x720 (4096 PCF soft shadow map); 456 with shadows on and 228 with shadows off at 390x844 with touch (2048 PCF shadow map).
- The directional-drilling side is surface kit only (DD and MWD cabins); there is no well path, survey or toolface display.
- Live telemetry animates the hoist, rotation, slips, pumps and stand handling at well centre. The catwalk, mousehole and iron roughneck are not driven by the feed, and trip-in on elevators is shown as made up to the top drive until the block geometry says otherwise.
- **Live hole depth falls short when the feed sends no hole depth.** With no depths sent, or only bit depth, one weight on bit reading of 15 kN or less can end a spell of drilling, and the hole loses the ground the model's block had still to cover. In tests, normal sensor noise left it 0.3 to 0.4 m short over 10 m, and one low reading in five left it 16 to 27 m short over 67 m. If block height stops while bit depth keeps coming, the hole can stop deepening: in the worst test it gained 0.14 m while the feed drilled 9.8 m. Send `holeDepth` to avoid this.
- With no fresh block height or hole depth, one wrong bit depth reading can deepen the hole by up to about 2.2 m for good.
- In Live with no depths sent, the block can be held with the bit up to 0.17 m off bottom and no flag shown.
- In Live near the floor, the links tilt to clear it and the elevator can be drawn up to 0.78 m away from the string it is holding. Raising the block from there can straighten the links in one frame. Starting the pumps with the string in the elevator can move the string top 1.15 m in one frame.
- A fault that persists (for example a block-height sensor reading feet as metres) is accepted after three agreeing samples, then clamped if it leaves the model's travel.
- Stand building assumes a deep, cased mousehole that takes a double; rigs with a single-joint mousehole build doubles only.
- Animals and trucks are low-poly and do not react to each other; only one truck is on site at a time. On Driftmas the trucks do give way to the ute and trailer on the access road.
- Livestock and tumbleweeds roam mostly outside the area that casts sun shadows (the pad and 60 m around it), so they use simple blob shadows.
