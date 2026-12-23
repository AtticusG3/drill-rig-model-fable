---
name: plain-english-epics-and-tickets
description: Use when writing or rewriting an epic, issue or sprint summary that a busy or non-technical person will read. Plain English on top, agent brief below a stop line.
---
# Plain-English epics and tickets

Format Gitea epics, issues, and sprint summaries so a non-technical, dyslexic, ADHD, or busy human stakeholder can scan and make decisions in under two minutes, while giving coding agents every technical detail they need out of sight.

## Core rule: split the page in two

Never mix human business decisions with developer jargon, PR lists, or walls of links.

1. **Top half: For the human owner:** plain everyday business/domain English, short sentences, generous whitespace, zero developer jargon, zero bare URLs, and no `#NN` issue numbers in the prose.
2. **Hard visual stop line:** a horizontal rule (`---`) followed by a clear heading (`## 🛑 Stop here: everything below is for your AI helper only`).
3. **Bottom half: For the coding agent:** all technical detail, `#NN` references, checklists, and sprint tables tucked inside collapsed `<details>` blocks so the human never sees a wall of text.

## Top half structure (Human section)

Keep this section calm, scannable, and under one screen where possible:

1. **One short `[!NOTE]` banner** at the very top explaining that this section is in plain English and they can skip everything below the stop line. (Use GitHub alert boxes sparingly: never stack two alert boxes back-to-back.)
2. **`⚡ In short`**: at most 3 short bullets summing up where things stand.
3. **`👉 Start here`**: one single, concrete first action (for example: "Answer Decision 1 below").
4. **Where things stand**: 3 to 5 short bullets in plain domain language (what changed in real-world terms, not code terms).
5. **Decisions waiting on you**: split by urgency using traffic-light markers:
   - **`🔴 Needs your say now`**: decisions blocking active work or carrying real risk.
   - **`🟢 Can wait until later`**: lower-priority or future-phase choices.
   - Format each decision as a short numbered item with simple **Yes / No** or lettered **A / B / C** options. Flag clearly if a step needs outside input (such as a solicitor or accountant) versus what the agent can build right away once approved.
6. **Copy-paste handoff box**: a 3 to 5 line fenced code block the owner can paste straight to their AI agent to kick off the next safe batch of work.

## Writing & accessibility rules (BDA Dyslexia & ADHD friendly)

- **Short sentences:** aim for 10 to 15 words per sentence. One idea per bullet.
- **Generous whitespace:** leave blank lines between headings, bullets, and decisions.
- **Zero dev jargon in the human half:** translate every technical term into a real-world outcome (e.g. "hidden prices leaking behind the scenes", "automatic safety checks", "backing up the site before updates": never "monolithic", "lockfile", "CI", "SRI", "HTTP healthcheck", "PR", "main").
- **Never paste bare GitHub issue or PR URLs:** GitHub auto-expands bare issue/PR URLs into giant blue inline title chips that create unreadable walls of blue text.
- **Avoid bolding whole paragraphs:** bold only short anchor phrases or option labels (`A)`, `B)`, `C)`).
- **Use emoji sparingly as visual anchors:** only on key section headers (`⚡`, `👉`, `🔴`, `🟢`, `🛑`) to aid scanning, not scattered through sentences.

## Bottom half structure (Agent section)

Place everything below `---` and `## 🛑 Stop here` inside separate collapsed `<details>` blocks, following the brief standard in `claude-opus-prompting`.

### For an individual implementation ticket

Put the agent brief in a collapsed `<details>` block using outcome-first structure instead of dictated step-by-step mechanics:

```markdown
<details>
<summary>Agent brief (Goal, Done means, Guardrails, Stop if)</summary>

- **Goal:** One or two sentences on the outcome and why it matters.
- **Done means:** Observable pass/fail checks and exact commands whose output/exit code must be pasted as evidence (e.g. `npm run check`, `npm run smoke`, `npm run build` all exit 0; tests cover X).
- **Where to start:** Exact file paths, symbols, spec links, or `#NN` references the agent wouldn't find quickly.
- **Decisions already made (don't infer these):** Agreed spec choices, scope in/out, and UX/domain constraints.
- **Hard rules:** Branch/PR rules, fictional data only, no real IDs/GUIDs/tokens/`.env`, feature flags OFF by default if applicable.
- **Stop if:** Spec conflicts with code, a check fails for an unexplained reason, or a hard rule would be broken: stop and report instead of improvising.

</details>
```

Keep out of the agent section:
- No ALL-CAPS boosters (`MUST`, `IMPORTANT`), no "double-check / be extra careful" filler, and no repo folder tours the agent can read itself.
- No dictated step-by-step implementation lists unless execution order genuinely matters.
- No real IDs, workspace GUIDs, secrets, credentials, or real client/production data.

### For an epic or sprint summary

```markdown
<details>
<summary>Next sprint: ready for an agent now (N tickets)</summary>

| Ticket | What to do | Notes |
| --- | --- | --- |
| #12 | Short concrete outcome | Dependencies or gotchas |

</details>
```

Recommended collapsed blocks for an epic:
1. **Next sprint: ready for an agent now** (compact table: Ticket | What to do | Notes).
2. **Specialist / blocked tracks** (e.g. compliance, legal, security: exact scope, blockers, and CI checklists).
3. **Owner decision map** (maps each human decision number 1..N above to its exact `#NN` issues).
4. **Later / backlog** (lower-priority items).
5. **Recently finished** (compact table or short grouped bullets: still no bare auto-expanding URLs).

## Verification checklist before publishing

- Read the saved issue back through the Gitea API or the web page (see `docs/agents/issue-tracker.md`).
- Confirm there are no literal `\n` characters and every `<details>` tag is balanced.
- Confirm there are zero bare GitHub URLs anywhere in the body.
- Confirm the human half has zero dev jargon and zero `#NN` clutter.
- Confirm each implementation ticket's agent section has a pass/fail **Done means** (with evidence), **Decisions already made**, and a **Stop if** escape hatch: with no ALL-CAPS filler or dictated mechanics.
- Confirm no secrets, credentials, real IDs/GUIDs, internal IPs, or personal contact details were included.
- Issues stay in Gitea. Still write them as if they could be made public.
