# Prism encoding audit · 12 December 2026

**Keep the ownership and transaction model. Change how the team proves what each setting does.** In eight controlled projects, Graphitix identified all 301 plotted series in 96 classic graphs. It identified the data in 44 of 45 rejected graphs. Rebuilding the parser would miss the main problem in this set.

[One-page visual audit](../../artifacts/prism-model-review-20261212/Prism-audit.html) · [Roadmap reviewed](../../refactors-todo/prism-native-object-transaction-roadmap-2026-12-04.md) · [Existing register](prism-graph-type-and-feature-gap-register.md)

| Priority | What the files proved | Recommended roadmap change |
| --- | --- | --- |
| First, fix a silent error | The original Box file shows 16 outliers in Prism. Graphitix originally showed all 100 points in both formats. Selecting **Outliers** gives the exact 16 values. | Both imports now show the exact 16. Continue visual checks under P0 / F-11. Keep export blocked until both are correct. |
| Next, group related work | Eight blocked heatmaps use the median of eight observations per cell. Initial same-range palette candidates reproduced the observed colors; independent changed-range tests rejected the perceptual candidates (#2844), while the four simple ramps retain 416/416 qualified predictions. Exact general interpolation remains open. | Bring T-13 into B-06 as one ordinary Heatmap feature with eight references. Keep the linked raw data editable. |
| In parallel, strengthen analysis checks | In 41 of 145 edits, result tables changed while all results summaries stayed identical. | For A and D, compare actual table rows, curves and labels across all affected analyses. Reuse the same source and dependency checks across edits. |
| Before widening axis edits | Each end of a Y axis can be fixed separately. One stored log-base value had no effect when changed alone. | Separate the two ends from tick spacing in C-02. Keep uncertain combinations blocked. |

**Scope.** These are measured results on selected files. The new writes were experiments on copies in desktop Prism build 10.1.2. Graphitix has no new export permissions. Keep the existing ordinary-feature, review, visual comparison and release gates.

<details>
<summary>Implementation and remaining checks · 12 December</summary>

- The roadmap now requires predictions before held-out checks. Replay existing native comparisons with `python -B scripts/generate-prism-compatibility-atlas.py --phase effects --output <Atlas directory>`. The JSON report separates unchanged resaves, summaries, bindings, sheet owners, missing evidence and storage changes. Compared all 145 parameter edits by hash and effect against the earlier audit plus seven source edits (152 total, no missing summaries or CSVs). The catalogue retained 561 identical rows. Inspect `replay.json` and `verify-replay.log`. No desktop rerun or production cache change.
- Reviewed the shared reader, table admission and Boolean-only codec guards. The Column 313/317 selector now drives both settings. The 126 supported probe rules match before and after resave. Mixed or unknown rules are refused (`read-49278.json`). The 97 original decisions were unchanged at the selector step. The Box flip now resolves its frame before rendering. Initial fractional drift and broader failures are preserved in `box-pw.log`, `local-j2.log` and `strict-j3.log`.
- Reviewed ordinary Box, picker, legend, canvas and batched SVG paths. Native codes 11/12 use Cross/Plus. Codes 30/36/31 use Circle with dot, Square with dot and Circle with cross. Unknown outlier shapes block import. F54790FC originally lost 186 visible marks despite having interaction nodes. Compared `held/longPct-a.png`, `after-longPct.prismlong.png` and `fixed-longPct.prismlong.png` directly. All 17 groups now visible, 1,054 outliers including 186 centered shapes. See `verifySymbols.log`. Initial long imports exceeded the probe wait, progress captured separately. Compared D18406DB (108 outliers) in `held/pct-a.png` and `after-pct.prism.png`. Compared both original native images with `after-base.prism.png` and `after-legacy.pzfx.png`. Reviewed `wide.png` and `narrow.png`, controls reachable. Full visual READ blocked on spacing, weights, framing, missing title and comparisons. WRITE unchanged and unqualified. No authorization from synthetic probes.
- Local fingerprint `implementation-hashes.json` SHA-256 cb4a3c35c8dea2f581b9935cd4ac26ce1a81c14a0da1d2d6181d3768bf7679fc. `npm run test:inventory:check`, ESLint on listed JS, `git diff --check`, `npm run test:prism:binary` (34 plus integration) and `npm run test:prism:admission` (35 PASS lines) passed. Replaced four stale Grouped refusals with specific orientation, arrangement and connection checks after verifying pre-change admissions and existing mounted contracts. With private witnesses required, `npx playwright test e2e/prism/prism.percentile-whiskers.spec.js --project=chromium --workers=1` passed 2/2 including cold archive, observations and paths. Jest legend suite passed 52. Focused tableImport.prism tests matching `maps native marker code|whisker|Box selector` passed 19 (316 excluded). Earlier broad runs remain nonpassing (671 passed, 4 timeouts, 18 skipped and strict 676 passed, 8 timeouts, one mismatched ANOVA reference editing row two instead of row one). No broader certification. Ordinary centered-symbol editing, history, peer isolation, cache and cold reopen still need qualification.

</details>

<details>
<summary>How to shorten the existing roadmap</summary>

The original and revised deep models, V3 reconstruction, semantic graph contract and Atlas source model already describe ownership, competing copies of a value, controlled edits and independent verification. Their useful ideas reached parts of the code. Application is uneven.

- **S0.** Before choosing work, identify the actual object, source, analysis and user-visible consequence. Compare the original with an unchanged desktop resave. Record which fields might control the result, the proposed value and what would disprove it. Use copies for conflicting-field experiments. Predict a second project or a combination before opening it.
- **S1–S5.** Extend the existing shared reader and writer around the same verified field locations. Describe separately what activates a feature, what supplies its value, what gets regenerated and what must be preserved. Only map combinations that ordinary Graphitix supports. Distinguish an independently authored file from an edited test copy. Use real edits and cross-application comparisons in each direction.
- **S6–S7.** Store the prediction, counterexample, scope and outcome in the existing register. Reuse the same analyzed source for unchanged cases. Group by transport, record layout, source roles, output membership, affected owners and cache state. Keep distinct edit, mixed, dormant, negative and independent witnesses. A matching picture alone cannot establish storage or future behavior.
- **Queue.** Keep the P0 hold and all unresolved XY, shared geometry and history prerequisites. The rank 2 entry ends with a search for a Line witness even though #2306–2340 already describe connected Line cases. Use those cases for their specific remaining failures. Seek independent references for qualification. Keep D-02 structural changes and original-file save deferred. Move the long rank 2 chronology to evidence and keep just the current blocker and next test in the queue.

Actual reuse opportunity: the 145 Atlas edits have 27 distinct seed/analysis targets in 24 projects. The audit built 24 source indexes. Comparing retention, changed result owners, changed sheets, bindings and membership split the 27 targets into 53 observed outcomes. Cache the setup, retain all 145 checks. These counts do not estimate project duration.

</details>

<details>
<summary>Proof 1 · What is sound and where the current model stops</summary>

Local evidence below is under `artifacts/prism-model-review-20261212/`. The current checkout was already modified. HEAD was `d1739e62f59b6a2f859f98f6193251829c9b334c`. See [source hashes](../../artifacts/prism-model-review-20261212/sources.json), SHA-256 `4b639cd93530d3b54e74c3505fc5d6497b5bb91e36105f83257a30269648f3c5`.

- From [the handoff](../../refactors-todo/Graphitix_Prism_Refactor_Handoff/00_READ_FIRST.md), rechecked the V3 toolkit against today's fixtures. 227 files, 350 graph sections, 4,274/4,274 expanded drawing coordinate and state pairs matched. All 346 checked axis-reference vectors matched. Five diagnostics across four sections are retained in `v3.json` (sparse PZFX and three summary sections). They limit the old checker's assumptions. The three historical summary versus log-base conflicts remain.
- `prismBinary.parseOuter` already follows record lengths and nesting. `prismSourceModel.buildModernIndex`, `resolveGraphLineage` and `resolveGraphPlotOccurrences` verified 301 identities in 88 source and 8 derived graphs. The remaining graph is a different serializer, MVGraph 87040230-862E-48DE-8C2C-93AE74B5577F. Keep it separate. The eight `Documents/all-graph-types` files gave 52 admitted and 45 rejected in fresh Chromium inspection. These counts describe admission, not rendering. See `graphs.json` and `admission/results.jsonl`.
- Re-ran `scripts/infer-prism-atlas-rules.py` on 84 seeds and 276 variants (6 native rejections excluded). Its four numerical candidates are two copies each of the same Y bottom and top values. None grants edit authority. The tool groups enum observations by literal graph member and path, numeric observations by normalized path. Group by verified object role and layout, keeping exact IDs for checking. Add activation and conflict probes before fitting more values. See `inferred.json`.
- Keep the physical source proofs in `prismDocument`, owner separation and typed admission in `prismCapabilities`. Preserve the existing `prismAnalyses` calculation and `prismWriter` owned cache policies. The experiments concern interpretation and evidence. They do not justify bypassing any of those checks.

</details>

<details>
<summary>Proof 2 · Box whiskers and points</summary>

Original `Documents/Box and whiskers graph/Box and whiskers graph.prism`, SHA-256 `7794e32f66abc3b3c7693adb56cd9bf2916419673c17e512a22b4a68fb69fe4e`, graph `A0BC1044-98F8-46D1-837E-CC35EBE5B609`. Its sibling PZFX, template 0 graph 0, SHA-256 `daf96c1ae6726247a7e9227ba5c1bc7567596549b126214d6142f9468b9f222c`. Originals untouched.

Unchanged modern and legacy copies produced identical native images on open and after desktop resave, with 16 red marks each (see `originals/`). The mounted graph and ordinary PNG download agree. Both imports chose overlay. Manual Outliers selected all 16 independently calculated outliers. Marker size, frame, zero line and spacing still differ. See `isolate/base-a.png`, `initial.png`, `legacy.png`, `manual.png` and `mounted-49260.json`. Before this change, `e2e/prism/prism.percentile-whiskers.spec.js` checked the rule, paths and transitions but missed the observations painted. The updated check includes their exact values.

- Before correction in `prismBinary.js`, `extractBoxWhiskerRules` used style 009C +24/+105. `extractColumnPointModes` recognizes only 0 and 6 at +125. Other values yield no preferred mode, passed through `tableImport.js` to an overlay in this case. `prismCodec.js` limits the visibility write to Boolean profiles. Preserve this guard. A blind change of +125 to hide points can change the whiskers too.
- On four horizontal groups, changing +24/+105 together to 0 or 1 left native pixels unchanged. Holding those two at 2 and changing only +125 produced the outcomes below. All offsets are relative to the verified object payload, never absolute file positions.

| +125 | Observed endpoints | Red symbols in 4 × 25 observations |
| --- | --- | ---: |
| 0 | Min and max | 0 |
| 1 | Extreme observations inside 1.5 IQR fences | 13 |
| 2 | 10th and 90th percentiles | 16 |
| 3 | 5th and 95th | 8 |
| 4 | 2.5th and 97.5th | 0 |
| 5 | 1st and 99th | 0 |
| 6 | Min and max | 100 |

Codes 4 and 5 were indistinguishable from 0 with 25 observations. Larger samples separated them. In independent vertical `DNA-methylation-fractions.prism` (D18406DB-C25F-4AE7-AF1B-E7B9ACACA9F5, 125/150 observations per series) and log2 `testnew2.prism` (F54790FC-AAFD-4738-A982-87B9FCFDE845, 17 × 315), the same location controlled the endpoints in 313- and 317-byte styles. Mixed [0,1,2,0] on the first file produced nine outliers. Recompute from the source with the existing Prism percentile convention, clamping the zero-based rank (n+1)p−1. Across 41 measured probes the 432 native PDF cap positions differed from calculation by at most 0.125 pt, including the reopened copies. These are repeated measurements on selected profiles.

For codes 0–2 on deliberately conflicting and control copies, the pre-change reader matched 63/126 plot rules before resave and 99/126 afterward. +125 predicted 126/126. This is a stress test, not a population error rate. Some desktop saves repaired the other fields, some preserved disagreements. In both vertical files Graphitix changed from range to percentile after desktop resave while Prism drew identical images. The graph-wide rule in `tableImport.js` cannot represent mixed per-plot choices. Use ordinary outlier display for supported uniform cases. Require independent authored evidence, exact scope and shared ordinary support before admitting other codes or mixed modes.

See `desktop.json`, `reader.json`, `mounted-49253.json`, `mounted-49254.json` and `mounted-49255.json`. Use only the exact graph IDs above. The initial `transfer` experiment also changed sibling binaries and is excluded. Its replacement `held` changed one graph, preserved all other candidate members, and matched every sibling binary to the no-edit desktop resave. The first large-file mount selected a sibling, corrected by ID in run 49255. Initial download attempt 49259 lacked the standard file-picker override, corrected in 49260.

</details>

<details>
<summary>Proof 3 · Independent axis controls</summary>

`prismBinary.extractAxisRanges` already favors the settings record in the measured layout. It accepts both limits automatic or both fixed. `prismCodec` writes both mode bits together. The new finding is which bit matters at each end.

- For the primary Y axis, changing 8025 segment +10 alone reproduced a new maximum when already manual. The 0017 summary +24 alone failed. In automatic mode the segment needed 00A5 +4 bit 0x08. For the minimum use segment +2 and bit 0x04. Preserve other bits. On Column Scatter, Area Fills and Rainbow Scatter each correct single bit reproduced the native reference and the opposite bit reproduced baseline at both ends. Two already-manual projects tested upper limits. Across 65 control and trial runs every image matched the recorded reference or baseline after reopening. This includes the discovery cases. These scripted references set limits, not independent manual edits of each flag.
- With a Column upper limit of 280 the visible native image matched even with stored interval 50 versus 100. Keep automatic tick generation separate. Do not equate stored interval with visible spacing. The experiment does not prove subsequent data-edit behavior, segmented axes, log limits, legacy profiles or a general tick algorithm.
- In the matched repository Box log10 and log2 pair, changing only 00A5 +66 switched to the opposite reference in both directions. +64 alone and 0017 +46 alone did nothing visible. The contradictory values survived saving. In `line-exchange-native.prism` the duplicated base codes won over summary 0 and changing +7 alone did not change pixels. Keep writing consistent copies and rejecting unverified conflicts. See `desktop.json` under axis and `limits.json` for hashes, data, exact graph IDs and controls. In `bounds` and `lower`, suffix 74 forces bit 4, 138 forces bit 8, 10 sets both. These suffixes name experiments.

</details>

<details>
<summary>Proof 4 · Eight Grouped heatmaps</summary>

`Documents/all-graph-types/Grouped.prism`, SHA-256 `76bf8fa645841e9f6d4e1cba9d65b9d3116b1c6447a66bbdc44329639d4ddaeb`. Graphs 22–29 share table `0E1142BB-3677-4E40-A3AB-EC8D3B4C3835`. The current reader rejects all eight. `prismDerivedHeatmap.js` handles a separate correlation-analysis workflow.

- Only these eight of 45 graphs contain 80F4. All four source datasets match. The 124 decoded named properties were identical across palettes. Under 80F4, swap 00FE bytes [4,12) and 00F5 [12,40) between successive palettes, wrapping last to first. This leaves object identities intact. All eight edits reproduced the entire matching native PNG, including legend, on open and after desktop Save As/reopen. The other 37 graph binaries matched the no-edit resave. Header 009E +124 alone reproduced zero target images. 00FE alone reproduced six. Gray and blue both use (0,0) and need the color information. This is a sufficient field set for these cases, not a minimal universal palette definition.
- 00FE word pairs in order were Viridis (0,8), Magma (0,5), Inferno (0,6), Plasma (0,7), gray (0,0), blue (0,0), double gradient (1,1), rainbow (4,4). One additional combined edit changed just Viridis to Plasma with new raw observations. All eight images matched their intended counterparts.
- A mean-based prediction failed. Raising the largest B observation from 14 to 30 left the median at 10.5 and color fixed. Replacing the eight C observations with six 7s and two 15s kept mean 9 but shifted median 9→7. Only C changed color on that row, in all eight graphs. A new copy moved all 16 medians by five positions with different means in every cell. Each of 128 PDF fills matched the predicted original color after reopening. This tests median-based reuse of known colors. It does not derive interpolation for arbitrary new values.
- Next evidence needed is a separate authored project, different group sizes, missing and excluded values, scale changes, labels, cell statistic options and palette interpolation. Use the ordinary linked computation and Heatmap controls. Keep the 8 raw replicates editable. Do not collapse the source to 16 cells.

See `heat.json` for eight exact IDs, saved fields, raw input effects, reference colors and hashes. Files are in `heat/`, `cells/` and `median/`. 56 rendered graph pairs include controls and combinations. No Graphitix heatmap import or native-copy acceptance is claimed.

</details>

<details>
<summary>Proof 5 · Analysis results and file identity</summary>

Re-read the 145 Atlas parameter interventions with project and receipt, across 24 baselines and 20 analysis classes. Compare each to the corresponding no-edit desktop resave, then follow each analysis result view to its sheet and current table. Compare parsed CSV fields on common sheet IDs. Track added or removed sheets and changed bindings separately. Original versus no-edit controls had zero result JSON or CSV differences.

- 138 requested values survived. Seven did not. One reverted option still changed results. Require both the requested setting and the expected output.
- The current `prismSourceModel.dependencyImpact` included every owner of the 128 changed common-sheet CSVs and all 70 changed results JSONs. It predicts what may be affected. It does not say every descendant must change. Seven cases changed sheet membership and 31 changed dataset bindings, counted separately.
- 108 edits changed table content. In 41 of them across eight projects **all** results JSONs stayed equal. In two further cases only a downstream analysis JSON changed. The Atlas generator's `resultsChanged` examines the edited results JSON. Supplement that measure before using it to choose cases. For `portfolio-column-scatter`, enabling median expanded the report from 5 to 9 rows and added medians 47, 87 and 53. In `user-e-distances-copie`, disabling Y confidence removed the intercept interval. In `portfolio-dose-response-curves`, disabling X transform changed four tables and a downstream fit while the transform's status remained valid.
- 500 common sheets changed physical table ID across the desktop comparisons. 372 kept the same CSV content. 134 remaps belonged to analysis owners outside the predicted change set, all with unchanged CSVs. No source sheet changed table ID. Require exact identity and byte preservation for untouched candidate members. During independent desktop reimport, re-resolve the result sheet, owner, roles and current storage. Retain all unexpected identity changes for review. A changed storage ID alone cannot establish that the science changed or authorize a write.
- No conclusion about general `.dt` generation or deletability follows. Keep `inspectOwnedAnalysisCache` and `inspectOwnedAnalysisParameterCache` separate for complete, absent, directional and incomplete states. Compare actual numeric outputs against independent computations. Never use native result rows as Graphitix calculations.

See `effects.json` for project hashes, intervention paths, analysis/graph IDs, predicted owners, table changes and exceptions. Atlas projects are under `Documents/Prism-compatibility-atlas-20261113/{seeds,variants}`. These were archived native interventions, not 145 newly executed desktop jobs.

</details>

<details>
<summary>Local reproduction and review record</summary>

From the repository root, use `D=artifacts/prism-model-review-20261212` as a path abbreviation. All original specimens remain outside the report. The generated evidence directory is local and ignored by Git. Preserve it alongside the private fixtures.

- `python -B refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit/prism_semantics_verify_v3.py __tests__/fixtures/prism-binary -o D/v3.json`, `python -B scripts/infer-prism-atlas-rules.py --out D/inferred.json`, `node D/graphs.cjs`, `node scripts/audit-prism-import-admission.cjs <Documents/all-graph-types> D/admission 49256 2` (fresh output directory).
- `node D/atlas.cjs`, `python -B D/effects.py`, `python -B D/measure.py`, `node D/reader.cjs`, `python -B D/limits.py`, `python -B D/verifyheat.py`. The latter checks reuse the saved desktop exports. Each native wave retains its own creation script and Prism command log. Reproduction requires fresh output directories. Do not overwrite the witnesses.
- `node D/download.cjs 49260 isolate/base.prism original.pzfx` uses the real welcome input and Download → PNG. Other targeted Chromium evidence in `mounted-*.json` is keyed by input and active graph ID. Use the corrected IDs above. The visual brief shows native renders and Graphitix downloads. Manual inspection confirmed extra points and residual styling differences. The heatmap example was reviewed visually, remaining measurements use image and PDF comparisons. This records the original diagnosis. Ordinary acceptance, Q3 read/write certification and release suites remain open.
- Final review checked source hashes, IDs, numeric comparisons, exclusions and links. `npm run test:inventory:check` passed (458 Jest files, 432 Chromium files), and `git diff --check` passed. These were inventory and whitespace checks only. The visual brief loaded all six images at 1120 and 390 px with no horizontal overflow.
</details>
