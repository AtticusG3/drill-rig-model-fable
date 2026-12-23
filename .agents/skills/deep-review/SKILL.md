---
name: deep-review
description: Deep architecture and code review of this repo, or of a PR, held to a strict maintainability bar. Read-only.
disable-model-invocation: true
---

# Deep architecture and code review

Review the whole repo, or the diff if given a base ref. Change nothing.

## Read first

`AGENTS.md`, `README.md`, `GLOSSARY.md` and `docs/adr/` where they exist, and the linked ticket for a PR. Vocabulary for structure comes from the `codebase-design` skill. Assumed load: one visitor per browser tab, on desktop, tablet or phone, for hours at a time.

## Lenses

1. **Correctness.** Wrong state, missed edge cases, procedure steps that can be skipped, interrupted or repeated.
2. **Telemetry trust.** Every feed value is untrusted. Follow it from the socket to the model: units, ranges, gaps, stale data, reconnects, malformed messages.
3. **Architecture.** `src/sim/` stays free of meshes and browser APIs. Dimensions live in `src/layout.js`. Look for a second way of doing something the repo already does one way.
4. **Performance.** Work and allocation per frame, draw calls, GPU resources never released, growth over a long session.
5. **Maintainability.** Prefer the change that deletes branches, modes or layers. Question files over 1000 lines, pass-through wrappers and fallbacks that hide a broken invariant.
6. **Tests.** They must fail when the behaviour breaks. Name risky logic with no such test.
7. **Blast radius (PRs).** Name the one fact that makes the change safe and how far you proved it.

## Before you report

- Every finding needs a concrete case, `file:line` and a quote. Try to disprove it first.
- Tag each `proven` (you ran it or walked the full path) or `unproven`.
- Don't pad. An empty High section is a valid result.

## Report

1. What was reviewed, and a one-line verdict.
2. High, Medium and Low findings, numbered across groups, at most 20. Each has: problem, case, smallest fix, cost of skipping it.
3. Architecture: what fits, what has drifted.
4. The one restructure that removes the most complexity, or "none found".
5. Commands run with results, and what was not checked.
