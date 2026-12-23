---
name: "claude-opus-prompting"
description: "Use when writing or reviewing prompts, /goal conditions, or unattended loop briefs for Claude Opus 5.5 in Claude Code or another coding agent."
---
# Claude Opus 5.5 Prompting, Goals, and Loops

Use this standard whenever writing a prompt, `/goal`, or unattended loop brief for **Claude Opus 5.5** (`claude-opus-5-5`) in Claude Code or another coding agent. Grounded in Anthropic's Opus 5.5 and Claude Code December 2026 guidance, Lauren Tan's (`poteto`) `pstack`, and battle-tested loop patterns.

## Core rules for Opus 5.5

- **Goal + Why + Checkable Done:** Lead with the outcome, why it matters, and an observable end state that another model or human can verify from command output.
- **Cut legacy prompt scaffolding:** Opus 5.5 has thinking always on (default `medium` effort matches or beats Opus 5 `high`) and checks its own work. Do **not** include:
  - ALL-CAPS emphasis (`MUST`, `IMPORTANT`, `CRITICAL`)
  - "Double-check", "verify carefully", "be extra careful", or "think step by step" lines (these raise cost 11–23% with no quality gain)
  - Repo folder tours or architecture summaries the model can read itself
  - Dictated step-by-step implementation mechanics (unless execution order genuinely matters)
  - Lists of skill names inside the prompt, or your own unverified guess at a bug's root cause
- **Keep only what Claude cannot infer:** agreed spec decisions, scope in/out, hard repo/data rules, and exact starting pointers (issues, comments, spec files, non-obvious paths).
- **Ask for evidence, not summaries:** require Claude to paste the exact verification commands and their output/exit codes, not "all tests pass".
- **Name the escape hatch (`Stop if`):** spell out when to stop and report instead of improvising (spec conflicts with code, unexplained test failure, or a hard rule would be broken).
- **High-entropy work:** don't one-shot from a loose prompt; have Claude restate the problem in its own words or interview you on the spec first.
- **Data hygiene:** never put real IDs (workspace GUIDs, tenant IDs, client/rig/hole names), tokens, secrets, or `.env` values in the prompt itself.

## Standard prompt template

```text
Work in <owner/repo>, branch <new-branch> off <base-branch @ sha>.

Goal: <1-2 sentences: the outcome and why it matters>
Done means: <observable pass/fail end state, e.g. issues fixed with tests; typecheck, test, lint and format commands all exit 0; one PR open against <base-branch>>
Where to start: <issues/comments, spec files, paths Claude wouldn't find quickly>
Decisions already made (don't infer these): <agreed spec points, scope in/out>
Hard rules: <branch/merge/push rules; fictional data only; no real IDs, tokens or .env; feature flags OFF by default if applicable>
Stop if: <spec conflicts with code, a check fails for a reason you can't explain, or a hard rule would have to be broken>. Stop and report instead of improvising.
Keep going: when a step doesn't need human input, carry on and put status notes alongside your next action. Keep a checklist in TASKS.md and tick items as they're done.
Finish: run the checks, paste each command and its result, then report PR number/URL, commit SHAs, and anything blocked or unconfirmed.
```

## Writing `/goal` conditions

A `/goal` is a **stopping condition**, not a task description. The separate checker only reads the conversation, so the condition must be provable from Claude's own output:

- One measurable end state + stated checks + key constraints + a turn cap:
  `/goal <observable Done means> or stop after N turns`
- Avoid vague goals ("make it cleaner") or duration goals ("work for 2 hours").

## Unattended loops and overnight runs

- **Text-only turn ends are progress notes, not completion:** Opus 5.5 sometimes pauses mid-run with a status update. Never treat a text-only reply as done; check `TASKS.md` and cap automatic continuations at 2 to 3.
- **One task per loop (Ralph pattern):** load specs/plan fresh each iteration and rely on typecheck/test backpressure.
- **Overnight contract:** explicit pass/fail `Done means`, a decision log, pre-answered permissions, a `Stop if` escape hatch, and a hard turn or retry cap.

## Pre-send checklist

- [ ] Goal + why (1–2 sentences)
- [ ] `Done means` as pass/fail checks
- [ ] Only pointers Claude can't find quickly in the repo
- [ ] Decisions already made (scope in/out)
- [ ] Hard rules (branch, merge, data hygiene)
- [ ] `Stop if` escape hatch
- [ ] Keep-going rule + `TASKS.md` checklist (for multi-part/unattended runs)
- [ ] Evidence requested (paste commands + output/exit codes)
- [ ] Zero ALL-CAPS boosters, "double-check" filler, or dictated mechanics
- [ ] Zero real IDs, GUIDs, tokens, or real client/production data
