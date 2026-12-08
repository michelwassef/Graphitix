# Files to request from GraphPad Prism — high-information compatibility atlases

**User-facing acquisition brief · 12 November 2026 · referenced by the active roadmap**
**Priority:** two richly configured, independently authored native Prism projects **with exported graph references**, then a controlled paired save of one of them. This supersedes requests for many nearly identical axis-setting variations.

## Why these files matter

The main unresolved question is **not** whether Graphitix can parse a particular axis flag. It is whether *one semantic rule* can recover, render and eventually write **whole families of related Prism properties**, across genuinely different graph types, without confusing source identity, style inheritance, object ownership or original native layout.

A native `.prism` project alone supplies Prism's original values, but it is **not a complete visual oracle**. Please include the corresponding SVG/PNG exports generated **by Prism itself**, from the *same saved version* of each graph. Graphitix screenshots or files synthesized by editing binary bytes cannot replace those references.

**Do not make extra copies of A/B/C/D, repeat the `1` versus `9` axis flags experiment, or produce a new file for each checkbox.** Two well-designed projects can investigate far more than dozens of simple variants.

## Priority 1 — Rich XY atlas (please provide first)

**One Prism-native `.prism` project**, ideally created/saved under Prism **[version omitted] for Windows** if that is what you have; any exact release/build is acceptable if recorded. Put **both Line and Scatter graphs** in this project, driven by real editable Prism data tables. Suggested test data may be synthetic/non-sensitive.

| Native feature | Recommended setup | What it tells us |
|---|---|---|
| Plots and source identities | 3–5 series; if Prism permits, use the *same source dataset twice as distinct plot objects*, with separate styles; duplicate display/legend labels on different native plots | Native plot-occurrence identity versus label/index fallbacks |
| Marker and line variations | Distinct shapes, sizes, transparent/opaque fill, outline, colors, widths; one hidden/disabled plot | Shared source-to-plot styling, inheritance and visibility |
| Uncertainty | One graph with appropriate replicate/error-bar/SEM or SD representation; preserve original replicate observations | Error-bar/replicate semantics and existing Graphitix engine behavior |
| Native axes | A mixture of automatic and explicit limits; visibly different tick formatting, scale and axis titles; optional secondary Y-axis if already supported | Native modes/units, geometry, font ownership, E2/E3 correctness |
| Rich text | Multi-run title (mixed font size/bold/italic/subscript/superscript if supported), axis text, legend text | Typography runs and native Zval/text provenance |
| Graph objects | 1–2 annotations: reference line and free text/shape with a clear position; one object behind/in front of another if Prism allows | Object role, coordinate space, layering and annotations |
| Legend | Several entries, one native hidden/shown setting or customized position/formatting | Legend association and controlled visibility |
| Source linkage | If easy, one graph plots data from more than the immediately selected table | Cross-table native source UUIDs and whole-graph composition |

**Required outputs:** `XY_ATLAS_original.prism`; native Prism **SVG and PNG exports for each target graph** with unambiguous filenames (e.g. `XY_ATLAS_Line_Prism.svg`, `XY_ATLAS_Line_Prism.png`, `XY_ATLAS_Scatter_Prism.svg`, `XY_ATLAS_Scatter_Prism.png`); small `MANIFEST.txt` identifying which graph/worksheet each export came from. Optional: PDF/vector export, a second Prism Save As copy and original project screenshots showing property panels. Save once in Prism before exporting; do not continue editing the project after producing the references without making another clearly versioned set.

**If a feature cannot be configured easily in your Prism version**, skip it and mark the limitation in the manifest. **Do not guess unsupported UI features or change a working example just to satisfy every row.** The existence of a real, rich, internally consistent project is more important than any single optional property.

## Priority 2 — Independent non-XY atlas (please provide alongside XY)

**A second, separately authored Prism `.prism` project**, using **Column/Grouped plus Box/individual-values** graph types (or another substantial non-XY family such as Survival if easier). This project must exercise at least one native graph family outside Line/Scatter's shared XY rendering assumptions.

Suggested properties: 2–4 groups, multiple replicates per group; one graph using individual points and one using mean/error bars or box/whiskers; changed dataset/legend labels including duplicates if supported; distinct fill/outline/stroke choices; error-bar mode; one legend shown and one hidden; annotations, multi-run labels, a visibly customized axis. If possible, create **two graph sheets from one original table** to expose native shared-data/multiple-plot identity. Keep exclusions and original raw replicates in the source tables.

**Required outputs:** `COLUMN_BOX_ATLAS_original.prism`; per-graph native Prism SVG and PNG exports; `MANIFEST.txt` linking graph titles/table sources to exports. An independent Prism version can be included here, but record it; do not silently combine settings from different Prism versions.

**Why this is mandatory for the next major read milestone:** another beautiful XY file would not prove that our semantic model generalizes beyond Cartesian line/scatter charts. A legitimate non-XY case is a **hard gate**.

## Priority 3 — Paired Prism-native multi-property edit (can reuse atlas 1 or 2)

This is the **critical native WRITE oracle**. No need to create an entirely new project:

1. Make a copy of one atlas project in Prism: `EDIT_ATLAS_before.prism`. Export the chosen graph(s) to SVG and PNG at the original saved settings.
2. In the Prism UI, make a **batch of 3–6 distinct, clearly documented changes** spanning at least two semantic property types that your installed Prism supports. Examples: change a native plot marker/line style, modify an axis title or title font run, change an explicit legend property, adjust graph or annotation position. Choose *only* values that the current Graphitix native writer can plausibly represent after its capability audit; the coding agent should name the precise batch before native E5 certification.
3. **Save As** to `EDIT_ATLAS_after_PrismSaved.prism`. Export the same graph(s) to SVG and PNG again from this new saved project. Do not overwrite the original.
4. Provide a small `EDIT_DELTA.txt` stating **exactly** what you changed, before → after, which graph/table/plot was affected, and which Prism version/build performed the Save As. If Prism changed an unrelated setting itself, note it if known.

**Why before and after are necessary:** A patch that Graphitix can parse itself is not proof it will open and round-trip in Prism. This paired source distinguishes native-authoritative changes from harmless save metadata and gives a genuinely independent writeback reference. Any new writer permission is **blocked** until Graphitix candidate output also passes Prism Open → Save As → Close → Reopen and a property/data preservation check.

## Priority 4 — Native statistics oracle (parallel, not dependent on graph styling)

Provide one compact project (may also be part of the non-XY atlas) with **original raw input tables and saved analysis parameter definitions**. Include representative analysis output **solely for offline comparison**:

- **Box/Column:** exact Mann–Whitney where possible (note ties, sample size, alternative/tail, exclusion/missingness and any requested exact/asymptotic method), or another exact test already supported by Graphitix.
- **Line/Scatter:** a regression example with clearly documented model choice and confidence/error settings, optionally grouped replicates to expose experimental-unit semantics.
- **One genuinely different analysis family** if available (ROC, Survival, ANOVA/multiple comparisons). Record exact CI/p-value correction choices, not only the analysis name.

For each, attach a text manifest of selected settings and a CSV/PDF export of Prism's resulting numerical report if easy. The numeric result exports are **test-only oracles**: **they must never be imported as Graphitix computed values**, even though the original untouched `.prism` archive may contain opaque Prism cached result sections.

## Priority 5 — Modern/layout and legacy exchange (only when that track is reached)

If you have access to **Prism 11+**, provide one genuinely native `MVGraph` and/or two-panel layout combining different source graphs/tables, with one controlled layout edit and exports. An authentic older `.pzfx` with graphs/analysis parameters would test transport convergence. These are important for broader compatibility **but must not delay** the immediate XY/non-XY read and two-family writeback goals.

Do not make synthetic `MVGraph` or rename a classic PCFF file to an unsupported extension. Unsupported native formats stay read-only/opaque until supported by evidence.

## Delivery layout and minimal manifest

An ordinary ZIP containing the files below is convenient; the user may also upload the relevant projects and exports directly.

```text
PRISM_REFERENCE_ATLAS/
  MANIFEST.txt
  XY/
    XY_ATLAS_original.prism
    XY_ATLAS_Line_Prism.svg
    XY_ATLAS_Line_Prism.png
    XY_ATLAS_Scatter_Prism.svg
    XY_ATLAS_Scatter_Prism.png
  NON_XY/
    COLUMN_BOX_ATLAS_original.prism
    COLUMN_BOX_ATLAS_Box_Prism.svg
    COLUMN_BOX_ATLAS_Box_Prism.png
    COLUMN_BOX_ATLAS_Grouped_Prism.svg
    COLUMN_BOX_ATLAS_Grouped_Prism.png
  EDIT_PAIR/                      # can be provided after the first two atlases
    EDIT_ATLAS_before.prism
    EDIT_ATLAS_after_PrismSaved.prism
    EDIT_DELTA.txt
    EDIT_ATLAS_before_Prism.svg
    EDIT_ATLAS_after_Prism.svg
  STATS/                          # optional initially; required for numeric certification
    STATS_ORACLE.prism
    STATS_PARAMETER_NOTES.txt
    STATS_REPORT_PRISM.csv
```

Suggested `MANIFEST.txt` fields (brief prose is fine):

```text
Prism version/build: [version omitted]
Operating system: Windows [version if known]
Original project file: XY/XY_ATLAS_original.prism
Target native graph: <exact graph sheet title>
Source table(s): <exact worksheet title(s)>
Corresponding exported files: XY/XY_ATLAS_Line_Prism.svg and .png
SVG text: preserved as text / converted to outlines / unknown
PNG export dimensions and DPI: <actual Prism export settings>
Font family used: <name if customized>
Scale/zoom/font scaling: <saved or export setting>
Deliberate unique features: <short description>
Prism native Save As already performed?: yes/no
```

**Use synthetic/non-sensitive scientific data if desired.** Original projects are intended as private external test oracles. The coding agent must preserve source hashes and **not** include your unmodified or paired proprietary Prism projects in a publicly redistributed Graphitix ZIP. A consented derived fact/fixture manifest is appropriate; the native files themselves need not ship.

## What the agent can do before receiving these files

Immediately: establish the current baseline and capability matrix, compare existing source/component/writer contracts, identify high-leverage property classes, add native-oracle pairing infrastructure, implement strict read-only writer preflight and finish the C09 stats owner binding where supported by existing fixtures. The agent **must not** mark independent native graphical E3 or writer E5 complete without your corresponding Prism outputs.

**Request priority if time is limited:** First send **XY + NON_XY originals and their native SVG/PNG exports**. Next send **one Prism-native before/after edit pair**, preferably from one of those same projects. The statistics oracle and modern layout specimen can follow as those parallel tracks approach their independent certification gates. This is enough to decisively test whether the refactor provides the large structural compatibility gains it was designed to achieve.
