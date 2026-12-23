---
name: documentation-maintainer
description: Use when docs may have drifted from code. Sync and audit.
license: MIT
---

# Documentation maintainer

Keeps a repo's docs true to its code. A doc is a set of **claims about reality**; this skill finds the claims that drifted, fixes the ones that are determinate, and hands the rest to the owner. Docs that don't match reality are worse than no docs.

**Division of labour.** This skill is the *maintenance workflow*: what changed, which claims it broke, what to fix, how to verify. **How a page should look** (structure, Diátaxis type, style, Mermaid, header and footer, `Last reviewed`, lint) belongs to `kevyn-docs-standard`. Load both; when they disagree on format, `kevyn-docs-standard` wins.

## When to Use

- A PR changed behaviour, config, flags, routes, setup or architecture: bring the docs along in the same PR (write-path).
- "The docs are out of date", a pre-release check, or a repo you have just taken on (full audit).
- A routine re-check of a repo audited before (incremental).
- Generating or refreshing a README, API reference, codemap or ADR from the code.

Not for: release notes (`writing-release-notes`), tickets (`plain-english-epics-and-tickets`), user research (`ux-researcher`).

## The law (binds every flow)

1. **Classify before you edit.** Every doc is one of:
   - **Evergreen** (README, AGENTS.md, guides, runbooks, API and config reference, codemaps): must match current code. Drift is a defect.
   - **Point-in-time** (ADRs, specs, plans, research, incident write-ups, released CHANGELOG sections, published release notes): true as of their date. Drift is expected. **Never rewrite the body.** At most add a dated `Superseded by` or `Status` line.
   - **Mixed or unclear**: treat as point-in-time and ask.
   Classify by folder at the start, and confirm the classification with the owner once per repo before the first edit. Record it in the docs index (`docs/README.md`) so later runs don't re-ask.
2. **Auto-fix only what is determinate.** All must hold: the doc is evergreen; the claim is mechanical (a path, flag, env var name and default, route, field, command, version); exactly one live, non-test counterpart in the code gives the right value; the fix is a local replacement that leaves the sentence true; and if the old thing is missing, `git log -S` / `--follow` shows whether it was removed or renamed.
3. **Interview, never auto-fix:** counts ("14 workflows"), bare `file:line` citations (propose `file:symbol` instead), negative claims ("there is no fallback"), behaviour and rationale ("does X when Y"), structural rewrites of examples, choosing a new target for a broken link, and anything whose truth lives in another repo, a host or a running service.
4. **Verify the verb, not the noun.** "X is validated when Y" is true only if you found the code that does the validating. A symbol existing proves nothing about the claim.
5. **Don't change code to make a doc true.** Record the mismatch as a finding (or a ticket) instead.
6. **Name the reader before writing a new doc.** No reader, no doc. A coverage gap is a finding, not a mandate to generate pages.
7. **Smallest coherent surface.** Fix in place; delete stale duplicates rather than keeping several weak copies in sync. Adopt the repo's existing structure before imposing a new one.

## Flows

```mermaid
flowchart TD
  A([Docs task]):::start --> B{Which flow?}:::decision
  B -- "Code change in a PR" --> W[Write-path:<br/>diff-bounded]:::process
  B -- "Out of date / new repo / pre-release" --> F[Full audit]:::process
  B -- "Re-check audited repo" --> I[Incremental:<br/>since last stamp]:::process
  W --> C[Classify touched docs]:::process
  F --> C
  I --> C
  C --> X[Extract claims,<br/>build evidence map]:::process
  X --> R{Determinate?}:::decision
  R -- Yes --> FIX[Auto-fix]:::process
  R -- No --> Q[Findings for the owner]:::warn
  FIX --> V[Independent verify,<br/>docs_lint.py]:::process
  Q --> V
  V --> S([Stamp + report]):::done
  classDef start fill:#1f6feb,color:#fff
  classDef decision fill:#d29922,color:#000
  classDef process fill:#30363d,color:#fff
  classDef warn fill:#da3633,color:#fff
  classDef done fill:#238636,color:#fff
```

- **Write-path** (most common): bounded by the PR diff. `git diff --name-only base...HEAD`, then grep the docs for every touched path, symbol, flag, env var and route name (content, not just file names). Fix in the same PR. If maintenance isn't cheap it won't happen, so stay inside the diff.
- **Full audit**: every evergreen doc in `README*`, top-level `*.md`, `docs/**`, `AGENTS.md`, `CLAUDE.md`. Per doc, then set-level (duplicates, contradictions between docs, missing index, orphan pages). Leave the result as a PR for review, never a direct push.
- **Incremental**: docs whose owned paths changed since their `Last reviewed` commit (`git log <sha>..HEAD -- <paths>`), plus anything left deferred last time. This is triage; only a full audit clears claims that depend on things outside the repo.

Detail, the evidence map format and the codemap contract: `references/workflow.md`.

## Generating docs from code

When there is no doc, or a section is missing, derive it from the code; don't invent it. Unknowns are written as `Not found in repo` and listed as findings. Templates live in `kevyn-docs-standard/templates/` (README, reference page, ADR, docs index). Codemaps are optional and only for repos big enough that a new reader gets lost: see `references/workflow.md`.

What to document: entry points, required config, non-obvious behaviour, limits and constraints, architecture decisions. What to skip: self-explanatory internals, churn with no reader value, TODOs, comments that restate code.

## Verify before you stamp

- Every path you wrote exists; every link and anchor resolves; every command is real (`--help` or a dry run in a safe place); every snippet matches the code.
- Run `python3 .agents/skills/kevyn-docs-standard/scripts/docs_lint.py . --skip .agents` and fix every error in the pages you touched.
- Re-read your own edits against the code once more as a sceptic, or have a second agent check them. Your fixes are where confident-but-wrong claims hide.
- Bump `Last reviewed` (the format is in `kevyn-docs-standard`) only on pages you actually verified. Claims you could not verify stay listed as deferred, never hidden under a fresh stamp.

## Report back

One short report a maintainer can act on without re-reading the diff:

- **Fixed:** claim, old to new, evidence (`file:symbol` or command output).
- **Needs the owner:** the interview items, each with the question and the evidence that makes it ambiguous.
- **Mismatches in code:** where the doc is right and the code looks wrong (ticket candidates, not doc edits).
- **Gaps:** missing docs, each with the reader it would serve.
- **Checks:** lint result, links checked, commands run.

## Rules for this repo

- Australian English, no em dashes. This repo is copied to public GitHub: no secrets, internal addresses or private hostnames in docs.
- `benchmark-prompt-drillrig.md` is point-in-time. Leave it as written.
- Docs ship in the same PR as the code. Never push docs straight to a default branch unless the owner says so for that run, and never force-push.
- Real data never goes into examples: fictional values only.

## Red flags

- About to "bring the spec up to date": classify first, it's probably point-in-time.
- About to renumber `file.go:120`: propose `file:symbol` instead.
- "grep found nothing, so it's gone": check `git log -S` for a rename.
- "37 vs about 40 is close enough": counts go to the owner.
- About to add a page for every gap: name the reader first.
- About to stamp a page you only skimmed: don't.
