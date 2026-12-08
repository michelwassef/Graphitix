# Prism one-phase decay + confidence bands: independent validation (13 November 2026)

Reference file (kept external): `PRISM_REFERENCE_ATLAS/confidence-bands/confidence-bands.prism`, authored in GraphPad Prism. The graph contains one original XY source table (`13` X rows, `37` nonempty Y observations), one native observed plot, and one independent native fitted-curve plot.

## Implemented contract

Prism native UUID lineage: source sheet/data series -> one `NONLINEAR_REGRESSION` analysis -> one computed curve dataset. Executable recipe requires an exact one-phase-decay equation `Y=(Y0 - Plateau)*exp(-K*X) + Plateau`, individual Y replicates, nonweighted ordinary LS, automatic starting seeds, no outlier handling or model comparisons, and specified 95% confidence curve band. Invalid or ambiguous metadata fails closed for the fit; the original table remains importable. Existing Scatter statistics engine and nonlinear interval code calculate all numerical results. The imported Prism saved `results.json`, estimated coefficients, and band data tables are never imported as Graphitix's calculated results.

## Independent numeric validation

| Metric | Prism saved reference | Graphitix recomputed |
| --- | ---: | ---: |
| Y0 | 9593.48198 | 9593.47635 |
| Plateau | 1153.74257 | 1153.74257 |
| K | 0.304217… | 0.3042172088 |
| SSE | 12,555,343.331638 | 12,555,343.331682 |
| First confidence-band half-width, x=1 | 619.34489257 | 619.34472424 |

The slight Y0 difference and other numerical tolerances are documented and checked by `scripts/test-prism-atlas-one-phase-decay.cjs` and its live Chromium counterpart. Actual Chromium SVG contains 37 observed-point elements, 1 independent Graphitix regression curve and 1 95% confidence-band element. An original Y change from 6532 to 8500 results in SSE 12,072,215.613196. The recomputed fit and band survive `.graph` save/reopen with the same data and owner settings. This is an actual browser acceptance of the internal .graph round trip, not an installed GraphPad Prism Save As certification.

## Important limitation

The 95% *curve* confidence band is calculated using the existing Graphitix nonlinear covariance/Jacobian and t-distribution machinery; it matches the independently saved native band within ~0.1 in the checked first point. Prism also saves profile-likelihood *parameter* confidence intervals, which are a different statistical object and are not reproduced/imported. Rendering all original reference PNG styles and all native nonlinear regression model options remains unfinished. There is no fabricated claim of full native writeback E5.
