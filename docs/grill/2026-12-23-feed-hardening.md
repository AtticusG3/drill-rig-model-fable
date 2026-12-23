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

## See also

- [Glossary](../../GLOSSARY.md): terms settled in this interview.

## Linked from

<!-- backlinks:start -->
- [Docs home](../README.md)
<!-- backlinks:end -->
