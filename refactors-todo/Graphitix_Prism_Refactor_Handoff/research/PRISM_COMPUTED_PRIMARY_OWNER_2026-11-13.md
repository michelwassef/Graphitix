# Source-bound computed primary — acceptance evidence (13 November 2026)

## User-visible contract

- One shared editable native Prism source; two independent Scatter workspaces.
- Derived graph primary AG Grid shows `log10(X)` as a single **read-only** table; it does not create an editable Raw table plus a second transform view.
- Standard Residuals and Residual QQ AG Grid tables each have exactly one stable owner-specific identity.
- Source `X` and `Y` edits recalculate the derived data and the two independently recomputed fit overlays; no Prism saved result values are used.
- Archive-save and fresh reopen reconstruct derived primary data from source and recipe; read-only, fit and both graph owners persist.

## Root causes and shared fixes

1. The importer previously registered a canonical raw binding and then executed a local transformation DataView in the derived owner; the owner itself had no computed-source identity. `prismDocuments.js` now creates and validates a source-bound descriptor, and `linkedDatasets.js` projects the computed primary via `Shared.dataTransforms`.
2. Existing `dataViews.js` result publication keyed primarily on parent DataView ID. Stable computation keys now win over legacy source identity, without allowing duplicate keys or cyclic ancestry.
3. Native archive hydration previously assumed every linked tab's primary data was directly `projectData(canonicalSource)`. `graphArchive.js` now applies verified `binding.computed`, failing closed for unsupported recipes.
4. Scatter's 4PL initial guesses previously required an active secondary transform view; a computed-primary root bypassed that condition and worsened the first 4PL fit. The fitSpec now authorizes the native recipe only when the owner binding explicitly references the same transform analysis ID. The independently measured first-series Bottom estimate returns from approximately −6.057 (incorrect initialization) to −8.15279, agreeing with Prism −8.14947 (difference 0.00332). SSE again agrees within 0.00004.

## Test gates and limitations

`node scripts/test-computed-primary-contract.cjs` verifies strict recipe profile, one canonical source, propagated X edits, unchanged Y, stable diagnostic IDs, unauthorized edit and replacement rejection, root-view read-only persistence and five malformed/unsupported recipes.

`python scripts/test-prism-atlas-derived-xy-browser.py <external atlas directory>` uses the original independently Prism-authored drug-response project to verify import, graph rendering, source X/Y edit propagation, no duplicate Raw/transform views, strict read-only, one Residuals/QQ pair, two Graphitix-computed 4PL curves, independent numerical fit/SSE oracle and actual `.graph` archive save/reopen with new owner state.

Selected existing Prism analysis, native lineage/writeback candidate, linked-dataset and DataViews replay Node regressions pass. One older generalized Scatter Chromium regression stalled in the isolated browser harness and is **not** counted as passed. Full UI pixel fidelity, other native analysis families, profile-likelihood CIs, Electron and installed-Prism E5 writeback remain outside this validated scope.
