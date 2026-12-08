# Independent Prism drug-response analysis-derived graph — 2026-11-13

## Structural implementation (bounded, source-preserving)

The independently authored atlas's standalone `drug-response.prism` and its merged-project copy contain one editable XY source sheet, one `TRNSFORM` analysis with `LOG10(X)` enabled and no Y transformation, and one downstream four-parameter nonlinear regression. The transformed graph has **two observed-series plots** and **two fitted-curve plots**, each bound to its own native dataset and plot-instance identifiers. The two original graph presentations belong to distinct workspace owners.

`prismSourceModel` remains the single native dataset/analysis/plot-occurrence authority. The parameter-only `prismAnalyses.planNativeXTransformGraph` verifies the original XY data shape, exact transform options, original/source and result dataset UUIDs, native plot input position/FenID, and the fit's input lineage. Unverified transformations or mixed native plots are rejected. No Prism-generated transformed observations, fit coordinates, numerical fit parameters, or cached statistical results enter Graphitix's computation state.

`tableImport` offers a **partial supported Scatter view** for the formerly unavailable transform-derived graph, while retaining an explicit nonimportable fit-overlay reason. It binds to the editable original source table and the native *derived graph* presentation. The normal Scatter owner creates an X-only read-only replayable AG Grid DataView using the existing shared `dataTransforms` engine. Y measurements and replicate gaps are unaffected. The two graph workspace tabs share only the intended canonical source dataset and retain independent owner presentation and DataViews state. For a multi-graph Prism document, workspace titles now follow original native graph names rather than duplicated filenames.

Base-10 transformations now use `Math.log10` (base-2 uses `Math.log2`) rather than generic log division where available, maintaining accurate powers-of-ten and avoiding unnecessary logarithms for typical use. Other bases retain the existing implementation.

## Verification

- Production Node atlas: 11 original projects, 44 graphs and 149 dual-verified native plot occurrences; 42 graphs have supported Graphitix view adapters (of which 2 are *partial, without saved fit overlays*), 2 intentional entered-error/odds-ratio exclusions. This is view-level support **not 42 visually faithful graphs**.
- Strict native contract on the standalone and merged drug-response files: all 11 transformed numeric X coordinates match original Prism-authored transformed native output; all Y replicate cells remain identical to the original input. External saved values are used **only by this offline test as an oracle**. Five synthetic invalid recipe/binding cases rejected.
- Real Chromium: import both graph workspaces with distinct native names; original Raw X `1e-10` vs computed `-10`; direct computed-grid edit blocked; edit Raw X to `1e-9` and obtain computed `-9` in linked derived graph without changing Y; no duplicate computed views; real Scatter SVG visible in both phases.
- Real `.graph` E4: actual checkpoint, archive serialize/parse, replace/reopen; two graph workspaces, source link and computed view identity preserved; selected AG Grid derived view and read-only status restored, result `-9`; switching to the reopened raw graph restores an editable `1e-9` source, and switching back retains the derived `-9` graph.
- Existing Node native binary/import, typed X, summary scope, numeric oracle, writer-candidate, derived-data and linked-dataset tests pass. Scatter and Heatmap Chromium regressions pass; Histogram Chromium rerun exceeded the test window and is not counted as passed in this delivery.

## Explicit limitations

The original Prism nonlinear regression is *log(agonist) versus response, variable-slope four parameters*, with a profile-likelihood confidence setting. Graphitix's existing verified native mapping covers a different raw-concentration 4PL equation; **the fit curve, parameter results, confidence intervals, and any original computed Prism numerical outputs are not imported**. Do not substitute saved Prism fitted curves for independently computed ones. Native source preservation/retention and source-preserving writeback require ordinary secure-origin browser storage and native GraphPad Prism E5 verification; the isolated Chromium inline harness cannot certify these. The regression engine and source-bound fit parameter mapping remain the next P0 development gate.

The test covers linked source edits and both graph owners but is not a complete cross-family geometry/pixel comparison, an all-settings tab isolation proof, or installed-Prism Open/Save As certification. All original Prism reference projects and PNG files remain outside the program release.
