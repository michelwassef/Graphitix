# Prism multi-graph import: presentation and frame audit (2026-11-20)

## Source and verification scope

Two user-supplied native Prism projects were inspected without changing their contents: `switching-categories-test2.prism` (two independent XY Line graphs and data tables) and `boxplots.prism` (six native Box graphs). Prism application screenshots supplied by the user served as the visual reference. The private source files are not redistributed or embedded in repository fixtures.

Both reported symptoms are **real**, but their native causes are **independent**. The shared project importer associates each graph with its correct source and creates independent tab owners. The defects occur in two shared interpretations of per-graph native metadata; neither warrants a graph-name-specific workaround or a redesign of the import transaction.

## 1. Slc40a1 legend — stale native anchor promoted into editable geometry

`SP8` has native plot X=41.76, width=156, legend X=228.16 and legend gap=30.4; the legend anchor lies inside its native outer frame (right edge 239.52). The `Slc40a1` graph has plot X=30.24, width=156, but native legend X=348.64 and gap=162.4, far beyond its outer-frame right edge (195.84). Prism itself visually places both legends beside their own axes. The native archive retains an out-of-frame coordinate, not a justified large Legend→Plot distance for the second graph.

**Root cause:** `js/shared/cartesianLayout.js` directly copied native legend offsets into a canonical editable frame without validating that the anchor belonged to the graph's own outer frame. The large native gap subsequently extended Line's SVG layout and produced the excessive right-hand whitespace.

**Correction:** The shared frame converter now projects an imported legend offset only when the native anchor is finite and inside that graph's own outer rectangle. A rejected anchor becomes `null`, invoking Graphitix's ordinary automatic legend placement. The original native `prismStyle` and archive remain untouched for Prism writeback; valid SP8 native offsets are retained.

The rejection is intentionally based on geometry, not the graph title or its position in the project. Unknown/missing outer coordinates fail closed into ordinary automatic placement.

## 2. Box point overlays — duplicated, incomplete native schema check

All six Box graphs encode `pointsVisible=false` through an existing known selector (`0` at validated series-style offset +125). Two graphs use 313-byte `0x009C` style records and imported correctly. Four graphs use 317-byte RGBA `0x009C` records with the same selector offsets and a validated four-byte extension. The central `seriesStyleSchema` already understands the 317-byte profile; the downstream Box selector reader used an older, separate size allowlist and therefore **discarded valid style records**. Its empty answer fell through to the Box overlay default.

**Correction:** `boxStyleEntries` now relies on `seriesRecords`' existing validated central schema authority, rather than repeating a partial list of approved record sizes. Valid 317-byte records expose their individual Box points/whisker settings; unrecognized style variants remain unresolved. The component's ordinary Box `pointMode` state receives `none`; no imported-only rendering branch is introduced.

## Regression evidence

- Native fixture check: 313→317-byte controlled record transformation preserves all per-series Box point selectors and whisker rules. Invalid suffixes are rejected.
- Source files: both graph UUIDs remain independent; SP8 retains its legitimate legend offset; Slc40a1 gets a canonical automatic offset without mutation of the native source geometry; all six Box graph owners import `pointMode=none`.
- Chromium: both Line graphs render with their respective compact legends; all six Box tabs report **Display points = None** and render no individual observation markers.
- Ownership: changing the display mode on one imported Box owner does not modify its sibling owner, and reverting the change restores the native presentation.
- Persistence: real `.graph` archive serialization and a fresh-page Chromium reopen reproduce all eight per-graph presentation states. Test assertions sample the **settled** tab order, after the import batch has finished its native-order reconciliation.
- Existing native Prism binary, frame, semantic graph, source-column, Line presentation and Box recovery tests continue to pass.

The supplied native fixture scripts are `scripts/test-prism-multigraph-presentation.cjs` (controlled fixture alone; accepts both user-supplied Prism files as optional arguments) and `scripts/test-prism-multigraph-presentation-browser.py` (requires both user-supplied files, Python Playwright, Chromium). The browser runner uses the real project scripts in inline mode; this is not a complete server-origin E2E suite. The full Jest suite and opening a saved native `.prism` file in GraphPad Prism were not certified in this environment.

## Non-goals / remaining work

- This patch does not change graph ordering, the native writeback codec, statistical calculations, or the original Prism geometry bytes.
- Two successful multi-graph fixtures do **not** establish correctness for arbitrary cross-table graphs or the full E4/E5 Prism compatibility matrix. The existing `issues.txt` GTX-001, GTX-003, and GTX-005 remain open.
- If a future Prism fixture intentionally places its legend outside the recorded native frame, its editable graph receives automatic placement until that native coordinate system has independent evidence. Its native bytes remain preserved.
