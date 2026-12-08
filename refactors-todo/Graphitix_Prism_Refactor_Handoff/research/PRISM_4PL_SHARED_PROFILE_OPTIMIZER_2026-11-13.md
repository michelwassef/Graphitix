# 4PL shared nonlinear optimizer: independent evidence and scope

## Root cause

Graphitix's specialized 4PL Adam multistart fit had no fixed-parameter callback for the existing shared profile-likelihood engine. The default fit was numerically sound for Prism's two dose-response datasets, but an owner selecting profile intervals was shown `unavailable` and the native Prism 95% profile method was not mapped to the owner.

## Refactor

Retained the specialized multi-start code as the optimizer's initial basin search (no performance cost for the default path). Added **one model-coordinate adapter** around the existing bounded LM fitter for the final constrained refit, including non-separable physical constraint Top > Bottom. Fixed Bottom and Top use independent logSpan representations; fixed LogEC50 and HillSlope use independent bottom/logSpan coordinates. This is the same shared optimizer and objective used by the other nonlinear models, with one reusable extra-SS F endpoint driver. There is no duplicate profile algorithm and no saved Prism curve/result data in Graphitix calculations. All results are owner-scoped and serializable.

## Native numerical oracles

Original independently Prism-authored native reference projects (external to distribution): `drug-response.prism` and `multiple-graph-types-merged.prism`. Both have two source series and 95% profile likelihood method; original source data feed Graphitix, while Prism results are read solely in tests after independent fitting.

| Series | Parameter | Prism lower | Prism upper | Graphitix lower | Graphitix upper |
|---|---|---:|---:|---:|---:|
| No inhibitor | Bottom | -41.987319 | 23.860969 | -41.987191 | 23.861025 |
| No inhibitor | Top | 348.852658 | 395.981462 | 348.852669 | 395.981475 |
| No inhibitor | LogEC50/LogIC50 | -7.335667 | -6.992881 | -7.335667 | -6.992881 |
| No inhibitor | HillSlope | 0.664440 | 1.201943 | 0.664440 | 1.201943 |
| Inhibitor | Bottom | -23.471910 | 29.695193 | -23.471877 | 29.695177 |
| Inhibitor | Top | 323.865512 | 378.697906 | 323.865502 | 378.697892 |
| Inhibitor | LogEC50/LogIC50 | -6.190746 | -5.844184 | -6.190749 | -5.844184 |
| Inhibitor | HillSlope | 0.640919 | 1.327657 | 0.640919 | 1.327657 |

Expected test-borne 4PL SSE: 18756.60791865 (n=27) and 18003.33531717 (n=29); native SSE and all CIs checked independently with strict tolerances. Precision varies slightly by optimizer environment; no Prism numerical results become inputs.

## Tests and performance

- `node scripts/test-prism-atlas-4pl-profile.cjs /path/to/extracted/PRISM_REFERENCE_ATLAS`: native 4PL estimates, profile CI endpoints, EC50, SSE and source mutation on two original projects.
- `node scripts/test-regression-profile-likelihood.cjs`: 95% and 99% profile widening, OLS-only semantics, 10x Y scaling, negative HillSlope, perfect fit failure, monotone derived EC50, fast default, coefficient-summary serialization and existing one-phase decay behavior.
- `python scripts/test-prism-atlas-4pl-profile-browser.py /path/to/extracted/PRISM_REFERENCE_ATLAS`: native project import, two linked tabs with separate analysis state, original X/Y edits, profile recalculation and `.graph` reopened CI comparisons. Passed on headless Chromium.
- Seventeen selected existing Node suites passed; full Jest/Playwright CLI and actual installed Prism E5 not run.
- `node scripts/benchmark-nonlinear-profile.cjs 5`: deterministic 27-observation synthetic 4PL, warm-up then five samples; Node v22.16.0 median ordinary 209.22 ms; requested profile 313.05 ms (158 constrained refits), roughly 104 ms incremental cost. No external library comparison could be run because the package is not available offline and npm registry DNS failed. Thus the existing optimizer is retained in production.

## Explicit limits

Automatic Prism 4PL translation requires the independently verified unweighted OLS, individually replicated, unconstrained native profile, and computed log10(X) primary dataset. Non-OLS ordinary F profiling is never claimed. General nonlinear families remain per-model constraints; higher parameter counts, asynchronous profiling for very large datasets, general-purpose optimizer backend consolidation, native Prism E5 writes and exact screenshot fidelity remain separate tasks. The agonist-specific Prism EC50 terminology and Graphitix's existing `LogIC50` model label are not fully normalized and are tracked in root `issues.txt`.
