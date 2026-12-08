# Prism compatibility: independent source audit — 16 November 2026

## Mandate, baseline and method

**This is a documentation/measurement checkpoint, not a new compatibility implementation.** Source: `graphitix-prism-xy-uniform-multiy-20261116-full-program.zip` (SHA-256 `dcb37b47fc894832d26831c6095b28d9b9071ae40f41a5aaefe4f48257ddfaab`). Native atlas: `Prism-compatibility-atlas-20261113.zip` (SHA-256 `3fdc816b77b026c398a7408ef084f9e40f0871c217c797bdc193724ddb7d1944`). The archives were inspected directly; the source is extracted unmodified for the audit. Do not substitute earlier delivery summaries for the current program.

Read the live roadmap, `js/shared/tableImport.js`, `prismSourceModel.js`, `prismAnalyses.js`, `prismWriter.js`, `prismCapabilities.js`, relevant components, the native atlas summary, the production inspection script and its generated report. Re-executed:

```text
node scripts/audit-prism-compatibility-atlas.cjs <extracted-atlas-root>
node scripts/certify-prism-stat-import-batch.cjs --atlas <extracted-atlas-root> --lane numerical --report <output.json>
```

`audit-prism-compatibility-atlas.cjs` calls the shipping import inspector with `inspectPrismOnly`, `prismSemanticShadow`, and `suppressPrismBatch`. **It does not instantiate live graph owners or render every graph.** Its `importable` property is a *static descriptor classification*. Its `mapped` analysis flag means that a parameter candidate exists; it is not proof of runtime execution. The certification runner is 13 bounded jobs (one is parameter inventory; one explicitly permits nonexact T3), not 13 full statistical families or a full UI/end-to-end test suite.

## Reproduced results and limits

| Metric | Result | Correct interpretation |
|---|---:|---|
| Native atlas | 84 seeds; 282 variant receipts | 65 accepted-reference, 184 parameter-hypothesis, 27 saved-request mismatches, 6 native rejections; *not* 282 certified Graphitix successes |
| Audited source project files | 360 (84 seeds + 276 nonrejected variants) | Repeated modifications of related sources; do not use as independent family-count evidence |
| Native graph descriptors found | 893 | Structural inventory, not rendered fidelity |
| Descriptors classified importable | 728 | 165 unsupported projections; no automatic E2/E3/E4 inference |
| Native analysis definitions found | 460 | Repeated family/parameter variants |
| Definitions with parameter mapping | 174 | May explicitly be marked `unsupported` because owner execution is handled elsewhere or absent |
| Baseline seed projects | 84; 178 graph descriptors; 158 statically importable | 1 seed import failure; unique-case measure is more useful than variant totals |
| Numerical certification | 13/13 jobs PASS on this archive | Selected oracles plus inventory; no broad browser or native writeback proof |
| Full installed Jest / Playwright / Electron | Not run here | `node_modules` absent in release ZIP |
| Native Prism E5 writeback on this candidate | Not performed | Writer has bounded experimental capabilities, not near-perfect roundtrip certification |

**Confirmed import failure:** `seeds/portfolio-grid-lines/baseline.prism` is a valid ZIP with 35 members (`testzip` returned no error). Its `document.json` lists a graph and an analysis but has **no `sheets.data` declaration**. The shipping inspector throws `Error: Prism data sheet not found` in `js/shared/tableImport.js` (`openFileCore`). It therefore fails the entire project import. **Root-cause boundary:** assumption that every imported graph is backed by a declared raw data sheet. This does *not* authorize displaying the analysis-generated graph from its saved native results. The correct follow-up is a graceful, opaque/read-only graph-only project representation or an explicit structured unsupported state, not a fake source or cached-results graph.

**Unimportable graph categories (all 360 projects):** 77 graph/source presentation not representable; 54 analysis-derived graph dependencies not independently recomputed; 29 multiple-source tables without safe single-source projection; 4 externally entered estimates/limits intentionally excluded; 1 entered-summary graph intentionally excluded. These 165 blocked descriptors are not all bugs; several are intentional scope limits.

**Implementation versus importer classification:** the generic parameter-map table in `js/shared/prismAnalyses.js` deliberately sets `canConfigure:false` for `SIMPLE_LINEAR_REGRESSION`, `ROC_CURVE`, `SURVIVAL`, `TRNSFORM` and `NONLINEAR_REGRESSION`, even though bounded per-owner execution paths exist for some XY, transform and derived-graph profiles. Thus an atlas-wide count of `mapped` or `status:supported` is **not** an executable-analysis coverage percentage. A per-owner E1–E4 receipt is required; do not 'fix' the status mapping without reconciling the actual execution contract.

## Specific real-user fixtures reviewed

| Atlas seed | What static import finds | What remains to prove |
|---|---|---|
| `user-example-prism-file-rich` | 2 Scatter source descriptors; transform candidate mapped, nonlinear not certified | Full original source → transform → nonlinear fit/CI → graph → edit/reopen, without native-result reuse |
| `user-confidence-bands` | 1 Scatter descriptor, native nonlinear recipe not statically executable | Individual observations, fitted curve, interval, numerical and graph parity in one owner |
| `user-e-distances-copie` | 4 Scatter descriptors; 4 OLS parameter candidates; general map flags runtime-unverified | Full project import/engine/UI/save/reopen for all four analyses, not merely slope tests |
| `user-figure-pnas` | 4 Scatter graph descriptors; Spearman correlation descriptor not mapped through generic engine | Correct owning graph association, Spearman UI/results and replay across graph tabs |
| `user-orc6-roc-analysis` | 6 importable descriptors, 3 ROC parameter candidates flagged runtime-unverified | AUC, limits, individual curves, source edits, tab ownership and archive replay |
| `user-survival-baseline-20261026` | 1 Survival descriptor, mapped-but-not-executable in generic audit | Survivor/event semantics, curve and inference on fresh owner and reopen |
| `user-multiple-graph-types-merged` | 19 descriptors statically importable, mixed Row Statistics/transform/nonlinear ancestry | Cross-component graph/layout owners, transforms and independent replay (excellent regression corpus) |
| `portfolio-combine-graphs-in-layout` | 2 raw graphs importable, 2 derived/multi-source graphs not | Layout/source-link coverage without invention of computed values |

## Architectural diagnosis

1. **Reader/identity foundation is substantial:** `tableImport` uses existing `prismDocument`, `prismSourceModel`, `prismBinary`, `prismGraphSemantics` and owner projections. Do not start a new parser, duplicate source identity, or introduce an alternate graph renderer.
2. **Scientific computation is deliberately component-owned:** `prismAnalyses` validates source UUIDs and native options; Box, Scatter, Line and Heatmap engines compute independent results. This is the right boundary. Current controlled uniform multi-Y OLS is meaningful but has **no native multi-Y numerical oracle or full mounted multi-Y `.graph` gate**. Preserve fail-closed pairing/replicate behavior.
3. **Generated graphs are the real integration bottleneck:** source, transform, analysis, computed view, curve/band, owner revision, and graph style must remain connected; passing parameter tests does not prove the resulting *project* is useful.
4. **Reopening and owner isolation remain unevenly certified:** genuine Scatter/Heatmap lifecycle evidence exists; extensive Box family parity is primarily numerical/source-level; not every cross-component or multi-Y E4 receipt is present. Do not generalize one smoke test to all owners.
5. **Native writeback is bounded:** `prismCapabilities` identifies an `experimental-writeback` profile; `prismWriter.compileSemanticEditCandidate` returns `candidate-uncertified`, explicitly E5-not-performed, and limits owner/field/profile. Safe ZIP preservation and codec readback do not prove Prism accepts a modified rich project.
6. **Roadmap/presentation drift is a real process defect:** the pre-audit entrypoint/roadmap contain overlapping 'latest' sections and superseded tasks; the 313 KB chronological progress file mixes historical checkpoints. These invited repeated small batches while the same 3/20 broad C-checkpoint count remained unchanged. Preserve old findings as history but keep *one* short active plan and *one* current acceptance scorecard.

## Overall finding

The code contains authentic, worthwhile Prism import work. The weak point is **demonstrated project-level compatibility, not the absence of yet another layer of statistical-option mapping**. The immediate priorities are end-to-end rich XY/source-derived graphs, a representative Box statistical project, mounted multi-component E4, and bounded native saveback E5. Do not claim near-perfect compatibility from either `728/893` or `13/13`. Avoid one-option releases unless a concrete target-project failure proves that option is the blocker.

The companion `prism-compatibility-atlas-seed-scorecard-2026-11-16.csv` is **static triage evidence only**. The source report can be regenerated with the existing audit command; no application engine or user data were modified in this review.
