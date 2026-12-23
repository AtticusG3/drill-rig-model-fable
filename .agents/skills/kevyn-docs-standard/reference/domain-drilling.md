# Drilling and rig documentation conventions

[Skill home](../SKILL.md) › Drilling

> **Type:** Reference · **Audience:** anyone documenting drilling tools, surveys, BHAs, WITS feeds or rig procedures · **Last reviewed:** 2026-11-21

Field docs get read on a tablet in the doghouse with gloves on. Short steps, big tables, units on everything, and hazards where you can't miss them.

> [!IMPORTANT]
> Docs support the site's SWMS, JHA, permits and supervisor instructions. They never replace them. If a doc and a site procedure disagree, the site procedure wins and the doc gets a ticket.

## 1. Units

State the unit system at the top of every manual and calc page, and keep a units appendix. SI first. Put oilfield units in brackets when the crew or the tool reads in them.

| Quantity | SI (primary) | Oilfield (in brackets) | Exact or standard factor |
|---|---|---|---|
| Depth, length | m | ft | 1 ft = 0.3048 m (exact) |
| Hole, bit, pipe diameter | mm | in | 1 in = 25.4 mm (exact) |
| Pressure | kPa, MPa | psi | 1 psi = 6.894757 kPa |
| Flow rate | L/min | gpm (US) | 1 US gal = 3.785412 L |
| Fluid density | kg/m³ or SG | ppg | 1 ppg = 119.8264 kg/m³ |
| Weight on bit, hook load | kN or t | klbf | 1 lbf = 4.448222 N |
| Torque | N·m, kN·m | ft·lbf | 1 ft·lbf = 1.355818 N·m |
| Rate of penetration | m/h | ft/h | |
| Temperature | °C | °F | °F = °C × 9/5 + 32 |
| Dogleg severity | °/30 m | °/100 ft | °/30 m = °/100 ft × 0.984252 |
| Angles | ° (decimal degrees) | | Not deg-min-sec in data |

Rules:

- Write it as `1,250.0 m (4,101.0 ft)`. Same decimals down a column.
- Core and casing sizes keep their trade designations (`HQ`, `NQ`, `PQ`, `HWT`), with nominal hole diameter in mm the first time.
- Code and data files: store SI internally and convert at the edges. Say so in the config reference.
- Never mix unit systems in one column or one input field.

## 2. Depth, survey and position conventions

These are the ones that cause wrong holes. Every survey-related page must state them in a conventions table like this:

| Item | State it as | Example |
|---|---|---|
| Depth reference | Datum name and its elevation | `MD from RT. RT = 3.2 m above GL. GL = 245.6 m AHD.` |
| MD | Measured depth along the hole from the depth reference | `MD 412.5 m` |
| TVD | True vertical depth below the depth reference | `TVD 398.1 m` |
| TVDSS / RL | Below sea level, or reduced level (AHD) | `RL -152.5 m AHD` |
| Inclination vs dip | **Say which.** Oil and gas inclination: 0° vertical, 90° horizontal. Mineral dip: from horizontal, negative down (-90° = vertical down). | `Inc 30.0°` = `Dip -60.0°` |
| Azimuth reference | True, grid or magnetic north | `Azi 045.0° grid (MGA2020 zone 55)` |
| Corrections | Declination, grid convergence, total correction, sign convention, magnetic model and date | `Dec +11.2° (IGRF-14, 2026-11-21), conv -0.8°, total +12.0°` |
| Coordinates | Datum and projection | `GDA2020 / MGA zone 55, easting/northing in m` |
| Survey calc method | Name it | `Minimum curvature` |
| Toolface | Gravity (high side) or magnetic, and the switch-over inclination | `GTF above 5° inc, MTF below` |
| Survey tool offset | Bit-to-sensor distance | `Survey point 14.2 m behind the bit` |

Survey tables use these columns (drop what doesn't apply, keep the order):

| MD (m) | Inc (°) | Azi (° grid) | TVD (m) | North (m) | East (m) | VS (m) | DLS (°/30 m) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.0 | 0.00 | 0.00 | 0.0 | 0.00 | 0.00 | 0.00 | 0.00 |
| 30.0 | 1.50 | 45.00 | 30.0 | 0.28 | 0.28 | 0.39 | 1.50 |

*Example values are made up.*

Vertical section (VS): state the VS azimuth and origin.

## 3. BHA and equipment docs

BHA tables run from the bit up:

| # | Component | OD (mm) | ID (mm) | Length (m) | Cum. length (m) | Top connection | Note |
|---:|---|---:|---:|---:|---:|---|---|
| 1 | Bit | 96.0 | | 0.30 | 0.30 | | Made-up example |
| 2 | Motor, 1.5° bend | 89.0 | | 5.80 | 6.10 | | Bend-to-bit 1.10 m |
| 3 | Survey tool | 89.0 | 44.0 | 3.00 | 9.10 | | Sensor offset 7.60 m from bit |

- Mark sensor offsets and bend-to-bit distances; they drive the calcs.
- No real serial numbers, rig numbers, client names or hole IDs in public or mirrored repos. Use `RIG-XX`, `HOLE-001`, `SN-PLACEHOLDER`.

## 4. Safety notices

Format follows ANSI Z535.6 and IEC/IEEE 82079-1. Colours follow ISO 3864 and AS 1319. Put general safety in `docs/safety.md` or manual chapter 1. Put each specific warning **right before** the step it applies to, never after and never in a `<details>` block.

| Signal word | Means | Alert box | Icon |
|---|---|---|---|
| **DANGER** | Will cause death or serious injury if not avoided | `> [!CAUTION]` (red) | ⛔ |
| **WARNING** | Could cause death or serious injury | `> [!WARNING]` (amber) | ⚠️ |
| **CAUTION** | Could cause minor or moderate injury | `> [!WARNING]` (amber) | ⚠️ |
| **NOTICE** | Property, equipment or data damage only (no injury) | `> [!IMPORTANT]` (purple) | 🛠️ (no warning triangle) |
| NOTE | Extra information, no hazard | `> [!NOTE]` | ℹ️ |

Every hazard notice has four parts (the SAFE pattern):

1. **Signal word** and hazard type: `⚠️ WARNING: Stored pressure`
2. **Source** of the hazard: "The standpipe holds pressure after the pump stops."
3. **Consequence**: "A connection can blow apart and cause serious injury."
4. **Escape** (how to avoid it), as imperative steps: "Bleed the standpipe to 0 kPa. Check the gauge reads 0 before you break the connection."

```markdown
> [!WARNING]
> **⚠️ WARNING: Stored pressure**
> The standpipe holds pressure after the pump stops. A connection can blow apart and cause serious injury.
> 1. Bleed the standpipe to 0 kPa.
> 2. Check the gauge reads 0 before you break the connection.
```

```markdown
> [!CAUTION]
> **⛔ DANGER: Rotating equipment**
> Contact with the rotating rod string will cause death or serious injury.
> Isolate and lock out the rotation before anyone enters the drill-floor exclusion zone.
```

Safety notice sentences follow ASD-STE100: max 20 words, imperative, one action each.

## 5. WITS, WITSML and data feeds

| Item | Rule |
|---|---|
| WITS level 0 | Name the record and item as the 4-digit code (record + item) and the description from the repo's WITS reference file. Link that file. |
| WITSML | State the version (1.4.1.1, 2.0, 2.1) and the object (`trajectory`, `log`, `wellbore`). |
| Units | Give the unit of every channel as received and as stored. |
| Sample data | Synthetic only. Say "synthetic" in the file name or header. |
| Failure modes | Document what the tool does on a dropped feed, out-of-range value and duplicate record. A flowchart helps. |

## 6. Citing standards and references

Pattern: **Body Number, *Title*, edition or year, clause.** Cite, don't copy. Paywalled text stays out of the repo.

| Example | |
|---|---|
| API RP 7G, *Recommended Practice for Drill Stem Design and Operating Limits*, 17th ed., clause 4 | Drill stem |
| API RP 13B-1, *Field Testing Water-based Drilling Fluids* | Mud testing |
| IADC, *IADC Drilling Manual*, current edition, chapter on directional drilling | General |
| IADC daily drilling report (DDR) format | Reporting |
| ISCWSA error model (rev. as used), and SPE 67616 for survey error models | Survey uncertainty |
| AS 1319-1994, *Safety signs for the occupational environment* | Signs |
| Site or client SOP | `SOP-XXX rev N` (placeholder in public repos) |

Put the full list in a `References` section at the end of the page or manual, and in `GLOSSARY.md` for acronyms (MD, TVD, BHA, DLS, ROP, WOB, RT, KB, GL, AHD, MGA, GTF, MTF, DDR, WITS).

## 7. Field procedure layout

Use `templates/manual-chapter.md`. In short:

```mermaid
flowchart LR
  A[Purpose and<br/>who]:::process --> B[Before you start<br/>PPE, permits, isolation]:::process
  B --> C[⚠️ General safety<br/>for this job]:::hazard --> D[Flowchart of<br/>the job]:::process
  D --> E[Numbered steps<br/>warning before risky step]:::process --> F{Went wrong?}:::decision
  F -- Yes --> G[Symptom / cause /<br/>action table]:::stop
  F -- No --> H([Records filled in]):::done
  classDef process  fill:#0d47a1,stroke:#082f6b,color:#ffffff
  classDef decision fill:#f9a825,stroke:#c17900,color:#000000
  classDef done     fill:#1b5e20,stroke:#0f3d13,color:#ffffff
  classDef stop     fill:#b71c1c,stroke:#7f0000,color:#ffffff
  classDef hazard   fill:#bf360c,stroke:#7f2704,color:#ffffff,stroke-width:3px
```

1. Purpose (one line) and who does it.
2. Before you start: PPE, permits, tools, parts, isolation points (table).
3. General safety notices for this procedure.
4. Flowchart of the whole job.
5. Numbered steps with the warning right before the risky step, and the expected result after each check.
6. "If it goes wrong" table: symptom, likely cause, what to do, who to call.
7. Records to fill in (DDR fields, forms).

## See also

- [Maths](domain-maths.md): survey and hydraulics calc pages.
- [Visuals](visuals.md#5-callouts): callout rendering.

## Linked from

<!-- backlinks:start -->
<!-- backlinks:end -->
