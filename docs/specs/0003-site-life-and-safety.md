[Docs home](../README.md) › Specs › Spec 0003: site life and safety

# Spec 0003: site life and safety

> **Type:** Reference (spec) · **Audience:** owner, developers and agents · **Last reviewed:** 2026-12-28 · **Owner:** @kevyn

**Status: partly built.** The owner set the direction on 2026-12-24. Site life is in: day and night, traffic, wildlife, weather and the calendar eggs run under the site switch, and the Driftmas road-user rule gives trucks way. Crew positions and the response to each incident wait for stage 7 in [spec 0004](0004-drilling-accuracy.md), which moves equipment and the racking side.

## Owner's direction

- The agents decide what the crew, wildlife, weather and scenery do.
- The drilling operation must work as a real one does. The simulator will be used in training.
- Site life must not interfere with production.
- Unsafe behaviour is always punished in the scene. Example: a fire is put out, then the crew who caused it are escorted to the office and leave the rig for good.
- Calendar easter eggs are included.
- Everything happens naturally, like a real crew at work. Nothing takes focus from the drilling or the camera.
- Captions sit behind a flag that is off by default.
- Anzac Day is marked with its traditions, two-up included. Reverence and celebration go together.

## Rules

1. **One-way link.** Site life reads the rig state and never writes to it. Drilling steps, timing and numbers are the same with site life on or off.
2. **No unsafe act without a consequence.** An incident is one sequence that cannot stop half way: act, stop, make safe, escort, office, departure.
3. **The unsafe act is never the joke.** No injuries are shown.
4. **Incidents stay off the drill floor and away from the well.** A real rig would stop work for a fire or a red zone breach there, so showing drilling carry on would teach the wrong lesson.
5. **Only the people who caused it are punished.** Anyone who reports a hazard or stops a job is thanked.
6. **Live telemetry mode shows no incidents or eggs,** so nobody mistakes one for a real event.
7. **Nothing asks for attention.** Site life never moves the camera, opens a panel, pops up a message, plays a sound or highlights itself. It happens at normal working pace, whether or not anyone is looking.

## Normal crew work

| Who | What they do |
|---|---|
| Driller | Stays at the controls in the driller's cabin |
| Floor crew | Stand clear while gear moves, step in only when the step needs them, then step back |
| Derrickman | At the racking board when stands are handled, tied off. Checks pumps and tanks at other times |
| Mud engineer | Samples at the shakers and tanks, then goes back to the lab |
| Leasehand | Housekeeping, washing down, moving pallets, spotting for trucks |
| Mechanic or electrician | Rounds of the generators and pumps |
| Toolpusher | Walks the site, talks to the crew, runs the response to an incident |
| Everyone | Hard hat, glasses, gloves, boots and high-visibility clothing outside. Uses the walkways. Breaks and handover happen at the crib hut |

## Incidents

One at a time, minutes apart. They run in all built-in modes except on `gentle` and `solemn` days.

| Incident | Made safe by | Consequence |
|---|---|---|
| Smoking outside the smoking area starts a small bin fire near the offices | Alarm, area cleared, trained person uses an extinguisher, fire watch stays | Escorted to the office, then driven off site for good |
| Hot work without a permit sets rags alight at the workshop | Same as above | Everyone who took part is escorted to the office and leaves for good |
| Walking under a load being lifted at the pipe racks | Spotter stops the lift, load is lowered, area cleared | Escorted to the office and leaves for good |
| Speeding on the pad | Stopped by the spotter, vehicle parked, keys handed over | Driver escorted to the office and leaves as a passenger |
| No hard hat or glasses outside | Stopped at once and sent out of the work area | Escorted to the office and stood down for the shift. A second time, leaves for good |
| Using a phone while walking through a work area | Stopped and moved to a safe spot | Escorted to the office for a warning and stood down for the shift |

The fire response follows this order:

```mermaid
flowchart LR
  A[Unsafe act] --> B[Alarm and stop]
  B --> C[Area cleared]
  C --> D[Fire out and watched]
  D --> E[Escort to office]
  E --> F[Leaves through the gate]
  F --> G[Replacement arrives and is inducted]
```

The scene tells the story by itself. An optional caption can name the unsafe act, the rule broken and the result. It sits behind the `siteCaptions` flag, which is off by default. The person who left does not come back in that session.

## Environment

- Dust, wind and heat haze build through the day. A dry storm may pass on the horizon with no effect on the rig.
- Wildlife stays off the pad and out of the truck routes, and never changes rig state: a mob of Droughtmaster, Brahman, Santa Gertrudis and Brangus cattle at the stock bore, Australian Stock Horses in the paddock with brumbies only in the distance, red kangaroos out at dusk and dawn, emus along the west side, flocks of native birds on their own hours, and insects round the floodlights at night. The animals are smooth instanced bodies, one draw call per body plan with a near and a far version, in `src/site/animals/`.
- Mud, cuttings and exhaust show only where a working rig has them. Stage 7 settles the equipment those places depend on.
- Litter is rare. A leasehand picks it up.

## Calendar easter eggs

The date engine and tone rules are in the [calendar-easter-eggs skill](../../.agents/skills/calendar-easter-eggs/SKILL.md). It uses the Australian catalogue without Friday the 13th, because bad luck is the wrong lesson about safety.

29 of the 33 days are built, without crew. R U OK? Day, World Mental Health Day, Movember and Remembrance Day's minute wait for crew. The table below is the full target, so some of its props are still to come, and props for the crib hut sit at the offices until there is one. [Calendar easter eggs](../easter-eggs.md) lists what each day shows.

| Day | On site |
|---|---|
| Christmas | Lights on the crib hut, a small tree at the office, tinsel on a ute |
| New Year | Distant fireworks from the station homestead at night |
| Australia Day | Barbecue at the crib hut, cricket stumps beside the car park |
| Easter | A bilby near the fence at dusk, eggs on the crib hut table |
| Anzac Day | Dawn: off-shift crew gather at the flag, at half mast, for a short service, with rosemary on their shirts. Morning: gunfire breakfast and Anzac biscuits at the crib hut. From midday: flag to full mast, and off-shift crew play two-up in a ring beside the crib hut, with a spinner, a kip and pennies. No alcohol on site and no incidents |
| Remembrance Day | Poppy on the office door. At 11:00, crew who are not on a task stand still for one minute |
| R U OK? Day and World Mental Health Day | Two workers share a cuppa and a talk at the crib hut |
| World Suicide Prevention Day | One small yellow light at the office and a plain check-in line |
| Melbourne Cup | The paddock horses race along the fence |
| Halloween | A carved pumpkin on the office step |
| Movember | Moustaches grow through the month |
| Driftmas | A sports coupe on a trailer passes on the access road. No skids on site |
| May the 4th | A small droid-shaped bin at the crib hut |
| Other days in the catalogue | One small prop or sign at the offices, chosen by the art director |

## Controls

The panel gets separate switches for incidents and easter eggs, and one for captions, which starts off. A trainer can also start a chosen incident.

## Pass criteria

| Id | Pass when |
|---|---|
| L1 | Rig state sampled over a full run of every built-in mode is identical with site life on and off |
| L2 | Every incident, run from start to finish, reaches its listed consequence. Pause, reset, mode change and speed change never leave one half done |
| L3 | No incident happens on the drill floor, within the well area or in live telemetry mode |
| L4 | At every sampled step, no crew member is in the path of moving gear, except the named person in an incident |
| L5 | Every crew member outside wears full PPE, except the named person in a PPE incident |
| L6 | A dismissed worker leaves through the gate and does not return in that session |
| L7 | The calendar test passes, every entry previews cleanly, and no incident or joke runs on a `solemn` day. Anzac Day shows the service before the two-up, with off-shift crew only |
| L8 | Stage budgets in [spec 0002](0002-photoreal-picture.md) still pass with the full crew and one incident running |
| L9 | With default settings, no caption or message appears, and the camera path and panel state are identical with site life on and off |

## Still to settle

- Crew positions, red zones and emergency steps, once stage 7 has moved the equipment.

Training sign-off is handled separately and is not part of this build stage.

## See also

- [Spec 0002: photoreal picture](0002-photoreal-picture.md): look, budgets and grading views.
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md): stage order and gates.
- [Spec 0004: drilling accuracy](0004-drilling-accuracy.md): procedures, equipment and racking side.

## Linked from

<!-- backlinks:start -->
- [Calendar easter eggs](../easter-eggs.md)
- [Docs home](../README.md)
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md)
- [Spec 0002: photoreal picture](0002-photoreal-picture.md)
- [Spec 0004: drilling accuracy](0004-drilling-accuracy.md)
<!-- backlinks:end -->
