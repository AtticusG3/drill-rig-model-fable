<!-- Template: technical manual chapter, docs/manual/NN-<chapter>.md. Delete this line. -->
[Docs home](../README.md) › [Manual](README.md) › <!-- TODO: Chapter N: Title -->

# <!-- TODO: N. Chapter title -->

> **Type:** How-to (manual chapter) · **Audience:** <!-- TODO: drillers, offsiders, DD operators, techs --> · **Last reviewed:** YYYY-MM-DD · **Owner:** @kevyn · **Manual rev:** 1.0

**Units:** SI, oilfield in brackets. **Depth reference:** <!-- TODO: e.g. MD from RT --> **Azimuth reference:** <!-- TODO: grid / true / magnetic -->

## Purpose

<!-- TODO: one line. What this procedure achieves and when you do it. -->

## Before you start

| Item | Detail |
|---|---|
| Who | <!-- TODO: competency or role --> |
| Permits and paperwork | <!-- TODO: SWMS/JHA ref, permit type --> |
| PPE | <!-- TODO --> |
| Tools and parts | <!-- TODO --> |
| Isolation points | <!-- TODO --> |
| Time needed | <!-- TODO --> |

> [!IMPORTANT]
> This chapter supports the site SWMS and JHA. If they disagree, follow the site procedure and raise a docs issue.

## Safety for this job

> [!WARNING]
> **⚠️ WARNING: <!-- TODO: hazard type -->**
> <!-- TODO: source of hazard. --> <!-- TODO: consequence. -->
> 1. <!-- TODO: how to avoid it, imperative, max 20 words. -->

## Overview

```mermaid
flowchart TD
  A([Start]):::start --> B[Prepare and isolate]:::process
  B --> C[⚠️ Hazardous step]:::hazard
  C --> D{Check OK?}:::decision
  D -- No --> E[⛔ Stop and report]:::stop
  D -- Yes --> F([Done, records filled in]):::done
  classDef start    fill:#37474f,stroke:#263238,color:#ffffff
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef stop     fill:#b71c1c,stroke:#7f0000,color:#ffffff
  classDef hazard   fill:#bf360c,stroke:#7f2704,color:#ffffff,stroke-width:3px
```

*Summary: <!-- TODO: one-sentence version of the flow. -->*

## Procedure

1. <!-- TODO: one action per step, max 20 words. -->
2. <!-- TODO -->

   > [!WARNING]
   > **⚠️ CAUTION: <!-- TODO -->** <!-- warning sits BEFORE the risky step -->

3. <!-- TODO: risky step -->

   **Result:** <!-- TODO: what you should see -->

## If it goes wrong

| Symptom | Likely cause | What to do | Call |
|---|---|---|---|
| <!-- TODO --> | | | |

## Records

| Record | Field | Value |
|---|---|---|
| DDR | <!-- TODO --> | |

⬅️ [Previous: <!-- TODO -->](<!-- TODO -->) · [Next: <!-- TODO -->](<!-- TODO -->) ➡️

## See also

- <!-- TODO: [Page](link): why you'd go there. -->

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
