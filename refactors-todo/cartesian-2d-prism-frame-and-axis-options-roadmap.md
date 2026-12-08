# Graphitix — 2D Cartesian frame, axis visibility and Prism-format parity

**Status:** Implementation proposal only — **no renderer, UI, import, or persistence code changed**.
**Baseline:** `graphitix-current(20261118-144200).zip`, supplied 18 November 2026.
**Decision:** **Exclude every 3D view** from this initiative. Support the 2D view of multi-mode components only. Do not add a generic 3D option with no implementation.

## 0. Engineering decision

Create **one owner-scoped, semantic 2D axis presentation model**, one compact shared editor, and shared, pure **geometry/tick/frame planners**, rendered through the existing component drawing pipelines. Do **not** make `chartStyle.drawPlotFrame()` into an all-purpose renderer and do **not** post-process finished SVGs with selectors to hide or reposition existing objects. That would leave ticks, hit targets, margins, exports, and restored render caches inconsistent. Reuse `Shared.cartesianLayout` for canonical plot/frame dimensions, `Shared.axisControls` for axis-specific formatting and interaction, `Shared.gridControls` for existing grid appearance, and `Shared.chartStyle` for SVG drawing primitives. The new shared boundary should connect those existing layers, **without** rewriting the data rendering engines.

The visual default and old `.graph` archives must not change. No extra row of checkboxes per component. Prefer a small row **Frame [dropdown] | Axes [dropdown]** in each **Grid & axis** fieldset; contextual controls live in a compact **More axis options** disclosure. For `pie.js`, expose this fieldset only when the graph type is `stacked` and retain the existing radial frame behavior for pie/donut.

This is an intentional, bounded 2D refactor, **not a project to unify all graph drawing into a single SVG surface**. The extra geometry and frame semantics belong in shared pure functions; axes remain composed in the component renderers because the underlying scales, category labels, layout, and data layers differ. Every change must satisfy the root `AGENTS.md` owner/session, cache, undo and reopen contracts.

## 1. Evidence: current source architecture

| Module / component | Verified existing behavior | Relevant integration / risk |
|---|---|---|
| `js/shared/chartStyle.js` | `drawPlotFrame(options)` draws requested rectangular sides, defaulting to `top`/`right`, with stroke and width. It does **not** own spines, ticks, tick labels, titles, origins or axis visibility. | Keep as a low-level edge primitive, or provide a new shared side/tick painter on top of the semantic plan. |
| `js/shared/cartesianLayout.js` | `planCartesianLayout()` already owns canonical frame, plot rect, margins, reserves, orientation and content envelope; code uses an explicit owner identity. | Extend its inputs/outputs for **axis presentation reserves**, not a second arbitrary margin engine; never infer pixels from DOM after drawing. |
| `js/shared/axisControls.js` | Shared axis selection, tick lengths, minor ticks, formatting, axis lengths, direct manipulation, per-tab runtime/scheduled work. The editor itself has transient active DOM mirrors but has owner-aware state APIs. | Preserve native select/hit targets on visible spines; hidden spines must have **no invisible clickable hit lines**. No settings in editor globals. |
| `js/shared/gridControls.js` | Shared grid stroke/pattern/transparency settings, with an existing toolbar. | Keep grids independent of axis visibility and avoid a duplicate grid style editor. |
| `js/components/box.js` | Own `box-axis`, `box-grid`, `box-data` layers; `renderSharedPlotFrame()` wraps shared edge drawing, tracks frame bounds and style targets; separate normal/flipped and categorical/value drawing branches; significance/layout and live frame-resize paths. | The adapter must use the shared presentation model in **both** branches, preserving categorical/value role mapping, per-axis editing, background/foreground layer order, and significance reserves. |
| `js/components/scatter.js` | Numeric 2D axes and custom/zero/lower origin; existing `scatterShowFrame` adds top/right edges; 3D mode is separate; registerAxisElement adds selectable axes. | Coordinate with origin and log scales. 3D must bypass 2D controls and settings while preserving any dormant 2D values. |
| `js/components/line.js` | Same high-level 2D axis behavior as Scatter, plus Line-specific value/area overlays and a 3D view. | Share rules with Scatter, not a duplicated family-specific switch. No change to plotted lines, fills, uncertainty bands or regression overlays. |
| `js/components/hist.js` | Normal histogram and a **multi-panel** rendering path each separately build axes; both call `drawPlotFrame` on `showFrame`. | The presentation plan must accept an explicit panel rect and reusable configuration; each panel gets its own frame and ticks without a second independent settings source. |
| `js/components/pca.js` | 2D PCA builds numeric axes and optional frame with shared style, while its 3D view is projected through a separate plot3d path. | Apply only to 2D view; keep the current 3D frame/panes UI semantics untouched. |
| `js/components/roc.js` | Numeric ROC axes, frame toggle, dedicated owner state and interactive axis styling. | Preserve the scientific scale, diagonal reference line and any existing default frame setting. |
| `js/components/survival.js` | Numeric time/survival axes, frame toggle, own tick and grid code, owner-scoped controls. | Do not hide censor marks/CI or disrupt time/percentage display when axes are hidden. |
| `js/components/pie.js` | `stacked` mode draws categorical X / numeric percentage Y axes in `pie-axis`; its `showFrame` adds top/right edges. `pie`/`donut` use **the same boolean** for a different rectangle around the radial SVG. | Only introduce Cartesian frame/axis settings when stacked; retain radial-frame state and meaning unchanged across chart-type switches. Distinct view-mode state, not mode-dependent rewriting of one boolean. |
| `js/components/heatmap.js` | Matrix row/column labels rather than a conventional numeric/categorical Cartesian plot frame. | **Exclude** from this particular Cartesian feature: do not silently treat matrix labels as physical X/Y spines. Record any separate heatmap-border requirement explicitly. |
| `js/components/surface.js`, 3D views of Scatter/Line/PCA | Three-dimensional projected frames and axes. | **Excluded**. No source modifications to 3D rendering or `js/shared/plot3d.js`. |

**Existing controls:** `index.html` has separate `Show frame` checkboxes for Box, Scatter, Line, Histogram, PCA, ROC, Survival, and Pie. Box has `Flip axes`; Scatter/Line have numeric origin controls; axis thickness/color, tick sizing and supplementary lines are already covered by shared toolbar/editor mechanisms. Existing `publicationStyles.js` presets also carry a boolean `showFrame`. **This means `showFrame` is a legacy compatibility input, not a suitable new multi-valued canonical state.**

**Persistence/import observations:** component-specific runtime normalization and payload capture are not uniform; native Prism frame/grid import is currently primarily boolean (`axisFrameGrid.showFrame` in `js/shared/prismBinary.js` / `prismGraphSemantics.js` / component adapters). A semantic frame-style enum is **not already available** from this importer; do not represent unknown native styles as known. Current tests include `e2e/layout/cartesian.manual-frame-spine.spec.js`, `e2e/layout/axis-major-tick-length.reopen-recovery.spec.js`, `e2e/layout/x-axis-label-angle.tab-isolation.spec.js`, `e2e/box/box.manual-axis-frame.spec.js` and multi-component frame/resize contracts. Build on those, do not replace them.

## 2. Exact feature matrix and UI behavior

The screenshots show the Prism **Frame style** values `No frame`, `Offset X & Y axes`, `Plain Frame`, `Frame with Ticks (mirrored)`, `Frame with Ticks (inward)` and **Hide axes** values `Show both X and Y`, `Hide X, Show Y`, `Hide Y, Show X`, `Hide both X and Y`. There is also a context-dependent **Show Scale Bar** setting. Official GraphPad guidance confirms that hidden axes can be accompanied by scale bars and that offset-axis gaps are adjustable; see [frame and axes](https://graphpad.com/guides/prism/latest/user-guide/frame_and_axes.htm), [hidden axes and scale bars](https://graphpad.com/guides/prism/latest/user-guide/hiding_axes_and_showing_scale_bars.htm), [offset axes](https://www.graphpad.com/support/faq/my-graph-has-offset-x-and-y-axes-im-having-trouble-adjusting-the-left-end-of-the-x-axis-to-bring-it-closer-to-the-y-axis/).

| Feature | Requested behavior and implementation consequence | Placement |
|---|---|---|
| No frame | Existing visible X/Y axes with no top/right frame; **identical rendering** for saved `showFrame: false`. | Frame dropdown default where existing default was false. |
| Offset X & Y axes | Detached lower/left axes, with data plot rect unchanged. Move corresponding spines, ticks, number labels and title reserves together; don't translate the data, grid or reference lines. Allow an adjustable gap in canonical units. | Frame dropdown + conditional `Gap` field in disclosure. |
| Plain frame | Box-like surrounding edges, with original lower/left primary axes/ticks retained; map saved `showFrame: true` to this unless a richer style is expressly provided. | Frame dropdown. |
| Frame with ticks (mirrored) | Frame edges on all four sides; duplicated major/minor tick geometry on the **opposite** edges, using the current axes' tick positions and styles. Need verify exact outward/mirrored orientation in Prism fixture before fixing pixel-level contract. Do not duplicate numeric labels automatically. | Frame dropdown. |
| Frame with ticks (inward) | Full frame with tick strokes directed **into** the plotting rectangle, including top/right as specified by Prism. Use a single tick planner and orientation flag, not four independent loops per renderer. | Frame dropdown. |
| X/Y/both hidden | Four-mode physical axis visibility (spine, major/minor ticks, tick numbers); data and grid remain. Preserve hidden axis configuration for later re-show. Precisely determine whether Prism retains axis titles, custom annotations, selection targets by verifying native examples; never hide data overlays. | Axes dropdown. |
| Scale bars | When one/both axes are hidden, offer a single `Scale bars` control with appropriate axis-specific bars. Length comes from resolved major tick interval in data coordinates, not a guessed pixel length. User-specified scale / positioning can be added in a nested editor if Prism-equivalence evidence demands it. Disable or omit bars for categorical axes lacking a meaningful continuous scale. | Conditional disclosure; invisible for no hidden axes. |
| Origin | Existing Scatter/Line `Lower left`, `Zero`, `Custom` must coexist with the new presentation model. For components without independently editable numeric origins, do not invent a second competing origin editor. Distinguish true numeric origins from categorical axes. | Retain current location; no duplicate. |
| Axis color/thickness, grid color/style/thickness | Already has shared toolbar/style infrastructure. New frame edges and ticks use those same settings, with default visual parity. | Existing axis/grid editors; **do not** add redundant fields. |
| Shape/size and graph position | Already modeled by resizer, canonical graph frame, and axis-length controls; frame/offset must respect those sizes. Do not mirror Prism's cm position fields in Grid & axis. | Existing graph sizing/axis-length UI. |
| Plotting-area color / page background | Not an axis-line feature. Current component theme/background paths are nonuniform, with 2D/3D dark-theme handling. **Track separately** as a presentation-color parity gap; if added later, use a distinct theme/background contract, never piggyback on the frame mode. | No additional UI in this axis-focused change. |
| Major grid line presence and style | Grid toggles and separate shared grid editor already exist; hiding an axis must **not** implicitly disable grid. | Existing Grid & axis checkbox and shared grid editor. |

**Scope interpretation:** Deliver **all five frame modes, all four axis visibility modes, and conditional scale-bar support**, not the entirety of Prism's unrelated page-layout/color dialog. Audit of other screenshot controls above prevents missing required integration or duplicating existing features. Do not claim full Prism format-axes parity until native examples establish the exact geometry.

### Proposed compact layout

```text
Grid & axis
[✓ Show grid]  [✓ Show legend]  [Flip axes]  (existing, per component)
Frame  [No frame                 v]   Axes [Show X & Y        v]
[X/Y axis range, log controls, origin, etc. unchanged]
[▸ More axis options]   ← only shown where context requires more than the two menus
   Offset gap [auto / amount]                 only for Offset
   [ ] Scale bars                           only when one/both axes hidden
```

- **Remove the visible `Show frame` checkbox** from supported 2D panels instead of keeping both it and a style selector; preserve a one-way **legacy import adapter** for old payloads and publication presets. No hidden extra checkbox as a second state source.
- Prefer shared injected controls into an explicit `data-cartesian-axis-presentation-host` placeholder in each applicable `Grid & axis` fieldset, with unique IDs generated/scoped to the owner or no global IDs. Shared CSS and markup, not eight hand-coded copies. Component registrations provide owner + capability + subscription, not mutable module-global settings.
- Place Pie's stacked-specific host under a **new stacked-only `Grid & axis` fieldset**; retain its radial `Show frame` where it currently lives for pie/donut. Switching types must not delete either setting.
- Hide or disable the shared editor whenever Scatter/Line/PCA switch to 3D, without changing their **saved 2D** state. Avoid exposing unimplemented actions.
- Ensure no horizontal overflow at narrow panel widths and no fragile menus on scroll; keyboard Arrow/Enter/Escape, label association, focus restoration and accessible conditional state are required.

## 3. Canonical contract (proposed, to be finalized in tests before implementation)

Store **plain JSON** under the owning component session; for example:

```js
axisPresentation2d: {
  version: 1,
  frameStyle: 'none',      // 'none'|'offset'|'plain'|'mirrored'|'inward'
  axisVisibility: 'both', // 'both'|'x'|'y'|'neither' = axes shown
  offset: { mode: 'auto', gapPx: null },
  scaleBars: { enabled: false }
}
```

Use **one** `Shared.cartesianAxisPresentation.normalize(value, { defaults, capabilities })` pure function, with strict enum validation, bounded lengths, no DOM, and an explicit legacy conversion `showFrame === true ? 'plain' : 'none'`. Do not guess the previous default: obtain each component's actual default from its current normalizer. Model defaults must not vary by whichever tab is active. `version` supports future migration.

Per-component state remains canonical in `session.state.controls` / an established owner-state field, with any `payload.config.axisPresentation2d` being the serialized view of that *same* state. Don't put live state in `Shared.axisControls`, a singleton selector, or the SVG. Any legacy `showFrame` field should be derived solely at boundaries during migration/export; once the new normalizer is adopted do not persist two authoritative fields that may disagree.

**API separation:**

```js
const presentation = Shared.cartesianAxisPresentation.normalize(owner.controls.axisPresentation2d, context);
const plan = Shared.cartesianAxisPresentation.plan({
  presentation, owner: { tabId, component, generation },
  plotRect, frameRect, xScale, yScale, xAxisRole, yAxisRole,
  resolvedTicks, origin, orientation, axisStyles, units
});
// plan supplies physical spines, frame sides, tick direction/duplication,
// visibility, axis offset endpoints, reservations, scale-bar measurements,
// hit target eligibility and accessible layer roles.
```

The exact signature should be negotiated with existing `Shared.cartesianLayout` to avoid two competing coordinate authorities. `plan` is **pure** and owns coordinate *policy*. A small shared SVG drawing helper consumes that immutable plan and paints frames/mirrored ticks/scale bars into a caller-supplied **axis presentation group**; core tick labels, plot marks and component-specific categorical labels remain the renderer's responsibility under the same plan. `data-axis-role`, `data-frame-edge`, and `data-presentation-part` attributes facilitate style updates, hit testing and regression assertions. Avoid string selectors that modify arbitrary SVG children after the plot has been committed.

### Invariants to settle up front

1. `plotRect` and data coordinate transforms are unchanged by frame visibility, hiding and offset. Only **presentation reserves/envelope** may grow; preserve size/lock ratio/zoom and identical statistic positions.
2. Frame edges and mirrored ticks are in the **axis layer**, not above marks, symbols, uncertainty bands or significance; data is never occluded because layering order is explicit.
3. Every visible primary axis remains registered with `axisControls`; hidden axes register no hit region. Top/right frame edges may inherit axis-specific style without becoming a competing numeric axis. Preserve existing axis length resize grips and keys on visible primary axes.
4. Hidden axes do **not** delete tick interval, precision, ranges, user labels, rotation or origin settings. Re-show restores identical settings. Grid decisions stay independent.
5. Offset moves all related primary-axis visuals consistently; the axis gap is independent of plot size, log transform and domain. The data origin/crossing and detached visual spines must not become two unrelated sources of truth. Define precedence in the model and test zero/custom origin explicitly before adding UI.
6. For flipped Box, `axisVisibility` refers to the **screen** X/Y axes shown in the preview; mapping of physical positions to categorical/value scales is resolved by the Box adapter, not by swapping persisted user values on every flip. Verify flip/unflip round-trips.
7. For multiple Histogram panels, identical owner settings yield per-panel geometry from each panel's local frame. No cross-panel DOM lookup or global offsets; no shared mutable panel instance state.
8. Hidden or offset axes must not create phantom margins on export, thumbnails, `.graph` reopen, PDF/SVG/PNG copies, or stale render caches. A cached view with a different schema/version is invalid and redraws from owner state.
9. 3D views and Pie/Donut keep their old frame behavior. A view toggle returns to the exact prior 2D frame/visibility configuration.
10. Missing/incomplete Prism binary flags must stay **unknown**, not assigned a richer frame style by inference; raw native fields are retained through unsupported mapping rather than silently rewritten.

## 4. Implementation stages / change boundaries

### Phase A — Contract and proof harness (before changing UI)

- Add pure `js/shared/cartesianAxisPresentation.js` with frozen constants, normalization, capability checks, legacy mapping, geometry/tick/visibility/scale-bar planning. Wire script before component bundles and after existing `cartesianLayout` / `chartStyle`.
- Establish explicit capability descriptors for numeric XY, categorical X + numeric Y, flipped Box, histogram facets, ROC, Survival, 2D PCA and stacked Pie. No 3D descriptor. Avoid implicit feature checks based on component string inside the shared planner.
- Define pixel units consistently with canonical frame/zoom/resizer. Define where the `originMode` adapter runs, edge ownership for full frames, and whether hidden axis titles are retained based on real Prism verification. Add fixture-based assertions for any non-obvious Prism semantic.
- Unit tests: all five frame modes × all four visibility modes; reversible migration from both boolean legacy values; input validation; log, custom origins, flipped roles, tiny frame, 0/non-finite bounds, margin and mirrored-tick endpoints. **Gate:** pure model independent of component DOM and no existing baseline rendering changes.

### Phase B — Shared editor / owner-persistence plumbing

- Add `js/shared/cartesianAxisPresentationControls.js` (or put thin editor in model module only if clearly cleaner) and CSS `css/style.css`. Component-specific registration should be a small adapter using owner-session APIs and the component's existing draw scheduler. One change = one owner mutation = one undo transaction = one redraw of correct render impact.
- Add the host to eligible `Grid & axis` fieldsets in `index.html`. Replace the **visible** 2D checkbox; remove a legacy DOM reader only after proving the new owner-reader and migration cover all callers. Pie radial checkbox remains as described.
- Normalize/capture/apply in each owner **from live session**; inactive same-type tabs never read the current DOM. Include duplication, recovery, `Match Styles` / `publicationStyles`, presets, and switching to/from 3D. If the existing `showFrame` preset is all it knows, map it to `plain`/`none` without destructively resetting a saved non-plain style unless the user selected a new preset.
- **Gate:** owner-state unit tests + two tabs of the same type with conflicting settings, undo/redo, duplicate/reopen, and 2D→3D→2D switching. No frames painted differently yet.

### Phase C — Rendering adapters (incremental; shared contract first)

1. **Scatter + Line**: integrate the pure presentation plan at the existing axis creation stage, including numeric origins and frame/tick style. Shared numerical tests on matching data; preserves annotations and plot layering.
2. **Box**: adapt both normal and flipped rendering, including categorical labels, `renderSharedPlotFrame` geometry metadata, `tryToggleBoxFrameVisibility` fast path, manual axis length/width and significance reserves. Replace only redundant frame drawing once proven safe; preserve separate axis/grid/data layers.
3. **Histogram**: apply to single-plot and **multi-panel** code; no second plane of state or hard-coded panel-specific tick copies.
4. **PCA 2D, ROC, Survival**: reuse the shared planner through small adapters; preserve analysis curves/reference lines and each component's current default.
5. **Pie stacked**: map `stacked` axes into same plan; decouple stacked vs radial frame option without breaking view transitions or legacy payloads.

At each stage, test new modes, regression baseline, tab isolation, editing and reopen for that component **before** proceeding. Do not introduce a component-specific mode switch if it can be expressed as a capability flag or a shared coordinate primitive. Any feature that forces duplicating complex tick-offset math is an explicit refactor stop signal.

### Phase D — Import/export and compatibility mapping

- Audit `prismBinary.js`, `prismGraphSemantics.js`, `prismSemanticProjection.js`, `prismWriter.js`, `prismCapabilities.js` and the central compatibility register. Decode the **actual native frame-style and hide-axis fields** only with controlled Prism files or confirmed byte-level evidence; don't equate `showFrame` with a native `frameStyle` when the file carries more information.
- Maintain the native source/opaque semantics when a Prism format parameter is unsupported. For writeback, do not modify unknown native fields; only patch verified fields with reference fixtures and lossless structural checks. Keep statistical results computed in Graphitix, never imported.
- Request a compact fixture matrix generated in Prism, ideally a single simple XY/column project with each of the five styles, four visibility values, both scale-bar states, custom/zero origin and a nondefault offset gap; include save→reopen and pixel screenshots. Existing `individual-baseline-...prism` controlled fixtures cover only a subset; do not assume they certify all combinations.
- **Gate:** known native cases render correctly, unknown native enum values remain unmodified, and ordinary `.graph` archive round-trip is lossless. Prism-native writeback is **conditional on source evidence** and must not block the new Graphitix-only controls.

### Phase E — Cross-component acceptance and release

- Unit: shared normalization, axis plan, geometry and mirrored/inward major/minor ticks, scale-bar interval and clipped endpoint handling.
- Jest DOM: stable presentation layers, axis registration/hit targets, style toolbar events, dynamic editor accessibility and no duplicate listeners.
- Chromium Playwright (workers=1): **every supported 2D component**, every frame style, X/Y hidden independently, hide both, offset gap, CSS zoom, full-frame bounds and tick orientation; axis label collision clearance; Box flipped/unflipped, Histogram multi-panel, stacked Pie; Line/Scatter/PCA 3D bypass; pie/donut radial unchanged.
- Isolation: A/B tabs **of the same component** with contrary frame settings; inactive redraw/undo; rapid switching; a third different component; duplicated tabs and stale deferred render token.
- Restore: save `.graph`, close, reopen fresh page and compare owner JSON, visible controls, actual SVG paths, axis lengths, statistical results and render geometry. Verify thumbnail/export SVG/PNG/PDF and `Match Styles` without an inappropriate reset.
- Visual: compare representative Prism screenshots at a fixed viewport/scale. Verify no data glyphs or CI bands covered by ticks/frames, no clipped off-plot axes, no erroneously visible hidden-axis selection zones; check dark theme and manual custom axis widths.
- Tooling: run focused Jest, `npm run lint` if available, then Chromium Playwright `--workers=1`; state real results. Keep one PowerShell validation block in delivery notes for code implementations. Do not claim tests passed from a document-only roadmap.

## 5. Risks and stop/refactor criteria

| Risk | Root-cause mitigation / acceptance |
|---|---|
| Eight different axis draw loops | Share a pure frame/tick/visibility model; adapters only translate data-specific axis descriptors. Never copy eight conditional branches. |
| Two stores of `showFrame` and `frameStyle` | Migrate old boolean **once** into owner state; keep backward-compatible read/write adapter at boundary only. |
| Frame painter layered over data in Scatter/Line/PCA | Explicit presentation layer placed **before** data layers, not `svg.appendChild` after drawing marks. Validate real paint order. |
| Frame edges no longer track Box resize / axes extent | Use canonical plot rect and published frame metadata. Preserve manual-axis vs enclosing-frame span distinction. |
| `Offset` intersects custom origin, logarithmic scaling or annotations | Model `origin` and `offset` separately with documented precedence and no domain mutation; add golden counterexamples before coding. |
| Hide-axis code accidentally hides grid/data, stale hit lines remain | Role-scoped render plan and element groups, no `svg.querySelectorAll('line')` post-fix. |
| Histogram panels / flipped categories produce inconsistent axes | One owner config, many pure panel plans; explicit axis-role/orientation mapping. |
| Pie stacked state overwrites radial frame | Split state into per-view semantics and preserve legacy mode switch behavior. |
| Shared controls leak between same-type tabs | Session-owned canonical settings, owner identity in callbacks and scheduled frames, no active-DOM fallback when inactive. |
| Prism incomplete binary decoding silently invents styles | Strict `unknown/unsupported` status, retain native bytes and add controlled fixture matrix. |
| More options make side panel crowded | Two selects visible; contextual disclosure only. No new per-component duplicate settings. |

If any component can use the new modes **only** by rewriting its entire draw pipeline or violating tab/payload architecture, **stop and report the wider structural refactor** before inserting local patches. Any confirmed unrelated architectural defects encountered should be filed once in root `issues.txt`, rather than concealed by the axis feature.

## 6. Proposed change inventory (future implementation)

Core: `js/shared/cartesianAxisPresentation.js` (new), optionally `js/shared/cartesianAxisPresentationControls.js` (new), `js/shared/cartesianLayout.js`, `js/shared/chartStyle.js`, `js/shared/axisControls.js` (minimal integration), `index.html`, `css/style.css`, `js/shared/publicationStyles.js`; plus supported 2D code in `js/components/{box,scatter,line,hist,pca,roc,survival,pie}.js`. Persistence/Prism adapters only where validated by tests: `js/shared/{prismBinary,prismGraphSemantics,prismSemanticProjection,prismWriter,prismCapabilities}.js`, relevant owner session/capture code, and the central compatibility register. Tests in `__tests__/` and `e2e/`. **No** modifications to 3D-only `surface.js`, `plot3d.js`, or matrix-only `heatmap.js` for this task.

**Deliverable order:** (1) model + tests → (2) shared UI + owner/migration → (3) all 2D renderers with stage gates → (4) source-backed Prism import/writeback → (5) exhaustive browser/restore/export proof. Documentation and one issue-register item are the only changes delivered by this audit. The implementation must be separately reviewed before writing feature code.
