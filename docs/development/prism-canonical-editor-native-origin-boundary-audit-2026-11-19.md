# Prism read/edit/write boundary audit — 19 November 2026

**Source audited:** `graphitix-current(20261119-141926).zip`, inspected without modifying application source. **Decision:** adopt the existing E4 requirement for canonical Graphitix editing as a *shared import/owner-boundary refactor*, not a new Prism renderer or a sequence of component-only fixes. This document is source-code analysis and a design/acceptance specification, **not** an E4/E5 certification or a claim that the repair has been implemented. The sole active work order remains `refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md`.

## 1. Finding and architectural decision

The original Prism file is already retained separately as an SHA-256-identified binary asset (`js/main/prismDocuments.js`: `registerSource`, `makeBinding`; `js/shared/prismAssetStore.js`). The writer already uses a distinct imported-Graphitix-state fingerprint (`captureImportedTabBaseline` -> `prismDocument.createSavebackProof`), native graph-binary hashes and exact source-member patching (`prismWriter`). **Do not replace or bypass these mechanisms.**

The missing *guarantee* is that every representable imported setting enters precisely the **same canonical editable owner field and editing mechanism** used when a graph is created in Graphitix. `tableImport.finalizeImport` still calls component `onPrismStyle` after importing rows, merges independent active/inactive receipts, accepts `payloadPatch` write-through, and only then publishes (`js/shared/tableImport.js`, approximately lines 6230–6345). The callbacks in Box, Line, Scatter, Pie, ROC and Survival perform their own mappings. Histogram has a separate derived-frequency apply route (`js/main/prismDocuments.js` -> `hist.applyImportedPrismFrequencyGraph`). Heatmap uses other presentation/analysis routes. Existing projection helpers cover parts of XY (`prismSemanticProjection.projectXYAxisSettings`) but do **not** define the complete cross-family state boundary.

**Diagnosis: incomplete canonicalization, not missing raw-file retention.** Imported presentation still has multiple *effective state* representations, scopes, initialization orders and active-vs-inactive paths. Correct first-render output, an import receipt or successful native binary save cannot establish ordinary editor equivalence. These are an architecture risk and the user's reported behavior is consistent with it; the specific interactive discrepancies still need reproduction per fixture/control.

## 2. Concrete source-level findings (fact, not conjectural runtime claims)

| Priority | Observed code path | What it establishes / risk |
| --- | --- | --- |
| P0 | `tableImport.finalizeImport`: `onPrismStyle`, `onOwnerInactive`, merged `payloadPatch`, `persistOwnedUserState` | Multi-path state construction exists after table insertion. A single transaction/owner token is already present; it does **not** make the resulting component state schemas identical. The fix must unify normalization and publication, not introduce another tab-global bridge. |
| P0 | `scatter.js` `applyScatterPrismStyle` (around 31800–32105), `onBeforeCompleted`, `onOwnerInactive`; `line.js` `applyLinePrismStyle` and equivalent callbacks; `box.js` corresponding import callbacks | Common native axis fields are partly shared; series, visibility, legend, labels, per-point styles, grouped metadata and inactive payload patches remain separately implemented. Full active/inactive edit equivalence is not independently certified. |
| P0 | `scatter.js` `preservePrismColors` imported-state branch and draw/color-mode checks (around 7540, 28591, 31905, 32498) | Imported-origin status changes color/density policy. This is an explicit example of behavior conditioned on Prism provenance instead of solely user-visible graph configuration. It needs migration to a source-neutral, editable policy with exactly the same behavior for equivalent native graphs. |
| P1 | `scatter.js` / `line.js`: `prismDatasetPresentation`, `prismXYPresentation`, `prismAxisTargetPx`, `prismFrameGeometry`; Box: `prismGraphPresentation`; `prismCapabilities.savePathDispositions` includes imported axis-target special handling | Native-derived presentation/geometry is embedded in ordinary session/payload and sometimes consumed by renderer or statistical display. Some records carry genuine scientific/source identity, others carry editable appearance. Audit **field-by-field**; migrate effective settings to ordinary owner fields, but retain lineage, read-only computed dependencies and unmappable source metadata. Never blindly delete all `prism*` keys. |
| P1 | `prismDocuments.registerSource`, `prismAssetStore`, `makeBinding` | Original archive bytes and native project/graph/dataset identity are retained in a distinct source descriptor/binding. This foundation should remain the canonical *native origin* after the refactor. |
| P1 | `prismDocuments.captureImportedTabBaseline` -> `prismDocument.createSavebackProof` | Saveback proof fingerprints the **translated, settled Graphitix owner state**, not a separately frozen native-semantic settings model. This baseline is valuable for detecting subsequent edits, but must not be confused with the true Prism source values. A typed native origin/provenance projection should be cached separately from the editable owner, with raw bytes remaining authoritative. |
| P1 | `prismDocument.compareSavebackProof`, `prismCapabilities.classifySavePath`, `prismWriter.collectGraphStyleEdits` and `buildNativeChangePlan` | Output is deliberately allowlisted and fail-closed. Preserve that safety, hashes, unchanged ZIP members and dependency blocks. The writer needs field identity/provenance from a **stable import mapping**, never to reinterpret DOM, live Prism-only painter flags or graph labels as source truth. |
| P1 | `prismDocuments` import operation and rollback, owner capture/readiness; `session.js` owner payload and DataView contracts | Owner transaction, source retention, derived-source recomputation and cache/reopen must be exercised together. Partial import rollback for previously existing owners is separately open in the active roadmap; do not use an editor refactor to mask it. |
| P2 | `prismFidelityDetails.js` and `tableImport.buildPrismFieldFidelity` | There is a receipt/fidelity surface, but `applied` currently measures mapping/readback more narrowly than *edit-command parity*. Add property-level edit and save dispositions; keep E2/E3/E4/E5 independent. |

**Existing issues, do not duplicate:** `issues.txt` P1 issue dated 2026-11-18 for E4 editing equivalence, P2 plot/source identity issue dated 2026-11-07, P1 shared native observation presentation dated 2026-11-17, P2 Pie border-scope conflict dated 2026-11-08, and open derived-owner/import transaction issues. The new plan consolidates their common boundary without pretending each is resolved.

## 3. Target contract — exactly three distinct responsibilities

### A. Immutable native origin (per original project, never an editor source of truth)

`sourceId` -> `originalArchive` (immutable bytes + SHA-256 + format/version), native table/analysis/graph identities (UUIDs), original native graph/axis/plot/observation records, field-level raw units, inheritance/visibility and decoding status. Key graph presentation by *graph UUID and native plot occurrence + dataset identity*, observations by stable source-row/cell identity. Keep unknown/unsupported records opaque. Source-meaningful metadata may be cached with the source hash and decoder/schema version; the original bytes are always the source-of-truth. Retain analysis **parameters** only for computation; never import Prism's stored statistical results into Graphitix results.

### B. Canonical Graphitix editable owner (one per tab)

Import computes one **complete, serializable native-to-Graphitix initialization** using the ordinary component default factory and a typed per-component property adapter. Editable settings become the **same** session/payload keys and command handlers as Graphitix-created graphs; renderers and controls see no Prism-origin alternate value or precedence. Source/derived data bindings, original analysis recipe and read-only computed status remain in their proper source/data model. Preserve inactive graph-type history in ordinary Graphitix history only. The importer must make an owner-local commit before first render, independent of active/inactive tab, then use ordinary projection/hydration. No mutation of a different tab, no global mutable import settings, no opportunistic DOM capture.

### C. Explicit writeback bridge (metadata, not an alternative graph painter)

A small, versioned import mapping records `{sourceId, graphUUID, nativeObjectId/occurrence, sourceDatasetId/sourceRowId, GraphitixPropertyPath, nativeFieldPath, nativeOriginalValue, units, decodeConfidence, scope, editability, writeDisposition}`. Its native values are immutable and never shadow current editor state. Capture a *normalized Graphitix baseline* separately to compare to the current owner. Produce a proposed native edit plan exclusively from this diff and the stable mapping; validate source hash, UUID/occurrence, version, numeric conversions, unsupported fields and dependencies. Apply only certified edits to a copy of the retained bytes. Unchanged native fields/ZIP members must stay unchanged; unknown edits fail clearly. After verified save, atomically promote a **new** source baseline/proof while retaining pre-save provenance and recovery as required. No silent approximation or loss of Graphitix-only properties.

### Import and save flow

```text
Prism bytes (immutable source asset) --parse--> native semantic records
                     |                          |
                     |               normalize + map supported fields
                     |                          v
                     |             Graphitix canonical owner session
                     |                    (normal renderer/editor)
                     |                          |
                     |                ordinary user edits / undo
                     |                          v
                     +-- retained baseline -> diff owner vs import baseline
                                                |
                                     immutable identity/provenance map
                                                |
                                      validated native change plan
                                                |
                                  patch COPY of original Prism bytes
                                                |
                              verify member/hash/native readback; commit
```

Do not make raw Prism styles a fallback when native Graphitix properties are empty: this would create two presentation sources. The source asset / identity mapping is for serialization and diagnostics, never for live paint or control state. Do not needlessly retain two full copies of each archive per tab; source assets are shared by `sourceId` with reference counting.

## 4. Execution roadmap in dependency order

**Phase 0 — characterization, no speculative edits.** Inventory source reads/writes of every Prism-derived visual setting across Box, Line, Scatter, Pie, ROC, Survival, Histogram, Heatmap and any remaining supported component. For each, identify editor setter, payload path, runtime owner field, DOM projection, renderer read, capture/hydration and Prism writer disposition. Separate *appearance*, *source identity*, *scientific/derived recipe*, and *opaque unsupported feature*. Pair each high-priority real Prism fixture with an equivalent manually built Graphitix owner (same data and representable settings). Instrument imported/created normalized owner snapshots; demonstrate a divergence, not just a lookalike SVG. Prioritize user-reported mismatches, Scatter color policy, XY/Box geometry, series/observation scopes and Pie border semantic conflict.

**Phase 1 — canonical normalization and owner transaction (architectural milestone).** Define a small pure shared normalization contract and versioned import envelope; use **existing** `prismSemanticProjection`, `componentLifecycle`, `session`, table import and owner store. Each component adapter maps Prism semantic fields to its ordinary state schema; do not move component-specific value semantics into a generic mega-configuration. A single owner commit must include parsed table, editable appearance, analysis parameters/recipe, source lineage, report of unsupported fields and before-first-render default/inheritance resolution. The same handler creates active and inactive owner state; remove split callback write-through **only after** equivalent results are proved. Import must roll back atomically or fail safely, without overwriting an existing owner on a partial failure. Rehydration must use the ordinary `.graph` path.

**Phase 2 — remove live Prism paint precedence, preserve native semantics.** Work by *shared property family* (not file name): axes/geometry/number formatting; graph/axis title/legend/font; series and plot-occurrence styles; point/row overrides and inherited styles; annotations/reference layers/uncertainty; grouped and calculated graph presentation. Move effective values to ordinary editor paths, normalize source-neutral behavior, prove that native overrides are only metadata. Build or refine an ordinary graph feature **only when the requested supported Graphitix capability already exists or a broader Graphitix feature refactor is expressly authorized**. Unsupported Prism-only graph types/options remain logged in the central compatibility gap register, not invented for import. Update older `.graph` schemas with a versioned, idempotent migration; never let reopened files regress to an import-only painter.

**Phase 3 — harden independent origin and safe writer.** Keep original archive and typed original settings separate from Graphitix owner, preserve source hash, native object identities, original inheritance and unit conversions. Upgrade the existing `prismDocument` proof/change classifier and `prismWriter` as needed to use the stable mapping. Cover no-change byte-identical saves, one supported edit, compound editable changes, source edits that invalidate native analyses, unknown native records, local-only style changes, mixed local/native changes, conflicts and unsupported edits. Handle source-generation promotion, journal recovery and multi-owner batches atomically. Do **not** weaken currently blocking writer validations to make a save succeed.

**Phase 4 — full E4 equivalence and E5 acceptance.** For each supported component/mode/property scope, import a genuine Prism fixture, create equivalent native Graphitix graph, perform identical UI edit commands, compare owner states and visible output, undo/redo, switch two same-component tabs, edit raw observations/trigger recomputation, export `.graph`, close/reopen in a *fresh* page, and repeat. Run both `.prism` and `.pzfx` when available. On select rich and mixed projects, produce exact source-preserving candidates and independently open/save/reopen in GraphPad Prism before stamping E5 PASS. Keep E1/E2/E3/E4/E5 receipts separate and hash/UUID-bound. No blanket success from simple Node parsing or a one-time screenshot.

**Phase 5 — release guard.** Install dependencies, run focused Jest, then full Jest and Chromium Playwright (workers=1), multi-owner/derived/cache tests and desktop smoke; check <=8 GB representative heavy fixtures. Include schema migration and old `.graph` cases, restart/resume and failed saves/imports. Fix shared architecture first if tests reveal broader ownership/persistence defects.

## 5. Required test matrix / exit conditions

Minimum test scopes: global graph, axis X/Y, dataset, native plot occurrence (including repeated datasets and duplicate labels), original observation/point, computed analysis overlay, and derived read-only source. For each supported visual property, test:

- Same settings and source data -> same *normalized editable owner state*, control values, graph geometry, rendered appearance and statistics, apart from source-only immutable provenance and explicit Graphitix-only UI metadata.
- Same UI action -> same state transition and undo/redo stack, including copy/duplicate and graph-type changes; editing never silently writes to native provenance.
- Same-component inactive owner and active owner -> identical state on activation, with no cross-tab effects; all tests verify a fresh-page `.graph` reopen and new import from source.
- Every original native object remains addressable by stable ID/occurrence, never guessed from label or current column position; unsupported mappings must be visible and fail closed.
- No-change native export is identical to source (or explicitly declared non-byte-identical with every altered member justified); supported edit modifies only intended native fields; unsupported fields are never partially lost. Independent native Prism E5 proof remains mandatory to call it compatible.

**Stop rule:** if an observed discrepancy is caused by general Graphitix owner, renderer, style-inheritance, or saveback architecture, design and test that common refactor **before** a local import-specific fix. The correct boundary is import-to-canonical-owner + origin-aware serializer, not merely wider `onPrismStyle` callbacks.

## 6. Executed checks in this audit

- `node scripts/test-prism-xy-owner-projection.cjs`: **7 passed** (pure XY projection and owner guard; not browser E4).
- `node scripts/test-prism-import-batch-rollback.cjs`: **PASS** (new-owner rollback contract; not evidence for existing-owner transactional replacement).
- `node scripts/test-prism-numeric-saveback.cjs`: **21 checks passed** (bounded native numeric writer; not an installed Prism E5 test).
- `node scripts/test-prism-import-integration.cjs`: **FAIL** at line 224: fixture expects `prismMeta.pointMode === ''`, current parser returns `'none'`. This may be a stale expectation or semantic drift. Treat as *untriaged red test*, not evidence of a visible editing bug, until typed metadata and native example establish the intended contract.
- `node_modules/` absent in the uploaded archive; no full Jest/Playwright claims. No exhaustive live comparison of imported-vs-scratch UI controls or native Prism opening was completed during this source audit. Historical E1/E2/E4 numbers in the active roadmap are from earlier evidence and are **not** rerun here.

**Current implementation state:** no source-code refactor implemented by this audit. Updated only the authoritative roadmap, existing `issues.txt` issue and this evidence document. Later batches must report exact changed source files and evidence per phase.
