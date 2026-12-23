[Docs home](../README.md) › Agent config › Triage labels

# Triage labels

> **Type:** Reference · **Audience:** agents · **Last reviewed:** 2026-12-23 · **Owner:** @kevyn

Every triaged issue carries one category label and one state label.

| Label | Kind | Meaning |
|---|---|---|
| `bug` | Category | Something is broken |
| `enhancement` | Category | New feature or improvement |
| `needs-triage` | State | Needs evaluation. New issues start here |
| `needs-info` | State | Waiting on the reporter |
| `ready-for-agent` | State | Fully specified, with testable acceptance criteria |
| `ready-for-human` | State | Needs hands-on work outside the agent lanes |
| `wontfix` | State | Will not be actioned |

When a reporter answers a `needs-info` issue, move it back to `needs-triage`.

## See also

- [Issue tracker](issue-tracker.md): how to apply labels through the API.

## Linked from

<!-- backlinks:start -->
- [AGENTS.md](../../AGENTS.md)
- [Docs home](../README.md)
- [Issue tracker](issue-tracker.md)
<!-- backlinks:end -->
