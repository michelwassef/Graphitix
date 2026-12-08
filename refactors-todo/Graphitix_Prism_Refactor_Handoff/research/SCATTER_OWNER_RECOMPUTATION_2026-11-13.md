# Scatter residual/QQ owner recomputation — verified integration, 13 November 2026

## Scope and root cause

The existing shared `DataViews.publishComputedView()` contract supported immutable residual/QQ outputs with stable computation identities, but normal Scatter statistics execution did not enable their creation (`createResidualView` was not supplied). Even after diagnostics existed, a Raw edit invalidated them without rerunning the regression. A new generic scheduler would duplicate Scatter's existing owner-scoped asynchronous calculation lifecycle, worker cancellation, stale-result detection and draw batching; it was **not** introduced.

## Implemented changes

- Ordinary Scatter stats calculation now publishes read-only Residuals and Residual QQ outputs **only when diagnostics are enabled**, using the existing regression engine and publication keys `scatter:residuals` and `scatter:residual-qq`.
- An owner-local `onComputedInvalidated` callback requests a replay through the existing Scatter draw/statistics lifecycle after Raw data change. It does not write results, create timers, or reuse another tab's active state.
- Publication carries the exact DataView source ID and expected source revision. Late results are refused by the shared publisher. A recomputation requested while an earlier calculation is pending remains durable and is retried after the pending owner completes or is discarded.
- Residuals and QQ remain stable, immutable computed datasets. The `.graph` archive retains them and the selected AG Grid view; source, settings and view identity are restored to a newly created Scatter owner.
- Normal visual redraw does not publish diagnostic tables again. The existing pending/draw coalescing path limits CPU work for bursts of source edits. No new global state registry, regression engine, worker, or scheduler was created.

## Executed evidence

- **Real Chromium + built-in Scatter example (569 observations):** initial regression produces Residuals and Residual QQ, both read-only. Raw source edit invalidates both; existing regression recomputes them with the same view IDs, updated residual values and no duplicate result tabs.
- **Burst-performance contract:** five Raw edits in one JavaScript turn cause **one** new Residuals/QQ publication each, verified by exact revision increments. This is a computation/coalescing check, not a wall-clock benchmark.
- **Real `.graph` reopening:** archive-save checkpoint → ZIP serialization → parser → replace reopen, new owner ID, same selected computed table, unchanged values and read-only status.
- **Same-component owner isolation:** duplicate Scatter workspace with three data views; editing a Raw value in tab B recalculates B. Returning to A retains its earlier Raw value, diagnostics and selection.
- `scripts/test-computed-scatter-browser.py` is the executable integration regression. Existing Node contracts for `DataViews`, linked datasets, Prism import and Scatter integrity passed. Existing Chromium Heatmap correlation and Histogram frequency output/reopen regressions also passed.

## Limitations / next major acceptance gates

- This verifies Graphitix's built-in Scatter diagnostics, **not independent Prism statistical equivalence** or native Prism fit import.
- Other component statistical engines remain without universal parameter-aware automatic replay. Do not add competing generic schedulers; extend the owner execution contract when genuine multi-family execution evidence is available.
- Original `drug-response.prism` X-only log transform → native 4PL regression → second independently formatted graph still needs a parameter-only translator, canonical computed dataset bindings and genuine Graphitix calculation. Original Prism saved outputs remain independent validation oracles only.
- This browser smoke proves two unlinked same-component workspace owners. It does not certify intentional linked-source propagation or installed-Prism E5 native writeback.
- Standard Jest, Node Playwright CLI, Electron and Prism desktop were not run against this package. No original Prism reference projects are included.
