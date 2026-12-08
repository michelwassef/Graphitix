# Prism import and native-saveback boundary audit — 20 November 2026

**Audited artifact:** the user's `graphitix-current.zip` received on 20 November 2026; **modified artifact:** the same archive plus the isolated changes listed below. This report does not replace the active compatibility roadmap:
`refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md`.

## Current-state supplement ? 4 December 2026

The [current read/write matrix](./prism-graph-type-and-feature-gap-register.md#current-readwrite-feature-matrix-4-december-2026)
and [exchange contract](./prism-exchange.md#december-4-bidirectional-encoding-and-analysis-transactions)
supersede historical present-tense write gaps where explicitly qualified.
The schema-7 baseline and source-owned archive are still the authority; the
new native analysis transaction permits only a paired recipe replacement and
owner-specific JSON result deletion, not general archive member deletion.
Two independently recalculated native ROC candidates pass native Save As
and reopen. The newly identified shared session mutation issue is addressed
by an explicit computed-result publication boundary instead of changing the
import guard. The mounted ROC UI export now passes after workspace reopen;
its downloaded bytes match the native-tested candidate exactly, with
identical recalculated results and native images after Save As/reopen.
Correlation still needs common derived graph/source ownership before admission.
Mounted and native evidence are independent, and source-data
edits with stale native results remain blocked. See the current exchange
contract for the exact admission/validation boundary. Root issues remain
the actionable backlog.

## Current-state supplement — 28 November 2026

Reviewed against the 27 November retention release and subsequent local 28 November native saveback work. The 20 November findings and receipts below remain historical; they are not the current backlog or instructions to repeat completed work. Root `issues.txt` is authoritative for open issues.

| Earlier boundary | Current status and remaining requirement |
| --- | --- |
| GTX-009 dual baseline | The schema-7 native/local proof and native-only promotion described in the follow-up below are implemented. Do not redesign them. Schema 6 admits native-only promotion; schemas 1–5 remain readable but are not eligible for native saving through this coordinator. Mounted mixed local/native field E4/E5 certification remains open. |
| Native entered-summary ownership | Admitted typed Box/Scatter/Line sources share canonical source, projection, editing and history machinery with raw sources. Data-only owners expose valid summary tables/hidden datasets without claiming unsupported graph fidelity. `bindImportedTab` retains original source bytes and identities; typed provenance is validated in v6 archives. Uncertified bindings are retention-only without a proof; admitted categorical Mean/SD/N uses schema 7. Unlinking to independent data relinquishes the native binding. |
| Summary native writeback (GTX-016) | Fixed-format categorical Mean/SD/N native writes are implemented through the existing raw inverse, proof and owner lifecycle in both transports. Modern cached-result invalidation is blocked; PZFX contains no stored analysis results and recalculates natively. Five legacy categorical and two modern browser save/reopen/repeated-save cases pass. Four analyzed PZFX candidates match native explicit recalculation after viewing. Other summary formats, XY, structural inverse and unverified owners remain gated. |
| GTX-001 / GTX-011 | Reuse existing owner presentation and statistical engines; verified bounded raw/summary Box factorial and XY OLS/4PL parameter profiles now recompute. Validate actual Prism-authored data, graph/plot styles and analysis results; native derived overlays remain incomplete. |
| GTX-065 | Production typed linked editing and explicit admitted row/dataset/condition operations exist. Do not reopen general structural refactoring. Linked format conversion is source-level only and optional for fixed-format saveback; retain guards on unsupported metadata/schema operations. |
| GTX-070 | Column summary significance layout now uses ordinary control/drawing eligibility; a controlled mounted regression confirms the required top reserve. Broader cases remain uncertified. |
| GTX-044 / GTX-005 / GTX-008 | Previous boundary receipts are historical. Fresh 28 November reruns of `test-prism-import-source-boundaries.cjs` and `test-prism-saveback-boundaries.cjs` reproduce the foreign-source inventory count (2 vs 1, line 62) and active Pie border-field expectation mismatch (`{found:true,value:"#000000"}` vs `{found:false}`, line 180). Investigate actual source/codec semantics; do not assume these are either stale assertions or product faults. A constructed mixed-summary project also failed native dataset-reference admission, not a successful mixed-project E4 test. |

**Current next work:** Resolve verified legacy XY source/derived lineage and extend the common native inverse for remaining supported fixed-format profiles, preserving the existing proof, codec, dependency and baseline machinery. Certify additional graph properties, mixed documents and modern invalidated-result behavior. Do not introduce a summary-specific writer, new proof system, artificial observations or optional schema/structural features. Complete owner isolation, fresh-origin persistence and genuine native readback for each newly admitted profile.

**Evidence:** Historical 27 November archive/controlled receipts and the 28 November dependency-free reruns remain bounded. Subsequent local 28 November work passed 136 authentic numerical comparisons, 315 focused unit tests and seven mounted saveback tests, including repeat saves after reopening. Two modern bar candidates and the analysis-free PZFX candidate passed native Prism 10 reopen/resave. Four analyzed legacy candidate files are byte-identical to the edited native probe inputs; native viewed results match explicit RecalcAll and differ from the original. Native raw 4PL and controlled graph admission are distinct evidence. Full framework, normal-origin recovery, mixed-project and exhaustive cache/visual certification remain open. See [current exchange contract](./prism-exchange.md).

---

## Follow-up implementation — 20 November 2026 (after the initial audit)

The original report below documents the **initial pre-refactor audit** and is retained as the historical diagnosis, **not** the current saveback state. GTX-009 has subsequently been repaired at the shared source-coordinator and proof boundary, as documented here and in the canonical `CHANGELOG.md`.

### Versioned proof and promotion contract

New imports construct a **schema-7** saveback proof. The normalized owner state is partitioned by `prismCapabilities.classifySavePath`: native (including values that must be rejected unless recognized by the codec), Graphitix-local, and derived-transient. SHA-256 digests independently identify the native and local canonical value maps; their combined digest establishes the proof. Existing per-path fingerprints remain the inspectable change ledger. On a verified native write, `promoteNativeSavebackProof` advances only the native domain and preserves original local fingerprints and the original local digest (including local property removal). It neither mutates unrelated owners nor declares Graphitix-only fields saved in Prism.

Schema 6 remains readable and supports native-only save/promotion, but **mixed** native/local state is blocked until the source has a schema-7 proof. Historical schemas 1–5 remain readable for legacy comparison but cannot be reconciled by this coordinator; `getSaveAvailability` now rejects them *before external file selection*, directing the user to reimport. This avoids the previous failure mode in which bytes might be written successfully but the coordinator could not promote the old proof.

The writer distinguishes `exact-native-save`, `no-native-change-with-local-differences`, and `native-save-with-local-differences`. The coordinator's no-op and verified-commit paths mark coverage saved **per owner**, excluding local-dirty owners. The native-source generation and hash still advance only after full readback verification; postwrite journal failure retains a prepared recovery candidate and retry reconciles without a duplicate physical write. The save-format prompt distinguishes “unchanged Prism” from “updated Prism, local preferences still unsaved” and offers the `.graph` save action.

### Regression evidence for this follow-up

- `scripts/test-prism-saveback-boundaries.cjs`: authentic Box graph binary, local/native proof partition, mixed native candidate, removed local property, JSON proof restore, schema-6 rejection, unsupported property refusal, unmodified ZIP members; Pie fail-closed retained.
- `scripts/test-prism-dual-baseline-coordinator.cjs`: actual `prismDocuments` source binding, physical write/readback and baseline promotion; no-op save; postwrite journal failure and recovery without double-write; portable `.graph` source payload and reopened owner; stale schema-5 availability refusal; second authentic Prism project with **two different Box graph UUIDs on the same data source**, where only the native-only sibling is marked clean and only its graph ZIP member changes.
- `__tests__/dom/prismDocuments.test.js` and `__tests__/dom/saveFormatPrompt.test.js`: new automated Jest assertions for mixed-save coordinator behavior, postwrite recovery and mixed-save dialog messaging. **Not executed** in this environment because the complete npm dependency tree could not be installed.
- Dependency-free Prism fixture contracts pass: `npm run test:prism:boundaries`; binary (34), numeric saveback (21), physical-column mapping (7), import integration, semantic graph/projection, Cartesian frame normalization, parameter-only isolation and Line/Scatter regression.

**Remaining certification:** mount actual Prism graphs in Chromium, edit native and local fields with real controls and undo/redo, save original, switch both same-component tabs, persist `.graph`, close/reopen and verify dirty coverage and native source byte recovery. Open updated Prism binary in GraphPad Prism itself (E5), including one native + one local edit and a fresh Prism reimport. No such browser or Prism-application receipt is claimed here. Unsupported field authority/representability (GTX-003) is a separate codec architectural issue.

---

## Historical audit decision (initial 20 November artifact)

Treat source data, canonical editable graph state and native Prism provenance as three distinct domains. Preserve the existing immutable source archive, native graph UUID / plot lineage, owner-scoped state, baseline proofs, native field codec, source-preserving ZIP writer and fail-closed transaction checks. **Do not** make unsupported graphs look editable; **do not** load Prism-calculated statistics as Graphitix results; **do not** misclassify Graphitix-only style history as a native edit or promote its unsaved values into a new native baseline.

### Boundaries traced

| Stage | Current authority | Audit finding |
| --- | --- | --- |
| Project and graph discovery | `tableImport.readPrismProject`, `prismSourceModel`, `prismBinary` | Source UUIDs, graph/plot inventory, original graph binaries and analysis descriptors are already decoded independently of editor state. Projects with zero declared source sheets previously threw before the import plan could be presented. Corrected **inspection** only. |
| Graph/source association | `associatePrismArchiveGraph`, native lineage, `prismImportViews` | Multi-source input must not be projected into a subset of a raw table. A controlled foreign-dataset fixture confirms an unsupported view preserving both owner UUIDs and all native graph input IDs. Existing editable representation for genuine cross-table overlays is **not** certified. |
| Canonical owner publication | `tableImport.finalizeImport`, `js/main/prismDocuments.js`, component ordinary settings | The prior 19 November canonicalization work and isolated owner receipts remain intact. Cross-family mounted edit/undo/two-owner `.graph` reopen parity (GTX-001) needs a separate architectural E4 certification. This patch does **not** add a new import-only renderer or mutable singleton. |
| Save baseline and edit classification | `prismDocument.createSavebackProof/compareSavebackProof`, `prismCapabilities` | Graphitix-only dormant styles have a separate `graphitix-local-differences` disposition. The existing mixed native/local conflict is **necessary with the current proof protocol**: after native writeback `prismDocuments` promotes the entire current owner snapshot as the new Prism baseline, inadvertently absorbing unsaved local history. Retained this fail-closed block pending a versioned dual-baseline transaction/refactor. Native-only and local-only paths are independently tested. |
| Native field patch | `prismWriter.collectGraphStyleEdits`, `prismCodec.patchGraphStyleFields` | Pie `borderColor/borderWidth` are editor slice-divider fields, **not** the Prism outer-perimeter fields. Removed the unsafe aliases at both writer and codec boundaries. They now reject native save; certified `outerBorder*` controls remain separately mapped. |
| Source-preserving commit | `prismWriter.preflight`, archive ZIP member signatures/hash checks/readback | Tests verify the unmodified source bytes for no-op/local-only changes, independent native axis modification, unchanged unrelated ZIP members and rejection of unsupported edits. No policy or error handling was relaxed to force a save. |
| Original Prism E5 | Prism desktop application | Not available. Successful binary preflight and Graphitix readback are **not** evidence that the generated file was opened/saved/reopened in Prism itself. |

## Historical implemented changes and evidence (initial 20 November artifact)

### 1. Zero-source Prism archive: preserve an unsupported inventory (GTX-002, partial)

The shared importer now returns an inspection result instead of throwing when `document.sheets.data` has no editable entry. It includes the original graph order, graph UUIDs, input dataset IDs, plot/source lineage when resolvable, independent native analysis descriptors, notes and an explicit *unsupported* reason. An analysis/document-only archive receives a document-level unsupported entry. No native observations or statistical outputs are synthesized. Direct **editable** import is still rejected because no source owner can be established; unsupported inventories are used by the welcome import-plan inspector and existing limitation notification.

Regression: create both graph-only and analysis/document-only ZIPs by removing data-sheet members from a genuine Prism project; verify independent inventory, unsupported flags, absence of source binding/editable presentation, and fail-closed editable entry. No change to persisted source bytes or fake Graphitix owner.

**Still required:** open the original `portfolio-grid-lines` project, confirm the welcome dialog shows the native inventory in Chromium, and decide whether a richer read-only native graph preview is warranted without adding an unsupported Graphitix graph type.

### 2. Dormant Box styles reveal a broader saveback-proof defect (GTX-009, initial diagnosis; implementation superseded above)

`prismCapabilities` already classifies `summaryGlobalStylesByType`, `summaryStylesByType` and other inactive graph-type history as Graphitix-local. `prismWriter.collectStateChanges` keeps these changes separate from native edits, and a local-only Prism preflight correctly returns byte-identical original data.

**The combined edit is currently unsafe even though the binary writer could patch the native field.** `js/main/prismDocuments.js` constructs each post-save `savebackProof` from the *entire current owner payload*, including unchanged Graphitix-only preferences not serialized into Prism. `promoteBaseline` then replaces the original proof. If a mixed native/local save were admitted, the local difference would disappear from subsequent comparisons: the source contains only the native edit, but the proof claims the local preference is part of the newly saved baseline. The UI may later mark those unsaved changes as saved. Independently, `savePolicyFor` and `saveFormatPrompt` conflate the local-only policy with a mixed transaction and could incorrectly tell the user that the native file was unchanged.

**Decision:** retain `native-and-local-differences` as a genuine conflict until one shared, **versioned dual-baseline protocol** makes source-native fingerprints and unsaved Graphitix-local owner fingerprints independent. It must cover `prismDocument` proof construction/comparison, `prismWriter` plan and value readback, `prismDocuments` journaled baseline promotion/dirty coverage, UI save policy, recovery and old `.graph` files. Only then may native edits be committed while local-only changes remain explicitly unsaved. This is an architectural fix, **not** a permissible one-line conflict deletion.

Regression on a genuine native Box fixture now proves (1) local-only edits produce a byte-identical no-op, (2) local+native edits produce no candidate and are rejected with an explicit mixed-save conflict, (3) a native-only axis edit changes the intended Prism graph member and preserves all other ZIP members, (4) an unsupported native field is rejected. The original grouped individual→Bar Chromium + Prism E5 behavior remains open.

### 3. Pie divider/perimeter identity (GTX-008, data-integrity hazard mitigated)

The Pie renderer's `borderColor` and `borderWidth` represent slice-divider appearance, while `outerBorderEnabled`, `outerBorderColor`, and `outerBorderWidth` are separate native perimeter controls. The previous codec had aliases that could save a slice-divider edit into an unrelated perimeter or inner-border native field. The alias has been deleted. Both codec and writer preflight reject divider edits with a clear, independent field-mapping error; they do not generate a candidate Prism file. Native outer-perimeter field baselines remain readable and available.

Regression: original native Pie fixture with perimeter off, read-mapping checks for both field classes, direct patch rejection, full saveback-preflight rejection. **Still required:** establish the true Prism slice-divider encoding by independent source edits; define any needed old `.graph` state migration; then genuine native E5 roundtrip. Until then, unsupported edits are intentionally blocked.

### 4. Box recovery test dependency (GTX-044, harness-specific)

The standalone Node harness loaded `box.js` without its required shared Cartesian-axis presentation module. This was a test-bootstrap failure (`fromControls` missing), **not** proof of a production Box ownership defect. It now loads the production dependency first and passes the existing native-parameter/forged-results/isolation assertions. Other GTX-044 suites remain unverified.

## Historical issue triage after initial audit

| Priority | Issue(s) | Current decision |
| --- | --- | --- |
| P1 | GTX-001, GTX-010, GTX-016/018 | **Architectural E4 gate.** Require canonical owner/source/numeric semantics and native plot/row identity across all supported components, not a family-by-family Prism painter fork. No blanket parity claim. |
| P1 | GTX-003 | **Next native-write hardening gate.** Path classification and `createFieldLens().representability` still need fully typed, profile-specific *value-level* representation and source-field authority. True mirrored-record precedence depends on native state. Do not add a permissive whitelist to bypass the codec; build conflict fixtures and reject unproved fields. This is a substantive codec/capability refactor, not a safe one-line edit. |
| P1 | GTX-002 | **Inspection fixed; native-only UI verification open.** No claim that graph-only archives are editable. |
| P1 | GTX-005 | **Safe multi-source rejection verified** on a controlled foreign-UUID fixture. Original reported lost-occurrence behavior and correct editable multi-source projection remain open. |
| P1 | GTX-008 | **Unsafe native overwrite prevented.** Divider encoding/legacy migration/E5 open. |
| P1 | GTX-009 | **Historical initial blocker.** The versioned native/local proof and coordinator contract were implemented in the follow-up above; broader browser and E5 certification remain open. |
| P1 | GTX-004, GTX-011, GTX-013–015, GTX-017 | Existing roadmap/fixture-dependent graph identity, analysis ownership, reference numerics and computed lineage; not repaired or newly certified by this patch. |
| P2/P3 | GTX-051, GTX-052, GTX-044 | Flipped/log/PZFX writer certification, selected-sheet application trace and remaining Jest/browser suites remain open; only the Box standalone dependency issue was fixed. |

The complete live register remains `issues.txt`. Defects outside the Prism import/native-save boundary were intentionally not changed. The active compatibility gap register remains the sole place for missing Prism-only plot and statistical features.

## Historical regression execution — 20 November artifact

**Passed** (dependency-free Node/native fixture):

- `npm run test:prism:boundaries` (both new suites and recovered Box harness).
- `scripts/test-prism-binary-contract.cjs` — 34 checks.
- `scripts/test-prism-import-integration.cjs`.
- `scripts/test-prism-physical-column-mapping.cjs` — seven checks.
- `scripts/test-prism-numeric-saveback.cjs` — 21 checks.
- `scripts/test-prism-regression-1715.cjs`.
- `scripts/test-prism-semantic-graph.cjs`, `test-prism-semantic-relations.cjs`, `test-prism-semantic-fields.cjs`, `test-prism-semantic-projection.cjs`.
- `scripts/test-prism-xy-owner-projection.cjs`.
- `scripts/test-prism-project-import-cache.cjs`.
- `scripts/test-prism-import-canonical-boundary.cjs`, `test-prism-cartesian-frame-normalization.cjs`.

**Not certified:** installed Jest or Node Playwright (archive has no `node_modules`), full UI Chromium owner/edit/reopen test, original Prism E5 open/save/reopen, Electron, the external atlas-dependent script, and source/derived edit recomputation in every graph family. Do **not** interpret a passed binary test as full native application compatibility.

## Historical recommended work package (superseded by current-state supplement)

First run the current Prism ownership/source-save E4 Chromium contracts, including two same-family owners, an imported-versus-new ordinary edit and fresh-page `.graph` reopen. Fix an actual canonical owner discrepancy at the shared publication boundary. Next design GTX-009’s dual-baseline source/owner transaction and GTX-003 as **typed capability/codec authority refactors**, using source-hashed native conflict fixtures, version/record profile checks, independent value encoders, invalid-value rejection and explicit local-dirty state after native promotion. Finally perform original application E5 on one high-information rich-XY project and one mixed project. This sequence preserves the user's existing active roadmap and avoids dozens of low-value per-property guesses.
