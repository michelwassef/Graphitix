# Native plot presentation for Prism-derived dose-response graphs

## Independent specimen and root cause

The two original Prism projects are supplied separately at runtime in `PRISM_REFERENCE_ATLAS`: `drug-response` and `multiple-graph-types-merged`. Each contains one graph using original observations and another containing original `log10(X)` observations plus native analysis-fitted curve plot objects. The earlier importer correctly computed the transform and 4PL, but dropped appearance because native graph inputs were result-dataset UUIDs, whereas Graphitix was using the upstream source UUIDs. The decoder already recovered the appearance in `prismStyle.nativePlotStyles`, yet `prismStyle.seriesStyles` was empty.

The fix matches source-dataset UUID, result-dataset UUID, native plot object identity, and graph dataset order through the independently validated transformation plan. An observed plot record is never matched to a fitted-curve record. The normal Prism XY style converter determines symbols and colors. Fitted-curve stroke colors are transferred only if their curve plot ID, native dataset index and exact group title prove the correspondence.

## Independent native appearance oracles

| Prism series | Observed native shape | Symbol fill | Symbol outline | Native fit line |
|---|---|---|---|---|
| No inhibitor | outlined circle | `#7da1d5` | `#285291` | `#285291` |
| Inhibitor | outlined square | `#bdde85` | `#579125` | `#579125` |

The same properties appear with different native plot IDs in the copied merged project (`0/1` versus `80/81`), proving that the projection is not based on fixed plot numbers. The synthetic negative tests mutate observed-result UUIDs, source order, native plot identities, duplicate IDs and missing style records; the projector refuses ambiguous mapping. The runtime never loads Prism `results.json` estimates or cached fitted-curve coordinates as Graphitix results.

## Verification

- `node scripts/test-prism-atlas-derived-series-appearance.cjs ATLAS_PATH`: two original projects, 2 observed plots each, 10 negative mutations, source-bound styles and native curve strokes.
- `python scripts/test-prism-atlas-derived-xy-browser.py ATLAS_PATH`: actual import, 2 workspace owners, exact SVG circle/square type/color/border and 2 exact SVG fit stroke colors, source X/Y changes, read-only derived primary, 1 Residuals/QQ pair, `.graph` archive save/reopen and independently computed 4PL coefficient comparison. Original Prism numerical results used only as external test oracles.
- Selected binary/import, Prism XY owner/presentation, atlas lineage, native writeback candidates, derived-data and linked-dataset Node tests pass. Full Jest and Node Playwright CLI not available in this checkout; installed-Prism Open/Save As E5 not attempted.

## Intentional coordinate display

The computed AG Grid contains negative `log10(X)` coordinates and Graphitix plots the same numerical values on a linear axis. Prism's original graph formats the axis ticks to show the *original* concentrations (e.g. `10^-10`) even though its transformed analysis table contains `-10`. This is an optional inverse-label presentation, not a numerical discrepancy. No double logarithm and no silent tick conversion have been introduced; the Graphitix axis remains legible as the computed values by default.

## Remaining scope

Pixel-perfect graph layout, legend typography, annotation layers, other native graph families, native graph writeback, profile-likelihood confidence intervals and optional transformed-axis label formats are not certified by this change.
