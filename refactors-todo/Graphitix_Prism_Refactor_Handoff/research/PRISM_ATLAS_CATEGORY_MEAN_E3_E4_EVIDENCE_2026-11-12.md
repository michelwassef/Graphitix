# Independent native Prism rainbow category-mean rendering — E2 / E3 / targeted E4

**Date:** 2026-11-12. **Scope:** Prism, native format `1-2-0`, original reference atlas stored outside this program. **Status:** independently authored categorical Strip graph, real Graphitix Chromium owner/SVG plus actual `.graph` workspace reopen **PASS for the described properties only**. Cross-family B1, full screenshot pixel parity, multiple simultaneous same-component tab isolation and native Prism E5 remain open.

## Native source and independent visual oracle

- `rainbow-individual-values/rainbow-individual-values.prism` (graph UUID `0169FC71-1790-40B2-929D-5760CCE62C2C`), independently exported original `Data 1.png`.
- `multiple-graph-types-merged/multiple-graph-types-merged.prism` (rainbow graph UUID `7CCAE06B-868F-4259-AFE0-8C6C5512FCE0`), same semantic mode independently stored in the merged native project. These two instances are **correlated repetitions of one plot design**, not independent format profiles.
- Native `0x8028` record values for each applicable plot: mode 0, presentation code 3, flags `0x0841`, no entered error code; allowed observed drawing flags 8/12. The plain grouped bar has different native body/style evidence and must not inherit this semantics. Unrecognized encodings remain unknown.
- Original Prism PNG shows 4 category-centered horizontal mean bars over 20 individually colored observations, not 20 per-series mean markers. The original native row labels `a,b,c,d` each have five observations; the four means independently recomputed from the original native `data.csv` are **343.6, 314.4, 464, 617.2**. These are derived from ORIGINAL OBSERVATIONS, **not imported saved Prism statistics**.

## Root cause and architectural correction

The existing Prism reader classified the graph as Strip but did not interpret the **summary aggregation scope** of grouped `y_single` plots. Individual plot/source columns each hold one observation per category: the ordinary Box per-trace summary path therefore drew ~20 tiny mean marks instead of four category means. This is not merely a missing horizontal-line style flag. The correct owner-facing semantic unit is **category**, not per-series trace.

1. `prismBinary.extractSeriesPlotModes()` recognizes the specific verified category-mean native signature and retains the original plot records/identities.
2. Shared `tableImport` projects `prismGraphPresentation={version:1,kind:'grouped-category-summary',summaryScope:'category',nativeSummary:'mean-point'}` into the **owning Box tab** only for the exact grouped Strip + `y_single` graph/profile; it never transposes or replaces raw observations.
3. Box reuses its existing `computeTraceSummary`, `resolveBoxSummaryConfig`, and summary SVG drawing primitives to aggregate **live included observations by category index** and place four full-band mean lines before individual points. Vertical and horizontal render paths use the same semantic helper. The ordinary grouped-bar path stays unchanged; no Prism statistic is loaded as a computed result.
4. Normal Box `getPayload` / `loadFromPayload` captures and restores this owner-owned projection. No new graph engine, statistics model, source registry, native writer, or mutable singleton is introduced.

## Executable, distinct evidence levels

- **E1 / native semantics:** `node scripts/test-prism-atlas-summary-scope.cjs <atlas-root>`: two independently authored native project occurrences resolve; original graph IDs, source cell identities, summary flags and 20 observations retained; independent `column-animals` grouped-bar graph is a negative control; no native result promoted into computed state.
- **E2 / owner:** `python scripts/test-prism-atlas-rendering-browser.py <atlas-root> --chromium-path /usr/bin/chromium`: native Prism project imported through the real welcome input in real Chromium; Box owner state and `getPayload({tabId})` carry categorical summary scope, original 20 data values remain. The browser includes the original app scripts/local libraries in their production order. No mocked component renderer.
- **E3 / independent visual and numerical facts:** the original PNG confirms four mean bars; real Graphitix SVG has precisely four `[data-category-summary]` groups, one per category, no extra per-trace markers, full horizontal width, centered on native category X ticks; computed values match original observations (`abs error < 1e-9`); points remain visible. This is **property-specific visual fidelity**, not global pixel/perceptual/typography fidelity. Graphitix PNG is stored outside the distributable program as `Graphitix_Prism_Rainbow_After_20261112.png`.
- **E4 / actual `.graph` reopen, one owning graph:** real `Main.sessionActions.createDocumentCheckpoint` → `serializeDocumentCheckpoint` → `Shared.graphArchive.parseArchiveBuffer` → `Main.sessionActions.applyArchiveBlob` with `loadMode:'replace'`. The reopened tab has a *different* owner ID yet the identical owner presentation and 4 recomputed category means; 20 original numeric cells survive. This does **not** certify a two-Box-tab E4 interaction or edits during tab switch. The isolated `about:blank` harness lacks a secure random-UUID facility for appending linked datasets; the append test cannot be used as a valid failure or success for the production app.
- **E5 / native Prism writeback:** NOT RUN. No new write permission; original `.prism`, `.pzfx`, graph binaries and reference PNGs are not included in the redistributed program.

## Further architectural work (do not confuse with this local E3 success)

1. **Shared statistical/visual layer semantics** for plot roles and summary aggregation across Line, Scatter, grouped Column/Bar and Box/Strip, with independently authored negative controls. `summaryScope:category` is a proof of one role, not an inferred universal rule for other plot families.
2. **Independent E3 matrix** for the remaining supported original atlas graphs and normalized frame/axis/legend/fonts, differentiated by root cause, not just graph family names. Test the same semantic property class in three *genuinely different* families before B1 promotion.
3. **Same-component tab A/B and full E4** (edits, styles, results, graph sizes, cache, source bindings) through a secure-origin browser and a normal `.graph` save/reopen, not a JSON-only ownership test.
4. B2 Prism installed Open/Save As/reopen, and B3 native analysis parameters → existing Graphitix engine → saved Prism oracle (offline only).

**Scope exclusion unchanged:** externally entered odds-ratio estimates/upper/lower limit input tables remain read-only, unrendered; no new editor or forest plot component should be added.
