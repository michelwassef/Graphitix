# SG04.3 — Native asymmetric XY grids: Line and Scatter (11 November 2026)

## Engineering decision and limitation

Prism has **independent native X and Y grid visibility** in `0x00A4` records (code 8 and 9). Previously Line and Scatter lost this independent distinction when projecting it to a single Graphitix `showGrid` checkbox. Retaining only the boolean is a lossy import, even though the native PCFF decoder already exposes the flags. This checkpoint corrects that shared representation gap for **2D XY Line and Scatter**. It does not generalize independent grid or axis controls to all components, grant writeback permissions, or prove native Prism visual equivalence for synthetic XY variants.

## Canonical state and source ownership

- The existing `Shared.prismSemanticProjection` interprets the two native boolean flags without introducing a new parser or owner store. `normalizeXYGridAxes()` returns an immutable `{x,y}` only for explicit boolean pairs, otherwise null. A new Prism source import resets any previous native pair if the new source lacks a validated pair, preventing stale source-specific grid settings on in-tab replacement. `resolveXYGridAxes()` honors the owning tab's combined checkbox: unchecked means neither grid, an explicit pair means native per-axis visibility, otherwise checked means both.
- Each component stores the imported pair in **its own existing** `axisSettings.gridAxes` and archive `config.axis.gridAxes`. The single existing combined checkbox remains `showGrid = x || y` on import. This is only a summary, never the complete native setting.
- Both 2D renderers draw X-grid lines (vertical segments at X ticks) and Y-grid lines (horizontal segments at Y ticks) independently using their existing scales, clipping and stroke attributes. No new coordinate transform was introduced.
- The user changing the combined grid checkbox intentionally removes the special imported per-axis override (`gridAxes: null`) **only for that tab**, restoring established combined-checkbox semantics (off = neither; on = both). Inactive tabs retain their own pair and SVG.
- `readXYGraphVisibilityOwner()` now independently verifies the x and y owner values; an agreeing checkbox is insufficient for E2. The Scatter inactive-tab import patch writes the pair only under `config.axis`, not as an accidental second top-level state field.
- The existing PCFF read path, `prismSourceModel`, `datasetPresentation`, statistics engines, user observations, Prism native writer, source ZIP and other components are unchanged. No user-supplied native files or derived `.prism` fixtures are included in the distributable package.

## Test evidence (do not conflate stages)

- **E1:** `scripts/prism-xy-grid-fixture.cjs` generates test-only controlled XY variations from existing Prism native Line/Scatter graph fixtures. It modifies only independently located grid-enabled bytes in native `0x00A4` records, validates both axes through the shipping native decoder, and verifies all other PCFF bytes and ZIP members remain unchanged. These variations are *synthetic*: not independent Prism-authored evidence.
- **E1/E2 Node:** `scripts/test-prism-xy-grid-projection.cjs` executes eight controlled variants (both components, four grid combinations), runs real `tableImport.openFile` inspection and verifies the shared projector plus independent per-axis readback; includes malformed-mode rejection/normalization and checkbox override contracts. Existing XY/Prism regressions also pass.
- **E2/E3 Chromium:** manual real-import browser-smoke harness imported X-only Scatter and Y-only Line, and the two-tab component matrices separately; each component stored correct per-axis settings and drew only vertical or horizontal SVG grid segments, not a combined grid. After a user override it drew both grid directions as expected.
- **E4 Chromium:** independent two-Scatter-tab and two-Line-tab `.graph` archive save/reopen runs passed. Each retained its independent grid state and SVG; one overridden tab correctly restored combined grid state while the other retained its imported per-axis setting. Both runs reported zero page errors. A larger mixed four-tab offline harness **stalled after archiving**; it did not prove an application data-loss defect, nor does it count as a passed four-tab integration matrix.
- **Permanent standard browser tests:** `e2e/prism/prism.xy-asymmetric-grid.spec.js` covers the same-type tab, checkbox and `.graph` contracts under installed Playwright. This spec has been syntax-checked but **not run here** because `node_modules` is absent. Full Jest/Playwright/Electron, native Prism opening/saving and independent native screenshot comparisons remain unverified.

## Follow-up work

1. Run the standard Chromium Playwright spec (workers=1) and full selected Jest regression in a development environment with dependencies. Repeat in Electron for startup/reopen parity.
2. Obtain **one genuinely Prism-authored XY project with only X-grid enabled and one with only Y-grid enabled** when native E5/visual authority becomes relevant. These are not needed to continue development of the shared model.
3. Generalize independent grid/axis semantics only after comparing Box/Histogram/Survival owners and identifying a representation compatible with component-specific controls. Do not expand native writing without profile-accurate inverse mappings and Prism certification.
4. Continue SG05 independent SVG typography/legend/marker fidelity, SG03 compressed Zval logical provenance and SG08 statistical recipes as independent workstreams.
