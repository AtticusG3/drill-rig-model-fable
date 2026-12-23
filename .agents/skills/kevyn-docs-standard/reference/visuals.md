# Visuals: flowcharts, colour, tables and callouts

[Skill home](../SKILL.md) › Visuals

> **Type:** Reference · **Audience:** anyone writing docs · **Last reviewed:** 2026-11-21

We like pictures, tables and a bit of colour. The aim is a page you can scan from across the room: headings, a diagram, a table, short steps. Not a wall of grey.

## 1. When to use what

| Situation | Use | Not |
|---|---|---|
| A process with 3+ steps or any branch | Mermaid `flowchart` | Paragraphs |
| Request or message flow between services | Mermaid `sequenceDiagram` | Bullet list of "then X calls Y" |
| States and transitions (job, ticket, rig status) | Mermaid `stateDiagram-v2` | Prose |
| System layout | Mermaid `flowchart LR` with `subgraph` per host or layer | ASCII art |
| Timeline or rollout | Mermaid `gantt` or `timeline` | Date list |
| Data model | Mermaid `erDiagram` | Field-by-field prose |
| Comparing options, config keys, units, limits | Table | Paragraphs |
| Status of many things | Table with emoji status column | Coloured text alone |
| A gotcha, tip or hazard | Alert callout (`> [!WARNING]`) | Bold sentence in a paragraph |
| Long log, full config, optional detail | `<details>` block | Pasting it inline |
| Heavily coloured matrix that must look the same everywhere | Generated SVG (`scripts/table2svg.py`) in `docs/assets/` | Inline HTML styles |

**Wall-of-text rule:** never more than about 5 short paragraphs in a row without a heading, table, list, diagram or callout. The lint script warns at 6.

## 2. Palette

Contrast-checked against WCAG 2.2 (text on fill >= 4.5:1). Colour-blind note: red and green look alike to about 1 in 12 blokes, so the shape, emoji or word must carry the meaning too.

| Role | Emoji | Mermaid class | Fill | Stroke | Text | Contrast |
|---|---|---|---|---|---|---|
| Done, OK, safe | 🟢 | `done` | `#1b5e20` | `#0f3d13` | `#ffffff` | 7.9:1 |
| Process step, info | 🔵 | `process` | `#0d47a1` | `#082f6b` | `#ffffff` | 8.6:1 |
| Decision, watch, partial | 🟡 | `decision` | `#f9a825` | `#c17900` | `#000000` | 10.7:1 |
| Stop, fail, blocked | 🔴 | `stop` | `#b71c1c` | `#7f0000` | `#ffffff` | 6.6:1 |
| Safety-critical step | ⚠️ | `hazard` | `#bf360c` | `#7f2704` | `#ffffff` | 5.6:1 |
| Start, end, external system | ⬛ | `start` / `ext` | `#37474f` | `#263238` | `#ffffff` | 9.7:1 |
| Data store, file, input | ⚪ | `data` | `#eceff1` | `#607d8b` | `#263238` | 11.4:1 |
| Manual or human step | 🟣 | `manual` | `#4a148c` | `#2a0a52` | `#ffffff` | 11.9:1 |

Light shades for Gitea `<span>` cell highlights (dark text on light fill):

| Meaning | Background | Text | Contrast |
|---|---|---|---|
| Good | `#c8e6c9` | `#1b5e20` | 5.9:1 |
| Watch | `#fff9c4` | `#5d4037` | 8.7:1 |
| Bad | `#ffcdd2` | `#b71c1c` | 4.7:1 |
| Info | `#e3f2fd` | `#0d47a1` | 7.6:1 |

### Paste-ready classDef block

```text
  classDef start    fill:#37474f,stroke:#263238,color:#ffffff
  classDef ext      fill:#37474f,stroke:#263238,color:#ffffff,stroke-dasharray:4 3
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef stop     fill:#b71c1c,stroke:#7f0000,color:#ffffff
  classDef hazard   fill:#bf360c,stroke:#7f2704,color:#ffffff,stroke-width:3px
  classDef data     fill:#eceff1,stroke:#607d8b,color:#263238
  classDef manual   fill:#4a148c,stroke:#2a0a52,color:#ffffff
```

## 3. Mermaid snippets

Rules: top-down (`TD`) for procedures, left-right (`LR`) for architecture and pipelines. Max about 15 nodes; split bigger ones. Labels are short verb phrases. Decisions are diamonds `{}` with labelled exits. Use `<br/>` for line breaks. Put the classDef block at the bottom. Put a one-line text summary under every diagram so the page still makes sense if the diagram doesn't render.

### Procedure with a decision

```mermaid
flowchart TD
  A([Start shift handover]):::start --> B[Read last DDR]:::process
  B --> C{Any open<br/>hazards?}:::decision
  C -- Yes --> D[⚠️ Brief crew on hazard<br/>before work starts]:::hazard
  C -- No --> E[Check survey tool status]:::process
  D --> E
  E --> F{Tool OK?}:::decision
  F -- No --> G[⛔ Stop: call DD supervisor]:::stop
  F -- Yes --> H([Resume drilling]):::done
  classDef start    fill:#37474f,stroke:#263238,color:#ffffff
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef stop     fill:#b71c1c,stroke:#7f0000,color:#ffffff
  classDef hazard   fill:#bf360c,stroke:#7f2704,color:#ffffff,stroke-width:3px
```

*Summary: read the DDR, brief any hazards, check the survey tool, stop and call the supervisor if it's faulty.*

### Architecture with hosts as subgraphs

```mermaid
flowchart LR
  U([Client]):::start --> R[router]:::process
  subgraph GPU host
    R --> M1[model server A]:::process
    R --> M2[model server B]:::process
  end
  R --> L[(usage ledger)]:::data
  R -. fallback .-> P[peer router]:::ext
  classDef start   fill:#37474f,stroke:#263238,color:#ffffff
  classDef ext     fill:#37474f,stroke:#263238,color:#ffffff,stroke-dasharray:4 3
  classDef process fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef data    fill:#eceff1,stroke:#607d8b,color:#263238
```

Use placeholder names in public or mirrored repos. No real hostnames, IPs or ports.

### Sequence

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant R as Router
  participant B as Backend
  C->>R: POST /v1/chat (model=X)
  alt model loaded
    R->>B: forward
  else not loaded
    R->>B: load X (evict idle)
    B-->>R: ready
    R->>B: forward
  end
  B-->>R: stream tokens
  R-->>C: stream tokens
```

### State

```mermaid
stateDiagram-v2
  [*] --> Queued
  Queued --> Running: slot free
  Running --> Review: PR opened
  Review --> Merged: checks green + settle window
  Review --> Running: changes requested
  Running --> Failed: error
  Failed --> Queued: retry (max 3)
  Merged --> [*]
```

## 4. Tables

- Every table has a header row (both Gitea and GitHub shade it, so you get shaded headers free).
- First column is the thing; last column is the note or link.
- Right-align numbers with `|---:|`. Same units and decimals down a column; unit in the header (`Depth (m)`).
- Status columns use emoji plus a word: `🟢 OK`, `🟡 Watch`, `🔴 Fail`, `🔵 Planned`, `⚪ N/A`. Put the legend above the table or in the docs index.
- Keep cells short. If a cell needs a paragraph, it's a section, not a cell.
- Over ~12 rows, sort it (alphabetical, by status, or by order of use) and say how.

### Status table (portable)

```markdown
| Service | Status | Owner | Note |
|---|---|---|---|
| router | 🟢 OK | @kevyn | |
| dispatcher | 🟡 Watch | @kevyn | 429s from upstream, see [runbook](runbook.md#429s) |
| backup | 🔴 Fail | @kevyn | Last good run 2026-11-19 |
```

### Gitea-only cell shading

Gitea keeps `color` and `background-color` on `<span>` (tested 21 Nov 2026). GitHub strips them, so the emoji and word still have to say it all.

```markdown
| Check | Result |
|---|---|
| Lint | <span style="background-color:#c8e6c9;color:#1b5e20">🟢 Pass</span> |
| Links | <span style="background-color:#ffcdd2;color:#b71c1c">🔴 2 broken</span> |
```

Don't put `style` or `bgcolor` on `<td>` or `<th>`: both renderers strip it and a raw `<td>` inside a pipe table breaks the row.

### Fully coloured table (SVG)

When the colour really matters (risk matrix, rig schedule), generate an SVG:

```bash
python3 scripts/table2svg.py docs/assets/risk.csv docs/assets/risk.svg --status-col Risk
```

Embed with `![Risk matrix: see table below for text version](assets/risk.svg)` and put the same data as a plain table in a `<details>` block under it.

## 5. Callouts

| Alert | Use for | Renders |
|---|---|---|
| `> [!NOTE]` | Extra info the reader may skip | Blue |
| `> [!TIP]` | Faster or better way | Green |
| `> [!IMPORTANT]` | Must-know to succeed; also NOTICE (property or data damage) | Purple |
| `> [!WARNING]` | WARNING or CAUTION level hazard; data-loss risk | Amber |
| `> [!CAUTION]` | DANGER level hazard; irreversible action | Red |

```markdown
> [!WARNING]
> **⚠️ WARNING: Stored pressure.** The line can hold 20 MPa (2,900 psi) after the pump stops.
> Bleed the line to 0 before you break any connection.
```

The bold signal word decides the severity, not the box colour (GFM's "Caution" box is the red one, which is DANGER level for us). Full safety format: [Drilling conventions](domain-drilling.md#4-safety-notices).

One callout per screen, roughly. If everything is a warning, nothing is.

## 6. Images and assets

- Commit diagrams to `docs/assets/` as SVG (preferred) or PNG, with the source (`.mmd`, `.drawio`, `.csv`) beside them.
- Every image has alt text that says what it shows, not "diagram".
- Screenshots: crop tight, blur or replace any real names, hostnames, client data or tokens, and add a caption with the version they show.
- Badges (shields.io) only in the README header, max about 5, and never pointing at internal URLs from a public repo.
- Inline `<svg>` doesn't render on either platform. Use a file.

## 7. Render matrix (tested on our Gitea, 21 Nov 2026)

| Feature | Gitea | GitHub |
|---|---|---|
| Mermaid incl. `classDef` colours | 🟢 | 🟢 |
| Maths (`$..$`, `` $`..`$ ``, `$$`, ```` ```math ````) | 🟢 | 🟢 |
| Alerts (5 types) | 🟢 | 🟢 |
| `<details>`, footnotes, task lists | 🟢 | 🟢 |
| Definition lists (`Term` / `: def`) | 🟢 | 🔴 use a table |
| `<span style="color/background-color">` | 🟢 | 🔴 stripped |
| `style`/`bgcolor` on table cells, `<font>`, inline `<svg>` | 🔴 | 🔴 |
| Wiki `_Sidebar` and `_Footer` | 🟢 | 🟢 |

## See also

- [Structure](structure.md): where the diagrams go.
- [Style](style.md): words that go with the pictures.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
