# Maths and engineering calculation conventions

[Skill home](../SKILL.md) › Maths

> **Type:** Reference · **Audience:** anyone documenting formulas, models or engineering calcs · **Last reviewed:** 2026-11-21

If the code does maths, the docs show the maths. Someone should be able to check the code against the page with a calculator.

## 1. Writing maths in markdown

Both Gitea and GitHub render KaTeX-style maths (tested 21 Nov 2026).

| Form | Syntax | Use |
|---|---|---|
| Inline (safest) | `` $`\Delta MD`$ `` | Inline symbols, especially with `_`, `*` or `\` inside |
| Inline (short) | `$x^2$` | Simple expressions with no markdown characters |
| Display | a ```` ```math ```` fenced block | Every displayed equation (preferred) |
| Display (alt) | `$$ ... $$` on their own lines | OK, but fences survive more tools |
| Literal dollar | `\$5` | Money in a maths-enabled page |

Rules:

- Use `\cdot` or `\times` for multiplication, never `*`.
- Upright text in maths with `\text{}` and units with `\,\text{m}`: `` $`L = 30\,\text{m}`$ ``.
- Number important equations in a comment on the line above (`<!-- eq 3 -->`) and refer to them as "equation 3" with a heading anchor.
- Keep each equation short enough to read on a phone. Split long ones with intermediate symbols.
- Don't put maths in images. Screen readers can read KaTeX; they can't read a PNG.

## 2. Calc page structure

Use `templates/calc-page.md`. Every calc page has these parts, in this order:

```mermaid
flowchart LR
  P[Purpose]:::process --> S[Symbols table]:::data --> A[Assumptions<br/>and limits]:::decision --> E[Equations]:::process --> W[Worked example]:::process --> C[Check]:::done --> R[References]:::data
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef data     fill:#eceff1,stroke:#607d8b,color:#263238
```

| Part | What goes in it |
|---|---|
| **Purpose** | One or two sentences: what it calculates and where the code uses it (file and function). |
| **Symbols** | Table: symbol, meaning, unit, typical range, code name. Define every symbol before it appears. |
| **Assumptions and limits** | Numbered list. Where the formula stops being valid (for example "inclination above 0.1°; below that the ratio factor is taken as 1"). Edge cases and how the code handles them. |
| **Equations** | Display maths, one idea per block, each followed by a sentence in words. |
| **Worked example** | Real-looking made-up numbers, every step shown, units carried through, final answer rounded and boxed in bold. |
| **Check** | A sanity check: limiting case, dimensional check, reverse calc, or comparison with a published example. Link the unit test that encodes the example. |
| **References** | Paper, standard or textbook, with section or equation number. |

## 3. Symbols table

| Symbol | Meaning | Unit | Range | Code |
|---|---|---|---|---|
| $`\Delta MD`$ | Course length between survey stations | m | 1 to 100 | `course_len_m` |
| $`I_1, I_2`$ | Inclination at stations 1 and 2 | rad (° in UI) | 0 to π | `inc1`, `inc2` |
| $`A_1, A_2`$ | Azimuth at stations 1 and 2 | rad (° in UI) | 0 to 2π | `azi1`, `azi2` |
| $`\beta`$ | Dogleg angle | rad | 0 to π | `dogleg` |
| $`RF`$ | Ratio factor | dimensionless | ≥ 1 | `rf` |

Conventions: Greek for angles, subscripts for station numbers, $`\Delta`$ for differences, SI units unless the page says otherwise. Say whether angles are radians or degrees **in the code**.

## 4. Worked example (format to copy)

Minimum curvature, one course. *Values are made up.*

```math
\cos\beta = \cos(I_2 - I_1) - \sin I_1 \sin I_2 \,(1 - \cos(A_2 - A_1))
```

The dogleg angle comes from the change in inclination and azimuth.

```math
RF = \frac{2}{\beta}\tan\frac{\beta}{2}
```

The ratio factor turns straight-line averages into arc lengths. Take $`RF = 1`$ when $`\beta`$ is near zero.

```math
\Delta TVD = \frac{\Delta MD}{2}(\cos I_1 + \cos I_2)\,RF
```

Inputs: $`\Delta MD = 30\,\text{m}`$, $`I_1 = 0°`$, $`I_2 = 1.5°`$, $`A_1 = A_2 = 45°`$.

1. $`\beta = 1.5° = 0.02618\,\text{rad}`$ (azimuth unchanged, so $`\beta = I_2 - I_1`$).
2. $`RF = \frac{2}{0.02618}\tan(0.01309) = 1.00006`$.
3. $`\Delta TVD = 15 \times (1 + 0.99966) \times 1.00006 = 29.997\,\text{m}`$.

**Answer: ΔTVD = 30.00 m (to 0.01 m).**

Check: for small angles $`\Delta TVD \to \Delta MD`$. 29.997 m against 30 m, so it passes. Unit test: `tests/test_min_curvature.py::test_single_course_1p5deg` (example path).

## 5. Precision and rounding

| Rule | Detail |
|---|---|
| Carry full precision | Round only the final answer, never intermediate steps. |
| Report sensible figures | Match the measurement: survey angles 0.01°, depths 0.01 m (or 0.1 m), pressures 1 kPa. |
| Say the tolerance | Tests and docs state the tolerance used (`abs=1e-6 m`). |
| Floating point | Note any guard on `acos` arguments outside [-1, 1] or division by near-zero. |

## 6. Models, statistics and ML

- State the data the model was fitted or trained on (synthetic or anonymised for anything from a real rig, well or client), date range, and size.
- Give the metric and how it was measured (holdout, cross-validation), with the number.
- Say where it's known to be wrong.
- Projections and forecasts get a chart and a plain sentence on uncertainty ("±15% at 30 days").

## See also

- [Drilling conventions](domain-drilling.md#2-depth-survey-and-position-conventions): the survey conventions these calcs depend on.
- [Code docs](domain-code.md): linking calc pages to functions.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
