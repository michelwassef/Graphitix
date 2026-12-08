# Drug-response derived-owner activation: import race evidence (2026-11-17)

## Scope

The independently authored `examples/drug-response.prism` in the supplied handoff, tested in real headless Chromium against the full inline Graphitix application. No synthetic Prism results or altered production import rules were used.

## Reproduction

```bash
python scripts/test-prism-derived-owner-activation-integrity-browser.py /path/to/drug-response.prism
```

Expected **FAIL** on current code, with diagnostic state:

```text
baseline:     derivedBinding=true; derivedRows=12; sourceRows=null
afterDerived: derivedBinding=false; derivedRows=12; sourceRows=200
afterSource:  derivedBinding=false; sourceRows=200; sourceMarkers=0;
              sourceNotice=true; sourceRendered=true
```

Import readiness in the original browser harness was defined by two Scatter owners, matching source UUIDs, and `!documentOperation.active`; that condition does not guarantee completion of all native Prism table/source callbacks. The source graph may show a notice even though it is the original linked XY table. In this specific failure, the `hasRenderedGraph` status is not sufficient evidence of an actual XY plot because the source's current payload is not yet a usable observation projection.

A temporary `Object.defineProperty` setter trace on the existing derived tab's `dataBindings` property identified the production writers without editing those production files:

```text
Object.unlink (linkedDatasets.js)
  ← Main.session.preparePrismSourceImport (session.js)
  ← finalizeImport (tableImport.js)
  ← openFileCore (tableImport.js)

Object.importView (linkedDatasets.js)
  ← prismDocuments.bindImportedTab (prismDocuments.js)
  ← tableImport.openFile (tableImport.js)
```

These writes occurred between the test's two tab activations. The write trace is evidence of asynchronous import finalization in progress, not proof that the computed binding stays missing after fully settled batch completion.

## Root-cause boundary and required work

This is a *shared import lifecycle/atomicity* problem. Do not add Scatter-specific auto-redraw, fabricate a source matrix, or import Prism result data. Introduce a batch-owned transaction and completion barrier covering all `openFile`/`finalizeImport`/`bindImportedTab` work and the associated graph publications; use owner generation checks and keep tab switching blocked or awaiting completion until the canonical source and dependent binding are both committed. Confirm normal post-batch operation independently, then test both activation orders, edits, recalculations, isolation and `.graph` reopening before resolving the P1 issue. Do not call this an implementation fix or E4 certification.

## Test status

- Real Chromium: exact ownership race reproduced; **regression FAIL** as expected.
- Full-completion-control attempt: did not complete in the bounded environment; result unknown.
- No production code change; no claim that Jest or full Playwright suite passed.
