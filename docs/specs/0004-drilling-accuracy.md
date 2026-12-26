[Docs home](../README.md) › Specs › Spec 0004: drilling accuracy

# Spec 0004: drilling accuracy

> **Type:** Reference (spec) · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-25 · **Owner:** @kevyn

**Status: scope approved, details in draft.** On 2026-12-24 the owner approved this as stage 7, to run after stage 4 and before stage 5. Simulation changes and new rig equipment are allowed. No code is written yet. On 2026-12-25 the owner split the stage: part A builds sections 7a and 7b with the time compression line, and part B builds the surface equipment in 7c. Where this spec and the [stage 7 contract](../plans/contracts/stage-7.json) differ on part A, the contract holds.

## Problem

A desk review against published sources found that the connection steps and pipe handling closely match a published top drive manual, but tripping does not match real practice.

| Id | Fault | Where |
|---|---|---|
| A1 | Trip out has no circulating clean, flow check, slug, trip tank or hole fill | `tripOutProgram` |
| A2 | Switching to Trip out or Build stands part way down a stand lowers the string about 14 m with the bit on bottom | `toSlipsAndBreakOut` |
| A3 | There is no trip in. Drilling mode drills racked stands down again as new hole | `drillingProgram` |
| A4 | Building stands leaves the string in the slips with the pumps off for up to about 30 minutes | `buildStandsProgram` |
| A5 | Pipe is pulled at 3 m/s with no trip speed limit | `layout.js`, `tripOutProgram` |
| B1 | A stand drills in 13 s and a connection takes 51 s, and the screen does not say time is compressed | `ui.js` |
| B2 | Stands rack on the opposite side to the V-door | `layout.js`, `mast.js` |
| B3 | The accumulator sits about 5 m from the well, under the substructure | `wellControl.js` |
| B4 | The choke manifold leads nowhere and the kill line ends in mid-air | `wellControl.js` |

## Owner decisions, 2026-12-24

- Drilling accuracy comes before the crew, scenery and motion work.
- The current rig is not a real model. Move whatever is needed to make it right.
- Other rig models will be built later.
- No kick or shut-in yet.
- Training sign-off is handled separately and is not part of this stage.

## What changes

**7a. Depth and procedures (builder).**

1. Track bit depth and hole depth. The bit can never go below the bottom of the hole.
2. Part way down a stand, Trip out and Build stands pick up to a safe connection height. They never run down onto bottom.
3. Trip out starts with circulating clean, pumps off, a flow check, a slug and lining up the trip tank. The trip tank level falls as steel leaves the hole.
4. A new Trip in mode runs racked stands to bottom, fills the pipe, breaks circulation, then washes the last stand down. Drilling starts only when the bit is on bottom.
5. Stands are built only with the bit inside casing or out of the hole.
6. Pulling and running speeds have their own limits. The empty elevator may move faster.
7. Pumps ramp up and down. Standpipe pressure is bled to zero before the top drive is broken out.
8. A quiet line in the panel states the time compression for the current activity. It is always there, so it never pops up.

**7b. Racking side (builder).**

1. The setback, fingerboard and racking board move to the V-door side.
2. Stands rack either side of a clear centre lane. The catwalk, mousehole and iron roughneck keep their paths.
3. The top drive guide rails stay opposite the V-door.
4. The derrickman's reach, link tilt, collision checks and live telemetry stand handling follow the new side.

**7c. Equipment (builder).**

1. The accumulator moves away from the well, with a remote panel in the driller's cabin.
2. Add a mud-gas separator, a flare line and flare pit, and a kill manifold.
3. Add a trip tank, a pill tank, a mixing hopper and a cuttings discharge at the shakers.
4. Add a safety valve, mud bucket and thread compound on the drill floor.

The well control equipment is there to be seen. It is not operated in this stage.

## Room for more rigs

Dimensions, positions, limits and speeds stay in `src/layout.js`. New code must not hard-code them, or assume which side stands rack on. Choosing between rig models gets its own spec.

## Pass criteria

Draft. `qa-tester` challenges these before the contract is locked.

| Id | Pass when |
|---|---|
| D1 | Bit depth never exceeds hole depth at any step, including mode changes at 50 seeded random moments |
| D2 | Trip out runs its preparation steps in order before the first stand is pulled |
| D3 | The trip tank falls by the steel volume of each stand pulled, within 5% |
| D4 | After a trip out, hole depth does not change until the bit is back on bottom |
| D5 | Stand building never runs with the bit in open hole |
| D6 | The string never moves faster than its limit with the bit in open hole |
| D7 | Standpipe pressure is zero at every top drive break-out |
| D8 | No pipe, link or top drive part passes through a racked stand, the fingerboard, the catwalk or the mousehole pipe in any mode |
| D9 | Every well control and mud line starts and ends on equipment |
| D10 | The time compression line matches the running activity in every mode |
| D11 | Every step label names only what the simulator does |
| D12 | Existing rig rules and telemetry checks still pass, with none removed or loosened. The stage 4 draw-call budgets still hold |

## Assumed values

Circulating time, flow check time, trip speeds, casing depth and equipment distances vary between rigs and regions. Each one gets a published source or is marked as an assumption in the code and the README.

## Out of scope

- Kicks, shut-in and well control drills.
- Casing, cementing and BOP tests.
- Back-reaming and directional surveys.
- Extra rig models.
- Crew figures, which are in [spec 0003](0003-site-life-and-safety.md).
- Training sign-off.

## See also

- [Spec 0002: photoreal picture](0002-photoreal-picture.md): look, budgets and grading views.
- [Spec 0003: site life and safety](0003-site-life-and-safety.md): crew, incidents and easter eggs.
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md): stage order and gates.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md)
- [Plan 0002: stage 7 part B, floor tools and surface equipment](../plans/0002-stage-7b.md)
- [Spec 0002: photoreal picture](0002-photoreal-picture.md)
- [Spec 0003: site life and safety](0003-site-life-and-safety.md)
<!-- backlinks:end -->
