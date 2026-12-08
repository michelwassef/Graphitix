# SG04 — Line/Scatter semantic shadow: implementation evidence and handoff

**Date:** 2026-11-11  
**Source baseline:** `graphitix-SG03-field-provenance-20261111-FULL.zip` (1,442 archive members).  
**Status:** SG04 **PARTIAL**. This is E1 structural/provenance versus the pre-existing importer metadata; E2 owner state, E3 SVG, E4 `.graph` recovery and E5 native Prism have **not** been certified.

## Engineering decision and interface

Implement a narrow, immutable, inspection-only comparator **before** replacing working component adapters. `Shared.prismSemanticProjection.compare({ view, graphId, component, legacyStyle, datasetPresentation, viewDatasetIds })` consumes the validated `Shared.prismGraphSemantics` view and existing `prismGraphStyle` and `Shared.datasetPresentation` products. It does not construct a second parser, change `Shared.prismSourceModel`, compute statistical results, reinterpret compressed Zval offsets, call a renderer, read a tab, or authorize native writes.

`tableImport.openFile()` invokes the comparator **only** when `inspectPrismOnly:true` and `prismSemanticShadow:true` are explicitly requested. It uses the existing `prismDocument.sha256` for source and selected native graph fingerprints. Ordinary imports remain exactly on the original path, without calculating new hashes, attaching diagnostic state to results, or changing `.graph` serialization. If the opted-in semantic build cannot be validated, inspection returns an `unavailable` diagnostic without suppressing the valid legacy Prism import.

The report records: source/member hashes, graph identity, family/component, original field role/owner ID, precise source sites, legacy importer field path, scalar decoded and importer values, comparison status and coverage counts. It does not contain original observations, raw ZIP members, native binary blobs or cached Prism results. `Object.freeze` makes the report and nested records immutable. Comparison of two imported tabs cannot mutate shared state.

## Verified source identity and strict boundaries

- Native plot occurrence IDs must agree with `prismDatasetPresentation.plotObjectId`; the source dataset UID must agree with `sourceId`. Duplicate captions, record order, or reusing a dataset UUID is **not** a substitute for a unique native plot occurrence.
- Native occurrences that refer to datasets outside the selected editable view are `outOfScope` rather than falsely reported missing. This is an **existing limited graph projection**, not a full multi-source graph composition. SG07 owns the latter.
- Missing/duplicate *in-scope* plot identities are reported as `missing` plus diagnostics, never guessed.
- Native origin/mirror mismatches remain `unverified`; a simple equal value is not authoritative if the field's native provenance is partial. A read-only equality is not E2/E3/E4/E5 fidelity.
- Axis auto mode and stored numeric hints remain separate; no stored auto bounds are promoted as explicit render limits.
- `projectableFields()` still returns `[]`; all native write permissions and ordinary Prism import paths remain unchanged.

## Reproducible fixture audit

Run `npm run audit:prism:semantic-projection` (uses the production `tableImport.openFile()` inspect-only mode over the 142 bundled Prism `.prism` fixtures). Output: `research/SG04_XY_SHADOW_ATLAS_2026-11-11.json`.

| Measurement | Observed |
|---|---:|
| Prism fixture projects inspected | 142 |
| Line graphs compared | 10 |
| Scatter graphs compared | 11 |
| Non-Line/Scatter graphs intentionally excluded | 120 |
| Missing/unmatched native graph | 1 |
| In-view field/plot comparisons | 993 |
| Equal read-only observations | 831 |
| Divergent values | 0 |
| Missing in-view mappings | 0 |
| Incomplete/partial source origins | 162 |
| Native plot occurrences outside selected table view | 3 |
| E2 owner-state / E3 renderer / E4 reopen / E5 Prism certificates | **0** |

**Interpretation:** These graphs are drawn from a repository fixture collection, not 21 independent graph-format profiles. The 831 matching values mostly trace to the same trusted decoder outputs presented through the old importer; their agreement is an **integration baseline**, not an independent validation of Prism's actual rendering. Do not promote those matches to native semantic authority or a compatibility percentage.

## Executable tests

- `node scripts/test-prism-semantic-projection.cjs`: ten tests covering actual Line/Scatter `tableImport` import, opt-in-only path, direct mismatch detection, repeated dataset/plot object identity, excluded-source datasets, concurrent same-component inspections, unsupported family/source mismatch, mirror conflicts and absence of copied observations.
- `node scripts/test-prism-binary-contract.cjs`, `test-prism-import-integration.cjs`, `test-prism-semantic-graph.cjs`, `test-prism-semantic-relations.cjs`, `test-prism-semantic-fields.cjs`, `test-prism-independent-analysis-policy.cjs`, `test-prism-numeric-saveback.cjs`: pre-existing Prism regressions. All pass on the working tree.
- `node scripts/check-production-bootstrap.cjs`: passes, including the new shared script tag.
- Python Playwright/Chromium: both `Shared.prismGraphSemantics.build` and `Shared.prismSemanticProjection.compare` register as functions in `about:blank` when injected in browser script order. This is **registration only**, not component rendering.
- Full Jest, full Playwright, Electron, native Prism and actual `.graph` reopening: **not run**. Native writer unchanged.

## What the coding agent should implement next (SG04 continuation)

1. Select one *real* Line and one *real* Scatter fixture from the corpus, each with three plot occurrences and explicit axis/title/plot settings. On the **owning** component session, instrument only the actual post-import component config path (not a guessed `GraphitixConfigPath`). Capture the correct tab ID and graph UID for each accepted field; no active-tab fallback in an async callback.
2. Correlate E1 native source-site, legacy style path and E2 effective owner property. Explicitly mark fields dropped due to unsupported Graphitix options; do not silently report `applied` on an adapter returning true.
3. Independently inspect the drawn SVG for tick placement, manual-frame endpoints, per-series symbol/line styles and legend identity. A stored DOM value or imported checkbox is not renderer evidence. Handle autoscale hints separately.
4. Save, close and reopen the `.graph` session; assert the restored canonical settings, dimensions, plot identity and statistics state are identical to the original session. Repeat for two simultaneous same-component tabs and inactive-tab imports to enforce strict isolation.
5. Only then migrate duplicate Line/Scatter adapter fields into a single shared projection function and remove old code once known unused, with source-level and live Chromium tests. Preserve `Shared.datasetPresentation` and `prismSourceModel` as the sole identity owners; do not introduce another mutable semantic store.
6. Collect one rich XY atlas and at least one genuine multi-source GraphPad Prism project before SG07 full-graph fidelity, and separate unsupported/unknown Zval style origins from physically bounded PCFF anchors.

## New issue and existing open blockers

The 142-file audit directly confirms three native plot instances that are outside selected editable source-table views (two projects). This is logged once in root `issues.txt` for SG07. Existing open semantic write-lens and Zval provenance limitations remain; no speculative writer or component fixes were introduced.
