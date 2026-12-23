---
name: stage-loop
description: Run one stage of an improvement plan through plan, code, review, test and fix until its pass gate clears. Use when asked to run or resume a stage.
disable-model-invocation: true
---

# Stage loop

You are the orchestrator. You plan, hand out work and run the gate. You do not write application code and you do not grade it.

## Before a stage

1. Read `AGENTS.md`, the plan in `docs/plans/`, the linked spec and the stage's contract.
2. Check that the owner has approved starting this stage and that the previous stage is merged. Branch from `main` as `stage/<n>-<slug>`.
3. Run `check`, `smoke` and `build` on the untouched branch. If one fails, stop and report.
4. Confirm that web search and a Playwright browser both work. If not, stop. Don't swap browser evidence for reading code.

## The loop

1. **Plan.** Write the contract, `docs/plans/contracts/stage-<n>.json`, before any code. Each criterion is one observable result with one grader. Have `qa-tester` challenge it for vague, missing or untestable criteria. Commit it.
2. **Code.** Give each work item to one builder: `builder`, `shader-engineer` or `animator`. Builders sharing files run one after another. Each commits its own work.
3. **Review.** `code-reviewer` reads the diff in a fresh context. `art-director` joins when the picture changes.
4. **Test.** `qa-tester` runs the commands and drives the built page in Playwright.
5. **Gate.** Record each grader's result in `.stage/<n>/results.json`, then run `node scripts/stage-gate.mjs <n>`.
6. **Fix.** Send the failed criteria and their evidence to a builder, then repeat steps 3 to 5 on the new commit. Grade every criterion again, because a fix can break something that passed.

## Stop rules

- At most 3 fix rounds. Then stop and report what failed, what was tried and your recommendation.
- Stop early if the same criterion fails twice for the same reason, the spec conflicts with the code, or a repo rule would have to be broken.
- Never loosen a criterion after coding starts without the owner's OK.

## Handing out work

Point to files, don't paste them. Each brief names the role file in `.agents/agents/`, the branch and commit, the criteria ids, the evidence folder and what is out of scope. Tell graders what to check, never what the builder thinks of the work.

## Results file

```json
{
  "stage": 1,
  "round": 0,
  "commit": "<full sha graded>",
  "criteria": {
    "S1-01": { "pass": true, "by": "qa-tester", "evidence": ["round-0/feed-text.json"] }
  }
}
```

`round` is the number of fix rounds used. Evidence paths are relative to `.stage/<n>/`, which git ignores. Copy a grader's verdict as given.

The gate checks that the record is complete. It cannot tell whether evidence is honest or whether the named grader really did the work, so open the evidence yourself before you record a pass.

## After the gate

Open one PR for the stage with the gate output, before and after pictures if the view changed, and what was not tested. The owner merges. Deploying needs a separate approval.
