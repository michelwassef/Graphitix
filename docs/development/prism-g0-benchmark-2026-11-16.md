# G0 acceptance benchmark — original Prism projects (16 November 2026)

## Purpose and source

G0 is a reproducible *project-level* compatibility baseline, not a new importer and not a full-compatibility certificate. Work started from `graphitix-prism-roadmap-audit-reset-20261116-full-program.zip` and the **original** `Prism-compatibility-atlas-20261113.zip` seeds. Input project SHA-256 and native graph UUID are keys in the committed `prism-g0-evidence/g0-project-scorecard-20261116.json` and `.csv`. No native cached statistical results are imported to execute tests.

The existing production inspector (`scripts/audit-prism-compatibility-atlas.cjs`) now has a `--g0` mode; it uses its existing importer/semantic projection. The normal whole-atlas census remains unchanged. Live receipts may be applied only to an exact original-project SHA-256 and graph UUID. Duplicate, stale and logically contradictory receipts fail; E3/E5 cannot be inferred from generic descriptor recognition. The optional `--verify-g1` lane executes existing authentic numerical and mounted-browser tests and attaches their output and script hashes. It does not fabricate visual or native-writeback receipts.

## Audited scorecard

| Tier | PASS | FAIL | NOT_TESTED | Interpretation |
|---|---:|---:|---:|---|
| E1: structurally representable | 45 | 1 | 0 | Ten original Prism projects; 46 native graph UUIDs |
| E2: live source-bound owner and rendered graph | 12 | 0 | 34 | Only projects with grounded browser receipts |
| E3: independent *numerical and visual* Prism parity | 0 | 0 | 46 | Native numerical checks alone do **not** satisfy the combined E3 gate |
| E4: edit/recompute, same-component tab isolation, `.graph` reopen | 3 | 0 | 43 | Do not promote partial reopen cases |
| E5: genuine native Prism writeback/open/save/reopen | 0 | 0 | 46 | No Prism native application run performed |

**Successful authentic slices, with bounded evidence:**

- `user-confidence-bands`: native one-phase decay from **37 original observations**, profile-likelihood parameter intervals, computed curve and band; live source edit and `.graph` reopen. The native graph title `Data 1` is now preserved (see source fix). **E2 PASS; E4 NOT_TESTED** because this particular test does not establish isolation with a second Scatter owner. E3 not certified without independent visual comparison.
- `user-drug-response`, original derived graph `Transform of Data 1`: 2 series of source-recalculated 4PL fits, 4 profile interval bounds per series, source editing, two independent Scatter owners and `.graph` reopen. **E2 PASS; E4 PASS** for this graph. Numerical comparisons run against original Prism references in test-only code; normalized visual fidelity remains unverified, so E3 NOT_TESTED.
- `user-e-distances-copie`: four source-distinct XY owners (`Data 4`, `Data 1`, `Data 2`, `Data 3`) now pass SVG publication and native-source OLS recomputation in the previously failing forward activation order. A genuine browser source edit on **Data 4** changed its fit and left sibling statistics unchanged; the `.graph` archive reopens with all four sources, fits and observed settings, including the edit. Hence **all four graph UUIDs have E2 PASS; Data 4 alone has E4 PASS**. The other three retain E4 NOT_TESTED because none underwent its own edit/recompute cycle. An independent earlier after-fix reverse-order browser test passed; a later retry stalled in the browser harness without an application assertion, so only the forward-order run is hash-backed in the scorecard. No E3 or E5 claim follows from these tests.

- `portfolio-grid-lines`: valid native graph/analysis-only archive lacks any declared raw data sheet; `openFileCore` currently throws `Prism data sheet not found`. **E1 FAIL**. A correct implementation must represent this unsupported graph/analysis as opaque or structured failure, not invent original observations or load stored Prism results.

**Not certified:** ROC, Survival, mixed types and many other graphs retain E2–E5 `NOT_TESTED`. `user-example-prism-file-rich` and `user-figure-pnas` now have exact UUID-matched E2 browser receipts; the rich derived owner alone also has E4. Neither receives E3/E5; see [`prism-g1-rich-xy-2026-11-16.md`](prism-g1-rich-xy-2026-11-16.md). The badge is deliberately not upgraded without an exact graph-bound, reproducible G0 receipt.

The separately rerun existing **13/13** numerical jobs check a selected selection of methods and include an inventory-only job and a previously classified nonexact Dunnett T3 case. They do not turn 46 graphs into 46 E3 passes. Full installed Jest/Playwright were not run (`node_modules` unavailable); the individual Python Playwright Chromium probes above were run.

## This iteration's production change

**Previously confirmed single-graph title defect** in `js/shared/tableImport.js`: the rename path used native titles only when the project declared *more than one* graph. The importer fell back to `baseline` for the original single-graph `user-confidence-bands` file. It now uses the correct UUID-linked native title, or the sole graph title **only when there is no explicit graph UUID to resolve**. A mismatched UUID never picks the sole graph opportunistically. The existing one-phase browser test asserts the exact native title after real import. No new statistics engine or tab-state store was introduced.

## G1 publication root cause and correction (same-day follow-up)

The forward-order regression exposed a **shared live-workspace fast-path correctness error**. A pristine imported graph owner can have a mounted table and decorative SVG or `data-plot-notice` placeholder without publishing its actual plotted SVG. The shared DOM reuse check previously accepted the mounted workspace as initialized; Scatter's `hasRenderedGraph` also treated its placeholder notice as published even when its owner payload contained real paired XY data. The owner could therefore skip initialization and remain blank despite valid observations.

Changes are restricted to `js/main/domControls.js` and `js/components/scatter.js`. The live fast path now requires the owning component's publication predicate, rather than preview/dirty heuristics. Scatter accepts a notice as a complete graph **only for non-plottable data**; real XY source data require a published graph. No sleep, retry, global tab singleton or Prism-specific numerical change was added. A targeted Jest contract tests the false and true live-DOM reuse cases, but the installed Jest suite was not available locally. Actual Chromium is the executed integration proof.

**Current scorecard:** E1 45 PASS/1 FAIL; E2 12 PASS/0 FAIL/34 NOT_TESTED; E3 46 NOT_TESTED; E4 3 PASS/43 NOT_TESTED; E5 46 NOT_TESTED. All four XY graph owners still use the ordinary statistical engine. The previous red G1 *activation defect* is fixed; the broader rich-XY G1 native visual parity and genuine Prism writeback are still open.

## 16 November G1 rich-XY acceptance extension

The genuine rich XY project and four-graph PNAS project were now imported in mounted Chromium; the rich transformed graph now displays Prism code-2 power-of-ten numbering on a linear `log10(X)` coordinate axis. Scorecard E2 increased from 6 to 12 PASS; E4 increased from 2 to 3 PASS (only the rich derived graph was directly edited/recomputed/reopened). The original source graph E4 and every PNAS E4 remain untested. Complete E3 visual/numeric native parity and E5 native Prism writeback remain uncertified. See [`prism-g1-rich-xy-2026-11-16.md`](prism-g1-rich-xy-2026-11-16.md) for exact test scope, root cause and next cross-family annotation issue.

## Rerun

From the Graphitix root, with the extracted atlas path replacing `<atlas>`:

```text
node scripts/audit-prism-compatibility-atlas.cjs --g0 <atlas> --output g0-project-scorecard.json
node scripts/audit-prism-compatibility-atlas.cjs --g0 <atlas> --browser-receipt docs/development/prism-g0-evidence/g0-runtime-receipts.json --output g0-project-scorecard.json
node scripts/test-prism-g0-acceptance.cjs <atlas>
node scripts/certify-prism-stat-import-batch.cjs --atlas <atlas> --lane numerical --report g0-stat-certification.json
python scripts/test-prism-g0-multigraph-browser.py <atlas>/seeds/user-e-distances-copie/baseline.prism --order forward
python scripts/test-prism-g0-multigraph-browser.py <atlas>/seeds/user-e-distances-copie/baseline.prism --order last-first
```

The forward multi-graph test is now a **green** regression. Add `--lifecycle` to assert a source edit, sibling isolation and actual `.graph` reopen; individual E4 is credited only to the edited owner. Live Chromium tests currently require the same Python Playwright/system Chromium environment as existing repository probes; they were not executed on Windows.

## Next highest-value correction (G1/G3)

Do not reimplement OLS/4PL/decay/profile mathematics or add global tab retries. Use the now-green four-graph import as an always-on regression and extend the same **real project** E2/E4 measurement to the high-information `user-example-prism-file-rich` and `user-figure-pnas` graph families. Select the largest failing *user-visible* graph/source/derived presentation discrepancy, establish its ownership and native reference, and correct only the proven shared root cause. Separately, the E1-failing `portfolio-grid-lines` graph-only file needs an explicit unsupported/opaque project representation; never manufacture raw data or replay Prism cached statistics. E3 requires independent native visual **and** numerical comparison, and E5 requires an actual Prism application roundtrip.
