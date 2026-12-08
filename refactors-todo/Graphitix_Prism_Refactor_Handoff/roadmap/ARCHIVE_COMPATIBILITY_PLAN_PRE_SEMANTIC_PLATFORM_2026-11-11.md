**Status update (later 11 Nov validation):** The E3/E4 C-file axis-spine reproduction, Scatter/Line correction and targeted Chromium `.graph` recovery checks are described in the preceding C-file section of the live progress ledger. Native Prism independently accepted and preserved both auxiliary flags 1 and 9 in controlled manual B/C Save As/reopen tests; neither representation was normalized. The older E3/E4/E5 pending statements in this dated research section are historical, not outstanding work for these exact settings. Other bitfield meanings, manual-to-auto writeback and broad E5 release certification remain unverified.

## 2026-11-11 — native A/B/C/D axis evidence: N0/N1 partial implementation

**Source:** November 11 roadmap-updated Graphitix snapshot; four genuine Windows Prism files supplied on 2026-11-11. The four original files remain outside the program tree and are not redistributed. The versioned manifest contains only filenames, SHA-256 digests, format version and public synthetic-axis settings.

**New executable evidence:** `scripts/analyze-prism-axis-fixtures.cjs` reads four pristine files, verifies CRCs, exact source-data bytes and graph/dataset/table IDs, extracts axis numeric fields using the existing `prismBinary` reader, and reports PCFF record-level changes and unrelated archive members. `scripts/test-prism-axis-fixture-analysis.cjs` exercises deliberate synthetic mutations and, with `--input`, checks the four native files through `tableImport.openFile`, the shared axis projection and Scatter's actual import adapter. No duplicate Prism parser, codec or native certification harness was introduced.

**Observed canonical Y-axis states:** A auto 0–20/step 5/tick origin 0; B manual 0–10/step 2/origin 0; C manual 1–21/step 5/origin 5; D auto 0–20/step 5/origin 0. The PCFF summary mode and auxiliary settings-mode transition 0→12→12→0; an auxiliary flags field transitions 0→1→1→0. Other valid Prism fixtures exhibit 0/9/256 settings flags, so their additional meanings remain unproven. The existing numeric codec produces semantically equivalent manual A→B/C candidate fields, bounded to located bytes, **but writes auxiliary flag 9 rather than Prism-authored 1**. This is a verifiable difference, not proof of native incompatibility: no new writer privilege or automatic-reset encoder is authorized until Prism-native save/reopen E5. A and D have equivalent Y semantics despite many changed non-axis PCFF bytes. B also adds a floating-note object that must not be misidentified as an axis field.

**Evidence stage:** native profile/source identity and E1 decoding **PASS**; parser→shared importer→Scatter adapter projection verified offline, but **not** a live durable-tab E2 receipt; E3 SVG geometry, E4 `.graph` close/reopen, E5 native Prism reopen **NOT VERIFIED**. Local Chromium navigation was attempted and blocked (`net::ERR_BLOCKED_BY_ADMINISTRATOR`). Existing tests of other profiles do not certify this candidate. C00/C03/C10 remain the only completed checkpoints; C09 remains in progress; C17/C05 evidence improved but are not complete.

**Follow-up priority:** (1) add actual current-owner field receipts and E3 SVG axis observables for this exact Scatter sample in a normal Chromium environment, including two simultaneous Scatter owners and E4 reopen; (2) compare manual-candidate A→B/C in installed Prism via the existing `certify-prism-native.cjs`/native scripting flow, with Save As/close/reopen and PNG; explicitly vary auxiliary flags 1 vs 9 to learn whether they are equivalent; (3) only after this native certificate, determine a profile-bound writer rule for manual/automatic mode and consider a narrow axis-field lens. Full native manual→auto reset remains blocked.

**Offline commands:** `node scripts/test-prism-axis-fixture-analysis.cjs` (self-contained), `node scripts/test-prism-axis-fixture-analysis.cjs --input C:\\path\\to\\four-fixtures`, `node scripts/analyze-prism-axis-fixtures.cjs --input C:\\path\\to\\four-fixtures --output axis-report.json`. Tests were also run against the exact uploaded files in this audit environment. No user files are copied into the source archive.

**Latest validation (2026-11-11):** 11/11 selected runnable dependency-free Prism Node scripts PASS (including the new axis test); additionally, the four genuine files pass the explicit `--input` run and the repository's native-file privacy guard reports no tracked originals. `scripts/test-prism-analysis-import.cjs` was invoked without its mandatory separate Mann–Whitney fixture path, so this invocation is BLOCKED, not failed. Targeted syntax checks PASS. Chromium navigation attempted locally but returned `net::ERR_BLOCKED_BY_ADMINISTRATOR`; actual SVG E3, session E4, Electron, Jest and installed-Prism E5 were NOT RUN.

---

# Graphitix ↔ GraphPad Prism — import-first compatibility refactor roadmap

**Implementation contract for a coding agent · 7 November 2026**  
**Historical original baseline:** `graphitix-current(20261107-131027).zip`; historical interim baseline: `graphitix-prism-parameter-only-20261109.zip`. **Current verified source ZIP for this amendment:** `graphitix-current(20261111-124828).zip`; consult the active `docs/development/prism-import-compatibility-progress.md` for live checkpoints. Earlier code line numbers and findings are historical, not instructions to reintroduce resolved bugs.
**Primary product objective:** accurately import native Prism tables, graphs **with their saved layout and properties**, and statistical analyses; execute analyses in Graphitix **with exactly the native parameters** where mathematically supported, and verify results.  
**Secondary objective:** preserve, edit and save changes back to `.prism` / `.pzfx`, **only after** import semantics are correct and writeback is independently validated.  
**2026-11-09 strict statistical policy (supersedes all contradictory historical text):** Import **only original source observations and native analysis definitions/parameters**. NEVER import cached Prism statistical results, derived result tables, Spearman result matrices, fitted curves, ROC estimates or confidence intervals into Graphitix runtime, UI, owner state or `.graph` caches. Native result-sheet **identities** may be retained for lineage; the original archive (including its result files) remains **opaque** solely for byte-preserving native round-trip. **Offline tests** may read Prism results as independent expected-value oracles, but cannot pass them into Graphitix's calculation or graph renderer. An unsupported native analysis is recorded as `parameters-retained/unsupported`, not `native-results-only`. Any `.prism` write that would leave stale Prism-derived outputs remains blocked until an independently certified native recalculation/invalidation strategy exists. See C08–C13 and C18.

**This is a roadmap, not a claim of implemented compatibility.** Do not implement speculative unsupported features just to obtain a green test or a high coverage number.

> **Governing rule:** faithfully import original Prism observations, analysis definitions and graph properties; distinguish _original source observations_, _decoded native settings_, _applied Graphitix settings_, and _independently Graphitix-recomputed results_. The existence of a decoded value does not prove its application or numerical equivalence. The absence of a native parameter does not authorize inventing a Graphitix default. Preserve native source data byte-for-byte unless an explicitly verified native writer edits it.

## 2026-11-11 verified execution amendment — **read before checkpoints C00–C19**

**Authority and snapshot.** This amendment supersedes conflicting *execution-order* advice in the historical 7–10 November text without discarding the checkpoint definitions. Audited against **`graphitix-current(20261111-124828).zip`** and the second-pass report. The active roadmap is **this compatibility roadmap** and the live ledger is `docs/development/prism-import-compatibility-progress.md`. The separate semantic PR0–PR15 roadmap is *historical*; 16/16 completed there does **not** certify format breadth or close active compatibility checkpoints. **Compatibility completion remains 3/20: C00, C03, C10; C09 remains IN PROGRESS.** No implementation checkpoint is promoted by this documentation amendment.

### Verified code baseline and evidence, not estimates

- Reuse `scripts/certify-prism-native.cjs` and `scripts/generate-prism-saveback-candidates.cjs` (native Save As/reopen, PNG and semantic readback). Historical native Prism certificates exist for **selected** Line/Box/Scatter/Pie/Survival edits; **none were rerun in the 11 November audit**, and no other field or Prism version inherits certification.
- Reuse `prismBinary.js`, `prismSourceModel.js`, `tableImport.js`, `prismAnalyses.js`, `prismCapabilities.js`, `prismCodec.js` and `prismWriter.js`. Do **not** create a second native runner, binary parser, source index, writer, statistics engine or owner-state store.
- Independent bundled-fixture census: **183 projects** (142 `.prism`, 41 `.pzfx`); **187 declared active graph IDs**; **10 declared active modern analyses** with **4 distinct parameter-content configurations**; **0 actual `MVGraph`** and **0 Prism 11-authored projects**. Raw archive-member counts, structural record counts and duplicate Survival parameter instances must not inflate coverage. The independent structural scan (229 PCFF streams, 250 graph sections, 0 invariant errors) demonstrates **structure**, not rendered fidelity or safe writeability.
- **19/19** focused, dependency-free Node scripts passed in the 11 November second pass; the corpus-pairing script was **blocked by missing `pako`**. Native Prism, installed-dependency Jest, Playwright/Chromium and Electron were **NOT RUN** in that pass. Previously documented successes are historical and must be labelled as such.
- `createFieldLens().representability()` admits invalid explicit objects and field lenses do not actually drive the writer codecs; this is a **contract/evidence gap**, not proof that codec-level guardrails can be bypassed. Resolve *on a certified vertical slice* before scaling atomic field lenses. See root `issues.txt` for the confirmed architectural issue.
- Prism Pie outer-perimeter versus per-slice border and display-label-based style targeting remain distinct known issues; native graph IDs/plot IDs, not captions, must control patch ownership. Do not widen unsafe writes to work around them.

### Revised execution order, with stop/go decisions

| Order / checkpoint | Action on the existing code | Independent acceptance | Status on 2026-11-11 |
|---|---|---|---|
| **N0 (C17 instrumentation; C00/C01/C03 foundations)** | Inventory *declared* source objects and uniquely varied parameters. Extend field receipts from E1→E2→E3→E4, include exact owner and source identity. Reuse `prismFieldFidelity`/C17 recovery evidence. | Deterministic 183/187/10/4 baseline and fixture-profile matrix; a rendered marker/axis, not merely `accepted`, proves E3; two same-component tabs plus `.graph` prove E4. | **NEXT**, C17 not complete |
| **N1 (C05/C17/C18 focused experiment)** | Extend **existing** native harness with reproducible Prism-authored **Y-axis linear range/mode** A/B/C experiments; scriptable axes/titles first, GUI-authored seeds for unsupported scripting settings. Capture native Prism build, original files, normalized deltas, Save As/reopen and images. | Baseline + two explicit numeric ranges + reversed/automatic case; native-authored source and native-readback agree on authoritative field/mode; uncertain mirrors stay read-only. | **NEXT / blocked on native authoring or supplied files** |
| **N2 (C04/C05/C17, narrow C18)** | Trace exactly one Y-axis family: native axis/owner/record → typed value/mode → Box/Line/Scatter effective domain and ticks → two-tab `.graph` recovery → existing codec/write preflight → **native E5**. Make representability/profile checks truthful without a registry-wide rewrite. | Valid/invalid/auto/mirrored negative tests; unchanged ZIP members identical; no extra write permissions; native Save As/reopen checks **only** when Prism available. Stop after slice and measure reuse before scaling lenses. | **NOT STARTED** |
| **Parallel C09** | Finish *existing* Box strict untied two-group Mann–Whitney parameters → ordinary Calculate with current owner HOT data/exclusions → freshly recomputed signed results and accurate tab/reopen invalidation. | Native source UUID/physical-column binding; different observations change output; two Box tabs isolated; no Prism computed result ever imported; browser/Electron where available. | **IN PROGRESS**, not certified |
| **Next C17/C05/C06** | Rank field-level E2–E4 failures in supported Line/Scatter/Box/Pie/Survival, then repair shared projection/render contracts. | Same property consumed, drawn, restored, and reported as verified/unsupported, not unverified `accepted`; normalized geometry before comparing pixel ratios. | **PARTIAL / evidence required** |
| **Fixture-led C07/C13–C16** | Obtain genuine Prism 11 `MVGraph`, multi-panel layout and independent MW/ROC/two-way ANOVA/alternate fit examples before adding serializer or analysis guesses. | First source-preserving E1 discovery, then one actual E2–E4 implementation; versions and active recipe/options labelled. | **BLOCKED ON SUITABLE FIXTURES** |
| **Later C18/C19** | Resolve Pie perimeter/divider and plot-UID native write semantics; only extend writes with family/profile-specific E5 and correct dependent-analysis invalidation. | Conservative failure otherwise; complete browser/Electron/performance gates and owner-safe saved reopening. | **NOT COMPLETE** |

**Scheduling rule.** N0 and N1 may proceed together and can reuse existing tests; independent fixture gathering and C09 can run in parallel. **Do not gate all read improvements behind native Prism access.** Native E5 is required **only** to promote new original-Prism write privileges, not to improve a verified read-only E2–E4 path. Avoid a general lens/writer rewrite until N2 demonstrates return on complexity. Existing C17 **measurement** is allowed now with C00/C01/C03 foundations; final C17 completion still requires evidence across relevant checkpoints. C18's broad permission expansion remains secondary.

### Minimal native fixtures to request now (non-sensitive synthetic observations)

Provide genuine Prism-authored **`.prism`** project copies, ideally from **one XY/Line project with 2–3 datasets** and exactly the **same graph/table IDs** between edits. Each file must be saved independently in Prism, not generated by editing archive JSON or PCFF bytes:

1. `axis-A-auto.prism`: linear Y axis, fully automatic range/ticks; source baseline.
2. `axis-B-manual.prism`: same project, **only** Y range changed to e.g. 0–10 and major tick interval 2.
3. `axis-C-manual-alt.prism`: same baseline project, **only** Y range 1–21 and major tick interval 5 (choose valid settings for actual data).
4. `axis-D-restored-auto.prism`: from B, turn the same Y settings back to automatic, then save; tests effective-versus-remembered options.

**Useful separate next batch**, not required to begin: native one-property graph-title pair, matching `.pzfx` Save As, one duplicated-dataset-label graph (different source identities and styles), one actual Prism 11 multiple-variable graph and a two-panel Layout, and genuine source+parameter recipes for MW/ROC/two-way ANOVA/alternate regression. Include the exact Prism version/OS, which setting changed, and optionally native PNG/SVG exports. Do not include confidential laboratory data. Avoid multiple uncontrolled simultaneous UI edits.

### Operational tests and evidence discipline

- Start with `node scripts/test-prism-binary-contract.cjs`, `node scripts/test-prism-import-integration.cjs`, `node scripts/test-prism-physical-column-mapping.cjs`, `node scripts/test-prism-numeric-saveback.cjs`, `node scripts/test-prism-analysis-execution-gate.cjs`. Run `npm ci` and focused Jest/Playwright from §6 when available. Missing dependencies are **BLOCKED**, not failures or passes.
- The native certificate script requires Windows, licensed Prism (`PRISM_EXE`), its existing manifest protocol, and Playwright Chromium. Do not invoke without reviewing `scripts/certify-prism-native.cjs`/`scripts/generate-prism-saveback-candidates.cjs` and the `.pzc` argument conventions; a local Graphitix self-readback cannot substitute for Prism E5.
- For **every** property claim record original bytes/checksum, declared native owner/axis and profile, controlled changed UI setting, parsed field and mode, E0–E5 evidence, tests, negative/ambiguous counterexamples, and whether writes remain blocked. **Compatibility E3=rendered/recomputed and E5=native-certified.** Historical *semantic PR* roadmap used its own E3=native certification; **never merge these labels**.
- All source observations and native analysis **parameters only** may be projected. Prism statistical **results, fitted curves, ROC estimates and derived result matrices must never enter executable Graphitix state**, including session/archive caches. Original source archive results may be retained as opaque bytes; numeric tests may use them as **offline** oracles.

**First implementation assignment:** implement **N0 + the offline A/B manifest/diff preparation for N1**, with regression tests, no new native write paths. Apply N1 to the four Prism-authored fixture files when available; then undertake N2. The best return on effort is to prove the mechanism on one axis field before generalizing to more properties.

---

## 0. Mandatory reading and execution discipline

Read, before touching production code:

1. Root `AGENTS.md` (particularly ownership, recovery, testing and architecture-document rules), `ARCHITECTURE.md`, and `issues.txt`.
2. `docs/development/prism-exchange.md`, `docs/development/prism-semantic-refactor-progress.md`, `docs/prism-parity-gap.csv`, and `audits/FULL_PRISM_AUDIT_2026-11-01.md`.
3. The independent semantic evidence bundled in `refactors-todo/Graphitix_Prism_Refactor_Handoff/{research,toolkit}/`, including `prism_semantic_rules_v3_2026-11-07.json`. Treat the evidence tiers seriously; do not mistake a correlation or byte mirror for an authoritative writable property.
4. The source files and tests identified below. Search for actual callers before editing functions. Trace changes through owner session, payload, graph renderer, `.graph` archive, and reimport.
5. Any pre-existing audit material present outside the repository may be consulted, but the **newer 13:10 snapshot overrides all previous function/line claims**. If a roadmap assumption differs from the checked-out source, record the discrepancy and use the actual source.

**No sweeping rewrite.** Preserve `prismBinary.js`, `prismCodec.js`, `prismSourceModel.js`, `prismAnalyses.js`, `prismWriter.js`, `prismDocument.js`, the existing transactional source-asset layer and the existing graph/statistics engines. Add a small abstraction only when it replaces demonstrably duplicated logic and has at least two real consumers. Shared normalizations first, component-specific mapping only for genuinely different component semantics. No new competing parser, graph renderer, statistics engine, global state store, or parallel cache.

**No changes to generated desktop artifacts.** Web sources are authoritative; honor Electron's supported import/save bridge. Do not mix unrelated AG Grid paste, React migration, toolbar, theme, or statistical-reporting refactors into this program.

**Progress file is mandatory:** create and update `docs/development/prism-import-compatibility-progress.md` (separate from the completed historical `prism-semantic-refactor-progress.md`). Do not overwrite, rewrite or reclassify the old PR0–PR15 history. Use the accompanying progress-file template. Update before and after every checkpoint, on each meaningful discovery or failed test, and before stopping. Each status must distinguish `NOT STARTED`, `IN PROGRESS`, `PARTIAL`, `BLOCKED`, `COMPLETED`. Record commit/working-tree state, exact changed files, tests and numeric outcomes, blockers, evidence tier, and **one concrete next action**. A subsequent agent must resume from it without repeating finished work.

**Evidence vocabulary for all checkpoints:**

- **E0 — present:** a native file/record/parameter exists in source bytes (or a genuine synthetic negative fixture deliberately documents a missing case).
- **E1 — decoded:** the shared parser extracts a source-identified value with a validated schema/profile and a source location.
- **E2 — applied:** the correct owner tab's durable state contains the native value; the component actually consumes it. A callback returning `true` is NOT proof.
- **E3 — rendered/recomputed:** graph geometry/marks or independent statistical output express the native property/algorithm; native stored results, native images or a second independent oracle corroborate where available.
- **E4 — persisted:** close, save `.graph`, reopen, switch same-type tabs, duplicate tab; effective data, appearance, settings, results and lineage remain correct.
- **E5 — native-certified:** only for native Prism save/readback and vendor export/reopen evidence. Do not claim E5 using Graphitix reimport, self-comparison, or a mocked Prism process.

A native property can be **`decoded-unsupported`**; that is legitimate. It must never be counted as E2/E3 or silently replaced by an approximation. Track `unknown`, `ambiguous`, `automatic`, `explicit`, `inactive-with-retained-value` independently of numeric values.

## 1. Concrete findings from the supplied 13:10 archive

### 1.1 Current code and valid foundations

The snapshot already contains:

| Subsystem | Existing source / function | What must be preserved |
|---|---|---|
| Modern source identity/dependencies | `js/shared/prismSourceModel.js`: `buildModernIndex`, `resolveGraphInputs`, `dependencyImpact`, `createSourceCell`; `buildPzfxIndex` | Dataset UUID ↔ numeric `fenID` ↔ table/sheet/analysis/graph identity; genuine multi-source references; immutable reusable source index |
| PCFF grammar, objects, axes and style | `js/shared/prismBinary.js`: `extractGraphObjectTree`, `extractAxisSemantics`, `extractGraphFamilyEvidence`, series/text/axis extractors | Original binary records and explicit ambiguity/legacy diagnostics; correct axis segment IDs and distinct plotted/segment data extents |
| Prism-to-Graphitix import | `js/shared/tableImport.js`: `canonicalizePrismArchiveTable`, `buildCanonicalPrismImport`, `canonicalPrismSourceTable`, `prismGraphStyle`, `finalizeImport` | Canonical source-cell maps; original-source retention; existing per-component projections; owner-safe import transactions |
| Native analysis lineage | `js/shared/prismSourceModel.js`: `analysesByUid` records with `parameters`, `parameterContent`, `resultViews`, `resultDatasetUids` | Retain source/parameter identities only; never load result values into runtime. Original result bytes remain opaque inside the original archive for source-preserving writes |
| Analysis configuration | `js/shared/prismAnalyses.js`: `discover`, `forTable`, `validateExactBoxInput`; `js/components/box.js`: `attachBoxPrismAnalyses` | Strict supported Mann–Whitney mode and its no-ties guard; non-supported native options must not become defaults |
| Linked derived heatmap | `prismDerivedHeatmap.js`: `discover`; `js/components/heatmap.js` import | Verified Spearman parameters and source identities; calculate correlations independently from original observations, never display the native result matrix |
| Component style application | `applyBoxPrismStyle`, `applyScatterPrismStyle`, `applyLinePrismStyle`, `applySurvivalPrismStyle`, `applyPiePrismStyle`, `applyRocPrismStyle` defined in their component files | Component-specific state semantics; their owner-session checks and active/inactive handling |
| Multi-view orchestration | `js/main/prismDocuments.js`: `runImportBatch`, `bindImportedTab`, source descriptor/asset retention | Each graph sheet receives its own owner; source is retained once; no non-owner asynchronous writes |
| Native save (secondary) | `js/shared/prismCapabilities.js`, `prismCodec.js`, `prismDocument.js`, `prismWriter.js`, `js/main/prismDocuments.js`, `desktop/prismFileWriter.cjs` | Existing transactional/byte-preserving writeback, readback proof, dependency blocking, existing native certification |
| Persistence | `Shared.componentLifecycle`, `Shared.workspaceTabs`, `Main.session`, `Shared.graphArchive`, `Shared.hot` | Exactly owned payload/runtime state, robust `.graph` reopening, no cross-tab leakage |

**Architectural conclusion:** the principal import gap is at the **decoded-native → durable session configuration → actual drawing/statistical-engine** boundary, not in ZIP extraction, and not in the writer. Fix that boundary and expose retained native analyses before adding more binary decoders.

### 1.2 Confirmed problems, with exact code anchors

**A. Cell attributes silently lost for inclusive ranges.** `js/shared/tableImport.js`, inside `canonicalizePrismArchiveTable`, local `flagsFor` around line **3749**: it splits `cellAttributes[].rows` on whitespace/comma/semicolon and then calls `Number(rawRow)`. This discards valid Prism ranges such as `10~11`, dropping `CENSORED`, `EXCLUDED`, `SECTION_TITLE`, and other row flags. Fix at the shared row-range source boundary; do not patch Survival or Box alone. Preserve both inclusive endpoints and the native 0-based row indexing. The existing `prismCanonicalSubcolumn` and `canonicalPrismSourceTable` can then carry correct flags.

**B. Some real table structures are rejected outright.** `prismCanonicalSupportIssue` around **2765** blocks precomputed summaries, contingency, multiple variables, nested data, and XY tables with multiple X subcolumns. That is honest, but these source tables cannot yet be viewed faithfully in Graphitix. Do not reinterpret summaries as replicates or paste contingency into Box to evade the block.

**C. Native statistical definitions are reduced to one niche executable mode.** `js/shared/prismAnalyses.js` at the **original November 7 snapshot** exposed only a small analysis summary; later versions now preserve full parameters and result-sheet *identities*. Its omission of stored result values is intentional under the November 9 policy, not a regression. `forTable` around **57** requires direct source-sheet matching and picks only one supported candidate. `js/components/box.js:19204–19226` maps that one choice into Box. This is the highest-leverage statistical boundary.

**D. Style acceptance is not a field-level fidelity proof.** `tableImport.finalizeImport` around **5153–5225** calls a component style handler and marks all decoded style *groups* accepted if the handler did not reject. That does not establish that every field was mapped to the owner state, consumed by the renderer, or preserved on reopen. The `prismGraphStyle` return object around **1901–2007** contains axes, plotting, text and legend fields; several have no corresponding verified setter in every component.

**E. Native graph and table organization differs from Graphitix component layout.** `canonicalPrismSourceTable` around **3500–3649** creates source-cell projections for selected adapter types, but multi-table graphs are explicitly not projected through a fictitious single table. `prismDocuments.runImportBatch` around **410–450** skips unsupported views and only notifies. These are correct limitations; they need a native project browser and honest partial-graph representation rather than title-based fallbacks.

**F. Dataset ↔ analysis ↔ derived-view handling is preserved but not yet displayed as a native project graph.** `prismSourceModel` collects `resultViews` and `resultDatasetUids`, `prismDerivedHeatmap` covers a strict Spearman case, but full analyses, their result sheets, and multiple graphs from one source are not independently accessible as a coherent Prism project in the workspace.

**G. Current modern-MV and multi-panel evidence is absent or extremely limited.** The historical PR12/PR13 records state there were no confirmed `MVGraph` fixtures in the older corpus, and fonts/layout members are inventoried but opaque. A scan of the new ZIP's bundled `__tests__/fixtures/prism-binary` found **141 modern `.prism` archives, 40 `.pzfx` projects, 184 declared modern source data sheets, 186 declared modern graph sheets, and 9 declared modern analyses** (7 Survival, 1 Nonlinear Regression, 1 Correlation). The graph sheets comprise 184 `FENGraphSheet` and 2 without `@class`. These numbers describe this **clustered test corpus**, not the distribution of Prism features among scientists.

**H. The latest 13:10 code has additional changes since 10:53.** `prismWriter.js` source-index caching now includes parser schema version and serializer profile; `prismSourceModel` records them, and Scatter's Hot owner resolution was amended. Retain and test these; do not use an older copy of either module. The latest `tableImport.js` clipboard change is unrelated to Prism semantics: do not touch its fast-paste path during Prism work.

### 1.3 Verified baseline on this archive (local non-browser checks)

| Command | Observed here | Interpretation |
|---|---|---|
| `node scripts/test-prism-binary-contract.cjs` | **PASS — 26 checks** | Nested binary/axis and negative-structure checks; not rendered fidelity |
| `node scripts/test-prism-analysis-lineage.cjs` | **PASS** | Specific lineage/native heatmap path only |
| `node scripts/test-prism-import-integration.cjs` | **PASS** | Selected graph-linked imports and PZFX cases |
| `node scripts/test-prism-physical-column-mapping.cjs` | **PASS — 7 checks** | Selected native physical-column mappings |
| `node scripts/test-prism-analysis-import.cjs` with **no arguments** | **NOT RUN as a real test** — requires an explicit `density-vs-upregulation-day5.prism` input file | Do not report this as a decoder failure; invoke with a known file of the required class when provided |
| Jest / Chromium / Electron | **NOT RUN** in this extracted environment | Dependencies are not installed; do not claim those lanes pass |
| Native Prism E5 | **NOT RUN** | Requires external Prism executable and controlled output |

Some existing tests are known to fail from `issues.txt`, including mismatched writer error wording and Pie hidden-title expectations; these are existing test-contract issues, not permission to weaken assertions. Run the full baseline in an appropriate installed environment, classify failures by owner/layer, and isolate only those directly blocking this program.

## 2. Target product contract and definition of compatibility

### 2.1 The three user-visible import promises

**Tables.** A Prism source table imported into Graphitix must retain **all native observations and semantic distinctions**: original string/numeric values (including blanks vs zero, long precision and dates), row/column headings, original order, X and Y roles, replicates/subcolumns, error/summary variants, categories, exclusions, censoring, row annotations, calculated/formula provenance when available, and IDs linking the table to graphs and analyses. Rendering a useful flattened graph table is not an excuse to discard the native table.

**Graphs.** A saved Prism graph is a particular *graph sheet*, not an inferred default graph for a table. Import its real graph family/subtype, associated datasets (including analysis-derived and multi-table inputs), page and plot dimensions, axis scale/range/ticks, orientation, styles, symbols, lines, error bars/bands, colors/opacity, labels, text runs, legend, drawings, annotations, and layouts to the extent the source can be decoded. Preserve explicitly disabled settings and their remembered values. If one property is not representable in the current Graphitix component, preserve it in native provenance and report that discrepancy; do not silently discard it or promote a nearby approximation to "exact".

**Analyses.** A Prism analysis is an executable recipe connected to native datasets, not merely a result table or a graph. Import the complete original definition and recorded settings, plus result-view and derived-dataset **identities only**; native result values must remain inside opaque original archive bytes. If the current Graphitix statistics engine supports the **same model, conventions and parameters**, configure it identically, compute, and numerically compare it to Prism's stored results. If not, retain the original settings and show **unsupported / not recomputed** without displaying native result values; a separate user-created Graphitix analysis may still be performed. Never substitute a Graphitix default for an unsupported Prism setting.

**Usability without Prism.** Opening, viewing, editing inside Graphitix and `.graph` save/reopen must work without a Prism installation. Prism is an optional source of **reference fixtures and native writeback certification**, not a runtime dependency of the primary goal.

### 2.2 Per-object fidelity states (do not collapse)

Use one documented **plain data contract** with statuses such as:

- table: `native-retained`, `decoded`, `projected`, `semantic-verified`, `unsupported-view`;
- graph property: `native-retained`, `decoded`, `applied`, `render-verified`, `unsupported-representation`, `ambiguous`;
- analysis: `native-retained`, `parameter-mapped`, `executable`, `numerically-matched`, `recomputation-pending`, `stale`, `unsupported`;
- persistence: `graph-archive-restored`, `native-writeback-eligible`, `native-writeback-blocked`, `native-certified`.

These are illustrative names, not an instruction to create four redundant enums. Prefer a single evidence record with stage, reason and owner IDs, plus a presentation-level summary. `unsupported` and `recomputation-pending` mean the native parameters are retained but no imported statistical answer is displayed. Only Graphitix-computed results may enter runtime or persisted analytical state.

### 2.3 Source ↔ projection ↔ result architecture

```text
Prism source bytes (immutable; provenance, checksum, source locator)
  |-- transport adapters: modern ZIP/JSON/CSV; PZFX XML + PCFF template
  v
Existing prismSourceModel immutable, document-local identity/dependency index
  |-- NativeTable: original storage + per-cell role/flags/units/IDs
  |-- NativeGraph: graph identity + PCFF/MV serializer + native scene/property evidence
  |-- NativeAnalysis: class + COMPLETE parameters + source inputs + result-view IDs (NO native result values)
  |-- NativeLayout: graph panel placements/transforms and external assets, when decoded
  |
  +-- controlled projector -> existing Graphitix component's owner tab/payload/session
  |                        -> actual table, graph, statistical configuration and results
  +-- unsupported/ambiguous info -> precise, user-visible fidelity explanation
  |
  +-- `.graph` archive -> same owner state and original native source on reopen
  |
  +-- [secondary, separately gated] existing native Prism patch/writeback pipeline
```

**Never put editable or per-tab data in the immutable shared source index.** Caches keyed by source SHA-256, parser schema, serializer profile and all source-varying inputs may be reused; current owner session's graph state and analyses remain isolated. A different tab using the same native source gets its own application state, computation state and revision.

### 2.4 A single project should not be silently flattened

Prism files may contain multiple data sheets, graph sheets, analyses, derived results, and multi-panel layouts. Import creates a **project inventory/navigation representation** with stable native UUIDs and sheet relationships. Multiple native graphs over the same table must not be fused into one; a graph with datasets from two tables must not be made to appear sourced from one. Preserve native graph ID/plot IDs independent of display title, which may duplicate.

## 3. Ordered implementation checkpoints

Apply the checkpoints below in order **until the common shared boundary is established**, then parallelize only independently testable families. Each checkpoint needs: a failing regression, a minimum patch, a direct proof of its own contract, owner/tab/reopen tests where relevant, documentation and progress update. Never mark a checkpoint complete solely because unit tests do not throw.

| ID | Checkpoint | Depends on | Primary outcome |
|---|---|---|---|
| C00 | Baseline, status matrix, progress | none | Trustworthy before/after test evidence |
| C01 | Per-native-object fidelity tracer | C00 | Every source property/analysis option classified |
| C02 | Source-cell correctness | C01 | Exact values, flags, roles, excludes, censoring |
| C03 | Project/graph/result navigation and owner identity | C02 | Multiple graphs/results remain distinct |
| C04 | Graph style **application-proof** contract | C01, C03 | Decoded properties tracked through owner state to renderer |
| C05 | Shared geometry/axes/text/legend import | C04 | Correct saved graph geometry, scales, typography, placement |
| C06 | Series/plot-style import across graph components | C04, C05 | Correct native marks, uncertainty, modes, palettes |
| C07 | Derived, multi-source, layout graph composition | C03, C05, C06 | Analysis/overlay graphs retain native inputs and scene |
| C08 | Complete immutable native analysis descriptors | C02, C03 | Every recorded analysis and result accessible |
| C09 | Exact statistical parameter/result equivalence bridge | C08 | Shared safe mapping and offline numerical oracle |
| C10 | Correlation & native derived heatmap | C09 | Native correlation parameters restored; matrix independently recomputed |
| C11 | Survival | C09 | KM, censoring, comparison/Cox modes where truly equivalent |
| C12 | Nonlinear/linear regression | C09 | Exact model and fit settings, coefficients/curves checked |
| C13 | Other supported stats and ROC/ANOVA/t-tests | C09 | Broad common-analysis mapping without invented defaults |
| C14 | Unsupported/advanced table formats | C02, C03 | Faithful generic native-table view, no false projection |
| C15 | Modern MVGraph/Prism 11+ serializer | C03, C05 | GraphSheet JSON-native graphs where fixtures exist |
| C16 | PZFX analysis/settings legacy bridge | C08, C09 | Legacy settings imported from demonstrated binary evidence |
| C17 | Independent fidelity dashboard & focused certification | C01–C16 | Machine-readable support claims, small high-information gallery |
| C18 | Secondary native saveback expansion | C08–C17 | Native writes only for semantic and native-certified changes |
| C19 | Final release, recovery and Electron gates | C17, C18 | No regression, exact reopening, verified support boundaries |

C10–C13 may proceed independently once C09 is stable. C14–C16 are fixture/evidence-dependent and may be `PARTIAL`/`BLOCKED` without blocking C17's honest report. C18 must **never** delay C00–C17. The objective is the **shortest credible path** to high import fidelity; do not postpone a proven common-family improvement to await rare serializer profiles.

### C00 — Reproduce baseline, preserve user work, establish progress tracking

**Inspect:** root `AGENTS.md`, `ARCHITECTURE.md`, `issues.txt`, previous progress file, package scripts, tests and fixtures. No production file changes until this baseline is recorded.

1. Create `docs/development/prism-import-compatibility-progress.md` using the companion template. Document SHA-256 of the new ZIP (or current Git HEAD if handed off as a repository), uncommitted files, current branch and native fixture inventory. Do **not** reset or replace an existing dirty worktree.
2. Confirm the actual architecture maps and entry points. Source assets may be reused across tabs, but editable owner state never may. Check `index.html` script load ordering for any new `Shared` module before adding it.
3. Run the four no-dependency Prism scripts listed above. Distinguish scripts that REQUIRE a positional fixture from default-zero-argument scripts.
4. With `npm ci` or existing dependencies installed, run targeted Jest DOM/unit suites and both Prism workspace Chromium specs; record the actual initial failures, screenshots and failure cause. Use baseline triage only where a defect blocks later evidence, not to perform miscellaneous cleanup.
5. Snapshot the current import-derived object inventory with a machine-readable report and explicit scope/denominator. Keep fixture-generated outputs out of the source tree/commits except approved, sanitized fixtures and small golden expectations.

**Gate:** reproducible command set and honest PASS/FAIL/NOT RUN table. Existing failures are recorded with owners and cannot silently become post-refactor passes by weakening assertions.

### C01 — Instrument a **field-level**, not graph-level, import-fidelity proof

**Root cause:** `tableImport.finalizeImport` marks all decoded style groups accepted based on a handler receipt; this is insufficient. Existing audit scripts mostly prove parsing, association and selected snapshots rather than full semantic application.

**First inspect:** `tableImport.js` `summarizePrismStyle`, `prismStyleGroups`, `prismGraphStyle`, `finalizeImport`; `prismBinary.js` extractors and `coverage` metadata; six component `apply*PrismStyle` functions; `scripts/audit-prism-import-corpus.cjs`, `scripts/audit-prism-analysis-definitions.cjs`; `test-support` scenario mapping.

1. Extend the **existing audit scripts** with a deterministic, source-hash-keyed `native-object-inventory.jsonl`, `native-field-fidelity.csv`, and `native-analysis-fidelity.csv`. Do not build another runtime database or global registry.
2. Record each property as `{sourceHash, transport, serializerProfile, nativeGraphId, nativeObjectId?, plotObjectId?, datasetUid?, nativePath, rawValue/provenance, decodedValue, targetOwnerTabId?, GraphitixConfigPath?, appliedValue?, rendererEvidence?, status, reason}`. A compact redacted/hash-only representation is fine for large user data. Avoid copying unpublished datasets into reports.
3. Use **field-level** receipts: a component adapter must identify which source field IDs it consumed, which exact owner-state paths were assigned, and which are unrepresentable. Audit actual state *after* commit and after drawing; do not count callback success as application.
4. For analyses, record one row per native option path, result path, and input binding. `missing/automatic`, `explicit`, `unknown` and `unsupported` must remain distinct. The registry may be generated offline from JSON `$id`/path inventories; do **not** turn 1,364 observed paths into 1,364 handwritten cases.
5. Add a deterministic source profile denominator: count only fields present in real source files, with separate counts for known decoded fields, writable fields, graph appearance and results. Do not count repeated fixtures as independent coverage. Group by *field family* and unique native profile/fixture, not merely total raw record instances.
6. Add negative fixtures: handler "accepts" but ignores a decoded property; owner tab switches between schedule and draw; property changes in inactive owner; unknown native field; contradictory axis mirrors. Each should produce an explicit non-green status.

**Gate:** for every fixture imported by the harness, the report can answer _what was recorded, what was decoded, what Graphitix actually applied, what was rendered/computed, and what remains unsupported_. No unexplained `accepted-all` in the report. Preserve actual importer API behavior for ordinary tabular clipboard text and files.

### C02 — Repair and exhaustively verify native **source-cell semantics**

**Root cause:** `tableImport.js` `canonicalizePrismArchiveTable.flagsFor` uses `Number()` on row range tokens.

**Change in shared source parser only:**

1. Implement one narrowly scoped parser for Prism's **0-based inclusive** row selectors (e.g., `"34"`, `"10~11"`, combinations separated by documented delimiters). Validate boundaries, `start <= end`, safe integers, row count and a reasonable expansion limit. Do not explode an attacker-supplied huge interval; reject/flag invalid spans instead of silently ignoring them. Do not interpret arbitrary strings as numeric rows.
2. Use it in the shared `flagsFor` for all metadata; verify `EXCLUDED`, `CENSORED`, `SECTION_TITLE`, `OUTLIER`, `ERRONEOUS_VALUE`, `BAD_VALUE` without conflating their effects. Keep flags as source metadata, not rewritten values. Tests must include multiple disjoint ranges, duplicates, reversed/overflow ranges, zero index, last row, multiple replicates and different flags on the same cell.
3. Audit `canonicalPrismSourceMap`, `canonicalPrismSourceTable`, `prismCanonicalSubcolumn`, `prismCanonicalExcluded`, and all table adapters. Test **physical** source indices, repeated view cells, source X/subcolumns, blank vs missing vs zero, date/advanced-X formatting, long numeric string precision, row/column headings, odd replicate counts and ragged PZFX subcolumns. Independent X-error subcolumns remain unsupported until a real typed mapping exists.
4. Verify statistical inclusion: EXCLUDED observations remain visible but do not silently enter Graphitix analyses; CENSORED is interpreted through Survival event status only after establishing Prism's native event encoding, not by treating an arbitrary flagged value as a normal event; SECTION_TITLE is structural and not data. No downstream component-specific cleanup is allowed as a substitute.
5. Compare the native source archive's cells/flags against the resulting **owning** Graphitix canonical data and source-cell map, per observation. A graph projection may reorder or duplicate observations, but every such relation must cite the original native identity; it must not mutate the underlying source series.
6. Run current 7 physical-column tests plus new range and mixed semantic cases. Ensure source-data save does not inadvertently mutate non-target flags; native writer capabilities remain unchanged.

**Gate:** zero unaccounted semantic cell losses for accepted, supported imports; unsupported structures report the exact reason and remain retained. Same source loaded into Box, Scatter or Survival must produce the same source-cell metadata; model-specific analysis inclusion is a separate, explicit projection.

### C03 — One project inventory, exact graph/result identity and safe tab ownership

**Inspect:** `prismSourceModel.js` modern/PZFX index and provenance, `tableImport.js` `prismImportViews` construction, `prismDocuments.js` `runImportBatch`, `bindImportedTab`, `.graph` source asset/canonical journal paths, and `workspaceTabs` lifecycle.

1. Expose an immutable native project inventory (source sheets, derived result sheets, analyses, graphs, layouts) from the existing index with **stable native IDs and ordered graph input IDs**. Do not create a second identity map using titles/positions. Make `source document`, `graph sheet` and `Graphitix owner tab` separate concepts.
2. Preserve every native graph sheet as a separate selectable view, even when multiple graphs share the same source table or title. Preserve source-only tables and unprojectable graphs in the inventory instead of omitting them silently.
3. Keep graph-derived datasets distinct from original observations; expose native result views and reference their producing analysis. When a graph uses two native tables, use the existing `multi-source` identity resolution and show an honest unsupported projection or a correct existing multi-source graph configuration. **Never choose one source table arbitrarily**.
4. `runImportBatch` currently skips a view if it cannot resolve a Graphitix component. Modify only the project inventory/visibility flow to report it explicitly and permit inspecting the underlying native data/graph metadata. Do not create a malformed tab or pretend the graph was imported faithfully.
5. Import batching, owner generation, `onOwnerInactive` and async completion must remain owner-safe across fast tab changes, closing a tab while importing, opening two copies of one Prism file, switching two same-type components, and recovery during import.
6. Prove that retained original bytes are reused safely without embedding one huge clone in every tab and without editable state being shared across tabs. Ensure hash/parser-profile keyed immutable caches never cache application state or draw results for another owner.

**Gate:** all project objects have stable IDs and visible status, no duplicate graph collapse, no graph-from-wrong-table, no tab-owner leakage, same result after `.graph` reopen.

### C04 — Replace group-level style acceptance with verified **applied-property** tracking

**Inspect:** six component `apply*PrismStyle` functions; `tableImport.finalizeImport`; canonical component config writes and `Shared.componentLifecycle.persistOwnedUserState`.

1. Define **one small shared import receipt shape**, returned by existing handlers, e.g. `{ ownerTabId, applied: [{sourcePath, targetPath, value, evidence}], unsupported: [{sourcePath, reason}], payloadPatch? }`. Exact shape should match existing `onOwnerInactive` and persist contracts; do not introduce a second, parallel `applyConfig` subsystem. During transition, legacy boolean receipts are marked `legacy-unverified`, not E2.
2. Make component implementations update their own canonical owner session through existing state/apply APIs and include only *real* consumed fields. Read back target state and compare with required normalization (e.g. native points → CSS pixels) **before** reporting E2. Distinguish data errors, layout limits and renderer unsupported from parser failure.
3. Keep full native graph style/provenance (including not-yet-applied fields) in the retained descriptor. A component should not erase a field simply because it cannot draw it.
4. Shared groups (axes, text, series, legend) should use shared import helper logic **only where component contracts agree**. Differences in Box categorical axes, Survival percentage Y axes, Pie parts-of-whole geometry, ROC reference lines and Scatter/Line XY semantics must be explicit adapters, not a global coercion.
5. Add tests proving fields applied to the right tab, immutable native source remains unchanged, config/visual state is consistent, and after `.graph` reopen the same exact applied values survive without re-triggering the native importer.

**Gate:** no group is declared "fully applied" merely because its handler returned a truthy value. A report of 35 decoded fields, 25 applied fields, 8 unsupported and 2 ambiguous must be possible for one graph.

### C05 — Recover and apply shared PCFF graph geometry, scales, text and legends

**Read first:** `prismBinary.extractGraphObjectTree`, `extractAxisSemantics`, `extractAxisScales`, `extractAxisGeometry`, `extractAxes`, `extractTexts`, `extractSeriesLegendLabels`, `prismGraphStyle`; respective component axes and frame-layout state; existing native binary evidence.

1. Use the **ID-driven axis graph** already decoded (axis summary IDs to `0x8025` segments to displayed kind-8 objects). No position = visible-axis assumption. Distinguish x, primary y, secondary y, reserve segments, drawn vs data bounds and plotted vs categorical coordinates.
2. Model manual vs auto limits, log base and log-domain conversion, tick-start/interval, tick length, number format, direction, mirrored/contradictory scale records and inactive axis settings. Use proven source-profile rules; never infer a manual limit from a cached data extent. For contradictory mirrors, report ambiguity and preserve original values.
3. Map real graph/plot/page geometry into **existing Graphitix sizing and frame-solvers**. Account for zoom/UI vs native units. Unknown-native-integer coordinates in `0x8020` must not be used as CSS pixels until a cross-reference establishes their transform/unit. Keep distinct the native page, graph extent, axes frames, and Graphitix SVG box/layout.
4. Preserve title, x/y axis text, visibility, styles, text runs, font size/bold/italic/color/alignment, legend data IDs, legend direction and explicit positions. Do not infer all text size from a data-table font setting. For rich runs or arbitrary placement not representable by the current renderer, preserve the complete record and show `not rendered` rather than flattening away content.
5. Reference lines, gridlines, free annotations and legends are graph objects, not source table fields. Avoid overlaying them into data table values or mixing annotation offsets with graph dimensions.
6. Use common property families and at least one representative graph **for each behavior**, not one code path per Prism graph family. Test auto/manual x/y, log, secondary y, orientation, hidden title, independent grids, style of axes, legend and mixed-format text; include existing older PZFX profiles and expected read-only cases.

**Gate:** E2 state and E3 rendering proof for every newly supported common axis/text/geometry property, with a recorded compatibility status for the rest. Visual comparisons must pin export DPI, fonts, aspect ratio and chart viewport; inspect geometry/ticks/marks separately from non-deterministic text antialiasing.

### C06 — Reconstruct native series/plot display across components

**Read:** `prismBinary.extractSeriesStyles`, `extractSeriesPlotModes`, `extractSeriesConnections`, `extractColumnGraphPresentation`, `extractColumnGraphType`, `extractPieSlices`, `prismGraphStyle`, `datasetPresentation.js`, Box indexed-style model; existing six component style adapters.

1. Preserve original *plot object* IDs distinct from *dataset* IDs. Align native style to plot identity and native dataset identity, never by title alone; duplicate labels and result-derived series are allowed.
2. Decode/apply explicit marker shape/size/fill/outline/opacity, line visibility/width/dash/color/alpha/connection mode, error-bar form/direction/width, mean/SD/SEM/CI/range, point visibility, box/violin/bar subtypes, whisker and quartile conventions, Pie/Donut slice and border presentation, Survival censor marks and ROC reference lines.
3. Distinguish values stored on plots vs global graph settings, and latent disabled values vs absent. Avoid resynthesizing an author's plot type from the table layout if Prism recorded the type explicitly.
4. Compare native-scene evidence against owner state and rendered shape/mark properties. Include combinations (log+errors, transparency+outline, grouped+overlaid individuals, connected replicates, two Y axes, multiple series titles). Do not count one passing individual property as certification of its interactions.
5. Prefer already supported Graphitix config/state. Only add a new graph option if a native property cannot be represented, the product would genuinely use it, and sibling components are considered first. Record any requested larger refactor in `issues.txt` and stop that sub-feature rather than building ad hoc duplicate controls.

**Gate:** all supported native series produce correct number/type/order of rendered marks, matching source-derived style settings; unknown/native-only styles are visible in status. No fake native plot IDs or guessed data associations.

### C07 — Combined raw + derived graphs, multi-source plots and multi-panel layouts

1. Reuse `prismSourceModel` graph input references and result-view ownership. A nonlinear regression chart may combine raw observations with an analysis-derived fitted line; both inputs must remain linked to their true datasets. Do not mark the fitted curve "raw data" or regenerate it silently with Graphitix defaults.
2. When a native graph references an analysis-generated dataset, retain its graph/plot/result-sheet IDs and native styles, but **do not import any saved result dataset values**. Calculate the derived curve/band/table using Graphitix's existing statistical engine with exact imported parameters and original source inputs; otherwise show the graph as partially/unsupported, never a stored-native plot.
3. For genuine multi-source graphs, add a source aggregation/series-adaptation step only if an existing component can represent the combined series. Otherwise preserve the entire graph descriptor and explain why faithful rendering is blocked. Do not create a second source table or duplicate observations simply to populate one chart.
4. Layout sheet binaries (`layouts/<uuid>/data.bin`) and used-font binaries are **not** ordinary graph objects. Before implementing multi-panel layout import, acquire two independent Prism-authored layout fixtures with duplicated/linked graphs, differing panel sizes, rotation/cropping, text and linking. Derive graph references/transforms and render using existing Graphitix figure/panel mechanisms if any; if a missing multi-panel compositor is an architectural feature gap, stop and report a separate planned component, without a browser-only DOM hack.
5. Ensure graph switching, source updates, recomputed analyses and cache invalidation propagate **only to dependent owned views**; no global "all charts stale" or cross-tab edit leak.

**Gate:** one verified raw+fit combination and one same-table multi-graph project maintain source identity and appearance across tab switching and `.graph` reopen. Native multi-panel support cannot be called complete without representative layout fixtures and independent visual proof.

### C08 — Preserve **every** native analysis definition and result-sheet identity (never result values)

**Root cause:** the full native analysis state already exists in `prismSourceModel.analysesByUid` but `prismAnalyses.discover()` discards most of it on the component-facing path.

**Do not invent a new JSON parser.** Extend `prismAnalyses.discover/forTable` by **projecting** the existing indexed records and retaining source file locators.

1. Preserve only the analysis UID/class/title; original analysis `sheet.json`; parameter `$id` and complete native parameter JSON (including explicit/implicit/default modes); source sheet/dataset UUIDs in declared order; selection, exclusions and transforms; and result-view / derived-sheet **IDs only** for graph/analysis lineage. **Do not load, decode into runtime objects, display, or persist original Prism `results.json`, derived result tables/CSVs, cached statistics or fit curves.** Preserve the untouched archive bytes opaquely through the existing source-asset layer solely for byte-for-byte round-tripping, not as an accessible runtime result. Use a small serializable owner projection rather than deep copies per tab; `.graph` reopen must reconstruct parameters/identities without reloading native results.
2. Discover and expose **all** analyses linked to a source dataset/sheet, including multiple analyses of the same input, nested analysis chains and analyses created from result datasets. A multi-input analysis is valid native metadata even when no corresponding Graphitix algorithm exists. `forTable` should not drop a definition because its inputs are not all in the selected view.
3. Never read native result JSON/CSV into production analysis descriptors or graph presentation. Store only source inputs, complete native parameters and result-sheet **identifiers**. The native-analysis details view shows parameters and unsupported conditions, never native numerical answers.
4. Attach descriptor/provenance to correct owner tab and durable `.graph` payload; preserve selection, native parameter definitions and Graphitix-computed execution status across same-type tabs and reopen. Do not attach all analyses to the currently visible Box global simply because one Box tab has been active.
5. Import status values: `unsupported`, `needs-parameter-mapping`, `parameter-mapped`, `executable`, `numerically-matched`, `invalidated`, `unknown-native`. Analyses with unsupported options remain inspectable as parameter definitions only; no imported results are displayed.
6. For PZFX, do **not** imply "no analyses" when XML omits them; its `<Template>` can contain analysis definitions. Use `native-analysis-settings-not-yet-decoded` until a verified binary source supports them.

**Gate:** all nine **declared modern analyses in current fixtures** can be inspected with complete native **analysis parameter** fields and source/result-sheet identity links, **without any original statistical value** in runtime/UI/`.graph` state. Every supported importer tab reopens with identical parameter selection and provenance. Counts may increase with additional fixtures and must not be hard-coded.

### C09 — Exact statistical translation and an **offline Prism-results oracle**

**Principle:** two separate questions: (1) can Graphitix represent every native parameter for a defined analysis family? (2) does its algorithm reproduce the saved Prism result? Both must pass before status `numerically-matched`.

1. Inspect `js/shared/stats.js`, `regression.js`, `boxStatsModel.js` and the target component's current calculation/state functions **before** creating adapters. Use `docs/prism-parity-gap.csv` as a discovery aid only; a "Done" there does not prove identical native analysis settings.
2. Extend `prismAnalyses.js` or add **one small shared adapter registry** if justified by at least two real family consumers. Each adapter has a native schema/family discriminator, validated option decoding, input/row-selection binding, explicit engine compatibility predicate, normalization to component canonical settings, derived result mapping, and a numerical comparison contract.
3. Match **all active options**, not a convenient subset: pairedness, factor levels, missing-data rule, tie/exact/asymptotic mode, one/two-sided, weighting, transformations, alternative hypotheses, CI method/level, multiplicity correction, model equation and parameter constraints, convergence/stopping rules, random seed/stochasticity when present, and default vs automatic behavior. Missing settings are unknown until the source semantics establish their default; do not invent one.
4. Read native `results.json` and derived result tables **only in standalone test utilities** as offline expected-value oracles, never inside the application, a browser-side comparison API or an imported graph. Compare named scalar/vector outputs by typed path, not a loose text dump: estimates, n, df, test statistic, CI bounds, p/p-adjusted, coefficients, residuals, matrix order, fitted curves, etc. Preserve exceptional values/errors/status. Report absolute and relative error; choose tight justified tolerances for deterministic analytic quantities, algorithm-specific justified tolerances for optimization, and exact identity for discrete counts/labels.
5. Distinguish expected legitimate differences: rounded display vs stored numeric precision, Prism's method for ties/percentiles, confidence limits, degrees-of-freedom estimates, optimization local minima, Monte Carlo randomness and underflow. Do not "fix" a mismatch by copying Prism results into a Graphitix result marked "recomputed".
6. Never execute a heavy fit during import before correct owner tab/data/config readiness. Run lazily or schedule an owner-scoped job with cancellation/generation tokens; cache output by owner+data hash+full parameter/model signature; invalidate only dependencies. Import UI stays responsive.
7. Build `scripts/audit-prism-analysis-equivalence.cjs` (or extend the already existing analysis audit if feasible), a pure offline runner that enumerates each supported native fixture, applies the mapping to the existing Graphitix engine, and compares against stored native results. Output failures with exact native option keys, Graphitix setting names and result paths. Use external numerical libraries only for independent research or optional oracle verification, not as hidden new runtime engines.
8. Unsupported semantics must be visible in the native-analysis details view. Graphitix users may choose a *different* supported test, but it must be labeled a new Graphitix analysis rather than "Prism reproduced".

**2026-11-09 execution eligibility correction (partial implementation; source-independent bridge must NOT report a completed execution):** `prismAnalyses.parameterOnlyDefinition()` must re-check the actual native schema, active options and source dataset UUID binding when restoring old `.graph` definitions. A persisted `status`, `engine` or `settings.exactRecompute` flag is never proof of executability. **Mapped native settings carried by a legacy `.graph` session must also be rederived or revalidated against the original Prism parameters/source binding before reaching a statistical engine**; a non-executable status alone does not prevent a component from reading stale mapped options. In addition, *valid native parameters alone do not prove that a computation ran*: source-cell values/exclusions, ties, algorithm limits, current owner session and cache signatures must be validated by the owning Graphitix component before a runtime result is marked computed. The narrow source-bound Mann–Whitney validator is shared by discovery and restore. Regression/Survival/ROC require their own owner-scoped exact-execution adapters before a computed status is allowed.

**Gate:** the adapter refuses unknown parameter combinations, every executable fixture passes parameter-equivalence tests, and numerical match is reported honestly per result field, with exact source/owner identity and `.graph` reopen parity.

### C10 — Correlation and linked Spearman heatmaps (fast, high leverage)

**Existing evidence:** `prismDerivedHeatmap.discover` already validates a strict Spearman matrix against native parameters and result-view dataset identities; **do not replace that working path**.

1. Use the native `CORRELATION` parameters/options to map supported Pearson/Spearman/Kendall modes, pairwise/listwise missingness, two-/one-sided p, CI method, multiple comparisons, and result-matrix row/column order **only where Graphitix already supports the same choices**. Unknown options block exact execution; native result display is prohibited.
2. Keep source observations independent from analysis results. Retain existing native result-graph identity and presentation metadata, but build the matrix exclusively from Graphitix's independently calculated correlation using imported source observations and exact validated parameters. If no supported computation exists, show no native matrix.
3. Ensure row/column identities use dataset UUIDs; identical labels and reordered columns do not alias. Compare every matrix cell, n, p and CI with stored `spearmanTestModel` (or appropriate native model). Do not assume the heatmap visualization was generated using Graphitix's default palette/clustering; graph style belongs to the graph sheet.
4. Heavy correlation matrices should be cached owner-scoped and restored without recomputation on tab activation/reopen; deliberate input edits invalidate results.

**Gate:** at least the native Spearman fixture has exact raw source/result correspondence and graph-state proof; unsupported correlation options remain visible and unchanged.

### C11 — Survival: exact time/event semantics before computing

1. Correct all `CENSORED`/`EXCLUDED` flag handling (C02) and verify Prism Survival's time, event and entry-time source layout with native fixtures. Do not equate a blank, 0, censored, event and excluded observation.
2. Preserve the exact native analysis options for Kaplan–Meier, censoring ticks, confidence method (Greenwood/log-log or other), comparison tests, stratification, hazard ratio/Cox model, ties/entry-time and censor conventions. Map only combinations supported by `js/components/survival.js` and its shared stats.
3. Recompute where supported; compare step coordinates, risk sets, censor counts, median survival, confidence limits, log-rank statistic/p, Cox coefficients/HR and CI, each with source-specific tolerances. A stored Survival graph is not automatically an executable equivalent to a Prism Survival analysis; keep both separate when not equivalent.
4. Protect Survival's `lastStats` and owner-scoped cached output on tab switch and `.graph` reopen. Honor the latest source's `lastStats = null` rule when no statistics have been computed; do not resurrect stale analysis results from prior owners.

**Gate:** one native Survival analysis has its parameter set mapped and numerically checked for all supported outputs. Missing native options lead to `unsupported / not recomputed`, not a default log-rank analysis or imported result.

### C12 — Nonlinear and linear regression, including native fitted-curve graphs

1. Read `parameters.json` in the application; allow **only an offline test oracle** to read `results.json` for the `NONLINEAR_REGRESSION` fixture; inspect `js/shared/regression.js` and Scatter/Line current regression controls. Identify native equation, parameter names, initial guesses, bounds, weighting, robust mode, transformations, CI method, convergence, constraints, error model and generated-curve domain/sampling **by actual schema paths**. Do not introduce fields merely because Prism's UI has them.
2. Map only models and options supported by the existing Graphitix regression code. Carefully distinguish Prism profile-likelihood/asymmetric CI, covariance/symmetric CI, bootstrap, etc.; unsupported CI method blocks an "exact reproduction" claim even if central coefficients look close. Prefer adding a proven option to the shared regression engine only if it is broadly useful and supported by evidence.
3. Compare independently Graphitix-computed fit values against Prism results **offline in test-only oracles**: fitted parameters, SE/CI, residuals, goodness-of-fit, parameter significance where applicable, curves and confidence bands at native X values. Record optimization-specific tolerances and initial conditions; do not silently refit using Graphitix default starts/weights.
4. Retain fitted-line result-table and graph **identities/styles only**. Do not materialize saved native curve points/overlays; generated lines must come from the existing Graphitix fit using validated native parameters, or remain explicitly unavailable.
5. For a multi-source plot combining raw and fit datasets, preserve both true source references and plot IDs through editing, tab isolation and `.graph` reopening.

**Gate:** supported native curve/result views render **only** from independently Graphitix-recomputed outputs; unsupported views are identified but not populated with cached Prism values. Exact claims require validated model/options, source bindings, and numerical comparisons.

### C13 — Common hypothesis tests, ANOVA and ROC: prioritize by real evidence

1. Inspect actual native analysis class/schema coverage in the corpus; expand fixtures with compact high-information examples of t/Welch/paired, Mann–Whitney/Wilcoxon, one-/two-way/repeated ANOVA, post-hoc/multiplicity, ROC when missing. Use only existing Box/ROC/Scatter/Line statistical engines where their model and exact options agree.
2. Build narrow mappings for the **intersection** of native schemas and Graphitix options; keep exact tie policies, tail and effect-direction semantics, paired/missing rows, heteroscedasticity, sphericity and epsilon corrections, post-hoc comparison families, familywise/FDR adjustment, CI level and reference groups. An ANOVA without its Prism multiple-comparisons settings is not a faithfully imported analysis.
3. Preserve the existing strict Mann–Whitney no-ties / bounded exact mode unless a correctly implemented and validated ties handling or asymptotic mode is demonstrated. Do not broaden it by removing safety conditions.
4. For ROC, confirm score orientation, positive-class label, criterion direction, threshold handling, ties, DeLong vs bootstrap CI, and multiseries pairing. A ROC graph is not necessarily a native ROC analysis definition; distinguish graph data from analytical settings.
5. Add single-family tests with one option changed at a time, plus combined-options tests for important scientific semantics. `docs/prism-parity-gap.csv` can help choose high-impact families; its "Done" entries are not authority that the Prism importer maps them correctly.

**Gate:** per-family evidence matrix states which exact native option sets are executable and numerically matched; every unsupported combination retains full native **parameters** and source/derived identities, without importing stored results.

### C14 — Read unsupported modern tables **faithfully**, without abusing graph components

**Inspect:** `prismCanonicalSupportIssue` and workspace registry and reusable AG Grid infrastructure. Current explicit gaps include summary data, contingency, nested, multiple variables and multiple X subcolumns.

1. First implement lossless native canonical *read-only* representation for these table classes, including original type, physical columns, categorical level types/orders, replicate/error semantics, computed/formula provenance, flags and source dataset IDs. Do not assign them to Box, Pie or Heatmap merely because the numbers can fit a grid.
2. Determine whether the existing workspace already has an appropriate generic data-table/inspector surface. If not, stop and report the **minimal new native table viewer** as a genuine architectural feature need (one reusable viewer, not one component per table class). The viewer can use existing AG Grid mechanics and shared owner-state contracts, but must not silently write data back to unsupported native formats.
3. For summary formats, explicitly distinguish `mean`, error measure, sample size and display transformations; never treat SD/SEM/CI columns as raw replicates. For multiple variables, retain categorical types/order and calculated-variable formulas, including version-specific Prism 11 features when fixtures exist. For contingency/nested, preserve dimensions and hierarchies.
4. A source-only import can still support a correct Graphitix analysis if a documented, validated adapter exists; otherwise analysis stays unsupported with parameters retained and no computed result. UI should distinguish source inspection from a "fully imported graph".
5. Test no data loss, source-column/row identity, filters/exclusions, owner isolation and `.graph` reopen. Any editability introduced must use a canonical owner-state projection and explicit dependency invalidation.

**Gate:** no supported Prism table is **silently** dropped from a project; supported forms are fully editable, unsupported native forms can at least be inspected without false semantic reshaping.

### C15 — Modern Prism `MVGraph` and evolving Prism 11+ serializer

**Evidence gate:** no confirmed `MVGraph` instance in bundled 141 modern archives; external independent investigation reports an `MVGraph` JSON-centered serializer distinct from classic `FENGraphSheet`/PCFF. GraphPad Prism **11.1 (19 Aug 2026)** added MV categorical-variable ordering and bar/box/violin graph types, so assume serializer/profile coverage may vary with Prism version. **No guessed universal adapter.**

1. Acquire **at least one genuine** Prism-authored modern MV `.prism` per significantly different representation (user-authored heatmap/dendrogram, analysis-derived heatmap, PCA scores, bubble/size-color, graph with categorical level ordering and one Prism bar/box/violin if possible). Keep originals, sanitized copies, provenance and small controlled variations.
2. Inspect `graphs/<uuid>/sheet.json` `@class` and nested JSON semantic model; verify whether graph `data.bin` is absent, optional or non-PCFF. Dispatch by actual structure and verified signature, not just extension or the presence of `graphs/`.
3. Reuse the existing immutable source index and owner projection, adding a **schema-driven adapter** that feeds existing Graphitix Heatmap/PCA/Scatter/Box components where their semantics match. Preserve category sorting/order independently of data table sorting. Preserve settings and any unsupported visual objects explicitly.
4. Where a genuine new rendering facility is needed (e.g., composite MV symbols, linked dendrogram + heatmap), create only an evidence-backed shared mechanism after comparing sibling components. No duplicated MV graphing engine.
5. Test `sheet.json` property → Graphitix owned state → rendered figure against native Prism export, including two independent settings varied, tab isolation, `.graph` reopening and version-profile differences.

**Gate:** imported MVGraph coverage reflects the actual fixture classes supported. If none are supplied, leave `BLOCKED — evidence missing`; do not fabricate an adapter or claim MVGraph support.

### C16 — PZFX legacy analysis/settings decoding: use cross-transport **paired equivalence**

**Fastest research method:** convert a carefully chosen set of **disposable**, Prism-authored `.pzfx` projects to modern `.prism` with Prism's native Save As. Align native data/analysis/graph identities and parameter choices, then compare old PCFF/template records with modern structured analysis JSON and common graph binary. These conversions are **research fixtures**, not a runtime dependency on Prism for every Graphitix user.

1. Start with representative high-information pairs: basic t-test, two-way ANOVA/multiple comparisons, Survival, nonlinear regression, ROC, and an annotated graph. For each choose two distinct options whose meaning is obvious and a third value when it discriminates competing encodings. Use the smallest number of pairs that isolates the parser rule.
2. Official Prism 5–8 XDR/XSD schemas describe **XML table portions**, not every analysis setting in embedded PCFF. Validate the XML parts using the relevant vendor schema; keep the PCFF template binary separate and source-preserving.
3. Use current `prismBinary`/PZFX transport grammar, native table directory and object IDs. Recover analysis definitions/parameters from verified records; align the decoded semantic fields with modern `prismAnalyses` descriptors. Do not infer a missing analysis from presence/absence of XML `<Table>` elements.
4. Distinguish legacy PZFX recalculation behavior from modern stored result JSON. **PZFX normally does not retain computed results**: when no numeric oracle exists, numerical equivalence requires a paired native `.prism` result or a saved Prism export; otherwise report `parameters-decoded`, `numeric-reference-unavailable`.
5. Preserve unknown binary records and old profiles, including 177-byte style records, without pretending modern offsets apply. Do not start arbitrary legacy native editing in this phase.

**Gate:** each legacy analysis family supported has a verified record-to-semantic-parameter map corroborated by at least one independent paired source; nothing unknown is silently defaulted. Without Prism or paired files, leave this stage `PARTIAL` with its exact missing evidence.

### C17 — Efficient evidence and **user-visible fidelity** reporting

1. Maintain a **coverage matrix** per `transport × serializer profile × graph family × table format × analysis schema/parameter set` with separate denominators: original cells/flags, source datasets, graphs, native properties, applied properties, rendered properties, analysis definitions, parameter fields, numerically matched analyses, and native-certified writeback. **No unqualified "Prism compatibility 95%" number.**
2. Generate a small visual regression gallery of orthogonal Prism-authored graph cases (e.g. XY/log+secondary axis, grouped bar/error overlay, box+individual points, Survival with censoring, Pie/Donut, annotations/text, raw+regression fitted line, one layout and one MVGraph when fixtures exist). Existing certified native references can be reused after verifying provenance; request new exports only to distinguish untested behavior. Pin Prism version/OS, fonts, output dimensions and export resolution.
3. Run source graph-scene assertions first (mark count, axis extent, IDs, transforms, legend entries, style units). Pixel comparisons are **additional** evidence, with layout-focused geometry tolerances and appropriate text/antialiasing masks; do not let broad pixel tolerances hide incorrect curve types or missing annotation objects.
4. Test numerical parity offline against `results.json` for each mapped native analysis, including multiple options, missing data, ties and boundary cases. Report PASS, FAIL, UNVERIFIED, UNSUPPORTED separately.
5. User-visible view for imported native graph/analysis: one unobtrusive fidelity detail entry listing precisely what was faithfully restored and which native properties/options were not represented. Do not add an alarming badge to every table or color-filled summary panel. No native cached statistical values may be displayed; only independently Graphitix-computed results are presented, with an explicit unsupported status when no valid exact parameter mapping exists.
6. Expose audit output as stable JSON/CSV in artifacts; avoid adding a production-time heavyweight telemetry framework. Use `scripts/audit-prism-import-corpus.cjs` and existing integration/browser tests rather than creating multiple overlapping corpus runners.

**Gate:** a scientist can identify incomplete graph and analysis reproduction before relying on it, and the automated matrix shows exactly which small number of shared rules yields the most coverage benefit.

### C18 — Secondary: widen Prism-native saveback **only after import fidelity**

**Preserve current writer.** Touch only `prismCapabilities.js`, `prismCodec.js`, `prismDocument.js`, `prismWriter.js`, source bindings, and `desktop/prismFileWriter.cjs` where necessary for a *proven* new native edit. Import-first PRs must not require saveback support to be called complete.

1. Prefer high-value native writes already structurally enabled: raw data with valid dependency policy, explicit graph style properties with verified inverse, and simple scalar analysis options when their complete native encoding/recalculation behavior is established.
2. Verify source SHA-256, graph/table owner identity, full per-property baseline, exact byte-range patches, ZIP metadata/unknown-member preservation, and true semantic reimport. Do not mark an unsupported change "saved" or clear the `.graph` dirty state prematurely.
3. Analyze `.dt` sidecars, analysis-derived result invalidation and native `RecalcAll` using a small **controlled** A/B/C experiment: native original, data-only edit, data+native-authored token/update and resave. This is research, **not** a known automatic recalculation mechanism. PZFX XML and modern `.prism` must have separate policies.
4. If Prism native Save As is available, use the existing `scripts/certify-prism-native.cjs` for **batched** readback/export. Certify a family of continuous numeric values and interactions with automatic/latent settings, not arbitrary whitelist values. Native-save results must match the independent fixture and survive close/reopen.
5. Editing native statistical parameters without recomputing/invalidating dependent results is prohibited. If it cannot be made safe for a given schema, block original-file save for that edit while retaining full Graphitix editing and `.graph` persistence.
6. Preserve local-only UI differences and existing asset retention/recovery behavior. Never allow a stale source-index cache or a second owner's changes to affect original-file save.

**Gate:** E5 for each newly writable **field family and version profile**, with original untouched objects preserved, correct dependent-result policy, and same-type owner isolation. Anything else remains read-only in original Prism format without degrading import.

### C19 — Final end-to-end, performance, Electron and issue gates

1. Run focused Jest by changed files, then the selected Prism corpus, owner/isolation and archive suites; use `npm run test:suggest -- --files <changed-files>` and the test catalog. Do not run all browser suites blindly in every checkpoint, but run the broad owning/session contracts before final delivery.
2. Browser paths: real Prism import, select each graph, edit one data value, change one graph property, configure/examine an imported statistical analysis, switch between two tabs of the **same component**, close/reopen `.graph`, compare numeric and visual owner state, and verify no source-link or cached-result corruption. Include an inactive import transaction and duplicate native graph-title case.
3. Electron: check the same import and `.graph` reopen workflows and original-file path permission/write guards. Do not claim Electron parity from a Chromium-only test; if the Electron runner cannot execute, record NOT RUN and concrete manual smoke steps.
4. Performance: load a large native Prism project with many graphs, multi-megabyte table(s) and linked results. Verify source-index caching is reused across sibling graph tabs but owner state remains separate, heavy analyses are lazy and cancellable, and reopening restores relevant caches instead of recalculating unrelated large outputs. Capture actual timings/memory and a before/after baseline—not speculative performance claims.
5. Security: cap ZIP/XML/PCFF sizes and nesting, validate native IDs/lengths, avoid path traversal, malformed XML entity expansion, unbounded row-range expansion and hostile JSON prototype keys; preserve unknown bytes but do not execute embedded scripts or formula text from Prism on import.
6. `issues.txt`: for every new confirmed unresolved bug/refactor, check for a matching existing entry, update it rather than duplicate it, and include reproduction evidence. Keep unrelated confirmed issues untouched. Remove legacy code only after demonstrating no callers or fixtures depend on it; any broader architecture concern must be reported before a component-specific workaround.
7. Update relevant `docs/development/prism-exchange.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `docs/prism-parity-gap.csv`, and generated architecture docs only if contracts actually changed. Do not create new permanent competing architecture documents.
8. Final handoff: clean diff/patch, changed-file list, executed commands and outcomes, representative screenshots/results, a per-field/per-analysis fidelity matrix, every unresolved limitation, `.graph` reopen proof and any native Prism E5 evidence or lack thereof. Progress file must identify exact current work/reasons for remaining `PARTIAL` checkpoints.

**Gate:** no cross-tab information leak; native source identities and original bytes safely retained; no misrepresentation of statistical results; all supported imported settings and results survive `.graph` reopen. Original-file saveback remains explicitly capability-gated.

## 4. Shortest-path fixture strategy — maximize information per experiment

Do **not** generate hundreds of small A/B files or require months of interactive Prism testing. Use five principles:

**(1) Mine existing fixtures before acquiring new files.** The repo already includes controlled graph edits (`v10/controlled`), saveback files (`v10/saveback`), matched PZFX/modern pairs, seven Survival analyses, a nonlinear-regression analysis and a correlation analysis. Recover exact available option/graph combinations automatically and group repeated clones by independent source/profile.

**(2) Prefer a few *orthogonal*, densely informative projects.** A project containing raw data, a fit analysis, derived results, an XY plot and a layout tests five relationships simultaneously. A separate test varies a single ambiguity-causing parameter so failures have interpretable causes. Avoid uncontrolled bundles that cannot attribute changes to one native setting.

**(3) Use Prism as a *one-time fixture generator/oracle* when necessary.** Export reference SVG/PNG and Save As paired `.pzfx`/`.prism` and result JSON once per discriminating family, then automate Graphitix import/render/statistical validation offline forever. Do not require Prism for end-user import or each CI run.

**(4) Test general mechanisms, not every UI toggle.** One reliable axis object ID mapping can cover many graph types; a single exact native option mapper and numerical comparator can certify many datasets. When adding a new record profile, require its own property applicability test and one negative counterexample.

**(5) Choose next fixture by *uncertainty reduction*.** The audit should rank unresolved behavior by `(user impact × number of graph/analysis families affected × probability one fixture resolves ambiguity) / acquisition effort`. Keep this as a qualitative prioritization heuristic, not a fabricated numeric compatibility score.

**Highest-yield *missing* specimens (only when current files cannot answer the question):** one real modern MV graph, one multi-panel layout, one full ROC analysis (definition + results), one standard paired/one-way/two-way comparison with actual correction options, one nonlinear regression using unusual weighting/CI, and one legacy `.pzfx` analysis paired with its modern native conversion. Preserve native version, OS, file hash, user-entered options, and exported results/graph images; synthetic fixtures must be explicitly labeled as such.

## 5. Deterministic acceptance matrix (attach to each checkpoint)

| Domain | Minimal proof | Required regression cases | Prohibited false pass |
|---|---|---|---|
| Raw table | Cell values, types, flags, roles and physical source coordinates match native file | EXCLUDED/CENSORED 0-based ranges, empty vs zero, replicates, summary/errors, PZFX ragged subcolumns | "Import returned rows" |
| Graph identity | Graph sheet UUID, dataset UUID order and plot IDs preserved | Multiple graphs on one table; repeated titles; raw+derived; two-source graph | Assign graph by title/first match |
| Graph appearance | Native properties applied to correct owner; actual graph uses them | Auto/manual/log axes; marker fill/outline; error types; text/legend; Pie/Survival | `onPrismStyle` returned `true` |
| Analysis identity | Original native parameter JSON + source/result **identity DAG**, with no result values imported | Multiple analyses/table, analysis of result, unknown schema/options | "unsupported" with original settings discarded |
| Analysis equivalence | All active native options mapped and Graphitix outputs match source oracle | Ties/missing, CI, tails, corrections, fit weighting/convergence, low/zero p | Copying stored result labeled "recalculated" |
| Recovery | Exact canonical owner state, source refs, results, graphs, caches preserved | Same-type dual tab + inactive import + close/reopen | First tab looks correct but second changes |
| Native save | Source-preserving and native verified, including dependency policy | Continuous numeric values, coupled flags/mirrors, two successive saves | Self-reparse passes, native Prism untested |

For graph/analysis families without native fixtures, label `UNVERIFIED` and expose original content where possible. For a source value not representable or decodable, label `UNSUPPORTED` with evidence. Do not lower the bar for a green "complete" result.

## 6. Exact test commands (Windows PowerShell, repository root)

```powershell
# Baseline / fast structural checks, no npm dependencies expected:
node .\scripts\test-prism-binary-contract.cjs
node .\scripts\test-prism-analysis-lineage.cjs
node .\scripts\test-prism-import-integration.cjs
node .\scripts\test-prism-physical-column-mapping.cjs

# Analysis import test REQUIRES a real fixture path; do not run with zero arguments
# and then report that a Prism parser failed:
# node .\scripts\test-prism-analysis-import.cjs "C:\PrismResearch\fixtures\density-vs-upregulation-day5.prism"

# Install exact locked development dependencies once where needed:
npm ci --ignore-scripts

# Targeted DOM + source-asset unit checks:
npx jest --selectProjects dom-unit --runInBand --runTestsByPath .\__tests__\dom\tableImport.prism.test.js .\__tests__\dom\prismDocuments.test.js .\__tests__\dom\documentState.prismAssetRoots.test.js
npx jest --selectProjects unit-node --runInBand --runTestsByPath .\__tests__\unit\prismWriter.test.js .\__tests__\unit\prismAssetStore.test.js .\__tests__\unit\graphArchive.prismSources.test.js

# Browser/import/save, only with browsers installed and app server configured:
npx playwright test e2e\workspace\prism.multi-dataset-import.spec.js e2e\workspace\prism.source-save-retention.spec.js --project=chromium --workers=1

# Owner-tab isolation and full reopen contracts:
npx playwright test e2e\ownership\component.same-type-tab-switching.isolation.spec.js e2e\ownership\component.persistence-matrix.spec.js --project=chromium --workers=1

# Suggest tests for actual touched files:
npm run test:suggest -- --files js/shared/tableImport.js js/shared/prismAnalyses.js

# When changes affect architecture registries/dependency maps:
npm run docs:component-contracts
npm run docs:arch-map
```

Native certification is a **separate** optional Windows/Prism lane using `scripts/certify-prism-native.cjs` with its documented manifest and an output directory **outside** the source fixture directory. Do not invent command flags; consult `--help` and `docs/development/prism-exchange.md`. Never overwrite source specimens. If native Prism cannot be launched, mark E5 `NOT RUN`, not `PASS`.

**Additional new tests the agent must create or extend** (prefer adding to existing suites rather than multiple new runners): range flags, all native analysis definitions preserved, multiple analyses/source, unknown parameter fail-closed, per-property owner state receipts, native result refusal vs re-executed result verification, numerical exact option mapping, graph styling with duplicate native labels, cross-table fitted curve, MVGraph schema dispatch once specimen exists, source-only unsupported-table view, and `.graph` recovery for analysis/result/graph state.

## 7. Mandatory progress and deliverable contract for the agent

At session start: read this roadmap, `AGENTS.md`, the existing old PR0–PR15 history, and `docs/development/prism-import-compatibility-progress.md`; reconcile recorded status with source/Git, then resume the **first unfinished action**. Keep one change group/checkpoint per reviewable commit when possible, without resetting user changes. Update the progress file before running a large test batch and immediately afterward with pass/fail numbers.

Every checkpoint entry must contain: objective, root cause, all affected source files and why, exact implementation, rejected alternatives (only if material), source/evidence level, tests with commands and actual outcomes, graph/analysis capability implications, outstanding risks, and precise next command/file. If a broader architectural refactor is truly required, **stop and report that need** before adding per-component slop; record it once in `issues.txt`.

**Final definition of success — primary goal:** for the observed/validated Prism serializer profiles, Graphitix imports native source tables **without semantic loss**, reproduces saved graph appearance **to measured supported fidelity**, preserves every native statistical analysis **definition/parameter set and result-sheet identity, but never imports original result values**, and re-executes each analysis whose complete native parameter set is supported by the existing Graphitix engine with **independently checked numerical results**. All supported imported data, graph, statistical and result state survives `.graph` save/reopen and same-component switching; unsupported features are identified precisely rather than silently approximated.

**Final definition of success — secondary goal:** native `.prism`/`.pzfx` saveback of supported edits is source-preserving and native-certified without stale results, cross-owner contamination or false "saved" indicators; other native changes remain blocked while in-Graphitix editing and `.graph` persistence work.

**Do not promise universal Prism 11+ compatibility outside tested profiles.** GraphPad's new file formats and analysis features evolve; the professional way to approach full coverage is to measure and extend verified grammar/mapping families, not declare everything supported because an archive parses.

---

### References for research; do not treat external descriptions as proof of local behavior

- GraphPad's official Prism 5–8 PZFX XDR/XSD schema files: https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/
- Prism 11 file format/compatibility guidance: https://www.graphpad.com/guides/prism/latest/user-guide/compatibility_between_prism_versions.htm
- GraphPad's PZFX result-recalculation behavior: https://www.graphpad.com/guides/prism/latest/user-guide/pzf_vs__pzfx_file_format.htm
- Prism (August 2026) Multiple Variables expanded graph types and category ordering: https://www.graphpad.com/updates/
- Independent PrismBinder research (cross-check only; does not replace fixture evidence): https://github.com/honeymaro/prismbinder/blob/main/docs/charts.md
