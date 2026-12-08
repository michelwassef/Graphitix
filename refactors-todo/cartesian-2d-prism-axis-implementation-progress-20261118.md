# 2D Cartesian frame/axis presentation — implementation handoff

**Baseline:** `graphitix-current(20261118-144200).zip` (18 November 2026).  **Scope:** all 2D Cartesian drawing paths in Box, Scatter, Line, Histogram (single and panel/facet), PCA 2D, ROC/PR, Survival, and Pie stacked bar. **Not changed:** 3D axes, pie/donut radial plot frames, Heatmap, native Prism statistical imports.

## Completed in the implementation

- Introduced `Shared.cartesianAxisPresentation` as a pure, versioned, owner-serializable model. Frame styles: no frame, detached/offset axes, plain frame, mirrored ticks, inward ticks; independently show X, Y, both or neither. Its planner receives a caller-supplied plot rectangle, physical tick positions and styles. Data projection and primary-axis ranges remain component-owned.
- Introduced `Shared.cartesianAxisPresentationControls` as one reusable, responsive editor with two compact selects and conditional options (offset gap and scale bars). Removed the visible legacy *Show frame* checkbox from the 2D control panels, retaining the DOM field only for old payload and preset adapters; Pie's radial frame checkbox remains visible only for radial modes.
- Added per-component adapters in Box (both physical orientations), Scatter, Line, Histogram (single and multi-panel), PCA, ROC, Survival and Pie stacked. Primary spines/ticks/labels are grouped by physical axis, so visibility/offset do not hide grid or data. Inward direction applies to major/minor primary ticks; the common renderer supplies top/right edges, mirrored/inward major and minor opposite-edge ticks, and optional scale bars. Numeric scale bars are suppressed on categorical axes.
- Legacy `showFrame: true` normalizes to *plain frame*, `false` to *no frame*, unless a richer `axisPresentation2d` is present. The legacy boolean remains at export/3D/Prism boundaries where required by existing contracts. 3D mode keeps its previous show-frame behavior while retaining 2D settings for switching back.
- Added focused tests: `__tests__/unit/cartesianAxisPresentation.test.js`, `__tests__/dom/cartesianAxisPresentationControls.test.js`, and `e2e/cross-component/cartesian-axis-presentation.spec.js`.

## Validation performed in this execution environment

- `node --check` completed without syntax errors on the shared modules, all eight touched components and new tests.
- Standalone Node assertions for shared plan normalization, frame sides, minor-tick planning and numerical scale-bar geometry passed.
- Direct installed-Chromium smoke checks with actual gallery examples verified all eight **2D** renderers mount the control, render mirrored frame and role layers, hide both axis groups, and detach roles with physical transforms after selecting offset. PCA required explicit local `libs/svd-js.min.js` injection in the headless `about:blank` harness; Pie required switching to stacked bars. A shared-layout runtime error in Pie's initial version and a hidden stacked-axis fieldset were fixed from these tests. Browser warnings about ZIP/SVD loaders in the `about:blank` test harness are not production assertions.
- Line `.graph` archive reopening was verified with local JSZip injection: serialized presentation settings, control selection, hidden axis groups and physical offset transforms matched before/after import. Two Line tabs with contradictory settings (offset/hidden versus plain/visible) maintained independent saved settings, control selections and SVG geometry across both tab returns. **Not yet certified:** the corresponding archive/isolation matrix for every other component, full Histogram facet matrix, native export/PDF parity, complete Jest and standard `@playwright/test` suites: `node_modules` is not present. Do not label these tests as passed. The new Jest/Playwright tests are supplied for the user's normal installed environment.

## Remaining certification / compatibility boundaries

1. Run the focused Jest and Playwright suites, especially remaining per-component reimport and same-type tab isolation, 2D↔3D↔2D and shared-axis style/resize tests. Collect screenshots and compare native Prism offset/tick semantics. Address any failures at the shared model/geometry boundary, never via unscoped DOM cleanup.
2. Exact **native Prism** frame-style and visibility fields have not been decoded from controlled native files. Until reference `.prism`/`.pzfx` fixtures prove field meaning, the Prism decoder/writer must preserve unknown native fields and only translate the legacy known `showFrame` flag. Do not claim verified native import/writeback of these new enum values.
3. The screenshot's unrelated page placement and plotting-area/page colors were intentionally not duplicated in `Grid & axis`. Existing shared axis line style, grid style and graph resizer controls remain the source of truth.
4. 3D is explicitly deferred; it is not a missing feature or reason to introduce conditional 3D geometry inside this shared 2D planner.

**Keep the architectural layering:** owner controls → normalized presentation → pure physical-axis plan → component's axis role groups and shared frame painter. No singleton active-tab state, renderer-wide SVG rewrites or independent per-component frame-style enumerations.
