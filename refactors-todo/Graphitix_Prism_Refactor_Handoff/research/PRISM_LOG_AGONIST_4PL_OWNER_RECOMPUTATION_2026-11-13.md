# Prism native log-agonist 4PL: parameter-only owner recomputation (13 November 2026)

## Scope and independent evidence

Reference: **original, external** `PRISM_REFERENCE_ATLAS.zip` — `drug-response/drug-response.prism` and the independent copy in `multiple-graph-types-merged/`. The native projects and their saved numeric regression results are **not** redistributed. Offline browser comparison reads the saved `results.json` only in the **Python test process**, after Graphitix computes its own fits. The application never reads those numerical results into the owner.

- Native chain: editable raw XY dataset -> `LOG10(X)` only (`Y` and all three Y replicates/condition preserved) -> individually fitted unweighted log-agonist variable-slope 4PL -> two distinct native graphs.
- Native equation: `Y=Bottom+(Top-Bottom)/(1+10^((LogEC50-X)*HillSlope))`. Graphitix's existing dose-response 4PL fitting engine uses the same equation on **log10** concentration input. `LogEC50` is mathematically the engine's `LogIC50` parameter; this is a parameter-name mapping, not a change to the equation.
- Eligible recipe requires exact native input UUID chain, the equation and parameter list, all-data analysis, individual-replicate LS, no weighting, no outlier handling, no constraints, no interpolation, no curve bands, no comparisons, valid automatic per-series initial guesses. Unsupported options fail closed **for the fit** but do not discard the independently valid X transform.
- **Merged-project anomaly:** copied native analysis input UUIDs changed but embedded automatic-start UUIDs retained their old values. A cautious fallback accepts the seed values only where *none* of those UUIDs match current input identities, and every starting-value entry agrees with the verified native input order, column index and exact trimmed title. Partial/mixed remaps are rejected. This is not blanket UUID inference.
- The shared `prismAnalyses` projection installs only parameter recipes. Scatter installs the recipe into the exact derived owner, routes computation into its existing grouped-series engine, and renders two **Graphitix-produced** trend paths. The raw owner has no native fit. Imported Prism **profile-likelihood** confidence limits are unsupported; no CI/PI band is produced, and Graphitix covariance-based intervals must never be represented as Prism-equivalent.
- Performance: native per-series starts are used once each. The older redundant grouped-global re-fit is skipped when these independent native seeds are present. Source edits use the existing owner-scoped invalidation, and normal caching/reopening; no new optimizer, scheduler, or global state.

## Measured numerical parity (external Prism results, tolerance is numerical not exact-iteration)

| Series | Parameter | Native Prism saved estimate | Graphitix independently recomputed | Absolute difference |
| --- | --- | ---: | ---: | ---: |
| No inhibitor | Bottom | -8.1494726141 | -8.1527880719 | 0.00331546 |
| No inhibitor | Top | 370.5630832930 | 370.5632665110 | 0.00018322 |
| No inhibitor | LogEC50 / LogIC50 | -7.1677639239 | -7.1677741683 | 0.00001024 |
| No inhibitor | HillSlope | 0.8944486907 | 0.8944381205 | 0.00001057 |
| No inhibitor | SSE | 18756.60791864 | 18756.60795426 | 0.00003562 |
| Inhibitor | Bottom | 4.7860996255 | 4.7860547874 | 0.00004484 |
| Inhibitor | Top | 347.8360639812 | 347.8359594849 | 0.00010450 |
| Inhibitor | LogEC50 / LogIC50 | -6.0232489530 | -6.0232495368 | 0.00000058 |
| Inhibitor | HillSlope | 0.9019697039 | 0.9019700002 | 0.00000030 |
| Inhibitor | SSE | 18003.33531718 | 18003.33531728 | 0.00000010 |

Browser gates: two independent owners, two rendered trend paths, no imported saved fits, raw source edit updates live transformed coordinates and **regression fits**, derived grid read-only, unchanged Y replicates, two fit paths after `.graph` workspace save/reopen, raw tab has no native fit. Nodes: standalone + merged native parameter mapping, 18 unsupported-profile rejections, UUID title/index remapping negatives; prior source/index/writeback oracle checks retained.

## Incomplete / do not overclaim

Native Prism **profile-likelihood CIs**, exact curve sampling/style, independent PNG pixel fidelity and native Prism Open–Save As–Reopen E5 **have not been certified**. A manually requested Graphitix covariance-based CI is not Prism's profile-likelihood CI. The 4PL subset is a bounded, validated source-to-graph path, not comprehensive nonlinear-family support; other Prism models must have independent equations/parameter tests. Graph formatting and statistics belong to each owner; shared observations and immutable computed outputs may be explicitly linked. The existing odds-ratio entered-error table remains deliberately unsupported and read-only. Avoid duplicate engines, broad per-component special cases, or importing any saved Prism statistical results.
