[Docs home](../README.md) › Grill records › Grill: feed hardening (2026-12-23)

# Grill: feed hardening (2026-12-23)

> **Type:** Explanation (record) · **Audience:** developers and agents · **Last reviewed:** 2026-12-23 · **Owner:** @kevyn

Working record of the design interview that followed the deep review of `17b8d50`.
**Settled** answers came from the owner.

## Round 1

| # | Question | Answer | Status |
|---|---|---|---|
| Q1 | Is this a public demo that may take real rig feeds later? | Yes. Build the feed handling to that standard now | Settled |
| Q2 | What does the first spec cover? | The review fixes, their tests and one shared set of rig rules. The bigger restructure gets its own spec | Settled |
| Q3 | What may a feed configure? | Block offset and block weight only, within limits. Anything else is ignored and flagged | Settled |
| Q4 | What do we show for doubtful data? | "Unknown" instead of a guess, for unknown units and silent pump readings | Settled |
| Q5 | How do we handle clock jumps? | Resync after a few steady samples, and start fresh on each new connection | Settled |
| Q6 | Is "Hoisting" the right mode name? | No. Rename it "Trip out", which is the job it runs | Settled |

## Round 2

The owner accepted every recommended answer.

| # | Question | Answer | Status |
|---|---|---|---|
| Q7 | What limits apply to feed settings? | Block offset within ±15 m, block weight 50 to 1,000 kN. Starting figures, to be corrected if real rigs fall outside | Settled |
| Q8 | What happens with an unknown unit system? | Reject every value in the message that lacks its own valid unit, and flag it. Messages that name no units stay metric | Settled |
| Q9 | What do we show when flow and pressure both go quiet? | The panel says "Pumps: unknown" and the model stops showing circulation | Settled |
| Q10 | How many steady samples before a jumped clock is trusted? | Three, matching the spike filter | Settled |
| Q11 | What if live data would put the model in an impossible position? | Hold the nearest possible position and flag it. The same rules test the built-in procedures and Live mode | Settled |
| Q12 | What about plain `ws://` feeds on the https site? | Explain the limit and ask for `wss://` before trying to connect. The same computer is exempt | Settled |
| Q13 | Does phone quality recover after a slow patch? | Yes, one step at a time after a steady spell. Time away from the tab does not count as slow | Settled |
| Q14 | Do distant plants and rocks cast shadows? | No. Re-measure and correct the README. Merging static parts goes in the restructure spec | Settled |

## Outcome

The owner confirmed the full picture and the test plan on 2026-12-23. They are written up in [spec 0001](../specs/0001-feed-hardening.md).

## See also

- [Glossary](../../GLOSSARY.md): terms settled in this interview.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
- [Spec 0001: feed hardening](../specs/0001-feed-hardening.md)
<!-- backlinks:end -->
