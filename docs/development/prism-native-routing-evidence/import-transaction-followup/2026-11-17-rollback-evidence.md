# Prism batch rollback / derived projection gate — 2026-11-17

Scope: **transaction ownership and error handling**, not Prism E3 visual fidelity or native E5 saveback.

## Before

- The Prism import barrier prevented tab activation during a batch, but a failure in a later view left previously created owners in the workspace.
- `runImportBatch` returned `{status:'cancelled'}` after a generation change, and callers did not require a completed status.
- `bindImportedTab` downgraded a missing canonical derived input or a failed computed-primary projection to a Graphitix-only warning, permitting a misleading successful import.

## After

- `beginImportOperation` captures the set of pre-existing owner IDs. A failed Welcome import rolls back **newly created owners only** through the standard tab disposal path; linked-dataset pruning follows removal. The keyboard/pointer barrier remains in force through rollback.
- The batch cancellation result is propagated as an error, and batch callers verify `status === 'completed'`.
- Failures **before successful derived projection** propagate as errors. Failures only in native source-byte retention after successful calculation may still be reported as a Graphitix-only degraded import.
- Direct-component imports use the same barrier and abort newly created tabs, but modifications to an already existing owner cannot yet be atomically restored by this ownership-only rollback.

## Executed verification

- `node scripts/test-prism-import-batch-rollback.cjs`: PASS. Checks reverse disposal, baseline-owner preservation, repeated abort, keyboard barrier release, success path and a missing canonical derived source hard failure.
- `node scripts/test-prism-native-frequency-lineage.cjs examples/histogram.prism examples/drug-response.prism`: PASS. Original supplied Prism fixtures used; no saved statistical results imported as calculations.
- `node scripts/test-prism-derived-presentation-contract.cjs examples/histogram.prism examples/drug-response.prism`: PASS. Native derived presentation metadata independently decoded for both families.
- `node --check js/main/prismDocuments.js js/main.js js/main/tabs.js js/shared/tableImport.js` (separate calls): PASS.
- Chromium derived-owner regression: attempted, **did not finish within the bounded runtime**. NOT certified in this follow-up.
- Full Jest/Playwright: NOT run (`node_modules` absent).

## Known gaps

- Import rollback is **new-owner atomic**, not a full persistent transaction: existing-owner direct imports, dirty/recovery journal state and IndexedDB source-asset staging need a general staged commit/rollback contract. This requires a shared document transaction refactor, not compensating post-hoc cleanup.
- Full drug-response edit→recompute→graph→`.graph` reopen, original-source Histogram owner E4, native `.prism` E5, and independent native visual E3 remain open.
