# Writing style: Australian blue-collar technical English

[Skill home](../SKILL.md) › Style

> **Type:** Reference · **Audience:** anyone writing docs · **Last reviewed:** 2026-11-21

Write like an experienced leading hand briefing a capable new starter: straight, practical, exact, and respectful of their time. Technical words where they're the right words. No fluff, no salesmanship, no corporate fog.

## 1. Voice

| Trait | What it means on the page |
|---|---|
| **Straight** | Say the thing. Lead with the answer, then the detail. |
| **Practical** | Every paragraph helps someone do, check or decide something. |
| **Plain** | Common words over fancy ones ("use", not "utilise"). <!-- docs-lint: ignore --> |
| **Exact** | Numbers, units, file paths, versions, commands. No "a few", "soon" or "various". |
| **Active** | "The dispatcher retries the job", not "the job is retried". |
| **Second person** | Talk to the reader as "you". Use "we" only for team decisions ("we pin Go 1.23"). |
| **Calm** | No hype, no exclamation marks, no emoji in prose (emoji are for status cells and callout labels). |
| **Honest** | Say what's broken, flaky or unknown. "Not tested on Windows" beats silence. |

A bit of dry Aussie phrasing is fine where it's clear to everyone ("this'll bite you if the clock drifts"). Skip slang that a non-Australian contractor or a translation tool would trip on ("arvo", "she'll be right", "reckon" in formal steps).

## 2. Mechanics

| Rule | Detail |
|---|---|
| Spelling | Australian (Macquarie). `-ise` not `-ize`, `-our` not `-or`, `-re` for units (`metre`, `litre`), `licence` (noun) / `license` (verb), `practice` (noun) / `practise` (verb), `program` for software, `analyse`, `catalogue`, `aluminium`, `sulfur` (science), `tyre`, `kerb`. |
| Code wins | Identifiers, config keys, API fields and quoted UI text keep their real spelling (`color`, `Initialize()`, `license_key`). Put them in backticks. |
| Sentence length | Procedural steps max 20 words. Descriptive sentences max 25. Paragraphs max 4 to 6 sentences. (ASD-STE100.) |
| Steps | Numbered, imperative, one action each. Condition first: "If the light is red, stop the pump." Result after: "The status shows 🟢 Ready." |
| Headings | Sentence case ("Restart the router"). How-to headings start with a verb. No full stop. |
| Numbers | Numerals for 2 and above, words for zero and one in prose (Style Manual). Always numerals with units, versions, steps and data (`1 m`, `0.5 L/min`). Don't start a sentence with a numeral. |
| Units | Number, space, unit symbol: `25 m`, `3.2 MPa`. Angles and per cent have no space: `45°`, `12%`. Full table in section 5. |
| Dates and times | `21 November 2026` in prose, `2026-11-21` in tables, filenames and stamps. 24-hour time with zone: `15:40 AEST`. |
| Lists | Bullets for unordered sets, numbers for sequences. Keep items parallel. No full stops on fragments; full stops on sentences. |
| Abbreviations | Spell out on first use: "measured depth (MD)". Add to `GLOSSARY.md`. No Latin: "for example" not "e.g.", "that is" not "i.e.", "and so on" not "etc." |
| Punctuation | No em dashes. No en dashes as sentence breaks (en dash only in ranges like `10–20 m`, and `10 to 20 m` is better in prose). Use a full stop, comma, colon or brackets. Single quotes for quoted words in prose, backticks for code. Oxford comma only where it prevents confusion. |
| Capitals | Minimal. Product names as their owners write them (GitHub, Gitea, WITSML). Signal words in safety notices are ALL CAPS (DANGER, WARNING). |
| Links | Descriptive link text. Never "click here" or a bare URL in prose. <!-- docs-lint: ignore --> |

## 3. Banned and flagged phrases

The lint script flags these. Rewrite them.

<!-- docs-lint: off -->
| Don't write | Write |
|---|---|
| Em dash (U+2014) | `.` `,` `:` or `( )` |
| leverage, utilise, utilize | use |
| seamless, seamlessly, robust, cutting-edge, state-of-the-art, best-in-class, world-class, next-generation, game-changer, revolutionary | say what it actually does, with a number |
| delve, dive into, deep dive, unlock, unleash, empower, elevate, supercharge, harness | look at, use, lets you, speeds up |
| in today's fast-paced world, in the ever-evolving landscape, at the end of the day | delete |
| it's important to note that, it's worth noting, please note that, needless to say | delete, or use a NOTE callout |
| simply, just, easily, obviously, of course, straightforward | delete (it's not simple for the person who's stuck) |
| robust solution, comprehensive suite, holistic, synergy, paradigm, ecosystem (for a repo) | name the parts |
| in order to | to |
| prior to, subsequent to | before, after |
| a number of, various, numerous | the actual number |
| should (when you mean must) | must, or "do X" |
| may potentially, could possibly | may, could (pick one) |
| not only X but also Y; it's not X, it's Y | say Y |
| Let's, Great question, Certainly, I hope this helps | delete (that's chat, not docs) |
| color, center, meter (length), organize, analyze, behavior, catalog, gray, license (noun), defense, fulfill, aluminum, tire | colour, centre, metre, organise, analyse, behaviour, catalogue, grey, licence, defence, fulfil, aluminium, tyre |
<!-- docs-lint: on -->

## 4. Do and don't examples

**README intro**

<!-- docs-lint: off -->
> ❌ "This is a robust, cutting-edge solution that seamlessly empowers users to leverage immersive 3D."
>
> ✅ "This is a 3D drilling rig that runs in your browser. It works through connections, trips and stand building, and can follow a live data feed."
<!-- docs-lint: on -->

**Procedure step**

<!-- docs-lint: off -->
> ❌ "It is recommended that, prior to restarting, the operator should ensure that any in-flight requests have been allowed to complete."
>
> ✅ "1. Wait for in-flight requests to finish. Check `/status` shows `active: 0`."
<!-- docs-lint: on -->

**Known problem**

<!-- docs-lint: off -->
> ❌ "In certain edge cases, users may potentially experience suboptimal behavior."
>
> ✅ "If the survey file has a blank azimuth row, the import stops at that row. Fill the gap or delete the row, then import again."
<!-- docs-lint: on -->

**Change note**

<!-- docs-lint: off -->
> ❌ "We're excited to announce a game-changing new retry experience!"
>
> ✅ "Fixed: the poller now retries a failed webhook 3 times, 30 s apart, before marking it failed."
<!-- docs-lint: on -->

**Field instruction**

> ✅ "If the pressure reading climbs above 20 MPa (2,900 psi), stop the pump. Bleed off before you touch the line."

## 5. Units, quantities and symbols (Style Manual + SI)

| Rule | Right | Wrong |
|---|---|---|
| Same unit and decimals when comparing | `1.5 L` and `2.0 L` | `1,500 mL` and `2 L` |
| Imperial only where the reader works in it, SI first | `20 MPa (2,900 psi)` | `2900 psi` alone in an AU field doc |
| Space between number and symbol | `25 m`, `3.2 MPa`, `150 L/min` | `25m`, `3.2MPa` |
| Degrees of angle and per cent: no space | `45°`, `12%` | `45 °`, `12 %` |
| Degrees Celsius: space (SI brochure) | `45 °C` | `45°C`, `45 deg C` |
| Symbols don't take plurals or full stops | `10 kg` | `10 kgs`, `10 kg.` |
| Units spelled out with no number, and in full at the start of a sentence | "measured in metres" | "measured in m" |
| Ranges | `10 to 20 m` in prose, `10–20 m` in tables | `10m-20m` |
| Large numbers | `12,500` (comma, per the Style Manual); right-align number columns in tables | `12500`, `12.500` |
| Decimal | `0.5` (leading zero) | `.5` |

## 6. Plain-English swap list

| Instead of | Use |
|---|---|
| commence, initiate | start |
| terminate | stop, end |
| facilitate | help, let |
| endeavour | try |
| ascertain | find out, check |
| additional | more, extra |
| approximately | about (or `~` in tables) |
| sufficient | enough |
| in the event that | if |
| at this point in time | now |
| functionality | feature, function |
| methodology | method |

## See also

- [Visuals](visuals.md): when a table or diagram beats a sentence.
- [Drilling conventions](domain-drilling.md): units and safety wording for field docs.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
