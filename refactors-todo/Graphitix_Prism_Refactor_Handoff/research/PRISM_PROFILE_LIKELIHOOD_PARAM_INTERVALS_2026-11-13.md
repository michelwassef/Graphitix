# Prism profile-likelihood CI — independent numerical validation (2026-11-13)

## Method

The shared nonlinear ordinary-least-squares regression fitter computes the best-fit SSE and residual degrees of freedom `df = N - P`. For each free parameter, it fixes a trial parameter value, reoptimizes the remaining parameters with **the same OLS objective and bounds**, and finds the crossings of `SSE_profile / SSE_best = 1 + F_(1,df; confidence)/df`, using `t_(1-alpha/2,df)^2 = F_(1,df; confidence)`. This is **not** a quadratic/Wald approximation for the parameter CI. Bounds and convergence are checked, and non-identifiable/perfect/unsupported cases explicitly report unavailable limits; there is no fictitious Wald fallback. The separate curve confidence band retains the existing covariance/Jacobian calculation.

Prism documentation: https://www.graphpad.com/guides/prism/latest/curve-fitting/reg_how_confidence_intervals_are_c.htm (extra sum-of-squares F profiling); https://www.graphpad.com/support/faq/how-does-prism-compute-confidence-and-prediction-bands-for-nonlinear-regression/ (curve bands).

## Independently authored fixture: `confidence-bands.prism`

The native project is externally supplied with `PRISM_REFERENCE_ATLAS.zip` and is excluded from redistributed program archives. The executable Graphitix model consumes only **raw observations and native fitting parameters**. All Prism saved numeric results are read only by Node/Python validation processes after Graphitix independently computes the output.

| Fitted parameter | Prism 95% profile CI | Graphitix 95% profile CI | Status |
|---|---:|---:|---|
| Y0 | 8419.1804–10966.6634 | 8419.1802–10966.6653 | Pass |
| Plateau | 813.1740–1479.7538 | 813.1738–1479.7537 | Pass |
| K | 0.23873037–0.38624095 | 0.23873043–0.38624098 | Pass |
| Half Life (ln(2)/K) | 1.7946–2.9035 | Derived from K profile endpoints | Pass |
| Tau (1/K) | 2.5891–4.1888 | Derived from K profile endpoints | Pass |

Fitted SSE: Prism 12,555,343.331638 versus Graphitix 12,555,343.331682. `N=37`, `P=3`, `df=34`; each endpoint uses the one-degree extra-SS F threshold. All native intervals are **asymmetric**, not covariance-based. Synthetic tests (not independent Prism evidence) cover 99% limits, scaling, model reuse, perfect-fit/nonidentifiable and robust-fitting rejection. The 95% graphical curve band remains independently recomputed by the existing method.

## Runtime and lifecycle

`node scripts/test-regression-profile-likelihood.cjs` and `node scripts/test-prism-atlas-one-phase-decay.cjs PRISM_ATLAS` pass. The real-Chromium `python scripts/test-prism-atlas-one-phase-decay-browser.py PRISM_ATLAS` verifies original points, fit/band, owner-selected profile method, raw edit, changed profile endpoints and a fresh `.graph` restore with exactly the same new parameter intervals and chosen UI control (no JavaScript page errors). Fourteen selected Node regression suites pass, including pre-existing Prism analysis import, drug-response, linked data, native writeback candidates and computed-result scope tests. This is internal Graphitix `.graph` reopening, **not native Prism-application certification**.

## Performance and limits

For 37 observations and three free parameters, profiling requested approximately 125 constrained refits and roughly 100 ms on one Node measurement. Default Wald calculation does not perform constrained refits. The constrained optimizer reuses warm starts and skips covariance estimation in intermediate fits. Larger/ill-conditioned models cost more, and failed/bounded endpoints surface their status rather than fabricated intervals. The specialized nonlinear 4PL optimizer does not yet use the general parameter-freezing interface; requested profile intervals for it are explicitly unsupported. A shared optimizer/parameter-constraint normalization is the necessary future refactor, recorded separately in `issues.txt`. Entered uncertainty tables intentionally excluded by the user remain excluded.
