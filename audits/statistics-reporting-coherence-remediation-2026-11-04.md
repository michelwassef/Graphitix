# Statistics reporting coherence — complete verification and remediation

**Date:** 2026-11-04
**Baseline:** `graphitix-current(20261104-152759).zip` (not the 2026-11-01/02 audited tree)
**Read in full:** `audits/statistics-reporting-coherence-audit-2026-11-01.md` (29 SR findings) and `audits/statistics-reporting-coherence-audit-2026-11-02.md` (25 ST findings; includes the older verification log).
**Outcome:** every one of the **54 finding IDs** was revisited against the code. Coverage is a mix of executed model tests, headless Chromium DOM checks and explicit source-only verification. **Code-verified does not mean browser-verified.**

## Significant failures of the earlier “Fixed” assessment

1. **SR-06/SR-07 one-sample estimand metadata:** Tables named Cohen’s d (d_z), but `effectReporting.primaryEstimator`, `report.analysisSpec.primaryEffect` and method text named d_s with a fictitious A-versus-B interpretation. Corrected effect selection once at the model boundary, provided one-sample H₀-specific variants for d_z/g_z/rank-biserial/CLES, and described the one-sample design in methods and figure context.
2. **SR-03 omnibus metadata:** One-way ANOVA/Kruskal–Wallis/Friedman correctly added η²/ω²/ε²/Kendall’s W table rows, but report metadata still made a *pairwise* d or Cliff δ the primary omnibus effect. Selected actual omnibus estimands as primary and separately disclosed pairwise effects.
3. **SR-04 Hodges–Lehmann fallback:** When the ranked shift exceeded the bounded computation limit (>250,000 Walsh/pairwise values), two-group and post-hoc tables could print the ordinary *mean difference* under the **Hodges–Lehmann shift** heading. Now they omit that unavailable effect estimate and confidence limit, with explicit size-limit notes. Never interpret a noncomputed shift as zero.
4. **SR-07/SR-08/ST-09 cross-surface projection:** Figure summaries silently discarded one-sample/grouped effect cells, one-sample signed-rank shift cells and directional CI labels, even though the results tables held them. The figure projection now reads actual table column labels and selected values, preserving one-sided direction. **Summary truncation itself remains unresolved** (SR-27/ST-24).
5. **ST-05 double writer:** The `< 0.001` spacing allegation needed real DOM validation. A headless Chromium harness confirmed the p-cell text survives `enhancePanelNow` unchanged and the decision legend remains visible; therefore this one is **verified, not newly fixed**.

These defects explain why checking only for the existence of a new effect-size row was insufficient: the wrong estimand survived in report metadata, saved analysis specifications, methods prose and figure summaries.

## Decision criteria and scholarly disagreements

- **Prism quartiles:** Preserve its type-6 quantile definition and disclose provenance. GraphPad explicitly identifies `p(n+1)` with Hyndman–Fan type 6, whereas R’s default is type 7. Making every tab type 7 would silently change imported figure appearance and reopen behavior. Sources: [GraphPad percentile definition](https://www.graphpad.com/support/faq/how-prism-computes-percentiles/); [R quantile documentation](https://search.r-project.org/R/refmans/stats/help/quantile.html).
- **Pearson-derived Pie effects:** Keep conventional Cramér’s V and Cohen’s w calculated from **Pearson χ²**, even when p is from a G-test/exact procedure. The test family and effect estimator are different statistical objects; disclose this instead of redefining V using G. Source: [R effectsize — chi-square effect measures](https://search.r-project.org/CRAN/refmans/effectsize/help/chisq_to_phi.html).
- **Uncertainty:** A location-shift CI is not an effect-size CI. Noncentral-*t*, rank-bootstrap, multinomial and omnibus noncentral-distribution intervals require separate methods and assumptions. Do not slap Fisher-z or a single normal approximation on every effect. Source: [R effectsize CI documentation](https://search.r-project.org/CRAN/refmans/effectsize/help/chisq_to_phi.html); [Lakens (2013)](https://pmc.ncbi.nlm.nih.gov/articles/PMC3840331/).
- **Rank shifts:** A two-sample Hodges–Lehmann shift is the median of cross-group *pairwise differences*, not a mean difference or necessarily the difference of marginal medians. If the shift is too expensive to compute, do not substitute an incompatible estimand. Source: [Journal of the Royal Statistical Society B (2023)](https://academic.oup.com/jrsssb/article/85/5/1615/7226451).
- **α versus CI:** A 90% interval with an independent 5% test threshold is not mathematically wrong. Keep separate user settings if disclosed; do not automatically force `CI = 1−α` across different workflows. Changing this would require a product-wide UI/ownership/reopen migration.
- **Exports:** Do not degrade machine-precision results merely to make an export look like a 4dp panel; display precision and machine values must remain distinct.

## First pass — all 29 SR findings rechecked

| ID | Re-verification | Actual status / remaining limitation | Evidence |
|---|---|---|---|
| SR-01 | Verified | Test-matched effect family; parametric d never paired with Cliff δ in primary result | `boxStatsModel.js` effect selector; smoke #9 |
| SR-02 | Verified | Cliff δ independent / signed-rank r paired, labels distinguish their estimands | `resolveEffectVariant`; smoke #11 |
| SR-03 | Regressed → repaired | Omnibus table reported η²/ω²/ε²/W but persisted primary effect still d_s/Cliff δ; now metadata/methods match omnibus, pairwise separately | `boxStatsModel.js` omnibus-effect selection; smoke #6 |
| SR-04 | Regressed → repaired | At >250,000 pairs, HL calculation could fail and a mean difference be mislabelled as a rank shift; removed substitution and misleading CI, with reason | `boxStatsModel.js` 2-/3-group rank branches; smoke #7–8 |
| SR-05 | Verified | Lognormal comparison reports geometric ratio; standardized original-scale d suppressed | `boxStatsModel.js` lognormal branch; smoke #10 |
| SR-06 | Regressed in one-sample → repaired | Paired d_z was correct; one-sample table d_z but saved metadata incorrectly d_s. Both now d_z with H₀-specific explanation | `resolveReportedEffectMetas` + one-sample report; smoke #5, #10 |
| SR-07 | Regressed in figure → repaired | One-sample effects existed in table, but figure-summary row lost them; same effect metadata and projected rows now used | `box.js` summary row projection; smoke #5, Chromium model |
| SR-08 | Partially repaired | Grouped pairwise effect column existed; figure-summary projection omitted it. Now projected, but excerpt caps remain | `box.js` summary projection; DOM regression added, Jest not run |
| SR-09 | Code-verified | Independent two-way table carries ηp² with pooled error denominator | `boxStatsModel.js` two-way table/footnote |
| SR-10 | Open — architecture | Effect-size intervals missing for d/g, rank dominance, omnibus and grouped estimands; distinct interval estimators required | `issues.txt` ST-10; estimand-aware uncertainty model needed |
| SR-11 | Verified + refined | Effect directions named; one-sample now names direction relative to H₀, not fictitious group B | `resolveEffectVariant` oneSample metadata; smoke #5 |
| SR-12 | Verified | Probability of superiority and tie-half rule disclosed independently from Cliff δ | `boxStatsModel.js` nonparametric variant tooltip; smoke #11 for direction |
| SR-13 | Code-verified | McFadden likelihood metric has `r2Kind=mcfadden`; consumers ask shared `r2Label` for pseudo-R² | `regression.js` label and Scatter/Line consumers; no live fit |
| SR-14 | Code-verified | ROC accuracy Wilson interval and LR+/LR− log intervals present | `roc.js` `accuracyCi`, likelihood-ratio bounds; no ROC browser run |
| SR-15 | Closed by honest disclosure | Omnibus log-rank does not supply one identifiable group-level HR; paired/Cox HR results are distinct | `survival.js` summary disclosure |
| SR-16 | Code-verified | Venn enrichment table includes observed, expected, fold enrichment, counts and adjusted p | `venn.js` overlap table builder; no live Venn render |
| SR-17 | Code-verified | Pie effect header now explicitly identifies Cramér V and Pearson χ² | `pie.js` pairwise columns |
| SR-18 | Deliberate definition | Pearson-based V/w remain even if chosen inference is G/exact; source disclosed, do not substitute G statistic | `pie.js` effect computation + explanatory footnote; methodological sources |
| SR-19 | Partly resolved | Model, graph and figure use 3dp/0.001; audited custom p writers fixed; other bespoke writers need typed-p enforcement | shared p formatter; smoke #1, Chromium, `issues.txt` |
| SR-20 | Partly resolved | Effect values formatted at 3dp, including expanded summary; general test-statistic/CI precision still differs | `formatEffectValue`, `statsFigureSummary.js`; ST-12/13 unresolved |
| SR-21 | Partly resolved | Shared α/FDR tokens and on-screen legend; remaining bespoke/fallback decision vocabulary unverified | `statsInference`, `stats-table`; smoke #2, Chromium |
| SR-22 | Code-verified | Grouped p-values use typed cells and `inferenceRole` for badge rules | `boxStatsModel.js` grouped comparison columns |
| SR-23 | Code-verified | Overall test table discloses configured one-/two-sided alternative | `boxStatsModel.js` summary rows |
| SR-24 | Partly resolved | Configurable intervals dynamic in Scatter/Line, but α and CI levels remain separately scoped by component | ST-06/07/08/25; source inspections |
| SR-25 | Code-verified | Degrees of freedom use count/integer formatter, not four padded decimals | `formatDegreesOfFreedom` and summary renderer |
| SR-26 | Code-verified | Assumption flags disclose fixed diagnostic α=0.05 and advisory meaning | `box.js` assumption panel and summary |
| SR-27 | Open — architecture | Compact figure summaries cap rows at Box 8 then shared 5 without omitted-row count | `box.js` and `statsFigureSummary.js`; `issues.txt` ST-24 |
| SR-28 | Code-verified | Histogram label says excess kurtosis, defines normal baseline zero | `hist.js` descriptive column |
| SR-29 | Mostly code-verified | Kruskal–Wallis and Cramér’s V spelling normalized; residual cross-component typography still needs shared formatter | `boxStatsModel.js`, `pie.js`; ST-12/15 |

## Second pass — all 25 ST findings rechecked

| ID | Re-verification | Actual status / remaining limitation | Evidence |
|---|---|---|---|
| ST-01 | Verified | Graph p uses canonical 3 decimals, < 0.001 floor; old 2dp test expectation corrected | `box.js` significance formatter; smoke #1, DOM assertion |
| ST-02 | Partly repaired | Box assumptions and Hist KS/AD now follow reporting policy; remaining custom-table typed p contract | `box.js`, `hist.js`, `issues.txt` |
| ST-03 | Partly repaired | Model and Venn use shared decision tokens; diagnostic “Flagged” legitimately different null; residual ad-hoc wording open | `statsInference`, `stats-table`, `venn`, `issues.txt` |
| ST-04 | Verified in Chromium | Inference badge legend with level and method appears in visible table footnotes | `stats-table.js`; headless DOM enhancement harness |
| ST-05 | Verified in Chromium | `< 0.001` stays byte-consistent before/after `enhancePanelNow` | headless Chromium `set_content` + script injection |
| ST-06 | Source-verified | Scatter association CI labels derive selected interval level in results/summary/methods | `scatter.js` dynamic requestedConfidence/fitConfidence paths |
| ST-07 | Source-verified | Line CI graph/headers/derived rows use effective CI level rather than hard-coded 95% | `line.js` association/coefficients/derived table paths |
| ST-08 | Source-verified | Box graph error-bar CI uses owning tab’s chosen level; mean/median/geometric calculations | `box.js` CI graph model and CI-level cache guard |
| ST-09 | Repaired across surfaces | One-sided intervals label bound direction in table and now figure summary | `boxStatsModel.js`, `box.js`; smoke #4, Chromium |
| ST-10 | Open — architecture | No family-appropriate effect-size CI system in Box | `issues.txt` effect uncertainty |
| ST-11 | Verified within scope | Heatmap Pearson Fisher-z and approximate Spearman nominal intervals disclosed; not FDR-adjusted | `heatmap.js`; smoke #3 verifies correlation CI engine |
| ST-12 | Open — architecture | 8 component-local formatters still conflict; needs metric-class presentation model | `issues.txt` numeric-policy item |
| ST-13 | Open — architecture | General panel-statistic and figure-summary compacting differ; effects tested but not every metric | `statsFigureSummary.js`, `boxStatsModel.js` |
| ST-14 | Open — architecture | Trailing-zero and padding policies differ in numeric families | `statsFigureSummary`, `hist`, `roc`, `pie` |
| ST-15 | Open — architecture | Minus glyph inconsistent decimal/scientific/bounds | `pValueFormatter.js`, `boxStatsModel.js` |
| ST-16 | Open — presentation | Sample count n/N policy not normalized across component tables | `boxStatsModel`, `hist`, `venn` |
| ST-17 | Deliberate and disclosed | Prism Box uses Hyndman–Fan 6, native/default 7; Histogram 7; difference disclosed to preserve Prism roundtrip | `computeTraceSummary`/`hist.js`; smoke #12; Prism docs |
| ST-18 | Deliberate and disclosed | Cramér’s V/Cohen’s w retain Pearson χ² source even when G/exact p is selected | `pie.js` labels/footnotes; R `effectsize` docs |
| ST-19 | Code-verified | Effect selector explicitly contrasts Cliff δ independent and rank-biserial paired | `boxStatsModel.js` option labels |
| ST-20 | Code-verified | Assumption check diagnostic α=0.05 explicitly disclosed, independent of inferential α | `box.js` diagnostic panel |
| ST-21 | Code-verified | Assumption flags use “Flagged/Not flagged”, explain that unflagged does not establish assumptions | `box.js` diagnostic badges |
| ST-22 | Code-verified | Box/Histogram ΔAICc < 2 qualified as weak discrimination, model preference not goodness-of-fit verdict | `box.js`, `hist.js` AICc notes |
| ST-23 | Open — architecture | Six-decimal machine export and UI presentation are distinct; preserve exact data, define presentation export policy | `exportProjection.js`, `issues.txt` |
| ST-24 | Open — architecture | Eight-row/5-row figure-summary caps still silently drop results; effect columns partly fixed | `box.js`, `statsFigureSummary.js`, existing issue updated |
| ST-25 | Accepted separation, disclosure incomplete | Separate α and interval confidence controls are valid; inconsistent scope must be clarified consistently in shared UI | Survival/ROC vs Box/Scatter/Line, `issues.txt` |

## Test evidence

**Passed (executed in this artifact environment):**

- `node --test scripts/statistics-reporting-coherence.smoke.cjs` — **12/12 passed**, exercising shared p policy, α/FDR decisions, Fisher-z CI level, Box one-sided bounds, one-sample metadata, three omnibus estimands, oversized 2-/3-group rank shifts, exclusive effect families, paired/lognormal effects, rank direction, and type-6/type-7 quartiles.
- `node --check` across the modified JavaScript code — syntax validated.
- **Real headless Chromium, isolated DOM harness:** browser evaluated the original `js/shared/*` and `js/components/box.js` source via script injection in `page.set_content` (full `file://` and local HTTP app navigation are blocked in this environment). It verified `Shared.statsTable.render` then `enhancePanelNow` retained `< 0.001`, and verified the table-to-figure model contained one-sample d_z, one-sided 90% CI, Mann–Whitney HL shift and one-sample signed-rank shift.
- `git apply --check`, clean-archive round-trip and patched-content byte comparison are final release-packaging checks; results recorded in the user-facing delivery message.

**Not executed:** Jest (required packages not installed in uploaded `node_modules`); full Playwright app navigation; Electron; live Scatter/Line, ROC, Pie, Venn, Histogram renderers; tab switching; owner-isolated CI controls; archive and recovery reopen. Source inspection does **not** certify those runtime behaviors. The added Jest regression assertions are ready but not counted as passed.

On the user’s Windows PowerShell development machine (with dependencies installed), run:

```powershell
node --test scripts/statistics-reporting-coherence.smoke.cjs
npx jest --runInBand __tests__/dom/box.significanceWhiskers.test.js __tests__/dom/box.statsReporting.policy.test.js __tests__/dom/stats.pvalueFormatting.contract.test.js __tests__/unit/stats.audit.remediation.core.test.js
```

## Open architecture work and sequencing

1. **Typed effect-estimate + uncertainty reporting model** (SR-10/ST-10): define estimand, family, direction, scale, calibration, interval method, coverage, multiplicity and sample dependency; compute in worker per owned session, cache by every setting that affects results, serialize and restore accurately, then render the same model in statistics panels, summaries, exports and annotations. Validate against independent statistical oracles across t/paired/rank/omnibus/custom and small samples. Do not add disconnected effect-CI formulas.
2. **Typed number/p-value/presentation policy** (ST-02/12–16/23; SR-19/20/21): produce semantic values once, render consistently by metric class, preserve exact data separately from display strings, and remove component-local formatters only after proving they are unused. Verify unit tests, DOM, SVG and machine exports.
3. **Explicit figure-summary excerpt contract** (ST-24/SR-27): shared count of retained vs omitted results, prioritization criteria, a direct full-table reference, and working SVG/export disclosure. Keep complete untruncated tables and saved results.
4. **Consistent α and CI-level disclosure** (ST-25): decide whether independent confidence controls are intentional across workflows, include owner state and persisted settings; do not change the meaning of old archives under a UI-only patch.

All **verified open** gaps already have entries in root `issues.txt`. Existing entries were updated rather than duplicated. The fixes here are bound to the current statistical report and figure projection; no module-level tab-specific state was added, and no archive format was changed. Tab isolation and reopen parity remain unverified release gates, not assumed successes.
