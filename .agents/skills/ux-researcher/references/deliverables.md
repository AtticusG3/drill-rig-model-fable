# UX research deliverables

Templates. Fill them with real data only; anything assumed is marked `[UNVERIFIED]`.

## Interview guide (45 to 60 min)

```markdown
## <Project>: interview guide

### Intro (5 min)
- Purpose, voluntary, recording consent, no wrong answers

### Background (10 min)
- Role and context
- How they do <job> today
- Tools and who else is involved

### Current experience (15 min)
- Walk through the last time they did it (show if possible)
- What works, what frustrates
- How often, and what it costs when it goes wrong

### Depth (15 min)
- Biggest challenge, workarounds, cost of failure
- Prototype reaction only after the current state is understood

### Close (5 min)
- Anything else, their questions, thanks
```

Probes: "Tell me more", "What happened last time?", "What did you do next?"

## Usability test protocol

```markdown
## Test: <feature>
- Format: moderated remote | in person
- Participants: <segment>, n = <number>
- Environment: <local or staging URL>

### Tasks
| ID | Scenario (user goal) | Success looks like | Measures |
|---|---|---|---|
| 1 | You need to ... | ... | completion, time, errors, SEQ |

### After each task
- How hard was that (1 to 7)?
- What confused you?

### At the end
- SUS (optional)
- Overall impression; anything missing
```

## Heuristic audit finding

```markdown
| 3 | Major | Saving a rule gives no confirmation | screenshots/rules-save.png, step 4 | H1 | Show a success toast and update the row in place | Re-run task 2: user states the rule saved without checking the list |
```

## Persona card (proto-persona unless built from research)

```markdown
## <Archetype>  [proto-persona | research-based, n = ...]
**Segment:**
**Job to be done:**
**Context:** (where, when, on what device)
**Goals / Frustrations / Behaviours / What success looks like**
**Quote:** (real, with source, or none)
**Evidence:**
**Not this persona:**
```

## Journey map (one scenario)

| Phase | Actions | Thoughts | Feeling | Touchpoints | Pain | Opportunity |
|---|---|---|---|---|---|---|

## Insight statement

**Because** <evidence>, **we see** <pattern>, **which means** <implication>, **so we recommend** <action>, **checked by** <follow-up>.

## Research record in a repo

`docs/research/<topic>-v1.md`, then `-v2`, `-v3` for later rounds. Never overwrite an earlier study. These pages are point-in-time: `documentation-maintainer` must not rewrite them to match later code.
