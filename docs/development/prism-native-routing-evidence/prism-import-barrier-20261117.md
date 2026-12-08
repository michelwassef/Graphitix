# Prism source/derived import completion barrier — 2026-11-17

## Source and diagnosis
Baseline `Graphitix-prism-import-owner-race-20261117-full-program.zip`. The prior failing Chrome trace showed a derived Scatter computed binding removed during concurrent import finalization. The existing `tableImport.openFile` awaits `openFileCore`, source retention, then the full `runImportBatch` recursive import. The batch has generation/owner-token checks. The unprotected part was workspace activation during that promise.

## Changes
- Root operation acquired before Welcome owner creation; direct component Prism imports acquire it in shared `tableImport.openFile`.
- Shared owner state `prismImportOperation`, explicit release in `finally`, user interaction barrier, explicit authorization for importer-owned tab transitions; native document restore remains a separate operation.
- `runImportBatch` verifies its capture is still associated with the same active Prism import operation.

## Evidence
- `node --check` production modules: PASS.
- `python scripts/test-prism-derived-owner-activation-integrity-browser.py examples/drug-response.prism`: PASS real Chromium during this implementation, verifies import-time user-activation rejection; post-import derived computed transform preserved; original observations 100 rows; original graph markers 19; no Add Data notice.
- `python scripts/test-prism-native-frequency-render-browser.py examples/histogram.prism`: PASS after initial shared barrier changes, 50 raw observations, nine native-matching bins, source edit recalculation and bounded `.graph` reopen.
- Full drug-response derived XY browser: attempted but timeout; not a pass. Full Jest/Playwright not run (node_modules absent).

## Open
Atomic rollback of a failed multi-owner batch, complete save/reopen parity, and cross-tab source edit propagation under a full browser scenario remain unverified. Do not interpret this gate as comprehensive Prism Atlas coverage.
