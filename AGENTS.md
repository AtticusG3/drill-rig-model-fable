# AGENTS.md

> **Type:** Reference · **Audience:** agents · **Last reviewed:** 2027-01-02 · **Owner:** @kevyn

Rules for any coding agent working in this repo.

## Project

A browser-based Three.js model of an onshore top-drive drilling rig. All geometry is generated in
code. A pure simulation (no meshes, runs in Node) drives a separate view. The [README](README.md)
covers the architecture, world layout, procedures and telemetry format.

## Commands

| Task | Command | Notes |
|---|---|---|
| Install | `npm ci` | CI uses Node 22 |
| Dev server | `npm run dev` | Needs a WebGL2 browser |
| Procedure and telemetry checks | `npm run check` | Runs all 23 headless check scripts in parallel via `scripts/run-checks.mjs` (no browser needed) |
| Fast checks | `npm run check:fast` | Runs the 12 fast procedure and telemetry scripts (`fast` tier in `scripts/lib/check-manifest.mjs`) |
| Slow simulation checks | `npm run check:slow` | Runs the 11 slow simulation scripts (`slow` tier in `scripts/lib/check-manifest.mjs`; run as a parallel matrix in CI) |
| Site smoke test | `npm run smoke` | Builds the whole scene with DOM stubs |
| Night sky check | `npm run check:sky` | Star, moon and sun positions against the almanac. Also run by `check:fast` and `check` |
| Build | `npm run build` | Output goes to `dist/` |
| Feed safety and panel browser checks | `npm run check:browser` | Run by hand before merging feed or panel changes. Needs Chromium, see README section 9. `npm run check:panel` runs the panel check alone on an existing build |
| Docs lint | `python3 .agents/skills/kevyn-docs-standard/scripts/docs_lint.py . --skip .agents` | No install needed |

`check`, `smoke` and `build` must pass before you push. CI runs `check:fast`, the 11 `check:slow`
scripts in a parallel matrix (`fail-fast: false`), `smoke` and `build` in parallel behind a final
`checks` gate job. When adding a new Node check script, register it in `scripts/lib/check-manifest.mjs`
(and if it is in the `slow` tier, also add it to the `check-slow` matrix in `.gitea/workflows/ci.yml`).
There is no linter or typecheck. The smoke test does not render anything, so check visual changes
in a browser and say in the PR what you looked at.

## Code rules

- `src/layout.js` is the single source of truth for dimensions, elevations, limits and positions.
- Keep `src/sim/` free of meshes and browser APIs. The checks run it in Node.
- Don't weaken a check to make a change pass. If a rule is wrong, explain why in the PR.
- Telemetry goes through `src/telemetry/validator.js` before it reaches the model.
- Generate geometry in code. Don't add external model assets. CC0 photo-scanned textures are allowed within the budgets in `docs/specs/0002-photoreal-picture.md`; record each one's source and licence.

## Boundaries

- This repo is copied to a public GitHub repo. Never commit secrets, internal addresses, hostnames,
  or real rig, well or client data. Use made-up values in examples.
- Security issues are tracked in Gitea only.
- Don't commit `dist/` or `node_modules/`.
- Don't deploy or restart the live site without the owner's approval.
- `benchmark-prompt-drillrig.md` is the original build prompt. Leave it as written.

## Documentation rule

Follow the `kevyn-docs-standard` skill.

1. Update the matching docs in the same PR as any behaviour, command or telemetry change.
2. Update `Last reviewed` on every page you touch that has one.
3. List new pages in [docs/README.md](docs/README.md).
4. Run the docs lint. `README.md` and the build prompt have older findings; don't add new ones.
5. If no docs change is needed, say so in the PR.

## Commits and PRs

- Work on a branch and open the PR in Gitea against `main`. PRs opened on the public GitHub copy
  are also fine, because Kevyn's githinge tool syncs GitHub and Gitea both ways. Everyone else
  opens their PR in Gitea.
- Use Conventional Commit titles, for example `fix(telemetry): hold the last good value`.
- Put `Closes #n` in the body when the PR finishes an issue.
- Review on two axes: does it meet these rules, and does it match the ticket without extra scope?
- Say what you tested, what you did not, and what could break.

## Agent skills

Skills live in [.agents/skills/](.agents/skills/README.md), which also sets out the workflow: grill,
spec, tickets, triage, build test-first, review, PR. Don't edit vendored skills without recording it
in that README.

### Staged work

The improvement plan is [docs/plans/0001-six-stage-improvement.md](docs/plans/0001-six-stage-improvement.md).
Run a stage with the `stage-loop` skill once the owner has approved it. Builders never grade their
own work.

### Issue tracker

Issues live in Gitea. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

One category label and one state label per issue. See
[docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single context. See [docs/agents/domain.md](docs/agents/domain.md).

## See also

- [Docs home](docs/README.md): every page in one place.

## Linked from

<!-- backlinks:start -->
- [Docs home](docs/README.md)
- [Issue tracker](docs/agents/issue-tracker.md)
<!-- backlinks:end -->
