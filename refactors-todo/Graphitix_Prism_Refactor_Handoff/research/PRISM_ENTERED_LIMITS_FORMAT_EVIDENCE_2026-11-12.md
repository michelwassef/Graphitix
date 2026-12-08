# Prism supplied-interval input: source-storage versus presentation evidence

**Checkpoint:** 12 November 2026. **Source:** the user's original `odds-ratio.prism`, `odds-ratio.pzfx` and Prism screenshots, held **outside** the Graphitix distributable archive. The native project has format `1-2-0` and was authored by Prism (Windows). It contains one grouped table, two original graph views (linear and logarithmic) and no numerical analysis results that may be used as new Graphitix computations.

## Corrected product boundary — binding

The user explicitly **does not want** Graphitix to accept tables whose errors, confidence bounds, or uncertainty summary values are entered directly, including the grouped odds-ratio input format. Do **not** build a new editable data table, confidence-interval/forest renderer, covert Box/Scatter adapter, infer raw replicates, or treat externally supplied estimates as Graphitix-calculated statistics. This is intentionally **outside the current Graphitix feature scope**. These two odds-ratio graph views are *expected unsupported*, **not** B1 visual-fidelity defects to be fixed by adding a component.

Still in scope: identify the input semantics correctly; preserve original project, graph binaries, datasets, metadata and untouched archives; report the limitation explicitly; expose the already existing read-only native-table inspection where available; permit safe edits of **unrelated supported objects only** after normal native-write certification. Native editing of either odds-ratio graph is **not authorized** by this change. Failure to render unsupported plots must never block extraction of supported siblings from a larger native project.

## Independently verified non-obvious encoding distinction

| Property | `.prism` native file | `.pzfx` text file | Meaning |
|---|---|---|---|
| Table class | `table.format = grouped` | `TableType="TwoWay"` | Grouped input, **not** a Box dataset |
| Value shape | `table.dataFormat = y_high_low`, dataset format `y_high_low` | `YFormat="upper-lower-limits"` | Externally entered estimate + upper and lower absolute limits |
| Source storage | First row native `data.csv` stores ~`1.3, 3.0, 0.6` | First row Y `Subcolumn` entries `1.3, 4.3, 0.7` | Native [version omitted] CSV offsets: `upper = 1.3 + 3.0`, `lower = 1.3 - 0.6`; PZFX stores absolute bounds |
| Next row | ~`1.5, 0.6, 0.3` | `1.5, 2.1, 1.2` | Same offset-to-absolute conversion |
| Third row | ~`2.5, 0.5, 0.4` | `2.5, 3.0, 2.1` | Same conversion |
| Graphs | Two native PCFF graph binary members | Graph references/native template structure retained | Both unrenderable in current Graphitix by **intent** |

**Critical:** `dataFormat=y_high_low` has *logical* upper/lower-limit semantics, but its `.prism` CSV *physical* subcolumns are **offsets**, whereas the sibling PZFX stores **absolute bounds**. Neither is a standard-deviation/SEM calculation from raw observations. Treating the native `3.0` as an absolute upper bound (or silently interpreting `4.3` as an error magnitude) is a semantic error. This is a concrete example of why a Prism compatibility layer must model **source storage codecs independently of logical table-schema roles**.

## Implementation and non-claims

- `prismSourceModel.describeTableDataFormat()` supplies one immutable input-shape description used by native import and read-only display, distinguishing raw observations, replicate sets, externally entered summaries, plus/minus errors and limits. Unknown formats remain unknown.
- Native `tableImport` creates descriptive, explicit **unsupported** reasons and typed physical-column roles, while retaining original physical values and metadata. Graph inventory and unsupported graph views carry source shape and reason. No new Graphitix editable component is created.
- `prismSourceModel.nativeTableDisplayValue()` projects *only* the Prism `1-2-0` / [version omitted] verified native CSV offsets to absolute upper/lower limits for the existing native read-only table viewer. It neither mutates `physicalRows` nor writes a native dataset. Other native profiles remain unconverted/unknown pending independent proof. Display conversion is bounded to these source columns and never enters owner statistics.
- `scripts/test-prism-atlas-native-table-browser.py` independently checks the shipped browser importer/viewer under real Chromium (requires Python Playwright; originals external). `scripts/test-prism-atlas-input-schema.cjs` checks the actual original archive and PZFX, compares their independent three-row values, validates source-byte-oriented cell preservation, unsupported statuses for both graph variants and ordinary Column/Grouped import non-regression. The PZFX XML values are an independent *display oracle*, not values used for Graphitix computation or native writeback.

**Evidence level:** native/PZFX E1 and pure read-only table-display projection. An isolated real-Chromium browser regression now exercises the shipped native file importer plus read-only native-table viewer, asserting the original first three rows, descriptive column headings, unchanged source cells, intentional unsupported status for both graphs, and zero JavaScript errors. It also catches and corrects native long-mantissa display noise (raw CSV `1.30000000000000004` displays as `1.3`) without changing stored physical values. This is a verified read-only inspection smoke **only**; full Graphitix workspace graph-owner E2, pixel E3, reopening E4 and installed-Prism E5 are not certified. The reported 40 importable native graphs are unchanged; the two odds-ratio graphs are correctly outside their supported input model. E5 native writing remains unverified.

## Consequences for the larger plan

This finding is not a reason to add forest plots. It motivates a **transport-aware lossless Prism semantic data model** with independent physical storage, logical column role, editable capability, graph ownership, and analysis lineage. The next large work should improve whole classes of supported graph presentation across XY, Column, Grouped, Box/Strip; support their real source tables and graph variants; and make edits/statistical recomputation/reopen repeatably correct. The four unsupported atlas graphs are now two **intentional unsupported input views** plus two **derived analysis graphs requiring parameter-only recomputation**. Report those as distinct strata and avoid measuring incompatible product scope as an importer bug.
