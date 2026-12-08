# Statistics reporting coherence audit — 2026-11-01

Independent audit of **what every component reports**, not only of whether the arithmetic is
right. It was triggered by one observation in Box (a parametric t-test printing both Cohen's *d*
and a rank-biserial *r*) and then widened to every reported statistic in every component.

Scope: `box`, `scatter`, `line`, `pca`, `hist`, `roc`, `survival`, `heatmap`, `pie`, `venn`,
`surface`, plus the shared reporting layer (`js/shared/stats.js`, `statsInference.js`,
`stats-table.js`, `statsFigureSummary.js`, `pValueFormatter.js`, `boxStatsModel.js`,
`regression.js`).

Method: read the reporting code paths for each component (table builders, figure-summary
builders, methods/results text, decision badges, export projection), then checked each
convention against current software behaviour and methodological guidance. Findings are graded as
**Defect** (internally wrong or self-contradictory), **Gap** (coherent but below current
practice), or **Style** (cosmetic inconsistency). Every finding names the code that produces it.

This audit is independent of `audits/statistics-audit-2026-10-25.md`. That audit verified
estimator *numerics* (e.g. ST-13 "pooled Cohen's d, Hedges g, dz, rank-biserial … verified
correct"); it did not examine whether a given effect size belongs to the reported test, whether
all tests report one, or whether the same number is presented identically on every surface. Those
are the questions here, and several answers below contradict the "effect sizes are correct" verdict
in the sense that matters for a reader.

---

## 1. Direct answer to the triggering question

> Box runs an unpaired t-test and reports **both** `Effect (Cohen's d) = -3.338` and
> `Effect (Rank-biserial r) = -1.000`, in the Statistics panel and again in the summary under the
> graph. Does it make sense to report a rank-biserial *r* for a parametric test?

**No — not as a co-equal, always-on effect size. It is defensible only as an explicitly labelled
auxiliary measure, and the current default is incoherent.** Four separate problems:

1. **The two numbers estimate different quantities.** Cohen's *d* is a standardized mean
   difference; the rank-biserial correlation is a dominance/stochastic-ordering measure
   (`P(A>B) − P(A<B)`, i.e. Cliff's δ in the independent case). Neither is "the effect size of the
   t-test". Printing them side by side implies they are two summaries of one estimand, which is
   exactly how a reader will misread them. In the screenshot they agree in sign but differ by a
   factor of three in standardized magnitude; in skewed or heavy-tailed data they can disagree in
   sign.
2. **No mainstream package pairs them.** GraphPad Prism's t-test options offer *"Report effect
   sizes (Cohen's d, Hedges' g, Glass's Δ)"* — the d family only for t tests; its nonparametric
   route reports a Hodges–Lehmann median-difference CI, not a rank-biserial. JASP reports Cohen's
   *d* for the t-test and switches to the **rank-biserial correlation only when the Wilcoxon /
   Mann–Whitney test is selected**. R `effectsize::rank_biserial()` documents itself as the effect
   size to *"pair with any reported `stats::wilcox.test()`"*. The convention is **one effect size
   per reported test, named for its estimand**.
3. **The name is ambiguous across two different estimators.** For independent samples Box
   computes `(greater − less)/totalPairs` (`js/shared/boxStatsModel.js:4915-4919`), which is Glass'
   rank-biserial / Cliff's δ. The widely taught "effect size *r* for Mann–Whitney" is instead
   `z/√N`. On the screenshot data (complete separation, n = 10 + 10, U = 0) the value printed is
   `−1.000`; the `z/√N` convention gives ≈ `−0.84` for the same test. Both are published as
   "rank-biserial r"/"r" in the literature, so the label does not identify the number. For paired
   data Box switches to a third estimator, the matched-pairs rank-biserial from signed-rank sums
   (`:4922-4927`), under the same label.
4. **The pairing is decided by family, not by test.** The UI exposes two independent dropdowns,
   "Effect size (parametric)" and "Effect size (non-parametric)"
   (`js/components/box.js:24160-24200`), and both values are always computed and always rendered
   (`boxStatsModel.js:7378-7381`, `:8305-8310`). Nothing in the model knows which family the
   reported test belongs to.

**Recommended target behaviour**

| Reported test | Primary effect (default) | Optional auxiliary (opt-in, labelled) |
| --- | --- | --- |
| Unpaired/paired/one-sample *t*, Welch, lognormal, ratio | Cohen's *d* variant named explicitly (`d_s`, `d_z`, `d_av`, `d_rm`, log-scale *d*) + Hedges' *g* | none by default |
| One-way ANOVA / Welch ANOVA | η² (and ω²), ηp² for factorial designs | — |
| Mann–Whitney | rank-biserial (Cliff's δ / Glass) **or** probability of superiority, named explicitly | Hodges–Lehmann shift + CI |
| Wilcoxon signed-rank | matched-pairs rank-biserial | median shift + CI |
| Kruskal–Wallis | ε² (or η²_H) | pairwise rank-biserial |
| Friedman | Kendall's *W* | — |

If the product wants to keep a "show additional distribution-free effect" option, it must be
opt-in, must be labelled *"auxiliary: dominance measure, not the effect of the reported test"*, and
must state the exact estimator (Cliff's δ vs *z/√N*) and its direction convention.

---

## 2. What current software actually does

| | Effect sizes for a *t* test | Effect sizes for rank tests | Effect-size CI | *p* display |
| --- | --- | --- | --- | --- |
| **Prism 11** | *d*, *g*, Glass Δ, R²/η² — opt-in, d family only | Hodges–Lehmann median-difference CI; no rank-biserial | No (CI for the shift, not for *d*) | "< 0.0001" style floor |
| **JASP** | Cohen's *d* (variant selectable), with CI | rank-biserial for Mann–Whitney and Wilcoxon | Yes | exact to 3 dp |
| **SPSS** | Cohen's *d* (27+) | *r* = *Z*/√*N* (not Cliff's δ) | No | 3 dp, `.000` |
| **R effectsize** | `cohens_d()`, `hedges_g()`, `glass_delta()` | `rank_biserial()` — documented as the companion of `wilcox.test()` | Yes (normal/Fisher-z approximation for rank-biserial) | n/a |
| **APA 7 / general guidance** | report the effect size that matches the test, with its CI | same | recommended | 2–3 dp, `p < .001`, never `p = .000` |

Consequences for this codebase: the *existence* of a rank-based option is not the problem; the
problem is that both families are mandatory, unnamed as to estimand, and printed next to a test
that only one of them describes.

---

## 3. Findings

Severity: **S1** = reader is misled about the reported test; **S2** = incomplete or inconsistent
reporting of the same result; **S3** = cosmetic/typographic.

### 3.1 Effect-size pairing and definition (Box)

| ID | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| SR-01 | S1 | Both parametric and non-parametric effects are always computed and always reported, whatever test was selected. A t-test therefore presents a dominance measure as a co-equal effect size, and a Mann–Whitney test presents Cohen's *d*. | `boxStatsModel.js:1122-1132` (two option lists), `:4877-4940` (both computed), `:7378-7381`, `:8305-8310` (both rendered), `box.js:24160-24200` (two always-on dropdowns) |
| SR-02 | S1 | "Rank-biserial r" names two different statistics depending on design (Cliff's δ vs matched-pairs *r*) and collides with the SPSS/`z/√N` convention. No formula, estimator or direction is stated on the table. | `boxStatsModel.js:4915-4927`; labels/tooltips `:1126-1129` |
| SR-03 | S1 | Omnibus tests report **no** effect size, although the values are computed. One-way ANOVA: *F*, df, *p* only. Kruskal–Wallis: *H*, df, *p*. Friedman: *Q*, df, *p*. η²/ω², ε² and Kendall's *W* are calculated and then dropped when `model.overall` is assembled. | computed `:2998` (ε²), `:3408/3436/3454` (W), `:3524-3525` (η², ω²); dropped at `:7454`, `:7463`, `:7468`, `:7514`; rendered `:8178-8200` |
| SR-04 | S1 | Rank tests report a **parametric mean difference** and no interval. For Mann–Whitney/Wilcoxon Box falls back to `mean(A) − mean(B)` labelled "Difference (A-B)"; the rank routines return no `diff`/`ciLow`/`ciHigh`. The table therefore mixes a rank *p*-value with a mean-difference estimate and silently omits the CI row. | fallback `:7275-7290`; `mannWhitney`/`wilcoxonSignedRank` returns `:2828-2845`, `:2938-2955` |
| SR-05 | S1 | Lognormal and ratio analyses report effects computed on the **untransformed** scale while inference runs on the log scale. `prepareLognormalGroups` logs the data for the tests, but `computeEffectSizeMetrics` receives the raw groups. The reported *d* is neither a log-scale *d* nor the geometric-mean ratio the same table reports as the estimate. | `:6557-6566` vs `:7357-7363`, `:7620-7623` |
| SR-06 | S2 | Paired *d* is *d_z* (mean difference ÷ SD of differences) but is labelled "Cohen's d", inviting comparison with independent-sample *d_s*. JASP and R distinguish *d_z*, *d_av*, *d_rm*. | `:4917-4927` (paired branch), `:1123` (label) |
| SR-07 | S2 | No effect size for one-sample mode (and no CI for the mean difference), although the two-sample path reports both. Asymmetric coverage of the same analysis family. | one-sample table `:7160-7195` |
| SR-08 | S2 | Grouped-design multiple comparisons report *t*, df, difference, CI, raw/adjusted *p* — but no effect size, while the ungrouped pairwise table does. Effect-size coverage therefore depends on the table format, not on the analysis. | `box.js:22399-22462` |
| SR-09 | S2 | Independent two-way ANOVA has no ηp² column; the mixed and row-random two-way tables do. | no-effect table `:5833-5860`; with ηp² `:6219-6232`, `:6345-6352` |
| SR-10 | S2 | Effect sizes never carry an interval. Guidance (Lakens 2013; R `effectsize`; JASP) is to report the effect with a CI; every other estimate in the app (AUC, HR, slope, median) has one. | `computeEffectSizeMetrics` returns point values only `:4877-4940`; `formatEffectValue` `:1105-1113` |
| SR-11 | S3 | Effect footnote wording "comparing favorable vs. unfavorable pairings" does not state the direction convention (+ = first group higher). | `:1127` |
| SR-12 | S3 | "Common language (A)" mixes the CLES and Vargha–Delaney *A* names and does not disclose the tie rule (half ties). | `:1128`, `:4916-4919` |

### 3.2 Statistic / estimand mismatches outside Box

| ID | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| SR-13 | S1 | Scatter/Line display **McFadden's pseudo-R²** from the logistic fit under the plain "R²" label. `r2` is set from `1 − ll/nullLl` with no `r2Kind`, so the "uncentered" special case never triggers. | `js/shared/regression.js:1843`, `:1930`; consumers `scatter.js:18942`, `line.js:12730` |
| SR-14 | S2 | ROC reports Wilson intervals for sensitivity, specificity, PPV and NPV but **none for accuracy**, although accuracy is a proportion estimated from the same table. LR+/LR− also have no interval. | `roc.js:5738-5840` |
| SR-15 | S2 | Survival's omnibus log-rank has no effect estimate (χ², df, *p* only); the hazard ratio exists only in the pairwise table. Consistency would put the HR (or a ratio with CI) on the omnibus row too, or state that the omnibus is a test only. | `survival.js:7453-7475`; HR table `:7770-7800` |
| SR-16 | S2 | Venn's significance table shows only overlap name, raw *p*, Holm-adjusted *p*; the figure summary additionally reports observed/expected overlap and set counts. The printed table is less informative than the on-figure summary of the same result. | `venn.js:8935-8950` vs figure rows `:8860-8892` |
| SR-17 | S3 | Pie labels pairwise Cramér's V as a generic "Effect size" column while the overall summary names it "Cramer's V (Pearson X²)". | `pie.js:4731` vs `:4690`, `:4938` |
| SR-18 | S3 | Pie derives Cramér's V and Cohen's *w* from the **Pearson** statistic even when the reported test is the G-test or an exact test. Disclosed only inside the label "…(Pearson X²)". | `pie.js:4336`, `:4407`, `:4690` |

### 3.3 One result, several presentations (all components)

| ID | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| SR-19 | S1 | The same *p*-value renders three ways in one session: exact to 12 decimal places in the Statistics table (`0.000000649226`), `p < 0.001` in the figure summary, and a thresholded label on the graph. The table's `p` is also given a significance badge, the figure summary's is not. | exact: `pValueFormatter.js:130-190` + `boxStatsModel.js:888-925`; floor: `statsFigureSummary.js:487`, `:570-598`; graph: `box.js:20122-20160` |
| SR-20 | S2 | The same effect renders with different precision per surface: `Effect (Cohen's d) = -3.338` in the panel, `-3.34` under the graph; `Effect (Rank-biserial r) = -1.000` vs `-1`. Root cause: the figure-summary compactor applies a 3-dp rule only when the **row label itself** matches an anchored metric regex; the label "Effect (Cohen's d)" does not, so *d* falls to the generic 2-dp rule while "rank-biserial" happens to match and gets 3 dp. | `statsFigureSummary.js:635-648`, `:714-742`; box rows `boxStatsModel.js:7378-7381` |
| SR-21 | S2 | Decision badges use at least three token vocabularies: `*` / `NS` for α, `D` / `ND` for FDR, and `significant: yes/no` in Venn. No table carries a footnote explaining the symbol or the level; the explanation exists only as a hover tooltip. | `statsInference.js:334-365`; `stats.js:3646-3668`; `box.js:20122-20145`; `venn.js:8930-8948` |
| SR-22 | S2 | Badge coverage is inconsistent: Box's grouped-comparison table prints plain `formatP()` strings with no inference metadata, while Box's pairwise tables and Survival's tables emit decision badges. | `box.js:22437-22441` vs `boxStatsModel.js:8299-8310` |
| SR-23 | S2 | Box's "Overall test summary" never states the alternative (one- vs two-sided) even though one-sided *p* and one-sided CIs are produced and the alternative is recorded in `analysisSpec`. Only the figure summary shows it. | summary rows `:7276-7382`; one-sided CI `:149-164`; figure row `box.js:27385` |
| SR-24 | S2 | CI levels are not governed by one setting. Scatter/Line compute the association interval with a hard-coded 0.05 while the regression interval level is a separate control and the decision α is a third setting; a panel can legitimately show "Regression coefficient intervals: 90%; association intervals: 95%; α = 0.01". The disclosure exists only in the figure summary. | `scatter.js:18569` (hard-coded 0.05), `:18843`, `:19002`; `line.js:13087` (hard-coded header), `:15625` (`regressionAlpha = 0.05`), `:12642-12677` |
| SR-25 | S3 | `df` precision also diverges (`18.0000` in the table, `18` in the figure summary), because `toFixed(4)` meets `formatCompactCount`. | `boxStatsModel.js:7289`, `statsFigureSummary.js:560` |
| SR-26 | S3 | Assumption diagnostics use a fixed α = 0.05 while analysis α/FDR are user-set, and the panel reports "not flagged at the diagnostic α level" without printing that level. | `boxStatsModel.js:83`, `:7060`; `box.js:20808-20812`, `:27547` |
| SR-27 | S3 | Figure summaries are lossy by design: at most 8 comparison rows are kept and rows are re-prioritised, so a printed summary can omit a reported effect or comparison that the Statistics panel contains. | `box.js:27502-27514`; `statsFigureSummary.js:848-1060` |
| SR-28 | S3 | Histogram's "Kurtosis" column is excess kurtosis (0 for a normal distribution) but is not labelled as such; skewness/kurtosis carry no standard error or interval. | `hist.js:6646-6648`, `:7459` |
| SR-29 | S3 | Typography differs for the same statistics: "Cramer's V" vs "Cramér's V", "X²" vs "χ²", "Kruskal-Wallis" (hyphen) vs "Kruskal–Wallis", "NS" vs conventional "ns". | `pie.js:4690`; `boxStatsModel.js:6699`; `statsInference.js:353` |

---

## 4. Component report cards

### Box (`box.js`, `boxStatsModel.js`) — strongest engine, weakest reporting contract
Correct and worth preserving: distinct Student/Welch/lognormal labels; pooled *d* and Hedges' *g*
formula `1 − 3/(4(n₁+n₂) − 9)`; paired *g* denominator `4(n−1) − 1`; *d* sign follows A−B; tied-rank
Mann–Whitney/Wilcoxon with exact/Monte Carlo/asymptotic calibration; Friedman ties and
Kendall's *W* computed; effect-specific GG/HF; Sidak/Dunnett simultaneous intervals; raw and
adjusted *p* in separate columns; equivalence disclaimer; outlier screening disclosed and
non-selective; one-sample and custom-pair paths share the same estimate code.
Reporting failures: SR-01…SR-12, SR-19…SR-23, SR-26.

### Scatter — good inferential hygiene, two presentation faults
Correct: grouped slope-first hierarchy (Prism-style), Holm within family, Jarque–Bera/runs/
lack-of-fit as diagnostics, association *p*-method named in the report, separation handled by
suppressing coefficient inference.
Faults: SR-13 (pseudo-R²), SR-24 (three CI/α levels).

### Line — same engine and same faults as Scatter, plus a hard-coded 95% header
Faults: SR-13, SR-24; diagnostic tables (JB, runs, lack-of-fit) are correct and labelled.

### Heatmap — the best-behaved inferential reporter after Survival
Correct: exact/FDR/α semantics, adjusted vs raw *p* in separate text, pair count and unavailable
pair count disclosed, permutation assumption stated, uncentered correlation explicitly refuses
*p*-values.
Gap: no interval or magnitude descriptor for the correlations (SR-17 analogue; minor).

### ROC — most complete inferential report in the app
Correct: DeLong SE, logit AUC CI at the selected level, exact/asymptotic single-curve test named,
apparent-cutoff disclaimer, Wilson intervals for rates, nested-model DeLong caveat, PR average
precision definition.
Gap: accuracy has no interval (SR-14).

### Survival — careful and explicitly bounded
Correct: log-rank/Gehan/trend with df, pairwise Holm with raw and adjusted *p*, Cox Wald HR with
CI and *z*, PH score test with Holm, Harrell's C reported without a CI *and says why*, delayed-entry
disclosure, excluded-row counts, events-per-parameter.
Gap: no omnibus effect estimate (SR-15).

### Pie / Proportion — coherent decisions, loose labels
Correct: exact vs asymptotic selection, Yates disclosure, expected-cell threshold, GOF vs
homogeneity naming, adjusted *p* column and FDR/α wording, Cohen's *w* and Cramér's V shown with
their source statistic.
Faults: SR-17, SR-18.

### Histogram — descriptive only, well scoped
Correct: exploratory/descriptive framing, sample-size-corrected skewness, excess kurtosis,
positive-only geometric/harmonic means, KS two-sample comparison with method and seed, AICc fit
comparison stated as preferred-model evidence rather than a test.
Fault: SR-28 (kurtosis label).

### Venn — correct test, thin table
Correct: one-sided upper-tail hypergeometric, Holm family, adjusted-*p* decision level printed.
Gap: SR-16.

### PCA / Surface — no inference offered, and correctly say so
PCA reports eigenvalues, variance explained, selection rule, loadings, stress; Surface reports
descriptive geometry and explicitly says ranges describe the rendered surface. No inferential
claims are made, so no test/effect pairing issues arise. Only typography nits.

---

## 5. Target reporting contract

One policy per axis; every surface renders from the same decision, not from its own rules.

1. **Effect-size selection.** The analysis registry maps `analysisId → primaryEffect`
   (d-family for t/ANOVA, rank-family for rank tests, ηp²/ε²/W for omnibus). Extra effects are
   opt-in, carry `role: 'auxiliary'`, and are rendered in a separate labelled block, never as a
   peer row of the primary effect. Every effect carries: estimator name (including variant and
   scale), direction convention, denominator/df, and optional interval.
2. **One numeric presentation policy.** A single formatter per metric class (probability,
   effect, statistic, df, count) used by the Statistics panel, the figure summary, graph
   annotations and copy/export text. The figure summary may abbreviate *labels*, not precision.
   Default p: 3–4 dp with a `< 0.001` floor; retain the exact value in the model and in machine
   exports.
3. **One decision policy.** Either an explicit "Decision" column (`Significant` /
   `Not significant`, `Discovery` / `No discovery`) or a symbol with a mandatory table footnote
   naming method and level (`Holm-adjusted p ≤ 0.05`). No bare `*` or `NS` without a legend; one
   symbol vocabulary across α and FDR paths.
4. **One interval policy.** Inferential intervals use 1 − α. If a separate interval level is
   offered (regression fit), it is named in the column header and stated in the table footnote,
   and a single table never mixes levels silently.
5. **One estimand policy.** A rank test reports a rank-based location shift (Hodges–Lehmann) or
   states that no shift is estimated. A transformed analysis reports effects on the analysis
   scale. A nonlinear fit labels its R² as pseudo-R² or as 1 − SSE/SST.
6. **Coverage parity.** If a family of analyses reports an effect size in one table format
   (pairwise), it reports one in every format (one-sample, grouped comparisons, omnibus), or the
   absence is explained in the footnote.

Payload compatibility: `statsEffectParametric` / `statsEffectNonParametric` are persisted in the
payload (`box.js:11922-11923`, `:12153-12154`). Introducing `primaryEffect`/`auxiliaryEffects`
must keep reading the legacy pair, display historical results under the old contract (or mark
them stale), and bump the analysis-spec version (`box-stats-spec-v8` → v9). Saved results must not
silently change meaning on reopen.

---

## 6. Remediation order

**P0 — reader is currently misled**
1. SR-01/SR-02: test-matched primary effect; auxiliary opt-in; explicit estimator names
   ("Glass rank-biserial (Cliff's δ)", "matched-pairs rank-biserial").
2. SR-03: report η²/ω² (one-way), ε² or η²_H (Kruskal–Wallis), Kendall's *W* (Friedman),
   ηp² (independent two-way).
3. SR-04: stop reporting a mean difference for rank tests; add Hodges–Lehmann shift + CI or omit
   the row with a footnote.
4. SR-05: compute effects on the analysis scale for lognormal/ratio variants.
5. SR-19: single *p* presentation policy across panel, figure and graph.
6. SR-13: label logistic/dose-response R² as pseudo-R².

**P1 — incomplete reporting of the same result**
7. SR-06, SR-07, SR-08, SR-09, SR-10 (effect coverage/uncertainty).
8. SR-20, SR-21, SR-22, SR-23, SR-24 (cross-surface precision, decisions, alternative, CI levels).
9. SR-14, SR-15, SR-16 (ROC/Survival/Venn gaps).

**P2 — polish**
10. SR-11, SR-12, SR-17, SR-18, SR-25…SR-29.

---

## 7. How to test the repair

* **Registry unit tests**: table-driven `analysisId → expected primary effect label`, covering
  t/paired/one-sample/Welch/lognormal/ratio/ANOVA/KW/Friedman/Mann–Whitney/Wilcoxon. Assert that a
  t-test result contains exactly one *d*-family effect row and no rank-based effect row unless the
  auxiliary flag is set.
* **Surface-parity test**: render one Box result, then assert the numeric tokens in the
  Statistics table, the figure summary and the graph annotation parse to the same values under the
  shared formatter (this is the test that would have caught `-3.338` vs `-3.34` and
  `0.000000649226` vs `p < 0.001`).
* **Estimand tests**: Mann–Whitney result must not contain a mean-difference row without a
  rank-shift label; lognormal *t* must report a log-scale effect (compare with SciPy on logged
  data); logistic fit label must contain "pseudo-R²".
* **Coverage tests**: one-sample t and grouped comparisons each contain an effect row; independent
  two-way ANOVA contains ηp².
* **Decision tests**: every table containing a *p*-value either has no badge or has a footnote
  naming method and level; grep-style assertion over rendered report models.
* **Archive tests**: reopen a figure saved under the old contract and assert the displayed effect
  labels follow the documented legacy policy (no silent reinterpretation), then recalculate and
  assert the new contract.

---

## 8. Sources

Software behaviour
- GraphPad Prism 11, *Options tab: t tests* — d, g, Glass Δ, R²/η² for t tests; Hodges–Lehmann
  median-difference CI for Mann–Whitney. https://www.graphpad.com/guides/prism/latest/statistics/stat_options_for_comparing_two_grou.htm
- JASP guidance — Cohen's *d* for t tests, rank-biserial for Wilcoxon/Mann–Whitney.
  https://sheffield.pressbooks.pub/help4jasp/chapter/paired-t-test-and-wilcoxon-signed-ranks/
- R `effectsize::rank_biserial()` — "appropriate for non-parametric tests of differences …
  pair with any reported `stats::wilcox.test()`"; ties averaged; CI by Fisher-z.
  https://easystats.github.io/effectsize/reference/rank_biserial.html
- R `rstatix`/`rcompanion` — ε² and η²_H for Kruskal–Wallis.
  https://rcompanion.org/handbook/F_08.html

Method
- Peres FF. *Effect sizes for nonparametric tests.* Biochem Med. 2026;36(1):010101.
  (r = z/√N vs Glass rank-biserial/Cliff's δ vs VDA; matched-pairs rank-biserial; ε²/η²_H;
  Kendall's W for Friedman; tie handling in PS_dep.) https://pmc.ncbi.nlm.nih.gov/articles/PMC12701665/
- Lakens D. *Calculating and reporting effect sizes…* Front Psychol. 2013;4:863.
  (d_s, Hedges' g correction, d_z vs d_av vs d_rm, CLES, Glass Δ when SDs differ, effect-size CIs,
  "same name, different calculation" warning.) https://pmc.ncbi.nlm.nih.gov/articles/PMC3840331/
- APA 7 p-value presentation: 2–3 decimals, `p < .001`, never `p = .000`.
  https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/apa_numbers_statistics.html

---

## 9. Verification limits

- No component was driven in a browser during this audit; findings come from the reporting code
  paths and the supplied screenshots. The screenshot confirms SR-19/SR-20 visually
  (`0.000000649226 *` vs `P < 0.001`; `-3.338` vs `-3.34`; `-1.000` vs `-1`).
- The `z/√N ≈ −0.84` illustration is hand arithmetic for complete separation (U = 0,
  n₁ = n₂ = 10), not a library oracle; it is used only to show that the two conventions disagree,
  not as a reference value.
- Numerical correctness of individual estimators was out of scope and is covered by the existing
  statistical oracle suite; where this audit cites "correct", it means the reporting contract
  matches the computation, not that the computation was re-verified.
- No files outside this audit were changed. The P0 items are not yet in `issues.txt`; migrating
  them there (with duplicate checks) is the next step before implementation.
