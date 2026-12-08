# Graphitix ↔ GraphPad Prism: controlled semantic-model refactor and reversible native editing

> **2026-11-11 status amendment (does not reopen PR0–PR15):** The PR0–PR15 work is **16/16 completed as historically defined**, including read-only gates. That status does not certify near-perfect native compatibility. **Current implementation priorities belong to** `GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md` (see its 2026-11-11 verified execution amendment) and `docs/development/prism-import-compatibility-progress.md` (C09 remains in progress; C00/C03/C10 only are complete). Reuse native scripts, codecs, source index and writer. Validate one controlled Y-axis field family end-to-end before a field-lens-wide refactor; request real Prism 11 `MVGraph`/layout and independent statistical recipes instead of extrapolating from Prism fixtures. **Terminology:** this historical PR roadmap uses `E3` for native-Prism verification; the active compatibility roadmap uses `E3` for rendered/recomputed and `E5` for native certification. Do not merge these evidence levels. The audit did **not** rerun native Prism on the 2026-11-11 snapshot.



**Execution specification for a coding agent — 7 November 2026**  
**Target baseline:** the *actual attached* `graphitix-current(20261106-193125)(1).zip`, NOT an assumed up-to-date GitHub checkout.  
**Deliverable:** a sequence of narrowly reviewed, independently testable changes that improve `.prism`/`.pzfx` import, editing, original-format saving and `.graph` recovery without replacing Graphitix's existing transaction, codec or tab architecture.  
**Status:** *roadmap only*. This document does **not** claim the work has been implemented or all native fields have been decoded. Do not delete it until every still-open action has been migrated to canonical `issues.txt` and the architecture facts to `ARCHITECTURE.md`, following `AGENTS.md`.

---

## 0. Read this before editing anything

### 0.1 The objective and its limits

GraphPad Prism files are not just tables with plot styling. They encode a network of source tables/datasets, analysis programs, computed result tables, graphs, drawing objects, layouts and redundant/latent settings. A native editor must know **which logical object** a field belongs to, **what it means**, **whether it is active**, **what else depends on it**, and **which physical encodings must change**. It must preserve other content even when Graphitix does not understand it.

The goal is **the broadest *verified* semantic coverage**, not speculative support for every numeric-looking byte. A field discovered by decoding but not validated as writable remains *readable, preserved and explicitly not writable*. Do not promise arbitrary continuous values when Prism's actual representation is discrete or not established. The user must never see a successful original-Prism save that silently omits a meaningful edit.

Target both `.prism` (ZIP with JSON, CSV and binary members) and `.pzfx` (XML with optional embedded PCFF template). Independently support, **when adequately evidenced**, classic `FENGraphSheet`/PCFF and a second modern `GraphSheet`/`MVGraph` JSON representation. Do not confuse table type with graph type. Preserve unrecognized binary and JSON content exactly.

### 0.2 Evidence, ranked by reliability

Read these **before implementation**:

1. `AGENTS.md`, `ARCHITECTURE.md`, `docs/development/prism-exchange.md`, `issues.txt` **from the target repository**. `AGENTS.md` has precedence over this plan if these instructions diverge.
2. `PRISM_SEMANTIC_RECONSTRUCTION_V3_2026-11-07.md` and `prism_semantic_rules_v3_2026-11-07.json` (supplied with this task): empirical measurements, confidence levels, negative cases and exact record offsets.
3. `prism_deep_model_revised_2026-11-07.md` and original independent `prism_deep_model_2026-11-07(1).md`: identity/dependency reconstruction and PZFX directory bug.
4. `prism_semantic_reconstruction_v3_toolkit_2026-11-07.zip`: read-only verifiers and fixtures-based evidence. **Do not install a second production Prism parser from it.** Port only proven invariants to the existing JS reader/tests.
5. GraphPad's [official PZFX schema collection](https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/): authoritative for the supported XML *portion* of those versions, **not** for PCFF internals.
6. Independent [PrismBinder format research](https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md), [measurements](https://github.com/honeymaro/prismbinder/blob/master/docs/measurements.md) and [graph analysis](https://github.com/honeymaro/prismbinder/blob/master/docs/charts.md): useful *hypotheses/corroboration*, from a **different fixture corpus**. Do not claim its 7 `MVGraph` cases occur in the attached Graphitix corpus until verified.

**Evidence tiers for decisions:** `E0` exact structural/binary relationship independently verified in Graphitix fixtures; `E1` controlled Prism-authored A/B/C differences; `E2` Graphitix decode/encode/reparse with strict negative tests; `E3` original Prism native open, inspect, Save As, close/reopen, and readback; `E4` version/platform/fixture matrix. An `E0` relationship identifies an encoding; it does **not** automatically prove the field is authoritative or safe to edit. Promote writeability only after appropriate `E3` on that profile (or retain narrow previously certified writes with existing tests).

### 0.3 Non-negotiable engineering constraints

- **No big-bang rewrite.** Keep `Shared.prismBinary`, `Shared.prismCodec`, `Shared.prismWriter`, `Shared.prismCapabilities`, `Shared.prismDocument`, `Shared.pzfxTransport`, `Shared.prismAnalyses`, `Shared.tableImport`, `Main.prismDocuments` and current transactional save semantics. Extend/refactor their *common* functions, not an independent monolithic `PrismV2` stack.
- **Root causes only.** If the defect reveals a missing shared identity/axis/analysis model, STOP adding component-specific patches and finish that shared model first. Compare Box, Line, Scatter, Survival, Pie and relevant siblings; normalize the shared contract before special handling.
- **True tab isolation.** Each Graphitix tab owns editable state, async operation generation, runtime state, model projection and cache namespace. Immutable parsed source/cache objects may be shared **read-only** between tabs. There must be no globally mutable “current Prism graph”, “current table”, field selection, decoded object tree or save candidate.
- **Full `.graph` reopen fidelity.** The *same* visible observations (including exclusion/censoring), graph size/settings, statistical options/results, source bindings and safe caches must reappear after close/reopen. Recovery must not accidentally increase native-write permissions or lose native provenance. See `AGENTS.md`.
- **Preserve opaque data.** For unedited fields, unknown JSON members, XML markup, PCFF chunks, auxiliary binaries, and unmodified ZIP entry payloads, prefer byte-identical preservation. Re-encoding an entire file from a lossy projection is forbidden.
- **Never guess an ID.** UUIDs, `fenID`s, plot IDs, axis-segment IDs, drawing-object IDs, table IDs and analysis-result IDs are *separate namespaces*. Display labels and array positions are not substitutes for a valid native reference.
- **No silent data fabrication or stale statistics.** An edited source with analysis-derived outputs is incomplete unless dependent results are recomputed/invalidated using a certified contract. A client-side Graphitix result is *not* a native Prism result unless equivalence is proven. Preserve analysis provenance.
- **Do not quantize silently.** Every proposed encoder accepts exact representable values within a validated profile or returns an explicit `not-representable` failure with the requested value and native resolution. Do not round an arbitrary value to get tests green.
- **Do not change native Prism files merely for testing.** Use disposable copies. Original-file overwrite requires the existing explicit user decision, expected hash, owner/revision checks and post-commit verification.
- **No unnecessary modules/dependencies.** A new shared file is justified only if it has one documented responsibility, callers in production and focused tests. No second schema registry, no duplicate source graph, no new global state store, no copy-pasted graph-family variants.
- **Do not modify `desktop/app/`** (generated). Test the desktop shell via the existing sync mechanism. Only edit user-facing documentation after the behavior exists.
- **Do not delete legacy code on intuition.** Prove it is unreachable via call-site search, tests and fixtures; document the deprecation boundary; only then remove it in its own small change.
- **Issues discipline.** Check root `issues.txt` before adding; add or amend confirmed issues without duplicates. Notable existing Prism issues include the entries dated 2026-10-31 (PZFX association, missing analysis/graph semantics), 2026-10-28/11-05 (source-save scope), 2026-10-30 (separate alpha channels), 2026-11-01 (analysis interoperability). **Do not create a parallel list of open issues in new files.**

### 0.4 Working procedure, mandatory for every phase

For each phase use this exact sequence: (a) inspect current code and compare sibling components; (b) write an evidence-backed root-cause statement and identify the smallest shared seam; (c) add a failing test exhibiting the current defect **before** changing implementation; (d) implement only that phase; (e) run focused and broader gates; (f) verify same-tab, cross-tab, same-component-tab, `.graph` reopen and native candidate preservation where relevant; (g) update `ARCHITECTURE.md` only for architecture now implemented, `issues.txt` for remaining verified gaps, and `CHANGELOG.md` for completed behavior; (h) report exact touched paths, commands/outcomes, supported profiles and blockers.

**Stop immediately and report** if a phase requires an unreviewed second state store, an unbounded component-specific fork, changes to save authorization without a test, version-dependent unknown offsets written blindly, a fallback from identity mismatch to title/position, or an inability to distinguish original and recomputed analysis results. Return an architectural correction, not a quick patch. Never declare “full Prism support” from parse-success counts alone.

---

## 1. Baseline code map — use these exact current seams

These line references are **navigation hints for the attached 2026-11-06 snapshot**, not permanent numeric contracts. Search function names before editing. If the current code differs substantially, document the difference and stop this plan until reconciled.

| Responsibility | Existing file / function | Required policy |
|---|---|---|
| PCFF record walk, tree, legacy closing | `js/shared/prismBinary.js` → `parseOuter`, `childrenOf`, `graphChildren` | Reuse; no second parser |
| PZFX table/dataset directory | `prismBinary.js` → `tableDirectory` (around line 885) | Generalize `0x000D`; exact references |
| Graph input and source association | `prismBinary.js` → `graphInputReferences`, `graphSourceReferences`, `associateGraphSource`, `selectGraphForTable` | Owner **set**, not always one table |
| Axes and identity | `prismBinary.js` → `axisSegmentsByRole`, `extractAxes`, `extractAxisRanges`, `extractAxisScales` | Reference IDs and separate domain/mode concepts |
| Native plot series, object/style extraction | `prismBinary.js` → `seriesRecords`, `extractSeriesStyles`, `extractSeriesPlotModes`, `extractZvalFrame`, `parsePropertyTree` | Do not conflate plot/object IDs and dataset IDs |
| User-visible Prism import | `js/shared/tableImport.js` → `inspectPrismGraphBinary` (~1309), `inspectPzfxBinaryTemplates` (~1337), `associatePrismArchiveGraph` (~1460), `resolvePrismGraphSourceProjection` (~1576), `associatePzfxTemplateGraph` (~3812), `parsePzfxInput` (~4029), Prism branch in `openFile` (~5100), `buildCanonicalPrismImport` (~3403) | One transport-neutral identity result; no guessed table fallback |
| Analysis recognition | `js/shared/prismAnalyses.js` → `discover`, `forTable` | Read **all** definitions; only a narrowly certified Mann–Whitney case is currently actionable |
| Analysis-derived heatmaps | `js/shared/prismDerivedHeatmap.js` | Reuse as an adapter of shared lineage, not an unrelated lookup |
| Axis/style/text binary inverse codecs | `js/shared/prismCodec.js` → `patchAxisNumericFields`, `graphStyleTarget`, `patchGraphStyleFields`, `patchTextFields`, `readGraphStyleBaseline` | Preserve existing proven writes; add verified field lenses/mirrors |
| Native save capability definitions | `js/shared/prismCapabilities.js` → `contract.fields`, `classifyPath`, `isSupportedProfile` | One authoritative path/scope/profile registry |
| `.graph` proof and diff | `js/shared/prismDocument.js` → `createSavebackProof`, `compareSavebackProof`, `isPrismIgnoredLayoutPath` | Never silently discard meaningful visual changes |
| Source-preserving `.prism` transaction | `js/shared/prismWriter.js` → `graphIdentity`, `buildColumnTablePatches`, `buildMappedTablePatches`, `collectStateChanges`, `patchGraphFields`, `preflight`, `buildRawCandidate`, `assertPreservedZipMetadata` | Keep atomic candidate, hash, byte-range and readback checks |
| Source-preserving `.pzfx` transaction | `prismWriter.js` → `preflightPzfx`; `js/shared/pzfxTransport.js` → `open`, `createEditor` | Shared semantic change plan, separate transport writes |
| Owner and source persistence | `js/main/prismDocuments.js` → `registerSource`, `captureImportedTabBaseline`, `makeBinding`, `commitSelectedTarget`, `promoteBaseline`, source asset retention | No active-tab state leaks, retain relink/hash model |
| `.graph` archive source persistence | `js/shared/graphArchive.js` + `Main.prismDocuments` | Persist source descriptors, owner mappings and versioned cache identities |
| Web script load order | `index.html` scripts around lines 122–173 | Any added module must load before its consumers; use the same pattern in Node harnesses |

**Important: the current repository is already advanced.** It supports native graph/axis/title/style saveback for Box, Line, Scatter, Survival and Pie; `.pzfx` save exists (despite an out-of-date line in `ARCHITECTURE.md` saying it is import-only). `prismWriter.js` has a ZIP-metadata-preserving raw candidate builder and PZFX graph/table write path; *do not replace them*. Existing tests explicitly expect some Graphitix-only layout edits not to block save. Tightening save semantics will require deliberate test **reclassification**, not blanket deletion of those tests.

### 1.1 Known baseline validation state (observed here, unmodified attached ZIP)

- `node scripts/test-prism-binary-contract.cjs` → **24/24 PASS**.
- `node scripts/test-prism-import-integration.cjs` → **FAIL on unmodified ZIP**, PZFX fixture `v6/prism-legacy.pzfx`, `undefined is not iterable`. **Root cause established:** `scripts/test-prism-import-integration.cjs` function `mockElement(row)` constructs a synthetic DOM element without its standard `.children` property, while `js/shared/projectNotes.js` `readXml()` calls `Array.from(project.children)` at line 41. In a disposable copy of the test script, adding `children: children,` to the returned mock element (alongside `childNodes: children`) makes the **entire script PASS** (`PASS: graph-linked tables, controlled marker styles, axis geometry/thickness and PZFX imports`). Fix the **test mock**, not the production project-notes reader, and assert the mock DOM contract. This is a test-harness root cause, not a demonstrated native Prism import defect.
- `node scripts/test-prism-corpus-pairing.cjs` → **could not start** in this environment: `MODULE_NOT_FOUND` in `scripts/audit-prism-import-corpus.cjs`; the extracted ZIP has no `node_modules`. Install dependencies via `npm ci` in a clean local copy before assigning product-code blame. The error is not a demonstrated Prism parser defect.
- Other Jest/Chromium/Electron suites have **not** been run for this plan. Never represent them as passed.

The exact fixture census is clustered; earlier audit figures (e.g. 889 table records) double-counted shared PZFX template directories for each graph. Use distinct on-disk records and independent document families when expressing confidence. Graphitix's current fixture ZIP contains **141 `.prism` + 40 `.pzfx`**, **248 graph sections**, and **185 real `FENGraphSheet` JSON metadata entries** in the examined corpus. It has no confirmed native `MVGraph` graph-sheet example. Counts describe **this** snapshot, not the universe of Prism documents.

---

## 2. Target architecture — minimal shared semantics, not a second codec

The target contract has four layers. They can be implemented as extensions/extractions of existing files rather than introducing many new modules:

```
Immutable native source bytes (existing prismAssetStore / source descriptor)
        |
        v
NativeProjectIndex (new shared PURE document-scoped resolver)
  IDs + ownership + references + analysis dependency edges + format profiles
  (no per-tab user state; no mutation; caches keyed by source content hash)
        |
        +------ GraphSemanticProjection (per owner tab, as plain data in session)
        |       source references; axis/series/drawing objects; explicit/auto modes;
        |       latent remembered values; provenance; unknown-field diagnostics
        |
        +------ AnalysisLineage (shared read-only DAG; user edits invalidate
        |       dependent projections on the owning tab)
        |
        v
Existing Shared.prismCapabilities + Shared.prismCodec
  readable field lenses; validated writable lenses; native profile policies
        |
        v
Existing Shared.prismWriter / Shared.pzfxTransport
  collect changes → dependency checks → patch candidate → reparse/readback
  → existing owner-safe atomic commit → promote baseline / .graph recovery
```

Suggested **one new production module** only if a clean extraction is justified: `js/shared/prismSourceModel.js`, providing an **immutable** `buildModernIndex({document, readJson, readBinaryInfo})` and `buildPzfxIndex({xml, templateInfos})`, plus `resolveGraphInputs(index, graphId)` and `affectedByDatasetChanges(index, changedDatasetIds)`. These accept injected readers and return plain objects/maps, with no browser DOM or global state. If `tableImport.js` already offers a complete identical resolver, refactor that function instead; **do not create two**. Because this codebase uses shared-browser scripts, only add this file if consumer ordering and Node tests are updated. Prefer reusing `prismBinary` for PCFF structure and `prismCapabilities` for field definitions; do **not** create a separate permanent production PCFF schema registry unless it *replaces* duplicate decoding rules.

### 2.1 Required native object record (data only)

```
NativeProjectIndex {
  sourceHash, transport: 'prism'|'pzfx', observedFormatVersion, prismVersion,
  datasetsByUid, datasetsByFenId, sheetsByUid, tablesByUid,
  graphsByUidOrLocator, analysesByUid, resultViewsByUid,
  ownershipEdges[], referenceEdges[], computationEdges[],
  profileByGraph[], errors[], unresolvedReferences[]
}
GraphInput {
  graphOwnerId, plotId?, fenId?, datasetUid?, tableUid?,
  analysisUid?, resultSheetUid?, role: 'source'|'derived'|'reference'|'unknown',
  sourceEvidence: 'native-id'|'declared-uuid'|'unresolved'
}
GraphSemanticProjection {
  sourceGraphOwner, sourceHash, profile, graphFamily, graphMode,
  inputs: GraphInput[], axes: AxisSemantic[], plots: PlotSemantic[],
  objects: DrawingSemantic[], texts: TextSemantic[],
  unknownOpaqueRefs[], diagnostics[]
}
FieldState<T> {
  value: T | null,
  mode: 'explicit'|'automatic'|'inherited'|'disabled'|'unknown',
  latentValue?: T,
  scope: {graphId?, nativeAxisId?, plotId?, datasetUid?, objectId?},
  provenance: {recordType?, recordOffset?, payloadOffset?, jsonPath?, profile},
  writability: 'certified'|'read-only'|'unknown',
  conflict?: {sources[], reason}
}
```

This is a **logical contract**, not permission to add these objects to every component's payload wholesale. Reuse existing `Shared.datasetPresentation` for per-series presentation; do not invent competing `seriesStyles` state. Keep source index immutable; per-tab edit projections and render caches are separate. In particular, a graph input may comprise **datasets belonging to multiple tables**, including analysis-derived tables. A single `binding.tableId` can remain as a legacy shortcut **only when exactly one independently verified table exists**; never use it as a universal graph ownership rule.

### 2.2 Graph families and serializers

Dispatch by **observed contents** and explicit sheet class:

- `FENGraphSheet` + PCFF `PCFFGRA4`: existing `prismBinary` and `prismCodec`.
- `GraphSheet` containing `MVGraph`: structured JSON semantic decoder; optional non-PCFF binary preserved. **Implementation is deferred until valid native fixture(s) are added to the Graphitix corpus.** No heuristics that invent appearance.
- Unexpected class/signature or absent `data.bin`: do not interpret as PCFF; retain metadata and opaque bytes; report `unsupported-serializer` or `unresolved`, rather than silently selecting a sibling graph.
- A legacy `.pzf` or `.pzt` may have a distinct transport; **not part of this refactor's write scope** unless new fixtures and transport proof are added. Never assume format from extension alone.

### 2.3 Four distinct save-diff classes (one authoritative decision)

- `native-writable`: supported exact logical path + applicable native profile + resolved owner + verified encoder/mirrors; candidate readback required.
- `native-meaningful-unwritable`: would change the appearance/data/analysis in Graphitix but no certified native inverse; **block original-Prism save** and provide `.graph` alternative; never mark saved.
- `graphitix-local`: a deliberate local preference (panel open, viewport fit, UI selections) not intended to be written to Prism; *may* allow Prism save, but the preflight result/UI must explicitly report it remains only in `.graph`.
- `derived-transient`: deterministic/cached state (temporary analysis signature, auto-range hint), neither a native setting nor a user preference; may be omitted from native diff.

**Never use a catch-all regex such as “everything under `/payload/layout` is ignored” to claim all user-visible changes are saved.** Instead maintain **one explicit path-disposition registry** (extend `prismCapabilities.contract.fields` and its classification) consulted by `prismDocument.compareSavebackProof`, both transport preflights and UI save result. Keep exact graph family/profile applicability; `classified` alone is not `writable`.

---

## 3. Stage 0 — establish reliable, immutable baseline [PR0]

**Intent:** distinguish pre-existing test/runtime problems from refactor regressions. No behavior or format changes allowed.

1. Extract the attached ZIP to a fresh branch/worktree, run `git status`, inspect `AGENTS.md`, pin Node >=20 <25 and execute `npm ci` (never mutate lockfiles for this step).
2. Run the baseline commands in §13. Capture full logs with timestamps and Node version. At minimum the 24-test binary contract, Prism import integration, targeted Prism Jest, and the real Chromium Prism source-retention tests must be attempted.
3. **Apply the verified test-harness correction:** in `scripts/test-prism-import-integration.cjs`, `mockElement(row)` already creates `const children=row.children.map(mockElement)` and sets `childNodes:children` but omits `children`. Add the single property `children:children,` in that mock object alongside `childNodes`. This implements the standard DOM `.children` collection required by `projectNotes.readXml`, not defensive production cleanup. Add a focused assertion `Array.isArray(mockElement(fixtureXmlTree).children)` or equivalent in the harness. Rerun the complete script and require PASS, as confirmed in a disposable trial. Cross-check the same PZFX fixture with real Chromium through `__tests__/dom/tableImport.prism.test.js` if available.
4. Establish the baseline native matrix from `docs/development/prism-exchange.md`, without claiming Prism is available in this environment. If Prism is not installed/licensed, flag all `E3` gates pending rather than pretending JS self-readback is equivalent.
5. Run the v3 Python research verifier **read-only**, on fixture copies. Save its JSON results as review evidence, not as a new production parser. Confirm variable-layout directory, axis IDs, object mirrors, and 17 axis-bound exceptions in these exact files.
6. For the external `MVGraph` hypothesis, scan every `graphs/*/sheet.json` for `@class: 'GraphSheet'` and nested `MVGraph`; record **0 confirmed** in this snapshot, and create a fixture-acquisition action under existing Prism interoperability issues.

**Pass:** clean dependency installation; binary contract 24/24; PZFX import-integration PASS after the **one-line test-mock correction**; deterministic baseline logs; any remaining failing test either fixed for demonstrated root cause or explicitly quarantined with a linked `issues.txt` entry and a strict reproducible command. No production source file modified for PR0. **Do not start large format changes while a failing baseline has no explanation.**

---

## 4. Stage 1 — source-identity correctness and variable PZFX directory [PR1–PR2]

### PR1: generalize `0x000D` once, with hard bounds

**Current defect:** `js/shared/prismBinary.js` → `tableDirectory` filters on `record.size === 24`; valid PZFX replicates have 36/48 bytes. Its existing `associateGraphSource` then cannot resolve them. The observed grammar is:

```
0x000D payload:
  +0  u32 columnIndex
  +4  u32 fenDatasetId
  +8  u32 repeatCount (N)
  +12 N entries of 12 bytes each
  totalSize = 12 + 12*N
```

Implement **only** inside the current directory reader: validate `size >= 12`, `N > 0`, that the multiplication/addition are safe integers, that `size === 12 + 12*N`, and that IDs/indices satisfy the existing directory uniqueness/contiguity conditions. Cap N using the physically available payload (not an arbitrary hard-coded max of 3). Do not guess semantics for individual repeated entries yet; retain them read-only or as raw slices. Avoid allocating based on the untrusted count before validating its bound. Disagreeing/malformed duplicate records must not fall back silently to name matching.

**Fixtures:** one-replicate N=1, real N=2 `v10/controlled/grouped-individual-2-bar-upper.pzfx`, N=3 fixture from the corpus, synthetic N=4 with valid structure, and negative N=0, length mismatch, overflow, repeated indices/fenIDs, truncated record and overlapping table identity. Assert `inspectAll` resolves source association on **all 61 graph sections in the retained 40 PZFX fixtures**, rather than merely matching a subset selected by title. Verify a source’s original dataset identity is unchanged.

**Touches:** `js/shared/prismBinary.js`, focused `scripts/test-prism-binary-contract.cjs` or Jest unit test, and the existing PZFX association issue in `issues.txt`. **Do not touch `prismWriter.js` or UI for PR1.**

### PR2: build one exact project identity/lineage index

**Current problem:** `tableImport.js` recreates source directories from `data/sheets` + `data/sets`, matches graph inputs to tables and contains candidate/title fallbacks; `prismBinary.js` has a separate PZFX table directory and source matcher; `prismWriter.js` assumes one table for many paths. These should consume the *same* identity result.

1. Build immutable per-source maps keyed by **native IDs**: `datasetUid → dataset metadata/fenID → owning table UID/sheet UID`; reverse `fenID → datasetUid` with an explicit **collision error**, not last-wins. Include `xDataSet`, `rowTitlesDataSet`, ordinary Y datasets, derived result sheets/views, analyses, graph inputs, and plot-object references. Model generated `-1/-3` reference identifiers separately from physical source datasets.
2. Include every `analyses/<id>/result_sheets/<id>.json` edge `AnalysisView → derived DataSheet`, and the explicit analysis input datasets. Treat a derived dataset as *derived*, not a second raw source. Track multiple analyses per source and multiple owners of one result view.
3. `GraphInputResolution` returns all ordered dataset references (including multiplicity, unknown sentinels) and the set of corresponding source-table owners. A graph spanning tables is **not an association error**; it is an explicitly multi-source graph. Whether Graphitix can render/write it depends on component support.
4. Make the importer use the resolved result in `associatePrismArchiveGraph` / PZFX equivalent; only retain title fallback for cases where native IDs are provably *absent*, and label it `heuristic-unverified` with native saving blocked. If native IDs exist but contradict, **stop**; never use a title match to overrule a contradiction.
5. Leave the current single-table component adapters intact for confirmed unambiguous graphs. Introduce an explicit `unsupported-multi-source-projection` diagnostic for components that cannot represent the union. Preserve source descriptor and entire graph binary instead of presenting a fictitious source table.
6. Preserve old `.graph` source-binding schemas on reopen. Introduce a versioned optional source-index snapshot or deterministic reindex-on-load keyed by the baseline source hash; do not force-migrate old archives destructively. `sourceHash` is mandatory in cache keys.
7. Adapt existing `prismAnalyses.discover` and `prismDerivedHeatmap.discover` **to consume the index** when it is available. Keep their current tested specializations, but remove duplicate mapping only after tests show exact equivalence.

**Acceptance tests:** dataset ID order vs declared graph inputs; one graph with two tables (include raw + derived curve); dataset shared by several graphs; two analyses from one source; missing/duplicate native ID; name collision with different IDs; repeated plot sources; native reference line sentinel; PZFX multi-graph template. **Zero title-driven matches where valid native IDs disagree.** Stable owner IDs before/after `.graph` reopen. Export JSON diagnostics for unresolved refs; do not guess ownership.

**Do not begin PR2 as a 1000-line `tableImport` rewrite.** First extract one pure resolver, migrate one caller with characterization tests, then migrate the other. Review after each migration.

---

## 5. Stage 2 — semantic PCFF graph-object and axis model [PR3–PR5]

This stage first improves **reading**. It does not authorize editing every decoded property.

### PR3: decode a graph-local object tree, preserving legacy child profiles

Use the **already parsed** `parseOuter` node tree. A common drawing object has parent `0x8020` (payload length 30) and one `0x00DB` child. The corpus contains six `0x8020` kind codes; keep numeric codes in the canonical model until their native roles are confirmed; currently relevant patterns include kind 8 (drawn-axis), 9 (plots), 10 (common graph object), and text/legend-related kinds 2/12. Do not invent object classes solely from names.

For **expanded** `0x00DB` children, lengths 210 and 286 only:

- `0x8020+2..+25`: twelve **signed int16** coordinates.
- `0x00DB+162..+209`: the same twelve **signed int32** coordinates, verified by sign extension in **3181/3181** applicable instances.
- `0x8020+28`: state/flags `u16`, mirrored at `0x00DB+36` in the same instances.

For short child lengths **12 and 150** (147 observed objects), do **not** attempt the expanded decoding or treat them as corruption. Preserve and return `profile:'short-12'|'short-150'`, `geometry:null` with opaque payload and diagnostics.

**Strict required behavior:** expose raw `rectTuple[3][4]` with `unit:'unknown-native-integers'`, not hardcoded `x,y,width,height` or pixels. Don't turn each stored coordinate into a different Graphitix setting. Validate parent/child identity and mirror equality. In case of mismatch, return conflict/unsupported, not a guessed value.

**Tests:** expanded 210/286, short 12/150, signed negative coordinates, type/owner consistency, missing/duplicate child, corrupted mirror, multi-graph isolation. Record exact touched bytes when decoding; assert no writing occurs at PR3. Apply `prismBinary.inspect` in imported views only after source references are resolved.

### PR4: make axes ID-driven and distinguish every domain

**Proven structural relationship:** each graph carries three `0x0017` summaries (60 bytes each), nine `0x8025` segments (122/134 bytes in this corpus), and three `0x00A5` scale records (32/68, with a 66-byte case acknowledged in reader). The **segment ID is `u16` at `0x8025+0`**, not `u32`. The three summary `u16` refs at `0x0017+54,+56,+58` form the nine segment-ID list, matching all **248/248** examined graph sections. Drawn kind-8 objects' `0x002A` references point to the first segment of each drawn axis group.

`prismBinary.axisSegmentsByRole` already uses IDs. **Do not replace it.** Strengthen its semantic output rather than reverting to positional assumptions. Produce at least:

```
AxisSemantic {
  axisRole: 'x'|'primaryY'|'secondaryY'|'unresolved',
  nativeSummaryRecord, nativeSegmentIds: [id,id,id],
  drawnObjectId?, mode, scale: {type, base, provenance, conflict?},
  sourceDataExtent?, axisDisplayExtent?, segmentDomain?,
  tickStart?, tickInterval?, axisCrossing?, geometry?,
  writingProfile, unknownFlags
}
```

- Keep **data extent** (`0x0017+0,+8`), **drawn axis extent** (`0x0017+16,+24`), **segment extent** (`0x8025+2,+10`) as distinct facts. Do not infer displayed bounds from raw cells after import.
- The upper drawn bound agrees between summary and its first segment in **744/744** observed axes; the lower agrees in only **727/744**, with **17** legitimate-looking 0.0-vs-0.5 exceptions. Current `extractAxes` compares both 16-byte ranges exactly and returns `null` on these exceptions. Refactor that overstrict check so a valid differing segment start is *not* mislabelled a corrupt graph: preserve both values and emit a typed `segment-start-differs` status. **Do not change the drawing range to 0.5** without native evidence. Genuine malformed records still fail closed.
- `0x0017+46` summary scale code and `0x00A5+64` scale code disagree in **three** `v10/saveback/*-exchange-native.prism` fixtures. Preserve conflict and raw values; do **not** silently make one authoritative. A write affecting scale on a conflict graph is blocked until a targeted native authority experiment resolves it.
- Automatic/manual flags, log base, transformed display coordinates, tick intervals, breaks and categorical positioning are separate concepts. Never couple “automatic” to a null numeric field if Prism retains a latent explicit value.
- Avoid a global fallback in `extractAxisScales` that claims all legacy 32-byte records are linear **as a proven native fact**; preserve it as `legacy-assumption` when needed to maintain current rendering, with native-write capability disabled for unknown legacy log encodings. Confirm with fixtures before changing existing output.

**Tests:** exact native ID path for graph with segment IDs `[20,11,12,21,13,14,15,16,17]`; same graph in two projects using different IDs; 17 exceptional lower bounds; negative/zero/log-2/log-10, manual vs auto, secondary axis, deliberate summary/scale conflict, legacy 122/32 and modern 134/68, absent drawings. Critically assert that **valid inputs remain decodable**, contradictory IDs fail closed, and no fields are fabricated. Regression-check axis display on Box, Line, Scatter and Survival (including secondary-axis controls where applicable).

### PR5: graph family as compositional evidence, not an enum alone

Existing graph header record `0x0013` contains graph-family candidates at offsets 14/38 and flags at 29. The codes at 14/38 agree in this corpus; byte `+29 & 0x08` identifies 17 of 17 records with pie object `0x80D6` but has one extra positive. Therefore **it is not a perfect pie discriminator by itself**. Graph family must be inferred from *combination* of `0x0013`, graph-object kinds, `0x8028` plot records, `0x80D6` pie objects and explicit input table type.

- Keep existing `extractColumnGraphPresentation`, `extractPartsOfWholeGraphType`, `extractSeriesPlotModes` behavior for supported fixtures. Consolidate only repeated subtype/flag rules into one helper **after characterization**.
- Do not equate stored source table `format` with native graph type. Existing Box→Bar and Box→Violin fixture pairs preserve data while altering graph presentation.
- A figure can mix plots from raw, analysis-derived or reference series. Model each plot object and source dataset separately.
- Without a controlled/native sample for a subtype, report `unknown`, preserve original binary and disable that subtype's inverse, rather than calling it Box/Bar by default.

**Gate:** no regressions on per-series styles, source IDs, graph type changes and legends in existing scripts and Jest. New graph families must be added via characterized objects and dataset-presentation adapters, not component-specific ad hoc binary offsets.

---

## 6. Stage 3 — explicit field lenses and reversible encoders [PR6–PR8]

### PR6: turn capability classification into an actual verified read/write contract

Today `prismCapabilities.js` already centralizes path regexes, `writer`, units, evidence and profile metadata. **Extend this registry; do not introduce another permanent field store.** Each enabled semantic property gets:

```
FieldLens {
  id, canonicalPathPattern, semanticScope,
  appliesTo: {nativeSerializer, localRecordProfile, graphFamily?},
  nativeRead(binaryOrJson, ownerIdentity) -> FieldState,
  nativeWrite(candidate, ownerIdentity, newState) -> {bytes, changedRanges, dependencies},
  representability(value, mode) -> {ok, encodedValue?, reason?},
  modeFlags, rememberedWhenDisabled, mirrorChecks,
  testedFixtures: [IDs], evidenceTier, nativeCertificationStatus
}
```

This is a **design interface**; introduce only properties used by production callers. The native owner must be specified (graph, axis ID, plot ID, dataset UID, text object ID), not just a path like `/payload/config/colors/0`. `prismCodec` continues to own physical writes and Zval patching. Use `prismCapabilities` for the path-to-lens lookup and `prismDocument` for diff/proof. The encoder must assert expected old raw state and every mirrored field. If an unknown local profile is encountered, reject the requested edit and leave bytes untouched. Candidate readback must compare *effective semantic values and modes*, not only changed bytes or idempotent self-reapplication.

### PR7: authority experiments on redundant fields; keep unproven fields read-only

Use the existing Prism authored A/B pairs and the v3 toolkit. For *each* field family, run a **native A/B/C authority matrix on disposable copies**:

1. Create A and B by changing exactly one property in Prism (same graph UUID, same source data, same Prism version).
2. Compare full changed-member inventories, aligned PCFF objects/records, decompressed `Zval` paths, flags and numeric representations.
3. Pick a third value C *not used to infer the mapping*. Encode C in (i) candidate primary only, (ii) candidate mirror only, (iii) both, (iv) activation flag only where meaningful. These are controlled **experiments**, not production changes.
4. Open each disposable candidate in real Prism; record effective display/setting, warnings, native Save As output, close/reopen and semantic readback. Determine precedence, regeneration rules and correct authority. Pixel export can corroborate visual semantics but not hidden latent settings.
5. Add **one** lens only for profiles that pass. Record source fixture, original/baseline hashes, exact offsets, units, tested values, outcome and counterexamples.

**First target families, in order:**

1. Native axis-segment IDs and geometry (reader only, then proven exposed axis edits).
2. Drawn-object coordinate mirrors `0x8020 ↔ 0x00DB` for a single controlled annotation/title-movement setting; **the fact that two fields mirror is not proof that moving them edits visible position**.
3. Axis auto/manual mode, `0x0017 ↔ 0x00A5` log conflict and axis thickness/width (preserve already certified values).
4. Pie outer-border active flag vs remembered width; use `v10/controlled/pie-outer-border-{off,1pt,3pt,6pt}.prism` and **test 2.5pt/4.2pt** rather than assuming decimal encodability from integer examples.
5. Per-dataset fill/outline RGBA and independent alpha; fix `issues.txt` entry dated 2026-10-30. Do not merge channels into one `alpha` field.
6. Text-object font runs, manual positions and rich text; require separate ownership/character-range evidence before writing them.
7. Multiple overlay, reference-line, legend, axis tick label and asymmetric-grid objects.

If a value is invalid or fractional encoding is unknown, return `not-representable`, retaining the previous native value; do not round. Preserve disabled-but-remembered values, even if Graphitix currently draws nothing for the disabled control. When re-enabling, restore the remembered value rather than manufacturing a default.

### PR8: preserve existing writer and prove composed changes

`prismWriter.patchGraphFields` currently groups edits by `patchAxisNumericFields`, `patchGraphStyleFields`, `patchTextFields`. Maintain **one staged binary candidate per graph**. Avoid separately constructing a new PCFF binary per property and then merging stale offsets. For length-changing text/`Zval` writes, always resolve record offsets on the **current staged candidate**, not the original positions, and report changed byte ranges in the resulting coordinate space. Assert:

- all requested paths are covered by certified lenses **for the observed native profile**;
- each patch uses the correct native owner ID and checks expected old value/flag;
- newly written object mirrors remain consistent;
- each changed property survives decode of the candidate with correct effective mode and latent value;
- all unmodified object records/ZIP members are unchanged, except proven dependent encodings;
- edit order either commutes for disjoint fields or a deterministic dependency order is documented; two writes to the same native location with different values are an explicit conflict;
- repeated save of an unchanged projection emits the exact original bytes (or a declared normalized native baseline after previously completed save), never churn.

**Stop:** if implementing one field requires graph-family-specific rewrites in several components or invalidates current writer's patch-range accounting, return to PR6 and normalize the common lens contract first.

---

## 7. Stage 4 — correct scientific data and analysis dependency semantics [PR9–PR11]

### PR9: unambiguous source cells, subcolumns, flags and units

Do not treat CSV as the complete data model. Modern dataset JSON holds replicate shapes and `cellAttributes`; PZFX XML stores per-cell flags and table format metadata. The source index must map *each Graphitix cell* to a native `(tableUid, datasetUid, replicate/subcolumn, row, physical CSV column, flags)` plus provenance. Preserve `EXCLUDED`, `CENSORED`, `SECTION_TITLE` and other flags as appropriate. Blank/missing/censored/excluded are not interchangeable, and exclusion semantics must survive import/edit/reopen.

- Audit the existing `canonicalPrismSourceMap`, `canonicalizePrismArchiveTable`, `canonicalizePzfxModel`, `buildMappedTablePatches`, `physicalPrismColumnLayout` and `Shared.datasetPresentation` first. Prefer extending their common source-cell mapping to new formats rather than writing another CSV translator.
- Validate XY, Column, Grouped, Survival, Parts-of-Whole, summary/error formats (`y_sd`, `y_se`, `y_sd_n`, `y_se_n`, `y_cv`, `y_cv_n`, `y_plus_minus`, `y_high_low`), and generated result views. **Some Prism table formats store SD while displaying CV**, and some store *offsets* instead of absolute upper/lower values. Do not blindly convert on import or writer side; verify each schema using actual fixtures and Prism display.
- Preserve original decimal strings when unedited. Never route all numeric cells through JavaScript floating-point serialization or all output through a naive CSV `.join(',')` (quoted text and high-precision values matter).
- Preserve source row/column order, hidden datasets, X and row-title datasets, subset graphs and replicate identities. Use existing virtual-to-native projection; reject ambiguous inverse mapping.
- Dataset JSON fields such as `realsCount`, `integersCount` may be stale caches; **do not blindly recompute every field that looks derived**. Update only empirically proven row ranges/counts and keep unrelated metadata untouched.
- `.dt` sidecars exist (`data.dt`, `parameters.dt`), but their algorithm and whether Prism requires regeneration remain **unproven**. Current writer does not explicitly patch them. Do **not** invent an MD5 or copy random tags from elsewhere. First create native Prism edited-file pairs, check whether content changes necessarily change `.dt`, and whether unchanged/replaced `.dt` affects read/recalculation. Until then classify new structural edits requiring these sidecars as unverified.

**Test matrix:** cell edit; row append; dataset title; exclusions/censoring; mixed blank and zero; replicate counts 1–4; CSV quote/Unicode; physical X/row titles; two tabs editing same source cell; source subset; `.graph` reopen; untouched native member hash equality. Gate source inverse independently of the plot renderer.

### PR10: build a read-only analysis DAG and real invalidation policy

**Existing code:** `prismAnalyses.discover()` currently recognizes an extremely narrow Mann–Whitney parameter set, and `prismDerivedHeatmap` has another special decoder. The source reader sees `analyses/<UUID>/{sheet,parameters,results}.json`, result-view records, source and derived data sheets. Extend the **shared index** to represent *all* analysis definitions as opaque typed programs, even when Graphitix cannot calculate them.

Required edges: `raw dataset → analysis UID (parameter schema + original input UIDs) → result view UID → derived dataset UID → graph UID → layout UID`. An analysis's stored `results.json` and materialized derived CSV are distinct artifacts. A graph using both raw and derived inputs must be supported at the **identity model** level, even if no Graphitix component renders it yet.

- Track for each analysis: source UUIDs, analysis class, parameter schema/contents, observed input hash, result files, derived result datasets and whether those results were **imported native** vs **recomputed by Graphitix**.
- Compute a deterministic set of *potentially stale* analyses for every raw-data or analysis-parameter edit; recursively propagate to results and dependent graphs. A source edit should not automatically destroy the original stored results in `.graph`; instead mark validity/provenance and keep read-only original values for examination.
- **Before a certified native recalculation mechanism exists**: editing any raw cell that feeds a native analysis which is stored in a `.prism` archive must **block original-Prism save** (or offer a well-labelled experimental document copy, never a misleading normal save). Graph-only style changes with unchanged inputs remain eligible. For `.pzfx`, Prism is documented to recalculate analysis results upon open, but use a native open/save/readback fixture to certify each intended transformation and graph linkage before authorizing edits broadly.
- Do not apply a client-side statistical result to native Prism `results.json` solely because it has similar labels: parameters, missingness/exclusion, methods, confidence intervals and multiplicity must match. Recompute/write a native result family **only after independent numeric and native reopen certification**. This is a separate, intentionally later implementation tranche.

**Fixtures needed:** a source with two analyses, one graph using both original and result data, Kaplan–Meier result plus graph, ROC curve generated by Prism (not a hand-drawn ROC graph), nonlinear fitting and derived fitted curves, correlation-derived heatmap, multiple-testing ANOVA. The current controlled corpus has too few independent native analysis definitions to certify these families. Do not mark missing families as implemented because a PCFF graph was parsed.

### PR11: distinguish three save policies clearly

A true original-file save may result in: `exact-native-save`, `blocked-unsupported`, or `no-native-change-with-local-differences`. The last status is **not** an “all edits persisted to Prism” success. The UI may allow a user to keep local state in `.graph`; it must say exactly which settings will remain local, and never promote the Prism source baseline as though they had been written.

Concrete change seam: replace the broad meaningful ignore rules in `prismDocument.isPrismIgnoredLayoutPath` with explicit per-path disposition results consumed by `compareSavebackProof`, `prismWriter.collectStateChanges`, `preflightPzfx` and `preflight`. Keep benign UI/transient exclusions, but classify visible manual title position, title font colors/alignment, label positions, and layout changes as `native-meaningful-unwritable` **unless there is a genuine certified encoder** or the control is explicitly defined as `graphitix-local` in the product. Ensure the saved `.graph` preserves them regardless of Prism write outcome.

**Compatibility test:** current `__tests__/unit/prismWriter.test.js` includes `Graphitix layout edits never block Prism saveback and axis length persists`. Split this into (a) truly local UI/viewport changes, which do not block and are honestly reported as local, and (b) meaningful graphical edits, which block unless encoded. Update behavior and assertions together, recording the intentional product-contract change. Never just change expected `available: true` to `false` without testing the UI and `.graph` outcome.

---

## 8. Stage 5 — MVGraph, non-graph binary resources and layout [PR12–PR13]

### PR12: discover and support `MVGraph` only on native evidence

**Known external evidence:** PrismBinder has observed a distinct modern `GraphSheet`/`MVGraph` serializer with detailed JSON (axes, colormaps, legends, dendrogram links) and sometimes no `data.bin`. **Current Graphitix snapshot does not contain a confirmed corresponding fixture.** Therefore:

1. First acquire synthetic, reproducible **Prism-authored** heatmap, dendrogram, PCA/MV-score plot and one user-authored MV figure, saved from identified Prism version(s), with an A/B style edit and a copy after native re-save. Store fixture provenance and consent; do not commit confidential real data.
2. Inspect `@class`, `$id`, nested JSON fields, analysis links and binary signatures. Determine whether `GraphSheet` is an independent native path or a variant already handled by `prismDerivedHeatmap` in selected cases. Make an evidence table.
3. Only then implement a **small MVGraph adapter** that projects *native JSON semantics* onto existing Heatmap/PCA/Scatter capabilities where accurate. Import unsupported fields as read-only provenance, not guessed defaults. Preserve all unknown binary/JSON fields.
4. Authoring MV JSON back to Prism is a **separate native-certified milestone**, not implied by readable JSON. Verify parameter edits and generated result/link consistency first.

**Gate:** exact imported axis limits/figure settings/links for native fixture; no fallback to PCFF for unknown binary; no regression to existing correlation-derived Heatmap; reopen and source retention parity.

### PR13: treat fonts/layout as separate binary contexts

`misc/used_fonts.bin` and `layouts/<UUID>/data.bin` exist, but are not ordinary graph `PCFFGRA4` instances. Do not feed them into graph `prismBinary.parseOuter()` merely because of a partial `PCFF` signature. Add a **read-only format-signature inventory** and intact-archive retention test. Build a layout graph `layout sheet → graph sheet references → panel transforms` only when at least two representative native multi-panel fixtures and A/B position/size differences are obtained. Edit/save of native linked multi-panel layouts stays unsupported until then. A new parser is permitted only if a distinct observed framing genuinely requires it; unknown binary remains opaque and preserved.

---

## 9. Stage 6 — integrate transactions, multi-owner conflicts and recovery [PR14–PR15]

### PR14: a single dependency-aware patch plan, existing writer remains owner

Define one **pure** intermediate `NativeChangePlan`, preferably inside/refactored from `prismWriter.collectStateChanges`, shared by `.prism` and `.pzfx` staging:

```
NativeChangePlan {
  sourceHash, sourceFormat, sourceGeneration,
  owners: [{tabId, tabRevision, graphId, datasetIds, baselineProof}],
  changes: [{semanticPath, targetNativeOwner, baseline, requested,
             disposition, lensId, profile, dependencyIds}],
  conflicts[], invalidatedAnalyses[], patchOperations[],
  untouchedMemberHashes[], expectedReadback[]
}
```

Keep `prismWriter.preflightPzfx` and `prismWriter.preflight` as transport-specific *application functions*, and keep `Main.prismDocuments` target selection, hash checking, atomic commit and baseline promotion. **Do not create another independent save queue.** All changed fields from all tabs linked to one source must be resolved **before** applying any edits. Use immutable baseline source bytes for staging and a per-source document transaction lock from the current architecture.

- For the same graph opened in two tabs with divergent edits, retain the existing explicit collision block until a tested per-field merge contract exists. **Do not automatically pick the active tab or latest-writer-wins.**
- For two tabs editing the same table: detect source cell collisions and conflicting values by native `(table,dataset,subcolumn,row)` identity. Compatible disjoint edits can merge only after tested. Block ambiguous source projections. A graph-only style edit plus compatible table edit must not lose either.
- Invalidate dependent analyses *before* constructing a candidate, not after candidate generation. No patch of source data without any necessary/result-handling decision.
- Stage graph binary/text/JSON edits with asserted old values; preserve ZIP metadata using existing `buildRawCandidate` and PZFX XML lexical spans through existing `pzfxTransport`.
- Verify candidate by fresh parse of full project identity graph, each changed field and mode, each unchanged native member, dataset counts/references and any supported derived results; then run the existing hash/revision checks at commit. If verification fails, return `blocked` and leave both disk and in-memory baseline unchanged.
- Reuse the existing `promoteBaseline` after successful target verification. Never promote from a stale source revision; do not let an asynchronous save finishing on tab B mutate tab A.

### PR15: exact `.graph` reopen contract and performance

Test **reopening the original imported Graphitix workspace** after nontrivial edits, in addition to reopening the native source. The `.graph` archive must retain: canonical rows and flags, source ID/native graph/table/dataset/analysis references, exact figure dimensions, graph-type/style settings, statistics/provenance, owner-scoped control state and safe render cache, per-tab dirty/disposition state, notes and source asset hashes. Reopen should reconstruct the immutable native project index from retained source bytes or a validated cached index; a cache entry is usable only when it matches `{sourceHash, parserSchemaVersion, serializerProfile, ownerTabId (if editable), tabRevision (if derived)}`.

**Isolation adversarial tests:** import same Prism project twice into different tabs of same component, set different axes/series styles and statistics, switch while a decode/save operation is pending, close/reopen tab A, confirm A and B never borrow each other's parsed outputs or controls; then open a `.graph` archive offline with original Prism source embedded. Graphitix should remain fully usable for `.graph` editing even if native source relinking is unavailable; only original-Prism overwrite remains blocked until the exact baseline is relinked.

**Performance:** do not parse every 32-MB PCFF graph and every JSON member repeatedly on tab activation. Index once per source fingerprint; share frozen/read-only index and decompressed member cache, and derive tab-specific projections by copy-on-write. Invalidate only affected owner projections. Benchmark cold import, second graph in same project, same-component tab switch, `.graph` reopen and Prism native-save preflight; enforce no meaningful regression compared to logged baseline rather than hardcoding unmeasured time thresholds.

---

## 10. Exact acceptance matrix (must be executable, not a prose promise)

| Case | Import/render | Original `.prism` / `.pzfx` save | `.graph` reopen | Blocking/diagnostic requirement |
|---|---|---|---|---|
| Unchanged known profile | Existing parity, no changed settings | **byte-identical** candidate | Exactly restored | None |
| Known Box/Line/Scatter/Survival/Pie certified style | Exact native owner and mode | Readback of changed field and all mirrors | Same style and size | Unsupported adjacent profile blocked |
| PZFX 2/3/4 replicates directory | Exact table/dataset source association | No implicit new permission | Source IDs preserved | Malformed count/length fails closed |
| Graph with 2 source tables | Ordered multi-owner inputs accurately represented | Block until correct multi-table inverse adapter | Provenance retained | Never choose a table via title |
| Analysis-derived source edited | Data edited; dependent results marked stale | Block unless native family recalculation certified | Original+dirty provenance retained | No false “saved” or stale result as current |
| Graph-only style with analysis unchanged | Appearance changes only | Allowed on certified profile | Equivalent | No false analysis invalidation |
| `0x0017`/segment lower-bound 0 vs 0.5 | Both stored and explained as distinct | Unrelated style can save; changing unresolved axis blocked | Both preserved | No `extractAxes=null` if otherwise valid |
| Axis scale summary vs dedicated record disagreement | Conflict surfaced | Log-scale edit blocked pending native authority proof | Both values retained | No arbitrary precedence |
| Pie border off with remembered 3 pt | Disabled mode and latent width preserved | Only certified transitions, native readback | Re-enable restores 3 pt | No clearing hidden width |
| Unrepresentable decimal width | Value can be kept in Graphitix | **blocked**, no rounding | Exact Graphitix value retained | Explicit representability reason |
| Meaningful manual title/label position | Graphitix edit visible | Block unless certified native encoder | Exact position preserved | Not hidden by ignore regex |
| Non-PCFF MVGraph JSON | Read actual native fields if supported | Block until JSON inverse certified | Native JSON/opaque members retained | No forced PCFF parse |
| Duplicate same-graph owner tabs | Isolated editable state | Conflict unless identical and proven | Both independently restored | No active-tab winner |
| Opaque font/layout binary | Does not corrupt import | Bit-identical unless proven dependent | Source retained | No guessed offsets |
| Malformed/unknown profile | Refuse unsafe decoding, preserve source | Block unsafe mutation | Work in `.graph` where possible | Explicit profile diagnostic |

### Non-negotiable invariants, enforced in automated tests

1. `parse → semantic decode → no-change encode` preserves the input bytes of each supported source, graph and transport.
2. Every changed native property is attached to the correct owning source graph/axis/plot/dataset/object and survives candidate re-import.
3. Every unmodified native object/ZIP member survives byte-for-byte, except demonstrated necessary metadata adjustments.
4. Every declared mirror relation holds or is returned as an explicit conflict, never silently repaired during unrelated writes.
5. A changed raw input cannot leave a *known dependent* Prism analysis incorrectly labelled current.
6. No unrelated tab changes, no cross-component state leakage, no stale async commit.
7. `.graph` close/reopen reconstructs all user-visible state, not just plot pixels or source title.
8. Unknown version/layout is read-only/source-preserving; representability is checked before staging.
9. Failed preflight or failed commit preserves original bytes and all owner baselines.
10. Only native Prism reopen/resave can promote a new inverse lens to `native-certified`; internal self-roundtrip is necessary but insufficient.

---

## 11. Fixture acquisition and research experiments (finite, discriminating, version-labelled)

This is an **implementation dependency**, not an excuse to indefinitely postpone proven fixes. Split between readily implementable E0 rules and fields that genuinely need E3. Use a synthetic test project with exact, labelled steps. Avoid using unpublished patient/experimental data in committed fixtures.

### Small, high-information controlled fixture grid

For each supported Prism version (first match existing [version omitted] Windows profile, then one newer Windows profile and one macOS profile if accessible):

**Axis:** linear/log10/log2, min/max automatic→manual, exact axis lower-bound 0/0.5 category case, secondary Y, tick length/interval, physical width 1/2/3/2.5 pt, grid off/on, title moved while dimensions constant. Save A, B, C independently; include conflict experiments on disposable candidate bytes.

**Series/drawing:** point fill vs outline alpha (independent), point size three values + one fractional, line/error widths, symbol shape including diamond, raw+summary overlays, bars vs Box vs Violin, disabled legends and disabled error bars preserving prior settings, reference line dotted and moved, one moved text object, mixed rich text and Unicode.

**Pie/parts of whole:** outer border on/off with width preserved, widths 1/3/6 and 2.5/4.2, slice color, slice title/labels, donut vs pie, source table unchanged.

**Analysis:** raw source with a single native fit + result-view graph; two analyses sharing input; Cox/KM and censoring; ROC native analysis, score orientation, CI and reference; two-way ANOVA/post-tests; multiple-variable heatmap/dendrogram. Edit *one source cell*, Save As, compare `results.json`, derived tables, `.dt`, graph and layout members. Do **not** infer the complete schema from one fixture.

**MVGraph/layout/fonts:** heatmap/dendrogram/MV score/bubble, native multi-panel layout with resized/moved child, fonts used before/after changing family and mixed formatting, separate graph with no binary.

### Experiment result record (append to canonical provenance/evidence test fixtures)

```
fixtureId:
originalPrismVersion / platform / document.formatVersion:
graphId / datasetUid / objectId / property path:
operation: A -> B -> C, exact UI action:
source member hashes and changed member list:
aligned PCFF record path / JSON path / numeric raw bytes:
proposed units and exact encoding equation:
flags / mode / latent value:
interventions: primary-only, mirror-only, all, flag-only:
native open warning, displayed setting, exported graphic:
native Save As, close/reopen, reimport values:
negative test / untested profile:
evidence tier and allowed writer scope:
```

Use these experimental records to update a central evidence table in `docs/development/prism-exchange.md` **after evidence exists**. Do not stash a second proprietary native-file corpus inside production JS or `node_modules`.

---

## 12. Code-change boundaries and phased delivery contract

Use **small PRs** (or successive agent checkpoints in one local branch) with the following dependency order:

| Checkpoint | Source scope | Deliverable | Can merge without native Prism? |
|---|---|---|---|
| PR0 baseline | Tests/harness only | Deterministic baseline, known failures explained | Yes |
| PR1 PZFX directory | `prismBinary`, targeted tests | Variable `0x000D`, complete 61/61 association | Yes, E0 |
| PR2 document identities | One pure resolver, import consumers, tests | UUID/fen/plot/analysis graph, multi-source diagnostics | Yes, if no writer permissions broadened |
| PR3 drawing reader | `prismBinary`, tests | Kind/child-profile and mirror field readback | Yes, read-only |
| PR4 axis reader | `prismBinary`, import adapter, tests | ID-driven axes, separate domains, conflicts | Yes, read-only |
| PR5 graph-family reader | Existing shared graph type adapters | Compositional family with explicit unknowns | Yes, if golden outputs preserved |
| PR6 capability/readback | `prismCapabilities`, `prismDocument`, tests | Explicit disposition, per-profile exact path ownership | Yes, restrictive behavior only |
| PR7 native lenses | `prismCodec` + capabilities + tests | One small experimentally certified field family at a time | **No new inverse without E3** |
| PR8 composed graph patches | `prismWriter`, `prismCodec`, tests | Atomic mirror/readback consistency | Yes for previously certified families; E3 for new fields |
| PR9 source cells | table importer and existing table writer | Flags, physical mapping, safe coverage extension | Read-only yes; new native writes require E3 |
| PR10 analysis DAG | existing analysis module + index + writer preflight | Staleness detection; source-data save block on dependencies | Yes; restrictive gate |
| PR11 save disclosure | `prismDocument`, writer, source-save UI, tests | No silent meaningful state loss; `.graph` fallback | Yes, product regression reviewed |
| PR12 MVGraph | New adapter *only after native fixtures*, existing importer | Structured JSON graph import, non-PCFF dispatch | Read-only only |
| PR13 fonts/layout | Signature inventory and tests | Opaque retention; native layout ownership | Yes, read-only |
| PR14 multi-owner plan | `prismWriter`, `Main.prismDocuments`, tests | Dependency-aware transaction, deterministic conflicts | Conditional, do not weaken existing locks |
| PR15 recovery/performance | Graph archive/source retention and tests | Strict reopen/isolation parity, cached parse reuse | Yes with browser/Electron verification |

Do not merge *architecture-only scaffolding*. Every added production path must have a real imported fixture or an existing caller and at least one focused assertion. Retire duplicate paths **only after** proving every supported case migrated; avoid leaving two modes controlled by legacy booleans indefinitely. New files should be named by responsibility and loaded explicitly; no global singleton caches of mutable graph objects.

A normal checkpoint should touch no more than **two or three shared production files plus tests/documentation**. If it necessarily touches several components, stop and justify the shared normalization and test it as an explicit separate checkpoint. Never interleave unrelated AG Grid, statistics-reporting or theme refactors with Prism work.

**Out-of-scope pending evidence:** general-purpose writer for unknown PCFF record layouts; arbitrary analysis result synthesis; undocumented `.dt` hash generation; universal MVGraph save; complete Prism multi-panel layout authoring; `.pzf` and other legacy formats. These belong in existing `issues.txt` with concrete fixture/proof prerequisites, not partial speculative implementations.

---

## 13. Executable verification — Windows PowerShell commands

Run from the **repository root** on a clean working copy. All commands below are grounded in this snapshot's `package.json`/`scripts/`. For tests that need native Prism, follow `docs/development/prism-exchange.md`; no command here pretends to invoke a missing Prism executable.

```powershell
# A. Prepare once
cd C:\path\to\Graphitix
node --version
npm ci

# B. Fast Prism structural/import checks
node .\scripts\test-prism-binary-contract.cjs
node .\scripts\test-prism-import-integration.cjs
node .\scripts\test-prism-physical-column-mapping.cjs
node .\scripts\test-prism-analysis-lineage.cjs
node .\scripts\test-prism-corpus-pairing.cjs
node .\scripts\test-prism-numeric-saveback.cjs

# C. Existing unit and DOM source-save suite
npx jest --selectProjects unit-node --runInBand --runTestsByPath .\__tests__\unit\prismWriter.test.js .\__tests__\unit\graphArchive.prismSources.test.js .\__tests__\unit\prismAssetStore.test.js
npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\__tests__\dom\tableImport.prism.test.js .\__tests__\dom\prismDocuments.test.js .\__tests__\dom\documentState.prismAssetRoots.test.js

# D. Prism-specific audit entrypoints (review their output, don't just inspect exit code)
npm run test:prism:binary
npm run test:prism:corpus-pairing
npm run audit:prism:imports
npm run audit:prism:parity

# E. Focused Chromium browser gates. No browsers? mark blocked, never passed.
npx playwright test .\e2e\workspace\prism.source-save-retention.spec.js .\e2e\workspace\prism.multi-dataset-import.spec.js --project=chromium

# F. Broader architecture / formatting gates after relevant checkpoints
npm run test:unit
npm run test:dom
npm run test:bootstrap:check
npm run lint
npm run docs:component-contracts:check
npm run docs:testing-inventory:check
```

If command/project labels have changed in the agent's checkout, inspect `package.json`/Jest config first; do not blindly replace commands with invented scripts. Run `npm run desktop:sync` and the established Electron smoke workflow after source persistence or commit changes; **do not** edit generated `desktop/app/`. After any change to `index.html`, run `npm run test:bootstrap:check` and `npm run lint:html`. Avoid claiming Chromium or native Prism success until those were physically run.

**Minimum custom test files to add, only when needed:**

- `__tests__/unit/prismBinary.identity.test.js`: directory formula, axis segments, expanded/short graphical object records, scale conflicts, corruption.
- `__tests__/unit/prismSourceModel.test.js` (only if `prismSourceModel.js` is created): multi-source native reference + analysis DAG + collision/ownership behavior.
- Extend `__tests__/unit/prismWriter.test.js`: disposition, latent settings, mirror updates, blocked stale analysis, archive member preservation.
- Extend `__tests__/dom/tableImport.prism.test.js` and `__tests__/dom/prismDocuments.test.js`: import owner, no title fallback with conflicting IDs, `.graph` source binding and stale-save semantics.
- Extend `e2e/workspace/prism.source-save-retention.spec.js` / `prism.multi-dataset-import.spec.js`: exact tab isolation, reopening and save disclosures.

**No tests asserting magic corpus population numbers as the primary correctness proof.** Assert structural invariants *per object/per file*; allow a larger future corpus without trivial count failures. Corpus-count summary is a monitoring/reporting output, not the contract itself. Maintain a small fixed golden identity set to guard known regressions.

---

## 14. Issue tracking and documentation update rules

Before marking each checkpoint complete:

- Read existing `issues.txt`, especially PZFX association (2026-10-31), full Prism semantic gaps (2026-10-31), original-file save (2026-10-28/11-05), analytical interoperability (2026-11-01), separate marker alphas (2026-10-30), rich-text notes (2026-11-05), and tab isolation/reopen issues. **Amend existing issue text rather than duplicate it**. If a new issue is established, add its evidence, reproduction and minimal refactor scope to root `issues.txt`.
- Update `ARCHITECTURE.md` to reflect only implemented ownership, index, and transaction contracts. Audit/correct the outdated statement that PZFX is import-only: `prismWriter.preflightPzfx` and `pzfxTransport.writeGraph`/`writeTable` are already present; describe actual bounded capabilities.
- Update `docs/development/prism-exchange.md` with new *verified* record schemas/encodings, certification fixtures, evidence tiers, limitations and version matrix. This remains the canonical Prism exchange document: do not start a second long-lived docs folder of competing model descriptions.
- Update `CHANGELOG.md` for completed functional modifications, not for unexecuted plans.
- If implementing new pure modules, update `index.html` order and Node/Jest module load expectations in the same checkpoint. Include a static check to avoid duplicate registrations.
- Keep one definitive state owner per tab. If a component's module-global state is discovered while touching its Prism import/save path, report the architectural issue, add it to root `issues.txt`, and normalize shared owner-state behavior before adding a workaround.

---

## 15. Definition of done and final agent report format

The refactor is **not done** when every PCFF graph parses or every JSON path has a guessed field name. It is done, **for its stated supported scope**, when:

- every supported fixture produces a deterministic project identity graph and typed semantic presentation with provenance;
- all certified writable fields have proven native inverse encoders that preserve modes, latent values, reference IDs and mirrors;
- unsupported meaningful edits are never omitted from a successful native save;
- a changed source cannot silently leave known derived Prism results stale;
- current Box, Line, Scatter, Survival, Pie and known heatmap imports/saves do not regress;
- unknown native members, tags and profiles remain losslessly preserved and explicitly reported;
- `.graph` offline/reopen parity and true same-component tab isolation are proven in Chromium and, for native-file workflows, Electron;
- the native Prism A/B/C oracle has certified each newly enabled writer profile; no schema is labelled certified on JS self-roundtrip alone;
- tests, issues, architecture docs and changelog reflect the actual current behavior without duplicate code or stale roadmaps.

**For each checkpoint** give this compact report to the user:

```
Checkpoint: PRn / name
Root cause and broader architecture assessment:
Evidence and native profile(s):
Source files changed (repository-root-relative):
Tests added/updated:
Commands run and exact PASS/FAIL/BLOCKED outcomes:
Native Prism readback performed? (version/platform/fixture; or NOT RUN):
.tab/.graph isolation/reopen proof:
Known unsupported paths and why:
issues.txt / ARCHITECTURE.md / CHANGELOG.md updates:
Diff/patch artifact location:
Next checkpoint / STOP reason:
```

**Never** claim that a benchmark, browser test, licensed Prism oracle or Electron reopen test ran if it did not. If a checkpoint is blocked by a missing native fixture or Prism executable, finish the independent **read-only** substeps, document the exact missing evidence, and stop that writer substep without filling the gap with speculative code. That is the most important safeguard against unnecessary slop.

---

### Final instruction to the coding agent

**Implement PR0 first. Implement PR1 only after PR0 explains its baseline failure. Continue strictly in dependency order and in small reviewed patches. Do not treat later PRs as permission for a sweeping initial rewrite. Your standard of completion is native-semantic correctness and preservation, not how many binary offsets you touched.**
