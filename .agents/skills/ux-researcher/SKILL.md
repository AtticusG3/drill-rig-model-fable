---
name: ux-researcher
description: Use for UX research, usability or heuristic audits of a UI.
license: MIT
---

# UX researcher

Mixed-methods UX research that ends in a decision: findings with evidence, ranked by severity, each with a fix someone can build and a way to check it worked. Research, not theatre.

## When to Use

- A product or design decision is coming and needs evidence: which flow, which layout, what to cut.
- A heuristic audit of a UI the agent can open (a local dev server or preview build).
- Planning a usability test, interview round or survey for the owner to run with real people.
- Turning notes, support threads or session recordings into insights, personas or journey maps.
- Competitive UX review tied to users' jobs, not feature shopping.

Hand off instead: building the UI goes to a ticket (`plain-english-epics-and-tickets`); a throwaway design goes to `prototype`; user-facing help text goes to `documentation-maintainer`.

## Hard rules

- **No made-up participants, quotes, sample sizes or metric lifts.** The agent cannot interview people. Without real data, the output is a plan, a heuristic audit or a hypothesis, labelled `[UNVERIFIED]` where it rests on judgement. Personas from domain knowledge are **proto-personas** and say so.
- **Evidence on every finding:** a screenshot path, a URL and step, a `file:symbol`, a quote from a real source with its source, or a heuristic citation (`H1`).
- **Real data stays put.** No real client, crew, well, rig or personnel data in a report, ticket or repo. This repo is copied to public GitHub, so screenshots and notes must hold made-up values only.
- **Production UIs need the owner's OK** before the agent drives them. That includes the live site. Use `npm run dev` or `npm run preview` instead.
- Respect the product's real constraints (browser app, WebGL2, desktop and touch). Don't recommend what the docs and code say it isn't.

## Workflow

```mermaid
flowchart TD
  A([Decision at stake]):::start --> B[Research questions]:::process
  B --> C{Exploratory or<br/>evaluative?}:::decision
  C -- "Problem unclear" --> D[Plan interviews,<br/>contextual inquiry]:::process
  C -- "Design exists" --> E[Heuristic audit now,<br/>usability test plan]:::process
  D --> F[The owner runs sessions,<br/>the agent synthesises]:::process
  E --> G[Findings with evidence,<br/>severity, fix]:::process
  F --> G
  G --> H[Report + tickets]:::process
  H --> I([Validate after ship]):::done
  classDef start fill:#1f6feb,color:#fff
  classDef decision fill:#d29922,color:#000
  classDef process fill:#30363d,color:#fff
  classDef done fill:#238636,color:#fff
```

1. **Frame.** Name the decision, the users (segments, roles), and the constraints. Read the repo's README and docs, and any product context reference (`references/context-rig-simulator.md`).
2. **Gather evidence.** The UI itself (open it with the browser tools, screenshot each state: loading, empty, error, success, no permission), the code for those states, docs, tickets and support notes the owner supplies.
3. **Pick methods** from `references/methods.md`. A heuristic audit can run today; anything needing participants becomes a plan for the owner.
4. **Audit or synthesise.** Heuristic audits use `references/heuristics.md` (Nielsen's 10 plus Laws of UX). Synthesis: affinity groups, then insight statements, then severity by frequency.
5. **Report** in the format below, then file the P0 and P1 fixes as tickets (`plain-english-epics-and-tickets`), each with the finding, evidence and an acceptance check.

## Severity

| Level | Meaning |
|---|---|
| Critical | Blocks a core task, loses work, or misleads about state; no workaround |
| Major | Big friction or a painful workaround; many users hit it |
| Minor | Annoying or slow, task still done |
| Enhancement | An idea, not a failure |

Priority = severity by how often users hit it. A Critical on a rare admin path can rank below a Major on the main flow; say why.

## Report format

```markdown
# <Study>: UX research (<product>)

## Context
- Area and users:
- Decision:
- Methods and evidence (what was looked at, what was not):

## Summary
- Score: N/10 (heuristic audits only; how it was scored)
- Top 3 findings, one line each

## Findings
| # | Sev | Finding | Evidence | Heuristic | Recommendation | How to validate |
|---|---|---|---|---|---|---|

## Recommendations
| Priority | Change | Why | Validate by |
|---|---|---|---|

## Not covered and next studies
- 

## Tickets
- #N <title> (P0), ...
```

For a heuristic audit, score out of 10: start at 10, take off about 2 per heuristic with a Critical or Major failure and about 1 per heuristic with only Minor failures, and say what it takes to get to 10. The score is a summary, not evidence; the findings table is the evidence.

Templates for interview guides, usability test protocols, personas, journey maps and insight statements: `references/deliverables.md`.

## Where outputs go

- Default: the report in chat or a ticket comment, with screenshots as attachments.
- Durable record when the owner wants one: `docs/research/<topic>-v1.md` in the repo, via PR (`kevyn-docs-standard` page format, point-in-time class). New rounds are `-v2`, never overwrite.
- Fixes: tickets, one per change, linked from the report.

## Quality checklist

- [ ] Questions tie to a real decision
- [ ] Method and sample fit the question (or it's labelled a plan)
- [ ] Bias named; tasks worded as goals, not click paths
- [ ] Two or more sources agree for each insight, where possible
- [ ] Every finding has evidence and a heuristic or source
- [ ] P0 and P1 recommendations are testable and ticketed
- [ ] `[UNVERIFIED]` on anything without data
- [ ] Accessibility checked: keyboard path, focus, contrast, colour not the only signal, screen-reader spot check
