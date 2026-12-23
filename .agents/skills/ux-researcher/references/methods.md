# UX research methods

## Pick by question

| Type | When | Methods | The agent can run it? |
|---|---|---|---|
| Exploratory | Problem unclear, new domain | Interviews, contextual inquiry, diary study | Plan only; the owner runs sessions, the agent synthesises |
| Evaluative | A design or build exists; ship or not | Heuristic audit, cognitive walkthrough, usability test | Heuristic audit and walkthrough yes; usability test plan only |
| Generative | Need ideas or information architecture | Card sort, tree test, workshop | Plan only |
| Validation | Need numbers | Survey, analytics funnel, A/B | Survey design yes; analysis if data is supplied |
| Market | Positioning, conventions | Competitive flow review plus heuristic benchmark | Yes (public products only) |

## Starting sample sizes

| Method | Start with | Notes |
|---|---|---|
| Interviews (one segment) | 5 to 8 | Themes usually repeat by about 5; each extra segment needs its own set |
| Moderated usability test | 5 to 8 per round | Fix between rounds rather than running one big round |
| Card sort | 15 to 30 | More for a stable grouping |
| Tree test | 50 or more | Success rates need numbers |
| Survey pilot | 5 to 10 | Before the real send |

## Cognitive walkthrough (the agent can run)

For each step of a task, as the target user, ask:

1. Will they try to do the right thing here?
2. Will they notice the right control is available?
3. Will they connect that control with what they want?
4. After acting, will they see that it worked?

A "no" on any question is a finding; cite the step and the screenshot.

## Quantitative

- Survey: one goal per question, Likert plus one open "why", pilot first, decide the analysis before sending.
- Analytics: a funnel with drop-off by segment (device, mode). Note what isn't tracked.
- A/B: a hypothesis, one primary metric, the smallest effect worth detecting, and a run length. Report confidence intervals, not just p-values.
- Task metrics: completion, time on task, errors, SEQ (1 to 7) after each task, SUS (optional) at the end.

## Triangulation

An insight is stronger when two or more of these agree: sessions, analytics, support notes, competitive review, heuristic audit, code (for example, an error state that exists but is never shown).

## Bias controls

- Word tasks as goals ("you need to see how a stand gets racked"), never click paths.
- Rotate the order of designs or prototypes.
- Use a separate note-taker when possible.
- Review competitors before defending the current UI.
- Name your own bias in the report: the agent built or reviewed some of these UIs.

## Accessibility pass (every audit)

- Keyboard only through the main flow: order, visible focus, no traps.
- Contrast: text 4.5:1, large text and UI edges 3:1 (WCAG 2.2 AA).
- Colour is never the only signal for status.
- Screen reader spot check: labels on controls, headings in order, live regions for async results.
- Reduced motion respected.

## Continuous discovery

While a product is being built, small regular touchpoints beat one big study. Revisit personas when roles or workflows change.
