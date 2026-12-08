# Shared derived-data consistency: implementation evidence — 13 November 2026

## Decision and ownership contract

- **Raw/source AG Grid cells remain editable.** Computed or statistical DataViews are intrinsically read-only in AG Grid, including edit, paste, structural edits and undo/redo. `loadData` stays an internal, controlled way for Graphitix computations and `.graph` restore to refresh a computed view.
- **Deterministic transformations are live.** Any source-cell edit replays descendant transform specs in dependency order through the existing `Shared.dataTransforms` engine; no second transformation engine or new graph tab system was introduced. Transform matrices are copied at the owner boundary, never aliased between separate tabs.
- **Materialized analysis results are not ordinary transformations.** After source edits they are flagged stale and cannot be presented as current. Existing component engines may republish them through `updateViewData(..., {sourceRecomputed:true})`, clearing the stale flag. Automatic, uniform recomputation of all residuals, QQ data, correlation matrices and third-party Prism analyses **is not yet implemented** and requires the shared owner-specific analysis scheduler (see root `issues.txt`). Do not claim a completed universal dependency graph or native Prism B3 interoperability.
- **AG Grid data/result tabs are retained.** Separately configured Graphitix workspace tabs are also retained; explicit linked raw sources have shared identity, while tab-specific state remains independent. User-created views are no longer silently dropped after the old 12-view limit. This release does not add linked derived graph creation.
- **Saved `.graph` parity.** Current schema is DataViews v4. Legacy v3 archives are read, deterministic results are replayed and valid materialized caches retained; Graphitix stores original source matrices and recipes. Native Prism outputs remain test-only numerical oracles and are never installed as computed Graphitix results.

## Code changes

- `js/shared/dataViewPersistence.js`: a single pure DAG evaluator for replay of deterministic transformations; stale/non-replayable dependent outputs are invalidated without borrowing native Prism results.
- `js/shared/dataViews.js`: owner-local immutable source snapshots, automatic child replay, computed-view write rejection, same-object view updates, durable view selection, version 4 rehydration and no auto-eviction.
- `js/shared/hot.js`: AG Grid mutation and undo guards for computed views, and restoration of its read-only flag when an owner loads a cached derived matrix directly.
- `js/shared/linkedDatasets.js`: replay dependent transforms when inactive linked-tab source projection changes, with stale-result safeguards.
- `js/shared/graphArchive.js`: restore via the same evaluator; retain versioned legacy data and calculations without inventing their source provenance.

## Executed evidence

- `scripts/test-derived-readonly-propagation.cjs`: **15 passed** source-snapshot/replay/chaining/nonreplayable invalidation/same-value analysis republishing/no eviction/owner isolation/inactive linked projection/reopen contracts.
- `scripts/test-derived-readonly-browser.py` with **original Prism-authored rainbow file supplied externally**: real Chromium and AG Grid edit attempt blocked; Raw value changed 200→207; derived `+3` changes 203→210; `.graph` checkpoint→serialize→parse→restore retains derived value **210**, selected derived view `view-2`, and read-only state. No captured Prism result values used. Browser harness awaits complete Prism binding before editing.
- Existing linked-dataset, session, native Prism and atlas regression scripts passed; the installed Prism E5, broad CI, Jest and Playwright CLI test matrices were **not executed**.

## Limits, immediate next milestone

1. A durable owner-scoped computation/analysis scheduler must unify automatic recalculation of materialized statistics views across Scatter, Line, Heatmap and other owners; do not silently treat stale results as fresh. Use the existing statistics engines, not a generic replacement for them.
2. Owner isolation must be verified with two simultaneously open tabs of the **same** component (including a heavy imported Prism source), and a browser `.graph` reopen under changed owner IDs.
3. The `drug-response.prism` X-only `LOG10(X)` → four-parameter nonlinear fit → independent derived graph chain remains **unsupported** in live importer. The present release is essential infrastructure but not completion of that Prism acceptance case. Do not import saved Prism fit numbers.
4. Maintain the user-excluded entered-error odds-ratio tables as read-only; do not add a new editor.
