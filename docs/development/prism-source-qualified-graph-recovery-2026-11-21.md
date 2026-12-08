# Prism source-qualified graph recovery — 21 November 2026

## Scope and engineering decision

A stricter shared Prism admission boundary rejected 17 previously defaulted native graph instances. They consist of two recurring recoverable representations and one nonlinear graph with an as-yet uncertified fit recipe:

- Fifteen Prism-controlled project variants contain the **same native Column marker-only graph UUID** `0646A988-4455-45DC-833B-2D62F759EDBB`. Source-backed series are connected to six implicit numeric row positions, **without connecting lines**. The existing Graphitix Line/implicit-X projection can represent them without transposing, copying, or rewriting raw source observations. The admission predicate requires verified series identities, mark visibility, connection state, native plot semantics, and the numeric row-position axis. It does not recognize this representation from a graph header alone.
- A genuine native XY graph, UUID `A1ECF6E5-64DF-4C08-9E54-086F098C15F1`, has one source dataset `DA6EB78B-989E-4867-9B1E-414E870AB0A6` and one derived line result from SIMPLE_LINEAR_REGRESSION analysis `C4FCC11F-8CC4-4056-8638-348C779BBB7E`. Native plot order differs from source table input order. The importer now verifies both plot identities, presentation styles, exact source-cell map and a runnable unweighted OLS native recipe, then uses existing Scatter analysis execution to **recompute** the fit from the six original observations. Native fit values and cached statistical results are never imported as observations.
- `testnew.prism` graph `A127EB19-7B33-449C-B679-454FEE6E0D9C` combines two raw observed datasets and two 4PL-derived curves. Its active raw-X 4PL optimizer, profile-likelihood CI and associated native settings do not yet have an exact, validated import contract. This remains **unsupported**; presenting only raw points would misrepresent the Prism graph.

## Production architecture

Only `js/shared/tableImport.js` changes in production. The existing `prismSourceModel` graph/plot identities, `prismBinary` record schemas and `prismAnalyses` owner-bound OLS validation remain authoritative; no new parser, adapter component, or rendering layer is introduced.

1. `inferPrismPreferredGraphType` recognizes the native Column marker-only representation only after confirming the source/plot/axis evidence, and returns the ordinary Line component.
2. `validatedNativeOlsGraph` binds one source plot and one derived OLS plot through verified original UUIDs, series styles and source table ownership. It validates a native OLS recipe against the exact original source-cell matrix **before** granting the native graph editable admission.
3. `projectPrismDerivedXYSeries` maps observed native graph input IDs to physical source-view indices without assuming that fitted results appear *after* observations. The same source-owned style projection works for earlier transformed-XY imports and the recovered OLS graph.
4. Scatter's existing native analysis bridge and statistics engine recompute the OLS curve using live Graphitix observation state. Unsupported native ancillary confidence reports remain deferred. Original Prism provenance is preserved independently for saveback validation.

## Additional Prism-authored resave evidence (22 November 2026)

The developer's latest `two-dataset-baseline.prism` is a genuine Prism-resaved variant of the same two-graph fixture. Prism changed the document's last-selected graph and encoded the marker-only Column series with presentation flag `0x0040` rather than `0x0000`. Native source/plot identities, marker-only connections, symbol visibility, and the implicit 1–6 row-position axis remain consistent. The same source-qualified predicate accepts either verified bit pattern, while an unrelated `0x8000` flag is rejected by a synthetic negative control. The associated integration test explicitly selects the categorical graph UUID, rather than depending on the saved active Prism family. Neither original graph nor the user's resaved fixture is modified by this patch.

## Verification

**Native fixtures:** all fifteen controlled/saveback Column variants are admitted as marker-only Line graphs; source data and graph UUID are unchanged. The XY OLS graph is admitted with the observed plot style and six source observations, and its native linear-analysis identity is retained. Three synthetic negative controls—unsupported constrained OLS, missing analysis recipe and damaged 0x8028 plot record—fail closed in both inspection and direct editable import. The native 4PL graph stays unsupported.

**Corpus regression:** 152 available bundled Prism projects, 197 compared views against the immediately preceding strict-admission release. Exactly sixteen known views change: the fifteen Column variants and the single OLS graph; zero inspection failures and no unrelated classification changes. This is a **bounded fixture corpus**, not the full historical 360-project Atlas or native-image parity test.

**Calculation:** Existing native XY OLS oracle regressions pass: n=6, slope 15.25, intercept 9.3333333, R² 0.9112653. No saved Prism fit data were substituted.

**Browser:** Real Chromium rendered the Column graph's 12 unconnected markers and the XY graph's six observed markers plus computed regression line. Because local network navigation is blocked in the test environment, Graphitix's complete bundled runtime/CSS were loaded into a browser document for this E2 capture. The screenshots are genuine application SVG output, not diagrams or traced images.

**Other regression checks:** shared admission, canonical-owner projection, source-identity, XY analysis plans, Grouped presentation and native source/save coordinator contracts pass. The semantic shadow test was updated to require a genuine read-only source/plot receipt for the newly admitted OLS graph; its fitted-result plot remains outside the observation/style projection.

## Outstanding certification

- E3: matching Prism-produced reference images for the exact Column graph identity and this OLS fixture are needed for definitive visual parity of frame, fonts, labels, spacing and symbols. The Graphitix screenshots are supplied for manual comparison.
- E4: fresh-page `.graph` save/reopen and mounted-tab isolation were not separately executed for **these two recovered graphs**; generic owner and persistence regressions passed.
- E5: native Prism application saveback/open/readback of newly edited instances was not certified. Graphitix retains the original native provenance and its existing typed writer restrictions.
- Nonlinear 4PL: exact raw-X fit/optimizer/inference re-execution remains unsupported. Do not represent the graph as recovered until it can reproduce both native curves from source data with validated statistics.

## Reproducible tests

Run `npm run test:prism:source-qualified` from the project root. The committed fixture files are original Prism-authored projects; corrupted versions exist only as transient in-memory negative controls.
