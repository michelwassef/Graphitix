# Statistics reporting coherence audit — 2026-11-02

Second pass. **Supersedes** `audits/statistics-reporting-coherence-audit-2026-11-01.md`, which
audited an older working tree. Between the two passes the reporting layer changed materially:
effect sizes are now selected by test family, omnibus tests report η²/ω²/ε²/Kendall's *W*, rank
tests report Hodges–Lehmann shifts, log-scale analyses suppress *d*, one-sample and grouped tables
report effects, ROC has Wilson intervals for accuracy and log-method intervals for likelihood
ratios, and Venn prints observed/expected/fold enrichment. Roughly two thirds of the first-pass
findings are now closed (§8 records each one with evidence). This document audits the **current**
code and reports what is still incoherent.

Scope: every statistic that any component writes to a table, a figure summary, a graph annotation,
a methods/results paragraph, or an export — `box`, `scatter`, `line`, `pca`, `hist`, `roc`,
`survival`, `heatmap`, `pie`, `venn`, `surface`, plus the shared layer
(`pValueFormatter.js`, `stats.js`, `statsInference.js`, `stats-table.js`,
`statsFigureSummary.js`, `boxStatsModel.js`, `regression.js`, `exportProjection.js`).

---

## 0. Executive summary

The estimators are in good shape. The remaining problems are **policy** problems: the same quantity
is printed with different precision, a different floor, or a different label depending on which
surface renders it, and in three cases a label contradicts the number beside it.

Ten things a reader can currently be misled by:

1. A *p* value of 0.049 prints as `0.049` in the statistics table but `0.05` on the graph; 0.004
   prints as `0.004` in the table and `<0.01` on the graph, while the table uses `<0.001` as its
   floor (`ST-01`).
2. The same *p* can still print with twelve decimals in one part of a panel and `<0.001` in
   another, because custom tables call the adaptive formatter directly instead of the reporting
   policy (`ST-02`).
3. Scatter labels every association interval `95% CI` even when the interval is computed at the
   user's configured level, and Line does the same in its graph label, table headers and derived
   parameter rows (`ST-06`, `ST-07`).
4. Box draws 95% error bars regardless of the CI level used by its own tables (`ST-08`).
5. One-sided Box intervals appear in a column headed `95% CI` with `−∞`/`∞` and no statement that
   the interval is one-sided (`ST-09`).
6. Decision tokens come in five vocabularies: `*`/`NS`, `*`/`ns`, `Discovery`/`No discovery`,
   `Significant`/`Not significant`, `Rejected`/`Not rejected` (`ST-03`).
7. Box reports no confidence interval for any effect size (`ST-10`).
8. Quartiles are computed with two different definitions depending on file origin, and neither is
   disclosed (`ST-17`).
9. Pie's Cramér's V and Cohen's *w* come from the Pearson statistic even when the reported test is
   the G-test or an exact test (`ST-18`).
10. The α control resizes intervals in Survival and ROC but not in Box, Scatter or Line, which use
    a separate interval level (`ST-25`).

---

## 1. The original question, and what the code now does

> Box ran a t-test and reported **both** `Effect (Cohen's d)` and `Effect (Rank-biserial r)`.
> Does a rank-biserial *r* belong beside a parametric test?

**No — not as a co-equal, always-on effect size.** A standardized mean difference and a
dominance/stochastic-ordering measure estimate different quantities; printing them side by side
implies two summaries of one estimand. No mainstream package pairs them: Prism offers only the *d*
family for *t* tests and a Hodges–Lehmann shift for rank tests; JASP switches to the rank-biserial
correlation only when Wilcoxon/Mann–Whitney is selected; R `effectsize::rank_biserial()` documents
itself as the companion of `wilcox.test()`.

**Current code follows that convention.** `resolveReportedEffectMetas` selects by
`analysisPlan.family`, so a parametric test yields only a *d*-family meta and a rank test only a
rank-family meta (`js/shared/boxStatsModel.js:1155-1177`). `buildEffectColumns`/`buildEffectCells`
render only the metas that were selected (`:1179-1200`). Only the selector for the active family is
consumed, and the selected estimator is named by design:
`d_s` for independent samples, `d_z` for paired, log-scale *d* for lognormal, Cliff's δ for
independent ranks, matched-pairs *r* for paired ranks (`:1124-1147`). The table header carries the
variant name, and the tooltips state the direction convention. Both selectors still exist, but the
inapplicable one is hidden for the active family and log scale
(`js/components/box.js:24239-24240`), so the panel no longer offers two effect families for one
test.

Two residuals survive: the *selector* still says the generic "Rank-biserial r" (`ST-19`), and no
effect size carries an interval (`ST-10`).

---

## 2. Method

For every component I read the code that produces each reporting surface — table models, figure
summary rows, graph annotations, methods/results text, and export projection — and recorded for
each quantity: the estimator, its label, its precision, whether it has an interval, its decision
rule, and its footnote. Then I compared (a) the same quantity across surfaces, (b) the same
quantity across components, and (c) each convention against current software and guidance.

Severity: **S1** the printed statement is wrong or self-contradictory; **S2** the same result is
reported incompletely or inconsistently; **S3** presentation only.

All line references are to the tree audited on 2026-11-02 (`HEAD 8cbf6fdf` plus the pre-existing
working-tree modifications). Numeric examples below are derived arithmetically from the formatter
code, not from a browser session.

### Coverage matrix

| Component | Tables | Figure summary | Graph annotation | Methods/results text |
| --- | --- | --- | --- | --- |
| Box | overall, pairwise, one-sample, custom, grouped, assumption checks | yes | significance labels + decision token | yes |
| Scatter | coefficients, pairwise slope tests, comparisons | yes | fit labels optional | yes |
| Line | coefficients, derived parameters, diagnostics, forecast | yes | fit labels optional | yes |
| PCA | loadings, variance explained | yes | none | yes |
| Histogram | descriptive, shape, distribution comparison | yes | none | yes |
| ROC | discrimination, cutoff metrics, PR metrics, comparisons | yes | none | yes |
| Survival | group summary, curve comparisons, pairwise, HR, Cox | yes | none | yes |
| Heatmap | correlation summary (in-panel rows), heatmap values | yes | none | yes |
| Pie | GOF, overall, pairwise | yes | slice labels | yes |
| Venn | overlap enrichment | yes | none | yes |
| Surface | summary geometry | yes | none | yes |

Every component therefore has at least four surfaces that must agree, and every one of them
currently formats numbers with its own helper (§4.2).

---

## 3. Findings index

| ID | Sev | Finding |
| --- | --- | --- |
| ST-01 | S1 | Graph *p* uses 2 dp and a 0.01 floor; tables use 3 dp and a 0.001 floor |
| ST-02 | S1 | Custom tables bypass the reporting policy and print adaptive 6-significant-digit *p* |
| ST-03 | S2 | Five decision vocabularies across surfaces |
| ST-04 | S3 | `*` badge has no visible legend; meaning only in a tooltip |
| ST-05 | S3 | `< 0.001` becomes `<0.001` after panel enhancement |
| ST-06 | S1 | Scatter association interval labelled `95% CI` at any configured level |
| ST-07 | S1 | Line hard-codes `95% CI` in its graph label, two table headers and derived-parameter rows |
| ST-08 | S2 | Box graph error bars fixed at 95% while tables use the CI-level control |
| ST-09 | S2 | One-sided Box intervals presented as plain `% CI` |
| ST-10 | S2 | No confidence interval for any Box effect size |
| ST-11 | S2 | Heatmap correlations have *p* and FDR but no interval |
| ST-12 | S2 | Eight independent number formatters with different defaults |
| ST-13 | S3 | Panel prints statistics and intervals to 4 dp, figure summary to 2 dp |
| ST-14 | S3 | Trailing-zero and padding policy differs by component |
| ST-15 | S3 | Minus glyph differs between decimal and scientific paths |
| ST-16 | S3 | `n` vs `N` for the same quantity |
| ST-17 | S2 | Quartile definition is origin-dependent and undisclosed |
| ST-18 | S2 | Pie effect size derived from Pearson χ² while another statistic is reported |
| ST-19 | S3 | Effect selector says "Rank-biserial r"; table prints Cliff's δ / matched pairs |
| ST-20 | S2 | Assumption diagnostics use a fixed α = 0.05 that the panel never states |
| ST-21 | S2 | Assumption badges say "Rejected"/"Not rejected" without naming the hypothesis |
| ST-22 | S3 | AICc model comparison carries no interpretation rule |
| ST-23 | S3 | Export projection re-rounds numbers to 6 dp, diverging from the panel |
| ST-24 | S3 | Figure summary silently caps comparison rows |
| ST-25 | S2 | α resizes intervals in Survival/ROC but not Box/Scatter/Line |

---

## 4. Findings

### 4.1 *p* values and decisions

#### ST-01 (S1) — the graph reports a different *p* value than the table

Three policies coexist:

* **Tables** use 3 decimals with a 0.001 floor: `DEFAULT_REPORT_PVALUE_DECIMALS = 3`,
  `DEFAULT_REPORT_PVALUE_MIN = 0.001` (`js/shared/stats.js:71-72`), applied with
  `maxDecimals: 3`, `displayFloor: true` (`:3140-3160`).
* **Figure summaries** use 3 decimals with the same 0.001 floor
  (`js/shared/statsFigureSummary.js:487-488`, `:600-606`).
* **Graph annotations** use the significance label's own precision, default 2 decimals
  (`DEFAULT_SIGNIFICANCE_P_DECIMALS = 2`, `js/components/box.js:997`), and a floor derived from
  that precision: `threshold = 10^-decimals`, `value < threshold → <threshold`
  (`js/components/box.js:20157-20175`).

Consequences on the same result:

| Raw *p* | Statistics table | Figure summary | Graph label |
| --- | --- | --- | --- |
| 0.049 | `0.049` | `0.049` | `0.05` |
| 0.004 | `0.004` | `0.004` | `<0.01` |
| 0.0006 | `<0.001` | `<0.001` | `<0.01` |
| 6.49e-7 | `<0.001` | `<0.001` | `<0.01` |

A reader comparing the panel with the printed figure sees two different *p* values for one test,
and the graph's floor hides the fact that the test cleared a stricter threshold than 0.01. The same
figure can also print `ns` for p = 0.049 while the table badge prints `NS` (ST-03).

Correct behaviour: one *p* policy supplies every surface. The graph may drop trailing zeros for
space, but it must not change the number of decimals or the floor. If the graph needs a compact
floor for legibility, it must match the table's `<0.001`.

#### ST-02 (S1) — two numeric *p* policies inside one panel

`Shared.pValueFormatter.format()` is an **adaptive** formatter: six significant digits, four
minimum decimals, a 1e-4 threshold, and no decimal cap unless the caller asks for one
(`js/shared/pValueFormatter.js:6-8`, `:110-120`, `:205-250`). The reporting policy is 3 decimals
plus a 0.001 floor.

Tables built through `Shared.statsTable` are safe because `pValue` cells and `p`-labelled tokens are
re-rendered through `statsReporting.renderTextParts`
(`js/shared/stats-table.js:596-660`). **Custom tables are not.** Two verified examples:

* Box's Assumption Checks table writes `pCell.textContent = formatP(pValue)`
  (`js/components/box.js:21638`), and that table is hand-built, not a `statsTable` model
  (`:21597-21690`).
* Histogram's distribution-comparison table writes `ksPValue: formatPValue(...)` and
  `adPValue: formatPValue(...)` as plain strings (`js/components/hist.js:7466-7468`), so the cells
  contain numbers with no structured metadata for the table renderer to normalise.

A *p* of 6.49e-7 therefore renders `0.000000649226` there while the same panel's model-built tables
render `<0.001`. Separately, the assumption cell is written once by `formatP` and then visited by
`refreshSharedStatsReportingPanels` → `enhancePanelNow` (`js/components/box.js:21779-21795`), so the
cell has two writers whose order decides the visible text. Both the twelve-decimal output and the
double-write are defects of the same root cause: the policy lives in the renderer, not in the value.

Correct behaviour: tables accept a `pValue` **token**, never a pre-formatted string; a lint-level
contract fails any `statsTable` row whose p column is a string; custom tables call the shared
policy.

#### ST-03 (S2) — five decision vocabularies

| Surface | Positive | Negative | Evidence |
| --- | --- | --- | --- |
| Model tables (α) | `*` | `NS` | `js/shared/statsInference.js:334-365` |
| Model tables (FDR) | `Discovery` | `No discovery` | same |
| Box graph labels | `*` | `ns` | `js/components/box.js:20175-20180` |
| Venn table | `Significant` | `Not significant` | `js/components/venn.js:8955` |
| Assumption checks | `Not rejected` | `Rejected` | `js/components/box.js:21419-21425` |

`ns`/`NS` differ only in case, which reads as a typo rather than a convention. "Not rejected" is
the inverse polarity of the others: it is a *good* outcome shown with a badge that looks like a
failure in a column titled "Normality".

Correct behaviour: one token set, one polarity convention, one legend. Recommended: a textual
`Significant` / `Not significant` column for tables, `*` only as an optional compact marker with a
mandatory footnote, and assumption badges that read `Assumption met` / `Assumption violated` (or
the test result stated as `p = 0.31, not flagged`).

#### ST-04 (S3) — the symbol has no legend

`renderInferenceBadge` sets `badge.title` with the decision, method and level
(`js/shared/stats.js:3662-3695`), but nothing in the table footnote states what `*` means or at
which level. Hover text is not a report; a printed or exported table loses it entirely.

Correct behaviour: when a badge is emitted, the table model gains a footnote naming method and
level, e.g. `* Holm-adjusted p ≤ 0.05.` The badge renderer should be the only writer of that
footnote so the two cannot drift.

#### ST-05 (S3) — spacing changes after enhancement

`__tests__/dom/stats.pvalueFormatting.contract.test.js:57-67` asserts the current behaviour
explicitly: first render is `< 0.001`, and after `enhancePanelNow` the same cell reads `<0.001`.
Two renders of one value differ, and any export that walks the rendered DOM captures whichever of
the two happened to be present.

Correct behaviour: the serializer emits the final text once. Enhancement must not rewrite text it
did not create, or must emit identical spacing.

### 4.2 Intervals

#### ST-06 (S1) — Scatter prints `95% CI` for an interval computed at another level

The association interval is computed with the configured level:
`computeScatterCorrelationConfidenceInterval(pearson, n, correlationAlpha)` where
`correlationAlpha = 1 - requestedConfidence/100` (`js/components/scatter.js:14940`, `:14989`,
`:15003`), and the summary path recomputes at `1 - fitConfidenceLevel/100`
(`:18573`). The same panel prints the configured level in `[Analysis] Confidence level`
(`:18560-18565`) and in the inference row
(`Regression coefficient and association intervals: ${confidenceLevel}%`, `:19008`).

But the result row and the prose are hard-coded:

```js
parts.push(`; 95% CI [${fmt(ci.low, 4)}, ${fmt(ci.high, 4)}]...`)   // :18898
methodsParts.push(`A 95% confidence interval was reported ...`)       // :19265
? `; 95% CI [...]`                                                    // :19304
```

The comment above the computation says the opposite of what is printed: "Association intervals
follow the same confidence level as the fitted intervals; a single panel must not mix 90% and 95%
without saying so" (`:14936-14940`).

At a 90% setting the app prints a 90% interval labelled `95% CI` and states in the methods text
that a 95% interval was reported. Both statements are false. The same defect reaches the summary
metric name at `:12334-12335`, `:12406`.

#### ST-07 (S1) — Line labels several intervals `95%` at any configured level

Line computes `confidenceLevel = (1 - confidenceAlpha) * 100` (`js/components/line.js:12638-12642`)
and its **result rows are correct**: the association row and the coefficient rows interpolate the
configured level (`:12703`, `:12754`). Four other places hard-code the text:

* the graph model label, `slope = …; 95% CI [ … ]` (`:12505`),
* the association/coefficient table header `${associationSymbol} (95% CI)` (`:13087`),
* the full table header `<th>${associationSymbol} (95% CI)</th>` (`:13245`),
* derived parameters `'X-intercept (95% CI)'` and `'1/Slope (95% CI)'` (`:12967`, `:12981`).

Because `confidenceAlpha` is a user control, all four labels can be wrong even though the numbers
beside them are right — the worst combination, because the label is the only thing a reader checks.
The derived parameter rows are the extreme case: the interval level there is purely decorative.

#### ST-08 (S2) — Box graph error bars are always 95%

The tables use `payload.statsCiLevel` (`js/shared/boxStatsModel.js:8703` builds the header from it),
but the graph computes its own intervals:

* `computeMeanCI95(summary)` uses `getStudentTCritical(count - 1, 0.05)` — fixed 95%
  (`js/components/box.js:7286-7302`);
* `computeMedianCIApprox(sortedValues, confidence)` defaults to 0.95 and snaps to 1.96 unless the
  level is ≥ 0.99, so even a passed 0.90 would return a 95% interval
  (`js/components/box.js:7304-7323`).

The display options say "Mean with 95% CI" / "Median with 95% CI"
(`js/components/box.js:1353-1359`), so the bar is labelled honestly but contradicts the table's
90% column in the same figure. A reader comparing the two sees a wider table interval than the
drawn one and no explanation.

#### ST-09 (S2) — one-sided intervals are not labelled as such

`createTInterval` returns `[diff − margin, ∞)` for `alternative='greater'` and
`(−∞, diff + margin]` for `'less'` (`js/shared/boxStatsModel.js:149-164`). The bound is rendered by
`formatIntervalBound` as `∞`/`-∞` (`:1077-1085`) and joined into a column labelled
`${formatPercentLabel(ciLevel)} CI` (`:8703`). Nothing says "one-sided", and a one-sided 95% bound
is not a two-sided 95% interval. The `Alternative` row appears in the overall summary for
t-type tests (`:8628-8640`), but the pairwise table's CI column still reads as two-sided.

Correct behaviour: `95% one-sided lower bound` (or `95% CI, one-sided`) in the header whenever the
alternative is directional, and the blank side printed as `—` rather than `−∞`, which reads as an
estimate rather than a bound.

#### ST-10 (S2) — no effect size carries an interval

`computeEffectSizeMetrics` returns point values only — `cohenD`, `hedgesG`, `rankBiserial`,
`commonLanguage` — with no `se`, `ciLow` or `ciHigh` (`js/shared/boxStatsModel.js:5070-5145`).
Every consumer prints the point value (`:1124-1135`, `:8906`). Guidance (Lakens 2013; JASP;
`effectsize`) is to report the effect with an interval; every other estimate in the app (AUC, HR,
slope, median, difference) has one, so this is the only class of estimate that does not.

#### ST-11 (S2) — Heatmap correlations have no interval

Heatmap reports *r*, raw *p*, adjusted *p*, pair counts and unavailable-pair counts, and correctly
refuses *p* for uncentered correlations
(`js/components/heatmap.js:10201-10215`, `:10266-10276`). There is no Fisher-z interval, although
`Shared.stats.correlationConfidenceInterval` already exists and Scatter uses it
(`js/shared/stats.js:2230`). A correlation table without an interval invites over-reading of small
differences between cells.

### 4.3 Number formatting

#### ST-12 (S2) — eight formatters, no shared policy

| Component | Helper | Default | Evidence |
| --- | --- | --- | --- |
| Box | `formatStatNumber` | 4 dp, fixed | `boxStatsModel.js:1042-1048` |
| Box effects | `formatEffectValue` | 3 dp, trimmed | `boxStatsModel.js:1124-1135` |
| Histogram | `formatNumber` | 2 dp, fixed | `hist.js:6500-6514` |
| Pie | `formatPieStatNumber` | 4 dp, fixed | `pie.js:3185-3191` |
| ROC | `formatRocPercent` | 1 dp, padded | `roc.js:5660-5666` |
| Survival | `formatReportNumber` | 2–3 dp; switches to ×10ⁿ outside 1e-3…1e4 | `survival.js:5355-5361` |
| Surface | `formatNumber` | 2 dp; same notation switch | `surface.js:2949-2954` |
| Export projection | `formatNumber` | 6 dp, trimmed | `exportProjection.js:341-347` |

The same "mean" is `12.3457` in Box, `12.35` in Histogram, `12.35` in Surface and `12.345700` →
`12.3457` in an export. A user comparing a Box table with a Histogram table for the same column
sees different numbers for the same statistic. The divergence is larger than rounding: Survival
and Surface route through `chartStyle.formatScientific`, which switches to `1.23 × 10⁴` at or above
10000 and at or below 0.001 (`chartStyle.js:1381-1388`, `:1410-1436`), while Box, Histogram and Pie
never leave decimal notation. A χ² of 12 345 therefore prints `12345.0000` in Box and in
scientific notation in Survival. This is not a rounding-error issue; it is the absence of a policy.

Correct behaviour: one formatter per **metric class**, owned by the shared layer:
`probability`, `testStatistic`, `df`, `estimate` (scale-dependent), `effect`, `count`, `percent`.
Each takes a precision from the class, not from the caller.

#### ST-13 (S3) — panel and figure summary disagree by two decimals

Box prints F/t/difference with `toFixed(4)` (`boxStatsModel.js:1042-1048`, `:8622`, `:8709`) and
intervals to 4 dp (`:1087-1092`). The figure-summary compactor prints unlabelled metrics at 2 dp
and labelled metrics at 3 dp (`statsFigureSummary.js:635-655`, `:702-712`). A test statistic
`F = 12.3456` therefore reads `12.3456` in the panel and `12.35` in the printed summary; a CI
`1.2345 to 9.8765` becomes `1.23 to 9.88`.

The comment above `formatCompactSummaryValue` states that "labels may be abbreviated, precision may
not" (`:590-598`); the code contradicts it.

#### ST-14 (S3) — trailing zeros and padding differ

`formatStatNumber(1.5)` → `1.5000`; `formatPieStatNumber(1.5)` → `1.5000`;
`formatNumber` in Histogram → `1.50`; `formatEffectValue(1.5)` → `1.5`; figure summary → `1.5`;
`formatRocPercent(0.45)` → `45.0%` while Box's `formatPercentLabel(0.45)` → `45.0%` but
`formatPercentLabel(0.5)` → `50%`. Tables therefore mix padded and trimmed columns, including
inside one row: Pie prints its effect as `0.050` (`formatPieStatNumber(v, 3)`) beside a *p* cell
rendered `0.05`.

#### ST-15 (S3) — minus glyph

`formatFixedTrimmed` leaves ASCII `-`; `formatScientific` replaces the sign with `−` (U+2212)
(`pValueFormatter.js:128-160`). `formatIntervalBound` prints `-∞` with ASCII
(`boxStatsModel.js:1077-1085`). One table can show `-1.234` in decimal mode and `−1.234 × 10⁻⁴`
after switching to scientific mode, and `-∞` next to `−1.234`.

#### ST-16 (S3) — `n` vs `N`

Histogram's descriptive table uses the header `N` (`hist.js:7434`); Box uses `n`
(`boxStatsModel.js:7488`), Venn uses `universe N`, Heatmap `Pairs evaluated`. The abbreviation
glossary defines `n` nowhere and `N` nowhere (`stats-table.js:10-90`). Convention: `n` for a
sample size, `N` for a population or total; the app uses both for the same thing.

### 4.4 Estimands and definitions

#### ST-17 (S2) — quartiles change definition with file origin

`computeTraceSummary` accepts `quartileMethod: 'prism' | 'linear'`
(`js/shared/boxStatsModel.js:1693`). The position function is
`(n + 1)p − 1` clipped for `prism` (Hyndman–Fan type 6) and `(n − 1)p` for `linear`
(type 7) (`:1603-1608`). Box sets `quartileMethod = 'prism'` when the source format is
`prism`/`pzfx` (`js/components/box.js:19285`, `:19365`, `:19409`, `:37131`). Histogram always uses
type 7 (`js/components/hist.js:6596-6606`).

Consequences: the same column imported from a Prism file shows Prism's Q1/Q3/IQR/whiskers in Box
and type-7 quartiles in Histogram; the two components disagree and neither table says which
definition it used. Box's summary does not report the active method anywhere.

Correct behaviour: report the percentile definition (`Percentiles: Hyndman–Fan type 6` or
`type 7`) in the methods text or table footnote whenever Q1/Q3/IQR/whiskers are shown, and use one
default across components with the Prism convention as an explicit, disclosed import choice.

#### ST-18 (S2) — Pie's effect size comes from a different statistic than the test

`cramersV` is always `sqrt(pearsonStatistic / (total * minDim))` and `cohensW` is always
`sqrt(pearsonStatistic / total)` (`js/components/pie.js:4336`, `:4407`), while the reported test
statistic is `testMethod === 'g-test' ? gStatistic : pearsonStatistic` (`:4394`). The labels now
disclose the source — `Cramér's V (Pearson χ²)` (`:4456`, `:4731`) — which is better than before,
but the row still presents an effect derived from a statistic that is not the one printed in the
same row when the G-test is selected. A G-test with its Pearson-based V looks like a matched pair
and is not one.

Correct behaviour: state in a footnote that the effect is defined on the Pearson statistic and is
reported for comparability with the χ² test only, or compute both effects and label which statistic
each belongs to. The label beside the number is not enough when the row also shows the other
statistic.

#### ST-19 (S3) — selector label vs printed estimator

The non-parametric selector reads `Rank-biserial r` (`boxStatsModel.js:1124-1127`), while the table
header composes `Effect (${shortLabel})` where `shortLabel` is `Rank-biserial (Cliff's δ)` or
`Rank-biserial (matched pairs)` (`:1124-1147`, `:1150-1153`). The result is a header with nested
parentheses — `Effect (Rank-biserial (Cliff's δ))` — and a selector that does not name the
estimator it will produce. The variant tooltip is the only place the estimator is defined, and the
competing *z/√N* convention is never mentioned, so a reader who learned "rank-biserial r" as
SPSS's *r* will read the number under the wrong definition.

### 4.5 Assumptions

#### ST-20 (S2) — diagnostic α is fixed and undisclosed

`ASSUMPTION_ALPHA = 0.05` (`js/shared/boxStatsModel.js:83`) is passed explicitly into the model's
diagnostics (`:7365`), and `resolveStatsDiagnosticAlpha()` returns the same constant regardless of
the user's α (`js/components/box.js:20849-20853`). The Assumption Checks table prints the test
*p* and a badge but never states the level (`js/components/box.js:21583-21690`). The variance row
prints `p = …` and a badge, likewise without a level.

Keeping assumption checks at 5% is a defensible convention, but the panel must say so, and the app
must not let a reader assume these flags follow the analysis α shown a few centimetres above. The
same file's own guidance says "Diagnostics do not select or change the analysis"
(`boxStatsModel.js:2560`), which makes disclosure of the fixed level more important, not less.

#### ST-21 (S2) — badge polarity and wording

`createAssumptionBadge` renders `Not rejected` / `Rejected` / `Not available`
(`js/components/box.js:21419-21425`), in a column headed `Normality`
(`:21620-21631`). "Not rejected" is the desired outcome but is phrased as a double negative, and
"Rejected" does not say what was rejected — normality, or the group? A reader scanning for problems
will misread the polarity.

Correct behaviour: name the test in the row or the footnote (`Shapiro–Wilk H₀: normality`), print
`p = 0.31`, and use a neutral flag (`flagged` / `not flagged`) or no badge at all. Avoid
pass/fail vocabulary for assumption checks.

#### ST-22 (S3) — AICc comparison without a rule

The normal-vs-log-normal table prints `Normal AICc`, `Log-normal AICc`, `ΔAICc` and `Preferred`
(`js/components/box.js:21660-21675`; Histogram equivalent at `hist.js:7490-7505`) but no statement
of how "preferred" is decided, and no guidance that a ΔAICc below ~2 is weak evidence. The
preferred column reads as a verdict.

### 4.6 Cross-surface and export

#### ST-23 (S3) — export re-rounds

`exportProjection.formatNumber` rounds to six decimals and trims (`exportProjection.js:341-347`),
independently of the panel. A value the panel prints as `0.3333` exports as `0.333333`; a value the
panel prints as `1.5000` exports as `1.5`. Text exports are therefore not a faithful copy of what
the reader approved on screen. The same applies to the SVG-text exporter path, which walks the
rendered DOM and inherits whatever the panel wrote at that moment — including the `< 0.001` vs
`<0.001` difference from ST-05.

#### ST-24 (S3) — the figure summary is silently lossy

Box keeps at most eight comparison rows, sorted by decision *p*, before sending them to the summary
(`js/components/box.js:27557-27566`), and the shared compactor then selects at most five table rows
(`js/shared/statsFigureSummary.js:816`, `:860`). A comparison present in the panel can therefore be
absent from the printed summary with no ellipsis or count. If the summary is meant to be a
report, it must either include all reported comparisons or state that it is an excerpt.

#### ST-25 (S2) — α and the interval level are two different things, inconsistently

Two controls exist: the shared α/FDR level (`statsInference`) and a component interval level
(Box `statsCiLevel`; Scatter/Line `confidenceLevel`/`regressionAlpha`).

* **Survival** derives intervals from α: `computeKaplanMeier(records, 1 - getSurvivalStatsAlpha())`
  (`survival.js:3968`), median CI label `(1 - alpha) * 100` (`:7443`), methods text says
  "confidence intervals use X%" (`:7355`).
* **ROC** derives the DeLong interval from the same α (`roc.js:2600-2601`, `:5084`).
* **Box, Scatter, Line** use their own interval level, independent of α.

So moving α from 0.05 to 0.01 narrows intervals in Survival and ROC and leaves them unchanged in
Box, Scatter and Line. Nothing in the UI explains that the same control has different scope in
different components. Where the level is independent (Scatter/Line), the figure summary does
disclose it (`scatter.js:19008`), which shows the intended contract exists — it is just not applied
everywhere.

Correct behaviour: either always compute intervals at `1 − α`, or give every component the same
explicit interval-level control and state next to it that it is independent of the decision α.

---

## 5. Component report cards

### Box — strongest engine, most surfaces, most policy drift

Correct and worth preserving: family-matched effect selection with *d_s*/*d_z*/log variants and
Cliff's δ/matched-pairs rank effects (`boxStatsModel.js:1124-1200`); omnibus η²/ω²/ε²/Kendall's *W*
with a defining footnote (`:8645-8660`); Hodges–Lehmann shift and asymptotic interval for rank
tests, with an explicit refusal to call it a mean difference (`:7700-7745`, `:8712-8745`); log-scale
suppression of standardized mean differences (`:7432-7434`); one-sample and grouped effect columns
(`:7440-7500`, `:8906`); independent two-way ηp² (`:6128-6145`); smart df formatting
(`:1054-1064`); "Alternative" shown only for tests that honour it, with the reason in a comment
(`:8628-8640`); raw and adjusted *p* in separate columns; correction footnotes naming method and
count (`:8568-8580`).

Open: ST-01, ST-02, ST-03, ST-05, ST-08, ST-09, ST-10, ST-13, ST-17, ST-19, ST-20, ST-21, ST-22,
ST-24, ST-25.

### Scatter — good inferential hygiene, one false label repeated four times

Correct: grouped slope-first hierarchy, Holm within family, Jarque–Bera/runs/lack-of-fit as
diagnostics, association *p*-method named in the report, separated/diagnostic-only fits refused
inference explicitly (`scatter.js:18888-18896`), pseudo-R² labelled through
`regressionTools.r2Label` (`:18941`).

Open: ST-06 (association interval level, including the methods sentence), ST-12, ST-13, ST-25.
Also `Correlation (95% CI)` appears as a summary metric name (`:12334-12335`, `:12406`).

### Line — same engine, more hard-coded labels

Correct: pseudo-R² and adjusted R² labelled from `r2Kind` (`line.js:12730`), forecast metrics
named, coefficient intervals computed at the configured level.

Open: ST-07 (four hard-coded 95% labels, including derived-parameter rows), ST-13, ST-25.

### Heatmap — coherent decisions, missing uncertainty

Correct: exact/FDR/α semantics, adjusted vs raw *p* in separate text, pair counts and unavailable
pairs disclosed, permutation assumption stated, uncentered correlation refuses *p*, inference
summary built from the same snapshot the table uses (`heatmap.js:10201-10215`, `:10266-10276`).

Open: ST-11 (no correlation interval), ST-12 (its own `toFixed(2)` for summary values).

### ROC — most complete inferential report

Correct: DeLong SE with logit interval at the selected level, exact/asymptotic Mann–Whitney
single-curve test with the tie and continuity correction described
(`roc.js:5170-5200`), Wilson intervals for sensitivity/specificity/PPV/NPV/accuracy (`:5265`),
log-method intervals for LR+/LR−, apparent-cutoff and nested-model caveats, average-precision
definition (`:5857`).

Open: ST-12 (percentage padding: ROC always prints one decimal, other components trim integer
percents), ST-25 (α drives intervals here but not in Box).

### Survival — careful and explicitly bounded

Correct: log-rank/Gehan/trend with df, pairwise Holm with raw and adjusted *p*, Cox Wald HR with CI
and *z*, PH score test, Harrell's C without a CI **and a statement why**, delayed-entry disclosure,
excluded-row counts, events per parameter, log-log KM intervals
(`survival.js:3470-3521`), and an explicit statement that the omnibus tests estimate no effect
magnitude and that the HR tables are the effect estimates (`:7492-7505`). Median-ratio table
discloses that no ratio CI is derived (`:7641-7654`).

Open: ST-12, ST-25.

### Pie — decisions correct, effect source disclosed but mismatched

Correct: exact vs asymptotic selection, Yates disclosure, expected-cell threshold, GOF vs
homogeneity naming, adjusted *p* column, FDR/α wording, both effect labels now name the source
statistic (`pie.js:4439`, `:4456`, `:4731`).

Open: ST-18, ST-12 (`formatPieStatNumber` pads to 4 dp).

### Histogram — descriptive scope correctly stated

Correct: exploratory framing, sample-size-corrected skewness, **excess** kurtosis with a tooltip
(`hist.js:7458-7461`), positive-only geometric/harmonic means with a footnote, KS two-sample
comparison with method and seed, AICc comparison presented as evidence rather than a test,
per-column `N`/`SD`/`SEM` (`:7434-7445`).

Open: ST-02 (KS/AD *p* strings bypass the policy), ST-16, ST-17 (always type 7), ST-12.

### Venn — thin table no longer; one decision vocabulary of its own

Correct: one-sided upper-tail hypergeometric test, Holm family, adjusted-*p* decision level
printed, and the table now carries observed/expected/fold enrichment plus a decision column, which
was a first-pass gap (`venn.js:8915-8960`).

Open: ST-03 (words where tables elsewhere use badges), ST-12.

### PCA / Surface — no inference, correctly

PCA reports eigenvalues, variance explained, selection rule, loadings and stress; Surface reports
descriptive geometry and states that ranges describe the rendered surface
(`surface.js:3470-3514`). Neither makes an inferential claim, so no test/effect pairing issue
arises.

The presentation findings — **ST-12**, **ST-13**, **ST-14**, **ST-15**, **ST-16** and **ST-23** —
apply to every component above and are not repeated in each card.

---

## 6. Target reporting contract

One policy per axis; every surface renders from the same value object, never from its own rules.

1. **Value objects, not strings.** Every reported quantity is a typed token:
   `{kind:'p'|'statistic'|'df'|'estimate'|'effect'|'count'|'percent', value, operator?, df?,
   estimator?, scale?, interval?}`. Formatters consume tokens; tables, figure summaries and
   exports cannot introduce their own rounding.
2. **One probability policy.** 3 decimals, floor `<0.001`, applied identically to tables, figure
   summaries, graph annotations, text and exports. Scientific notation is a per-panel display mode
   that changes notation, not precision or floor. No path may print more than 3 decimals for a
   *p* value.
3. **One decision policy.** Textual `Significant`/`Not significant` (or `Discovery`/`No
   discovery`) as the canonical column; `*` only as an opt-in compact marker, always accompanied by
   a generated footnote naming method and level. One token set everywhere, including graph labels
   and assumption flags.
4. **One interval policy.** Intervals are computed at `1 − α` unless the component exposes an
   explicit interval-level control, in which case the level is printed in the column header and in
   the methods text, and never mixed with a different level in the same table. Directional
   intervals say "one-sided".
5. **Effects carry uncertainty.** Cohen's *d*/*g* (noncentral-*t* or bootstrap), rank-biserial
   (Fisher-z or bootstrap), η²/ω²/ηp² (F-based or bootstrap) report an interval at the same level
   as the test.
6. **Estimand naming.** Every effect names its estimator, scale and direction. Every transformed
   analysis reports effects on the analysis scale. Every fit labels R² as ordinary, uncentered or
   pseudo with the specific pseudo definition.
7. **Definitional disclosure.** Percentile definition, correlation method, CI method, multiplicity
   method and assumption-diagnostic level are printed in a footnote or methods sentence when the
   corresponding number appears.
8. **Assumption reporting.** Diagnostics report the test name, statistic, *p* and level; they are
   framed as flags, never as pass/fail verdicts, and they never use decision vocabulary.
9. **Export fidelity.** Exports serialize the displayed strings or the same formatter — never a
   separate rounding path.

---

## 7. Test plan

**Policy tests (shared).**
* Table-driven: for each `kind`, one expected string per value (`0`, `1e-7`, `0.0006`, `0.004`,
  `0.049`, `0.5`, `0.999`, `1`) asserted simultaneously for the table, figure summary, graph label
  and export. This single test would have caught ST-01 and ST-13.
* A guard that iterates all `statsTable` models rendered in the component suites and fails if any
  `p` column value is a `string`.

**Label-consistency tests.** For each component with a configurable interval level, render at 90%
and assert that no rendered string (including methods text and table headers) contains `95%`.
This catches ST-06/ST-07 mechanically.

**Direction tests.** Render Box with `alternative='greater'` and assert the CI header contains
"one-sided" and that no `−∞` appears unlabelled (ST-09).

**Effect tests.** Assert every effect row carries an interval at the same level as the test
(ST-10); assert a t-test result contains no rank-family effect (regression guard for the fixed
ST-01 of the first pass).

**Definition tests.** Assert the Box methods text names the percentile method when it is `prism`,
and that Histogram's equals its own (ST-17). Assert Pie's effect footnote states the Pearson
definition when `g-test` is selected (ST-18).

**Assumption tests.** Assert the Assumption Checks panel contains the diagnostic level and the test
name, and that its vocabulary contains none of `Significant|NS|Rejection` (ST-20/21).

**Surface-parity harness.** Extend the existing
`__tests__/dom/stats.figureSummary.renderer.reporting.test.js` with a numeric-token extractor that
parses every number from the panel, the summary and the graph label, and asserts equality after
normalisation. This is the structural fix for the whole `ST-01`/`ST-13` class.

---

## 8. Verification log — first-pass findings

Status of every item in the 2026-11-01 draft, checked against the current tree.

| Old | Status | Evidence |
| --- | --- | --- |
| SR-01 both effect families always reported | **Fixed** | `boxStatsModel.js:1155-1200` selects by family and renders only selected metas |
| SR-02 rank-biserial names three estimators | **Fixed** | variants at `:1124-1147`; residual label issue → ST-19 |
| SR-03 omnibus tests report no effect | **Fixed** | η²/ω²/ε²/Kendall's *W* rows `:8645-8660` |
| SR-04 rank tests report a mean difference | **Fixed** | Hodges–Lehmann shift + CI `:7700-7745`, `:8712-8745` |
| SR-05 lognormal effects on the wrong scale | **Fixed** | log-scale suppression `:7432-7434`; `resolveReportedEffectMetas` logScale |
| SR-06 paired *d* labelled "Cohen's d" | **Fixed** | `d_z` / `d_s` / log variants `:1130-1140` |
| SR-07 no one-sample effect size | **Fixed** | `:7440-7500` |
| SR-08 grouped comparisons had no effect | **Fixed** | `:8906` + footnote |
| SR-09 independent two-way had no ηp² | **Fixed** | `:6128-6145` |
| SR-10 no effect-size interval | **Open** | ST-10 |
| SR-11 effect footnote gave no direction | **Fixed** | tooltips state A > B |
| SR-12 CLES name/tie rule unclear | **Fixed** | "probability of superiority", "ties count one half" `:1145-1148` |
| SR-13 McFadden pseudo-R² labelled "R²" | **Fixed** | `regression.js:7-22`, `:1946-1949`; consumers use `r2Label` |
| SR-14 ROC accuracy had no interval | **Fixed** | Wilson `roc.js:5265`, LR intervals `:5857` |
| SR-15 Survival omnibus had no effect estimate | **Closed by disclosure** | `survival.js:7501-7503` states the omnibus tests estimate no magnitude and points to the HR tables |
| SR-16 Venn table thinner than its summary | **Fixed** | `venn.js:8915-8960` |
| SR-17 Pie generic "Effect size" header | **Fixed** | `pie.js:4731` |
| SR-18 Pie effect from Pearson when G-test reported | **Partially fixed** (disclosed, still mismatched) | `pie.js:4336`, `:4407`, `:4456` → ST-18 |
| SR-19 one result, three *p* presentations | **Partially fixed** | table and figure now share 3 dp/0.001; graph still 2 dp/0.01 → ST-01 |
| SR-20 effect precision differed by surface | **Fixed** | `formatEffectValue` 3 dp used on both surfaces |
| SR-21 badge vocabularies | **Partially fixed** | tooltip explains α/method; five vocabularies remain → ST-03 |
| SR-22 grouped table had no badges | **Fixed** | `createPValueCell` + `inferenceRole` `:8910-8925` |
| SR-23 Box summary omitted the alternative | **Fixed** | `:8628-8640` |
| SR-24 CI levels not governed by one setting | **Partially fixed** | disclosure exists, but labels are wrong in Scatter/Line → ST-06/07/08/25 |
| SR-25 `df` precision diverged | **Fixed** | `formatDegreesOfFreedom` `:1054-1064` |
| SR-26 assumption α fixed at 0.05 | **Partially fixed** | documented in code comment, not in UI → ST-20 |
| SR-27 figure summary lossy | **Open** | ST-24 |
| SR-28 kurtosis not labelled excess | **Fixed** | `hist.js:7458-7461` |
| SR-29 typography | **Fixed** | en dash Kruskal–Wallis; Cramér's V consistent |

The first draft's headline example (a *t*-test printing both Cohen's *d* and a rank-biserial *r*) no
longer reproduces: the current model drops the rank-family effect for a parametric analysis.

---

## 9. Sources

Software behaviour
- GraphPad Prism, *Options tab: t tests* — *d*, *g*, Glass Δ for *t* tests; Hodges–Lehmann
  median-difference interval for Mann–Whitney.
  https://www.graphpad.com/guides/prism/latest/statistics/stat_options_for_comparing_two_grou.htm
- JASP — Cohen's *d* for *t* tests; rank-biserial only when Wilcoxon/Mann–Whitney is selected.
  https://sheffield.pressbooks.pub/help4jasp/chapter/paired-t-test-and-wilcoxon-signed-ranks/
- R `effectsize::rank_biserial()` — documented companion of `stats::wilcox.test()`; ties averaged;
  Fisher-z interval. https://easystats.github.io/effectsize/reference/rank_biserial.html

Method and reporting
- Peres FF. *Effect sizes for nonparametric tests.* Biochem Med. 2026;36(1):010101.
  (r = z/√N vs Glass rank-biserial/Cliff's δ; matched-pairs rank-biserial; ε²/η²_H; Kendall's W;
  tie handling.) https://pmc.ncbi.nlm.nih.gov/articles/PMC12701665/
- Lakens D. *Calculating and reporting effect sizes to facilitate cumulative science.*
  Front Psychol. 2013;4:863. (d_s, d_z, d_av, d_rm; Hedges' correction; effect-size CIs;
  "same name, different calculation".) https://pmc.ncbi.nlm.nih.gov/articles/PMC3840331/
- APA 7 numbers and statistics — 2–3 decimals, `p < .001`, never `p = .000`.
  https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/apa_numbers_statistics.html
- Hyndman RJ, Fan Y. *Sample quantiles in statistical packages.* Am Stat. 1996;50(4):361–365.
  (Types 6 and 7; the two definitions this app now mixes.) doi:10.2307/2684934
- Cumming G. *The new statistics: why and how.* Psychol Sci. 2014;25(1):7–29.
  (Intervals and *p* values must be consistent; report the interval level.)
  doi:10.1177/0956797613504966
- Wasserstein RL, Lazar NA. *The ASA statement on p-values.* Am Stat. 2016;70(2):129–133.
  (Against pass/fail vocabulary for evidence.) doi:10.1080/00031305.2016.1154108
- Burnham KP, Anderson DR. *Model Selection and Multimodel Inference.* 2nd ed. Springer; 2002.
  (ΔAICc interpretation; the "preferred model" wording used in ST-22.)

---

## 10. Verification limits

- Code-and-arithmetic audit, no browser session. The numeric examples are derived from the
  formatter branches (`10^-decimals` threshold, 3-dp floor) with worked values; they are not
  screenshots. The one UI behaviour taken from a test rather than observed is the
  `< 0.001` → `<0.001` transition, which the contract test asserts directly.
- I did not re-verify estimator numerics; that is covered by the existing statistical oracle suite.
  "Correct" in a report card means the reporting contract matches the computation, not that the
  computation was independently re-derived.
- `ST-02`'s twelve-decimal example depends on the custom table not being rewritten by the panel
  enhancer. The call chain shows two writers and no `statsTable` model; the visible result should
  be confirmed in a browser before closing the finding.
- ST-17's practical impact depends on how often Prism-imported columns are also viewed in
  Histogram; the definitional inconsistency is certain, the frequency is not.
- No files outside this audit and `issues.txt` were changed.
