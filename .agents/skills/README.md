# Agent skills

Skills for coding agents working in this repo. Each folder is one skill.

## The workflow

1. `grill-with-docs`: settle the decisions, terms and ADRs.
2. `to-spec`: write the spec.
3. `to-tickets`: split it into small end-to-end tickets with blockers.
4. `triage`: keep one category label and one state label on each issue.
5. `implement` with `tdd`: build one ticket.
6. `code-review`, then `pr`: review on standards and spec, then open the PR.

Use the `plain-english-epics-and-tickets` layout for any issue a person will read. Use `deep-review` or `improve-codebase-architecture` for a whole-repo look. `ask-matt` helps pick a skill.

## Staged work

`stage-loop` runs one stage of a plan in `docs/plans/` through plan, code, review, test and fix. The
role briefs are in `.agents/agents/`. Both were written for this repo.

## Site life

`calendar-easter-eggs` adds small seasonal touches to the site. What each day shows is in
`docs/specs/0003-site-life-and-safety.md`.

## Writing, docs and research

| Skill | Use it to |
|---|---|
| `kevyn-docs-standard` | Write or review any docs page. Includes templates and the docs lint |
| `documentation-maintainer` | Find and fix docs that no longer match the code |
| `plain-english-epics-and-tickets` | Lay out an issue so a person and an agent can both use it |
| `claude-opus-prompting` | Write a prompt, goal or unattended brief |
| `writing-release-notes` | Write a changelog entry or release body |
| `ux-researcher` | Audit the interface or plan a usability test |

## Sources

| Skills | Source | Licence |
|---|---|---|
| `deep-review` | Written for this repo | Same as this repo |
| `claude-opus-prompting`, `kevyn-docs-standard`, `plain-english-epics-and-tickets` | The owner's own skills, adapted for this repo | Same as this repo, except `kevyn-docs-standard`, which is marked MIT |
| `calendar-easter-eggs` | The owner's own skill, adapted for this repo. Its date engine is unmodified | MIT |
| `documentation-maintainer` | The owner's own skill, drawing on <https://github.com/prime-radiant-inc/maintaining-documentation> | MIT, [licence](_upstream/LICENSE-prime-radiant) |
| `ux-researcher` | The owner's own skill, drawing on <https://github.com/richhemsley3/claude-design-skills> and <https://github.com/olehsvyrydov/AI-development-team> | MIT, [licence](_upstream/LICENSE-richhemsley3) and [licence](_upstream/LICENSE-olehsvyrydov) |
| `writing-release-notes` | Adapted from <https://github.com/osmontero/opencode-skills> | MIT, [licence](_upstream/LICENSE-osmontero) |
| `ponytail`, `ponytail-audit`, `ponytail-debt`, `ponytail-review` | <https://github.com/DietrichGebert/ponytail>, commit `09c434a`, unmodified | MIT, in each folder |
| Everything else | <https://github.com/mattpocock/skills>, commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb` | MIT, [licence](_upstream/LICENSE-mattpocock-skills) |

## Changes from Matt Pocock's versions

- `setup-matt-pocock-skills` is left out. Its output is already in `docs/agents/`, and skills that referred to it now point there.
- `grilling` has an added unattended mode, and `grill-with-docs` saves rounds in `docs/grill/`.
- `to-spec` also saves the spec in `docs/specs/`.

All other text in his skills is unchanged. `skills-lock.json` in the repo root records a hash for each of his skills and the `ponytail` skills, as stored here.
