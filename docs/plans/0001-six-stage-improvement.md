[Docs home](../README.md) › Plans › Plan 0001: six-stage improvement

# Plan 0001: six-stage improvement

> **Type:** Reference (plan) · **Audience:** owner, developers and agents · **Last reviewed:** 2027-01-02 · **Owner:** @kevyn

**Status: approved.** The owner approved the six stages, their order and the extra builder role on 2026-12-23, and gave the go-ahead for stage 1. Each later stage needs its own go-ahead.

**Order changed on 2026-12-23.** Stage 1 is merged. The owner moved the visual work forward and set photorealism as the target. The stages now run 1, 4, 5, 6, 2, 3. They keep their numbers so contracts and results still match.

**Stage 7 added on 2026-12-24.** The simulator will be used in training, so the owner approved a drilling accuracy stage. It runs after stage 4 and before stage 5. The stages now run 1, 4, 7, 5, 6, 2, 3. Crew, incidents and easter eggs join stages 5 and 6.

**Stage 7 split on 2026-12-25.** The owner approved building it in two parts. Part A (7A) is the procedure, pumps, trip tank readings and racking layout, with its criteria in [contracts/stage-7.json](contracts/stage-7.json). Part B (7B) is the surface equipment, with its own contract and budget after part A. [Plan 0002](0002-stage-7b.md) is the draft for part B and adds the floor tool faults the owner found on the live site.

**Stages 5 and 6 approved on 2027-01-02.** Kevyn has approved stages 5 and 6 to be worked by the Stitch Loop "Photoreal outback rig". That loop uses the pass criteria, grading views and budgets in [spec 0002](../specs/0002-photoreal-picture.md) as its metrics. In-repo `stage-loop` agents should coordinate with open Stitch PRs instead of duplicating them.

Each stage is one PR and must clear its pass gate before the next one starts.

## The loop

```mermaid
flowchart LR
  P[Plan and contract] --> C[Code]
  C --> R[Review]
  R --> T[Test]
  T --> G{Gate}
  G -->|Fail, up to 3 fix rounds| F[Fix]
  F --> R
  G -->|Still failing| O[Owner decides]
  G -->|Pass| M[PR for owner to merge]
```

The [stage-loop skill](../../.agents/skills/stage-loop/SKILL.md) has the full steps. `scripts/stage-gate.mjs` compares a written contract with the graders' results and saved evidence. It checks that the record is complete, not that the evidence is honest.

## Who does what

| Role | Job | Writes app code |
|---|---|---|
| Orchestrator | Plans, hands out work, runs the gate | No |
| [Builder](../../.agents/agents/builder.md) | Simulation, telemetry and interface | Yes |
| [Shader engineer](../../.agents/agents/shader-engineer.md) | Shaders, materials, light, draw calls | Yes |
| [Animator](../../.agents/agents/animator.md) | Rig motion, timing and camera | Yes |
| [QA tester](../../.agents/agents/qa-tester.md) | Commands and Playwright tests | No |
| [Art director](../../.agents/agents/art-director.md) | Visual target and visual grading | No |
| [Code reviewer](../../.agents/agents/code-reviewer.md) | Correctness, repo rules and scope | No |

Every helper needs web search and Playwright.

## Stages

Every gate also needs `check`, `smoke` and `build` to pass, no page errors, and no High or Medium review findings.

| Stage | Work | Lead | Extra gate |
|---|---|---|---|
| 1. Safe feed | Feed text shown as text, feed settings limited | Builder | Script in feed text does not run in the built page |
| 2. Correct live data | Timing, units, pumps, shared rig rules | Builder | Each of the 13 faults listed in spec 0001 makes a check fail |
| 3. Page and phones | WebGL message, `wss://` prompt, number keys, control names, quality recovery, "Trip out" | Builder | Keyboard-only and phone-size runs pass in Playwright |
| 4. Lighter graphics | Distant shadows, static parts merged, hose updated in place, hidden labels skipped | Shader engineer | Overview draw calls below the target in the contract, with no visible loss |
| 7. Drilling accuracy | Hole depth, trip out and trip in, racking side, well control and mud equipment | Builder | Every criterion in spec 0004 passes, and no existing rig rule is loosened |
| 5. Better picture | Ground and pad edge, wear, contact shadows, light, crew and site clutter | Shader engineer | Art director scores 4 or more on each named area, within the stage 4 budget |
| 6. Better motion | Starts and stops, pipe handling, camera moves, crew work, incidents, easter eggs, full regression | Animator | Rig rules hold at every step and speed, and earlier gates still pass |

Stages 1 to 3 build [spec 0001](../specs/0001-feed-hardening.md), except its distant shadow work, which is in stage 4. The rest of stage 4, and stages 5 and 6, build [spec 0002](../specs/0002-photoreal-picture.md), which the owner approved on 2026-12-23 along with the start of stage 4. Stage 7 builds [spec 0004](../specs/0004-drilling-accuracy.md). The crew, incidents and easter eggs in stages 5 and 6 build [spec 0003](../specs/0003-site-life-and-safety.md).

Stage 1 has a [draft contract](contracts/stage-1.json). The other contracts are written at the start of their stages.

## Known limits

- **Speed:** a software browser can count draw calls but cannot measure a real frame rate. Stages 4 to 6 need a check on a real computer and phone.
- **Pictures:** some textures use unseeded random numbers, so shots can differ between loads. Stage 4 fixes the seed before pictures are compared pixel by pixel.
- **CI:** browser tests are run by hand. In a trial, software rendering took 22 to 56 seconds a shot.
- **Judgement:** the art director's scores are opinion backed by pictures. The owner has the final say.

## Where the approach came from

- [Anthropic: harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps): a separate builder and evaluator, an agreed contract, and an evaluator that uses the running page.
- [Anthropic: long-running agent examples](https://github.com/anthropics/cwc-long-running-agents): criteria start as failed, and passing needs evidence.
- [Gatehouse Studio](https://dev.to/gatehousestudio1226/stop-letting-claude-code-mark-its-own-homework-2cpn): the lead writes no code, and retries are capped.
- [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) and [GameForge](https://github.com/AlterLab-IEU/AlterLab_GameForge): studio roles and browser testing for 3D pages.

The role files are written for this repo, not copied.

## See also

- [Spec 0001: feed hardening](../specs/0001-feed-hardening.md): the behaviour stages 1 to 3 build.
- [Spec 0002: photoreal picture](../specs/0002-photoreal-picture.md): the picture and motion stages 4 to 6 build.
- [Spec 0003: site life and safety](../specs/0003-site-life-and-safety.md): crew, incidents and easter eggs.
- [Spec 0004: drilling accuracy](../specs/0004-drilling-accuracy.md): the procedures and equipment stage 7 builds.

## Linked from

<!-- backlinks:start -->
- [AGENTS.md](../../AGENTS.md)
- [Docs home](../README.md)
- [Plan 0002: stage 7 part B, floor tools and surface equipment](0002-stage-7b.md)
- [Spec 0002: photoreal picture](../specs/0002-photoreal-picture.md)
- [Spec 0003: site life and safety](../specs/0003-site-life-and-safety.md)
- [Spec 0004: drilling accuracy](../specs/0004-drilling-accuracy.md)
<!-- backlinks:end -->
