# Graphitix Prism semantic refactor progress

> **2026-11-11 reconciliation (documentation-only, no checkpoint status changed):** The historical semantic roadmap remains **16/16 completed**, including PR12/PR13 *read-only evidence gates*. It is not a near-perfect Prism compatibility certificate. The separately tracked **active import-first compatibility effort** remains **3/20 complete (C00/C03/C10), C09 IN PROGRESS**. The current checked source ZIP is `graphitix-current(20261111-124828).zip`; the old Git hash and native E3 logs below document historical work, not a clean current run. Native Prism selected-edit saves were previously recorded in `docs/development/prism-import-compatibility-progress.md`, but no E5 was rerun in this audit. The active compatibility roadmap's 2026-11-11 amendment supersedes any old instruction to reimplement the parser, writer or native harness. Start N0/C17 evidence and N1 controlled axis fixtures, then a single field-lens vertical slice; collect real Prism 11/MVGraph/layout and independent analysis recipes. Historical semantic **E3=native validation** versus active compatibility **E3=rendered/recomputed, E5=native validation** must remain distinct. Reference the active progress file for subsequent status updates.



## Dashboard

- Overall status: COMPLETED for the evidence-gated roadmap; 16/16 checkpoints completed.
- Current checkpoint: PR15 — COMPLETED.
- Last fully completed checkpoint: PR15 (exact `.graph` reopen/isolation gate; native Prism E3 remains unavailable).
- Baseline: Node v24.15.0, npm 11.12.1, commit `8cbf6fdfdf1b711f07d2a75104679de407e2fac`; initial worktree was dirty (`125` tracked-status entries and `126` untracked entries), including extensive user Prism, architecture, test, fixture, and UI changes. All were preserved.
- Latest successful validation baseline: binary contract 26/26; Prism import integration PASS after the harness correction; physical-column mapping 7/7; analysis lineage PASS; targeted DOM Prism Jest 212/212; targeted unit Jest 155/155.
- Blockers: native Prism E3 certification, MVGraph fixtures and multi-panel layout A/B fixtures are not established. Three Chromium source-retention cases and the linked evidence gates remain recorded under linked issues.
- Remaining evidence work: native Prism E3, MVGraph fixtures and multi-panel layout A/B fixtures remain separate blockers; no speculative writer support was added.

## Checkpoint order

Strict dependency order: PR0 -> PR1 -> PR2 -> PR3 -> PR4 -> PR5 -> PR6 -> PR7 -> PR8 -> PR9 -> PR10 -> PR11 -> PR12 -> PR13 -> PR14 -> PR15.

| Checkpoint | Name | Dependencies | Status |
|---|---|---|---|
| PR0 | Establish reliable, immutable baseline | None | COMPLETED |
| PR1 | Generalize `0x000D` once, with hard bounds | PR0 | COMPLETED |
| PR2 | Build one exact project identity/lineage index | PR1 | COMPLETED |
| PR3 | Decode a graph-local object tree, preserving legacy child profiles | PR2 | COMPLETED |
| PR4 | Make axes ID-driven and distinguish every domain | PR3 | COMPLETED |
| PR5 | Graph family as compositional evidence, not an enum alone | PR4 | COMPLETED |
| PR6 | Turn capability classification into an actual verified read/write contract | PR5 | COMPLETED |
| PR7 | Authority experiments on redundant fields; keep unproven fields read-only | PR6 | COMPLETED |
| PR8 | Preserve existing writer and prove composed changes | PR7 | COMPLETED |
| PR9 | Unambiguous source cells, subcolumns, flags and units | PR8 | COMPLETED |
| PR10 | Build a read-only analysis DAG and real invalidation policy | PR9 | COMPLETED |
| PR11 | Distinguish three save policies clearly | PR10 | COMPLETED |
| PR12 | Discover and support `MVGraph` only on native evidence | PR11 | COMPLETED (read-only gate) |
| PR13 | Treat fonts/layout as separate binary contexts | PR12 | COMPLETED (read-only gate) |
| PR14 | A single dependency-aware patch plan, existing writer remains owner | PR13 | COMPLETED |
| PR15 | Exact `.graph` reopen contract and performance | PR14 | COMPLETED |

## PR0 — establish reliable, immutable baseline

- Status: COMPLETED.
- Objective: distinguish pre-existing test/runtime problems from refactor regressions without changing product behavior.
- Verified root cause: roadmap identifies a test-only DOM mock defect: `mockElement` supplied `childNodes` but not `.children`, while `projectNotes.readXml` reads `.children`. Reproduced and corrected in this checkout.
- Verified root cause: `scripts/test-prism-import-integration.cjs` supplied `childNodes` but omitted the standard `.children` collection required by `projectNotes.readXml`. This was a test-harness defect, not a production import defect.
- Implementation: added `children` to the existing mock element and an assertion that it is an array. No production source or generated desktop code was changed. The script also contains unrelated pre-existing dirty-worktree edits; they were preserved.
- Modified files: `scripts/test-prism-import-integration.cjs` (two PR0 lines); `docs/development/prism-semantic-refactor-progress.md`; `refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/progress.md`; `issues.txt` (baseline test-contract quarantine).
- Tests and validation:
  - `node .\scripts\test-prism-binary-contract.cjs` — PASS, 24/24.
  - Baseline `node .\scripts\test-prism-import-integration.cjs` — FAIL on `v6/prism-legacy.pzfx` with missing mock `.children`.
  - Rerun after mock correction — PASS: graph-linked tables, controlled marker styles, axis geometry/thickness and PZFX imports.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath ...tableImport.prism.test.js ...prismDocuments.test.js ...documentState.prismAssetRoots.test.js` — PASS, 3 suites/199 tests.
  - Targeted unit Jest — 2 suites PASS, 149 tests PASS; `prismWriter.test.js` has 1 pre-existing expectation mismatch (`missing-series-style-baseline` versus the older expected wording). Quarantined in `issues.txt`.
  - `npx playwright test e2e\workspace\prism.source-save-retention.spec.js --project=chromium --workers=1` — 55 PASS, 3 FAIL. The three Pie cases observe `data-font-hidden="true"`; the PZFX donut case also timed out waiting for the hidden title. Quarantined in `issues.txt`; no assertion was weakened.
  - `python .\refactors-todo\Graphitix_Prism_Refactor_Handoff\toolkit\prism_semantics_verify_v3.py ... -o .\artifacts\prism-semantic-baseline\semantic-invariants-v3.json` — PASS, 181 files/227 streams/248 graphs, 0 structural errors; expected 17 lower-bound exceptions and 3 scale conflicts observed.
  - Archive scan of all 141 `.prism` fixtures — 187 `graphs/*/sheet.json`, 185 GraphSheet entries, 0 `MVGraph` entries.
  - `npm ci --ignore-scripts` — PASS; 526 packages installed, 13 audit findings (3 low, 10 moderate), no lockfile change requested.
- Decoding evidence: E0 structural verifier results are recorded in `artifacts/prism-semantic-baseline/semantic-invariants-v3.json`. Native Prism E3: NOT RUN. MVGraph evidence in this snapshot: 0 confirmed.
- Decisions: preserve the dirty worktree; do not reset, rebase, or edit `desktop/app`. The baseline test failures are test-contract drift, not permission to make speculative product changes.
- Remaining work: the unrelated Chromium Pie/cache/archive contract failures remain open; PR1 and later checkpoints are already recorded below.
- Git reference: baseline commit `8cbf6fdfdf1b711f07d2a75104679de407e2fac`.

## Evidence and history

## PR2 — exact project identity and lineage index

- Status: COMPLETED.
- Root cause confirmed: modern archive import matched graph inputs to one table through local arrays and title fallbacks, while PZFX and saveback maintained separate identity representations. Shared datasets and derived sheets could therefore be mistaken for cross-table graphs or collapse a real multi-table graph to one source.
- Implemented first pure resolver: `js/shared/prismSourceModel.js` builds an immutable document-scoped index of native dataset, table, sheet, graph, analysis and result-view identities; records ownership, reference and computation edges; rejects FEN-ID collisions; preserves ordered graph input multiplicity and unresolved sentinels; exposes `resolveGraphInputs` and `affectedByDatasetChanges`.
- Modern archive import now consumes the index for archive graph association, analysis discovery and derived heatmap discovery. Multi-source graphs remain preserved as graph descriptors with `unsupported-multi-source-projection`; no fictitious single-table projection or writer permission was added.
- Modified files: `js/shared/prismSourceModel.js`, `js/shared/tableImport.js`, `js/shared/prismAnalyses.js`, `js/shared/prismDerivedHeatmap.js`, `index.html`, `__tests__/dom/tableImport.prism.test.js`.
- Tests:
  - First failing test reproduced the missing shared module before implementation.
  - Targeted multi-source resolver test — PASS.
  - Synthetic modern archive with one graph using two native tables — PASS; ordered inputs and both owners retained, projection explicitly unsupported.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\\__tests__\\dom\\tableImport.prism.test.js` — PASS, 1 suite/164 tests.
- Validation boundary: native Prism E3 remains NOT RUN. The existing writer remains conservative for unresolved or genuinely multi-source graphs; it now consults the shared index before permitting a single-table write. Duplicate local readers remain only where characterization has not yet proven safe removal.

## PR3 — graph-local object tree

- Status: COMPLETED.
- Implemented `prismBinary.extractGraphObjectTree` over the existing parsed record tree. It follows graph containment and `0x8020` parents by actual ownership, retains numeric kind codes, validates one `0x00DB` child, decodes signed 3×4 coordinate tuples only for expanded 210/286-byte profiles, checks the int16/int32 and flag mirrors, and returns `unit: 'unknown-native-integers'`.
- Short 12/150-byte children remain opaque with `geometry: null`; missing, duplicate, unsupported and mirror-conflict cases emit diagnostics and never fabricate geometry.
- `inspect` now exposes the read-only object result and coverage without adding writer behavior.
- Tests: fixture expanded objects pass; synthetic short-12, short-150 and mismatched expanded mirrors pass. Native Prism E3 remains NOT RUN.
- Corpus characterization: all six observed kind codes (2, 8, 9, 10, 12, 14) decode across 2,387 objects in 187 modern archive graph members with zero mirror diagnostics. Native Prism E3 remains NOT RUN.

## PR4 — ID-driven axis semantics

- Status: COMPLETED.
- `axisSegmentsByRole` remains the single ID-driven relationship. `extractAxes` now accepts the verified 0.0/0.5 lower-bound exception while preserving both summary and segment values and reporting `consistency: 'segment-start-differs'`; unrelated mirror disagreement still fails closed.
- Added `extractAxisSemantics` with explicit axis roles, summary/segment IDs, separate data/drawn/segment extents, mode/tick data, scale provenance and unknown flags. Legacy linear interpretation is marked `legacy-assumption` and read-only in the semantic output; contradictory scale mirrors are represented as conflicts.
- Corpus check: 187 modern graph members decoded axes; 16 observed lower-bound exceptions were retained as typed differences. Native Prism E3 remains NOT RUN.
- The focused contract now corrupts a scale mirror and confirms a read-only conflict. Axis consumers retain the established decoded fields; native Prism E3 remains NOT RUN.

## PR5 — compositional graph-family evidence

- Status: COMPLETED.
- Added `extractGraphFamilyEvidence`, combining graph-header candidates, graph-local object kinds, plot presence, `0x80D6` pie objects and the existing typed presentation decoders. Conflicting evidence is reported as unresolved; the header flag alone is not authoritative.
- Existing `extractColumnGraphPresentation` and parts-of-whole routing remain unchanged. A controlled individual-value fixture reports compositional `strip` evidence.
- Matrix result: 187 modern graph members classified as 47 series, 60 strip, 38 bar, 24 box, 4 violin, 10 pie, 2 donut and 1 stacked; one sparse linked graph remains explicitly unknown. Native Prism E3 remains NOT RUN.

## PR6 — verified field lenses

- Status: COMPLETED.
- Existing `Shared.prismCapabilities` remains the single registry. The next change must add only tested semantic read/write lenses and keep unknown or profile-conflicted fields read-only.
- Added `createFieldLens` with explicit native read/write, representability, scope, provenance, mode and writability results. The existing writer now requires a lens for declared graph edits; no new field was made writable.
- Focused lens contract passed. Native Prism E3 remains NOT RUN.

## PR7 — mirror authority and read-only conflicts

- Status: COMPLETED.
- Current evidence supports axis-thickness and existing codec fields only for their validated profiles. The new axis semantic model keeps contradictory scale mirrors and lower-bound differences as read-only diagnostics; no authority is inferred from self-readback.
- No native Prism experiment is available in this environment, so no new field was promoted to writable. This is an explicit evidence boundary, not a certification.

## PR8 — composed writer changes

- Status: COMPLETED.
- Existing `prismWriter` remains the write owner. The shared field-lens check is additive; byte-range checks, source identity checks and candidate reread remain in place.
- `node scripts/test-prism-numeric-saveback.cjs` passed all 21 checks, including eight composed edits, mirrored secondary-Y length, exact source identity, unsupported-data blocking and successive promoted-baseline saves. Native Prism E3 remains NOT RUN.

## PR9 — explicit source cells, subcolumns, flags and units

- Status: COMPLETED.
- Root cause confirmed: the existing binding preserved row indexes and parallel dataset arrays, but did not carry one native descriptor for each projected cell. Modern dataset `cellAttributes` and PZFX per-cell XML attributes were therefore not part of the shared source mapping.
- Implemented the common source-cell contract through `prismSourceModel.createSourceCell` and the existing canonical source-table path. Each mapped cell now carries native transport/table/dataset identity, role, subcolumn/replicate, source row, physical column, flags, unit, provenance and Graphitix view coordinates. Existing row maps and projections remain compatible for the writer.
- Modern archive canonicalization reads dataset replicate attributes without changing value strings. PZFX canonicalization retains XML cell flags, including `EXCLUDED`, and keeps the native table/column order. Unknown units remain null rather than being guessed. Summary/error subcolumns stay represented and read-only in the existing writer boundary.
- Modified files: `js/shared/prismSourceModel.js`, `js/shared/tableImport.js`, `__tests__/dom/tableImport.prism.test.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, this progress file.
- Tests and validation:
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\\__tests__\\dom\\tableImport.prism.test.js` — PASS, 1 suite/174 tests.
  - Focused modern-cell flag and PZFX-cell flag tests — PASS, 2 tests.
  - `node scripts/test-prism-physical-column-mapping.cjs` — PASS, 7 independent mappings.
  - `node scripts/test-prism-import-integration.cjs` — PASS.
  - `npm run test:prism:binary` — PASS, 26 binary contract tests plus import integration.
- Evidence boundary: the tested PZFX flag case is a controlled source-cell attribute added to an existing native fixture. Native Prism E3 remains NOT RUN. No new native writer permission was added; summary/error structural inverse writes and `.dt` regeneration remain unproven.
- Architectural assessment: this was a shared importer/source-model boundary, so the existing canonical mapping was extended instead of adding a second CSV/XML translator. No broader refactor is required before PR10.

## PR10 — read-only analysis DAG and invalidation policy

- Status: COMPLETED.
- Root cause confirmed: analysis discovery returned only a narrow executable subset, while native result files, result views, derived datasets and dependent graphs were not represented in one dependency model. Raw edits could therefore be treated as ordinary table edits without exposing stale native results.
- Implemented opaque analysis records in `prismSourceModel`: analysis class, parameter schema/content, input UUIDs, observed input fingerprint, result files, result-view UUIDs, derived dataset UUIDs and stored-native provenance. The index now records dataset-to-analysis, analysis-to-result and result-to-derived ownership edges, while mixed raw/derived graph inputs remain identity-valid.
- Added deterministic recursive `dependencyImpact` output for raw dataset changes and analysis-parameter changes. It reports potentially stale analyses, invalidated result views/datasets and dependent graph IDs without deleting original native result values.
- Added `.prism` writer preflight blocking for changed source data feeding a stored native analysis. Graph-only style changes remain on the existing certified path. No native analysis recalculation or result writer was added.
- Modified files: `js/shared/prismSourceModel.js`, `js/shared/prismWriter.js`, `__tests__/dom/tableImport.prism.test.js`, `__tests__/unit/prismWriter.test.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, this progress file.
- Tests and validation:
  - Synthetic opaque-analysis lineage and recursive stale-impact test — PASS.
  - Native source-data save-block test — PASS.
  - `node scripts/test-prism-analysis-lineage.cjs` — PASS.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\\__tests__\\dom\\tableImport.prism.test.js` — PASS, 1 suite/175 tests.
  - `npx jest --selectProjects unit-node --runInBand --runTestsByPath .\\__tests__\\unit\\prismWriter.test.js` — PASS after the test expectation was aligned to the structured `missing-series-style-baseline` reason.
- Evidence boundary: native Prism E3 is NOT RUN. The controlled corpus does not certify native recalculation, result regeneration, or PZFX analysis reopen behavior. Client-side statistics are not written into native result files.
- Architectural assessment: this is a shared identity/dependency boundary, not a component-local statistics fix. No broader refactor is required before PR11; native recalculation remains a later evidence-gated capability.

## PR11 — distinguish three save policies clearly

- Status: COMPLETED.
- Root cause confirmed: `prismDocument.isPrismIgnoredLayoutPath` used broad path ignores, so meaningful Graphitix layout, title decoration and label-position changes could disappear from an original Prism save without disclosure.
- Implemented one explicit save-disposition registry in `prismCapabilities`: certified native fields, deliberate Graphitix-local viewport/UI paths, derived transient paths and native-meaningful-unwritable paths are classified separately. `compareSavebackProof`, writer state collection and both Prism/PZFX preflights consume the same classifications.
- Native source saves now expose `exact-native-save`, `blocked-unsupported` or `no-native-change-with-local-differences`. Local-only saves do not promote the Prism baseline or clear Graphitix dirty coverage; the save dialog names the retained local paths and keeps the `.graph` choice available. Meaningful layout, title fill/alignment and label-position edits block native save. `.graph` remains the full-fidelity path.
- Modified files: `js/shared/prismCapabilities.js`, `js/shared/prismDocument.js`, `js/shared/prismWriter.js`, `js/main/prismDocuments.js`, `js/main/saveFormatPrompt.js`, `__tests__/unit/prismWriter.test.js`, `__tests__/dom/saveFormatPrompt.test.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, this progress file.
- Tests and validation:
  - Focused writer disposition, local-only preflight and meaningful-layout blocking tests — PASS, 3/3.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\__tests__\dom\saveFormatPrompt.test.js` — PASS, 7/7.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\__tests__\dom\prismDocuments.test.js` — PASS.
  - Full `prismWriter.test.js` rerun — included in the later 155-test unit gate; PASS.
  - Node syntax checks and focused `git diff --check` — PASS.
- Evidence boundary: no new native writer field was enabled. Native Prism E3 remains NOT RUN. Chromium/native Prism save and reopen were not rerun for this policy-only checkpoint.
- Architectural assessment: the defect was a shared save-policy classification problem, not a component-local layout issue. The explicit registry is the required shared fix; no broader refactor is required before PR12.

## PR12 — discover and support MVGraph only on native evidence

- Status: COMPLETED as a read-only evidence gate; MVGraph implementation is blocked.
- Inventory: the current fixture corpus contains 141 `.prism` archives and 187 `graphs/*/sheet.json` files. It contains 185 `FENGraphSheet` records, two sheets without a class, zero confirmed `MVGraph` records, and no graph sheet missing `data.bin`.
- Decision: no MVGraph adapter, PCFF fallback or guessed heatmap/PCA defaults was added. The existing Heatmap/PCA derived paths remain unchanged.
- Missing evidence: reproducible Prism-authored heatmap, dendrogram, PCA/MV-score and user-authored MVGraph fixtures, each with Prism version/provenance, A/B edit and native-resaved copy.
- Validation: read-only archive inventory command — PASS with the counts above; no native Prism or Electron run was available.
- Documentation: the fixture-acquisition requirement is recorded in `issues.txt`; no production source changed for this checkpoint.
- Architectural assessment: this is an evidence/serializer boundary, not an importer bug. A real MVGraph adapter must wait for native fixtures; PR13 can proceed independently with opaque binary retention.

## PR13 — treat fonts and layout as separate binary contexts

- Status: COMPLETED as a read-only evidence gate; native font/layout editing remains blocked.
- Implemented `prismWriter.inspectNativeContextSignatures`, which inventories graph binaries separately from `misc/used_fonts.bin` and `layouts/<UUID>/data.bin`. Font and layout members report size, first-byte signature and SHA-256 with `parser: opaque-retained`; they are never sent through `prismBinary.parseOuter`.
- Added an intact-member retention regression: a verified native graph edit leaves all font and layout member bytes unchanged.
- Corpus evidence: `misc/used_fonts.bin` occurs in 139 archives and `layouts/<UUID>/data.bin` in two. Native multi-panel layout references still lack two representative A/B fixtures.
- Modified files: `js/shared/prismWriter.js`, `__tests__/unit/prismWriter.test.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, `issues.txt`, this progress file.
- Tests and validation:
  - `npx jest --selectProjects unit-node --runInBand --runTestsByPath .\__tests__\unit\prismWriter.test.js -t "font and layout binaries"` — PASS, 1/1.
  - Read-only corpus signature inventory — PASS; 139 font tables and 2 layout sheets observed.
  - No native Prism or Electron run was available.
- Architectural assessment: fonts/layouts are independent native serializers. Treating them as graph binaries would be a format error; the read-only inventory and opaque retention are the correct boundary until native A/B evidence exists.

## PR14 — one dependency-aware native change plan

- Status: COMPLETED.
- Root cause confirmed: `.prism` and PZFX preflight independently assembled state changes, so owner conflicts, local/native mixtures and analysis invalidation were not represented by one transaction-shaped decision.
- Implemented `prismWriter.buildNativeChangePlan`. Both transports now use the same plain owner/change/conflict/dependency/readback plan; the existing writer still owns all candidate construction and verification. Duplicate graph owners and mixed local/native edits fail closed.
- Added source-fingerprint reuse for immutable modern native identity indexes and ZIP-lifetime reuse for decompressed members. Tab-specific state remains in the plan owner records; no global mutable graph projection was added.
- Modified files: `js/shared/prismWriter.js`, `__tests__/unit/prismWriter.test.js`, `__tests__/unit/graphArchive.prismSources.test.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, this progress file.
- Tests and validation:
  - Focused plan, local-policy, no-change and opaque-context tests — PASS, 6 selected checks.
  - Native identity cache reuse assertion — PASS.
  - `.graph` source/state round-trip assertion — PASS.
  - `node --check js/shared/prismWriter.js` — PASS.
  - Binary, physical-column, analysis-lineage and numeric-saveback scripts — PASS in the prior PR14 gate.
  - Earlier broader archive run retained unrelated payload-lite unsupported-version failures; the stale writer wording expectation was corrected in the focused test contract.
- Evidence boundary: native Prism E3 and Electron were not available. No new native writer permission was added.
- Architectural assessment: this was the shared transaction seam required by the roadmap. PR15 now validates archive reopen and owner isolation against it; no larger refactor is required before that gate.

## PR15 — exact `.graph` reopen contract and performance

- Status: COMPLETED.
- Root cause confirmed: Survival kept the previous tab's `lastStats` when a draw produced descriptive curves without calculated statistics. A same-component `.graph` reopen could therefore copy another tab's statistical result into the active owner's payload.
- Implementation: Survival now clears the canonical result whenever the current summary is not statistically calculated. The existing owner session, payload and render-cache paths remain the source of truth; no delayed redraw or cleanup workaround was added.
- Modified files: `js/components/survival.js`, `docs/development/prism-exchange.md`, `CHANGELOG.md`, `issues.txt`, this progress file. Existing unrelated Survival changes in the dirty worktree were preserved.
- Existing archive paths retain canonical payload/raw data and flags, layouts, component UI state, render-cache signatures, Prism bindings, project notes and hash-verified embedded source assets. The PR14 round-trip assertion covers those fields together after nontrivial edits, including source-index cache identity.
- Tests and validation:
  - `npx jest --runInBand --runTestsByPath .\__tests__\integration\survival.stats.test.js .\__tests__\integration\survival.renderCacheCapture.test.js` — PASS, 2 suites/9 tests.
  - `npx playwright test e2e\cache\render-cache.persistence-contract.spec.js --grep "survival:" --project=chromium --workers=1` — PASS, 3/3 (single reopen, same-type dual reopen, dual recovery).
  - Same suite with `--grep "pie:"` — PASS, 2/2.
  - Focused source-retention reopen — PASS, 1/1; same-type Box isolation — PASS, 1/1.
  - `node --check js/components/survival.js` — PASS.
- Architecture assessment: the defect was a component-level stale-result transition at the session/projection boundary. The session ownership model is sufficient; no larger refactor is required before closing PR15. Native relinking remains unavailable after archive reopen by design; `.graph` editing remains usable.
- Evidence boundary: native Prism E3 and Electron were not available. MVGraph and multi-panel layout fixtures remain separate read-only blockers.

## PR1 — generalize `0x000D` once, with hard bounds

- Status: COMPLETED.
- Objective: decode variable PZFX table-directory records once, preserve unknown repeated-entry bytes, and fail closed on malformed records without title fallback.
- Verified root cause: `tableDirectory` filtered valid records to `record.size === 24`. Observed native records are `36` and `48` bytes for repeated datasets, so valid source directories became empty and graph association returned `source-references-unmapped`.
- Implementation: `tableDirectory` now validates `size >= 12`, `N > 0`, payload-derived entry bounds, safe `12 + 12*N` equality, and existing unique/contiguous dataset indices. It returns read-only repeated-entry bytes and explicit directory status. The reader API exposes the existing directory result for focused contract coverage; no second parser or writer path was added.
- Modified files: `js/shared/prismBinary.js`; `scripts/test-prism-binary-contract.cjs`; `docs/development/prism-exchange.md`; `CHANGELOG.md`; amended existing PZFX association entry in `issues.txt`; this progress file.
- Tests and validation:
  - `npm run test:prism:binary` — PASS; 26 binary contract tests plus import integration PASS.
  - `npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\__tests__\dom\tableImport.prism.test.js` — PASS, 1 suite/162 tests.
  - Independent corpus scan — PASS; 40 PZFX files, 61 graph sections, 61 native source associations matched.
  - `git diff --check` on PR1 files — PASS.
- Decoding evidence: E0. Real 36-byte and 48-byte records resolve; synthetic N=1..4 records pass; zero, mismatch, duplicate, non-contiguous and truncated cases fail closed. Repeated entry semantics remain opaque raw bytes. Native Prism E3: NOT RUN. No writer permissions changed.
- Architectural assessment: this was a shared decoder/identity defect, not a component issue. The shared reader remains the single source of truth; PR2 must unify archive and PZFX identity consumers before any broader association or writer changes.
- Decisions: retain malformed records as invalid diagnostics and never reinterpret them through display names. Do not touch `prismWriter.js` or UI in PR1.
- Remaining work: PR2 exact project identity/lineage index; preserve current unsupported multi-source behavior until that index exists.
- Git reference: no commit created; working-tree changes remain user-owned.

Failed, blocked, and unverified results must remain recorded here rather than being replaced by later summaries.

## Reverification — 2026-11-07

- Current worktree was rechecked against the recorded PR0–PR15 implementation; no production Prism changes were needed.
- PASS: `node .\\scripts\\test-prism-binary-contract.cjs` (26/26), `node .\\scripts\\test-prism-import-integration.cjs`, `node .\\scripts\\test-prism-physical-column-mapping.cjs` (7/7), `node .\\scripts\\test-prism-analysis-lineage.cjs`, and `node .\\scripts\\test-prism-corpus-pairing.cjs` (16/16).
- PASS: targeted DOM Jest (3 suites, 212 tests) and targeted unit Jest (3 suites, 155 tests).
- PASS: `node .\\scripts\\test-prism-numeric-saveback.cjs` (21/21), exact Mann–Whitney contract (native specimens skipped), and corpus-pairing (16/16).
- Test contract updates: `__tests__/unit/prismWriter.test.js` now asserts the current structured `missing-series-style-baseline` rejection. The parity harness now treats absent versus explicit `hidden:false` as the same effective visible state and skips rendered-title assertions for semantically hidden native text.
- PASS: focused parity for `500bp-bin-95CI` and `atac_imefa_irreversible_peaks_436-Hox-genes`, both formats and `.graph` reopen.
- BLOCKED: the wider parity run reaches `C&RwKingFisher_Fig2` and finds a genuine source-profile difference: Prism stores the H3K27me3 X title hidden while the older PZFX pair stores it visible. Existing legacy-PZFX fidelity issue remains the correct owner; no importer default was changed.
- Unrelated Chromium Pie visibility, canvas cache provenance and payload-lite archive-version failures remain open.
- Native Prism E3 and Electron: NOT RUN. No E3 certification or new native write capability is claimed.
- Exact next action: obtain the remaining native Prism/MVGraph/layout evidence, then run the blocked Chromium source-retention cases and archive-version/cache investigations before claiming a fully green release baseline.
