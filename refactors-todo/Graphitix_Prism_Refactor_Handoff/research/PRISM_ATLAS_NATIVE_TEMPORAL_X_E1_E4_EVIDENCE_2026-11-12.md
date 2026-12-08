# Independent native Prism typed-coordinate breakthrough — 12 November 2026

## Problem and supported provenance

Prism-authored `mitotic-index/mitotic-index.prism` (and its native duplicate graph in `multiple-graph-types-merged`) carries X values as `timeSpan` text in the native physical `data.csv` (`9:00:00` through `33:00:00`). The independently Prism-authored `mitotic-index/mitotic-index.pzfx` carries the same nine X values in **hours**: 9, 12, 15, 18, 21, 24, 27, 30, 33. The verified native header pairs Prism / format 1-2-0 with `dateTimeConversion.units=Hours`, `flags` containing `ZERO_DATE`, and a native zero-date declaration. Before the correction Graphitix Line received strings instead of usable numeric X, so its graph did not appear. This is a source-format projection defect, not Prism statistical output.

## Implementation (one shared native source model, ordinary owner)

1. `Shared.prismSourceModel.projectNativeTemporalX` recognizes exactly the independently verified native version/format, hours, ZERO_DATE and valid elapsed `hh:mm:ss` cells. It converts into numeric hours without changing native physical cells, stores a typed descriptor, and fails closed on unverified versions, units or malformed source values. It does not grant native writes for the transformed cells. No alternative parser or new Graphitix table type was introduced.
2. Shared `tableImport` canonicalization applies the typed projection before component adapters and records the source descriptor in `prismMeta`. Unknown profiles remain unsupported/read-only. Non-temporal XY is unchanged.
3. The Line owning session uses its private `prismXCoordinate` descriptor for tick labels and for `.graph` persistence. Tick labels preserve 24-hour clock semantics at the original bounds (including `9:00` and `24:00`); later hours wrap to clock display. No Prism-saved analysis results are consumed.

## Independently reproduced checks

- Offline Node: both original native project occurrences match the independently authored PZFX's **nine** numeric X coordinates; original strings are preserved, invalid/unknown versions/units/time fields are refused; ordinary numeric XY is a negative control. Additional tick tests cover rollover and invalid descriptors.
- Actual Chromium browser: original `.prism` Line imports through existing Graphitix table/owner/renderer and reaches SVG geometry; representative original Scatter and Box projects also reach SVG geometry. This proves successful rendering lifecycle, **not** precise PNG parity for those three families.
- E4 one Line owner: actual Graphitix checkpoint, ZIP serialize, parse and new owning tab restore preserve the nine numeric X values, temporal semantic descriptor, and clock tick labels. **Same-type simultaneous two-tab isolation, complete plot settings/size/stats/cache and arbitrary reopening are not certified.**
- Remaining original Prism PNG differences include original shaded-region annotation, some framing/typography and exact layout. No desktop Prism Open→Save As→Reopen writeback has been run; original files are not included in the program distribution.

## Interpretation and next high-leverage work

This is one real **structural** E1→E4 fix for the typed-source-to-owner boundary, not completion of broad B1. The next largest shared gap is a source-bound graph-decoration/presentation semantic layer (region shading, brackets, annotation anchors, physical geometry), applied to and measured against several independent supported graph families in the original atlas. Continue native analysis *parameter-only* owner recomputation, safe source-preserving edits and installed-Prism E5 separately. User-excluded odds-ratio entered-error models remain read-only and unsupported. No new Prism projects are needed to continue these tests.

Tests: `scripts/test-prism-atlas-temporal-x.cjs`, `scripts/test-prism-atlas-typed-xy-browser.py`. Reference assets remain only in the external atlas.
