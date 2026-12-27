# Graphitix Engineering Playbook

Repo-wide rules; narrower files override. Never waive gates §1.1–1.3.

## 0. Communication and Token Efficiency

- Reply briefly: changed files, root cause, fix, tests, remaining risks. No code/log dumps unless asked.
- Save tokens without cutting work: targeted searches and reads of only needed line ranges/offsets; one exact snippet per edit; do not re-read unchanged files.
- Search code/test globs only. Exclude `CHANGELOG.md`, `issues.txt`, `*.session`, fixtures, `node_modules`, build/Playwright output.
- Cap output (`rg -m`, `sed -n`, `head -c`, `tail`); line limits ≠ byte limits. No large changelog/log/single-line JSON dumps. Redirect long commands to logs; read exit status and tail. Keep edits small/local.

## 1. Rules

- Root-cause fixes; defensive cleanup is not a fix.
- **Prism = ordinary features only.** Canonical owner state, controls, calculations, render, history, persistence. Build/validate a missing shared ordinary feature first, then map the import. No import-only settings/renderers/stat engines. Adapters only decode/encode, preserve provenance, validate ownership. Unsupported behavior stays gated with prerequisite recorded.
- **Gates §1.1–1.3 apply to every step.** Never waive for speed, batching, history, or passing tests. Regressions reopen their boundary; keep their exact fixture as a permanent witness.
- Check broader architecture after root cause; stop/report a correct larger refactor before narrow workarounds. Report smells outside scope too.
- Record confirmed issues once in `issues.txt` (dedupe). Remove legacy only after proving unused (callers, compatibility, tests); keep needed legacy. Keep tests coherent with behavior/contracts.
- One source per role: rules here; map `ARCHITECTURE.md`; open work `issues.txt`; completed work `CHANGELOG.md`; gates `package.json`/`.github/workflows/`.
- **Roadmaps:** read `refactors-todo/README.md` first. New: copy template → `refactors-todo/<topic>-roadmap-YYYY-MM-DD.md`, keep checks, fill cases, link here. Existing: check packages vs blueprint, fill gaps in place, preserve gates/priorities/evidence/links/completion registers. Before handoff/closure record decisions/evidence/blockers/next action; label missing evidence, block dependents. Remove completed/abandoned roadmaps after migrating valid rules/tasks.

### 1.1 Q1 — Ordinary Features and Integration

Inspect shared contracts/siblings first. Define ordinary behavior, ownership, independent settings, key combinations (active/dormant, raw/summary, single/grouped, geometry, visibility, paint, per-series), negatives, native read/write scope. Stop/report wider prerequisite before narrow work.

- Complete ordinary feature, never import substitute; reuse canonical owner/command/transaction/calculation/render/history/persistence/cache. Small cohesive functions, clear invariants/names. No shadow state, parallel engines, speculative abstractions, needless fallbacks, duplicate logic, guessed identities, defensive cleanup. Preserve science, defaults, legacy archives.
- Controls in Graph/Data/Format via shared patterns/CSS, siblings; spacing, alignment, hierarchy, labels/units, enabled/disabled/hidden/mixed/empty states, defaults, keyboard/pointer access, reachable overflow. No dead/duplicate/orphan controls, clipping, overlap, hidden-mark-dependent access.
- Verify ordinary creation without Prism, real visible edits, relevant combinations: marks/values, owner state, independent same-component tabs, linked effects, undo/redo, async owner/generation safety, cold `.graph` reopen with exact data/parameters/stats/layout/controls/scene/caches (full/lite/adaptive, valid/absent). Review mounted desktop/narrow screenshots; forced/hidden clicks, large viewports, payloads, numeric tests ≠ real interaction/visual review.
- Ordinary acceptance before native integration: authentic native positive, independent/held-out minimal, unactivated/negative witnesses beyond dev fixtures; common independent combinations, not obscure variants. Gate unsupported active semantics; record unsupported combinations/fixture/graph IDs; report ordinary/read/write separately.

### 1.2 Q2 — Post-Step Review Loop

Code written or first passing tests is not finished. Review every coherent independently verifiable step (feature, fix, refactor, adapter, test, tooling) before dependent work. Batches/parallel nonoverlapping lanes allowed; never defer to package/roadmap end.

1. **Enter:** inventory tracked/untracked diff, failures, consumers, modes/source formats, owner transitions, witnesses. Respect user edits; define boundary/exit evidence.
2. **Review installed diff:** new files, changed functions, callers. Check correctness, semantics, edges, ownership/data flow, schema/serialization, UI/test contracts. Hunt complexity, duplicates, dead imports/helpers/branches, legacy aliases, stale comments/tests, redundant controls, lifecycle leaks, async/cache invalidation, performance regressions, scope creep. Compare siblings. Lint/tests ≠ review.
3. **Fix/clean:** fix confirmed issues in changed scope at root boundary. Remove temp probes/logs and proven-unused legacy after caller/compatibility/test checks; never remove needed legacy or unrelated code. Reproduce suspected defects first. Wider fix → report/block that boundary; no workaround. Record unrelated confirmed defects once in `issues.txt`; no silent scope creep.
4. **Revalidate final fingerprint:** re-read diff; run `npm run test:inventory:check`, impacted lint/static (`npm run lint:ui` for HTML/CSS), `git diff --check`, relevant unit/integration/targeted real-vendor browser tests, applicable native lanes with `GRAPHITIX_REQUIRE_PRIVATE_WITNESSES=1`, prior passing profiles, negative controls. Repeat review→fix→validation until no introduced defect/finding/missing evidence. Preserve initial failures. Weakened equality, silent substitution, retry/timeout masking, stale receipts, missing witnesses, unmapped tests, public-CI skips never pass. Risk-based full suites; reuse unchanged independent evidence.
5. **Receipt:** record in task/register/checkpoint: reviewed files/consumers, findings/fixes, cleanup/disuse proof, UI/owner/cache checks, exact commands, pass/fail/skip counts, tested fingerprint, fixture paths/hashes/graph IDs, screenshot paths, reviewer decisions, limitations. Justify inapplicable checks. Missing review image, failed/skipped required test, missing receipt, unresolved defect = BLOCK; dependent work stops (independent lanes may proceed).

### 1.3 Q3 — Cross-Application Visual Fidelity

READ and WRITE are separate mandatory gates. Open, round-trip, Save As, matching metadata/stats/images, or codec pass ≠ fidelity.

- **READ (Prism→Graphitix):** unchanged fixture in desktop Prism → export reference graphs; import same file via ordinary Graphitix → mount owners → capture graphs. Compare at exact graph identity, comparable dimensions/scale/background/resolution; inspect full images + crops for type, data/series order, geometry, axes/ticks/scales, labels, legends, symbols, connections, fills, intervals, colors/opacity/thickness, visibility, layering, stats annotations. Verify semantic/numeric state, identities, source data; include positive, held-out, dormant/negative controls.
- **WRITE (Graphitix→Prism):** ordinary visible edit → capture Graphitix graph → export real native copy via normal workflow → open in desktop Prism → export images → Save As/reopen → render again. Compare edited Graphitix with exported and reopened Prism images. New inverse profiles need independently authored equivalent native edits/references. Check appearance, activation, geometry, dependency closure, recomputed stats/numbers, retained identities, untouched objects; preserve original bytes. Freshly reimport candidate + desktop-resaved copy; verify state/appearance, positive/negative + linked/combined controls. Import/shared-semantics writer changes still need READ checks.
- **Quality:** save paired images + objective geometry/mark/color/numeric comparisons + aligned pixel differences where useful. Inspect at adequate resolution; hashes, uninspected generation, native-only checks, or "images exist" ≠ proof. Separate renderer antialiasing/font rasterization from meaningful differences; no cross-renderer pixel equality or tolerance widening to hide errors; keep exact equality for same-renderer/archive tests. Fix meaningful differences at root boundary; recheck final code.
- **Evidence:** per gate record fixture/hash/graph identity, native version, edit vector, source fingerprint, image paths, reviewer decisions, numeric/semantic comparison, unsupported scope. Read-only ≠ read/write complete. Out-of-scope needs agreed bounded scope, not missing evidence/tools/time/failure. Both PASS before dependent work; unreviewed comparisons block closure.

## 2. Golden Rules

- Tab isolation: no leaks between tabs, including same-component tabs.
- Reopened `.graph` equals original session: data, size/style/parameters, notes, stats settings/results, previews, render cache, toolbar, runtime. Cache heavy data; persist reusable cache when safe.
- Normalize to proven sibling first: trace operation, verify contract; align via shared infrastructure where semantics match; verify both. Shared defect → common-cause fix; component-only fix needs documented reason; preserve intentional differences; Line is not a blanket template (§3.8).
- Legend show/hide never changes plot geometry; legends extend SVG viewport beyond canonical width; keep this contract even if a local test could pass otherwise.

## 3. Architecture Contract

### 3.1 Session and Payload

- Payload canonical only at load/reopen/import/duplicate/recovery; owner session canonical after hydration.
- Controls, SVG/tables, DataViews DOM, refs, HOT, roots, managers, toolbar mirrors = projections, never durable state.
- Visible changes patch owner session immediately, then snapshots via session APIs. Capture reads owner session; never rebuild inactive state from DOM.

### 3.2 Session Ownership

- One tab = one component session. Durable state in session: `state`, `results`, `cache`, `notes`, `advisor`, `managers`, `runtime`, `timers`, component fields.
- Globals: only constants, stateless guards, caches keyed by all tab-varying inputs, transient active mirrors, documented shims awaiting deletion. Never leave durable state in globals for opportunistic capture.

### 3.3 Activation and DOM Projection

- Order: active tab id → its session → bind active mirrors → project DOM/render roots → only then active-tab DOM capture.
- Never capture DOM across tabs. If requested, active, root-owner, and session-owner tab ids disagree, skip capture; use stored session/payload.
- Inactive tabs never read live DOM, active refs, HOT, DataViews managers, layouts, loading overlays, visual mirrors. Refresh controls on activation/reopen/runtime apply.

### 3.4 Scheduled, Async, Worker, Timer Work

- Scheduled draw/update work is tab-scoped plain data; options hold only owner metadata + serializable flags (`{ tabId, reason, flags, plainOptions }`).
- Options never hold DOM nodes, events, sessions, refs, HOT, managers, roots, schedulers, workers, controllers, circular objects.
- Post-switch async carries `tabId`, operation type, stale policy, token/generation. On completion resolve owner session, verify token, patch only it, update snapshots, project DOM only if active. Ignore stale results.

### 3.5 Render Caches and Live DOM Reuse

- Live-DOM reuse is optimization, not state source. Reuse only for matching owner, or after explicit rebinding + full projection from new owner session.
- Restore cache only when owner tab/component/payload signature/session generation match; rehydrate or redraw before accepting edits. Caches are helpers, not a substitute for correct payload/session restore.

### 3.6 DataViews, Notes, HOT, Managers

- DataViews/notes/HOT managers and analysis panels belong to tab session or documented owner-keyed registry; resolvable without active singleton; lazy creation takes owner tab id/session.
- Top-level `payload.data` is primary dataset: normally editable Raw; with `dataBindings[0].computed`, read-only computed primary from persisted linked source/recipe. Derived payloads never become authoritative Raw. Replace view matrices via owner APIs, never assign `.data`. Source edits invalidate/replay descendants; unsupported stats stay invalid until recompute. Lite/adaptive reopen preserves exact session.

### 3.7 Module-Global Registry Retirement

- Global control registries are refactor targets; remove/demote when touched and proven replaceable (`state.distributionInputs`, `state.frequencyInputs`, `state.statsInputs`, refs, module DataViews/notes/HOT mirrors, render models not keyed by owner + data/settings). Allowed only as transient DOM handles for active owner.
- Forbidden: global registry/controls → opportunistic capture → guessed owner. Required: owner session → projection updates DOM → DOM events patch session immediately → capture reads session. Disagreement: remove/demote duplicate; no local guard.

### 3.8 Line.js Policy

- Line: audited reference only for clean patterns (owner binding before scheduling, owner-scoped draw metadata, explicit per-tab capture); never copy active mirrors, `__boundTabId` bridges, legacy globals, compatibility fallbacks.

## 4. Source Boundaries

- Edit `index.html`, `css/`, `js/`, `libs/`, `__tests__/`, `e2e/`, `scripts/`, docs.
- Never edit `desktop/app/` (generated during desktop builds). Desktop shell under `desktop/`; sync/build copies assets.
- `node_modules/`, `test-results/`, `artifacts/`, Playwright output = generated/third-party.

## 5. Map and Runtime

- `index.html`: DOM/strict script order; `css/style.css`: UI/layout CSS; `js/vendor.js`: shims; `js/shared/`: services/contracts; `js/main/`: workspace/tabs/sessions/save/load/previews/dirty/bootstrap; `js/main/tabs/`: tab rendering/prompts; `js/components/`: visualizations; `js/workers/`: heavy jobs; `__tests__/`: Jest; `e2e/`: Playwright; `scripts/`: diagnostics/docs/test tools; `docs/development/`: notes.
- Start: `ARCHITECTURE.md`, `docs/development/main-bootstrap.md`, `component-contracts.md`, `state-persistence-schema.md`, `module-call-map.md`. Registry/dependency-map changes: `npm run docs:component-contracts` and `npm run docs:arch-map`.
- `window.Shared`: reusable infrastructure (AG Grid, import, data views, notes, resizers, sizing, chart style, font/axis/symbol/grid/significance controls, stats, exports, workers, themes, archive IO, GO/STRING/UniProt, lifecycle). `window.Main`: workspace orchestration (components, active tab, sessions, dirty, save/load, previews, recovery, tabs). `window.Components`: `venn`, `box`, `scatter`, `pca`, `line`, `heatmap`, `surface`, `roc`, `survival`, `hist`, `pie`; lazy-load via `Main.components.ensureComponent`/`loadComponentBundle`. Ownership tools: `Shared.componentLifecycle`, `Shared.workspaceTabs`, `Shared.tabContext`, `Main.session`.

## 6. Component Contract

- Required methods: `ensure`/`init` (DOM bindings once); `draw` (owning tab only); `getPayload`; `loadFromPayload` (no DOM reads/global leaks); `createEmptyPayload`; `activateTab` (owner, mirrors, DOM/runtime); `captureRuntimeState`/`applyRuntimeState`; `captureUiState`/`applyUiState`; `captureRenderCache`/`restoreRenderCache` (owner/signature/generation checks); `getLayoutState`/`applyLayoutState`.
- Payloads JSON-serializable only: no DOM nodes, functions, class instances, workers, controllers, managers, sessions, live AG Grid objects.

## 7. State, Standards, Logging

- Payload = archive/hydration source for load/reopen/import/recovery; session canonical after hydration. Mounted state is tab-session-owned, writes through on visible changes. Dirty edits use session APIs to mark dirty, invalidate previews/caches, update signatures; layout-only changes update layout only. Save/autosave/recovery/duplicate/close-reopen/tab switch share rules.
- AG Grid: `Shared.hot.createStandardTable` unless proven special; component `ariaLabel`; dense chart navigation points to named grid; preserve clipboard/context-menu/transposed paste.
- Route via `Shared.tableImport`/`fileIO`/`graphArchive`/`exporter`; `Shared.dataViews` for derived views, `Shared.notes` for notes.
- Use `Shared.chartStyle`/`graphSizing`/`componentLayout`/`resizer` for sizing/text/axes/frames; `fontControls`/`axisControls`/`symbolToolbar`/`gridControls`/`significanceControls`/`styleUndo` not clones; `plot3d` for 3D. CSS in `css/style.css`; inline layout/style only for transient renderer SVG attributes.
- `console.debug` gated by `Shared.isDebugEnabled()` with filterable labels; remove temp logs; no spam, unguarded noise, broad catches, swallowed causes.

## 8. Testing

- Targeted tests first. Box edits start with Box Jest/Playwright, not full suite. Broader only for shared code, lifecycle, persistence, archive, tab switch, async ownership, styling.
- `npm run test:suggest -- --files <changed-files>`; `npx jest --runInBand <tests>`; `npx playwright test <specs> --project=chromium`; `npm test`/large suites only when risk justifies.
- Tab isolation/reopen: `npx playwright test e2e/ownership/component.same-type-tab-switching.isolation.spec.js e2e/ownership/component.persistence-matrix.spec.js --project=chromium --workers=1` (standalone runner retired).
- Assert settled invariants, not timing. Failing test: confirm stable owner wait and final session/payload/DOM agreement; repair waits for intermediate states; never weaken expectations/tests before proving wrong contract. Update tests for real behavior changes; drop stale pixel assumptions.
- Every test needs manifest evidence for scenario/capability/transition/setup/environment (wildcards ≠ direct coverage). Shared report schema; preserve initial failures; publish covered/omitted + skips. Fake-vendor ≠ real vendor. No auto-retries without flake policy. Preserve unique characterization; consolidate tests only after demonstrated scenario-level equivalence. Split suites incrementally by layer/capability; no filtering monolithic suites by title ranges.

## 9. Component Playbooks

Preserve notes, labels, views, styles and caches on switch/reopen; bullets list extra ownership.

- **Venn:** Venn/UpSet, parsing/counts, exclusions, species, GO/STRING/UniProt, results/export. Tab-own list/API caches + async results; verify origin tab before writes.
- **Box:** box/notched/violin/strip/bar, formulas, tables, stats/advisor, significance, styles, workers. Tab-own stats/significance/formulas/styles; normalize with Scatter/Line + shared toolbars.
- **Scatter:** scatter/volcano/MA, 2D/3D, regression/stats/trendlines, selection/labels, density/canvas, workers. Tab-own stats/rotation/styles/selections; verify before copying cache/session patterns.
- **PCA:** PCA/MDS/t-SNE/UMAP, metadata, 2D/3D, embeddings, colors/labels, workers. Preserve method/axes/embeddings/stats; keep embeddings stale-owner safe.
- **Line:** line/area, 2D/3D, regression/interval/forecast, series/group styles, labels, rotation. Session-own series/group/style; normalize labels/formulas/style undo/axes/3D with Scatter/PCA; audited reference only.
- **Heatmap:** value/correlation heatmaps, clustering/dendrogram, palettes/scales, stats/reports, transforms, workers. Tab-own model, palette, dendrogram, correlation views, exclusions, stats; no stale reuse.
- **Surface:** 3D surface/point, X/Y/Z mapping, interpolation/ramps, grid/frame/point/legend, transforms, views, stats, rotation. Preserve mapping/ramps/interpolation/grid/legend; use shared plot3d/grid/dataViews/lifecycle.
- **ROC:** ROC/precision-recall, thresholds, AUC uncertainty, DeLong/bootstrap/permutation, advisor, notes, stats tables. Preserve graph/comparisons/thresholds/advisor/stats; rehydrate stats export controls; owner-scope redraw/DataViews.
- **Survival:** Kaplan-Meier, log-rank, hazard ratios, Cox/covariates, censor markers, advisor, notes, stats panels. Preserve fixed schema/covariates/stats; rebuild Cox/covariate UI without cross-tab leaks.
- **Histogram:** histogram/density/cumulative/frequency, binning, frequency table, diagnostics/comparison, stats/data views. Preserve plot mode/binning/axes/generated views/stats; owner-scope auto-draw/generated-view callbacks; registries are projections.
- **Pie:** pie/donut/stacked proportion, percent labels, stats, palettes, legends. Preserve type/slice/legend/percent settings; align stacked behavior with shared layout/style.

## 10. Shared Modules

- Lifecycle/session: `componentLifecycle.js`, `workspaceTabs.js`, `tabContext.js`, `undo.js`, `styleUndo.js`. Persistence: `fileIO.js`, `graphArchive.js`, `graphArchiveSchema.js`, `dataViewPersistence.js`, `graphSizing.js`.
- Layout/render: `componentLayout.js`, `resizer.js`, `dom.js`, `chartStyle.js`, `plot3d.js`. Tables: `hot.js`, `agGridAdapter.js`, `tableImport.js`, `formulaEngine.js`, `dataPipeline.js`, `dataTransforms.js`, `dataViews.js`.
- Style/toolbars: `workspaceToolbar.js`, `toolbarOverflow.js`, `menuKeyboard.js`, `menuPosition.js`, `fontControls.js`, `axisControls.js`, `symbolToolbar.js`, `gridControls.js`, `significanceControls.js`, `colorSchemes.js`, `publicationStyles.js`.
- Stats/integrations: `stats.js`, `boxStatsModel.js`, `regression.js`, `stats-table.js`, `goAnalysis.js`, `stringAnalysis.js`, `uniprot.js`. Async/perf: `workers.js`, `jobs.js`, `loadingOverlay.js`, `performance.js`, `debounce.js`.

## 11. Checklist

- Before: scope, siblings, tests/open issues. During: change canonical owner not projections, keep contracts aligned, remove legacy only when proven unused, update docs/tests. Finish: Q1–Q3 + Q2 loop, targeted tests + regression, record unrelated issues once in `issues.txt`, concise report.
