# Graphitix Prism import compatibility — implementation progress

> **2026-11-11 note:** This file is a **historical implementation template**, not the live checkpoint ledger. The authoritative current progress is `docs/development/prism-import-compatibility-progress.md` in the main repo (3/20 complete, C09 in progress); follow the 2026-11-11 amendment in the active compatibility roadmap for N0/N1/N2. Do not reset history, replace the live file with this template, or confuse PR0–PR15 completion with C00–C19 completion. Second-pass browser/native Prism tests were not executed.



> **Install in the repository as** `docs/development/prism-import-compatibility-progress.md`. This is a *new* workstream. Do not overwrite `docs/development/prism-semantic-refactor-progress.md` (the historical PR0–PR15 record). Update this file before and after each checkpoint, on substantial findings/failures, and when ending a session.
>
> **Roadmap:** `GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md` (7 November 2026, source snapshot `graphitix-current(20261107-131027).zip`). The roadmap defines **what to implement**; this file records **what was actually implemented and verified**.

## 2026-11-09 C09 Box included-data reconciliation (latest)

**C09 remains IN PROGRESS, with 3/20 completed overall (C00, C03, C10).** The native categorical XY projection also now handles HOT's `[row, col]` exclusion pairs, correcting a real excluded-replicate mean defect. The previous HOT-row/column-exclusion diagnosis was inaccurate: `Shared.hot.getAnalysisData()` already masks row, column, and cell exclusions via its aggregate controller. The confirmed defect was alternate Box statistics-data paths reading unmasked payload/explicit matrices and raw live HOT data. `getBoxStatsMatrixForTab` now uses `Shared.hot.applyExclusionsToMatrix` for payload/explicit matrices and `getBoxAnalysis` for owner-bound HOT; foreign active HOT owners are rejected. Payload hydration primes statistics from its selected DataView matrix with matching exclusions; native XY replicate mean projections keep their source-column exclusions. The original source observations and per-owner Prism parameter definitions remain unchanged.

**Evidence:** 18/18 runnable dependency-free Node/fixture checks PASS; the new `node scripts/test-prism-c09-exclusion-context.cjs` passes row/column/cell inclusion, actual Box trace values, two owners, JSON recovery, HOT physical-row remapping, and Prism XY replicate-mean semantics. The strict native parameter/recovery checks also PASS. The corpus-pairing script was NOT RUN because `pako` is missing from the extracted npm environment; full Jest, Chromium, Electron and native Prism were also NOT RUN. **NOT CERTIFIED:** owner-native UUID/physical-column binding, automatic MW execution, active DataView/filter cache invalidation, Chromium/Electron `.graph` close/reopen, native Prism readback. Do not import native Prism result values. Update the canonical live ledger at `docs/development/prism-import-compatibility-progress.md` with the actual test command/exit outcomes and checkpoint notes.

## 2026-11-09 C09 Box recovery and analysis-inclusion investigation (previous)

C09 remains **IN PROGRESS**, with **3/20 checkpoints completed** (C00, C03, C10). Box now uses the same parameter-only authority as ROC, Line, Scatter and Survival during native import, owned-runtime normalization, payload capture and `.graph` hydration. An older saved Box `prismAnalysisBridge` cannot make an unsupported/ambiguous native definition executable or reintroduce Prism numerical results. Native parameter identity and separate Box owner states survive dependency-free JSON recovery tests. `scripts/test-prism-box-parameter-recovery.cjs` and the other available targeted no-install tests PASS; browser/Electron/native Prism were **NOT RUN**.

**Historical diagnosis, superseded above:** shared HOT analysis snapshots and Box statistics traces were suspected to disagree on **row+column+cell exclusion**. The subsequent source audit verified that the HOT snapshot already masks these exclusions; alternate Box payload/raw-data paths were the actual defect. Forcing a new exact Mann–Whitney computation from those paths now would risk inaccurate inclusion. First unify the included-observation source boundary across Box and sibling components, then run existing Graphitix statistical engines and verify full owner/.graph lifecycle. No new statistical algorithm, cache or owner-global state was introduced in this pass.

## 2026-11-09 C09 recovery and verified-native-parameter mapping amendment (prior)

**Progress only, not checkpoint completion.** C09 is **IN PROGRESS**, with **3/20** checkpoints completed overall (C00, C03, C10), matching the live ledger. Fresh native analysis discovery and `.graph` recovery now use the **same** source-UUID/parameter decoder. A serialized `engine`, `settings`, `status` or `exactRecompute` flag cannot authorize a Graphitix computation or alter active ROC parameters if its underlying native class/schema/options or source bindings are invalid. Unsupported native parameters remain available to inspect; Prism computed results/CSV matrices remain prohibited. ROC uses the shared parameter-only bridge hydration boundary, with explicit two-owner isolation tests; no duplicated component-local ROC schema validator was added.

**Verified:** 16/16 dependency-free Node/fixture commands passed in the latest worktree, plus 141-file modern corpus discovery with unchanged mapping coverage (7 Survival, 1 4PL NLR mapped; 1 Correlation unsupported). **NOT RUN:** Jest, Chromium, Electron, native Prism, full `.graph` browser reopen. See `docs/development/prism-import-compatibility-progress.md` for exact commands and the next executable action (Box owner-bound source/exclusion validation and independent Mann–Whitney calculation). The concise status ledger below mirrors the current work; the full checkpoint evidence remains in the canonical live progress file.

## 2026-11-09 strict-import and C09 execution-eligibility amendment

The original template predates the user's **parameter-only** policy. Prism `results.json`, result-view CSV, saved regression curves and native correlation matrices must **never** enter Graphitix runtime, graphs or `.graph` caches. Keep native result sheet **identities** and opaque original bytes for source-preserving native writeback, and allow Prism results only as **offline independent test oracles**. Unsupported analyses retain definitions/parameters and show no native answer.

**C09 source-eligibility checkpoint (2026-11-09 continuation):** `js/shared/prismAnalyses.js` now rechecks native class/schema/options, source table format, ordered input dataset UUIDs and source-sheet identity. No legacy `.graph` `status` or `exactRecompute` flag is trusted. A source-independent bridge may be `parameter-mapped-not-executable`, but cannot report completed execution until the owning component verifies **live source observations, exclusions/ties, calculation and cache signature**. Narrow exact Mann–Whitney mapping is retained. Focused dependency-free regression `node scripts/test-prism-analysis-execution-gate.cjs` **PASS**, alongside parameter-only/Heatmap, binary/import/saveback and 4PL/Survival offline numerical checks (see live progress for commands). Jest **NOT RUN** because offline dependency installation lacks `yocto-queue`. **C09 remains IN PROGRESS**; broad owner-scoped execution and legacy ROC setting revalidation are not implemented. The canonical live status and test ledger are in `docs/development/prism-import-compatibility-progress.md`; the 0/20 counts below are a historical starter template only, not current status.

## Live dashboard — update first at every session

- Overall: **3 / 20 checkpoints COMPLETED** (C00, C03, C10); C09 IN PROGRESS.
- Current checkpoint: C09 — IN PROGRESS (strict parameter-only mapping and recovery).
- Completed checkpoints: C00, C03, C10 only (other work partial/blocked).
- Exact next action: validate owner-native source-column identities and DataView/cache invalidation, then bind strict Mann–Whitney to the existing Box engine; finally verify two-tab `.graph` reopen in Chromium.
- Repository branch / HEAD: **unavailable (ZIP snapshot has no `.git`)**; original C00 Git reference remains in the canonical ledger.
- Working-tree baseline: `graphitix-prism-c09-box-parameter-recovery-20261109.zip` (untouched copy retained).
- Latest tests: **18/18 runnable** dependency-free Node/fixture commands PASS (2026-11-09); corpus-pairing NOT RUN (missing npm `pako`). See canonical ledger for names and outcomes.
- Latest failed tests: none among runnable focused Node checks; corpus-pairing blocked by missing `pako`, full Jest/Chromium/Electron/native Prism NOT RUN.
- Native Prism **NOT RUN**; no E5 claim.
- Blockers: owner-validated scientific execution, full `.graph` interactive reopen and missing Jest dependencies in this sandbox.
- Source identity: source-hash, native sheet/dataset IDs and native serializer profiles retained; latest ZIP fingerprint recorded in delivery manifest.
- Unsupported: unknown schema/options, incomplete source input sets, non-validated fit/ROC/Survival options, derived native answer import (prohibited).
- Smallest next reviewable change: one owner-scoped strict Box Mann–Whitney execution/recovery contract.

## Checkpoint ledger

| ID | Objective | Status | Actual test/evidence outcome | Next action |
|---|---|---|---|---|
| C00 | Baseline, status matrix, progress | COMPLETED | Native fixture/structural baseline documented; see live ledger | Preserve baseline evidence |
| C01 | Per-native-object fidelity tracer | IN PROGRESS | — | Start after C00 |
| C02 | Source-cell correctness | IN PROGRESS | — | Start after C01 |
| C03 | Project, graph/result navigation and identity | COMPLETED | Native UUID and graph owner contract documented; see live ledger | Preserve owner isolation |
| C04 | Graph property application proof | IN PROGRESS | — | Start after C01,C03 |
| C05 | Shared geometry, axes, text, legend | IN PROGRESS | — | Start after C04 |
| C06 | Series/plot styles across components | IN PROGRESS | — | Start after C04,C05 |
| C07 | Derived and multi-source graphs, layouts | IN PROGRESS | — | Start after C03,C05,C06 |
| C08 | Full immutable analysis descriptors | IN PROGRESS | — | Start after C02,C03 |
| C09 | Exact statistical parameter/result bridge | IN PROGRESS | Shared mapping/recovery, Box included-source matrix/trace fix, source XY cell-exclusion pair support; 18 focused Node checks PASS | Validate native UUID↔physical-column owner binding and cache invalidation, then execute MW and verify `.graph` reopen |
| C10 | Correlation and linked Spearman | COMPLETED | Independent source-based Spearman test path (supported subset), no imported Prism results | Preserve owner/reopen invariants |
| C11 | Survival | IN PROGRESS | — | Start after C09 |
| C12 | Nonlinear and linear regression | IN PROGRESS | — | Start after C09 |
| C13 | Other supported tests, ANOVA, ROC | IN PROGRESS | — | Start after C09 |
| C14 | Unsupported/advanced source tables | PARTIAL | — | Start after C02,C03 |
| C15 | Modern MVGraph | BLOCKED | — | Requires genuine fixture(s) |
| C16 | PZFX legacy analyses/settings | PARTIAL | — | Requires native paired evidence |
| C17 | Fidelity reporting and independent certification | IN PROGRESS | — | Consolidate C01–C16 |
| C18 | Secondary native saveback | PARTIAL | — | Start when import fidelity gated |
| C19 | Final release/reopen/Electron validation | NOT STARTED | — | Final stage |

## Checkpoint detail template — copy one per checkpoint when begun

### Cxx — [exact checkpoint title]

- **Status:** IN PROGRESS / PARTIAL / BLOCKED / COMPLETED.
- **Started:** YYYY-MM-DD, session/branch, HEAD.
- **Objective and dependencies:** ...
- **Verified root cause:** ... (include source paths, line ranges and real fixture/trace evidence; do not paste assumptions from roadmap)
- **Architectural implications:** ... (if a broader refactor is needed, STOP the local workaround, report it and update `issues.txt` without duplicate)
- **Implemented:** ... (exact functions/contracts, shared vs component-specific decisions)
- **Files modified:** ...
- **Native evidence:** E0/E1/E2/E3/E4/E5; which IDs, fields, fixtures, platforms and serializer profile(s) were genuinely verified?
- **Tests run:** `command` → PASS/FAIL/NOT RUN, number of cases, evidence/output file, exact initial failure and rerun outcome.
- **Tab isolation / `.graph` reopen / Electron:** PASS/FAIL/NOT RUN with specific scenarios.
- **Capability changes:** original native field/path → decoded → applied owner state → graph/numeric result; list remaining unsupported/ambiguous fields.
- **Decisions and rejected alternatives:** only meaningful design choices and evidence.
- **Issues file:** new/updated canonical issue ID or NONE; no duplicates.
- **Working-tree/commit references:** ...
- **Remaining risks/blockers:** ...
- **Next exact action:** open `path`, inspect `function`, write failing test for `specific scenario`, then run `command`.
- **Completed date:** ONLY when acceptance criteria satisfied; otherwise PARTIAL/BLOCKED.

## Source-derived evidence vs independent checks

Record source material explicitly (native Prism archive members, analysis `$id`, PCFF record/profile, renderer state paths). Distinguish verified fixture observation from model inference and from vendor GUI certification. Native Prism stored results may be consulted **only by independent offline numerical-oracle tests**; they must never be displayed or imported as Graphitix analyses or graphs.

## Resume protocol

1. Re-read the roadmap and this dashboard.
2. Check actual current repository/Git status against recorded HEAD, modified files and commit history; protect user's uncommitted changes.
3. Re-run only the necessary targeted test(s) to verify the last completed checkpoint remains present in code. Do not blindly redo completed work.
4. Resume the first unfinished **specific action**, preserving all existing findings, native fixture hashes, and initial failures.
5. Before stopping, update the dashboard and one exact next action. Do not mark a stage green when native or browser evidence was unavailable.

## Final delivery checklist

- [ ] All completed checkpoints correspond to actual changes and passing acceptance gates.
- [ ] `issues.txt` has no duplicate problems; unrelated issues remain untouched.
- [ ] Code diff or patch and exhaustive changed-file list delivered.
- [ ] Per-field graph application and per-analysis numerical equivalence matrix delivered.
- [ ] Supported vs unsupported vs ambiguous import capabilities are explicitly visible.
- [ ] `.graph` reopen, same-type isolation, source asset/provenance and caches verified.
- [ ] Native Prism save/readback claims use genuine E5 only, with fixture/version details.
- [ ] Electron and Chromium tests honestly labeled PASS/FAIL/NOT RUN.
- [ ] Final exact next action (if any) and evidence blockers clearly stated.
