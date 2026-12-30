[Docs home](../README.md) › Plans › Plan 0002: stage 7 part B

# Plan 0002: stage 7 part B, floor tools and surface equipment

> **Type:** Reference (plan) · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-28 · **Owner:** @kevyn

**Status: draft, waiting for the owner.** Nothing is built until the owner approves this plan and its budget.

Part B is split into two stages, each with its own contract, PR and pass gate. B1 fixes what the owner saw on the live site. B2 builds the surface equipment in section 7c of [spec 0004](../specs/0004-drilling-accuracy.md).

## B1: floor tools

### Faults

| Fault | Cause |
|---|---|
| The stand passes through the open elevator | The elevator opens away from the racking board, so the stand crosses its closed side by up to 0.16 m, both picking up and racking back |
| The slips don't look like slips | They are three separate blocks that slide in and out |
| The iron roughneck looks like a bunch of blocks | It is built from plain boxes, and its arm changes length by stretching one box |
| No hydraulics can be seen working | No cylinder, rod or hose moves on the slips or the roughneck |

Part A's clearance check missed the first fault because it never compared the handled pipe with the elevator.

### Work

1. **Elevator:** make it open toward the stand it is catching, and time the gate so pipe enters and leaves through the opening. In a trial, turning it round cut the overlap from 0.157 m to 0.007 m on the way in, but the gate still touched the pipe by up to 0.024 m while closing. The ring size and gate path need work too. The mousehole and catwalk pick-ups must still clear.
2. **Slips:** tapered, hinged segments with gripping dies and handles that sit in a matching bowl, lifted and set by a visible actuator.
3. **Iron roughneck:** a recognisable machine with a jointed or telescoping arm, a spinner, and upper and lower wrenches with jaws that close on the tool joints.
4. **Hydraulics:** cylinders whose rods extend and retract with the part they drive, and hoses that stay attached at both ends. This covers the roughneck, slips, elevator gate and link tilt.

The step order, times and rig rules from part A stay the same.

### Draft pass criteria

| Id | Pass when |
|---|---|
| B1-1 | Handled pipe never overlaps either half of the elevator, on any tick, in every built-in program. The check fails on the part A build |
| B1-2 | The elevator is closed round the pipe before it carries any weight |
| B1-3 | When set, the slips touch the pipe and the bowl. When pulled, they clear the tool joint |
| B1-4 | The roughneck jaws touch the tool joints while gripping and clear them while travelling |
| B1-5 | Every cylinder keeps its barrel length, its rod stays inside the barrel, and both ends stay on their pins |
| B1-6 | In close-up views, a grader who has not been told what they are can name the slips and the roughneck, and point to a cylinder working |
| B1-7 | Part A's checks still pass, and draw calls stay within 440 on desktop and 560 on phone |
| B1-8 | The owner accepts a close-up of each part before B2 starts |

The locked criteria are in [contracts/stage-71.json](contracts/stage-71.json). The table above is the draft they came from.

### Checks changed in B1

No check was removed, and no limit was raised. Every check B1 added or rewrote:

| Check | Change | Why |
|---|---|---|
| `scripts/stage7-clearance.mjs` | The roughneck comes from `src/sim/roughneckShape.js` instead of its own three capsules. Only the parts that close round the pipe are exempt from handled pipe, and only while `roughneckGrip` is above 0, where before every roughneck part was exempt whenever the roughneck was off its park | The check must measure the drawn roughneck (B1-08). The exemption is narrower, not wider |
| `scripts/stage7-clearance.mjs` | The old elevator box (0.88 by 0.24 by 0.62 m) is replaced by the primitives of `src/sim/elevatorShape.js`, and the links come from `linkEnds` (ears at 0.33 m from the centre, not 0.42 m) | The check measures the drawn elevator and links (B1-01, B1-08) |
| `scripts/stage7-clearance.mjs` | The hose inlet mount (gooseneck pipe, flange collar and lug bracket, dee15b7) is a new obstacle and a new mover with the top drive | It is drawn, so it is measured |
| `scripts/stage7-clearance.mjs` | The door and link tilt hydraulics are new movers against every obstacle | B1-05 |
| `scripts/stage7-clearance.mjs` | Groups and roughneck primitives whose bounding spheres are more than 0.08 m apart (0.25 m inside `primDist`) report the sphere gap. Two near groups open the larger against the other whole, and a ring against a group is covered once (305543b) | Run time (2525 s down to about 1110 s). A sphere gap is a lower bound, so every figure the report prints above 0.08 m is a lower bound, not the true gap. Every limit is 0.03 m or less, so no pass or fail can change |
| `scripts/stage7-clearance.mjs` | A distance that is not a finite number fails the run and is counted, instead of dropping out of `Math.min` | A NaN from a zero-length segment used to pass (L2) |
| `scripts/stage7-clearance.mjs` | Each run must reach its end state: setback empty, setback full, back on bottom, setback full again, 12 switches handled, 4 Live connections or 4 Live stands racked | A run that stopped early used to pass on the ticks it measured (L3) |
| `scripts/telemetry-check.mjs` | Calls `tickHandler` on every Live tick (c2fc170), as the controller does | The Live mirror must turn the pipe handler as the app does, or it simulates a different rig |
| `scripts/stage71-slips.mjs` | The run list, pipe pieces and distances moved to `scripts/lib/stage71-runs.mjs`, shared with the roughneck and hydraulics checks. `npm run check:slips` sets a 2 GB heap | One copy of the runs. Node sizes its default heap from free memory, so on a busy machine the slips check could stop at about 1 GB (it needs about 1.05 GB) |
| `scripts/stage71-roughneck.mjs`, `scripts/stage71-hydraulics.mjs` | New (B1-04 to B1-06). With `--only`, the 0.05 m rod travel rule applies to every rod whose driven part moves 0.05 m or more against the cylinder foot in the runs measured | Before, `--only` waived the travel rule, so a frozen door cylinder was caught only by a 0.0011 m pin drift |
| `scripts/stage71-elevator-view.mjs` | Also compares the drawn roughneck and hydraulics with their shapes and checks roughneck mesh scale. Drives one rig through a reset, a mode switch and a loaded state and compares every drawn part with its shape after each update, and checks that a still frame rebuilds nothing | B1-04, B1-05, and the views now skip rebuilding when nothing they read changed |
| `scripts/stage71-live-hoist.mjs` | New. The Live block height on every tick of Live drilling and Live trip (seed 7) must equal main's, recorded from be17ff7 in `scripts/data/live-hoist-main.json` | The contract keeps the hoist path; 305543b's Live driver held the block while the doors closed |
| `scripts/stage71-live-unlatched.mjs` | New (fix round 2). Live trip, seed 7, with the plain feed and with the feed changed at the first pick-up: block 3 m higher, 0.2 m lower, 5 m lower, feed stopped, mode changed. A stand carried by the elevator must be latched with the doors 0.999 closed, and a stand not yet held must not move from where it was taken (1e-6 m) | In 580d427 the open elevator carried the stand: 2.38 m off the deck with the block 3 m higher, 0.25 m into it with the block 0.2 m lower. Every case fails there |
| `scripts/stage71-live-unlatched.mjs` | Rewritten (fix round 3). Live drilling and trip, seeds 7 and 11: the plain feed; double and triple rate, the block reading 0.10 m high and a 0.3 m square wave on the block, all from the first take; and block 3 m higher, 0.2 m lower held, 5 m lower, feed stopped, link lost, mode change and reset, each at the take tick, doors 0.3 and 0.7 closed, latched and (drilling) swinging. On every tick: the rules above, every elevator part 0.010 m or more from the string and any stand (closed faces may overlap 0.002 m), and the 5 degree a tick turn. Over the run: takes, holds and returns counted; no take within 1 s of a return; no drilling connection with no stand carried; setback count against the feed's; every plain case takes and holds a stand | In 1b2797c the stand was taken and put back on every tick at double rate (441 takes, 0 held), and the elevator body went 0.063 m into the string. The old check passed with no stand ever held |
| `scripts/lib/elevator-gap.mjs`, `scripts/stage71-elevator.mjs`, and the slips, roughneck, hydraulics and clearance checks | One part-to-pipe loop (`partGapWith`) for clearance and B1-01. Any primitive distance that is not a finite number fails, in every check | `g < best` is false for NaN, so one NaN primitive used to drop out of a part's minimum |
| `scripts/lib/moved-equipment.mjs` (S4-10) | The pipe handler ear rule reads `handlerEarParts()`, the list the view draws, instead of a hand copy | A check must not keep its own copy of a shape |
| `scripts/lib/moved-equipment.mjs` (S4-10) | `SLIPS_MAT` names the bowl and cylinder mount material `galv` instead of `sub` (1b2797c) | The rule's material table copies the names the view uses, and the view changed them to pale galvanised steel. Mesh counts and limits are unchanged |
| `scripts/lib/moved-equipment.mjs` (S4-10) | A rule for each part B1 changed. Each branch mesh box is predicted from the shared shapes and matched within 0.005 m; the regions are the parts' travel; main's boxes in each rule are counted against main's code; the rotary bushing rule covers the bushing torus alone; and a rule for removed equipment may hold no main box still on the branch. One rule covers the top drive hose inlet gooseneck and bracket | B1-08 allows it. The gooseneck collar box was outside every rule before B1. Deleting main's trim ring, or moving a slips box 1.2 m from the well, passed the 305543b rules and now fails |

305543b's commit message says the capsule distances are the same, so no figure changes. That is
wrong: figures above 0.08 m became lower bounds, as the row above says. Its passes and fails are
right. The commit is left as it is.

## B2: surface equipment

1. Move the accumulator away from the well and add a remote panel in the driller's cabin.
2. Add the kill manifold, mud-gas separator, flare line and flare pit. Connect the choke and kill lines at both ends.
3. Add the trip tank, pill tank, mixing hopper and cuttings discharge at the shakers. The trip and pill tank levels match the panel.
4. Add the safety valve, mud bucket and thread compound on the drill floor.

The well control equipment is there to be seen, not operated. Kicks and shut-in stay out of scope.

Criteria come from D9, D11 and D12 in spec 0004, plus clearance to trucks, walkways and other equipment. Distances use a published source or are marked as assumptions.

## Budget

### What earlier stages used

Output tokens for all helpers. Time runs from the first helper starting to the last one finishing.

| Stage | Tokens | Time |
|---|---|---|
| 1 | 0.50M | 3.7 h |
| 4 | 3.87M | 23.8 h |
| 7A | 8.59M | 39.7 h |

What drove the cost of 7A:

- Scoping and contract: 1.57M.
- The first build job: 1.68M, against an average of 0.17M for the next five.
- Fix jobs: 14, averaging 0.16M and about 1.1 h each.
- Grading: 5 rounds, averaging 0.45M and about 1.5 h each.

### Part B

| Item | B1 tokens | B1 time | B2 tokens | B2 time |
|---|---|---|---|---|
| Scoping and contract | 0.25M | 0.8 h | 0.40M | 1.2 h |
| Build jobs | 4 jobs, 0.70M | 3.8 h | 6 jobs, 1.05M | 5.7 h |
| First grading | 0.45M | 1.5 h | 0.45M | 1.5 h |
| One fix round and regrade | 0.90M | 4.7 h | 1.05M | 5.7 h |
| Gaps between jobs | | 2 h | | 3 h |
| **Expected** | **2.3M** | **about 13 h** | **2.95M** | **about 17 h** |
| Second fix round and regrade | 0.90M | 5 h | 1.05M | 6 h |
| **Cap** | **3.2M** | **about 18 h** | **4.0M** | **about 23 h** |

Together: 5.25M tokens and about 30 hours expected, with a cap of 7.2M and about 41 hours. Waiting for owner decisions is extra. These are estimates from one project, and the look of B1 is the least certain part.

The figures rest on these assumptions:

- **Scoping is cheaper than 7A's 1.57M.** The B1 faults are already traced, and B2 has an agreed equipment list.
- **No job repeats 7A's 1.68M first job.** The job limit below is there to stop that.
- **Two fix rounds are enough.** 7A used four and still failed one criterion, so reaching the cap is a real possibility.
- **Helpers only.** The orchestrator's own tokens are extra. They came to about 0.66M for stages 1, 4 and 7A together.

### Limits

- Each stage stops at its cap or after 2 fix rounds, whichever comes first, and goes back to the owner.
- No build job is given more than 0.25M tokens. Larger work is split first.
- At half the cap with nothing ready to grade, the owner is told and scope is cut.

### Later stages

The existing caps, with time at 7A's rate of about 0.22M tokens an hour. Each is quoted again before it starts.

| Stage | Cap | Time at the cap |
|---|---|---|
| 5a | 4M | about 18 h |
| 5b | 8M | about 37 h |
| 6 | 6M | about 28 h |
| 2 | 3.2M | about 15 h |
| 3 | 3.2M | about 15 h |

## Not covered

- Real frame rates and phone feel, which need the owner's devices.
- Sign-off by a qualified driller.
- The Live mode faults moved to stage 2.

## See also

- [Spec 0004: drilling accuracy](../specs/0004-drilling-accuracy.md): the equipment list and pass criteria.
- [Plan 0001: six-stage improvement](0001-six-stage-improvement.md): stage order and gates.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
- [Plan 0001: six-stage improvement](0001-six-stage-improvement.md)
<!-- backlinks:end -->
