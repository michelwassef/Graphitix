# Scientific color system — M0/M1 implementation record

28 November 2026. Working-tree baseline: e857b89e, including existing uncommitted changes. This is a progress record, not a release certification. See the parent roadmap.

## M0 — evidence and decisions

- Before production edits, eleven focused Jest suites passed (309 tests). The compatibility oracle was captured from the pre-change working tree, not regenerated after the refactor.
- The oracle records all 26 scheme objects, and complete payload digests for all 11 component families, all scheme IDs plus aliases/unknown/empty IDs, their default application, dark/light transitions, and categorical assignment.
- Run the reproducible research audit: `node scripts/audit-scientific-palettes.cjs`. Its optional OctavaPlot source input is a static parser, not executed or bundled source. The ignored evidence directory is `artifacts/color-system-m0-m1-20261128/`.
- OctavaPlot input: itrus/OctavaPlot commit 9b82c3a102c1144b1c918ab3596787ba7435a796, source SHA256 5f9b8152f51d042a845f5bd0fade7f46188d518b36444137ffea402012337f11. All 59 entries screened in their published order. 34 have first four swatches above the audit separation threshold; 10 have first six above it. This is not a judgment of intended use or overall quality.
- Screening uses linear sRGB, D65 Lab, Machado full-severity protan/deutan/tritan transformations, minimum pairwise Delta E76, grayscale separation and WCAG-style relative luminance contrast on black and white. Delta E76 >=10 is an engineering screening heuristic, not a scientifically universal accessibility threshold. Partial CVD severity, actual rendered marks and human testing remain outside this numerical result.
- Machado et al., 2009, DOI 10.1109/TVCG.2009.113; original coefficient website timed out. Matrices were cross-checked against a secondary reproduction. Do not equate simulation with certification.

| Palette | Leading prefix meeting separation screen | Worst first-six separation |
|---|---:|---:|
| Existing normal | 3/9 | 8.27 |
| Existing vivid | 2/9 | 0.49 |
| Existing soft | 2/9 | 0.90 |
| Existing grayscale | 5/9 | 9.72 |
| Existing Okabe–Ito | 8/8 | 16.05 |
| Existing dark | 3/9 | 7.55 |
| Existing Box gray | 4/6 | 2.88 |
| Candidate reordered Okabe–Ito | 8/8 | 16.97 |
| Tol Bright | 7/7 | 13.11 |
| Tol Muted (published order) | 9/9 | 20.43 |
| Tol High Contrast | 3/3 | 31.11 (first three) |
| ColorBrewer Dark2 (eight colors) | 3/8 | 5.84 |

Existing and reordered Okabe–Ito have respectively two and one of the first six swatches below 3:1 against white. Tol Bright has two. This metric is context for mark testing, not a universal requirement for filled areas. Grayscale remains a useful deliberate encoding, not a candidate for categorical hue distinction.

### Provenance gates

- Tol: https://sronpersonalpages.nl/~pault/ — exact published order verified; redistribution terms not yet cleared. No Tol assets bundled.
- ColorBrewer: https://github.com/axismaps/colorbrewer at 7d135fc4e19eda73f2eb1bf55fcdf4a04fe4881f, export/colorbrewer.js, Dark2 eight values verified. Exact asset notice/redistribution terms still require confirmation. Screening does not support Dark2 as a general default.
- Crameri Scientific Colour Maps 9.0.0, 18 November 2026, https://doi.org/10.5281/zenodo.24343380, MIT; archive MD5 316c0cdbcec46d377f74c6c59523c7f0. Exact runtime LUT checksum and notices to be verified before M3 admission.
- Journal-inspired ggsci-derived and OctavaPlot palettes: no production redistribution admission. Verify each asset independently rather than treating a collection's license as proof of upstream rights.
- Existing palette definitions are grandfathered compatibility data. No default, candidate palette, palette ID or quantitative scale is added or changed in M1.

### Ownership boundaries

All eleven families (Venn, Box, Scatter, PCA, Line, Heatmap, Surface, ROC, Survival, Histogram, Pie) consume the common catalog. Preserve component payload authority: Venn uses style.colorScheme; others use config.colorScheme. Existing categorical assignment and type-specific apply functions remain in the current owner-scoped application path. Heatmap and Surface retain their quantitative controls; the catalog extraction does not expand their mapping model. Do not migrate native Prism colors or remap table/observation identities in M1. Scatter's data-aware policy and Box's neutral defaults remain unchanged.

## M1 — implementation

- `js/shared/theme/themeCatalog.js`: owns immutable historical built-ins, component overrides, scheme identity and ordered options. Type-default selection remains a separate existing policy. Built-in lookup excludes inherited object properties.
- `js/shared/colorSchemes.js`: consumes the catalog, retains current graph application and appearance transaction; no registration of built-ins at UI initialization, no duplicate scheme identity implementation.
- `js/shared/palette.js`: removed unused setter only after source/test/script caller audit. Existing compatibility arrays are still read by live components; retain them, but they no longer determine historical catalog contents.
- Keep existing load order and serialized schema. No new runtime module or dependency. No new theme engine, no per-component workarounds, no default recoloring.
- Adapt direct partial test loaders to the actual catalog dependency. Restore missing shared toolbar dependency in a stale Scatter test harness. Adjust two picker E2E selectors to target visible options, excluding the deliberately hidden legacy option; do not change production visibility.
- `__tests__/dom/colorSchemes.core.test.js` and its checked-in pre-change snapshots: compatibility oracle. `__tests__/unit/theme.catalog.test.js`: immutability, aliases, palette resolution, options, prototype safety and snapshot isolation.
- Standalone dark appearance contract and production bootstrap check pass; focused lint passes. First expanded Jest pass: both historical snapshots match; 12 of 13 suites pass, one stale Scatter partial harness corrected and individually rerun successfully.
- See final-jest.log, chromium.log, final-focused.log and head-pca.log in the evidence directory for further validation. The first Chromium run started before final source and test cleanup; do not count it as a final-revision release gate.

## Remaining release gates

M0 numerical baseline and M1 catalog implementation are in place, but the complete M0 publication-size rendered-mark/print comparison (including old and candidate palettes, all families, dark, canvas/SVG/export) and verified historical archive corpus are not complete. The numerical screen supports comparing published Tol Muted, Tol Bright and Okabe–Ito in that atlas, not selecting a final default today. Licensing clearance is required before shipping candidates. M1 mounted certification must distinguish pre-existing component projection defects from catalog regressions and complete the final-revision browser gate before moving to M2. No claim is made of full project test-suite certification or absence of all legacy defects.

GTX-039, GTX-071 and GTX-072 remain open; the latter records the completed catalog consolidation and the remaining semantic coupling. Native identity remapping and quantitative mapping remain separate milestones.

### Mounted follow-up
The final-revision targeted Chromium run passed all three tests (keyboard focus, palette preview alignment, PCA appearance through switching/reopen). The isolated PCA comparison serving HEAD versions of the three palette files also passed; other working-tree files were unchanged for that comparison. In the broader mixed-revision run, PCA and Pie showed a Light selector despite the Dark payload/render state. PCA's isolated passes do not establish the cause; Pie requires isolation. Added GTX-074 to the root issue tracker for the shared owner/appearance projection investigation, without asserting a new catalog regression or a demonstrated tab leak. Do not mask with component-specific redraws or relaxed assertions. Full final-revision browser gate remains open.

Final focused Jest gate: 13/13 suites, 297/297 tests and both pre-refactor snapshots passed (final-jest.log, exit 0). The number of tests changed because obsolete mutable registration/setter tests were replaced with immutable catalog contracts, not because compatibility snapshots were updated. Architecture map (156 modules) and component contracts (11 components) regenerated. The complete mixed-revision Chromium batch is not a final-revision certificate; at the last inspected checkpoint 39/48 results were recorded, with 35 passes and four failures (two corrected test selectors, PCA passed on rerun, Pie unresolved). No release gate claimed for that batch.

## 29 November — focused continuation

- Missing shared activate-complete subscription reproduced in a deterministic DOM test (Light remains displayed after a Dark owner completes activation). Five added production lines project the active owner synchronously at that event, with the existing owner checks and no additional timer. Five focused suites: 114/114 tests and both historical snapshots pass; targeted ESLint passes.
- Full current-source Chromium appearance matrix: 10/11 pass, including Pie; PCA still fails after archive reopen. The heavier diagnostic run was not a release gate (timeouts under concurrent browser work). One diagnostic PCA attempt recorded saved=normal, live=normal, actual mounted owner=workspace-3, selector=light after settle had previously accepted Dark. It is not yet proven whether this is wrong logical owner selection or an owner-state overwrite after the initial Dark observation. The picker accurately reflected the final observed owner. Strengthened the existing E2E to assert the archived active runtime owner and scheme before reopen and the logical active index after reopening; do not compare rehomed runtime IDs. See GTX-074 and logs under artifacts/color-system-m0-m1-20261129/. A broader shared archive/owner lifecycle investigation is required before claiming certification. No speculative state correction.
- Verified additional architectural coupling: colorSchemes.getComparisonPayload falls back to full getPayload, which for PCA includes DataViews serialization, notes, render/statistics snapshot and report state work. This should ultimately use the existing read-only owner color-snapshot boundary across all relevant families. Do not solve this by adding polling, overriding saved values, or using the visible DOM as durable authority.
- Rendered research audit: all three Box/Scatter/Line cases passed; 39 screenshots, 39 canonical SVG exports and per-family JSON paint/dimension records, plus three contact sheets in artifacts/color-system-m0-m1-20261129/visual/. Research-only browser route injected exact candidates from the prior numerical audit without changing production definitions. The fixture is retained in the ignored evidence directory. Existing NPG 89/183 mm publication presets were applied before palette changes; actual exported SVG dimensions include component geometry/legend envelopes, so these are preset-size comparisons, not proof of final physical print size. Box six-category Strip and four-series Line reveal weak yellow/cyan/pale marks on white; distinct marker shapes help lines. Tol Muted remains promising but is not a universal default. Reordered Okabe–Ito adds black to the first six (less weak white-background contrast) but requires checking neutral-control/axis semantics. Tol High Contrast not tested in these >3-category fixtures; do not repeat it beyond capacity. Remaining: other families, actual CVD/print/export parity and verified genuine archives. No default change.
- ColorBrewer asset license verified directly at pinned upstream commit 7d135fc4e19eda73f2eb1bf55fcdf4a04fe4881f, path export/LICENSE.txt (not LICENSE). Permits redistribution subject to Apache 2.0 and asset-specific notice/acknowledgment/nonendorsement/name terms; retain exact notice if any asset is shipped. Tol's published notes and BSD-3-Clause packaging are not independently sufficient evidence of original asset redistribution permission; no new candidate is admitted. No third-party runtime asset was added.
- M0/M1 still gated; no M2 implementation or unrelated component changes.
