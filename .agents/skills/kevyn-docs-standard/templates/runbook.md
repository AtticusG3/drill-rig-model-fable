<!-- Template: docs/runbook.md. One H2 per alert or symptom. Delete this line. -->
[Docs home](README.md) › Runbook

# <!-- TODO: service-name --> runbook

> **Type:** How-to · **Audience:** operators and on-call agents · **Last reviewed:** YYYY-MM-DD · **Owner:** @kevyn · **Review every:** 90 days

## At a glance

| Item | Value |
|---|---|
| What it does | <!-- TODO --> |
| Managed by | <!-- TODO: systemd / Komodo / Portainer / cron --> |
| Health check | `<!-- TODO: command or URL placeholder -->` |
| Logs | `<!-- TODO -->` |
| Restart needs approval? | <!-- TODO: yes/no, who --> |
| Users to notify before an outage | <!-- TODO --> |

## Triage

```mermaid
flowchart TD
  A([Alert or report]):::start --> B[Run health check]:::process
  B --> C{Healthy?}:::decision
  C -- Yes --> D[Check upstream and client side]:::process
  C -- No --> E{Known symptom<br/>below?}:::decision
  E -- Yes --> F[Follow that section]:::process
  E -- No --> G[⛔ Escalate to owner]:::stop
  F --> H([Verify + note in log]):::done
  D --> H
  classDef start    fill:#37474f,stroke:#263238,color:#ffffff
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef stop     fill:#b71c1c,stroke:#7f0000,color:#ffffff
```

## <!-- TODO: Symptom name, e.g. "429s from upstream" -->

| | |
|---|---|
| **Symptom** | <!-- TODO: what you see, exact log line --> |
| **Impact** | 🟡 <!-- TODO: who is affected --> |
| **Likely cause** | <!-- TODO --> |

**Check**

1. <!-- TODO -->

**Fix**

> [!WARNING]
> **⚠️ WARNING: Outage.** Restarting drops in-flight requests. Send the outage notice first and get approval if required.

1. <!-- TODO -->

**Verify**

1. <!-- TODO: health check shows 🟢 -->

**Roll back**

1. <!-- TODO -->

## Escalation

| Level | Who | When |
|---|---|---|
| 1 | <!-- TODO --> | |

## See also

- [Deploy](deploy.md): how changes go live and roll back.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
