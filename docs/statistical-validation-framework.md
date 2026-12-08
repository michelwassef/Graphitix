# Statistical Validation Framework

This repository includes a differential testing framework that compares Graphitix statistical outputs against an independent Python oracle (`SciPy`/`NumPy`).

## Goal

Catch statistical implementation regressions by validating that:

1. Graphitix JavaScript outputs stay numerically aligned with an external reference implementation.
2. Invariants (metamorphic properties) hold for key analyses.
3. Curated reference datasets and randomized datasets are both covered.

## Files

- `scripts/stats_oracle.py`
  - Python oracle runner.
  - Accepts JSON cases on `stdin`, returns JSON results on `stdout`.
- `__tests__/helpers/pythonOracle.js`
  - Jest helper that invokes the Python oracle.
- `__tests__/fixtures/stats-oracle-cases.json`
  - Curated baseline cases.
- `__tests__/statistical-oracle/stats.differential.python.test.js`
  - Core oracle differential suite (curated + randomized + metamorphic checks).
- `__tests__/statistical-oracle/stats.component.differential.matrix.test.js`
  - Component-engine differential matrix validating Box, Pie, ROC, correlation, and Survival hooks against the Python oracle.
- `__tests__/statistical-oracle/stats.component.differential.edges.test.js`
  - Edge, randomized, histogram, and parameter-wiring checks for component statistical hooks.
- `__tests__/statistical-oracle/stats.survival.cox-delayed-entry.test.js`
  - Checks a 1,200-record Efron Cox fit with left truncation against statsmodels PHReg, including coefficients, likelihood, and LR inference.
- `test-support/statsComponentDifferentialSuite.js`
  - Shared numerical helpers, fixtures, and statistical primitive bootstrap for the component differential suites.
- `__tests__/statistical-oracle/stats.matrix.box.test.js`
  - Generated coverage-matrix suite for `box.js`.
  - Exercises exposed analysis branches and parameter combinations where practical.
- `__tests__/statistical-oracle/stats.matrix.line.test.js`
  - Generated coverage-matrix suite for `line.js`.
  - Exercises visible regression, correlation, and forecast branches.
- `__tests__/statistical-oracle/stats.matrix.scatter.test.js`
  - Generated coverage-matrix suite for `scatter.js`.
  - Exercises regression families, routing, prediction, and LOWESS branches.
- `test-support/statsMatrixSuite.js`
  - Shared numerical comparison, fixture, and primitive-bootstrap helpers for the three component matrices.
- `__tests__/statistical-oracle/stats.extended.coverage.test.js`
  - Deterministic branch-coverage suite for statistical helpers that are not yet oracle-backed.
  - Covers box post-hoc/grouped workflows plus ROC resampling and survival derived analyses.
- `__tests__/integration/stats.ui.presentation.branches.test.js`
  - UI-facing presentation-branch suite for statistics panels and reporting cards.
  - Covers rendered stats branches in box, scatter, line, pie, hist, ROC/PR, survival, PCA, and heatmap workspaces.
- `__tests__/integration/stats.ui.persistence.restore.test.js`
  - UI-facing persistence/restore suite for statistics panels and cached statistical render payloads.
  - Covers payload restore and render-cache restoration across the major stats workspaces.

## Numerical conditioning and independence (2026-12-01)

Method coverage alone does not certify numerical stability. The dedicated
statistical project explicitly includes the Cox delayed-entry and numerical
stress suites. The stress suite compares sample moments, normal/log-normal
fitting and D'Agostino-Pearson against independent Python references, and
LOWESS against NumPy SVD least squares. It includes offsets of 1e8 and 1e12,
scales of 1e-40 and 1e40, constant observations and known cancellation
witnesses. RESET is checked against an independently evaluated statsmodels
OLS linear_reset F-test fixture.

Comparisons use max(absTol, relTol * abs(expected)), without a unit-scale
relative-error floor. A nonzero quantity close to zero needs an appropriate
explicit absolute error budget; a validity or zero assertion is separate.
References must not replicate the same unstable computational formula.

D'Agostino-Pearson uses the standard skewness and kurtosis transforms,
requires at least eight observations, warns below 20 and reports constant
samples as unavailable. For exact zero skewness the odd skew transform is
zero: the oracle corrects the SciPy 1.17.1 exact-zero intermediate special
case instead of inheriting it. See SciPy normaltest and kurtosistest and
statsmodels linear_reset documentation. RESET is reported only for simple
unweighted OLS with intercept; the old nonlinear-fit diagnostic is invalid.

The shared numerical accumulator uses local coordinates and centered
moments. Tests do not certify every finite IEEE-754 input: moments outside
representable square/product ranges require additional scaled arithmetic.
A passing oracle suite is not evidence that archive exports, cache identity
or every graph component were exercised; those contracts have separate
worker, unit and integration coverage.

## Supported Statistical Operations

Current differential coverage includes:

- Multiple-testing corrections:
  - `none`, `bonferroni`, `sidak`, `holm`, `holm-sidak`, `hochberg`, `bh`, `by`
- Hypergeometric right-tail probability
- Distribution fit parameters:
  - normal, log-normal, exponential
- Goodness-of-fit statistics:
  - Kolmogorov-Smirnov statistic
  - Anderson-Darling statistic
- Regression models:
  - linear
  - linear through origin
  - polynomial (quadratic, cubic)
  - exponential
  - power
  - logistic
  - Gaussian
  - one-phase association / decay
  - Gompertz
  - dose-response 3PL / 4PL / 5PL
  - binding saturation / competitive
  - enzyme kinetics (substrate / inhibition)
  - Deming / orthogonal
  - natural spline
  - Differenced autoregression AR(p) (no moving-average term)
  - Holt-Winters
- Box/statistics engine tests:
  - Welch t-test
  - pooled-variance unpaired t-test
  - paired t-test
  - ratio t-test
  - lognormal t-test
  - lognormal Welch t-test
  - one-sample t-test
  - Mann-Whitney U
  - Wilcoxon signed-rank (paired and one-sample)
  - Kolmogorov-Smirnov two-sample
  - one-way ANOVA
  - Welch ANOVA
  - lognormal one-way ANOVA
  - lognormal Welch ANOVA
  - Kruskal-Wallis (tie-corrected)
  - Friedman test
  - repeated-measures ANOVA
- balanced two-condition split-plot ANOVA with subjects nested within independent groups
  - Brown-Forsythe variance diagnostic
  - Bartlett variance diagnostic
  - normal-vs-lognormal AICc comparison
  - linear trend test across ordered groups
  - Tamhane T2 unequal-variance post-hoc approximation
  - Tukey HSD
  - Games-Howell
  - Dunn post-hoc
  - Nemenyi post-hoc
  - Sidak-adjusted pooled/Welch t comparisons versus control (not genuine Dunnett or T3)
  - Dunnett correlated multivariate-t control comparisons and Dunnett T3 all-pairs maximum-modulus comparisons
  - Constant-location ROUT robust fitting and residual screening, including paired differences and original row exclusions
  - grouped row-wise Welch t-tests
  - grouped multiple-comparison scopes and multiplicity-family handling
- Pie/proportion:
  - chi-square goodness-of-fit
- ROC/PR:
  - ROC AUC
  - ROC AUC standard error and confidence interval
  - ROC cutoff-by-cutoff threshold metrics
  - PR average precision
  - paired DeLong ROC AUC difference
  - bootstrap curve-difference resampling
  - permutation curve-difference resampling
- Correlation engines:
  - Pearson
  - Spearman
  - tie-aware exact and seeded Monte Carlo Spearman inference through the shared helper
  - Heatmap Pearson and tied-Spearman output against the Python/SciPy oracle, including complete-pair counts
  - large-sample Spearman approximation boundary and work-budget unavailability behavior
- Survival:
  - log-rank test
  - Gehan-Breslow-Wilcoxon weighted log-rank test
  - log-rank trend test for ordered groups
  - pairwise survival comparisons with multiplicity adjustment
  - median survival ratios
  - Efron Cox-model group contrasts with delayed entry, checked against statsmodels PHReg
  - likelihood-ratio availability after partial-likelihood stabilization, separated coefficients, and forced early termination

## Component Matrix Coverage

The three component matrix suites add systematic branch coverage on top of the curated/randomized differential suites:

- `box.js`
  - parametric vs non-parametric
  - paired vs unpaired vs one-sample
  - pooled-variance vs Welch vs ratio vs lognormal branches
  - exact-eligible vs asymptotic rank-test branches
  - ANOVA / Welch ANOVA / lognormal ANOVA / lognormal Welch ANOVA / Kruskal / Friedman / repeated-measures ANOVA
  - Brown-Forsythe and Bartlett variance diagnostics
  - normal-vs-lognormal AICc comparison
  - ordered-group linear trend testing
  - Tamhane T2 pairwise engine
  - Monte Carlo seed and iteration wiring checks
- `line.js`
  - Pearson and Spearman correlation across all visible regression modes
  - visible regression modes: linear, quadratic, cubic, exponential, power, spline, logistic
  - shared nonlinear regression families continue to be validated primarily through the regression oracle and `scatter.js` matrix coverage because `line.js` delegates to the shared regression engine
  - exact Spearman permutation branch
  - oracle-backed differenced autoregression and Holt-Winters forecast validation, including manual and auto-tuned parameter branches
- `scatter.js`
  - oracle-backed component validation for linear, linear-through-origin, quadratic, cubic, exponential, power, logistic, spline, LOWESS, Deming, orthogonal, dose-response 3PL/4PL/5PL, one-phase association/decay, Gompertz, Gaussian, binding saturation/competitive, and enzyme kinetics substrate/inhibition
  - visible-mode execution coverage for every regression option exposed by the UI
  - auto-association policy checks
  - logistic-to-4PL routing for non-binary responses
  - fit-method wiring checks, including LOWESS span propagation
- `roc.js`
  - ROC AUC, DeLong AUC difference, AUC uncertainty, and threshold-table diagnostic metrics
  - bootstrap and permutation curve-difference helpers
- `survival.js`
  - log-rank, Gehan-Breslow-Wilcoxon, and ordered log-rank trend engines
  - pairwise survival-comparison correction paths
  - median survival ratios
  - Cox-model fitting and derived hazard-ratio helpers

## Extended Helper Coverage

`__tests__/statistical-oracle/stats.extended.coverage.test.js` characterizes helper branches; branch presence alone does not establish independent numerical validation:

- `box.js`
  - Tukey, Games-Howell, Dunn, Nemenyi, Sidak control, Dunnett, Dunnett T3 and constant-location ROUT paths
  - grouped row-wise and grouped multiple-comparison workflows
  - tie-heavy Monte Carlo rank-test regressions
- `roc.js`
  - bootstrap and permutation curve-difference helpers
- `survival.js`
  - pairwise comparison correction handling
  - median survival ratio summaries
  - Cox-model and hazard-ratio derived helper outputs

## UI Presentation Coverage

`__tests__/integration/stats.ui.presentation.branches.test.js` covers UI-exposed statistics presentation branches that are outside pure numerical oracle comparison:

- `box.js`
  - pairwise post-hoc presentation
  - repeated-measures non-parametric presentation
  - grouped multiple-comparison presentation
- `scatter.js`
  - ungrouped regression summary, model-detail, and coefficient-card rendering
- `line.js`
  - correlation summary rendering
  - forecast accuracy card rendering
  - reporting-card integration
- `pie.js`
  - goodness-of-fit summary rendering
  - pairwise contingency rendering
- `hist.js`
  - descriptive summary cards
  - fit-diagnostic cards
  - distribution-comparison card rendering
- `roc.js`
  - ROC metrics presentation
  - PR metrics presentation
  - graph-type-specific comparison-control options
- `survival.js`
  - log-rank and pairwise log-rank cards
  - hazard-ratio and median-ratio cards
  - Cox coefficient, diagnostics, residual, and Schoenfeld cards
- `pca.js`
  - PCA summary/reporting cards
  - MDS inertia/stress presentation
- `heatmap.js`
  - correlation-matrix statistics presentation
  - value-summary / matrix-summary presentation

## UI Persistence Coverage

`__tests__/integration/stats.ui.persistence.restore.test.js` covers statistics persistence and UI restoration paths that are separate from the live rendering assertions:

- payload restore for `box`, `scatter`, `line`, `pca`, and `heatmap`
- cached stats-panel restore for `pie`, `hist`, `roc`, `survival`, `pca`, and `heatmap`
- saved statistics HTML reattachment and stats-panel hydration after component restore

## Current Scope Boundary

The Python oracle intentionally focuses on deterministic numerical outputs.

Currently excluded from oracle coverage:

- config-only or UI-only options that do not change deterministic numeric outputs
- only purely cosmetic report-layout choices that do not change which statistics cards are rendered
- PCA graphics such as scree overlays, loadings plots, and biplots, unless a stable numeric hook is exposed
- Cox-model secondary summaries such as Harrell's C and residual cards, until dedicated deterministic hooks/oracle implementations are added

## Running

- Full test suite:
  - `npm test`
- Statistical differential suite only:
  - `npm run test:stats`

## Environment Requirements

- The oracle uses Python `3.12.10`, pinned in `.python-version`.
- Install the exact oracle dependency set with `python -m pip install -r requirements-stats.txt`.
- Validate the interpreter and every direct/transitive pin with `npm run test:python:check` before running `npm run test:stats`.

The Jest helper tries, in order:

1. `PYTHON_BIN` (if set)
2. `python`
3. `py -3`

## Extending Coverage

1. Add new curated cases to `__tests__/fixtures/stats-oracle-cases.json`.
2. Implement the operation in `scripts/stats_oracle.py`.
3. Add JS-side execution logic in `runJsCase(...)` inside `__tests__/statistical-oracle/stats.differential.python.test.js`.
4. Add case-specific comparison rules in `compareCaseResult(...)`.
5. Add randomized generation and metamorphic properties when applicable.

## Design Notes

- Tests compare with explicit tolerances (absolute + relative) to avoid brittle floating-point failures.
- Randomized tests use deterministic seeds for reproducibility.
- Curated and randomized tests run together to provide both targeted and broad statistical validation.

## Verified coverage boundary (2026-10-11)

Named-method references: [SciPy Dunnett](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.dunnett.html), [PMCMRplus Dunnett T3 source](https://raw.githubusercontent.com/cran/PMCMRplus/master/R/dunnettT3Test.R), and [Motulsky and Brown's ROUT paper](https://link.springer.com/article/10.1186/1471-2105-7-123). ROUT here fits a constant location rather than an arbitrary nonlinear curve.

Reproducible named-method checks use `__tests__/statistical-oracle/stats.namedMethods.test.js` and `scripts/stats_oracle.py`. For Dunnett, groups `[10,12,15,19]`, `[20,21,25]` (control), `[4,8,9,11,14,18]` give first adjusted p = 0.05615419346 versus high-precision SciPy 0.05615416757; the 90% interval is [1.13529217, 14.86470783]. T3 groups `[1,2,3]`, `[2,5,10,12]`, `[0,1,2,3,4,5]` give adjusted p = 0.23183234830 for the first pair, matching independent adaptive integration. ROUT on `[8,9,10,11,12,9,10,11,10,100]` excludes source index 9: fitted location 10.00540066 and RSDR 1.27571337 versus SciPy score-root values 10.00540064 and 1.27571335. SciPy Dunnett's public confidence interval uses randomized integration; its interval check has an explicit 0.012 absolute tolerance, while the more precise probability reference uses two million integration points. These are bounded numerical checks, not universal accuracy guarantees.

Helper existence and finite p-values do not establish statistical correctness. The Box oracle now checks production preprocessing and custom comparisons, missing subject rows, tied Friedman resampling, control-only Sidak families with unequal sample sizes and chosen confidence levels, and decimal signed ranks against independent SciPy/Python Decimal/exhaustive permutations. Raw-data rank tests retain exact ties and adjacent representable observations. Unit contracts check single-Grubbs family thresholds, retained MAD flags, and explicit diagnostic/test separation. Browser contracts check full reports, owner isolation, archive reopen and recalculation; integration contracts preserve historical values while requiring recalculation for changed algorithms.

Paired rank-biserial now shares Wilcoxon's midrank sums, excludes zero differences, and is unavailable when every difference is zero. The oracle compares weighted effects with independent SciPy ranks over Python Decimal differences; cases cover ties, zeros, missing subjects, decimal ties and reversed groups. Friedman mode-selection cases assert the actual calibration separately from its probability: forced Monte Carlo stays Monte Carlo, tractable exact distributions retain within-subject ties, and oversized exact requests explicitly disclose Monte Carlo fallback. Its exact reference enumerates independently ranked row assignments. Worker, historical-result and browser archive tests cover both changes; scenario metadata maps their direct evidence. Algorithm version changes preserve historical values as stale pending explicit recalculation.

The grouped Box `nestedRepeatedTwoWay` analysis treats groups as independent, subjects as nested within groups, and exactly two conditions as the repeated factor. It tests the group effect against subjects-within-group error and condition plus interaction against subjects-within-group-by-condition error. It supports complete balanced data only; missing or unequal group sizes, more than two repeated conditions, and zero error variance are blocked. It reports omnibus tests without automatic post-hoc comparisons. Two conditions make sphericity automatic, but interpretation still assumes independent subjects, approximately normal residuals, and comparable between-group variances for subject means and within-subject differences. The F tests are checked against independent statsmodels OLS contrasts and exercised through the real Box worker, advisor, result report, and archive reopen. This bounded design is consistent with [R's ANOVA documentation](https://stat.ethz.ch/R-manual/R-devel/library/stats/html/aov.html), which describes error strata and warns that multi-stratum unbalanced analyses are inefficient; models beyond this scope require a validated mixed-effects implementation such as [nlme](https://stat.ethz.ch/R-manual/R-devel/library/nlme/html/lme.html).

The legacy saved option keys `dunnett`, `dunnettT3`, and `rout` identify Sidak control procedures and MAD flags respectively; they do not certify the named statistical methods. New saved IDs `dunnettTest`, `dunnettT3Test`, and `routTest` select the named methods without changing those historical IDs. Dunnett uses correlated multivariate-t many-to-one calibration and common residual variance; T3 uses all-pairs studentized maximum modulus with continuous Welch degrees of freedom. Its unequal-variance coverage is approximate, and PMCMRplus rounds the degrees of freedom, so exact R-package parity is not claimed. ROUT specializes the published adaptive Lorentzian algorithm to a constant-location model (one fitted parameter), uses the 68.27% residual percentile with N/(N-1) correction, and screens at most floor(30% of N) residuals. It does not implement arbitrary nonlinear curves or certify universal FDR control. Its subsequent exclusion-based inference is exploratory. Independent references use SciPy Dunnett/multivariate-t, adaptive SciPy integration for T3 and SciPy root solving of the ROUT score equations. Grubbs exclusion is exploratory, Welch/Sidak intervals have approximate marginal calibration, and MAD/BH scores have no validated FDR guarantee. The previously failing complete Box and Scatter statistics integration files now pass (11 and 8 cases respectively); Scatter also passes strict leak enforcement. The complete serial integration lane remains unverified in `issues.txt`.

## Numerical audit continuation checkpoint (2026-12-01)

This is a bounded validation checkpoint, not a release certificate. The checkout contains concurrent/uncommitted work. The previous complete statistical-oracle project completed 10/10 suites and 65/65 tests before the continuation changes. The first continuation group passed 4/4 suites and 63/63 tests. The latest group passed 6/6 suites and 87/87 tests, with no failures or skips. These overlapping runs must not be summed as unique coverage.

Latest command (PowerShell, from repository root):

```powershell
$env:TEST_REQUIRE_PYTHON_ORACLE='1'
node node_modules/jest/bin/jest.js --runInBand --runTestsByPath __tests__/statistical-oracle/stats.numeric-stress.test.js __tests__/statistical-oracle/stats.matrix.scatter.test.js __tests__/unit/box.assumptions.test.js __tests__/unit/stats.audit.remediation.core.test.js __tests__/workers/box.worker.test.js __tests__/workers/scatter.worker.test.js --silent
```

- Bartlett: local, scaled log variances; zero variances handled explicitly rather than replaced with machine epsilon. The old p=0.389907 became p=1 on scaling by 1e-12. SciPy Bartlett comparisons cover scales, offsets and constant groups.
- Brown-Forsythe: local median deviations and scale-conditioned ANOVA, validated against SciPy median Levene including empty-group admission.
- Shapiro-Wilk: independent SciPy checks across offsets and scales.
- LOWESS: scale-free local X, rank-one tied-X weighted mean, independent SVD fits and scale/translation witnesses. Span is not a fitted-parameter count. No unsupported degrees of freedom, residual standard error, AIC/AICc/BIC, adjusted R-squared or parametric diagnostics are inferred. Descriptive fit metrics remain.
- Observation admission: blank/missing and nonnumeric types are not zeros in corrected Box summary/normality/rank and paired/independent equivalence paths. Complete paired records are required. The Python oracle checks paired missingness. Full typed-string/boolean policy across every analysis is not yet certified.
- Box and LOWESS result contracts have advanced; end-to-end migration of historical results and exact owner-local restoration must still be verified on final source.

References: [SciPy Bartlett](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bartlett.html), [SciPy Levene](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.levene.html), [SciPy Shapiro-Wilk](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.shapiro.html), [statsmodels LOWESS](https://www.statsmodels.org/stable/generated/statsmodels.nonparametric.smoothers_lowess.lowess.html).

### Release blocker: regression routing is not yet authoritative (GTX-091)

The actual unmounted Scatter test hook on x=1..8, y=[3.4,5.2,7.7,9.5,11.8,14.1,15.9,18.5], with Deming errorRatio=2.5, returned slope 2.1511904761904765 and intercept 1.0821428571428544 (ordinary least squares). Independent weighted total least squares from the first right singular vector of centered [x, y/sqrt(2.5)] gave slope 2.15290617682371 and intercept 1.0744222042933043. Rescaling both columns by 1e-12 preserves the independent slope but makes the mounted estimator's centered cross-product 9.035e-23, below its hardcoded 1e-18 threshold. The unmounted probe is not a mounted UI reproduction. The mounted threshold, generic fallback and bootstrap/diagnostic contracts are source findings. The current near-linear matrix passes despite the wrong unmounted coefficient routing. Independent reference and estimator admission must be verified together.

The reference for Deming itself currently mirrors the mounted formula and cutoff. Further source-level independence gaps include handwritten forecasting and survival rank tests, ROC/PR and DeLong calculations, and methods without full dimension-reduction numerical coverage. They require a method-by-method ledger and appropriate external packages, direct mathematical references or exhaustive small-case enumeration, with explicit applicability and tolerance justification. A hand-coded reference is not automatically independent. A test-hook result is not proof of the mounted estimator identity. Avoid labeling valid descriptive outputs as inferential ones or unavailable statistics as zero.

Certification requires actual model identity, independently checked estimates and inference (including confidence intervals), invalid-domain admission, metamorphic scale/offset and permutation tests where applicable, missing/tied/degenerate/extreme inputs, owner and worker parity, historical result migration, and frozen-checkout release verification. Existing historical algorithm-specific limitations remain in force. See GTX-085, GTX-090, GTX-091, GTX-044 and GTX-053.


## Shared regression admission and numerical basis checkpoint (2026-12-01)

GTX-091 implementation: model identity is authoritative. Failed/unknown models and excluded fit ranges cannot turn into OLS. Raw linear fits share a local scaled basis, including through-origin, inverse-X/Y weights and Huber IRLS. Predictor-based WLS coefficient inference assumes correctly specified inverse variances; response-dependent weights and Huber have no conventional OLS inference. Deming uses a whitened centered covariance eigensolution, with lambda = Var(error Y)/Var(error X); orthogonal regression fixes lambda=1. Historical numeric ratio is unchanged. Approximate delete-one jackknife t intervals replace the non-deterministic bootstrap; invalid/degenerate deletions or zero estimated SE cannot certify uncertainty. OLS residual diagnostics and information criteria are not supplied for errors-in-variables or LOWESS. Independent NumPy SVD and deletion-based jackknife compare estimates, objective, SE, p and intervals. statsmodels WLS and RLM fixtures distinguish weighting and robust fits. Workers use production estimators, and tests assert the returned model ID rather than accepting close OLS coefficients.

Shared Pearson tail calculation uses scaled centered vectors and their sum/difference norms, preserving nonzero near-perfect correlation p-values, with complete-pair admission. Scatter/Line/worker share association dispatch; Heatmap Pearson inference shares the tail calculation, but coefficient-only/clustering extreme-scale parity remains unverified. A compact serializable numerical prediction basis is retained by fitted summaries and the Scatter worker for linear, through-origin, polynomial, Deming, orthogonal and LOWESS. Tests check exact predictions after JSON roundtrip. Legacy result contracts advance without introducing shared tab state; historical numerical results require recalculation.

Validation: initial five-suite group 65/65; broader eleven-suite group 125/127 initially, two stale cache-version assertions corrected and both affected suites passed 40/40 on rerun; full statistical-oracle project 10/10 suites, 71/71 tests, Python required, no skips; final cleanup group 23/23 across mounted regression persistence, architecture and component tests. Runs overlap, so counts are not additive. This is not a frozen-release or exhaustive browser archive certification. GTX-091 remains verification-open; GTX-092 tracks Gaussian AICc nuisance-parameter count and the wider likelihood/comparison contract. See issues.txt for remaining scope.

## Model-specific likelihood and comparison checkpoint (2026-12-01)

Gaussian AIC/AICc/BIC use the full log likelihood and include the estimated residual variance in K; coefficient degrees of freedom continue to use mean-parameter count. No finite AICc when N<=K+1. The independent statsmodels OLS reference checks small-sample eligibility. A ranking witness uses N=8, RSS ratio exp(-7/8), and two versus three mean parameters: the old criterion selects the larger model; the corrected criterion selects the simpler one. Grouped lognormal regression uses the same ten fitted observations and a common variance, with the original-scale Jacobian; independent statsmodels reference AICc is 56.48283213841883 common and 42.39669559636247 separate. An exact linear series is eligible for a pooled variance even when its own likelihood has no finite maximum. Box/Histogram cannot select an unavailable distribution. Separated logistic has no finite ordinary MLE AIC. Conditional AR search uses common holdback and statsmodels AutoReg for independent order/likelihood verification; this is not exact ARIMA, and forecast interval calibration remains separate. Absolute full-likelihood AIC values are not interchangeable with reduced-constant historical or Prism values. Unsupported WLS/robust likelihoods and unvalidated AICc corrections remain unavailable.

Initial 17-suite grouped test run: 218/219, one stale assertion requiring finite separated-logistic diagnostic AIC. After correction and six new ranking/domain/grouped witnesses, eight-suite follow-up passed 150/150. Final five-suite pooled-variance and contract batch passed 78/78. Runs overlap, so totals must not be added. Four Python-required oracle suites passed in the initial run. Mounted regression persistence and cross-component architecture also passed. Full frozen release and two-owner archive/migration certification remain open; the residual diagnostic contract requires a separate coordinated refactor (GTX-094).

## GTX-094: model-specific residual diagnostics (2026-12-02)

Independent Python operation regression_residual_diagnostics uses statsmodels OLS on original or log response, an independently fitted saturated X-level dummy model and its nested-model F comparison, SciPy Jarque-Bera/skew/excess kurtosis, statsmodels studentized Breusch-Pagan, linear RESET and deletion-based OLS influence. The repeated-X exponential witness has log-scale SSE 0.7680478462013836 (pure error 0.7391996654718084, lack of fit 0.028848180729575273), not original-scale SSE 126.9846755583489. The oracle compares both component entry points, not another Graphitix formula. Regression summary JSON and worker tests verify projection identity, excluded range/domain rows, and correct conditional-median interval metadata. Binary and shared-parameter conditional test eligibility, AR/Holt-Winters warmup, inverse prediction, version invalidation and independent DataView owners have explicit negative witnesses.

Validation: 13 suites 200/200; final overlapping 7 suites 129/129; Chromium forecast controls and AR/Holt-Winters two-owner archive/legacy restoration 3/3 (artifacts/gtx094-20261202-browser.json). Counts are not additive. Numerical reference agreement is not a proof of exact small-sample residual calibration; Jarque-Bera and Koenker are asymptotic and nonlinear lack-of-fit approximate. Future model-specific weighted, Bernoulli and time-series tests require independent calibration before admission. Full browser A/B residual/archive migration and frozen release validation remain open.

## Extreme-scale vector geometry checkpoint (2026-12-02)

Actual Heatmap worker failed at scales 1e-200 and 1e200: identical vectors had Pearson/uncentered distance 1, and valid z-score normalization was skipped. The shared scaled-vector geometry now returns distance 0 and the same z scores as ordinary units. Missing ranks: [1,2,3,4,NaN] and [1,NaN,2,3,4] have perfectly concordant paired-complete ranks, yet the worker gave distance 0.01801949366927147; corrected to 0. The independent Python vector_geometry operation uses SciPy Pearson/Spearman/cosine/zscore and NumPy SD in power-of-two-rescaled coordinates. The worker and mounted component test paths verify the actual transformed matrices, including filtering and source immutability; numerical versions prevent stale archive results from masquerading as current. Association contract scaled-association-v2, Heatmap render version 6, materialized numerical version 2. A constant complete vector or a vector with fewer than two observations remains an exact zero-vector representation for optimized average-linkage distances (undefined correlation -> distance 1).

Original D?Agostino witness independently verified on current engine: K?=6.405442466590726, p=0.04065143129921626, matching SciPy. Complete statistical-oracle checkpoint: 10 suites, 73 tests, no skips (non-frozen checkout). Initial targeted batch 80/81 with one genuine optimization admission regression; corrected worker rerun 23/23. Counts overlap. This is not a full release certificate.

### Remaining statistical architecture and independent-reference ledger

| Area | Reference / present coverage | Remaining correctness or validation |
| --- | --- | --- |
| Scalar shape and normality, LOWESS, linear/robust/EIV regression | SciPy, statsmodels, NumPy SVD and deletion witnesses | Remaining scalar extremes and archive/owner migrations; nonlinear scale-aware solver not covered |
| Heatmap coefficients, ranks, SD and normalization | Independent scaled SciPy/NumPy, actual worker/component transformations | Shared clustering authority, centroid missingness/inversions, RMS/packed-distance precision; independently certify full linkage matrix |
| Nonlinear/global regression | Existing constrained-fit references, independent likelihood and parameter counts | Confirmed response-unit changes in separate and shared fits; shared scaled solver, Jacobian/inference and profile optimization refactor |
| ROC and PR | Hand-coded rank/threshold and placement references, SciPy tests for associated inference | Independent metric reference (e.g. pinned sklearn or equivalent), DeLong midrank/contrast reference and pairing/missingness contract; degenerate comparison and saved-result identity defects |
| Survival | Independent statsmodels PHReg and selected score checks | Hand-coded logrank/Gehan/trend and Kaplan-Meier uncertainty need independent survival-package or exhaustive small-case references |
| Forecast | statsmodels AutoReg for conditional order/likelihood, independent regression diagnostics | Independent forecast interval calibration and Holt-Winters comparison; preserve conditional model semantics |
| PCA/MDS | Existing component/example and numerical fixtures | Independent eigenvalue/subspace comparisons with degeneracies, scaling and export/owner persistence |

The confirmed grouped one-phase decay scale witness changes shared K from 0.714973515166093 at scale 1 to 0.6978202721906962 at scale 0.001, and normalized separate SSE from 0.0032084953110012226 to 0.004447794860176533. This is a shared nonlinear estimator architecture issue, not just grouped tolerance. Worker centroid linkage with missing coordinates returns final distance 9.899999618530273 instead of 9.875031645518915; ROC paired-result signature can remain unchanged when actual admissible paired subjects change. These remain explicit correctness blockers in issues.txt. Do not substitute common-code agreement or passing ordinary-data oracle cases for independent calibration and complete release certification.


### 2026-12-02 - Nonlinear, clustering and paired ROC follow-up

- `heatmap_linkage_reference`: SciPy hierarchical linkage on complete Euclidean input with independent RMS normalization; exhaustive NumPy available-coordinate centroid recomputation with SciPy distance/correlation for missing/generalized centroid cases. Tests cover 1e-200 and 1e200 distance scales and centroid inversions.
- `grouped_decay_reference`: independent variable projection eliminates amplitudes analytically, SciPy scalar rate optimization and analytic Jacobian covariance; compare separate/shared fits at five response scales, not only agreement between the production paths.
- `nonlinear_weighted_gaussian_reference`: SciPy trust-region least squares with normalized relative weights; independently evaluate Huber loss with fixed scale and outer MAD updates. Tests check coefficient accuracy, original-scale residual metrics and explicit unavailable ordinary inference across 1e-8 to 1e8.
- 4PL: existing independent SciPy multi-start fit on noisy sigmoid; compare scale-conditioned coefficients, SSE and predictions across 1e-6 to 1e6. Existing raw/summary and profile tests exercise the common optimizer.
- Paired ROC: SciPy average-rank placement contrasts and normal tail, changed identity/missingness, degenerate comparison, reordered pair identity, report roundtrip. Constant bootstrap replicates also yield unavailable inference, by design. Reference: SciPy least_squares https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.least_squares.html ; GraphPad weighted regression https://www.graphpad.com/support/faqid/1355/ ; pROC var https://search.r-project.org/CRAN/refmans/pROC/help/var.html .

Historical witnesses above record pre-fix behavior. These corrections do not certify every statistical procedure, weighted/robust uncertainty, all browser archive migrations or a frozen release. The remaining independent-reference ledger and release verification stay in issues.txt.

Validation checkpoint: initial broad batch 19/20 suites, 241/242 tests (obsolete 3PL signature expectation); subsequent focused batch 8/10 suites, 157/160 tests (equivalent 4PL reference parameterization and two unavailable-inference assertions). Corrective reruns passed 2/2 suites, 41/41 tests and 3/3 suites, 50/50 tests, including independent weighted/Huber/4PL stress, grouped decay/covariance, centroid references, Scatter matrix and summary moments. All observed failures resolved without relaxing numerical tolerances. Counts overlap; this is staged validation, not a single frozen full-release run. Real-browser owner/archive migration remains open.

## Gaussian repeated-measures REML with Kenward-Roger inference

The ordinary grouped Box analysis fits saturated cell means and a Gaussian
subject random intercept, nested within independent groups, with common
residual variance. Subject rows are preserved; missing/excluded observations
are not imputed. Fixed effects are equal-weight Type III hypotheses, and the
same fitted covariance serves all marginal means and contrasts. Only Holm,
Bonferroni and unadjusted comparisons are admitted. Holm intervals are nominal;
Bonferroni simultaneous intervals use the actual multiplicity-family size.

References: Kenward and Roger (1997), *Biometrics* 53:983-997,
https://doi.org/10.2307/2533558; Halekoh and Hojsgaard (2014),
*Journal of Statistical Software* 59(9), https://doi.org/10.18637/jss.v059.i09.
The production JavaScript uses subject-block eigencomponents, scaled QR,
profiled REML and covariance derivatives for the two linear variance components;
it does not port R package code or depend on R at runtime.

The independent oracle uses R 4.4.2, lme4 1.1.37, pbkrtest 0.5.4 and
jsonlite 2.0.0. The regular statistical-oracle project checks the versioned
R-generated fixture, not a second implementation of the JavaScript formulas.
The live gate invokes the pinned R packages and checks freshly calculated
results without replacing the fixture:

\`\`\`powershell
$env:GRAPHITIX_RSCRIPT = 'C:\Program Files\R\R-4.4.2\bin\Rscript.exe'
npm run test:stats:reml:live
\`\`\`

Fixture regeneration is explicit: \`node scripts/generate-mixed-effects-oracle.cjs\`.
Cases are synthetic and deterministic (\`test-support/mixedEffectsCases.js\`).
The tests compare fit, variance components, adjusted covariance, F, fractional
degrees of freedom, scaling, p-values, intervals and ordinary grouped contrasts
with both family policies, and check offset/scale invariance and invalid designs.

Scope: this is not a general mixed-model engine. The current model does not
fit random slopes, AR(1) or unstructured covariance, or summary-only data.
Non-estimable cells, singular hypotheses, and unresolved large variance ratios
are rejected. An estimated zero random-intercept variance does not silently
switch to an independent analysis; KR inference is withheld. The scalar
optimizer brackets stationary minima on a finite log-ratio grid, not a
mathematical proof of global optimality over arbitrary designs. Wider numerical
stress, boundary inference and broader browser/legacy archive certification
remain separate release-validation tasks.
