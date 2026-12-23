# Structure: doc sets, docs/ tree, wiki, links and backlinks

[Skill home](../SKILL.md) › Structure

> **Type:** Reference · **Audience:** anyone writing docs · **Last reviewed:** 2026-11-21

## 1. Repo types

| Code | Repo type |
|---|---|
| **SVC** | Software service or daemon |
| **CLI** | CLI tool or library |
| **OPS** | Infra, homelab or config repo |
| **APP** | User-facing app (web, desktop, mobile) |
| **DRL** | Drilling or rig tool |
| **CALC** | Maths or engineering calc tool |
| **BIZ** | Internal business app |
| **RES** | Research, corpus or notes |

A repo can be more than one type (this one is APP + DRL). Take the union of required pages.

## 2. Required-pages matrix

🟢 required · 🟡 required once the trigger applies · ⚪ optional · 🔴 don't (wrong place)

| Page | SVC | CLI | OPS | APP | DRL | CALC | BIZ | RES | Trigger or note |
|---|---|---|---|---|---|---|---|---|---|
| `README.md` | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | Front door. Under ~150 lines; links into `docs/`. |
| `AGENTS.md` | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟡 | Any repo an agent works in. |
| `CLAUDE.md` | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | Only as `@AGENTS.md` import or symlink. Never a second copy. |
| `CHANGELOG.md` | 🟢 | 🟢 | 🟡 | 🟢 | 🟢 | 🟢 | 🟢 | ⚪ | OPS: once anything consumes it. |
| `GLOSSARY.md` | 🟡 | ⚪ | ⚪ | 🟡 | 🟢 | 🟢 | 🟢 | 🟡 | Once there are 5+ domain terms. |
| `docs/README.md` (docs index) | 🟢 | 🟡 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | CLI: once docs/ has 3+ pages. |
| `docs/architecture.md` (explanation) | 🟢 | ⚪ | 🟡 | 🟢 | 🟢 | 🟡 | 🟢 | 🔴 | With a system diagram. |
| `docs/getting-started.md` (tutorial) | 🟢 | 🟢 | 🟡 | 🟢 | 🟢 | 🟢 | 🟢 | ⚪ | Zero to working in one sitting. |
| `docs/how-to/*.md` | 🟡 | 🟡 | 🟢 | 🟢 | 🟢 | 🟡 | 🟢 | ⚪ | One task per page. |
| `docs/reference/config.md` | 🟢 | 🟢 | 🟢 | 🟡 | 🟢 | 🟡 | 🟢 | 🔴 | Every key, type, default, range, example. |
| `docs/reference/api.md` or CLI ref | 🟢 | 🟢 | ⚪ | 🟡 | 🟡 | 🟡 | 🟡 | 🔴 | Public or cross-repo interfaces. |
| `docs/runbook.md` | 🟢 | ⚪ | 🟢 | 🟡 | 🟡 | ⚪ | 🟢 | 🔴 | Anything that runs unattended or has users. |
| `docs/deploy.md` | 🟢 | ⚪ | 🟢 | 🟢 | 🟡 | ⚪ | 🟢 | 🔴 | Release, rollback, environments. |
| `docs/adr/NNNN-*.md` | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | ⚪ | Any decision someone would later ask "why?" about. |
| `docs/manual/` (technical manual) | ⚪ | ⚪ | ⚪ | 🟡 | 🟢 | ⚪ | 🟡 | 🔴 | Field kit, hardware, or procedures used on site. |
| `docs/user-guide/` | ⚪ | ⚪ | 🔴 | 🟢 | 🟢 | 🟡 | 🟢 | 🔴 | Non-developer users. |
| `docs/calcs/` (calc pages) | ⚪ | ⚪ | 🔴 | ⚪ | 🟢 | 🟢 | 🟡 | ⚪ | Every formula the code implements. |
| `docs/safety.md` | 🔴 | 🔴 | 🔴 | ⚪ | 🟡 | 🔴 | 🟡 | 🔴 | Anything a field crew acts on. |
| `docs/agents/*.md` | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | ⚪ | Existing convention (domain, issue-tracker, triage-labels). Keep it. |
| Wiki | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | Mirror or extend docs/. See section 5. |
| `SECURITY.md` | 🟡 | 🟡 | ⚪ | 🟡 | ⚪ | ⚪ | 🟢 | ⚪ | Public repos and anything with auth. Gitea issues only. |
| `CONTRIBUTING.md` | ⚪ | 🟡 | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | Public repos with outside contributors. |

Keep existing names that already work (`docs/RUNBOOK.md`, `ROUTING.md`, `SPEC.md`). Link them from the docs index instead of renaming and breaking links.

## 3. Standard docs/ tree

```text
README.md                 front door
AGENTS.md                 agent rules (CLAUDE.md -> @AGENTS.md)
CHANGELOG.md
GLOSSARY.md
docs/
  README.md               docs index: map + "start here" table
  getting-started.md      tutorial
  architecture.md         explanation + system diagram
  how-to/
    README.md             section index
    restart-service.md
  reference/
    README.md
    config.md
    api.md
    cli.md
  runbook.md              or runbooks/ when there are many
  deploy.md
  manual/                 technical manual (DRL, APP with hardware)
    README.md             manual contents and revision table
    01-safety.md
    02-overview.md
    03-setup.md
    04-operation.md
    05-maintenance.md
    06-troubleshooting.md
    appendix-a-units.md
  user-guide/
    README.md
    <task>.md
  calcs/
    README.md
    <formula>.md
  adr/
    README.md             ADR log table
    0001-<decision>.md
  agents/                 existing agent-facing notes (keep)
  assets/                 committed SVG/PNG diagrams, generated tables, CSV sources
```

File names: lower-case-with-dashes, except root files (`README.md`, `AGENTS.md`, `CHANGELOG.md`, `GLOSSARY.md`). Manual chapters get a 2-digit prefix so they sort in reading order.

## 4. Navigation: index, breadcrumbs, See also, Linked from

```mermaid
flowchart LR
  R[README.md]:::entry --> I[docs/README.md<br/>index]:::hub
  I --> S1[how-to/README.md]:::hub
  I --> S2[reference/README.md]:::hub
  I --> S3[manual/README.md]:::hub
  S1 --> P1[restart-service.md]:::page
  S2 --> P2[config.md]:::page
  P1 -. See also .-> P2
  P2 -. Linked from<br/>auto-generated .-> P1
  classDef entry fill:#37474f,stroke:#263238,color:#ffffff
  classDef hub fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef page fill:#eceff1,stroke:#607d8b,color:#263238
```

| Element | Where | Rule |
|---|---|---|
| **Docs index** (`docs/README.md`) | One per repo | "Start here" table by reader (new user, operator, developer, agent), then the full page map. Every docs page appears here or in a section index. |
| **Section index** | `docs/<section>/README.md` | Table of pages with one-line purpose and status emoji. |
| **Breadcrumbs** | First line of every docs page | `[Docs home](../README.md) › [Section](README.md) › Page title`. Use `›` (U+203A). |
| **Header block** | Under the H1 | `> **Type:** … · **Audience:** … · **Last reviewed:** YYYY-MM-DD · **Owner:** …` |
| **See also** | Second-last section | Hand-picked related pages, each with a "why you'd go there" phrase. |
| **Linked from** | Last section, between `<!-- backlinks:start -->` and `<!-- backlinks:end -->` | Generated by `scripts/docs_lint.py --fix-backlinks`. Don't hand-edit. |
| **Prev / Next** | Manual and tutorial pages | `⬅️ [Previous: Setup](03-setup.md) · [Next: Maintenance](05-maintenance.md) ➡️` above `See also`. |

Link rules:

- Relative links between repo pages (`../reference/config.md#ports`). They work on Gitea, GitHub mirrors and local checkouts.
- Link text says where it goes ("see the config reference"), never "click here". <!-- docs-lint: ignore -->
- Link to a heading with its slug: lower-case, spaces to `-`, punctuation dropped.
- No links to internal hostnames or IPs in public or mirrored repos.
- Run the link check (`docs_lint.py`) before every docs PR.

## 5. Wiki structure (Gitea and GitHub)

Use the wiki when docs are for people who won't browse the code (crews, office staff, outside users), or when pages change faster than releases. Otherwise keep docs in `docs/` and let the wiki just point there. Don't keep two copies of the same page.

| Wiki page | Purpose | Template |
|---|---|---|
| `Home` | Landing page: what this is, start-here table, status | `templates/wiki-Home.md` |
| `_Sidebar` | Nav tree shown on every page | `templates/wiki-_Sidebar.md` |
| `_Footer` | Breadcrumb back to Home, repo link, last-reviewed note, "report a doc problem" link | `templates/wiki-_Footer.md` |
| `Section-Name` | Section index pages | as docs section index |
| `Page-Name` | Content pages | any page template |

Wiki specifics (tested on our Gitea):

- `_Sidebar` and `_Footer` render on every wiki page. Put the nav tree in the sidebar and backlinks/breadcrumbs in the footer or page bottom.
- Page names with spaces become dashes in URLs. Name pages `Getting-Started`, link with `[Getting started](Getting-Started)`.
- Use standard markdown links, not `[[wiki links]]`; they also work when the page is copied into `docs/`.
- Wiki repos clone as `<repo>.wiki.git`. Edit them in a branch-free clone, lint with `docs_lint.py --wiki`, then push.

## 6. Multipage rules of thumb

- A page over ~400 lines or with more than 7 H2 sections should be split.
- A page under ~20 lines should probably be merged into its section index.
- Every split page links back up (breadcrumbs) and sideways (See also).
- Number manual chapters; don't number how-tos.

## See also

- [Visuals](visuals.md): diagrams and tables for the index pages.
- [Maintenance](maintenance.md): keeping the tree fresh.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
