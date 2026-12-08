# Shared computed-result publication — owner-scoped integration evidence

**Date:** 2026-11-13  
**Scope:** Graphitix's own analytical outputs, not Prism-authored saved results.

## Confirmed root causes

1. The shared read-only DataViews contract rejects ordinary `updateViewData` calls for derived views. Histogram still used that call to refresh its frequency table. After a Raw edit, its computed result could stay stale, despite the Histogram computation itself succeeding.
2. Heatmap correlation matrices and Scatter residual/QQ tables were published through different, nonuniform paths. Scatter deleted and recreated results, changing their identities and disrupting downstream references; Heatmap likewise had a non-atomic update/recreate path.
3. `computationKey` existed in live derived records but was not carried consistently into serialized/reconstructed result records. An owner could therefore lose the durable identity of its analytical result on `.graph` reopening.
4. The existing DataViews manager has an invalidation path but no owner-local notification contract for non-replayable computations. Deterministic transformations can replay themselves; statistical engines must perform their own arithmetic.

## Implementation

`js/shared/dataViews.js` now exposes one **owner-local** `publishComputedView()` operation, responsible for result identity, immutable data snapshots, parent revision lineage, read-only status and downstream invalidation. It does **not** calculate statistical results, import native Prism result sheets, or own global component state. An optional `expectedSourceRevision` refuses outdated asynchronous publications; mismatched computation keys/types, missing/stale parents, and dependency cycles fail closed. `computationKey` survives ordinary DataViews JSON/archive roundtrips.

`onComputedInvalidated` provides *identity-only* notification to the owner after source edits. A throwing scheduler callback leaves the authoritative Raw edit intact and the derived output stale; it cannot publish false results.

- **Heatmap** uses its existing correlation engine and draw lifecycle to republish a stable `heatmap:correlation-matrix` result when Raw data change.
- **Histogram** uses its existing frequency engine and draw lifecycle to republish `hist:frequency-table` results instead of violating derived-view immutability.
- **Scatter** publishes its existing manually calculated residual and QQ tables with stable keys `scatter:residuals` and `scatter:residual-qq`. **Automatic rerunning of Scatter regression after a source edit is not implemented here**; stale results cannot be activated as current. This must be added via an owner-bound, parameter-preserving analysis execution contract, not a component-specific timer or a second regression engine.

The existing AG Grid tabs remain local presentation views. Explicitly linked Graphitix workspaces still have independent owner state. Nothing about this change authorizes native Prism result import or broadens native writer permissions.

## Executed validation

- Node: `scripts/test-computed-results-publication.cjs` — **11 contracts**, including owner A/B isolation, stale parent/output rejection, revision guard, identity collision rejection, downstream transforms and serialization.
- Node: `scripts/test-derived-readonly-propagation.cjs` and `scripts/test-linked-datasets.cjs` — passed.
- Node: Prism binary/import/atlas input schema, candidate native writeback, statistics-oracle, native-lineage, summary-scope and temporal-X existing checks — passed against the atlas extracted **outside** this program.
- **Real Chromium**, `scripts/test-computed-owner-browser.py`: built-in Heatmap example, source mutation through the owning HOT, correlation result regeneration (same result ID), read-only selection, complete real `.graph` checkpoint→ZIP→parse→replace-open and restored result/table state. Passed.
- **Real Chromium**, `scripts/test-computed-hist-browser.py`: built-in Histogram example, **actual AG Grid cell editing**, automatic frequency regeneration without duplicate result tabs, read-only selection, real `.graph` save/reopen. Passed.
- Important test correction: an early Heatmap E4 probe incorrectly passed `snapshotKind: 'manual-save'`, which is not an application-recognized snapshot kind. That policy intentionally skipped live capture and produced a false failure. The regression now uses the application-authoritative `snapshotKind: 'archive-save'`; no production checkpoint workaround was introduced.
- JavaScript syntax checks passed on the four modified code files.

**Not executed:** repository Jest/Playwright CLI suite (`node_modules` absent from uploaded source), full Electron, installed GraphPad Prism native save/reopen. The two built-in browser examples are **not independent Prism rendering or statistics evidence**. Existing atlas checks remain source/parser/statistics-oracle checks only.

## Remaining gates

1. Owner-scoped recomputation for Scatter regression residuals and QQ, then generalize to Line and other statistical component reports. Preserve original analysis parameters and exclusions, reject late results using `expectedSourceRevision`, and keep heavy calculation caches tied to data + settings revisions.
2. Full same-component linked A/B browser tests: source propagation where explicitly linked, independent graph/statistical settings, close/reopen parity and no leakage.
3. Import the `drug-response.prism` X-only `log10(X)` transformation and four-parameter nonlinear analysis as a **genuine Graphitix calculation chain**, with two independent graph workspaces. Prism saved fit coefficients remain external numerical references only.
4. Continue the broader original-Prism atlas image/scene comparison and native read/write E5 certification. No original Prism project is distributed.
