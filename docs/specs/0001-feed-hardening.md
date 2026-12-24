[Docs home](../README.md) › Specs › Spec 0001: feed hardening

# Spec 0001: feed hardening

> **Type:** Reference (spec) · **Audience:** developers and agents · **Last reviewed:** 2026-12-23 · **Owner:** @kevyn

## Problem Statement

The simulator is a public demo that may follow real rig feeds later. Its built-in procedures hold up well, but Live mode trusts the feed too much:

- Text from a feed can run script in the page.
- One bad settings message can turn the block position into an invalid number.
- One wrong timestamp, or channels sent at different rates, makes the simulator drop good data.
- Unknown units are treated as metric, and pumps stay on after their readings stop.

The checks also miss most of this. In the review, 13 of 16 deliberate faults still passed. The page has smaller faults on phones, for keyboard and screen reader users, and on browsers without WebGL.

## Solution

Treat every feed value as untrusted, show "unknown" instead of guessing, and hold Live mode to the same rig rules as the built-in procedures. Fix the page faults found in the review. Extend the checks so each fault that slipped through is caught.

## User Stories

1. As a viewer, I want feed text shown only as text, so that a hostile feed cannot run code in my browser.
2. As a feed operator, I want to set block offset and block weight, so that the model matches my rig.
3. As a viewer, I want other feed settings ignored and flagged, so that a feed cannot switch off the safety checks.
4. As a viewer, I want bad or out-of-range settings refused, so that the model never gets an invalid position.
5. As a feed operator, I want channels sent at different rates accepted, so that good readings are not rejected as spikes.
6. As a feed operator, I want to split one timestamp across several messages, so that no channel is lost.
7. As a viewer, I want the model to recover after a clock jump, so that it does not show LOST while data is arriving.
8. As a viewer, I want each connection to start fresh, so that an old feed's clock cannot block a new one.
9. As a viewer, I want values in unknown units rejected and flagged, so that I am not shown a wrong number.
10. As a feed operator, I want messages that name no units treated as metric, so that my existing feed keeps working.
11. As a viewer, I want "Pumps: unknown" when flow and pressure go quiet, so that I do not think mud is still circulating.
12. As a viewer, I want Live mode to obey the same rig rules as the built-in procedures, so that it never shows an impossible position.
13. As a viewer, I want a flag when a position is being held, so that I know the model has left the feed.
14. As a viewer on the https site, I want to be told to use `wss://`, so that I know why a plain `ws://` address will not work.
15. As a developer, I want `ws://` allowed for a feed on my own computer, so that I can use the simulated feed.
16. As a viewer without WebGL, I want a clear message, so that I am not left waiting on a loading screen.
17. As a keyboard user, I want number keys ignored by the camera while I type, so that entering an address does not move the view.
18. As a screen reader user, I want every control named, so that I can tell what each one does.
19. As a phone user, I want quality to recover after a slow patch, so that one bad moment does not spoil the session.
20. As a phone user, I want time away from the tab ignored, so that switching apps does not lower quality.
21. As a viewer, I want distant plants and rocks to stop casting shadows, so that my device does less work.
22. As a viewer, I want the mode called "Trip out", so that its name matches the job it runs.
23. As a reader, I want the README to match the code, so that I can trust its figures.
24. As a developer, I want one shared set of rig rules, so that a rule is changed in one place.
25. As a developer, I want the checks to fail when this behaviour breaks, so that faults are caught before merge.

## Implementation Decisions

### Feed safety

- Interface text is written as plain text, never as HTML. This covers every panel element, not only feed flags.
- A feed may set two things: block offset within ±15 m, and block weight from 50 to 1,000 kN. Both must be finite numbers, not text.
- An out-of-range or invalid setting is refused and flagged, and the previous value stays. Any other setting is ignored and flagged.
- The browser console can still change the other limits. That route is for developers, not feeds.

### Feed timing

- Each channel keeps its own last sample time. The spike filter and the duplicate check both use it.
- Different channels may share a timestamp across messages. A repeat of the same channel at the same timestamp is a duplicate.
- A lone out-of-order sample is still dropped. After three steady samples on a new clock, the validator accepts that clock and raises a flag.
- Every new connection, including an automatic reconnect, clears the old feed's timing. The model holds its last position until valid data arrives.

### Doubtful data

- If a message names an unknown unit system, every value in it without its own valid unit is rejected and flagged.
- A value with an unknown unit of its own is rejected and flagged.
- Metric and imperial unit systems are both recognised. A message that names no units is metric.
- Pumps have three states: on, off and unknown. They are unknown when flow and pressure are both stale. The panel says "Pumps: unknown" and the model stops showing circulation.

### Rig rules

- The per-tick rig rules become one shared module. The procedure checks, the telemetry checks and Live mode all use it. The partial copy in the telemetry checks is removed.
- The rules read the height of the string in the slips from the rig state, because Live mode takes it from the feed.
- When live data would break a rule, Live mode holds the nearest possible position and raises a flag.
- This must fix the known case where a stand picked up in Live mode dips about 5 cm into the drill floor.

### Page, phones and graphics

- On an https page, a `ws://` address is refused before connecting, with a message asking for `wss://`. An address on the same computer is exempt.
- If WebGL cannot start, the loading text is replaced by a plain message saying what is needed.
- Camera number keys do nothing while the user is typing in or operating a form control.
- The seven unnamed controls get names that a screen reader can announce.
- Phone quality steps down as now, and steps back up one level at a time after a steady spell. Time away from the tab is not counted as slow.
- Distant plants and rocks do not cast shadows into the shadow map.

### Wording

- The "Hoisting" mode is shown as "Trip out" in the interface, status text and README. Hoisting equipment and hoist position keep their names.
- The README draw-call figure is measured again after the shadow change, and states the view and shadow setting used.
- The README telemetry section describes the settings limits, unit handling, clock recovery and unknown pumps.

## Testing Decisions

A good test feeds in messages or runs a procedure, then checks what the model or panel shows. It does not check private fields. No new test framework is needed.

| Area | Where it is tested |
|---|---|
| Feed safety rules, timing, units, pumps and rig rules | `npm run check` |
| Phone quality and feed address rules | Small functions with no browser code, tested in `npm run check` |
| Distant shadows | `npm run smoke` |
| Script in feed text, missing WebGL, number keys and control names | A scripted browser check, run by hand before merge and not in CI |

The existing telemetry checks already feed a simulated rig through the validator and Live mode. New tests follow that pattern.

Each of these faults passed the checks at review. Put back one at a time, each must now make a check fail:

1. Duplicate timestamps are accepted.
2. A feed restart is not recognised.
3. Live mode ignores a lost link.
4. A stale channel is never flagged.
5. Imperial torque uses the wrong unit.
6. Drilling does not pull the slips first.
7. Drilling does not make up the string first.
8. A running procedure ignores a stop request.
9. Leaving Live mode does not set the slips when the string needs them.
10. Trip out does not report that the setback is full.
11. Bit depth deeper than hole depth is not corrected.
12. Pumps are never shown as off.
13. Live mode turns the string while it is in the slips.

## Out of Scope

- The larger restructure: one module for the simulation tick, shared stand handling for both drivers, and one site builder. It gets its own spec.
- Merging static parts to reduce draw calls, which belongs to that restructure.
- Dull lighting after a graphics reset. The reviewer saw it, but the re-test timed out, so it needs reproducing first.
- Connecting to a real rig feed.
- Deploying the live site.

## Further Notes

- The settings limits are starting figures. Correct them if real rigs fall outside.
- The interview did not cover two details. This spec assumes that block offset and block weight return to their defaults on each new connection, so a feed must send them again, and that console changes stay.
- The length of a "steady spell" on phones is left to the implementer, who should state the figure in the PR.
- The simulated feed comes from the model's own procedures, so passing checks do not prove the model matches a real rig.

## See also

- [Grill: feed hardening](../grill/2026-12-23-feed-hardening.md): the decisions behind this spec.
- [Glossary](../../GLOSSARY.md): agreed project terms.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
- [Grill: feed hardening (2026-12-23)](../grill/2026-12-23-feed-hardening.md)
- [Plan 0001: six-stage improvement](../plans/0001-six-stage-improvement.md)
- [Spec 0002: photoreal picture](0002-photoreal-picture.md)
<!-- backlinks:end -->
