# Workspace Toolbar Body Grouping

**Updated** 2026-12-31 · **Package** TBG · **Step** Implemented, verification partial · **Next** Qualify remaining conditional routes and run project gates

Follow [AGENTS.md](../AGENTS.md) and the [roadmap blueprint](README.md).
**Fix the cause at the boundary that owns the behavior. Sloppy code and
symptom-only fixes fail review even when every test passes.**

## Scope and ranked queue

- **Outcome** — Reduce the visible width of crowded toolbar bodies by grouping
  related controls behind labeled disclosure buttons that open the existing
  live controls below the toolbar. Keep the current General/Data/Format/Help
  ribbon tabs and contextual Grid/Axis activation. Verify all controls remain
  discoverable, usable, owner-correct, and behavior-preserving.
- **Preserve** — Existing control values, defaults, component availability,
  data/graph semantics, histories, dirty behavior, keyboard/pointer contracts,
  owner adapters, panel replacement/intentional append behavior, `.graph`
  payloads, graph output, and native files. Keep the compact Grid panel open
  as-is. Do not change example-data actions or grouped-reduction semantics.
- **Limits** — The target is the workspace ribbon body, not the Graph settings
  side panel, data-table menus, workspace-tab arrangement, or a new graph
  feature. No edits to generated `desktop/app/`. No native Prism import/export
  mapping change. Other panels are grouped only when mounted measurements show
  a real crowding problem and a semantically sound grouping.

| Rank / ID | Observable deliverable | Depends on | Affected files and consumers | Step / status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 / TBG-0 | Measure and fit the whole mounted set. Provide one accessible tray behavior. | None | `js/shared/workspaceToolbar.js`, `js/shared/toolbarOverflow.js`, `css/style.css`; toolbar and owner-transition consumers | Implemented · review partial | All eleven visited. Expanded state matrix pending. · see mounted audit |
| 2 / TBG-A | Group Major ticks, Minor ticks and Size & style under pressure. Keep dialog launchers direct. | TBG-0 | `js/shared/axisControls.js`, `js/shared/workspaceToolbar.js`, `css/style.css`; Cartesian and applicable non-Cartesian axis adapters | Implemented · review partial | Scatter and Line 1,898 px · see mounted audit |
| 3 / TBG-D | One Transform catalogue and compact input, X and grouped recipe states | TBG-0 | `js/shared/workspaceToolbar.js`, `css/style.css`; Box, Scatter, Line, PCA, Heatmap, Histogram, Surface | Implemented · review partial | Grouped Box 2,052 px · see mounted audit |
| 4 / TBG-F | Compact title positioning before text styling. Preserve Scope. | TBG-0 | `js/shared/fontControls.js`, `js/shared/graphPresentationToolbar.js`, `css/style.css` | Implemented · review partial | Font plus Title 1,157 px · see mounted audit |
| 5 / TBG-L | Group Frame, Samples and Spacing. Preserve the Entries action. | TBG-0, TBG-F | `js/shared/graphPresentationToolbar.js`, `js/shared/fontControls.js`, `css/style.css`; Legend contexts across components | Implemented · review partial | Line 1,930 px · see mounted audit |
| 6 / TBG-H | Compact Heatmap range and palette settings according to measured pressure. | TBG-0 | `js/components/heatmap.js`, `js/shared/colorSchemes.js`, `css/style.css`; Heatmap Format host | Implemented · review partial | Centered 1,369 px · see mounted audit |
| 7 / TBG-S | Fit the full style set without merging scopes. | TBG-0 | `js/shared/symbolToolbar.js`, `js/shared/workspaceToolbar.js`, relevant component adapters, `css/style.css` | Implemented · review partial | Line curve 1,555 px · see mounted audit |
| 8 / TBG-C | Measure compound contexts and fold only crowded companion controls | TBG-0, TBG-S | `js/shared/workspaceToolbar.js`, Line, Scatter, Pie and secondary providers below | Implemented · review partial | Layering, outer border observed. Expanded modes pending. |
| 9 / TBG-X | Verify complete sets and direct exceptions across all owners | TBG-A, D, F, L, H, S, C | All affected providers, tests, scenario catalog and inventory | Partial | Final comparison pending |

Complete TBG-0 before adopting its behavior. Use Axis as the first real
consumer. Review each package before dependents start. Apply each reduction
only where the complete set needs it. Record direct exceptions by mode,
viewport and measurement. An unmeasured state cannot be waived.

### Confirmed starting point and code inventory

The three Graphitix captures document the reported problems. The Office
capture illustrates a labeled group opening below its button. Grid is a
source-based comparison, absent from these supplied ribbon examples.

- Axis currently opens a single wide control row. The supplied view shows
  Tick interval, Tick origin, Auto alignment, Tick length and
  Reference, Axis length/unit and Preserve ratio, plus Minor ticks and Minor
  appearance fields. Its right side is clipped/overflowed at the shown width.
- Data currently exposes input/replicate modes, X-value formatting where
  applicable, transformation targets/output, multiple-selection controls,
  and numerous transformations in the same ribbon body.
- The Line style screenshot shows symbol and series-line controls side by
  side, including distinct scope selectors. They must not be coupled just to
  save width.

Source inspection establishes the current ownership boundaries:

| Source | Current responsibility / implication for this work |
| --- | --- |
| [`js/shared/workspaceToolbar.js`](../js/shared/workspaceToolbar.js) | Builds the common four ribbon tabs from per-component toolbar definitions. Normalizes File to General; merges Undo/Redo and Match Styles into General; Data definitions include the transform catalog and conditional groups. `createButtonsSection` also mounts Replicates, X-value format, grouped reduction, and transform panels. Keep those semantics and eligibility gates intact. |
| [`js/shared/axisControls.js`](../js/shared/axisControls.js) | Builds one live Axis panel with all tick, geometry, style and number-format fields; dynamically hides fields by axis/component capability. Additional ticks/lines and broken-axis configuration already have their own dialogs. The proposed subgroups are presentation-only divisions of these existing fields. |
| [`js/shared/toolbarOverflow.js`](../js/shared/toolbarOverflow.js) | Owns one horizontal viewport/track per toolbar section and provides `positionPopup`/`clearPopup` to float existing popup nodes past clipping. Reuse it; do not clone controls or create another overflow/popup subsystem. |
| [`js/shared/symbolToolbar.js`](../js/shared/symbolToolbar.js) and [`js/shared/additionalLineControls.js`](../js/shared/additionalLineControls.js) | Build mark and line-style controls, including per-scope fields, color chips, numeric drag/wheel, and transparency. Preserve each control's own scope and transaction. |
| [`js/shared/fontControls.js`](../js/shared/fontControls.js) and [`js/shared/graphPresentationToolbar.js`](../js/shared/graphPresentationToolbar.js) | Own text styling plus Title and Legend presentation panels. Legend frame controls are moved into the Legend panel; they must not be duplicated or re-owned by a new disclosure. |
| [`js/shared/gridControls.js`](../js/shared/gridControls.js) | Builds the compact Grid panel (Thickness, Style/color, Pattern, Transparency). Keep directly visible as the deliberate counterexample to unnecessary folding. |
| [`js/shared/significanceControls.js`](../js/shared/significanceControls.js), [`js/shared/dendrogramControls.js`](../js/shared/dendrogramControls.js), and [`js/components/heatmap.js`](../js/components/heatmap.js) | Own conditional Significance, Dendrogram, and Heatmap-color panels. Inventory their actual widths and availability; do not show empty or irrelevant groups. |
| [`index.html`](../index.html) | Declares each component's toolbar root and a few outer replicate controls. Prefer generated shared controls; edit markup only if S0 proves a specific semantic or accessibility need. |
| [`css/style.css`](../css/style.css) | Toolbar content has a fixed-height ribbon body and shared panel/overflow styling. Add only the presentation rules needed for group triggers and floating bodies; do not use component-specific positioning patches. |

#### Implementation ownership and prohibited approaches

The shared fit owner chooses which existing containers are direct; each
provider retains field meaning and edit behavior. If implementation requires
crossing one of these boundaries, stop and update S0 before coding.

| File / owner | Allowed change for this roadmap | Prohibited change |
| --- | --- | --- |
| [`js/shared/workspaceToolbar.js`](../js/shared/workspaceToolbar.js) | Own transient fit decisions, stable group IDs/order, trigger projection, whole-row measurements, Data Transform grouping, and registration of existing provider containers. Close/reset the open group on owner or ribbon-section change. | No cloned controls, parallel durable settings model, guessed active owner, field-visibility-as-capability, changed transform eligibility/operation semantics, or persistent group state. Preserve replacement-by-default and intentional complete panel sets. |
| [`js/shared/toolbarOverflow.js`](../js/shared/toolbarOverflow.js) | Reuse `measureNaturalOverflow` for fit and `positionPopup` / `clearPopup` for placement. Permit a minimal shared measurement entry point if required. Otherwise change it only for measured placement or focus-reveal defects; record the exact failing consumer first. | No second rail, competing observer, duplicate overflow arrows, portal/reparenting that breaks owner ancestry, or broad rewrite of existing scroll behavior. |
| [`js/shared/axisControls.js`](../js/shared/axisControls.js) | Mark/register existing field containers in `Major ticks`, `Minor ticks`, and `Size & style`; preserve capability projection and direct Additional ticks/lines and Break axis launchers. | No new axis settings, altered scale/tick calculations, modified validation/undo adapters, nested duplicate dialogs, or hiding a capability because its group is closed. |
| [`js/shared/fontControls.js`](../js/shared/fontControls.js) | Register existing Scope, family, size, character-format, color and alignment fields for shared fit; retain the singleton panel and existing active-target rules. | No second FontControls instance, scope registry, copied font list, cloned control, or Legend-frame ownership change. |
| [`js/shared/graphPresentationToolbar.js`](../js/shared/graphPresentationToolbar.js) | Register the existing Title position pairs and Legend layout fields; group the already moved frame nodes by their current identity. | No duplicate Entries/labels/typography editor, changed title/legend model, lost membership/text/font callback, or altered plot geometry. |
| [`js/shared/symbolToolbar.js`](../js/shared/symbolToolbar.js), [`js/shared/additionalLineControls.js`](../js/shared/additionalLineControls.js) | Expose stable field-container membership for current Symbol and plotted Line/Trace providers; keep each Scope and existing field transaction intact. | No merged scopes, new style state, repaint-on-open, replaced color/shape/pattern picker, or moving reference/Additional lines into plotted Trace. |
| [`js/shared/gridControls.js`](../js/shared/gridControls.js), [`js/shared/significanceControls.js`](../js/shared/significanceControls.js), [`js/shared/dendrogramControls.js`](../js/shared/dendrogramControls.js) | Keep the exact existing direct fields or register the named conditional group only when measured fit requires it. | No permanent disclosure for a fitting body, synthesized empty group, new calculation/control, or altered result semantics. |
| [`js/components/heatmap.js`](../js/components/heatmap.js), [`js/shared/colorSchemes.js`](../js/shared/colorSchemes.js) | Reflow existing Heatmap quantitative fields by live applicability and preserve the Heatmap owner transaction. | No duplicate Graph-side preset palette, changed color scale/range defaults, hidden invalid-state feedback, or change to color calculation. |
| Existing component panel producers, including [`js/components/line.js`](../js/components/line.js), [`js/components/scatter.js`](../js/components/scatter.js) and [`js/components/pie.js`](../js/components/pie.js) | Register actual appended companions (layering, overlay, uncertainty, outer border, stack geometry); report owner, append order and exact fields. Touch only providers present on the selected route. | No speculative feature, orphan markup, guessed provider based on component name, altered statistics, or changing append/replace order to make a local width pass. |
| [`css/style.css`](../css/style.css) | Add shared trigger/tray layout using existing theme, focus, density and sizing tokens; add only responsive rows/columns in the dimension spec below. | No component-specific offsets, fixed widths that clip localized text, unrelated global toolbar restyle, or `display:none` as a substitute for provider capability state. |
| [`index.html`](../index.html) | No change unless S0 proves a specific semantic/accessibility need that cannot be met through generated toolbar/providers. | No duplicated toolbar markup or parallel controls. Never edit generated `desktop/app/`. |
| `__tests__/`, `e2e/`, `test-support/scenarioCatalog.js` | Extend existing owner, overflow and transition witnesses; add focused disclosure/visual-fit cases with explicit scenario mappings. | No synthetic-only proof of visible layout, forced hidden-control clicks, weakened equality, test-only production switch, or helper that silently auto-opens a group. |

The default component definitions cover Venn, Box, Scatter, PCA, Line,
Heatmap, Surface, ROC, Survival, Histogram and Pie. Their common General and
Help tabs do not need redesign. Data differs by component:

| Components | Existing Data content to preserve |
| --- | --- |
| Box, Scatter, PCA, Line | Transformations and replicate mode |
| Scatter, Line | Transform target X/Y and optional X-column number/duration format |
| Box, Heatmap | Existing grouped-reduction panel; Box creates a linked Heatmap, Heatmap edits an eligible linked reduction recipe |
| Heatmap, Histogram, Surface | Transformations, without the Box/Scatter/PCA/Line replicate control |
| Venn, ROC, Survival, Pie | Example-data action rather than the shared transformation strip |

The exact toolbar registration and menu normalization are in
[`workspaceToolbar.js`](../js/shared/workspaceToolbar.js). Component Format
panels are context-sensitive: the `font-toolbar-host` is a projection for the
active owner, and `mountPanels` replaces by default. Some call sites
intentionally append/supply complete ordered panel sets (for example
Symbol + Trace). See [ARCHITECTURE.md § Shared graph presentation controls](../ARCHITECTURE.md)
and [ARCHITECTURE.md § Workspace toolbar overflow](../ARCHITECTURE.md).

The shared Format rows use CSS grid with `grid-auto-flow: column`,
`grid-auto-columns: max-content` and `width: max-content`; narrow viewports
currently rely on the toolbar's horizontal overflow rather than reflowing a
dense panel into semantic rows. This explains why several additional bodies
need explicit review, but field count alone is not the final grouping
criterion. The audit below separates clear grouping candidates from controls
that should remain direct or be grouped only if mounted measurement confirms
the need.

### Mounted design audit · 28 December · S0 partial

The limiting dimension is the **whole active row**. A 633 px Font panel and a
498 px Title panel both fit individually at 1024. Together they hide the third
title. A Line click adds Series layering alongside Symbol and Line. A policy
that checks each provider separately will miss both failures. The same
problem occurs when a previously hidden field appears after a selection.

Local evidence in `artifacts/toolbar-body-grouping-2026-12-28/audit/`.
Chromium 148.0.7778.96, Windows, CSS pixels, fresh page per component, local
vendor overrides, HEAD 83b48ccd with pre-existing edits. Open from Welcome,
visit General, Help and Data, load example, revisit Data and enter Format.
All eleven completed those visits at 1365×768. General and Help did not
overflow there. Blank Format before a graph selection says nothing about
the width of a contextual selection. Click a visible axis, title or legend
text, or a point along the second Line path. Read the active overflow viewport
(clientWidth, scrollWidth) and visible panel widths after fonts and layout.
A fitting scrollWidth includes unused space. Only overflowing rows below
report scrollWidth as content width. Filenames identify reviewed crops.

| Interaction | Finding | Design consequence |
| --- | --- | --- |
| Line Data → Number → Duration | 1,691 → 1,897 against 1,329. X fields grow 108 → 314. See lineLoaded.png, lineduration.png and linedata320.png | Fold the 1,022 px catalogue first. At 320 even X settings alone exceed the rail. |
| Box Data → Grouped | 1,512 → 2,052 against 1,329. Replicates grows 164 → 247 and the recipe adds 456. See boxgrouped.png | Keep n with Grouped. The linked recipe needs a second independent compact state. |
| Scatter Data, PCA, Heatmap, Surface, Histogram | Scatter 1,620 against 1,329. The latter four fit at 1365 with the same 1,022 px catalogue | Same Transform entry across seven owners. A different location per graph costs more search than the single extra click. |
| Scatter and Line X axis | 1,898 against 1,329. See scatteraxis.png and lineaxis600.png | Minor settings and the axis identity disappear to the right. Put identity first. |
| Other example X panels | Box 906, PCA 842, ROC 943, Survival 1,154, Histogram 1,071 panel px. Box reaches 922 against 564 at 600. See boxaxis1365.png | Leave short variants direct when they fit. Disabled interval on categorical X should never drive a default popup. |
| Line Format → plotted curve | 1,555 against 1,329. Symbol 955 + Line 429 + Series layering 135 plus gaps. See lineFormat.png and linetrace1365.png | Fold auxiliary marker settings before hiding either scope. A standalone Histogram Trace is only 599 (histsymbol.png). |
| Box, Scatter and Line title | 1,157 against 988 at 1024. Pie has just 170 px of Title alongside Font. See boxtitle1024.png | Fold position pairs together before reducing typography. |
| Line legend text, Pie legend text | Line 1,930 against 1,329 and even 1,884 at 1920. Pie 1,698 against 1,329 without Entries in this state. See linelegend1365.png, linelegend320.png and pielegend1365.png | Group layout, preserve the available dialog action. Surface scale text gave Font alone (surfacelegend.png). |
| Heatmap scale bar → Values → seven stops → Centered | Correlation panel 637, Values 1,224, seven stops 1,225. Centered 1,353 and track 1,369 against 1,329. See heatmapcorr.png, heatmapvalues.png and heatmapcentered1365.png | Scale mode, more than stop count, creates pressure. Keep the default simple and allow this transition without losing focus. |
| General, Help and Pie Format | See lineGeneral.png, vennHelp.png and pieFormat.png. Outer border alone 224 | Keep direct at this width. |

Raw measurements in log, extra.log, trace.log, group.log and colors.log.
Two generic target clicks timed out and the first Grouped locator
matched an invisible duplicate across modes. The curve hit and visible
Grouped button above are separate successful interactions. No point-click
coverage inferred. Earlier 1,927 / 633 / 657 probes retain their own context.
These are planning samples, not the complete S0 matrix or a usability study.
The supplied browser images include surrounding browser and OS chrome.
Also test a **1365×548 content area** to expose the short-height constraint.

### What belongs on the ribbon

Only the four workspace sections change here. The document name, Autosave,
status and section tabs stay above them. The graph controls header in
`componentLayout.js` (settings, zoom, Fit, 100%), Download/Copy, pane
collapse/expand, table/Raw actions, Notes tools and workspace tabs remain
at their point of use. Moving these would separate commands from the pane
they affect. Include them in collision, outside-click and keyboard checks.
Graph and Statistics remain separate. In particular the Graph fieldset
owns uncertainty **display, metric and confidence**. The Format host really
does receive uncertainty **appearance**, overlays and Series layering.

| Workspace | Data beyond Load example data | Format routes to inspect with ordinary examples and applicable modes |
| --- | --- | --- |
| Venn | None | Venn set vs UpSet trace, text and applicable UpSet axes. Keep intersection styling distinct from XY connections. |
| Box | Input, replicates and n, grouped reduction, Transform. Summary layout when admitted | Categorical X vs numeric Y, Grid, points with distribution outline, violin alone, zero/reference line, significance, text/title/legend. Switch point mode off and back. |
| Scatter | Input, replicates, X values, XY Transform. Summary Transform X when admitted | Numeric/log axes, Grid, Symbol and connected trace, additional line, error bars, fit/interval, text/title/legend. Check volcano, MA, density and 3D exclusions. |
| PCA | Replicates and Transform | Axis, Grid, points and label scopes. Check PCA/MDS/t-SNE/UMAP and 3D without assuming XY uncertainty. |
| Line | As Scatter plus 3D replicate choice where offered | Line/Area, Symbol, independent Line, area paint, layering, bars/band, curve/interval, references, axes/Grid, text/title/legend. Include grouped and summary. |
| Heatmap | Transform and eligible linked recipe | Values/correlation, color bar vs scale text, row/column labels, each dendrogram and combined hosts. |
| Surface | Transform | Surface/points, grid, text including scale. Do not invent Cartesian ticks or Legend layout for scale text. |
| ROC | None | Axis, Grid, curves/reference lines via actual provider, labels/title/legend. Compare precision–recall. |
| Survival | None | Time and probability axes, Grid, curve/reference style, censor/label contexts and title/legend as available. |
| Histogram | Transform | Bins as Trace, density/cumulative, axes/Grid, reference lines and text/title/legend. Fill pattern is meaningful on bins. |
| Pie | None | Pie/donut vs stacked, slice/trace, outer border, stack width, applicable stacked axis, labels, title and legend with/without Entries. |

This is a route list, not a feature entitlement. Record actual target,
provider, direct children in order, active fields and omitted reason for each
route. No unsupported control may be added to satisfy the matrix. Empty
Format remains empty under the existing contract. For a populated graph
with no target, test a short noninteractive hint such as “Select a graph
element to format it” only as a separately reviewed copy change. Never pick
a target implicitly or restore another tab's last panel.

### Design rules and closed states

Use the Office example's **single labeled button opening a small tray
underneath**. Keep the existing ribbon height and typography. People should
recognize the object, see the current setting and know where the next click
leads. No icon guessing, whole-ribbon drawer, cascading categories, hover
opening, split action on the chevron or universal “Advanced” bucket.

1. Keep the **target** and actions that execute immediately in sight where
   possible. Fold related adjustments together. One task gets one trigger
   and one open surface. The label is stable. A quieter second line can show
   actual state (including units), never a second interactive control.
2. **Always group the operation catalogue**. Otherwise start direct when
   the complete set fits. In pressured sets apply the ordered substitutions
   below until it fits. A compact group replaces its own controls in the same
   slot. Preserve relative order of unaffected groups and owner panels.
   One-off short panels gain nothing from a permanent extra click.
3. **Measure the host, not the window**. Use the full overflow shell for
   the fit budget, with actual gaps, padding, font,
   localized names and visible companions. Compare against intrinsic widths
   of each allowed arrangement. Measure live nodes in a bounded layout pass
   before paint, never clones or the width of already collapsed content.
   Use the same budget for folding and restoring, independent of arrow visibility,
   to prevent oscillation. Re-evaluate on panel insert/remove, capabilities,
   font/zoom, language and host resize. Coalesce layout reads and writes.
   No continuous observer loop, data scan or chart draw.
4. Reserve space for changing values (Auto, Mixed, negative numbers, units,
   selected count). A value edit must not move its own hit target. Freeze
   layout while a field, popup, drag or composition is active. Constrain the
   open tray immediately on resize. If its anchor becomes unreachable, finish
   the existing interaction per provider, close and restore logical focus.
   Refit after completion. Never move a focused input into hidden content.
5. Keep each disclosure intact, with its icon and full label.
   Last resort is the existing focus-following rail for intact groups,
   especially General and direct Grid. No second horizontal rail in a tray.
   Show edge arrows only for real overflow. Reveal a whole trigger before
   opening. Never require precision scrolling to reach the next field.

#### Deterministic width budget and collapse order

This is the single fit policy for every route in the matrix.

1. Use the existing `toolbarOverflow.measureNaturalOverflow` decision.
   W is the full shell clientWidth and C is the track scrollWidth in CSS
   pixels. Preserve its rectangle fallback for zero readings and its paired
   viewport fallback when those dimensions are unavailable. Defer hidden
   hosts until projected. Fit means `C - W <= 1` (EDGE_EPSILON). Arrow
   buttons consume viewport space only. Never deduct them from W. The audit
   pairs above describe historical viewport measurements, not fit budgets.
2. Always replace the ten-operation transform strip with one `Transform ▾`
   trigger. For every other candidate, start with the actual direct controls
   and apply the first eligible reduction in the ordered table below. Remeasure
   the **whole active row**, including every companion and the newly sized
   trigger; repeat until it fits or all permitted reductions are exhausted.
   Never estimate savings by summing field counts or per-provider widths.
3. When widening, undo the final compact arrangement first, then trial
   reductions in reverse order. Stop at the first failed restoration, keeping
   the last fitting arrangement. Test each candidate once per pass against
   the same shell budget. Let the existing directional update handle scroll
   position and arrow visibility after selection. Never refit in response
   solely to a viewport change caused by an arrow. No retry or second
   threshold. On a new route or capability change restart from step 2.
4. If all allowed reductions still overflow, place only intact remaining
   groups on the existing focus-following rail in their original order.
   Never split a control, detach a scope from its field, horizontally scroll
   an expanded tray, or silently drop an action.

| Route | Fixed reduction order, first → last | Must remain direct / never fold into another task |
| --- | --- | --- |
| General / Help | Direct at all widths; use existing rail for intact commands only when the host itself cannot fit them. | Open, Save, Save As, supported Import, Undo/Redo, Match Styles, Graph/Statistics visibility, Help & About, Load example data. Never merge actions by similarity. |
| Data, all transform owners | Transform catalogue (always) → Box grouped-recipe selects as one `Grouped reduction ▾` if the complete row still overflows → XY `X values ▾` if still overflows → Input/Replicates into separate labeled rows under `Input ▾` only at narrow widths. `Input ▾` replaces the two selectors; it does not duplicate them. | Example action and Transform X. Keep Grouped reduction distinct from transform Output/Multiple. Keep Create Heatmap beside its recipe until the whole row requires the same tray. |
| Axis | `Minor ticks ▾` → `Size & style ▾` → `Major ticks ▾`. Test each replacement against the complete Axis row using the shell budget. | X/Y identity, supported Additional ticks/lines and Break axis launchers. Never make opening Minor ticks turn them on. |
| Text plus Title | `Title position ▾` first → `Text style ▾` (character toggles and supported alignment) → terminal `Text ▾` (all Font fields except Scope). At terminal pressure, Text replaces the Text style trigger and flattens its controls; never show both or nest one disclosure in the other. Omit unavailable groups. | Font Scope; keep family, size and color direct until the ordered reductions require them. Do not make a Scale target open Legend layout. |
| Legend | If the full row overflows, replace its non-Scope layout fields in order: `Spacing ▾` → `Samples ▾` → `Frame ▾`; retry after each. The existing Entries action remains a direct button. At further pressure apply the Text/Title reductions above. | Scope and Entries, labels & typography action. Preserve separate font/Legend owners and frame node identity. |
| Heatmap Color/Scale | `Scale & range ▾` → `Palette ▾` → move Missing values into Scale & range (Values) or Palette (correlation). Skip unavailable steps. | Legend height stays direct, including on the rail. Graph preset remains outside Format. Never hide an invalid draft or change scale mode. |
| Symbol / plotted Line or Trace | Last-appended companion first (TBG-C) → Symbol `Outline & opacity ▾` → optional fixed marker-dimension field if still needed → terminal complete `Symbol ▾` → complete plotted `Line ▾` / provider-named `Trace ▾`. Terminal Symbol replaces any Outline trigger and flattens its fields; never nest disclosures. Keep each group independent. | Both available Scope selectors, Connect points when offered, and the clicked target's identity for as long as remaining width permits. Never merge scopes. |
| Appended companions | Last appended eligible panel first, then preceding appended panels in reverse mount order; leave the clicked target direct longest. If a standalone companion itself overflows, fold its named fields in the order in TBG-C. | The target field/Scope, actual provider identity, and any launcher with an existing dialog/draft. |
| Grid, Title alone, Additional line alone, Dendrogram, compact Significance | No reduction unless the complete mounted row exceeds `W` by more than 1 px. Use the explicitly listed provider group only where TBG-C defines one. | Keep direct whenever the actual complete row fits; do not add a click for uniformity. |

#### Dimensioned closed and expanded layouts

All dimensions below are CSS pixels. These are implementation targets, not
claims about the present controls. Keep the existing ribbon and field heights;
measure each retained field's real minimum width after font load and locale
projection.

| Element | Required geometry |
| --- | --- |
| Disclosure trigger | Use a 47 px button at least 64 px wide. Center its icon and label. Put the 7 × 4 px arrow beneath one line or to the right of two lines. |
| Tray | Keep 8 px viewport margins and 12 px inner padding. Cap Transform at 560 px, Major ticks and Scale & range at 640 px, Minor ticks at 432 px and ordinary trays at 360 px. |
| Tray columns | Use one or two columns as space permits. Transform uses a 3 to 2 split for its operation families above 550 px viewport width. Target, output, selection and the custom editor span the row. |
| Tray position / height | Align its start to the trigger's start, clamped to 8 px viewport margins. Place the top at trigger bottom + 1 px. Max height is the visible area between that top and the lesser of the workspace-tab boundary or visual viewport/keyboard boundary, minus 8 px bottom clearance. Scroll vertically only; focused fields scroll into view. |
| Closed ribbon | Preserve the 70 px body and one row of intact triggers. Use the existing overflow rail when needed. Keep the primary target visible on entry. |

Dimensioned text wireframes (labels are literal existing labels except the
named disclosure triggers; `[…]` is one existing field/control, not a new
widget):

```text
AXIS · CLOSED, fine pointer example, 47 px triggers
[Y axis] [Major ticks ▾ · 25] [Minor ticks ▾ · Off]
[Size & style ▾ · 170 px] [Additional ticks/lines] [Break axis]

AXIS · OPEN, Major ticks 640 px maximum, others 360 px / one or two columns by the 440 px rule
Major ticks
[Tick interval] [Tick origin]
[Auto alignment] [Label angle] [Number format]
[Tick length] [Reference]

MINOR TICKS · OPEN
[Enable] [Count/subdivision] [Automatic/between-ticks] [Extent]
[Length (%)] [Stroke/style]

SIZE & STYLE · OPEN
[Length] [Unit] [Preserve ratio]
[Dataset spacing, if supported] [Axis stroke/color]

DATA · CLOSED, transform catalogue always folded
[Example] [Input data] [Replicates] [X values] [Transform ▾]

INPUT · OPEN, narrow mode only
[Input data: Raw / Summary]
[Replicates: Single / Grouped / 3D] [n]
[existing summary setup action and its sample-size/uncertainty choices]
[X values: Number / Duration] [Unit] [Display]

GROUPED REDUCTION · OPEN, eligible Box/linked Heatmap only
[Statistic] [Row labels] [Column labels]
[Create Heatmap, Box only; remains adjacent/direct while it fits]

TRANSFORM · OPEN, 560 px maximum
[Apply to] [Output] [Multiple]
[Normalize: CPM] [Normalize rows (z)]
[Normalize cols (z)] [Log2+1]
[Log10] [Center: row/column × mean/median]
[Custom editor spans both columns]
[selected count] [Apply selected] [Clear]

TEXT / TITLE · CLOSED
[Scope] [Family] [Size] [Color] [Text style ▾]
[Title position ▾ · Graph: Automatic] [X title position] [Y title position]
At further pressure replace the Font fields other than Scope with [Text ▾];
remove Text style ▾ and expose its controls flat inside Text.

TITLE POSITION · OPEN
[Graph title: mode] [Distance/reference]
[X title: mode] [Distance/reference]
[Y title: mode] [Distance/reference]

TEXT STYLE · OPEN
[Bold] [Italic] [Underline] [Subscript] [Superscript]
[Supported alignment]

TEXT · OPEN
[Family] [Size] [Color] [Bold] [Italic] [Underline]
[Subscript] [Superscript] [Supported alignment]
At this pressure level, this replaces all Font fields except Scope;
flatten Text style fields here (never nest Text style ▾).

LINE CURVE · CLOSED, scopes stay distinct
[Symbol Scope] [Fill/shape + size] [Outline & opacity ▾] [Connect points]
[Line Scope] [Style] [Transparency] [Layers ▾ · By mark type]

OUTLINE & OPACITY · OPEN
[Border paint] [Border width]
[Fill transparency] [Outline transparency]

SYMBOL · OPEN
[Symbol Scope] [Fill/shape] [Size] [Size policy]
[Fill pattern] [Border paint/width] [Fill/outline transparency]
Connect points remains at its existing provider and slot.

LINE · OPEN
[Line Scope] [Style] [Width] [Pattern] [Transparency]

TRACE · OPEN, only for a Trace provider
[Trace Scope] [Existing fill/paint fields] [Pattern] [Transparency]

LEGEND · CLOSED, fine pointer example, 47 px triggers
[Scope] [Font] [Size] [B I U sub super] [Color] [Alignment]
[Legend entries, labels & typography] [Spacing ▾] [Samples ▾] [Frame ▾]

SPACING / SAMPLES / FRAME · OPEN one group at a time
Spacing: [Row mode] [Row gap] [Minimum pitch] [Wrap width] [Line spacing]
Samples: [Sample width] [Match marker sizes] [Text gap]
Frame: [Border width] [Color] [Pattern] [Transparency]

HEATMAP VALUES · CLOSED
[Negative] [Neutral] [Positive] [Color stops]
[Scale & range ▾ · Centered] [Missing values] [Legend height]

HEATMAP SCALE & RANGE · OPEN, 640 px maximum
[Scale] [Min] [Center] [Max]
[Interpolation] [Outside-range behavior] [Missing values if moved in Values]

HEATMAP PALETTE · OPEN, 360 px maximum
[Stop count] [Stop index] [Selected stop color]
[Negative / Neutral / Positive chips, where that palette mode applies]
[Missing values if moved in correlation]
Legend height stays on the ribbon in both modes.

GRID · DIRECT COUNTEREXAMPLE
[Thickness] [Style/color] [Pattern] [Transparency]

CONDITIONAL COMPANIONS · OPEN ONLY WHEN LIVE AND FIT REQUIRES
Area fill: [Scope] [Show] [Color] [Transparency]
Uncertainty style: [Scope] Bars [Color] [Thickness] [Transparency]
                  Band [Color] [Transparency] (only where offered)
Overlay: [Scope] Curve range [Mode] [From X] [To X] [Apply range]
         Overlay style: [Curve stroke/pattern/transparency]
         or [Interval fill visibility/color/transparency]
         [Boundary mode] [Stroke/pattern/transparency] [Match fill]
Pie border: [Show] [Color] [Width]     Stack: [Stack width (%)]
Significance: [Style] [Whiskers] [Whisker style]
              Label format [Label] [Scientific] [Decimals]
Dendrogram: [Scope] [Thickness mode] [Thickness] [Color]
```

Wireframe lines specify reading order, not physical ribbon rows. Inside
open trays at 320 px the same order becomes a
single-column tray; do not abbreviate field labels, move fields to a second
horizontal scroller, or duplicate target/output controls to make the drawing
fit. The measured configuration matrix below determines which closed controls
are replaced at each viewport.

Illustrative compact rows, in reading order. Brackets mean existing direct
controls or actions, ▾ indicates disclosure, and text after · is read-only
state. Examples show hierarchy rather than fixed pixel allocations.

| Context | First view under pressure | One further reduction |
| --- | --- | --- |
| Line Data | [Example] [Raw / Summary] [Single / Grouped / 3D] [Number] Transform ▾ | [Example] Input ▾ · Raw / Single, X values ▾ · Number, Transform ▾ |
| Numeric Y | **Y axis** · Major ticks ▾ · 25, Minor ticks ▾ · Off, Size & style ▾ · 170 px, [Additional ticks/lines] [Break axis] | Apply the closed ribbon stacking rule, then the intact rail. |
| Line curve | Symbol [Scope] [Fill / shape] Outline & opacity ▾ [Connect points] ‖ Line [Scope] [Style] [Transparency] ‖ [Composition] | Symbol ▾ · Median…, Line ▾ · Median…, Layers ▾ · By mark type |
| Legend | [Scope] [Font] [Size] [B I U sub super] [Color] [Alignment] ‖ [Entries…] Frame ▾ Samples ▾ Spacing ▾ | [Scope] Text ▾ [Entries…] Frame ▾ Samples ▾ Spacing ▾ |
| Heatmap Values | [Stop colors and count] Scale & range ▾ · Centered [Missing values] [Legend height] | Palette ▾ Scale & range ▾ [Missing values] [Legend height] |

Use existing control labels inside trays. Short captions in these examples
are design labels for new triggers. Keep existing action names, including
the full Entries action, unless a reviewed compact caption preserves the
same visible meaning and full accessible name. Never truncate two scopes to
the same ambiguous prefix. Prefer distinguishing suffixes, show full values
on focus/hover and in the opened selector. If still ambiguous, show the role
on the button and the full selected target first inside. A swatch, line
sample or tick icon may reinforce a label. Color alone never identifies state.

### Grouping decisions · first fold → further pressure → rationale

#### General, Help and Data · TBG-D

- **General** remains Open (including its existing choices), supported Import,
  Save, Save As, Undo/Redo, Match Styles and the Graph/Statistics visibility
  controls where available. Preserve history order, current pressed state and
  disabled reasons. Use the existing rail on very small screens. These are
  immediate commands with distinct effects. Hiding Save As behind Save or
  merging visibility switches would obscure the action. **Help & About**
  and **Load example data** stay direct everywhere they exist.
- **Input data** and **Replicates** remain direct while possible. Preserve
  Raw/Summary and the actual Single/Grouped/3D set, including n and its
  limits. Keep summary layout separate from raw replicates. Keep the existing
  summary setup dialog, sample size and uncertainty choices intact. Summary
  Transform X (log10(X)) stays a distinct action. A user must see which
  table shape they are about to modify.
- **X values** keeps Number/Duration, then unit and display together. Fold
  to X values ▾ with current type/unit before folding input modes. Duration
  describes how X is read, independent of which columns a transform affects.
- **Grouped reduction** stays a dedicated panel. If Transform alone fails
  to free enough room, fold the three recipe fields together under Grouped
  reduction ▾ (statistic, row labels, column labels). Keep Create Heatmap
  adjacent and direct while it fits, then last in that tray. Show statistic
  and linked destination before creation. On eligible linked Heatmap show
  Linked reduction recipe ▾ with just its three live selects. Preserve
  median/mean/geometric mean/SD/SEM/CV ratio and title/number/letter choices,
  source eligibility and immediate linked edits. No generic Output, Apply
  selected or Multiple for this path. This preserves NF-03.
- **Very narrow Data** folds the remaining mode selectors into Input ▾,
  as separate labeled rows in their original order. Lead with the active
  type and layout. Never fold an example load or Transform X into Input.
  For a summary setup dialog use the handoff contract below. Keep Transform
  reachable in the first view for any owner providing it.

**Transform ▾** keeps a stable caption. The accessible description includes
Apply to (XY only), Output and the selected count in Multiple mode. Keep
the output choice in the open menu. Opening has no
side effect. From closed, a preset costs two activations, one more than today
when visible. In return all ten operations are discoverable in one surface.


| Open tray order | Arrangement and reason |
| --- | --- |
| 1 · Destination | Apply to (X only, Y only, X and Y as offered), Output (Data view / Linked graph), Multiple. Put these **above** the operations because a single click can run immediately. Preserve current owner eligibility, including immediately after loading an example without touching Multiple. |
| 2 · Operation | Normalize — CPM, Normalize rows (z), Normalize cols (z). Log — Log2+1, Log10. Center — a two-by-two grid with row then column, mean then median. Keep full button names and align like choices for comparison. CPM and z-scores retain distinct help, including CPM orientation. Surface existing Log10 nonpositive-to-missing guidance before execution. |
| 3 · Custom | One existing Custom button and its expression editor, hint, submission and close path. Keep focus and Enter semantics. Fit the existing editor within the tray footprint, never a flyout to the right. |
| 4 · Selection | In Multiple mode expose selected state by check plus existing pressed semantics. Keep Apply selected and Clear together with count, disabled at zero. Maintain execution order and existing Custom selection semantics. Announce count changes once. Clear never applies. |

Use two family columns on wide trays, one on narrow. Keep target and output
visible before the first operation. On short screens use a compact destination
summary when scrolled if needed, with no duplicate inputs. A sticky action row
must leave room for a focused field and its error. Otherwise let it scroll in
order. Stay open while selecting, clearing or correcting a rejected expression.
On successful execution follow the existing view/owner change. Do not infer
success from a click, rerun a command on dismissal or reset selections on close.

#### Axis and Grid · TBG-A

Keep X/Y and any existing role visible at the leading edge. Leave short
panels direct. When crowded use the following task groups, in this order.
Keep the existing dialog launchers direct. Long numeric panels are the
first prototype. Avoid an opaque “Advanced marks” step to open a second dialog.

| Trigger and state | Open layout | Reason |
| --- | --- | --- |
| Minor ticks ▾ · Off or actual mode/count | Enable first, then count/subdivision, automatic or between-ticks spacing and supported extent. Appearance beneath with length (%) and stroke/style. | Off is a useful visible answer. Do not spend a row on inactive inputs. Opening never enables ticks. Keep disabled dependencies and remembered settings. |
| Size & style ▾ · length with unit | Length, unit and Preserve ratio together. Dataset spacing where supported. Axis stroke/color on a separate row. | Physical length, category spacing and line weight affect geometry or appearance independently of tick frequency. No rescaling on open. |
| Major ticks ▾ · interval or Auto | Spacing row — interval, origin, auto alignment. Labels row — angle and number format. Marks row — tick length and reference. | Origin and interval determine the sequence together. Angle and notation solve collisions while the user checks spacing. Reference defines how length is measured. |
| Existing Additional ticks/lines and Break axis buttons | Open their own editors directly. Retain categorical separators, equation/reference lines, segments and break settings under their actual owners. | These are already disclosures with drafts, validation and cancellation. Never wrap them in a second dialog or mix them with a plotted reference's style. |

Honor actual visibility in `axisControls.js`. If only a single useful direct
field remains, keep it where space permits. Never show an empty trigger.
Keep **Grid** direct (thickness/style/color, pattern and transparency).
A plotted grid line should immediately expose its paint controls.

#### Mark and line work · TBG-S

The figure click identifies the object. Preserve both the independent
**Symbol** and **Line/Trace** captions and scope selectors whenever possible.
A single “Series style” button hides the distinction between editing points
and editing the connecting path. Avoid forcing both scopes onto one dataset.

1. In a composed row first fold appended companions in reverse mount order,
   as defined by TBG-C. Then fold **Outline & opacity** before hiding either
   scope. Keep Symbol scope, Fill / shape with size, Connect points when
   offered, Line scope and Style direct. Put border paint/width and fill and
   outline transparency in two labeled rows. Place optional fixed marker
   dimensions beside marker size, never under opacity. If that field prevents
   fit, fold the complete Symbol group next. Keep fill pattern with fill.
2. With further pressure use **Symbol ▾** and **Line ▾** (or provider's
   Trace label) independently. Replace the smaller disclosure with its
   actual fields inside Symbol, never a disclosure inside a disclosure.
   First row in each is its own scope. Then shape/fill/size and size policy,
   pattern, border, transparencies, connection as offered. Line has its
   own style, width, pattern and transparency. Show current swatches and
   scope summaries when unambiguous. Keep Connect points under its existing
   provider even when Line is unavailable.
3. For Box points + distribution trace, Scatter, PCA, Histogram, Venn/UpSet
   and Pie use actual provider captions and capabilities. A filled bin or
   slice is a Trace with fill controls, not a polyline. Keep a single short
   Trace direct. Never add marker fields to a trace-only mode. Exercise
   global, individual, mixed, invisible, zero-width and disconnected states.

#### Text, Title and Legend · TBG-F / TBG-L

- **Title** beside Font folds first into **Title position ▾** when the pair
  overflows. Open one row per supported graph/X/Y title with its mode and
  dependent distance/reference controls. Keep Automatic, Dragged and Fixed
  distance states distinct. These are spatial settings. Hiding ordinary
  text edits to make room for three positioning selectors costs more clicks.
  Leave a lone graph-title pair direct when it fits.
- **Legend** keeps the existing Entries, labels & typography action where
  supplied, one activation from the ribbon. Keep Scope and Font usable
  beside it. Group **Frame** (border width/color, pattern, transparency),
  **Samples** (sample width, match marker sizes, text gap) and **Spacing**
  (row mode, row gap and minimum pitch, then wrap width and line spacing).
  Under pressure collapse Spacing, then Samples, then Frame, measuring the
  whole row after each. Spacing is first because it directly addresses long
  labels and row crowding; Frame is last because its controls are compact.
  Frame changes the container, Samples changes the key.
  Keep frame nodes owned by `mountLegendAppearance()`. Entries remains
  responsible for occurrence-level membership and text. No Entries clone,
  no new action on a context lacking it, no change to plot geometry.
- **Font** stays direct after reducing companions if it fits. Next fold
  **Text style ▾** (bold/italic/underline, subscript/superscript and supported
  alignment in separate rows). Keep family, size, color and Scope for rapid
  edits. Finally use **Text ▾** for all but Scope. Keep Scope visible, even
  on a separate band. Never create three tiny menus for a single text task.
  Preserve font search, size entry, mixed state, color picker and disabled
  alignment. Selection, Graph, Labels, Legend, Scale and Collection remain
  context-dependent. Do not make a scale label open Legend layout.

#### Heatmap · TBG-H

Keep the simple correlation editor direct where it fits. For pressured
Values first fold **Scale & range**. Present scale mode, supported Min /
Center / Max in numeric order, then interpolation and outside-range policy.
Keep missing color next to the outside-range choice when folded together.
A centered range should be adjustable without leaving the panel. Keep
**Palette** direct until further pressure, then group stop count with either
negative/neutral/positive chips or stop index and selected color. Keep
interpolation with palette when scale fields are unavailable. **Missing
values** and **Legend height** remain independent direct controls while
possible. If still crowded after the applicable range and palette steps,
move only missing color next to outside-range behavior in Values or into
Palette in correlation. Never create a separate missing-color tray.
Keep Legend height direct on the same rail. It controls geometry, not
missing data. Never move Graph's preset picker here. Test focused stop-count
edits, changed stop index, automatic/signed, linear and centered transitions,
nonzero bounds and invalid drafts. Reflow without recreating a color input.

#### Conditional siblings and appended panels · TBG-C

Count these **before** choosing fit. In compound sets fold secondary
companions first, then the main panel as above. Within companions, fold
from the last appended backwards, leaving the clicked target direct longest.
Keep stable visual and keyboard order. If a standalone group itself exceeds
the rail, use the same named tray. Single compact controls stay direct.

| Owner / live panel | Direct when it fits → compact presentation | Why and negative case |
| --- | --- | --- |
| Line, Series layering | Composition → Layers ▾ with Composition then Dataset and Position when By series | Order affects occlusion, distinct from paint. No Dataset or Position in the inapplicable mode. |
| Line, Area fill | Scope, Show, color, transparency → Area fill ▾ | Keep enable with its paint, separate from uncertainty shading. No implicit enabling. |
| Line/Scatter, Uncertainty style | Scope, bar color/thickness/transparency and applicable band color/transparency → Uncertainty style ▾ with separate Bars/Band rows | Visual appearance only. Preserve mixed/all datasets. No band in Scatter, no metric or confidence selector here. |
| Line/Scatter, Overlay | Keep scope. Fold Curve range ▾ (mode, custom From X, To X and Apply range) first. Then Overlay style ▾ with visible curve stroke/pattern/transparency or interval fill visibility/color/transparency, boundary mode and stroke/pattern/transparency, Match fill. At minimum combine in Overlay ▾ with scope first and range last. | Range has an explicit commit. A fill, perimeter or pair of curves has different controls. Never commit range on close or turn on an absent boundary. |
| Pie, Outer border and Stack geometry | Show, Color and Width form Outer border ▾ only in crowded combinations. Keep Stack width (%) direct when applicable. | Perimeter belongs to the whole, independent of slice borders. A single width setting needs no tray. |
| Additional line via shared provider | Scope, thickness, style, pattern and transparency → provider-named style tray with Scope first | Preserve actual reference/curve identity and existing summary. A plotted line is distinct from axis dialog definitions. |
| Significance | Keep Style, Whiskers and Whisker style direct first. Fold Label format ▾ with Label, Scientific and Decimals. At minimum one Significance ▾ with both rows. | Appearance and numeric reporting are different tasks. Hide unavailable modes and preserve actual results. |
| Dendrogram | Scope summary, thickness mode, thickness and color → Dendrogram ▾ only under pressure | One stroke task. Verify row vs column identity and no clustering side effects. |

### Tray geometry, focus and verification · TBG-0

- Match current light/dark tokens, field heights, type, divider and teal
  focus/selection treatment. Use a single framed surface and restrained
  shadow. Use the dimensioned geometry table above for every target, tray
  and column decision. Align labels above fields and units beside values.
  Preserve visible focus without relying on color. The whole labeled button
  toggles, including its chevron. Preserve full text at zoom and high contrast.
  Align the menu to the button start, 1 px below its bottom edge.
  Clamp at the opposite edge. The current
  helper positions fixed nodes in place and may flip automatically. Request
  bottom placement explicitly and bound height to visible space above the
  workspace tabs/virtual keyboard. On short screens use one vertical scroller.
  Test a last-row field with its picker open, browser zoom 200%, long data
  names, enlarged text, pointer drag outside, touch and keyboard only.
- Closed controls are absent from hit testing and Tab order. Use the existing
  ribbon tab behavior. Enter/Space opens a disclosure and focuses its first
  enabled control without selecting a new scope. Preserve logical forward
  and reverse order through the next and previous triggers even if the
  positioned node comes later in DOM. Leave by Tab without a trap. If all
  fields are unsupported omit the trigger. If temporarily unavailable show a
  disabled reason discoverable without hover. Keep an enabling checkbox
  reachable when its dependents are disabled.
- Model focus by logical ownership. A font list, native select, chip picker,
  expression editor or provider dialog is a child interaction. Its pointer
  events are inside. Escape resolves the deepest open surface first, returning
  to its launcher. Existing dialog launchers stay direct where specified.
  If a modal takes over, suspend the tray without hiding an ancestor of the
  live dialog. Preserve cancellation and focus return. Never commit on
  generic close. A real blur edit keeps its existing validation contract.
  Outside clicks reach the intended control exactly once. Never steal focus
  back from a new tab or graph target.
- For a graph click reveal the matching panel and bring its target into view.
  When the precise clicked target has folded, open its group directly, e.g.
  major tick stroke → Major ticks, curve → Line. A generic axis click opens
  Major ticks only if collapsed and editable. Otherwise show the compact
  choices without guessing. No auto-open on section restore, resize or file
  reopen. The activating event must not immediately dismiss its own tray.
- Keep provider panels as direct host children. Several editors insert
  nodes **after** mounting and query `:scope >`. Register field containers
  inside providers, then fit the final set, including late append, replacement
  and removal. Preserve `closest` delegation, singleton frame moves, toolbar
  access keys, outside-click ordering and existing picker cleanup. Never use
  group visibility as capability input. Do not clear the host to close a tray.
  Verify hit testing through ancestor overflow, stacking and transformed
  ancestors before changing shared placement for other consumers.

**Design exit tests** — Compare the same ordinary tasks before/after, starting
from the same selection and scroll position. Record clicks, rail scrolls,
focus sequence, wrong-target attempts, screenshots and unchanged plot bounds.
These are acceptance targets, not observed improvements.

| Task | Required result |
| --- | --- |
| 1365 and 1024, each measured overflow above plus grouped Box, Duration, centered Heatmap and full appended Line set | No horizontal ribbon scrolling for the affected sets. At 1920 retain direct short controls. Test one pixel either side of every measured switch, including reverse resize. No jumping or repeated layout passes. |
| Edit major interval then minor appearance, change symbol outline then line style, edit legend wrap then row gap | At most one disclosure per task from the ribbon, one click to switch groups, no reopening between related adjustments. Scopes and axis stay identifiable. |
| Load example → Linked graph → Multiple → two operations → Clear or Apply, then switch owner | Eligibility correct on first open. No unintended result, wrong target, double submission or inherited draft. Repeat with unsupported output and summary Transform X. |
| 600, 320, short-height and zoom cases | Primary task visible without horizontal hunting. Every remaining trigger reachable by keyboard and pointer, no clipped control inside a tray. Record residual rail use by group. |
| Switch A → B → A mid-picker, mid-wheel or during resize, replace context in A, then cold reopen | No stale focus, open tray, listener, delayed write or history entry on B. Restore exact values and rendered result. |
| Find Break axis, Entries, Fit and Grid, select a font and edit a long legend label | Existing dialog or direct control takes no extra disclosure. Review with a user unfamiliar with the layout if available. Record observed confusion separately from inferred priorities. |


### Interaction and owner contract

- A body trigger is a real button with a visible short label, optional
  supplementary icon/chevron, stable `aria-controls`, and truthful
  `aria-expanded`. The expanded content is a named group/region of controls,
  **not** a `role=menu` and not a modal dialog.
- Only one body disclosure is open per toolbar/owner. Same-trigger activation
  toggles it; a different trigger replaces it. Escape closes and restores focus;
  outside click, switching General/Data/Format/Help, changing owner tab, or
  disposing the owner closes it. Tab/Shift+Tab continue through real controls;
  do not trap focus or consume arrow keys needed by fields.
- The body opens visually below the ribbon, anchored to its trigger, without
  reflowing or resizing the graph/table workspace. It must remain within the
  viewport at narrow/short sizes and may scroll vertically. Use existing
  floating-overlay/overflow positioning.
- Expanded bodies reflow semantically grouped controls into readable rows or
  columns; do not recreate the clipped one-row strip inside a popup. At narrow
  widths, prefer vertical scrolling to an inaccessible horizontal control
  run. Keep each actual control within the current owner boundary when using
  floating placement; if the existing helper reparents a panel, explicitly
  preserve and test owner resolution rather than relying on inherited DOM
  ancestry.
- Move/reveal the **same controls**; never clone them, synthesize replacement
  inputs, or leave stale listeners attached. A disclosure open/close is
  presentation-only and must not mark the graph dirty, add history, mutate
  payloads, clear callbacks, or alter the active axis/series scope.
- Current owner session remains authoritative. Opening a group resolves the
  visible owner's controls; a stale/inactive control cannot update the newly
  active tab. The open-group identity is transient UI state, not `.graph`
  payload/runtime state. Reopen starts with a safe closed disclosure while all
  actual control values are restored exactly.
- Preserve contextual Grid, axis, mark, text and line selection. Apply the
  target-specific focus and opening rules above. Do not select an arbitrary
  series, axis or group simply because it comes first.
- Preserve `workspaceToolbar.mountPanels` replacement by default and explicit
  complete ordered panel sets for intentional combined displays. Do not make
  “one open group” accidentally hide one half of a required Symbol + Trace
  panel set.

#### Deterministic event, focus and dismissal outcomes

| Event / edge case | Required result |
| --- | --- |
| Pointer click on a closed trigger | Activate the full button once, reveal/reveal-scroll the whole trigger first if it was in the rail, open its group, and focus the first enabled field in provider reading order. Do not let the opening pointer event count as an outside click. |
| Click the open trigger again / click a different trigger | Same trigger closes. Different trigger replaces the open group after the current field's normal blur/validation path; do not commit a draft merely to switch groups. If the provider rejects blur/dismissal, retain the current group, expose its existing error and keep the invalid field visible. |
| Enter / Space on a closed trigger | Same as pointer opening, without page scroll or a second activation. On an open trigger, close and return focus to that trigger. Native select, slider, text-input, and picker keys remain with those controls; do not consume their arrows, Space or Enter. |
| Escape inside color picker, font list, native picker, custom editor or existing dialog | First Escape is handled by the deepest active child and returns to that child's launcher; parent disclosure remains open. Next Escape closes the disclosure and returns focus to its trigger. Do not synthesize cancel/commit; invoke only the child provider's existing path. |
| Escape in a field with an invalid/uncommitted draft | Follow the field's existing explicit cancel/validation behavior. If no such behavior exists, do not erase or commit the draft; keep the group open and the field visible. |
| Outside pointerdown | Treat registered child popup roots as inside using the event's composed path. For a true outside target, run the focused field's existing blur path once, then close only if it permits dismissal. Dispatch the outside target's pointer/click exactly once. Leave focus on that target; do not restore focus to the old trigger. |
| Tab / Shift+Tab | Continue through real focusable controls in provider reading order, then next/previous logical ribbon control regardless of popup placement. No focus trap, hidden-control tab stop, duplicate tab stop, or focus jump to document start/end. |
| Switch ribbon section or owner tab | Close after the current provider interaction resolves; do not write to the newly active owner. Preserve focus on the newly selected section/tab target. Reopening its toolbar starts closed. Do not restore focus to an old owner's trigger. |
| Contextual graph click changes target | Resolve the target in the active owner, close/replace the previous group, reveal the matching field, and open the target's group only under the explicit target rules above. Do not reuse a previous tab's group ID or select a scope by index. |
| Resize, zoom, font load, localization or capability update | Recompute only after the current field interaction/composition/pointer drag settles. Keep an anchored tray open if fully placeable; clamp its position and height. If the anchor disappears, follow provider blur/dismissal; never hide a focused/invalid field or silently discard its draft. |
| Wheel/drag/pointer leaves tray | Keep the group open until the existing drag/pointer completion path fires. Do not reflow a control under an active pointer, synthesize a click, or create history on disclosure close. |
| IME composition | Freeze group/row changes until `compositionend`; do not handle composition Enter/Escape as disclosure activation. Apply queued fit after composition only. |
| Scrolling a long tray / opening a native picker | Scroll only the tray vertically and keep the focused control visible. Picker interaction is a child; closing it returns to the same field, not the group trigger. |
| Anchor removed, panel replaced, owner disposed or app/tab closes | Close and remove only the transient trigger/tray/listeners for that owner. Use provider's existing cancellation/dispose path; never commit a draft, leave a detached popup or retain a stale owner reference. Restore focus only if the same owner remains active and a logical trigger still exists. |
| Screen reader / high contrast / 200% zoom / touch | Announce the labeled disclosure and expanded state; preserve visible focus and full accessible names. Coarse-pointer disclosure gets the specified 40 px target; at 200% zoom clamp to the visual viewport and allow vertical scroll without horizontal clipping. |

- The repository records a prior Format-hide/Legend callback sensitivity in
  [`issues.txt`](../issues.txt) (26 December review). Closing a body group must
  not use a teardown path that drops legend-entry callbacks. The existing
  example-data action contract in the same register is out of scope; preserve
  the current loader and owner transaction exactly.

## S0 · Prove the cause and choose the boundary

### Shared 3D gesture prerequisite

**TBG-3D · BLOCK** — The required one-click Grid path fails before
the toolbar receives an activation. The change belongs to the shared 3D
gesture contract, outside the permitted ribbon edits. Stop under Rule 2.

Chromium 148.0.7778.96 on Windows, 1365×768, ordinary example, enable
grid, click an exposed grid path without moving. For Scatter switch to 3D,
reload the example, then enable grid. The first 2D dataset did not expose a
3D grid target. Use actual hit tests and pointer clicks. A synthetic click
on a path skips the failure.

| Target | Client x, y | Observed pointerdown → click | Result |
| --- | --- | --- | --- |
| Box 2D | 549, 333 | Grid path → same path | Format/Grid, 336 px |
| PCA 3D | 629, 361 | Grid path → pcaSvg | General |
| Line 3D | 617, 361 | Grid path → lineSvg | General |
| Surface | 588, 346 | Grid path → surfaceSvg | General |
| Scatter 3D | 571, 313 | Grid path → scatterSvg | General |

All four use `plot3d.isInteractivePointerTarget` and
`attachRotationControls`. The former recognizes legend and editable text
but misses grid strokes. The latter takes SVG pointer capture on press,
before any movement. Each failing trace records gotpointercapture, pointerup
and click on the SVG at the original coordinates. The original grid path
is lost before `gridControls.isGridClickTarget` can recognize it.

**Required shared change** — Separate a press from an admitted rotation.
Preserve the hit target for a click. Keep rotation available on the plot,
including drags starting on grid strokes. Verify movement, pointer exit,
capture loss, cancel, owner switch, one history entry per completed rotation
and suppression of the following click only after a drag. Preserve existing
legend/text priority. Check the four positive cases above and Box 2D with
the same real clicks, including after switching tabs and cold reopen. Extend
`__tests__/shared/plot3d.rotationGestures.test.js` and the real-browser
gesture coverage. No component exceptions, simulated clicks or toolbar
listeners that try to reconstruct a lost target.

**Local evidence** — Under `artifacts/toolbar-body-grouping-2026-12-28/`,
see `events.log`, `scatter3.log`, `audit/events.cjs`, `audit/scatter3.cjs`,
and `review/S0/<type>-gridEvent1365x768-83b48ccd-5480B1925/` (full.png,
row.png, state.json). Base revision 83b48ccd, initial source delta in
baseline.diff, working tree inventory in status.txt. Earlier exploratory
Surface clicks without a verified hit are excluded. The initial 792
captures cover 132 routes at six sizes, with 272 natural overflows. See
geometry.csv and the seven deduplicated contact sheets. Reviewed the sheets
and selected full-size cases. These counts do not certify every route,
zoom level, interaction or owner. Reverify transient header-height changes
on Heatmap seven stops, Scatter Grid and Volcano before accepting geometry.

1. **Starting tree:** At plan creation, the worktree already contained
   unrelated modified files and an untracked `js/main/tabs/linkedMenu.js`.
   Do not reset, revert, stage, or fold those edits into this work. Before
   implementation, record `git status --short`, HEAD, and staged/unstaged diffs;
   preserve a local snapshot of pre-existing edits. Leave generated
   `desktop/app/` untouched.
2. **Baseline witnesses:** Reopen representative ordinary graphs without
   Prism import: Scatter for Axis/Grid, Line for Font/Legend and the combined
   Symbol/Trace body, Heatmap for default and custom Color/Scale, and Box for
   Data transforms/replicate/grouped reduction. Capture the
   unchanged mounted baseline at representative 1365×768, 1920×1080,
   1024×768, 600×800 and 320×400 viewports. The supplied images' original
   viewport dimensions are not established; record actual browser dimensions
   and do not claim these targets match the attachments. Include one compact grid state,
   one clipped Axis state, one data-transform state, and one combined style
   panel state. Save full captures and relevant crops under
   `artifacts/toolbar-body-grouping-2026-12-28/`; record browser, viewport,
   component, active owner ID, active ribbon section and panel set. Reuse
   reviewed samples only where provenance and coverage match. Full-screen
   captures, missing contexts and baseline test results remain outstanding.
3. **Measure rather than infer:** For each active body, record natural content
   width, available width, horizontal overflow, clipped controls, control
   minimum usable width, and vertical height. Distinguish actual clipping from
   mere control count. Confirm Grid remains comfortably usable. Measure
   Axis, Transform, Font, Legend, Symbol/Trace, custom Heatmap Color/Scale,
   Title, Significance, Dendrogram and Additional line panels in their
   applicable states. For Significance, count only fields visible for that
   mode; for Heatmap, cover preset and custom palettes and the active scale.
4. **Trace current actions:** Follow actual pointer and keyboard events from
   contextual Grid/Axis/mark clicks and ribbon tab selection through
   `workspaceToolbar`, `toolbarOverflow`, `axisControls`, data-transform
   handlers, and component panel providers. Record the current complete
   `mountPanels` set and whether each call replaces or intentionally appends.
   Record the field-to-owner adapter and current history/dirty behavior for
   each field that will move.
5. **Siblings and prior evidence:** Compare Axis usage in Scatter, Line and
   Box, and transformations across Box/Scatter/Line/PCA/Heatmap/Histogram/
   Surface. Review [Cartesian axis quality review](./cartesian-2d-axis-quality-review-20261118.md),
   [Cartesian axis implementation handoff](./cartesian-2d-prism-axis-implementation-progress-20261118.md),
   [Format toolbar contract](../ARCHITECTURE.md), the existing tests listed in
   the acceptance matrix, and relevant `issues.txt` entries. These earlier
   axis roadmaps establish presentation semantics; they are not permission to
   alter axis behavior or native profiles.
6. **Baseline test record:** Run the focused existing DOM/E2E checks before
   implementation. Preserve failures and distinguish known baseline failures
   from regressions. Confirm their scenario-catalog entries and inventory
   mapping before adding or moving tests.

**Boundary decision** — Individual providers know field semantics. Only the
shared ribbon knows the available space and final combination. Fit there,
including late companions. Reuse the overflow viewport and placement helper.
Do not create a second settings model or infer applicability from visibility
after folding. S0 remains incomplete pending missing routes, owner evidence,
full captures and pre-change tests.

### Acceptance cases

| Package | Starting state / fixture | Action or transition | Expected result and unchanged state | Evidence / status |
| --- | --- | --- | --- | --- |
| TBG-0 | Box, Scatter and Line; default and contextual toolbar panel sets | Open/close each disclosure by pointer and keyboard; switch group, ribbon section, and same-component owner | Correct group appears below the ribbon; one group open; existing panel node/control identities and callbacks remain; no dirty/history/payload change | New DOM + browser contracts / NOT RUN |
| TBG-A | Scatter numeric X and Y; Box categorical/log modes; Line minor-tick and broken-axis capable mode | Open Major ticks, Minor ticks, Size & style and existing axis dialogs; edit each existing control once, cancel/refuse where supported, undo/redo accepted edit | Correct fields and labels, enabled/hidden states and axis identity; same exact owner state/history/render as baseline; closed fields leave Tab order and available triggers remain reachable | Existing axis tests plus mounted Chromium / NOT RUN |
| TBG-D | Box, Scatter, Line, PCA, Heatmap, Histogram, Surface with eligible and ineligible sources | Open Transform; run each preset individually and in Multi mode; custom expression; X/Y scope and output selection where supported | Exact existing result/view, selection, output, recipe, dirty/history, disabled eligibility and owner behavior; no action lost or inadvertently fired when opening/closing | Existing transform tests plus data-view/persistence lane / NOT RUN |
| TBG-F | Graph title, axis title, selected text and Legend scopes in Box/Scatter/Line/Heatmap | Change scope; open Title position, Text style and Text where folded; edit font/size/color/format; switch owner and return | Scope remains visible and non-destructive; only the selected owner/target changes; one history transaction per accepted edit; exact projection after group switch | Font DOM and real-browser scope/owner checks / NOT RUN |
| TBG-L | Legend with multiple entries, hidden/retained slots, mixed style, and long labels | Open Frame, Samples and Spacing including wrap and pitch; open the existing Entries/labels/typography dialog; hide/show Legend and switch owners | Frame/layout/entry controls retain their original Font/Legend owner, callbacks and exact values; legend geometry contract remains; no duplicate editor or lost handler | Existing Legend membership/typography/geometry tests plus mounted review / NOT RUN |
| TBG-H | Heatmap preset palette and custom palettes with 3 and >3 stops; linear/centered/signed scale and missing values | Open each applicable Color/Scale group; change stop count/index/color, range and missing color; switch owner and archive reopen | Only applicable groups/fields show; exact palette/scale values and renders persist; color picker and numeric draft remain owner-bound; no duplicate Graph-side palette control | Existing quantitative ramp and Heatmap owner/archive tests plus mounted Chromium / NOT RUN |
| TBG-S | Box intentional Symbol + Trace set; Line/Scatter scoped mark and trace | Open each style disclosure, change scope, paint, size, line pattern, transparency and return through contextual target | Correct complete panel set; scopes remain independent; one accepted edit/history operation; no sibling/owner leakage | Existing `toolbar.panel-transitions` and symbol/owner tests plus mounted checks / NOT RUN |
| TBG-C | Line Area, mixed bars/band and layering, Scatter fit and interval, Pie stacked and donut, Box significance, Heatmap dendrogram | Append, select scopes, change composition, edit and reject a custom range, hide and replace panels | Correct direct children, labels, scoped effects, validation and focus across resize, replacement and reopen | Mounted companion checks / NOT RUN |
| TBG-X | All 11 component workspaces; include Heatmap, Pie/Venn, Surface/3D, no-data and unsupported states | Switch component/context and evaluate every registered body; resize, scroll, open nested existing dialogs, return focus and cold-reopen | No dead/duplicate controls, no irrelevant groups, no clipped popovers or stale handlers; Grid stays direct and other direct exceptions match the measured fit policy; payload/data/stats/layout/render/cache unchanged on open/close and exact after reopen | Full component matrix and reviewed screenshots / NOT RUN |

### Required route and measured-configuration acceptance matrix

Every listed route is a separate mounted case, not inferred from a sibling.
For each applicable row, exercise the closed state at **1365×768,
1920×1080, 1024×768, 600×800, 320×400 and 1365×548 content area**; also test
200% zoom and coarse-pointer target sizes. Use the shared natural overflow
decision after projection. Keep direct fields when they fit, except for the
always-grouped catalogue. Apply the fixed order until `C - W <= 1` or the
intact rail is required. Record shell, track and viewport widths separately,
the final arrangement, field rectangles,
overflow values and screenshot per row and viewport.

| Component / mode witness | Data route to execute | Format and conditional route to execute |
| --- | --- | --- |
| Venn / UpSet; empty and populated | Load example only; no Transform or replicate strip. | Symbol/Trace provider where present; preserve Venn/UpSet-specific scope and fill. No empty style group. |
| Box; categorical, numeric/log, grouped and ungrouped | Transform presets and Custom; Input Raw/Summary; Replicates Single/Grouped only (index.html, boxTableFormat); grouped-reduction recipe and linked Heatmap creation. | X axis categorical and numeric/log, Major/Minor/Size, Break axis where applicable; Symbol + Trace complete set; Title, Legend, Significance and any live companion. |
| Scatter; ordinary and selected fit/interval | Transform preset/Custom and Multiple; X/Y target; X number and duration; Replicates. | Numeric X/Y Axis; Symbol + plotted Line; fit/interval, Uncertainty appearance, Overlay and Title/Legend modes only when offered. |
| PCA; each supported embedding view, 2D and 3D | Transform and Replicates with actual supported targets/output. | Applicable Axis/Font/Title/Legend, Symbol/Trace and 3D controls; no unsupported 2D-only field projected as active in 3D. |
| Line; Number/Duration, curve and interval | Replicates Single/Grouped/3D, Transform and Multiple; X number then duration, including changed unit. | Numeric Axis; curve Symbol + Line + Series layering; Area fill; Bar and Band uncertainty; curve/interval Overlay; Title/Legend. Exercise owner replacement after each appended companion. |
| Heatmap; correlation, Values, preset/custom, 3 and 7 stops; automatic/signed/linear/centered and invalid range | Transform; Box-linked recipe only for an eligible linked source; unsupported source stays gated. | Color/Scale with missing values and Legend height; Dendrogram by row/column and live stats/significance only where offered. |
| Surface; point and interpolated surface, each supported 3D view | Transform, with no Box/Scatter/PCA/Line replicate control. | Surface mapping/scale, 3D axes, Grid, Font/Title/Legend; keep compact direct Grid and 3D controls where they fit. |
| ROC; ROC and precision-recall, supported threshold/overlay state | Load example only; no shared Transform strip. | Applicable axis, curve/trace and threshold appearance, Font/Title/Legend, Significance only where live. Keep graph statistics outside this toolbar plan. |
| Survival; KM and supported Cox/covariate state | Load example only; no shared Transform strip. | Applicable axis, plotted Line/Trace, Font/Title/Legend and live statistical appearance; no hidden stats result/editor in a tray. |
| Histogram; histogram/density/cumulative/frequency and comparison | Transform, no replicate control. | Axis modes; standalone compact Trace stays direct at 1365; comparison/fit/uncertainty companions only in supported modes. |
| Pie; pie/donut/stacked and label/legend modes | Load example only; no shared Transform strip. | Font/Title/Legend; Outer border only when composed row is crowded; Stack width only when applicable. At baseline 1365, verify the 224 px outer-border panel stays direct. |

These are the fixed baseline witnesses and their expected reductions. A
reduction sequence stops at the first state that meets the same whole-row
width rule; if it does not, continue in the listed order. Do not assert that a
row fits merely because an individual panel does.

| Baseline witness | Captured content / available width | Required closed-state behavior and measurable pass |
| --- | --- | --- |
| Line Data Number → Duration | 1,691 → 1,897 px / 1,329 px at 1365; X fields grow 108 → 314 px. | Transform is one trigger. At 320 the X settings must themselves be reachable without clipping; continue through X values then Input reductions only if the measured complete row still exceeds budget. For every viewport record `C`, `W`, reduction set; pass at `C-W<=1` or documented intact rail fallback. |
| Box Data → Grouped | 1,512 → 2,052 px / 1,329 px at 1365; Replicates grows 164 → 247 px; recipe adds 456 px. | Transform reduces first; if still over, all three recipe selects become one Grouped reduction trigger and n stays with Grouped. Create Heatmap remains beside that recipe until fit policy requires the same tray. No recipe/control loss. |
| Scatter Data | 1,620 px / 1,329 px at 1365. PCA/Heatmap/Surface/Histogram fit at 1365 with the same 1,022 px catalogue. | Transform trigger always for each of the seven transform owners. Scatter must fit after the measured ordered reduction; the other five owners retain direct operation controls whenever their full row fits. |
| Scatter and Line X Axis | 1,898 px / 1,329 px at 1365; Line/Scatter narrow route also measured at 600. | Apply Minor → Size & style → Major one at a time; identity remains leading. Record each intermediate and final `C-W`; no horizontal hunt for axis identity or dialog launchers. |
| Other X panels | Box 906, PCA 842, ROC 943, Survival 1,154, Histogram 1,071 panel px at 1365; Box 922 / 564 px at 600. | Keep direct at 1365 where whole row fits; at 600 apply the Axis order only to measured overflow. Categorical disabled interval never triggers a disclosure by itself. |
| Line Format plotted curve | 1,555 px / 1,329 px at 1365 (Symbol 955 + Line 429 + Series layering 135 plus gaps); Histogram standalone Trace 599 px. | In combined panel fold last-appended Series layering first, then Outline & opacity, then only if still needed the optional marker dimension and complete Symbol then Line groups. Histogram standalone Trace stays direct at 1365. |
| Box, Scatter and Line Title; Pie Title | 1,157 px / 988 px at 1024; Pie Title panel 170 px alongside Font. | Title position pairs fold first only when the whole row exceeds budget. Pie remains direct whenever its composed row fits. Keep all graph/X/Y title modes, units and dependencies in the tray. |
| Line and Pie Legend | Line 1,930 / 1,329 at 1365 and 1,930 / 1,884 at 1920; Pie 1,698 / 1,329 without Entries in that state. | Apply Spacing → Samples → Frame to the complete row until it fits; line remains grouped at 1920 if still above the 1 px rule. Entries remains a direct action. Pie uses only existing Entries capability. |
| Heatmap scale bar → Values → seven stops → Centered | Correlation 637 px; Values 1,224; seven stops 1,225; Centered 1,353 content / 1,369 track vs 1,329 viewport. | Correlation and Values remain direct when whole row fits. Centered first groups Scale & range; then Palette, then move missing color per mode only while over budget. Verify exactly one missing-color input and direct Legend height. Changing stop count/index preserves focus and exact color state. |
| General, Help, Pie Format; Grid | General/Help and Pie outer border 224 px fit at 1365. Grid is the compact counterexample. | No permanent disclosure. Direct controls work at the 1365 baseline; at narrower widths use only existing rail or a semantically sound measured group. |

**Acceptance measurements for every row:** (a) closed toolbar `C-W<=1` or
the specific intact-group rail fallback above; (b) open tray has no horizontal
overflow (`scrollWidth-clientWidth<=1`), clipped labels/fields or overlap;
(c) every field is reachable, minimum target is 24×24 px, trigger height
matches the geometry table and focus is visible; (d) tray stays within 8 px
visual-viewport margins and its height is bounded as specified; (e) values,
units, scopes and enabled/disabled states remain accurate after open/close;
(f) disclosure has zero dirty/history/payload/render changes; (g) a single
resize across each measured switch and reverse resize settles in one bounded
fit pass with no oscillation. At 320 and 200% zoom, vertical tray scrolling is
allowed but horizontal tray scrolling is a failure.

Check the boundaries explicitly. With W = 1000, C = 1001 fits and 1002
overflows regardless of prior scroll position. Restore from both ends of a
scrolled rail. Test 67 vs 68 px of inner height and coarse input at both.
At visual widths 455 and 456 verify the wide tray changes from 439 to 440
and permits two columns only when field minima fit. Verify short trays stay
single-column. Resize both Heatmap modes through the last reduction and back,
checking the same color input, its value and direct Legend height.

### Mandatory visual-review gate before every next step

No package, dependent step or acceptance phase may start until its predecessor
has a **visual PASS by the reviewing agent (user-authorized)** recorded against the exact implementation
fingerprint. A test pass, generated screenshot, dimension assertion or
unreviewed mockup is not visual review. Any subsequent UI/CSS/markup change
invalidates the affected screenshots and requires review again.

| Gate | Required captures and review | Advance only when |
| --- | --- | --- |
| S0 → S1 | Review the untouched mounted baseline and every closed/open dimensioned wireframe. Capture the route witnesses above at their specified viewports, including full row, relevant crop and mounted field/control identity. Record browser/OS, viewport/content area, component, owner ID, ribbon section, mode, source HEAD/dirty fingerprint and screenshot paths. | Missing mounted mode, unknown measurement, unreviewed route, or unsupported claim blocks implementation. Current S0 remains PARTIAL until its listed evidence is supplied. |
| Before each TBG package after TBG-0 | Review that package's closed and expanded state at 1365×768, 1024×768 and 320×400, plus the 1920/600/short-height states where the matrix requires them; include an unaffected sibling and the preceding active group. Compare same-size baseline/new captures and inspect full images plus crops for clipping, target order, focus, overlap, plot bounds and overflow arrows. | Reviewer records PASS/FAIL, exact package, cases, dimensions, image paths and code fingerprint. FAIL returns to that package; no later package starts. |
| After each package's correction | Recapture every visual state touched by the fix, not just the first failing screenshot. Review all affected owner/mode and sibling states at the final fingerprint. | No unresolved meaningful visual difference, hidden action, missed clipping or missing visual evidence. |
| S1 → S2 → S3 | Review the full final route matrix and a representative untouched direct Grid/General/Help counterexample. Keep closed/open screenshots paired; inspect mounted desktop/narrow states, not only wireframes or automated diffs. | All previous package gates remain PASS at this exact fingerprint; otherwise reopen the changed boundary and repeat its gate. |
| S3 → S4/S5 and S6 → S7 | For any changed cross-application behavior, complete applicable Q3 READ and WRITE image comparisons; otherwise record why native evidence is inapplicable without claiming fidelity. Review final regression screenshots after the last correction. | Required Q1/Q2/Q3 visual decisions and evidence are recorded; no missing reviewer decision is treated as PASS. |

Save reviewed images and receipt under
`artifacts/toolbar-body-grouping-2026-12-28/review/<gate>/<case>-<viewport>-<fingerprint>/`.
For every case, record reviewer and decision, the closed/open state, viewport,
component/mode/owner, image paths, measured `C` and `W`, and any correction.
If the source fingerprint changes, mark old review stale rather than reusing it.

Positive, unsupported, inactive/dormant, empty, disabled, and narrow-screen
cases are required. No test may replace a real mounted interaction with direct
DOM forcing or injected owner state when the behavior under review is the UI.
Test both direct and folded arrangements wherever the provider supports both.

## S1 · Implement one coherent fix

Implement and review each package separately. Start with TBG-0; no package
may build its own ad hoc popup or hide controls by manipulating unrelated
provider state.

1. **TBG-0 disclosure behavior:** Add the smallest shared trigger/panel
   presentation helper at the toolbar boundary. It should register a trigger
   against an existing panel node or complete ordered panel set; reuse
   `Shared.toolbarOverflow.positionPopup()` and `clearPopup()` for viewport
   placement and restoration. Keep only transient open-group UI state. Define
   open/close, outside click, Escape/focus return, section/owner change,
   viewport resize/scroll, hidden owner and dispose behavior. Do not broaden
   menu semantics or alter the current General/Data/Format section API.
2. **TBG-A Axis** — Register field containers inside the existing axis panel,
   respecting its capability updates. Keep Additional ticks/lines and Break
   axis dialogs direct. Validate placement with categorical and numeric axes.
3. **TBG-D Data:** Replace the visible long transform strip with one labeled
   Transform disclosure. Keep all transformation buttons, custom editor,
   selected-transform state, target/output fields and eligibility logic in
   the current `transformSection`. Keep input/replicate controls, example
   loader, X-column format, and grouped-reduction panel distinct. Group action
   labels inside the expanded transform surface, arranging Normalize, Log,
   Center and Custom operations in responsive family groups without adding
   per-transform nested menus. Do not conflate the existing Box/Heatmap
   grouped-reduction command panel with ordinary transforms.
4. **TBG-F Text** — Coordinate the singleton FontControls panel with Title
   via the shared fit decision. Avoid rebuilding font lists or losing selection.
5. **TBG-L Legend** — Register the existing moved frame fields and layout
   controls under their provider. Check Entries callbacks after every remount.
6. **TBG-H Heatmap** — Use `colorSchemes.createQuantitativeFields` visibility
   decisions, existing paint inputs and the same Heatmap transaction.
7. **TBG-S Series** — Register independent controls with the shared layout.
   Preserve intentional complete sets, global defaults and scoped changes.
8. **TBG-C Companions** — Integrate the measured appended variants above.
   Refit after projection settles. Test replacement and re-entry as well as
   initial mount, including controls appended outside `mountPanels`.
9. **TBG-X Integration** — Repeat the route and design matrices. Record any
   additional crowded panel with field list, owner and separate package
   before changing it. Keep Graph/Statistics outside this ribbon scope.

For every package, preserve exact owner resolution at event time, existing
prepared transactions, one history entry per accepted edit, no-op/rejection
behavior, dirty rules, numeric-wheel/drag/color-picker behavior and
`font-toolbar-host` replacement/append semantics. Readability and a clean
single source for group definitions matter more than reaching for a generic
configuration system. Add comments only for non-obvious shared lifecycle
invariants.

## S2 · Review, clean, correct and revalidate under Q2

**Functional correctness and engineering quality require separate evidence.**
Record four decisions per package in S7. Architecture, consolidation,
readability and cleanup must each pass or have a scope-justified N/A before
dependent work begins.

- Review the installed diff, including new files, changed functions and all
  relevant callers. Trace open, toggle, close, nested popup, rejected edit,
  accepted edit, undo, disposal, owner switch and recovery. Verify DOM ancestry,
  event binding, serialization, data meaning, async races, leaked listeners,
  cache invalidation, repeated expensive work and sibling behavior.
- Verify the first incorrect transition is now correct, including contextual
  and direct ribbon entry points. If only the symptom changed, return to S0.
  Correct each confirmed defect introduced or exposed within scope at its
  owning boundary. Report wider concerns and record each confirmed issue once
  in [`issues.txt`](../issues.txt). Keep unrelated work separate.
- Repeat each shared rule in the changed component and a proven sibling.
  Include Box/Scatter/Line axis and mark comparisons, plus at least one
  non-Cartesian/component-specific panel. Record both results or explain why
  no equivalent sibling exists.
- Read changed production code and tests for clarity. Can a reviewer follow
  the panel/trigger mapping, owner, mutation order, failure path and expected
  outcome without untangling dense expressions? Keep setup, action and
  assertions easy to distinguish.
- Remove temporary probes, noisy logs, stale comments, redundant controls and
  proven-dead code. Check callers, legacy archives and tests before removal.
  Preserve unique regression coverage. Record findings, corrections and
  evidence of disuse. Lint and passing tests cannot replace this review.
- Re-read the corrected diff and run the [validation checks](#validation-checks)
  on the corrected files. Repeat until no unresolved finding or missing
  required evidence remains for the package. Record the result before
  dependent work.

## S3 · Accept ordinary behavior under Q1

### UI and rendered output

- Create ordinary graphs without Prism import. Exercise pointer, keyboard,
  contextual Grid/Axis/mark activation, existing inner dialogs, and every new
  trigger. Check accessible name, `aria-expanded`/`aria-controls`, focus order,
  visible focus, Escape/outside dismissal, focus return and recovery. Keep
  controls reachable when the associated graph mark is hidden.
- Compare Graph/Data/Format placement, terminology, shared CSS, hierarchy,
  spacing, alignment, labels, units and defaults with siblings. Check enabled,
  disabled, hidden, mixed, empty and invalid states. Reject dead, duplicate or
  orphaned controls, clipped values, overlap and inaccessible overflow.
  Fix shared layout defects in the shared layout or CSS. Reject per-component
  offsets that only hide the problem at the tested viewport.
- Inspect actual mounted desktop and narrow screenshots, including closed
  triggers, open panels, nested dialogs, scrolled overflow, combined panels,
  and crowded states. Use at least 1920×1080, 1365×768, 1024×768, 600×800 and
  320×400. Record viewport sizes, image paths and reviewer decisions. Verify
  Axis and Data transform relief, Grid remaining direct, Legend relief,
  direct and compact Font/Title/Heatmap states, companion controls and
  Marker/Trace separation or intentional combination against their respective
  baseline captures. Check marks, values,
  geometry and exports. Legend visibility must preserve plot geometry. Forced
  clicks, injected state, payload assertions and unreviewed screenshots cannot
  establish UI acceptance.

### Ownership, persistence and science

- Verify revision and history counts, open/close no-op, rejected edits,
  accepted edits, inactive undo/redo, rapid switches and late results after
  disposal. Check owner and generation before publication. Inactive tabs
  never read active UI. Reuse cache entries only for the correct owner, inputs
  and generation.
- Exercise two independent tabs of the same component with different control
  values and sequentially opened groups: switch away with a group open, verify
  it closes without changing either owner, open a different group in the
  sibling, and return. Then test linked peers. Prove exact isolation outside
  intended source effects. Cold-reopen relevant full/lite/adaptive archives
  with valid and absent caches. Require exact restoration of data, exclusions,
  table state, settings, statistical results, layout, controls, notes,
  previews and rendered scene. Verify the disclosure is transient/closed on
  reopen, while all actual control values remain exact. Verify cache reuse,
  first edit and undo after reopen. Include duplicate and recovery paths when
  affected.
- Check scientific values against independent references, including missing,
  constant, extreme and invalid inputs. Justify tolerances independently.
  Presentation grouping must preserve results. Since this is a
  behavior-preserving UI refactor, compare the same source, same setting values
  and same-renderer graph output before/after; no numerical tolerance may be
  widened to mask a render change. For performance claims compare repeated
  runs under the same workload and environment.

## S4–S5 · Native compatibility under Q3

For the scoped implementation, S4 READ and S5 WRITE are **N/A only if** the
installed diff changes the visibility/placement of existing controls and
their panel triggers, but does not change control values, ordinary rendering,
import/export mapping, serialization or graph semantics. Record that evidence
in S7. This is not a pass by omission. If any change affects style state,
rendering, serialization, import, native mapping or export behavior, stop and
re-scope Q3; execute the relevant gates before closure.

- **S4 READ** — If re-scoped, compare unchanged desktop Prism originals with
  mounted Graphitix imports at exact graph identity, including settings and
  rendering.
- **S5 WRITE** — If re-scoped, perform an ordinary visible edit, export a real
  native copy, inspect it in desktop Prism, Save As/reopen, compare renders,
  freshly reimport both copies and preserve original bytes.

Inspect matched full images and detail crops at comparable scale. Record each
direction separately. A codec pass, native-only comparison or successful
export cannot establish fidelity. A read-only profile grants no write
authority.

## S6 · Final integration review

At each substantial batch boundary and before package closure, review the
complete installed diff across files and packages. Look for rules implemented
twice, diverging defaults, competing owners and repeated work that individual
reviews could miss. Compare actual callers, including siblings outside the diff.

For each affected shared rule, record **rule → files/functions compared →
canonical owner → consolidation or reason for divergence → regression
evidence**. If no overlap was found, name the paths compared. Distinguish
inherited duplication from new duplication. Consolidate equivalent behavior
and keep genuine semantic differences explicit. Avoid unrelated rewrites.
Return fixes to S2 and rerun invalidated checks on the final files. Reuse
earlier evidence only for unchanged, independent paths.

### Validation checks

Run the applicable checks at S2 and S6 on the actual revision and dirty files.
Check [`package.json`](../package.json) and
[workflows](../.github/workflows/) for current commands.

- Run `npm run test:inventory:check`, scoped ESLint and static checks,
  `npm run lint:ui` for HTML/CSS and `git diff --check`. Check new files too.
- Run the [automated change check](#automated-change-check) for affected
  code, including tests and tools. Keep the results with the S2 and S6
  evidence.
- Start with targeted unit, integration, architecture and real-vendor browser
  tests. Use ownership contracts in AGENTS.md §11 for isolation/reopen
  regressions. Expand coverage with shared impact. Run applicable native lanes
  with `GRAPHITIX_REQUIRE_PRIVATE_WITNESSES=1`.
- Verify affected prior profiles, original regressions and negative controls.
  Map new tests to scenarios. Wait for settled owner publication. Never weaken
  exact equality, broaden tolerances, add retries or extend timeouts to hide
  failures. Skipped, unmapped and simulated-vendor cases cannot prove real
  coverage.

**Initial focused candidates** (confirm current selectors and manifest before
execution):

```powershell
npx jest --runInBand `
  __tests__/dom/axisControls.init.test.js `
  __tests__/dom/axisControls.editing.test.js `
  __tests__/dom/axisControls.ownership.test.js `
  __tests__/dom/axisControls.minorTickSpacing.test.js `
  __tests__/dom/workspaceToolbar.overflow.test.js `
  __tests__/dom/toolbarOverflow.test.js `
  __tests__/dom/workspaceToolbar.panelVisibility.test.js `
  __tests__/dom/graphPresentationToolbar.test.js

npx playwright test `
  e2e/layout/toolbar.panel-transitions.spec.js `
  e2e/layout/toolbar.overflow.spec.js `
  e2e/workspace/data-transform-toolbar.visual.spec.js `
  e2e/workspace/data-toolbar.same-component-activation.spec.js `
  e2e/accessibility/format-toolbar.components.spec.js `
  --project=chromium --workers=1
```

**Migrate the existing witnesses before adding scenarios.**

- `toolbar.overflow.spec.js` currently expects Data to overflow at particular
  widths. Preserve the real overflowing case on a constrained, measured
  direct rail and the exact start/middle/end arrow reservations. Add the
  complementary no-overflow assertion for the newly fitted Data set.
  Keep one rail, left alignment, focus reveal and no duplicate IDs.
- `data-transform-toolbar.visual.spec.js` must open Transform visibly first.
  Keep its exact Multiple position/height comparison before and after
  toggling, plus Apply/Clear reachability. Reserve their space within the
  tray when needed. Check the tray anchor stays fixed too.
- Exercise the same-component Data activation test before opening, during
  Multiple and after switching back. Extend the panel transition checks
  through appended layers, Overlay, Area and uncertainty. Check direct
  children in order after each replacement. Keep wheel, picker and legend
  owner checks. Review `e2e/line/line.errorbar-toolbar.spec.js`,
  `e2e/heatmap/heatmap.dual-tab.example.spec.js` and
  `e2e/heatmap/heatmap.legend-height.spec.js` for direct-field assumptions.
- Verify the 320 px Format tab hit test **and** the last field in each open
  group. Run the affected browser cases in Chromium and Firefox, including
  the grouped recipe keyboard path. Keep production helpers independent of
  tests. Never let a test helper silently open every tray to find a field.

Add focused tests for the shared disclosure lifecycle, Axis subgroup field
coverage/eligibility and Data transformation group behavior. Extend existing
tests only where scenarios remain distinct. Add explicit scenario metadata and
test-file mappings in [`test-support/scenarioCatalog.js`](../test-support/scenarioCatalog.js);
run `npm run test:suggest -- --files <changed-files>` and
`npm run test:inventory:check`. Do not claim existing overflow or data-transform
tests cover the new disclosure behavior unless their assertions actually
exercise it.

### Automated change check

Scan for new debug output, breakpoints and formatting problems. Use existing
tooling where it covers these checks. For JavaScript, the following read-only
PowerShell example supplements the repository lint rules. Set `$files` to the
affected source, test and tool paths, including new files.

```powershell
if (-not $files) { throw 'Set $files to the affected JavaScript paths first' }
$rules = 'no-console', 'no-debugger', 'max-statements-per-line', 'space-infix-ops'
$options = foreach ($rule in $rules) {
    '--rule'
    "${rule}:warn"
}
$report = npx --no-install eslint --format json $options $files
if ($LASTEXITCODE -ne 0) { throw 'Inspect the ESLint report before proceeding' }
$report | ConvertFrom-Json | Select-Object filePath, warningCount
```

Compare reported locations with added or modified lines since S0, including
staged and unstaged edits. Check new files in full. Confirm coverage of every
intended file. A successful exit can still contain warnings. Remove temporary
probes and correct new violations. Explain any retained diagnostic, such as a
failure-only report, and verify its purpose. Avoid blanket suppressions and
whole-file reformatting. Record the command, scope, findings, decisions and
rerun result. Unresolved findings block acceptance.

## S7 · Acceptance and handoff

For **TBG**, link each package row above and fill this record as each step
completes. This roadmap is an implementation plan, not a feature-completion
receipt.

| Decision | Status | Evidence link or scope justification |
| --- | --- | --- |
| S0 Root cause or missing capability | PASS | Added-row role omission was at the uncertainty provider; stale horizontal placement was at shared popup sizing. The authorized 3D and Heatmap root causes and fixes are recorded below. |
| S1 Implementation | LANDED LOCALLY | Shared fit and disclosure, Data and contextual Format providers |
| S2 Architecture | REVIEWED | Existing owner and field events retained. Popup size observation is transient and uses the existing placement path. |
| S2 Consolidation | REVIEWED | One shared disclosure and placement path, now remeasured after popup content resize. General and Help unchanged. |
| S2 Readability | REVIEWED | Shared reductions and existing browser consumers reviewed |
| S2 Cleanup | PARTIAL | Removed inline-only transform offsets, scoped checks below |
| S3 UI | PARTIAL | See post-change receipt and 38-diagram matrix; Layers is now qualified in all three conditional states. |
| S3 Owner and archive | PARTIAL | Existing same-owner, undo/redo and reopen evidence remains separate; most conditional combinations remain open. |
| S3 Science and performance | NOT RUN | Exact unchanged graph/data/render evidence pending; no performance claim planned |
| Native READ | N/A | Toolbar presentation only. No native codec, persistence or graph semantics changed. |
| Native WRITE | N/A | Toolbar presentation only. No native codec, persistence or graph semantics changed. |
| S6 Integration | PARTIAL | Default routes reviewed. 3D and linked Heatmap updated below; residual conditional visual profiles and gates remain open. |

- **Baseline receipt** — No runtime changes. Reviewer Codex, S0 BLOCK.
  Validation commands above, Chromium on port 49129. Jest 54/54,
  Chromium 39/40 before edits (before-jest.log, before-browser.log).
  No skips. In `e2e/layout/toolbar.overflow.spec.js` (SHA256 prefix
  6EE1A7C01802), Next reached 228/228 in one click (settled.log).
  Explicitly visit the middle to check both arrows without depending on
  an animation frame. Reran that spec with `--grep "reserves space"`,
  1/1 (check.log). In `e2e/workspace/linked-tabs.spec.js` (DD27D808E9FB),
  Raw hides and disables grouped reduction (link.log). Scope the check to
  the Box owner, assert hidden then visible after Grouped. Chromium
  `--grep "grouped reduction title provenance"` 1/1 including keyboard,
  duplication and reopen (checklink.log). Preserved existing file edits.
  Scoped ESLint, inventory check and scoped diff whitespace checks clean.
  These test repairs do not resolve TBG-3D or certify the future ribbon.
- **29 December post-change receipt** — Michel requested implementation before visual review and delegated screenshot review to Codex. The original baseline remains historical. This is a local implementation, with final acceptance still open.
  - Shared fit in workspaceToolbar and toolbarOverflow, existing controls in axisControls, significanceControls and graphPresentationToolbar, style.css and Scatter label in index.html. No copied controls or serialized disclosure state. At the narrowest widths Input and Replicates remain separate in two rows so each mode is one disclosure away. Axis actions remain direct. Closed Transform reports effective scope, output and multiple selection count.
  - Chromium 148.0.7778.96. Under artifacts/toolbar-body-grouping-2026-12-28, audit/more.cjs and more.log cover 22 open groups with zero horizontal tray overflow. Reviewed audit/lineD*, lineA*, lineS*, lineL*, lineT*, lineN*, lineM*, scatterA*, scatterG*, boxG* and heatmapH* at 320–1365 px. Corrected initial offscreen placement, dock overlap, nested Escape, focused replicate refit, narrow axis labels, grouped X wording and caption clearance.
  - Focused Jest 54/54 (jest-new.log), inventory (inv-new.log), UI lint (ui-final.log), scoped ESLint and diff whitespace. Chromium Playwright --project=chromium --workers=2 on toolbar.overflow, data-transform-toolbar.visual, data-toolbar.same-component-activation, xy-transform-scope-history, linked-transform-output initially 29/31 (browse.log). Fixed the tray geometry failure. Overflow and transform layout rerun 12/12 (finalpw.log). After caption cleanup, grouped-controls.visibility and data-transform-toolbar.visual 9/9 (groupcheck.log). Linked Heatmap correlation publication still fails as already logged in issues.txt. No change to correlation logic.
  - Line minor tick spacing first failed because Escape dismissed the tray while cancelling a numeric draft (minor.log). The axis field now consumes that key when cancelling an edit. Chromium minor-tick-spacing.spec.js, Line owner and archive case passed (axis2.log, reviewed axis2/**/minor-tick-spacing.png). Includes rejected edits, independent sibling, undo/redo and cold reopen. Final focused Jest 54/54 (jest-last.log). Production hashes in final-sha256.csv.
  - Remaining evidence includes non-Chromium checks, full conditional companion, owner, keyboard, touch and archive coverage. Keep the 3D gesture prerequisite separate. No release certification.
- **29 December icon and anchor review** — Shared disclosures now use semantic SVG icons, captions and chevrons, with menus anchored 4 px under their trigger. Visual inspection exposed and fixed compact Axis column flow, which had stacked Scatter triggers outside the narrow toolbar hit area. The long “Linked reduction recipe” caption now fits in two lines. Chromium 148.0.7778.96 screenshot review covered 22 sampled groups across Box, Scatter, Line and Heatmap at 320–1365 px, plus 16 active Data disclosures across Box, Scatter, PCA, Line, Heatmap, Surface and Histogram at 320 px; all had zero horizontal overflow. Conditional Label format, Curve range, Text, Title position, Layers, Area fill, Uncertainty style and Linked reduction recipe were also reviewed. Anchor gaps were 3.92–4.42 px. Evidence: `review/icon-disclosures/all-components.log`, `matrix-final.log`, `conditional-significance-w700-label-format.png`, `conditional-regression-w630-curve-range.png`, `conditional-linked-0-linked-reduction-recipe.png`, `conditional-area-0-area-fill.png`, and `conditional-uncertainty-3-uncertainty-style.png`. Targeted Chromium Playwright passed 13/13 (`review/icon-disclosures/final-playwright-complete.log`); UI lint, scoped ESLint, inventory and scoped `git diff --check` passed. The broader owner/archive and non-Chromium evidence listed above remains open; this is not release certification.
- **29 December fixed-height recheck** — Reproduced the reported clipped caption at 1280×590 CSS px. The Format Symbol panel grew to 86 px inside the existing 70 px ribbon because the disclosure trigger was 63 px tall. Kept `--workspace-toolbar-panel-height:70px`; compacted the regular trigger to 47 px and the Transform summary trigger to 60 px while retaining its 10 px panel inset. A browser assertion now requires exactly 70 px at 320, 480, 768, 1280, 1365, 1920 and 2600 px and checks all active panel bounds/captions. The final screenshots were reviewed at [320 px](../artifacts/toolbar-body-grouping-2026-12-28/review/a-to-z/format-ribbon-final-320-css.png), [1280 px](../artifacts/toolbar-body-grouping-2026-12-28/review/a-to-z/format-ribbon-final-1280-css.png), and [open dropdown](../artifacts/toolbar-body-grouping-2026-12-28/review/a-to-z/format-ribbon-final-open-1280-css.png); the popup gap is 4 px with no horizontal overflow. The full affected Chromium suite passed 23/23 on the same production CSS/JS; after adding the exact-height assertion, the final Format matrix passed 1/1, Box transition width checks 2/2, and all-component 320 px Format accessibility check passed. Targeted toolbar Jest passed 19/19; `npm run lint:ui`, scoped ESLint, inventory and `git diff --check` passed. The initial 400 px overflow witness became invalid because the grouped control correctly fit; changed that test to 80 px and both 1920/1024 variants passed. Michel asked to stop Firefox; it was cancelled after 16/23 passing and is not a completed profile. Full repository and owner/archive certification remain open.
  - Final SHA-256: `css/style.css` `2F148126B4488AD3F0EDFD70DE724189B2ABD0583306BAEC4A5F0AA4FC51D9A6`; `js/shared/workspaceToolbar.js` `84BBBB61D9D67D36E80F2CBF650CDCB90750C567E4603A62B4E6392397CEDE9E`; `e2e/layout/toolbar.overflow.spec.js` `68D835B83D7581AA14709FAB9D818CA023B76BF103A45C1EC16732DA1F34CC44`; `e2e/layout/toolbar.panel-transitions.spec.js` `363D4A933FE1B0123DC4F5710C90988AE513B694622145CE13208121A527F8AC`.
- **30 December · Shared toolbar design review** — Codex audited the uncommitted grouping changes and their consumers in workspaceToolbar, toolbarOverflow, axisControls, graphPresentationToolbar, significanceControls, styles and browser drivers. Transform had copied Output into a separate 60 px button. Compact direct children were centered 5.5 px lower than nested fields and the additional-line grid stretched by 8.5 px when its title disappeared. Removed the visible summary, special dimensions, character-count widths, hidden overflow clamps and redundant transform option icons. Kept the owner description and controls. The 47 px trigger, arrow positions and 1 px button anchor above supersede the December 29 geometry. No chart state, archive, calculation, Prism adapter or native output changed.
  - Reviewed [button catalogue](../artifacts/toolbar-body-grouping-2026-12-28/review/polish/catalog.png) (isolated shared controls), [Transform](../artifacts/toolbar-body-grouping-2026-12-28/review/polish/box-menu.png), [Minor ticks](../artifacts/toolbar-body-grouping-2026-12-28/review/polish/scatter-ticks.png), [compact Data](../artifacts/toolbar-body-grouping-2026-12-28/review/polish/box-small.png) and narrow linked Heatmap and Line in `review/polish/last`. Chromium sampled 11 components at 320 and 1280 px and applicable axes at 760 px. Ten mounted menus measured a 1 px gap and zero horizontal overflow in `verified-matrix.log`. Reviewed aligned, unclipped symbols and captions and accessible scrolling. The catalogue is a comparison sheet of individual buttons.
  - Preserved initial results in `review/polish/{pw,final,verified,last,minors,edge}.log`. The first run stopped after 60 cases when old tests continued to access closed trays. Reopen Minor ticks and Size & style through their visible buttons after focus or width changes. For Line and Scatter the measured 10 px major segment has a square 1 px stroke, hence 10.5 px reach. Check the computed cap and width to include the cap in the measured reach. The flat minor cap retains its endpoint check. Replaced an obsolete below-ribbon assertion with button-relative geometry. Added checks for label, arrow and top alignment.
  - Validation from the project root used `npm run lint:ui`, `npx eslint js/shared/workspaceToolbar.js e2e/layout/toolbar.overflow.spec.js e2e/workspace/minor-tick-spacing.spec.js`, `npm run test:inventory:check`, `git diff --check` and `npx jest --runInBand __tests__/dom/toolbarOverflow.test.js __tests__/dom/workspaceToolbar.{overflow,panelVisibility,xyUncertainty,numericWheel}.test.js` (54 passed). Chromium used `npx playwright test e2e/layout/toolbar.{overflow,panel-transitions}.spec.js e2e/workspace/{data-toolbar.same-component-activation,data-transform-toolbar.visual,minor-tick-spacing}.spec.js --project=chromium --workers=3 --reporter=list` with isolated output directories, then focused two-worker reruns. 69 distinct passes across revisions, zero skipped. Retained 20 panel transition, 7 tab activation and 15 tick passes from the initial run. The final toolbar tests passed 14/14 in `last.log`. Of the 13 tick cases rerun, 11 passed in `minors.log` and the two earlier style-chip failures passed in `edge.log` after opening Size & style. Only focused reruns used the final tree.
  - SHA-256 workspaceToolbar.js `A25F2ACCF932C2F58010E4ACD1A51354F0C29F903CD58D5DB79D67CC9F8037DE`, style.css `0B0004BD526B3D75E65568C9FA8E7DA3B53303EDB6F297460414B26810B48C1F`, toolbar.overflow.spec.js `E17CD4A5424DE019008E5745C601DD1797D208895547492406E9D0EFF5F37B23`, minor-tick-spacing.spec.js `275B75746BC178B4DA02C66B4A5DD7DDE58F3E813571DAFEC2B7DACBF309B678`. Remaining work includes the conditional owner matrix, non-Chromium profiles, touch, zoom and existing TBG-3D. No Q3 claim.

- **30 December · Dropdown interiors, focused Chromium pass** — Reopened the prior visual acceptance for menu contents. Reviewed workspaceToolbar fold and selection logic, provider rows, toolbarOverflow positioning, CSS and toolbar.overflow.spec.js. Removed containment from content-sized forms and kept it on the explicitly sized Transform catalogue. The old 240 px desktop menu now reaches 560 px. Selection actions wrap as one unit. Segmented controls stay together. Shared field columns align swatches and axis length with its first control. Scrolling inside a popup no longer removes its height limit through an unrelated placement refresh. Nested pickers still follow their anchor. No component state or native data changes.
  - Evidence under [dropdown-composition](../artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/). Reviewed finish/{size-and-style,symbol,line}-reference.png, transform/transform-320x400-custom-formula.png, 540 px Multiple, narrow Line and Heatmap Palette. Eleven route-audit ledgers cover 51 menu openings across 16 distinct captions at 320 px with zero horizontal overflow. Linked reduction also passed separately. These are samples across revisions. Conditional layouts beyond these routes, touch, zoom, other browsers and the full owner matrix remain unqualified.
  - Ran npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium with focused filters for dropdown form reference, Transform dropdown fits, long linked reduction and toolbar dropdown route inventory. 18 distinct cases passed across runs. Preserved initial scroll reset and swatch alignment failures in finish/results.log, more.log and verify.log. Targeted reruns include 320 px Transform in more.log, Line and 540 px Transform in verify.log and Heatmap in heat.log. 17 passed via npx jest --runInBand __tests__/dom/toolbarOverflow.test.js __tests__/dom/workspaceToolbar.overflow.test.js. npm run lint:ui, scoped ESLint, npm run test:inventory:check and git diff --check passed. No native qualification claimed.
- **30 December · Conditional title and legend review** — Codex. The reduction queried x/y while the provider created xLabel/yLabel. Group each live provider row in provider order. Physical distance now has a labeled row with units. Align Match series marker sizes with sample controls. Removed unused symbol ordering work and shared outline grouping. No session, scientific, cache or native changes.
  - SHA-256 prefixes workspaceToolbar.js 73D616D0BCA07C19, graphPresentationToolbar.js B8A2585D79457AB8, style.css BAE055A13F63A02A, toolbar.overflow.spec.js BA61F32730DE0D8A.
  - [Closure evidence](../artifacts/toolbar-body-grouping-2026-12-28/review/closure/). Before this presentation change, npx playwright test e2e/ownership/component.persistence-matrix.spec.js e2e/ownership/component.same-type-tab-switching.isolation.spec.js --project=chromium --workers=2 passed 22/22 (owners.log). These cover declared mutations.
  - Chromium touch probe at 360×580 on Line opened Text, Frame, Samples, Spacing and Title position from legend and graph/X/Y title contexts. Reviewed legend-*.png and graphTitle-Titleposition.png. No horizontal scroll. Reference test selects X-axis outer-edge placement and verifies three selectors and one visible distance. Reviewed [title position](../artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/latest/title-position.png) and adjacent Symbol, Line and Size & style references. Both browsers shared the latest image directory. Images are examples, not separate browser baselines.
  - npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium -g "dropdown form reference|Transform dropdown fits|long linked reduction|format overflow reveals" passed 8/8. Firefox -g "dropdown form reference" passed 1/1. npx jest --runInBand __tests__/dom/graphPresentationToolbar.test.js __tests__/dom/toolbarOverflow.test.js __tests__/dom/workspaceToolbar.overflow.test.js passed 25/25. Zero skips. npm run lint:ui, npm run test:inventory:check, npx eslint js/shared/workspaceToolbar.js js/shared/graphPresentationToolbar.js e2e/layout/toolbar.overflow.spec.js and git diff --check passed.
  - Next, complete conditional combinations, zoom, keyboard and graph invariance evidence. TBG-3D still requires separate shared gesture work. Native READ/WRITE inapplicable.
- **30 December · Dropdown continuation and final focused checks** — Codex. Added mounted Line evidence for full Text targets (graph title, X/Y titles and legend), intermediate-width Text style, automatic and mixed manual title placement, and Legend Spacing, Samples and Frame. Screenshots and provider ledgers are indexed in the [dropdown contact sheet](../artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/CONTACT-SHEET.md). Matrix rows 29–34 remain OPEN for the specific unqualified owner and frame combinations now listed there; no wider PASS is inferred from the Line witness.
  - `npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium --workers=1 -g "Text and Text style disclosures|Title position keeps|Legend Spacing, Samples and Frame"` passed 3/3. Visually inspected the resulting screenshots at 320×560 and Text style at 600×560. Existing Heatmap centered/custom palette, custom formula owner and 320 px Box route checks remain passed from the preceding focused receipt.
  - `npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium --workers=1 -g "Transform dropdown fits"` passed 5/5 viewport cases (320×400 through 1365×768). `e2e/workspace/data-transform-toolbar.visual.spec.js --project=chromium --workers=1` passed 7/7 eligible owners with stable Multiple position and height. `e2e/workspace/linked-transform-output.spec.js --project=chromium --workers=1 -g "linked transformation output and lifecycle"` passed 6/7; the Heatmap case failed its existing correlation-publication assertion (`type` absent, report/result mismatch), already recorded in `issues.txt`. This is not a grouping change and was not altered. Row 37 remains OPEN.
  - `npx jest --runInBand __tests__/dom/additionalLineControls.pathCompatibility.test.js __tests__/dom/toolbarOverflow.test.js __tests__/dom/workspaceToolbar.overflow.test.js __tests__/dom/workspaceToolbar.panelVisibility.test.js __tests__/dom/workspaceToolbar.xyUncertainty.test.js` passed 5 suites / 30 tests. `npm run test:inventory:check`, `npm run lint:ui`, and `git diff --check` passed. `npx eslint e2e/layout/toolbar.overflow.spec.js test-support/scenarioCatalog.js e2e/helpers/graphPresentationToolbar.js e2e/cross-component/cartesian-axis-presentation.spec.js e2e/workspace/style-sync.contract.spec.js e2e/layout/legend.font-reserve-responsive.spec.js` passed. `npm run test:suggest -- --files e2e/layout/toolbar.overflow.spec.js test-support/scenarioCatalog.js e2e/helpers/graphPresentationToolbar.js e2e/cross-component/cartesian-axis-presentation.spec.js e2e/workspace/style-sync.contract.spec.js e2e/layout/legend.font-reserve-responsive.spec.js` completed with 0 mandatory impact groups; suggestions were advisory.
  - Tested SHA-256 prefixes: style.css BAE055A13F63A02A; index.html BD844A07952CC03E; workspaceToolbar.js CF8942D2188852C2; toolbarOverflow.js 8E664303F1874328; graphPresentationToolbar.js B8A2585D79457AB8; axisControls.js 1DE08A9E63D03461; additionalLineControls.js B50117C6A94E3101; toolbar.overflow.spec.js 4BF54A2CD58709C8; scenarioCatalog.js F8AC51CE210A907D; graphPresentationToolbar helper A452B0BFB95E0F40; cartesian-axis-presentation.spec.js 8AFCBE02556921FC; style-sync.contract.spec.js 7B0253F87C88AF6A; legend.font-reserve-responsive.spec.js 3FB56B1D1254A3C7.
  - Heatmap Palette natural-scroll remains OPEN: headed/headless Chromium page and tray captures are white after deep-scroll reveal, while the top-of-document capture renders. A clean browser profile was attempted for live inspection, but the desktop capture bridge rejected its window; the isolated profile and server were closed. No visual acceptance is claimed for this state. Rows 29–37, broader owner/archive checks and TBG-3D remain open; Native READ/WRITE are inapplicable.
- **30 December · Cross-browser owner and transition continuation** — Codex. Rechecked the active handoff against the live status register and kept the conditional rows open where mounted owner evidence is still missing.
  - `npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium --project=firefox --workers=1 -g "Text and Text style disclosures|Title position keeps|Legend Spacing, Samples and Frame"` passed 3/3 in each browser. Reviewed the Line captures at 320×560 and Text style at 600×560; the full-size images and provider ledgers are linked from the [conditional dropdown contact sheet](../artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/CONTACT-SHEET.md).
  - `npx playwright test e2e/layout/toolbar.panel-transitions.spec.js --project=chromium --project=firefox --workers=1` covered 40 cases. The first run passed 35/40; five numeric-owner checks failed in an experimental exposed-reference helper. The helper was removed from the owner/history-only cases, preserving their direct registered-event scope. The final focused command `npx playwright test e2e/layout/toolbar.panel-transitions.spec.js --project=chromium --project=firefox --workers=1 -g "numeric reference edit and history remain bound to the original owner"` passed all 6 cases. The other 34 cases passed in the full run, including Box at both widths, 11 component font/axis transitions per browser, Heatmap palette/dendrogram transitions and same-owner reopen. `npx playwright test e2e/layout/toolbar.panel-transitions.spec.js --project=chromium --project=firefox --workers=1 -g "reference-line controls rebind after archive reopen"` was rerun with the registered real pointer target and passed 4/4. Aggregate final transition coverage is 40/40.
  - `npx playwright test e2e/workspace/data-toolbar.same-component-activation.spec.js --project=chromium --project=firefox --workers=1` passed 14/14 across Box, Scatter, PCA, Line, Heatmap, Surface and Histogram. `npx playwright test e2e/accessibility/format-toolbar.components.spec.js --project=chromium --project=firefox --workers=1` passed 2/2; each browser run covered all 11 owners. `npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium --workers=1 -g "Transform dropdown fits"` and the matching `--project=firefox` command each passed 5/5. `npx playwright test e2e/workspace/data-transform-toolbar.visual.spec.js --project=chromium --workers=1` and the matching Firefox command each passed 7/7. `npx playwright test e2e/workspace/linked-tabs.spec.js --project=firefox --workers=1 -g "grouped reduction title provenance"` passed 1/1 including keyboard, duplication and reopen. Firefox Legend consumers passed 7/7 with `npx playwright test e2e/cross-component/cartesian-axis-presentation.spec.js e2e/layout/legend.font-reserve-responsive.spec.js e2e/workspace/style-sync.contract.spec.js --project=firefox --workers=1 -g "ordinary legend layout owns physical sample geometry and exact history|ordinary wrapped legend measures its scoped font and keeps the source label|legend layout without changing science or cold-cache ownership"`.
  - Final static gates: `npx jest --runInBand __tests__/dom/additionalLineControls.pathCompatibility.test.js __tests__/dom/toolbarOverflow.test.js __tests__/dom/workspaceToolbar.overflow.test.js __tests__/dom/workspaceToolbar.panelVisibility.test.js __tests__/dom/workspaceToolbar.xyUncertainty.test.js` passed 5 suites / 30 tests. `npm run test:inventory:check` passed (467 Jest files, 3315 Chromium tests / 439 files, 906 manifest files, zero legacy-unmapped); `npm run lint:ui`, `git diff --check`, and `npx eslint e2e/layout/toolbar.panel-transitions.spec.js e2e/layout/toolbar.overflow.spec.js e2e/helpers/graphPresentationToolbar.js e2e/cross-component/cartesian-axis-presentation.spec.js e2e/workspace/style-sync.contract.spec.js e2e/layout/legend.font-reserve-responsive.spec.js test-support/scenarioCatalog.js` passed. `npm run test:suggest -- --files e2e/layout/toolbar.panel-transitions.spec.js e2e/layout/toolbar.overflow.spec.js e2e/helpers/graphPresentationToolbar.js e2e/cross-component/cartesian-axis-presentation.spec.js e2e/workspace/style-sync.contract.spec.js e2e/layout/legend.font-reserve-responsive.spec.js test-support/scenarioCatalog.js` reported zero mandatory impact groups.
  - Final test SHA-256 prefixes: `toolbar.panel-transitions.spec.js` EF4F3F9D25A0BB1F; `toolbar.overflow.spec.js` 31B0D651462F35AB; `data-toolbar.same-component-activation.spec.js` E2165AA8598EDCA3; `data-transform-toolbar.visual.spec.js` 2EA0B1A3495C8688; `linked-transform-output.spec.js` D621C52142C83715; `format-toolbar.components.spec.js` F25CA945FA849BC8; `linked-tabs.spec.js` 9ED7BDD4878DE12A; `scenarioCatalog.js` F8AC51CE210A907D.
  - No production code changed in this continuation. Palette natural-scroll remains visually unqualified because both page and tray captures are white at deep scroll despite visible DOM and hit testing; row 36 stays OPEN. Row 37 stays OPEN because the linked Heatmap correlation result still fails its publication assertion, already recorded in `issues.txt`. Rows 29–34 remain OPEN for the unvisited owner/combined states listed in the matrix; TBG-3D and wider cold-reopen/native gates remain separate. Native READ/WRITE are inapplicable.
  - The owner/history Legend witness was rerun in Chromium and Firefox, 6/6 across Line, Scatter and Box. Row gap (10 px), sample width (32 px), text gap (16 px), matched markers, data/axis invariance, exact undo/redo, same-component peer isolation and workspace archive restore were asserted. All twelve owner/browser/state captures were visually inspected and retained in the [owner review receipt](../artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/legend/owner-spacing-2026-12-30/owner-spacing-review.json). Rows 32–33 include this evidence but remain OPEN for the conditional spacing/sample states named in the matrix; Frame remains open for chart-frame composition.
- **Stable responsive layouts · focused review** — Supersedes earlier inline marker policy and focus-driven folding. Wide measures the complete Layers state. Intermediate moves secondary options before primary editing groups. Narrow folds whole panels and keeps overflow navigation. Layout depends on measured content and available width. Fixed dimensions now lives in the shared size picker. Line declares the conditional connection slot so Global preserves both scope positions.
  - [Reviewed screenshots and logs](../artifacts/toolbar-body-grouping-2026-12-28/review/stable/) from ordinary Line at 1920, 1280, 540 and 320 px. Corrected focus retention on resize, 93 px scope movement and caption alignment. Preserved initial failures in check.log, final.log and verified.log, including outdated row counts, a timeout and the shorter Symbol menu fitting without scrolling. The scroll case now explicitly verifies both 400 and 260 px heights.
  - Chromium, npx playwright test e2e/layout/toolbar.overflow.spec.js --project=chromium --workers=1 with Line keeps the same controls and Line Layers reveals passed 2/2 (verified.log). Dropdown form reference passed 1/1 after updating its sizing assertions (reference.log). npx jest --runInBand __tests__/dom/symbolToolbar.numericFormatting.test.js __tests__/dom/workspaceToolbar.overflow.test.js passed 9/9 before final fit refinement. Scoped ESLint, npm run lint:ui, inventory and git diff --check passed. SHA256 prefixes workspaceToolbar.js 34ED65CE4390, symbolToolbar.js 907447B5C0F6, line.js 4EC74B7EBBA0, style.css 9859EF67CC35, toolbar.overflow.spec.js 8C851963BCD0.
  - Shared changes apply across providers. Final browser checks limited to Line. Other components, archive and history consumers not requalified here. No native changes. Keep remaining roadmap gates open.
- **Responsive follow-up · three requested checks complete** — [Screenshot index](../artifacts/toolbar-body-grouping-2026-12-28/review/qualification/index.md). Chromium, ordinary examples. Codex reviewed the shared workspaceToolbar.js fit and popup lifecycle and toolbar.overflow.spec.js. SHA256 prefixes 1BFAA903B21E and 8B5A254CA9E8. No changes to history, archive, rendering or native formats.
  - Under review/qualification, audit.log recorded a 21.42 px gap when document status changed height. The open tray now observes its toolbar border box until dismissal. Choice disclosures also drop the repeated parent caption. node review.cjs covered Data and a contextual Format target on all 11 components at 1920, 1280, 540 and 320 px. Reviewed rows and menu sheets. All 88 rows measured 70 px high. The 32 narrow disclosures passed Enter, Escape, focus return, attachment and overflow checks. Heatmap Transform retained 1.42 px separation in both header states. The seven-stop Palette screenshot now shows visible controls after scroll.
  - owners.log, npx playwright test e2e/cross-component/marker-paint-archive.spec.js e2e/ownership/component.persistence-matrix.spec.js e2e/ownership/component.same-type-tab-switching.isolation.spec.js e2e/layout/toolbar.overflow.spec.js e2e/layout/toolbar.panel-transitions.spec.js --project=chromium --workers=2 -g "fixed physical marker dimensions survive|declared mutations survive|same-component tab switching stays isolated|Heatmap Palette tray|Heatmap centered|Heatmap palette, font|numeric reference edit and history" passed 30/30. Includes both marker policy owners, inactive history, archive and peer checks. Started before presentation adjustments. Reran Heatmap Palette tray with header change regression, 1/1 passed (anchor.log). node history.cjs verified visible graph title bold, undo, redo and archive reopen in 11/11 after adjustments. Scoped ESLint and diff whitespace passed.
  - Bounded UI checks, not all graph modes, browser engines or combinations. Separate linked Heatmap correlation and 3D gesture issues untouched. No native scope.
- **31 December · Authorized defects and completion register update**
  - **P1 / row 37: implemented; targeted Chromium PASS.** The linked seed uses a compact Raw record; hydration expands its defaults and timestamp. The result gate previously rejected that representation, then rejected the default correlation method absent from compact config. The shared reconciliation now accepts only valid defaults, and the component and publication gate share the correlation settings normalizer. The untouched ZIP witness contained no correlation output, statistics or report in either linked payload or graph-config JSON; its live scene and report still existed. The corrected Log10 result, owner report, matrix labels and numbers matched the published payload after a source edit (100 → 2) and cold reopen, with independent Heatmap owner isolation. The fixed archive contains the labelled 38 x 38 matrix and complete report; 21 archived off-diagonal Pearson values were independently recalculated from the source CSV within 1e-10. Extended `e2e/workspace/linked-transform-output.spec.js` and the focused publication/persistence Jest cases; the official runners are still blocked here.
  - **P2 / TBG-3D: implemented; targeted Chromium PASS.** Grid clicks and short pointer motion preserved the clicked stroke; each 3D drag recorded one undo entry and restored the exact rotation on undo/redo. Box 2D passed the real-click comparison. Surface also passed capture loss, native Chromium touch cancellation, same-type tab switching during a drag and cold reopen. Test: `e2e/workspace/grid-rotation.spec.js`; shared unit contract: `__tests__/shared/plot3d.rotationGestures.test.js`.
  - **Prior receipts retained, not duplicated.** The 88 responsive layout captures, 32 keyboard dropdowns, all-component title/ownership/reopen checks, physical markers and custom palette editing are not open simply for lack of a newer run. The source ZIP omitted `artifacts/`, including the dropdown handoff, contact sheets and logs. The embedded receipts describe these checks but do not replace missing mounted evidence.
  - **Retirement BLOCKED.** Rows 29–34 retain the documented unvisited conditional combinations; row 36 passes the Chromium deep-scroll Palette visual witness below. The prior white screenshot was not reproduced; no runtime change was needed. The scoped toolbar review retained shared fit, popup and owner boundaries; no cosmetic change or unproven dead-code removal. Complete remaining zoom/edge/nested conditional checks only where the existing receipts do not already qualify them. Jest and Playwright Test packages could not be installed (`npm ci`: registry HTTP 403); browser evidence here used the installed Playwright driver and Chromium with local real vendors. Inventory discovery and inventory regeneration are blocked by the missing runners. Production bootstrap and changed JavaScript syntax checks passed. Native Prism READ/WRITE remain N/A: no native file model, codec, numerical method or camera mapping changed.

- **31 December follow-up / row 36: PASS (Chromium, 320 x 560).** From the ordinary example, select Values or Correlation (columns), reveal the painted color scale through the normal scroll path, click it, select Format, then focus Palette and press Enter. The tray painted at scroll offsets of 1373 px (Values) and 1497 px (Correlation), directly below its trigger (0.81 and 1.42 px gap) and inside the viewport with no horizontal tray overflow. The mounted rows were Color stops, Negative, Neutral and Positive, plus Color interpolation and Missing values in Correlation. Escape dismissed both trays and restored focus to Palette. Both viewport captures were inspected; the earlier white capture was not reproduced. This closes the natural-scroll visual witness only, not rows 29-34, zoom/browser variants or the official runners. [Values](../artifacts/toolbar-body-grouping-2026-12-28/review/palette-natural-scroll-values.png) and [Correlation](../artifacts/toolbar-body-grouping-2026-12-28/review/palette-natural-scroll-correlation.png).

- **31 December cumulative handoff / retirement remains BLOCKED.** The Chromium 149.0.7827.55 driver ran the installed `toolbar.overflow.spec.js` test bodies with independent assertions, not the official Playwright Test runner. Graph-title Text and Text style passed on Venn, Box, PCA and Scatter. Box and Scatter also passed Title position (automatic, mixed fixed distance, all centered and both axis outer-edge) at 320 x 560. Box and Scatter captures were inspected; these witnesses do not qualify the other owners or every state in rows 29-34. Other candidates were interrupted before completion. The dedicated `e2e/cross-component/toolbar-dropdown-owner-targets.spec.js` is already in the supplied tree; the focused Legend attempts did not complete (two navigation timeouts, then the serial Scatter run reached wrapped spacing but was interrupted before finishing Samples/Frame). No application defect is inferred from those incomplete runs.
  - The checked-in test CSV is refreshed using the repository manifest builder and CSV renderer, the unchanged list of 467 Jest paths from the checked-in inventory (all present and equal to the static Jest file count), and the current static E2E paths. All 908 generated entries map to scenarios. This is not a substitute for framework discovery or an official inventory pass. `npm ci` remains blocked by HTTP 403 for locked dependencies.
  - **Next on a dependency-enabled checkout:** run `npm run test:inventory:check` and `npm run docs:testing-inventory:check`, the three focused Jest files, then Chromium for `grid-rotation.spec.js`, the linked Heatmap lifecycle, and `toolbar-dropdown-owner-targets.spec.js` plus the remaining mounted-owner title cases in `toolbar.overflow.spec.js`. Close only the conditional states covered by inspected captures; obtain the original contact sheet or recreate its missing combinations. Retain the roadmap until Q1-Q3 and the applicable handoff gates are satisfied. The Git patch is cumulative against the original supplied snapshot.

- **Retire** — After completion, migrate any durable toolbar ownership or
  popup contracts to `ARCHITECTURE.md`, completed changes to `CHANGELOG.md`,
  and confirmed remaining defects to `issues.txt`. Update incoming links and
  remove this roadmap only after valid decisions/evidence are migrated.

- **31 December Windows receipt and 3D Grid follow-up.** The supplied Windows run passed 78 focused Jest tests, 49 official Chromium tests (including conditional toolbar cases), and production bootstrap. Both inventory commands stopped at invalid scenario ownership metadata. The two scenario classifications and checked-in CSV are corrected; all 908 entries pass the repository manifest validator. Focused real Chromium driver checks pass PCA Grid on rehydrated SVG and Scatter grid color repaint, payload, undo and redo. Rerun the two official inventory gates and the changed Chromium spec, and review the conditional visual captures before retirement. No native format or statistical semantics changed.
