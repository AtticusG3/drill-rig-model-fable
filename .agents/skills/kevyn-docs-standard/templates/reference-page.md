<!-- Template: docs/reference/<thing>.md for config, CLI or API. Delete this line. -->
[Docs home](../README.md) › [Reference](README.md) › <!-- TODO: Config reference -->

# <!-- TODO: Config reference -->

> **Type:** Reference · **Audience:** developers and operators · **Last reviewed:** YYYY-MM-DD · **Owner:** @kevyn · **Applies to:** v<!-- TODO -->

## How config is loaded

```mermaid
flowchart LR
  D[Built-in defaults]:::data --> F[Config file]:::data --> E[Env vars]:::data --> C[CLI flags]:::data --> R([Effective config]):::done
  classDef data fill:#eceff1,stroke:#607d8b,color:#263238
  classDef done fill:#1b5e20,stroke:#0f3d13,color:#ffffff
```

*Later sources override earlier ones.*

## Keys

| Key | Type | Default | Allowed | Env var | Reload | Description |
|---|---|---|---|---|---|---|
| `TODO` | | | | | 🟢 hot / 🟡 restart | |

## Full example

```yaml
# TODO: complete working example, placeholder secrets only
server:
  listen: "127.0.0.1:8080"
auth:
  token: "<APP_TOKEN>"   # set via env, never commit
```

## Errors

| Error | Cause | Fix |
|---|---|---|
| <!-- TODO --> | | |

## See also

- <!-- TODO -->

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
