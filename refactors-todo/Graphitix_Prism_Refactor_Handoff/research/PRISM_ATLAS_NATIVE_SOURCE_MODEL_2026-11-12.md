> **Scope correction (12 November 2026):** The user has ruled out entered-uncertainty/limits input as a Graphitix feature. Both odds-ratio graphs are intentionally unsupported. The following historical 40/44 metrics remain source-model evidence; they are not a mandate to render these two Prism-only graph types.

# Prism reference atlas — native source model and plot-occurrence checkpoint

**Date:** 12 November 2026. **Scope:** 11 independent Prism Win projects (`1-2-0`), 11 native PZFX sibling files, 44 native PCFF graph binaries, 45 Prism reference PNGs and 9 original analysis definitions. **All specimen originals remain external to the program distribution.** The data and graph names are genuine Prism-authored evidence; any explicitly mutated reference in tests is a *synthetic negative case*, never a new Prism oracle.

## What changed (user-visible compatibility, not decoder counts)

| Actual project-level behavior | Original supplied Graphitix | This implementation | Qualification |
| --- | ---: | ---: | --- |
| Native-family-aligned import | 16/44 | **32/44** | 14 grouped-bar and 2 categorical dot/mean-strip fixes, each backed by independent Prism native binaries and original PNGs |
| Series-component aligned import | 8/44 | 8/44 | Does not certify Line versus Scatter styling |
| Family misclassification | **16** | **0** | Independent E1 parser+import-classification evidence, not E3 visual parity |
| Native graphs actually importable | 40/44 | 40/44 | Existing 4 unsupported presentations still need real capabilities |
| Native graphs explicitly represented in import plan | Previously 40/44 | **44/44** | Four explicit unsupported records, not fabricated editable graphs |
| Source-bound native plot occurrence identities | Not reported as a verified shared contract | **149/149** | Zero guessed label/index-only bindings; verified serialized PCFF dataset ID against native dataset `fenID` and plot input occurrence |
| Source lineage of 2 transform + fit derived graphs | Lost by eager result-sheet preload | **2/2 chains verified**, each length 2 | Read-only original analysis UUID relationships, not recomputed fit plots |
| Original-statistical-value imports | Forbidden | Forbidden | Test-only eight-metric descriptive oracle unchanged from previous batch |
| Native edit candidates | 4 E1 candidates from previous batch | 4 + analysis-derived fail-closed gate | Does not authorize a user-visible native writer or E5 |

The before/after audit is `scripts/audit-prism-atlas-b0.cjs`, using the **original user ZIP source baseline**, not a synthetic baseline, and writes 924 property-level rows. `PRISM_ATLAS_B0_PROPERTY_MATRIX_2026-11-12.{json,csv}` contains the updated per-graph property evidence. Report image linkage: 42/44 graph titles unambiguously pair to an independent Prism-exported PNG (SHA-256 recorded), but **zero graphical pixel comparisons have been certified**; the 45 PNGs and all PZFX siblings are counted but not claimed as independent render matches.

## Common native representation

`prismBinary.extractGraphPlotOccurrences` is a **pure read** from existing verified PCFF plot records. It supplies native plot object ID, dataset position, serialized native dataset ID, record offset/size, plot role and existing presentation/style flags. There is no new PCFF parser, no guessed write authority and no mutable component singleton. `prismSourceModel.resolveGraphPlotOccurrences` joins each plot to the native dataset metadata **only if the graph input index, source dataset UUID, serialized native ID (`fenID`) and unique plot object ID agree**. It exposes explicitly incomplete/ambiguous diagnoses for mismatches, missing IDs, unknown parentage or unsupported records. All 149 atlas occurrences verify; a controlled synthetic wrong-fenID mutation fails closed and cannot borrow another dataset's observations.

`prismSourceModel.resolveGraphLineage` traverses native relationships without reading numerical result tables: graph input UUID → dataset owner/table UUID → **verified** native result-view UUID → generating analysis UUID → input dataset UUID, recursively. Graph status is `source`, `mixed-source-derived`, `analysis-derived`, `multi-source` or `unresolved` with per-input provenance. Atlas: 41 direct-source graphs, 1 mixed-source/derived graph, 2 analysis-derived graphs. In both transform-derived graphs, the exact 2-step transform → nonlinear regression chain and upstream original source table resolve. Changing the original input dataset invalidates both analysis UUIDs and its downstream graph in the shared dependency graph.

**Root bug corrected:** `buildModernIndex` previously registered ZIP result data sheets as generic derived tables before native analyses were visited. Encountering the already-registered result sheet later skipped linking its `originAnalysisUid`. Production import preloaded every result sheet and therefore systematically erased derived graph provenance. Now only declared source sheets are registered before analysis discovery; verified analysis-owned result sheets are registered in dependency order (including preloaded ones); unclaimed result sheets remain opaque read-only orphans. Conflicting provenance is diagnosed, not silently overwritten. Source indexes built with and without the eager preloading yield identical native lineage across all eleven independent projects.

`tableImport` publishes this evidence as `prismNativeGraphInventory` and retains an entry in `prismImportViews` for each of the 44 original active graphs. Four unsupported records carry precise reasons and native upstream UUIDs. The importer does **not** install Prism cached results as Graphitix statistics, fit curves, or editable graph data. The supported 40 remain genuinely importable; nothing is counted as newly renderable merely because it now appears in inventory.

## B2 / B3 status

The existing four pristine, independently Prism-authored native writer candidates (Column bar, Grouped bar, Box, XY) still pass two multi-property edits, native codec readback, idempotence, unchanged member preservation, tab-identity separation and the offline source profile check. The semantic candidate compiler now uses the **same native lineage gate as the read importer**, refusing analysis-derived graphs even when their title/axis field codecs can patch native bytes. The regression suite reports 63 bounded internal checks, 15 fail-closed cases. **Installed Prism Open → Save As → Close → Reopen is NOT RUN; no new production write permission has been enabled.** No other native profiles or source edits have been certified.

`test-prism-atlas-statistics-oracle.cjs` continues to recompute **eight** descriptive metrics from 20 independent original observations with Graphitix's existing Box/Student-t numerical engine, matching saved Prism values to max absolute error `2.27e-13`. **The test alone** reads `results.json` for comparison after recomputation; the application never imports it as a computed result. Native `DESCRIPTIVE_STATISTICS`, `ROW_STATISTICS`, `COLUMN_STATISTICS`, `TRNSFORM`, and the two observed nonlinear equation classes require exact owner-scoped parameter/algorithm support. Do not reclassify parameter-only descriptors as executable.

## Regression and evidence gates

- `node scripts/test-prism-atlas-native-lineage.cjs <EXTERNAL_ATLAS>` — **PASS** 11 projects / 44 graphs / 149 independently authored native plot/dataset bindings, with one synthetic wrong-ID fail-closed case.
- `node scripts/test-prism-atlas-semantic-writeback.cjs <EXTERNAL_ATLAS>` — **PASS** 63 internal checks, 4 source-preserving candidates, 15 blocked operations, native E5 **NOT RUN**.
- `node scripts/test-prism-atlas-statistics-oracle.cjs <EXTERNAL_ATLAS>` — **PASS** 8 numerical metrics, live parameter import **NOT IMPLEMENTED**.
- Existing independent Node regression suites — **15/15 PASS**. Privacy script `check-no-private-prism-files.cjs` **BLOCKED** on absent Git checkout metadata in a user ZIP; inspect the final distributable ZIP contents instead. Standard installed Node Jest/Playwright/Electron **NOT RUN** (missing installed dependencies). A Python Chromium live import attempt remained in loading, so there is **NO completed owner/graph E2–E4 browser assertion**.

## P0 next steps — preserve the ambition

1. **E2–E4 owner/visual acceptance:** make source-bound plot identity a shared owner-session receipt for all XY, Column/Grouped and Box/Strip graph views; compare actual Graphitix-rendered output against the 42 linkable genuine Prism PNGs and independently verify `.graph` reopened data, layout, parameters, tests and cache. Fix *systematic* spacing/mark/error/annotation deficits across ≥3 independent native families; do not increment another isolated axis flag.
2. **Complete whole-project semantic modeling:** native active graph membership, result data-set types, layout/panel relations and multi-source drawings need an explicit transport/profile ownership contract. The user explicitly excludes the odds-ratio tables' entered uncertainty/limits input model from Graphitix. Preserve both original graphs and their table read-only; do **not** implement an odds-ratio renderer/editor or map them to Box. See `PRISM_ENTERED_LIMITS_FORMAT_EVIDENCE_2026-11-12.md`. The two derived fit graphs require recomputing source transforms + regressions, not importing original Prism numerical output.
3. **B3 execution & native B2 certification:** add exact per-analysis parameters to standard owner engines with result invalidation and two-tab reopen, test against saved Prism numerical oracles *only offline*, and continue source-preserving writer candidate work. Native output remains experimental until a real installed Prism E5 pass.

**No additional Prism archive is needed for these next engineering steps.** Request a specific new specimen only if an acceptance case cannot be formed from the existing 11 originals, their graph variants, or controlled synthetic negatives.
