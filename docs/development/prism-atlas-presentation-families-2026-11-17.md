# Prism Atlas — shared graph-presentation correction and reproducible acceptance record

**Baseline:** `graphitix-prism-g1-rich-xy-native-numbering-20261116-full-program.zip`. **Corpus:** `Prism-compatibility-atlas-20261113.zip`. **Date:** 17 November 2026.

## Scope and conclusion

The native graph shape must be read from typed graph/series records, not inferred solely from a source table's format. Genuine Atlas comparisons found *before/after* incorrectly reduced to a summary, a *population pyramid* with the wrong orientation, and *percentage dots* displayed as a pie. This batch reuses the existing Box individual-dot connection and grouped row-bar engines for two exactly identified native profiles. Unsupported other presentations are rejected at both the graph navigator and selected canonical import boundaries; the source table remains separately available. No Prism precomputed result is passed to an active Graphitix statistical engine.

## Actual results (E1 structural, E2 browser, E3 visual/numeric, E4 full lifecycle, E5 native writeback)

| Authentic native Atlas profile | E1 | E2 | E3 | E4 | E5 | Grounded outcome |
| --- | --- | --- | --- | --- | --- | --- |
| `portfolio-before-after` (original, control-resaved) | PASS | PASS | NOT CERTIFIED | REOPEN-ONLY | NOT TESTED | 6 individual series, 30 points, three source-preserving groups of 5 matched pairs; 15 path segments; remains visually different in native group labels/spacing |
| `portfolio-population-pyramid` (original, control-resaved) | PASS | PASS | NOT CERTIFIED | REOPEN-ONLY | NOT TESTED | Existing horizontal bar renderer preserves signed observations on opposite sides of 0. **Negative and positive series are vertically separated, rather than sharing each year row**, and native labels/layout remain incorrect |
| `portfolio-percentage-dot-plot` | INTENTIONALLY UNSUPPORTED | NOT RENDERED | NOT CERTIFIED | NOT TESTED | NOT TESTED | Native 100-dot matrix is not a pie; graph is rejected and a table-only source choice exists |
| `portfolio-before-after-with-error` | INTENTIONALLY UNSUPPORTED | NOT RENDERED | NOT CERTIFIED | NOT TESTED | NOT TESTED | Paired points plus error overlays require a richer per-series presentation model |
| `portfolio-pie-chart`; `portfolio-overlay-graphs-in-a-layout` | PASS | NOT TESTED IN THIS BATCH | NOT CERTIFIED | NOT TESTED | NOT TESTED | Negative-control native layouts continue to be classified as supported |

**Important:** Native-data estimates, graphical shape, graph publication, statistical numerical parity and native-Prism writeback are different acceptance tiers. A displayed plot is not automatically a correct Prism plot. The `E4` gate additionally requires editing, recalculation and same-component tab isolation; only reopen was checked here. Graphitix must not be described as reproducing these graphs perfectly.

## Corpus-level static benchmark

`node scripts/audit-prism-compatibility-atlas.cjs <atlas-root>` completed for **360 canonical native projects**, yielding **895 static descriptors** (including two new graphless table-only fallback descriptors), **728 structurally classified importable**, one project-level import error, **460** native analysis definitions and **174** parameter-mapped definitions. The graph descriptor count is *not* the number of unique real graphs, and the extra table-only choices are not two additional native renderable graphs. Separate analysis of the full original 1,331-file Atlas corpus is documented in the prior audit delivery. The full 360-project Chromium render and 460-analysis numerical comparison were **not completed in this batch**.

Unmapped structural descriptor classes: 77 nonrepresentable graph presentations/source models; 54 analysis-derived source dependencies; 29 multi-source graphs; 5 entered estimates/summary inputs; 1 subject/error overlay; 1 percent-dot matrix. Refer to the output CSV with every descriptor/graph identity and its evidence tier; do not treat the structural counts as an E2/E3 compatibility percentage.

## Reproduction

- `node scripts/test-prism-atlas-native-presentation-families.cjs <atlas-root>` — **8/8 E1 authentic fixture checks PASS**, original/control-resaved and negative controls.
- `python scripts/test-prism-atlas-presentation-families-browser.py <atlas-root> --fixture portfolio-before-after --lifecycle --output <dir>` — mounted Chromium graph + `.graph` reopen **PASS**, 30 original dots / 15 paired segments.
- `python scripts/test-prism-atlas-presentation-families-browser.py <atlas-root> --fixture portfolio-population-pyramid --lifecycle --output <dir>` — mounted Chromium signed horizontal bar graph + `.graph` reopen **PASS** (layout/labels not native parity).
- `node scripts/certify-prism-stat-import-batch.cjs --atlas <atlas-root> --lane quick --report <file>` — **6/6** jobs PASS; full thirteen-job lane **not completed** (time-constrained after eleven jobs).
- Full installed Jest/Playwright suites and native-Prism writeback were not run. Do not reuse old 13/13 receipts as fresh results.

All native PNGs remain external Atlas reference oracles, never sources of Graphitix calculated values. Optional contact-sheet images are **diagnostic**: Graphitix browser plot-container crops and Prism native graph dimensions differ, preventing meaningful raw pixel scores without normalization and matching native layout.

## Root cause, architectural boundary and next gate

The original resolver treated column/parts-of-whole source format as sufficient evidence of graph presentation. Typed PCFF graph-family and series-connection records now supply bounded profile evidence; the shared import planner uses those profiles, and ordinary Box owner-renderer paths handle matching connections and signed bars. Box connection groups are owner-scoped, validated and included in capture/apply/persistence; invalid source groups fail closed. This is not a new Prism-specific renderer.

Next architectural gate: a typed native **per-series/group decoration and geometry contract** that can express year-aligned mirrored bars, categorical group separators, subject-pair/error overlays, dot-grid layout and rich annotation anchors, shared across components and verified with original native screenshots. This is broader than a Box offset fix. Until that contract is implemented and tested with source edits/isolation/reopening, keep the affected profiles E3-blocked. Do not import Prism statistical results or invent biological pairing from rows.
