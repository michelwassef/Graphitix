# SG04 XY graph presentation integration — 11 November 2026

## Scope and root cause

The previous SG04 Line/Scatter integration shared imported axis settings but left
native graph visibility and normalized series colors/markers separately implemented.
In particular, Line honored the decoded `style.legendVisible` value in its owner
controls while Scatter applied only native grid/frame checkboxes and retained the
existing data-aware legend policy. Consequently, an explicit native hidden legend
could be shown again after import, tab activation or `.graph` reopen.

## Production changes

- `Shared.prismSemanticProjection.projectXYGraphVisibility()` returns a frozen **partial**
  visibility patch. Native grid flags are collapsed only when X and Y agree; asymmetric
  native grids remain unrepresented rather than being misrendered by a single toggle.
- `readXYGraphVisibilityOwner()` uses actual owning controls, not the intended patch,
  to produce E2 matching/mismatch receipts and an explicit asymmetry diagnostic.
- Scatter now applies explicit native legend visibility to the active owner only,
  records it as a tab-scoped explicit override (`legendUserOverride=true`,
  `legendAutoHidden=false`), and persists the same policy in inactive owner payloads.
  This prevents the data-aware auto-hide/show policy from overwriting native intent.
- Line applies the same common visibility patch to its already-authoritative owner
  controls and independently reads it back. Its component-specific layout controls
  and 3D behavior are unchanged.
- `projectXYSeriesAppearance()` shares **conversion** of Prism shape, size,
  fill/outline, opacity and line properties. It does not create a second series
  registry: `Shared.datasetPresentation` remains authoritative for occurrence ID;
  Line and Scatter retain their own distinct owner-state/palette representations.
- `tableImport.buildPrismFieldFidelity()` now includes the explicit native
  `graph.legendVisible` field and matches its owner readback; the visibility-only
  native graph does not get dropped by the style-presence predicate.

## Verification evidence

- Nine new Node contract tests on existing independently authored native Prism
  fixtures: explicit hidden/shown legend, grid/frame booleans, asymmetric/absent
  grids, corrupted owner readback, native style normalization and repeated IDs.
- The previous seven SG04 XY axis-owner cases and focused binary, source, semantic,
  analysis and Scatter regression scripts still pass.
- Live **in-memory Chromium** imported `linear-replicates-individual-1715.prism`
  (legend false) and `scatter-graph.prism` (legend true) into separate Scatter tabs,
  verified actual control checks, canonical owner runtime, payload config, retained
  plot-ID style keys and SVG existence, then switched both tabs successfully.
- Native `line-graph.prism` imported in a third tab with frame=false, grid=false,
  legend=true and an SVG. A real `.graph` archive roundtrip retained the three
  imported tab payloads including both distinct Scatter legend-override policies;
  the first reopened Scatter tab was independently rendered with the expected
  legend value. A full three-tab post-reopen UI traversal stalled in the isolated
  harness; **do not claim that full E4 UI matrix passed**.
- `e2e/prism/prism.xy-presentation.spec.js` adds the normal runner contract for
  same-type Scatter tabs, rendered SVG presence, plot style keys, archive reopen,
  and a Line control smoke. It is **not executed with the installed Playwright
  Node runner** here (node_modules absent).

## Explicit limitations

1. Graphitix's combined show-grid control cannot represent independent Prism X/Y
   grids. This is a shared UI/model capability gap, not a decoder bug. Preserve
   native grid axes and mark asymmetric projection unsupported until the app has
   true independent grid controls across appropriate Cartesian components.
2. Native font evidence is still mapped through existing `tableImport.resolvePrismFontStyles`
   and component-specific `fontControls`; no new typography E2/E3 certification.
3. A present native plot ID and a display label are not interchangeable. The
   shared appearance conversion does not resolve remaining Line legacy
   name-based color/group-shape fallbacks. See the preexisting C06 issue.
4. E2 means matched owner readback; SVG E3, complete `.graph` E4, Prism-native
   writeback E5 and Electron must be certified independently. No writer privilege
   changes were made in this phase.

## Next assignment: SG04.3 / SG05

Implement independent per-axis grid ownership only after checking existing
component controls/renderer parity. Then certify title/tick typography and legends
with real DOM/SVG evidence across ≥3 Cartesian families, using one cross-component
source-to-owner field plan and distinct family-specific adapters. Avoid adding
another mutable graph state or replacing `datasetPresentation`. Verify multi-source
plot identities before claiming whole-graph parity. The independently-scoped C09
statistical recipe execution work can proceed in parallel.
