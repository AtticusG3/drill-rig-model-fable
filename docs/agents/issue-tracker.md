[Docs home](../README.md) › Agent config › Issue tracker

# Issue tracker

> **Type:** Reference · **Audience:** agents · **Last reviewed:** 2026-12-23 · **Owner:** @kevyn

Issues and PRs live in Gitea at <https://git.kevynwatkins.com/kevyn/drill-rig-model-fable>. The
GitHub repo is a public copy. Don't raise work there.

Use the REST API with a token from the environment. Never print it or save it in the repo.

```bash
G=https://git.kevynwatkins.com/api/v1/repos/kevyn/drill-rig-model-fable
H="Authorization: token $GITEA_TOKEN"
J='Content-Type: application/json'
```

| Task | Command |
|---|---|
| List open issues | `curl -sS -H "$H" "$G/issues?state=open&type=issues&limit=50"` |
| Read an issue | `curl -sS -H "$H" "$G/issues/<n>"` |
| Read its comments | `curl -sS -H "$H" "$G/issues/<n>/comments"` |
| Create | `curl -sS -X POST -H "$H" -H "$J" "$G/issues" -d @issue.json` |
| Comment | `curl -sS -X POST -H "$H" -H "$J" "$G/issues/<n>/comments" -d '{"body":"..."}'` |
| List label ids | `curl -sS -H "$H" "$G/labels?limit=50"` |
| Replace labels | `curl -sS -X PUT -H "$H" -H "$J" "$G/issues/<n>/labels" -d '{"labels":[<ids>]}'` |
| Close | `curl -sS -X PATCH -H "$H" -H "$J" "$G/issues/<n>" -d '{"state":"closed"}'` |

`issue.json` holds `title`, `body` and `labels`. Labels are numeric ids, not names.

- Start a child issue's body with `Part of #<parent>`.
- Write each blocker as a `Blocked by #<n>` line in the body.
- PRs are not a request surface. Triage reads issues only.

## See also

- [Triage labels](triage-labels.md): which labels to apply.
- [AGENTS.md](../../AGENTS.md): the rules for this repo.

## Linked from

<!-- backlinks:start -->
- [AGENTS.md](../../AGENTS.md)
- [Docs home](../README.md)
- [Domain docs](domain.md)
- [Triage labels](triage-labels.md)
<!-- backlinks:end -->
