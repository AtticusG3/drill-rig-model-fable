# Heuristic audit framework

Condensed from `richhemsley3/claude-design-skills` `ux-heuristics/references/evaluation-framework.md` (MIT), with Krug's principles added as ideas. Cite findings by the IDs here (`H1` to `H10`, `L-Hick`, and so on).

## How to run it

1. List the main tasks for each user type (from the product context).
2. Walk each task in the real UI. Screenshot every state: loading, empty, error, success, no permission, very long content.
3. Check each screen against H1 to H10, then the Laws that apply.
4. Log findings with evidence and severity. Note strengths too, so a fix doesn't break what works.
5. Trunk test (Krug) on any page reached cold: what site or app is this, what page am I on, what are the main sections, what can I do here, where am I in the structure, how do I search?

## Nielsen's 10 heuristics

| ID | Heuristic | Check | Common failures | Usually Critical when |
|---|---|---|---|---|
| H1 | Visibility of system status | Loading shown for anything over about 400 ms; every action gives feedback; state changes are explained | Async with no spinner, form submit with no result, items vanishing silently, disabled buttons with no reason | the user can't tell if an action worked |
| H2 | Match the real world | User's words, not internal names; real-world order and conventions; acronyms explained | HTTP codes or stack traces shown to users, field names like `user_id`, database order instead of logical order | jargon stops the task |
| H3 | User control and freedom | Undo, Cancel, working Back, drafts kept, confirm before destroying | No undo on delete, wizard with no back, Back loses data, ambiguous X | work is lost or the user is trapped |
| H4 | Consistency and standards | Same word, icon and behaviour for the same thing; platform conventions followed | Save, Submit and Apply for one action; primary button moves sides; tone changes in errors | inconsistency hides how to finish |
| H5 | Error prevention | Constrained inputs, good defaults, guard rails, inline validation, confirm high-stakes actions | Free-text dates, contradictory options allowed, validation only on submit | money, data or privacy is at stake |
| H6 | Recognition over recall | Actions visible, context carried between screens, icons labelled, where-am-I shown | Icon-only toolbars, forms that need info from a previous screen, hidden gestures | the main task needs memory |
| H7 | Flexibility and efficiency | Shortcuts that are discoverable, bulk actions, remembered preferences | No bulk select on a list of hundreds, no way to reuse settings | power users do the task many times a day (Major) |
| H8 | Minimalist design | Every element serves the task; clear hierarchy; decoration earns its place | Every metric on the dashboard, competing calls to action, decoration that hurts reading | noise hides the critical information (Major) |
| H9 | Recover from errors | Plain message next to the cause, says what to do, keeps input, colour plus icon plus text | "Something went wrong", errors far from the field, form cleared on error, red as the only signal | no recovery path |
| H10 | Help and documentation | Help at the point of need, searchable, step lists, skippable onboarding that can be found again | Video-only help, undefined terms, tours that highlight everything | non-obvious features have no help (Major) |

## Laws of UX (apply where relevant)

| ID | Law | What to check |
|---|---|---|
| L-Hick | Hick's law and choice overload | Fewer choices at decision points; recommended option marked; filters and search for long lists |
| L-Load | Cognitive load, Miller, chunking | Grouped content, numbers formatted in chunks, side-by-side comparison instead of remembering |
| L-Fitts | Fitts's law | Targets at least 44 by 44 px on touch, 24 by 24 px on desktop (WCAG 2.2); destructive actions away from constructive ones |
| L-Doherty | Doherty threshold | Response under 400 ms, or immediate feedback (skeleton, optimistic update, progress) |
| L-Flow | Flow | No interruptions during focused tasks; no slow transitions |
| L-Gestalt | Proximity, similarity, common region, connectedness | Labels closer to their own field; links look different from text; groups match logic; steps visibly connected |
| L-Serial | Serial position | Key items first or last in navigation and lists |
| L-Isolation | Von Restorff | One primary action stands out, and not by colour alone |
| L-Attention | Selective attention, banner blindness, change blindness | Important notices don't look like ads; not many things changing at once |
| L-Jakob | Jakob's law | Works like the other tools these users already know |
| L-Tesler | Tesler's law | Complexity the system can absorb, it does (defaults, inference), not the user |
| L-Peak | Peak-end rule | The worst moment and the last moment of the flow are handled well |
| L-Goal | Goal gradient | Progress is shown, so users can see they're close to done |

## Krug's principles (quick diagnostic)

- **Don't make me think:** every question a user has to ask ("is this clickable?", "what does this mean?") is a finding.
- **Users scan, satisfice and muddle through:** design for skimming. Front-load labels and make the first reasonable choice the right one.
- **Omit needless words:** cut instructions nobody reads and happy talk.

## Scoring (summary only)

Start at 10. Take off about 2 for each heuristic with a Critical or Major failure, and about 1 for each with only Minor failures. 9 to 10: no Major or Critical issues. 6 to 8: some Major issues. 3 to 5: a Critical issue or many Majors. 2 or less: core tasks blocked. Always state what it would take to reach 10.

## Report sections

Summary (score, top 3), Critical, Major, Minor (each with evidence, ID, fix and how to validate), Strengths, prioritised recommendations. See the main `SKILL.md` for the table format.
