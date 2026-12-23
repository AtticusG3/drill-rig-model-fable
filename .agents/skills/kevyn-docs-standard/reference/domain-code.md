# Code, API, config and infra documentation

[Skill home](../SKILL.md) › Code

> **Type:** Reference · **Audience:** developers and agents documenting software, services and homelab config · **Last reviewed:** 2026-11-21

Document the interface, not the guts. Readers want to know what it does, what it takes, what it gives back and how it fails. The code shows how.

## 1. README (front door)

Order (trimmed from standard-readme and Make a README). Template: `templates/README.md`.

| # | Section | Must have |
|---:|---|---|
| 1 | Title + one-line description | What it is in under 20 words |
| 2 | Badges (optional, max 5) | Build, release, licence |
| 3 | What it does | 3 to 6 lines, plus a diagram if there are 3+ parts |
| 4 | Status | 🟢 Active / 🟡 Maintenance / 🔴 Retired, and where it runs |
| 5 | Quick start | Copy-paste commands that work on a clean machine, and the expected output |
| 6 | Configuration | The 3 to 5 keys everyone sets; link the full config reference |
| 7 | Docs map | Table linking `docs/` sections by reader |
| 8 | Development | Build, test, lint commands (same as AGENTS.md) |
| 9 | Releases | Link CHANGELOG, how versions are cut |
| 10 | Licence, owner | Licence name, maintainer |

## 2. AGENTS.md

Template: `templates/AGENTS.md`. Keep it under about 150 lines. It's an index of always-true rules, not a manual.

Must include:

- Build, test and lint commands, exactly as CI runs them.
- Hard boundaries (files not to touch, services not to restart, data not to read).
- The docs rule: **"Every change that alters behaviour, config, CLI, API, deploy steps or user-visible output updates the matching docs in the same PR. Run `python3 <skills>/kevyn-docs-standard/scripts/docs_lint.py docs/` (or the repo copy) before you push."**
- Where things are documented (table of `docs/` pages).
- Commit and PR conventions.

CLAUDE.md, when needed, is one line: `@AGENTS.md` (or a symlink). One source of truth.

## 3. Config reference

Every key, one row each, grouped by section. Template: `templates/reference-page.md`.

| Key | Type | Default | Allowed | Env var | Reload | Description |
|---|---|---|---|---|---|---|
| `server.listen` | string | `127.0.0.1:8080` | `host:port` | `APP_LISTEN` | restart | Address the HTTP server binds to. |
| `router.max_slots` | int | `2` | 1 to 16 | `APP_MAX_SLOTS` | hot | Concurrent model slots. |
| `auth.token` | secret | none | | `APP_TOKEN` | restart | API token. Never commit; set in the env or secret store. |

Then a full example file in a fenced block, with comments, using placeholder secrets (`<APP_TOKEN>`).

- Say how config is loaded (file path, env override order, CLI flags) as a small flowchart if there's more than one source.
- Say which changes need a restart and which hot-reload.
- Mark secrets as `secret` type and never show a real value.

## 4. API reference

Per endpoint or function:

| Field | Content |
|---|---|
| Signature | `POST /v1/jobs` or `func Dispatch(ctx, job) (ID, error)` |
| Purpose | One line |
| Auth | What's needed |
| Parameters | Table: name, type, required, default, description |
| Returns | Shape and example |
| Errors | Table: code or error, when, what the caller should do |
| Example | Request and response, copy-pasteable, placeholders for tokens and hosts |
| Since | Version it appeared or changed |

Generated reference (godoc, pydoc, TypeDoc, OpenAPI) is fine. Link it from the docs index and say how to regenerate it. Don't hand-edit generated output.

## 5. CLI reference

- Usage line, then a flags table (flag, short, type, default, description).
- Exit codes table.
- One example per common task.
- Keep it in step with `--help`. Better still, generate it from `--help` in CI.

## 6. Infra, homelab and ops repos

| Doc | Content |
|---|---|
| `docs/architecture.md` | Diagram of hosts and services with placeholder names in public or mirrored repos; real names only in private Gitea-only repos. |
| `docs/runbook.md` | Template `templates/runbook.md`. One section per alert or symptom. |
| `docs/deploy.md` | How changes go live, how to roll back, who approves. |
| Inventory tables | Service, purpose, owner, status emoji, link to its runbook section. |

Rules:

- **Never** commit secrets, tokens, API keys, internal IPs, tailnet names, ports or container lists to a public repo, a GitHub mirror or a public web page. Use `<host>`, `<port>`, `<TOKEN>`.
- Restart-sensitive services: say "restart needs owner approval" in the runbook step, and note the outage notice step if users depend on it.
- Say what's managed by what (Portainer, Komodo, systemd, cron) so nobody fixes it in the wrong place.

## 7. Internal business apps

- Docs describe features, roles, workflows and screens. No real people, clients, rigs, holes, rates or survey data in examples or screenshots.
- User guide pages are for office and field staff: plain words, screenshots with fake data, one task per page.
- Security and access-control docs stay in the private Gitea repo.

## See also

- [Maintenance](maintenance.md): keeping these pages in step with the code.
- [Structure](structure.md#2-required-pages-matrix): which of these pages each repo needs.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
