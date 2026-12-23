<!-- Template: kevyn-docs-standard/templates/AGENTS.md. Keep under ~150 lines. Delete this line. -->
# AGENTS.md

Rules for any coding agent working in this repo. Nearest AGENTS.md wins; user instructions override.

## Project in one paragraph

<!-- TODO: what it is, main language, where it runs (no IPs or hostnames in public repos). -->

## Commands

| Task | Command | Notes |
|---|---|---|
| Install | `TODO` | |
| Build | `TODO` | |
| Test | `TODO` | Must pass before you push |
| Lint | `TODO` | |
| Docs lint | `python3 scripts/docs_lint.py .` | Or the skill copy: `<skills>/kevyn-docs-standard/scripts/docs_lint.py` |

## Boundaries

- Don't touch: <!-- TODO: generated files, vendored code, secrets files -->
- Don't restart live services or change production config without owner approval.
- Never commit secrets, tokens, internal IPs, hostnames or ports.
- Security issues are tracked in Gitea only, never on GitHub mirrors.

## Documentation rule (mandatory)

Docs are part of done. Follow the `kevyn-docs-standard` skill.

1. Any change to behaviour, config, CLI, API, deploy steps or user-visible output updates the matching docs **in the same PR**.
2. Update `Last reviewed:` on every page you touch.
3. Add a CHANGELOG line under `## [Unreleased]` when users or operators will notice.
4. New pages: add breadcrumbs, `See also`, a `Linked from` block, and list them in `docs/README.md`.
5. Run the docs lint with `--fix-backlinks` and fix every error before pushing.
6. If no docs change is needed, say "no docs impact" and why in the PR description.

## Where things are documented

| Topic | Page |
|---|---|
| Architecture | [docs/architecture.md](docs/architecture.md) |
| Config keys | [docs/reference/config.md](docs/reference/config.md) |
| Runbook | [docs/runbook.md](docs/runbook.md) |
| Decisions | [docs/adr/](docs/adr/README.md) |
| Domain terms | [GLOSSARY.md](GLOSSARY.md) |

## Code conventions

<!-- TODO: only the non-obvious ones an agent would get wrong. -->

## Commits and PRs

<!-- TODO: branch naming, commit style, PR template, who merges. -->
