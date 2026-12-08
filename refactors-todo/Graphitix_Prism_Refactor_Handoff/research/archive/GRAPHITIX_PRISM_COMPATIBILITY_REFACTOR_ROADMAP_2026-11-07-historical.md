# 2026-11-13 — Profile-likelihood for Prism dose-response (4PL): numerical and lifecycle acceptance

**New validated capability:** the previously unsupported 4PL profile-likelihood parameter CI is now calculated using the **existing shared nonlinear extra-SS F driver**, not a second model-specific confidence formula. The model adapter maps coupled `Top > Bottom` onto independent bounded coordinates, permitting a true fixed Bottom, Top, LogEC50 or HillSlope during each refit. Existing 4PL multi-start remains the fast default and only initializes the candidate optimum when an expensive profile is explicitly requested. All profiled endpoints are reoptimized with the shared bounded LM solver and must satisfy convergence and SSE checks. Confidence level, method and computed limits remain owner-specific and survive `.graph` reopen. EC50 limits are valid monotonic transforms of LogEC50; Span is not inferred from marginal intervals.

**Independent source tests:** `scripts/test-prism-atlas-4pl-profile.cjs` calculates two groups in `drug-response.prism` and `multiple-graph-types-merged.prism` from native *source* data and validated parameter starts; compares four fitted estimates, eight CI endpoints, EC50 and SSE per group against saved Prism numbers as independent test-only oracles. Each interval differs by much less than 0.02 reference units. Synthetic tests cover 99%, scaling, negative Hill slopes, perfect-fit refusal, robust-method refusal, source changes and unchanged default Wald mode. The existing one-phase decay profile remains numerically unchanged. Seventeen selected Node suites passed.

**Browser owner acceptance:** `scripts/test-prism-atlas-4pl-profile-browser.py` passes on Chromium: two native linked Scatter owners, both 4PL profiles available, source X and Y edits triggering changed profiles, recomputed result consistency, and `.graph` reopening with same values. No user-supplied Prism saved result is imported. The older comprehensive drug-response browser harness did not finish in this isolated environment, so it is not claimed passed.

**Performance/baseline gate:** `scripts/benchmark-nonlinear-profile.cjs` (Node v22.16.0, five repetitions after warmup) measured median 209.22 ms ordinary 4PL vs 313.05 ms opt-in profile for 27 synthetic observations. `ml-levenberg-marquardt` could not be benchmarked because npm registry was inaccessible; **do not migrate** the numerical backend without a separate, independently validated speed/accuracy comparison. Other exotic nonlinear methods and installed Prism E5 read/write remain unverified. This assessment supersedes previous statements that Prism 4PL profile limits must be unavailable.

# 2026-11-13 — Shared nonlinear profile-likelihood parameter intervals: native Prism numerical parity

**Functional improvement:** The shared ordinary nonlinear least-squares engine now computes asymmetrical **95% profile-likelihood parameter confidence limits** on demand, using one-parameter-fixed constrained refits, the original nonlinear objective and the extra sum-of-squares F(1, residual-df) threshold. It uses exactly the existing bounds/fitter, **does not** interpolate Prism's stored results, and preserves normal covariance intervals as the fast default. The curve's 95% confidence band is a distinct, unchanged Jacobian/covariance calculation. The parameter CI selector is persisted as owning Scatter analysis state and survives `.graph` archive reopening with tab-isolated results; native `confidence-bands.prism` maps its strictly verified Prism parameter method to this shared selector. Half Life and Tau bounds follow monotonic transformations of K's profile endpoints (Span CI not inferred).

**Independent acceptance:** the native fixture `confidence-bands.prism` has 37 original Y observations, 13 X rows, 3-parameter one-phase decay ordinary LS (K>0). Graphitix numerical 95% intervals are within 0.02 for Y0/Plateau and 2e-5 for K versus Prism's saved results, examined by test code *only* as an independent oracle. Source-edit recomputation and `.graph` serialized state + reopened profile limits pass in real Chromium; 14 selected Node suites pass. Opt-in 37-observation profiling takes approximately 100 ms on this environment versus no constrained-refits for default covariance intervals. Synthetic tests cover F threshold/df, 99%, scale invariance, second decay-family model, perfect fits, robust-fit rejection, and portable summaries. Refits skip unnecessary covariance calculation. **No saved Prism statistical results are ever imported as Graphitix calculations.**

**Explicit boundary:** the specialized dose-response 4PL optimizer remains a separate fitting implementation and does not yet accept profile-frozen parameter refits. When profile intervals are requested for that model, Graphitix marks them **unavailable** rather than relabeling Wald confidence limits. See `issues.txt` for the larger optimizer-consolidation refactor. Additional complex nonlinear models, native Prism E5 writeback and original-PNG pixel parity remain unverified. The user-excluded entered-limits tables are unchanged. Details: `research/PRISM_PROFILE_LIKELIHOOD_PARAM_INTERVALS_2026-11-13.md`.

---

## 2026-11-13 — Native Prism confidence-bands one-phase decay reproduction

- Independently verified the `confidence-bands.prism` XY graph as **one source series with 37 individual Y observations in 13 X rows**, one fitted-curve plot and one 95% confidence-band plot. The existing import previously rendered only 13 averages because the native point plot was interpreted as a summary. A bounded presentation override now preserves individual observations.
- Added a strict native **one-phase decay, unweighted ordinary least squares, individual-replicate** parameter-only recipe gated by native source/analysis/plot UUID lineage, equation, optimizer settings, automatic starting values and confidence-band settings. Reuses the existing Scatter optimizer, covariance-based nonlinear band engine, owner session and result publication. Prism's saved numerical fit results and confidence band coordinates are *not* installed in Graphitix.
- Real Chromium verifies 37 rendered points, the fitted curve, its 95% band, numeric fit/SSE against independently Prism-authored values, source Y edit triggering recalculation, and correct results after `.graph` archive save/reopen. The fitted SSE differs from Prism by only 0.000045 and the first confidence-band half-width by approximately 0.00017.
- Native **profile-likelihood parameter confidence limits are not reproduced**; the independently validated 95% **curve confidence band** uses Graphitix's existing covariance-based propagation. The two concepts must not be conflated. The deliberately unsupported input tables with explicitly entered error values remain unsupported.
- `scripts/test-prism-atlas-one-phase-decay.cjs` verifies 11 negative native parameter mutations, and `scripts/test-prism-atlas-one-phase-decay-browser.py` exercises the real owner. The older drug-response browser harness did not complete in this isolated run; existing drug-response and 14 other Node regression suites passed. Native Prism application save/reopen (E5) and pixel-level visual parity are still unverified.

# 2026-11-13 — Computed-primary graph ownership (native Prism chain)

**Verified structural correction:** `drug-response.prism` now imports two independently
configurable Scatter graph workspaces that share one canonical editable Raw dataset.
The second owner binds directly to a read-only `LOG10(X)` **primary** computation,
with no redundant editable Raw AG Grid and no second transformation DataView.
The source-bound descriptor survives source edits, tab switches and actual `.graph`
archive-save/reopen, rebuilding the displayed values through the existing engine.
One Residuals and one Residual QQ view retain stable identities after repeated
regression, and the existing 4PL engine recomputes its two curves. Both X and Y
raw edits propagate correctly. Native Prism fit coefficients/SSE are read by the
external Python test only; computed curves are strictly Graphitix results.

**Measured gates:** existing `test-prism-atlas-derived-xy-browser.py` now enforces
one computed primary, strict read-only, one diagnostics pair, two fit SVG paths,
Prism numerical coefficients/SSE (Bottom tolerance ≤0.02), an X edit, a Y edit,
and `.graph` reopened owner data. `test-computed-primary-contract.cjs` checks
canonical source, invalid recipes, unauthorized computed edits, and stable results.
The existing linked-dataset and Prism source/analysis Node suites pass.
No native Prism Open/Save As E5, full reference-PNG E3, or general X/Y arbitrary
recipe support is claimed. The intentionally unsupported odds-ratio table remains
unchanged. No native Prism original projects are redistributed.

**Next acceptance:** multi-family native plot presentation fidelity and broader
parameter-only analysis recipes; independent Chromium same-component and data
volume benchmarking remain prudent. Do not create another transform engine or
materialize Prism saved fit results as Graphitix calculations.

# 2026-11-13 milestone — independently recomputed Prism log-agonist 4PL curves

**Implemented (bounded, supported model):** Prism native `log(agonist) vs. response -- Variable slope (four parameters)` now maps its **parameters only** to the existing Scatter 4PL engine on the `LOG10(X)` derived graph. Two Graphitix-computed curves are rendered from the original Y replicates and per-series automatic initial guesses; source edits recalculate them. Actual Chromium verified two owner-isolated graphs, two trend paths, offline numerical agreement with Prism's saved values, raw-edit-dependent fit changes, and `.graph` reopening. The independently copied project with stale automatic-guess UUIDs is supported only by a strict original-order/index/title remap. **Profile-likelihood CIs are not computed or imported**, and E5/native Prism writeback and PNG pixel fidelity remain open. External native reference projects are never distributed. See `../research/PRISM_LOG_AGONIST_4PL_OWNER_RECOMPUTATION_2026-11-13.md`.

**Next highest priority:** generalize only verified native model parameter maps through the shared owner execution path; full cross-family E3/E4 and native writer E5, source-preserving unknown fields and profile-likelihood interval implementation remain separate acceptance gates. Do not build a second optimizer or measure success by field counts.

---

# 2026-11-13 milestone — first source-linked Prism analysis-derived XY graph (partial)

**Implemented and independently verified:** The original drug-response Prism project now imports its raw graph and a *separate* Scatter graph computed from the original XY observations through a parameter-only native `LOG10(X)` recipe (Y unchanged). Both owners share one canonical source identity; computed AG Grid data are read-only and update after editing Raw data. The native fit plot instances are recognized but explicitly **not** imported as valid Graphitix fits or computed values. The two original graph names are preserved. Atlas checks prove 11 Prism-original transformed X values, unchanged Y replicates, two plot-owner identities and five rejected invalid profiles; browser verifies actual rendering, two tabs, source edit and `.graph` reopening with the selected derived view. See `../research/PRISM_ATLAS_DERIVED_X_GRAPH_2026-11-13.md`.

**B1/B3 are NOT complete:** The two transformed graph adapters are partial; nonlinear log-agonist 4PL parameter mapping and recomputation (including confidence-method restrictions), rendered graph geometry parity, native source writeback E5, and larger same-component/large-data performance remain open. The two intentionally excluded odds-ratio entered-error graphs are unchanged. **Next structural priority:** validate the exact nonlinear model and fit options against independently saved Prism *oracle* values, then use the existing Scatter owner regression engine to compute curves and invalidation. Never import Prism numerical results as Graphitix calculations. No new Prism originals required yet.

---

# 2026-11-13 execution update — owner-scoped statistical recomputation

The shared computed-result lifecycle now includes **Scatter residual/QQ regression replay**, alongside previously verified Heatmap correlation and Histogram frequency-table regeneration. Source-revision checks, existing Scatter async owner tokens, and batched draw scheduling avoid late writes and redundant fits. Real Chromium also verifies same-component A/B isolation, preserved selected AG Grid diagnostics, and `.graph` reopen for the Scatter example. This is a cross-component Graphitix execution improvement, **not** a completed Prism derived-analysis importer.

**Next architectural gate:** bind original Prism analysis UUIDs to supported **parameter-only** computed dataset recipes; start with native drug-response raw → `log10(X)` (Y unchanged) → 4PL fit, two independently configured graphs, and source-edit/reopen equivalence. Never import Prism saved calculated values as Graphitix results; preserve unsupported profile-likelihood options explicitly. Do not create another scheduler, duplicate the transformation engine, or weaken strict owner isolation. B1 independent atlas rendering, B2 installed-Prism E5 and B3 numerical oracles remain incomplete.

---

# 13 NOVEMBER 2026 — SHARED ANALYTICAL RESULT PUBLICATION (NEXT INCREMENT)

**Implemented, deliberately bounded:** Heatmap correlation matrices and Histogram frequency tables now use the **same owner-local read-only result-publication contract** as existing replayable DataViews. Each result has a stable computation identity, parent revision, immutable matrix and ordinary `.graph` restoration. Original component engines still do the mathematics. On source modification, invalidation schedules the owning engine (Heatmap/Histogram); it republishes the same result rather than generating duplicate tabs. Scatter residual/QQ tables now use this same publication contract, but its *automatic regression re-execution* is **NOT** done: result views remain stale until valid source/parameter-bound recomputation. No second statistics engine or Prism-specific derived data store has been added.

**Verified:** 11 new Node contract tests; prior deterministic replay/linked-source and 8 atlas/prism regression scripts; real Chromium Heatmap source edit→correlation rebuild→read-only→`.graph` reopen, and Histogram AG Grid source edit→frequency rebuild→read-only→`.graph` reopen. The E4 test uses the actual `archive-save` snapshot policy. No original Prism result values have entered Graphitix calculations. Jest/Node Playwright/Electron/native desktop Prism were not run; no native writer permissions changed. Evidence: `../research/COMPUTED_RESULTS_OWNER_PUBLICATION_2026-11-13.md`.

**Highest-priority open architectural work:** reusable owner/source-revision-bound *execution* of the Scatter/Line/etc. statistical engines, original Prism analysis-parameter translation, and the independently authored `drug-response.prism` raw→X-log→nonlinear-fit→second graph chain. Do not count stable result publication as completion of automatic scientific-analysis recomputation or native Prism compatibility. Preserve strict owner isolation and re-open fidelity.

---

# IMPLEMENTED SHARED COMPUTED-DATA CONTRACT — 13 NOVEMBER 2026

**Actual user-facing gain:** existing AG Grid transformation output tabs are now read-only and automatically refresh when editable Raw data change; retained AG Grid statistical outputs invalidate when their computation becomes stale. The same source-replay logic applies to inactive linked workspaces and `.graph` restore. Real Chromium verified original Prism-authored Box source 200→207, computed `+3` 203→210, and a `.graph` reopen preserving the selected computed read-only view. 15 targeted pure-Node contracts pass. **No programmatic import of native Prism results.**

**Scope / outstanding contract:** the ordinary Scatter/Line/Heatmap statistical engines are *not universally registered for automatic re-execution after upstream source changes*. Stale computed result tables are guarded against being mistaken for current ones, but automatic regeneration of every kind of residual, QQ and correlation table remains OPEN. The user-requested Prism `drug-response.prism` source→log X→4PL→two independently configured graphs is **not yet imported**. Next structural milestone is an owner-scoped reusable computation dependency/execution layer, not another copy of the existing math transform code. Preserve both AG Grid result views and independently configured workspace tabs. Do not represent any unexecuted Prism fit as Graphitix-computed.

Evidence: `../research/DERIVED_DATA_READONLY_REPLAY_2026-11-13.md`; `scripts/test-derived-readonly-propagation.cjs`; `scripts/test-derived-readonly-browser.py` (requires atlas externally). The older atlas property counts remain unchanged by this release.

---

> **NEW 12 NOVEMBER 2026 — TYPED NATIVE SOURCE-TO-OWNER CONTRACT:** A Prism-authored `timeSpan` XY source was not plotted because the native `.prism` CSV uses elapsed clock strings, while the independently Prism-authored PZFX uses hours. Shared source modeling now creates source-preserving numeric-hour X coordinates for the verified Prism profile; the Line owner renders a real SVG, formats its clock ticks, and retains that descriptor through actual `.graph` serialization/reopening. Original native cell strings and unknown source versions are never silently altered. The current Chromium harness reaches Line, Scatter and Box SVG graphs but **does not establish whole-image PNG parity for three families**; B1 is still open, and the Line original's shaded region/annotations remain visibly missing. The active highest-impact architecture objective is typed native source semantics **plus shared plot/annotation/geometry projection across supported families**, not one-off tick fixes. Evidence: `../research/PRISM_ATLAS_NATIVE_TEMPORAL_X_E1_E4_EVIDENCE_2026-11-12.md`. B2 installed Prism E5 and B3 live parameter-recomputed analyses are not complete. Entered-uncertainty odds-ratio input is deliberately excluded.

> **NEW E2/E3/E4 EVIDENCE — 12 November 2026:** A real Chromium run against the original Prism-authored rainbow project now verifies **one cross-cutting plot-role error and its correction**: grouped `y_single` Strip graphs use **category-level mean bars**, not one per-dataset mean. The verified profile-specific native plot signature and shared owner presentation contract preserve the original 20 observations and recompute the four Prism category means (343.6, 314.4, 464, 617.2) through the existing Graphitix Box engine. The real `.graph` checkpoint/serialize/parse/restore path recreates the four bars in a *new owner*. The same native signature appears in the independent merged project; the grouped-bar project is the negative control. **B1 is NOT COMPLETE:** these are two correlated Strip graph occurrences, not three independent graph families; multi-Box-tab isolation, full image parity and other graph-family E3/E4 are pending. See `../research/PRISM_ATLAS_CATEGORY_MEAN_E3_E4_EVIDENCE_2026-11-12.md`.

> **LATEST SOURCE-SEMANTICS CORRECTION — 12 November 2026 (authoritative):** The user has deliberately excluded Graphitix support for **pre-entered uncertainty / estimate + error or limit** input tables. The atlas's two odds-ratio/forest views use this explicitly unsupported data shape and **MUST NOT** trigger a new Graphitix table/editor or renderer project. Their original Prism data, graph binaries and source relationships must remain preserved and inspectable read-only. Independently authored Prism native/PZFX pairs demonstrate a critical codec distinction: `y_high_low` native `data.csv` stores *offsets* from the estimate, while PZFX `YFormat="upper-lower-limits"` stores *absolute bounds*. A version-bounded read-only display projection and shared source-shape descriptors now preserve that distinction; see `../research/PRISM_ENTERED_LIMITS_FORMAT_EVIDENCE_2026-11-12.md`. **This is E1 source-format improvement, not support for those graph families.** B1's E2–E4 graph-compatibility priority remains the 40 supported-source atlas graphs; the other two unsupported graphs are analysis-derived and require genuine engine recomputation. No additional Prism files are presently needed.

## 0A. Non-negotiable input-scope decision and a more ambitious format model

### What Graphitix deliberately will **not** implement now

Prism can accept previously calculated standard deviations, SEM, confidence limits, arbitrary error magnitudes and odds-ratio bounds as **input data**. Graphitix's current input model is based on observations/replicates, and the user has **chosen not to add** a second, precomputed-uncertainty input model. Consequently:

- `y_high_low` / PZFX `upper-lower-limits` (the attached odds-ratio project), `y_plus_minus` / PZFX `low-high`, `y_sd_n`, `y_se_n`, `y_cv_n`, and their supported recognized relatives are **read/preserve/inspect-only**. They must never be flattened into invented replicate rows, silently converted to standard Box/Scatter editable tables, interpreted as statistically recomputable, or patched as writable source datasets.
- Both odds-ratio atlas graph variants, including the log-axis version, are **expected unsupported** because their source-input schema is not a supported product feature. **Remove “implement odds-ratio/forest renderer” from the active B1/B4 acceptance criteria.** Do not divert engineering time to it. Source-preserving retention and correct limitation reporting are required; Graphitix graphical reproduction and editability are explicitly not required until the user changes scope.
- Unknown transport encodings, flags or profile variants remain opaque and read-only. The [version omitted] offset-to-absolute native CSV presentation is **not** license to apply the same conversion to older/newer unverified Prism formats.
- Prism saved statistical output is never imported as computed Graphitix data. Even when a Prism result sheet can be shown as native reference, only supported original analysis parameters may drive *new* Graphitix calculations.

**Important separation of success metrics:** (a) *lossless project preservation*, including unsupported Prism-only assets; (b) *semantically correct read-only inspection*; (c) *Graphitix supported-source graph import and rendering*; (d) *editable/savable native roundtrip*; (e) *independent Prism open/Save As/reopen certification*. Never count the first two as proof of (c)–(e), and never count deliberately excluded input types as work required to achieve (c).

### Ambitious native interoperability architecture — prioritized structural breakthroughs

The existing `prismDocument`, `prismBinary`, `prismSourceModel`, `prismGraphSemantics`, `datasetPresentation`, `tableImport`, per-component session owners and `prismCapabilities` → `prismCodec` → `prismWriter` chain are the **only authorities**. Extend those contracts, not a parallel Prism parser, mutable Prism state store or universal replacement chart renderer.

**P0-A. Full-project, transport-aware, lossless *semantic source graph*.** Model every native table and result sheet by original sheet/table/dataset UUID, physical storage encoding, logical data-role shape, row/replicate/upper/lower/flag semantics, member provenance and source profile. Record plot occurrence UID + dataset fenID, graph ownership, result view, native analysis dependence, floating annotations and layouts. Keep the original container members/unknown bytes source-bound and opaque. Verify native `.prism` vs `.pzfx` *logical* equivalence only where independent paired evidence exists; they can differ in physical encoding. For unknown shapes, preserve original and decline editable mapping. Use a product-neutral immutable semantic view but do not create a second in-memory data owner. **Acceptance:** all 11 atlas projects indexed with precise known/unknown per object; typed source-schema receipts; source/graph/analysis UUID joins without label guesses; native vs PZFX value agreement for the independently evidenced `y_high_low` pair; source-cell/original-member identity retained; no unsolicited stats import. The current odds-ratio evidence is a validated narrow step, not completion of the broader source graph.

**P0-B. Cross-family *graph scene semantics* through current rendering owners.** Decode and bind the graph's drawing/plot occurrence layers, plot role (point/summary/bar/line/error), series order and visibility, axis/frame/ticks/grids, physical graph dimensions and padding, legend object order, typography, text and annotation object ownership, fill/pattern/opacity and layout references as *shared source-bound properties*. Separate native coordinate spaces and style inheritance from component-local controls; unknown units and inherited settings are explicit, not guessed. Use existing Line, Scatter, Box, Grouped and Strip renderers—**no new scene-engine rewrite**. **Acceptance:** ≥3 genuinely different supported graph families (including non-XY) improve *the same semantic property class* with independent Prism PNG references; full data/plot style owner-state E2, SVG geometry E3, and two same-component tabs plus `.graph` reopen E4. Include graph variations already in the 11-project atlas; reject a fix that changes a single checkbox but not cross-family fidelity.

**B1 evidence gained, not promoted:** the category-summary case now proves original native source → owner `prismGraphPresentation` → actual category-centered SVG and recomputed means → real `.graph` reopen for one Strip graph, and validates the repeated original occurrence in the merged project. The next promotion must target **genuinely different plot families** and a common property class, not another mode or single-repository fixture. Record independent image comparisons without claiming raw PNG parity across different viewports.

**P0-C. Systematic independent visual lab, not only classification.** For each of the 40 source-supported atlas graph variants, register exact native graph UUID, plot occurrence identities, source table format, matching Prism-exported PNG SHA and screenshot dimensions. Capture Graphitix owner SVG at a defined viewport/font profile; measure plot count/visibility, frame rectangle, marker/line/error geometry, labels/legend and annotations separately from antialiasing. Store explicit mismatch reasons and cross-family clusters. Source classification E1, owner E2, independent render E3, reopened E4 and installed Prism E5 are distinct; **don't report `40/44 importable` as rendered parity**. Prioritize failures by number of affected supported graphs and property families, not byte-field counts. Cases missing an unambiguous PNG remain uncertified, not presumed correct.

**P0-D. Native analyses as parameter recipes and dependency DAG.** Start with the atlas's nine existing native analysis definitions. Map exact native source UUIDs, exclusions, transform order, model/equation, constraints, weighting, confidence, fit options and analysis outputs to owner-scoped **parameter-only** recipes, through the existing engines. Only support a method once Graphitix can recompute from original observations. Maintain per-owner generation/invalidation for derived datasets and graph variants; two tabs from the same source must not share mutable result caches. Compare computed numerics to saved Prism values **only in a separate offline oracle**. Target descriptive, row/column statistics and genuine transform + regression pipelines before obscure bespoke methods. **Acceptance:** native parameter import → user Calculate → Graphitix result → independent numerical oracle → source-edit invalidation → saved/reopened `.graph` E4. A decoded native result sheet alone never qualifies.

**P0-E. Transactional native writeback on *certified supported scopes*.** Compile source-bound semantic edits through the existing strict field registry and native writer only after validating version, graph owner, plot object, source table shape, field range, binary record span and alias/mirror dependencies. Use immutable source revision preconditions, conflict detection, reversible patch plans and unchanged-member SHA comparison; negative tests must cover stale graph/data, duplicate plot labels, derived analyses, unsupported `y_high_low` and unknown profiles. Build on the existing four candidate graph edits, never automatically authorize odds-ratio edits or merge pasted native results. **Acceptance:** ≥2 supported graph families with independently verified multi-property edited projects, real Prism **Open → Save As → Close → Reopen** E5, untouched members byte-for-byte and Graphitix `.graph` E4. Until E5, candidate editor stays experimental / not publicly enabled.

**P1-F. Version/transport/layout release matrix.** Build explicit, evidence-based adapters for old `.pzfx`, modern `.prism`, layouts/panels, native graph variants, external display fonts, compressed Zval and future Prism versions; do not infer compatibility from a loose version string. Track per-format/member/profile `read / preserve / inspect / render / edit / stats / native-write / Prism-validated` capability separately and maintain opaque passthrough for unsupported members. Request a *new* Prism file only for one specifically documented missing version/profile or a truly impossible certification test, not because another toggle was discovered. Original atlas projects always stay outside redistributed programs.

### Next coding batch — prioritized for measurable user impact

1. **Immediately:** achieve true owner E2, independent PNG E3 and `.graph` reopen E4 on the already supported XY/Column/Grouped/Box/Strip subset. First select a failure cluster shared by ≥3 native families and implement one normalized property class end-to-end. No more graph-family inventory loops unless needed to explain a concrete user-visible error.
2. **In parallel:** finish B3 native analysis parameter recipe execution (not saved results), and move the existing safe B2 compiler toward real installed-Prism E5 certification on supported-source graphs.
3. **Then:** expand multi-graph/layout and cross-transport coverage, especially the original 11 `.pzfx` siblings, table/graph/analysis source relationships and native text/annotation/layout models. Keep odds-ratio/entered-error tables source-preserved and inspect-only; their renderer/editor is **not** on the critical path.

**Hard stop conditions:** if new work only adds decoded fields, test fixtures, or inventories without a newly correct supported graph, original-parameter statistic, safe native edit or reopened owner behavior, stop and redesign the shared semantics. After every batch, update the exact supported/unsupported denominators, source family, concrete user workflow, E1–E5 evidence, changed files and issue ledger. Never silently widen the product input model.

---

> **NEWEST ENGINEERING CHECKPOINT (12 November 2026, after first atlas batch):** Native read classification mismatches are now **zero** in the 44-graph corpus: 32 native-family-aligned + 8 series-component-aligned; 4 remain **explicitly unsupported**. The 924-field before/after matrix identifies 149/149 independently authored native plot-instance/dataset IDs and verified two-step transform/regression source ancestry in two derived graphs. Crucially this is **source-model E1 success, not Prism rendering, owner-reopening, recomputation or native write certification**. All 11 projects and original PNGs are available already. The next milestone MUST deliver an actual multi-family E2/E3/E4 improvement and owner-recomputed statistical analysis, not another round of header-bit classification or a wider inventory. The candidate writer remains E5-uncertified. Authoritative details: `../research/PRISM_ATLAS_NATIVE_SOURCE_MODEL_2026-11-12.md`.

# Graphitix ↔ GraphPad Prism: ambitious semantic interoperability execution roadmap

> **IMPLEMENTATION UPDATE — 12 NOVEMBER 2026 (atlas B0/B2 first batch).** The independently Prism-authored atlas is now available and is the default evidence corpus: 11 native projects / 44 native graph binaries / 45 Prism PNGs / 9 analyses. The actual uploaded baseline vs updated program shows **14 group-bar graph-type read repairs** and drops native-family mismatches from **16 to 2**; the B0 property-level matrix covers **660 project/graph/field records**. A strict common offline semantic edit compiler has **four Prism-authored two-field native candidates across bar, box and XY series** (62 internal checks; E5 **not certified**). One real descriptive analysis matches **eight** Prism saved numerical values by recomputing with Graphitix's engine (live parameter import not yet mapped). See `../research/PRISM_ATLAS_B0_IMPLEMENTATION_EVIDENCE_2026-11-12.md`. **Do not request new XY/Column/Grouped/Box atlas projects, restart axis flags or promote B1/B2/B3.** B1's multi-family E2/E3/E4 acceptance is still open, B2 remains experimental/disabled until E5, and B3's canonical owner/recipe integration remains open. Next implementation: cross-family plot occurrences/series visibility/annotation/spacing plus missing derived graph ownership, then real atlas PNG-to-render comparisons; reuse current native binaries and test-only Prism saved analysis values. The original specimen archive is not redistributed.


**AUTHORITATIVE ROADMAP — reset of immediate priorities, 12 November 2026**
**Source baseline:** `graphitix-SG04-independent-XY-grids-20261111-FULL.zip` (1,458 files; SHA-256 `de602eaadfb95a81d0251cbbd6700173fdc5c0d5250e7cb708ee2159743843a6`).
**Companion architecture contract:** `PRISM_SEMANTIC_GRAPH_CONTRACT_2026-11-11.md`.
**Execution truth:** `docs/development/prism-import-compatibility-progress.md`, not the number of previous patches or an outdated checkpoint heading.
**User fixture brief:** `../research/PRISM_HIGH_INFORMATION_FIXTURE_REQUEST_2026-11-12.md`.

> **NON-NEGOTIABLE OBJECTIVE:** Make Graphitix import native Prism projects with their original data, graph objects, layouts, styling and *analysis parameters* reproduced as faithfully as its supported features permit; let users edit those objects and safely write compatible native files back. Achieve this through a **small number of general semantic rules that work across graph families, transports and versions**. The goal is *near-perfect compatibility for explicitly certified scopes*, not a large inventory of records and checkboxes.
>
> **A successful implementation must change what users can actually open, see, edit, recompute, save and reopen.** Semantic models, field counts, source hashes, unit tests and documentation are enabling work—not the final deliverable. **DO NOT confuse an internal abstraction with compatibility.**

## 0. Executive correction: why this roadmap has changed

The SG00–SG04 work produced valuable foundations: an immutable, source-scoped semantic view, source/plot relationships, bounded native field provenance, common Line/Scatter XY projections, explicit legend handling, and independent X/Y grid import/rendering/recovery. Those fixes are legitimate. However, the later sequence increasingly became **one property → one decoder/projection → one regression**, which was precisely the incremental trap the program was supposed to escape. The new semantic implementation has not yet demonstrated large-scale *cross-family leverage*. It has not added an independently certified native writing capability, nor completed a newly reproducible statistics family. The recent browser exercises chiefly verified Graphitix's own interpretation, not Prism's original rendering.

**This is a priority reset, not a parser rewrite and not a claim that prior work failed.** Preserve working code and evidence. The next milestones must prove the generalization hypothesis, expose limits honestly, and deliver visible read/edit/write/stats workflows. If the model does not accelerate whole families of properties, **stop and change the model** rather than adding a larger collection of narrowly tailored wrappers.

### Stop doing these things

1. **STOP repeated tiny axis/checkbox/record-offset investigations** when a correct value is already decoded or the difference does not affect a current user workflow. No more A/B/C/D manual-axis-flag equivalence experiments without a *new observed failure*; the B/C `1` versus `9` cases have already been investigated. Do not spend another milestone on synthetic flag variations without a corresponding native visual failure or native write-safety question.
2. **STOP treating agreement between two Graphitix adapters as Prism fidelity.** They may share the same decoder. E1-vs-legacy agreement is useful as a no-regression check, not independent evidence.
3. **STOP inflating progress through counts** of PCFF objects, matches, fixtures, source anchors, new files, tests or refactor size. Report actual newly supported *user behaviors*, with independent denominators, and what remains wrong.
4. **STOP postponing writing and statistics indefinitely** behind endless visual styling investigations. Start SG06 with existing *proven* writer capabilities once two-family read/projection and preflight evidence are available; advance C09/SG08 in a separate lane now.
5. **STOP introducing secondary authorities:** no new native parser/source index/ZIP serializer; no new mutable graph-state store; no duplicate plot identity by label or series index; no statistics engine copying native numeric results. Reuse the existing owners.
6. **STOP silent best-effort conversions and guessed meanings.** Unknown versions, compressed `Zval` sources, geometry units, inherited modes, unsupported analyses, multi-source plots and unsupported graph families must be reported as unknown/partial/read-only—not declared supported.
7. **STOP requesting a new Prism project for each small property.** First ask for two or three **high-information, independently Prism-authored atlas projects** with native graphical exports and a few controlled paired saves. Use the large existing corpus for discovery; request additional files only when a named competing hypothesis or missing release profile requires them.
8. **STOP declaring milestones complete on offline Node or synthetic tests alone.** Native export→Graphitix visual evidence, same-type tab ownership, `.graph` reopen and native Prism Save As/reopen are separate acceptance gates.
9. **STOP 'cleaning up' component-specific code speculatively.** Audit siblings; prove the shared semantics and owner lifecycle; eliminate old code only when unused by import, reopen, legacy `.pzfx` and desktop paths. Log larger architectural refactors in root `issues.txt`, avoiding duplicates.
10. **STOP making broad “near-perfect Prism” or native-write claims from a narrow Prism PCFF graph profile.** Capability must be qualified by format, version, graph family, field family, operation and independent evidence level.

## 1. What is genuinely implemented today (do not rewrite history)

| Area | Established baseline | Missing proof/capability |
|---|---|---|
| SG00/SG01 native inventory and immutable semantic view | Existing corpus inspection and source-scoped semantic graph model | Inventory ≠ independent visual semantics; legacy PZFX joins and broader profiles remain uneven |
| SG02/SG03 relationships and field origins | Selected graph/plot/text/axis ownership and bounded PCFF field provenance | Full roles, compressed `Zval`, text runs, inherited styles, physical coordinate authority, multiple source tables |
| SG04 Line/Scatter read projection | Axis modes, visible legend/grid/frame, source-style conversion and independent X/Y grid rendering; selected same-type-tab `.graph` tests | Generalization beyond XY; independent native exported visual oracle; full Jest/Playwright/Electron scope; many graph properties |
| SG05 independent fidelity lab | Existing structural corpus/field audits and targeted browser checks | A reference corpus of *Prism-exported* SVG/PNG/PDF with field-level comparison and fail reasons |
| SG06 native writing | Earlier conservative `prismCapabilities` / `prismCodec` / `prismWriter` functionality predates this semantic refactor | No newly demonstrated cross-family semantic edit compiler; no new E5-certified multi-property editing workflow |
| SG07 / SG09 whole-project/versions | Some existing `.prism`/`.pzfx` readers and conservative preservation | Native multi-source graphs/layout composition, modern `MVGraph` and version-adapter coverage |
| SG08/C09 statistics | Existing parameter-only descriptors, independent engines and partial Box owner reconciliation | Imported recipe → normal statistics lifecycle → independent numerical oracle → `.graph` reopen is not yet complete |
| SG10 release | Targeted scripts/browser exercises, patch SHA checks | Full installed-dependency Jest/Chromium/Electron/native-Prism certification and user-facing scope matrix |

**Do not change historical completion accounting:** C00/C03/C10 are complete (**3/20 C checkpoints**); C09 is in progress. The older PR0–PR15 16/16 record is a *separate historical closure*, not broad native Prism compatibility. SG02/SG03/SG04 are partial; SG05–SG10 are not complete. The latest SG04.3 native X/Y-grid tests are structurally controlled/synthetic and do **not** constitute independent Prism-authored graph or writeback certification.

## 2. Hard architectural boundaries — one owner of each truth

| Truth | Required existing owner | Forbidden alternative |
|---|---|---|
| Original source cells and table normalization | `tableImport` + immutable native source table | Importing a saved Prism analysis result as source data |
| Native project/graph/table/plot identity and dependencies | `prismSourceModel` | A second source index, titles as IDs, array-position-based plot joins |
| Native decoded binary evidence | `prismBinary` + source-hash-bounded `prismGraphSemantics` / native field provenance | Another PCFF parser, unbounded raw Zval offsets, property name guessed from kind code |
| Editable source-neutral per-plot identity/presentation | `datasetPresentation` | A mutable Prism-only series registry or label-keyed source identity |
| Editable graph state, rendering, results and cache | Each component's owning session, with existing capture/restore/draw APIs | DOM/module-global active tab as durable truth or shared mutable tab state |
| Statistical analysis parameters and computation | `prismAnalyses` → existing component statistics engine | Imported cached numeric results; second Prism statistics engine |
| Native edit authorization, transaction and archive bytes | `prismCapabilities` → `prismCodec` → `prismWriter` | Parallel ZIP writer, string-path-only authorization, unbounded binary patch |
| Independent evidence and release claims | Existing audit/certification scripts, exact E0–E5 receipts | Self-comparison promoted to native equivalence or screenshot-only claims |

Any proposed improvement breaking these boundaries is a **STOP-AND-REPORT architecture issue**. Fix the owning abstraction before component-local patches. Preserve tab isolation even between two tabs of the same component; reopened `.graph` files must retain data, chart dimensions, all settings, statistical analyses/results and safe render caches exactly as permitted by existing behavior. Cached immutable native evidence may be source-shared; editable state may never be.

## 3. New critical path: three valuable capabilities, not ten sequential research exercises

**The next work is organized by shipped workflow and evidence, not by individual binary fields.** SG labels remain the architecture crosswalk; the immediate numbered batches below are authoritative for execution.

| Priority / lane | Immediate objective | Acceptance outcome that changes user behavior | Parallel? |
|---|---|---|---|
| **B0 (mandatory starting gate)** | Freeze baseline; prove independent test oracles and measure present fidelity on a representative atlas | Reproducible per-field, per-family **before** matrix; native references linked to exact source IDs | First, bounded; do not let it become an endless audit |
| **B1 / READ (P0)** | Prove *shared semantic leverage* across **at least three genuinely different graph families**, including a non-XY family | Whole clusters of styles/objects import and render correctly through shared rules, with independent E2/E3/E4 evidence | Start immediately on corpus; richer reference files unlock certification |
| **B2 / WRITE (P0)** | Compile safe multi-property native edits through the **existing** writer for **at least two families** | Import → edit several values → native save → Prism open/Save As/reopen, unrelated content preserved | Start capability inventory/preflight now; E5 blocked pending paired native oracles |
| **B3 / STATS (P0)** | Finish C09/SG08 owner-bound exact Box analysis and extend to two additional supported analysis families | Original Prism recipe imported, Graphitix computes its own results, Prism numerical oracle matched | Independent parallel lane immediately |
| B4 (following gates) | Multi-source graphs, layouts, modern classes, `.pzfx` profile/transport consistency, packaging/performance | Independently certified expanded release matrix, not an opaque fallback pretending to work | Begin evidence collection early; do not block B1–B3 |

**No new universal canvas/scene graph. No new full Prism desktop clone.** The ambition is a *semantic compatibility layer* coupled to Graphitix's actual owners and existing native writer. If B1 cannot demonstrate leverage over at least three graph families, do not build B2 on an unproven universal field model. B2 may nevertheless proceed on a narrow, already-safe two-family write subset through an explicit, reversible `SemanticEdit` contract; this prevents read research from blocking all real write gains.

### B0 — Baseline and independent oracle setup (first agent deliverable; strictly bounded)

**Do now with bundled files, without requesting anything else:** inspect the *exact supplied code* and run existing inventory / native structural tests. Deduplicate by original source project SHA, graph UID and actual independent property profile; do not equate 142/183 files with 142/183 independent formatting rules. Inventory existing working import/export capabilities, owner-state projections, old field lens implementations, native codec transactions and C09 recipe status. Use `AGENTS.md` and `ARCHITECTURE.md` as mandatory constraints. Preserve every pre-existing user change.

**Produce:**

1. A versioned **baseline capability matrix** (CSV/JSON) with every tested `{transport, Prism version, graph family, source graph UID, source/plot IDs, object/field/mode, requested operation, native oracle, E0..E5 evidence, Graphitix owner/renderer paths, status, failure category}`. Explicitly distinguish independent Prism-authored files from synthetic mutations and correlated/repeated specimens.
2. For each candidate property cluster, a concrete source map: native profile/anchor → immutable semantic field → canonical `datasetPresentation` or owner config → actual SVG/stat output → `.graph` captured data → native edit support. Mark unknown edges rather than invent them.
3. An executable *before* report that captures confirmed supported, wrong, decoded-not-applied, unsupported, unknown, untested and regression cases. Include fixed-size Prism-native SVG/PNG and Graphitix output where supplied; do not fabricate an oracle when absent.
4. A **ranked, finite** list of ~3 high-leverage semantic clusters to address as B1, based on independent reproducible failures and number of affected families. Put one-sample curiosities in the backlog, not the P0 path.

**B0 stop condition:** the schema, scripts and ranked failure classes are established; **MOVE to B1**. Do not keep extending a structural atlas unless a missing identity or authority prevents an actual B1/B2 property. Full independent visual scoring waits for user-supplied native exports; mark `BLOCKED — ORACLE REQUIRED` for those cells instead of claiming pass.

### B1 — Cross-family READ fidelity: the leverage demonstration (highest engineering priority)

**Goal:** demonstrate a **shared behavior improvement**, not merely shared code. At least **three distinct component/graph families** must use the same source-semantic interpretation and correct owner application for a selected property cluster. Line and Scatter are *two components but one closely related XY class*; at least one of Box/Grouped/Column and one substantially different context (Survival, Pie, or a justified non-XY graph) must challenge the abstraction before claiming broad generality.

**Recommended first clusters, chosen only after the B0 failure matrix identifies real candidates:**

- **Text/typography/legend/annotations:** font family, size, run/style scope, axis/title/legend ownership and transformations, visibility and positioning; investigate compressed `Zval` logical property ownership in SG03 only where necessary. A compressed logical offset must never be passed off as a physical PCFF edit location.
- **Plot instances and rich per-plot appearance:** repeated source dataset drawn as separate native plots, duplicate display labels, per-plot marker/line/fill/outline/opacity/error-bar styling, hidden/visible curves and legend associations. Use source UUID plus native plot occurrence, **never title/index fallbacks** as the authority.
- **Graph/frame/layout and linked tables:** frame geometry, axis/tick features, annotation coordinate spaces and a graph using several source tables. Handle linked native graph objects and exclusions through the source index; unsupported layouts are inspected with explicit limitations, not flattened to a misleading single graph.

**Implementation method — required order:**

1. **Reproduce from independent Prism output.** For each native property in scope, record original user-visible setting, emitted Prism SVG/PNG evidence, native source identity and expected Graphitix owner/render state. Where a fixture is absent, build non-certifying internal scaffolding only.
2. **Find the shared root cause across component families.** Compare Line, Scatter, Box/Grouped and selected fourth-family code before editing. If the same native field has different results, identify whether the fault is decoding, owner projection, rendering, inheritance, source graph composition or restoration.
3. **Extend only the existing immutable view and source-neutral `datasetPresentation`/owner adapters.** A single shared rule should handle the chosen semantic property; allow narrowly justified family-specific adapters, not duplicated parsers. Keep source modes (`automatic`, `explicit`, `inherited`, `disabled`, `unknown`) and units distinct. If inference remains ambiguous, stop at read-only diagnostics.
4. **Observe E2→E3 independently:** owner session values and actual DOM/SVG geometry/legend/text/plot state, compared against Prism's native export and against *negative* contrasting properties. Pixel difference alone is not proof; use semantic geometry plus visual comparison, recording fonts/DPI/export settings.
5. **Certify E4 recovery:** two same-component tabs with different native sources, inactive imports, tab switch during async completion, resize, save/close/reopen `.graph`, graph dimensions, data, statistical settings/results and heavy cache. No cross-tab contamination.
6. **Retire obsolete component-specific code only after all callers are mapped**, including old `.graph` archives, PZFX and desktop loaders. Reject local special cases that bypass the shared model.

**B1 release gate:** a *before/after* report shows a clearly identified property **class**, not one toggle, improved across at least three families with independent source-native outputs. Every claimed cell has source ID, native oracle, E1, owning E2, rendered E3 and reopened E4 evidence. No new regressions on currently supported PCFF/PZFX cases. Cases without a native oracle remain `E2/E3 INTERNAL` or `ORACLE MISSING`, not native certified. If progress remains restricted to Line+Scatter, **FAIL the leverage gate; redesign the shared abstraction before expanding**.

### B2 — Native WRITE: first real cross-family semantic edit compiler (start in parallel after capability review)

**Goal:** users edit several supported properties in Graphitix and obtain an original-source-preserving native `.prism`/`.pzfx` output that opens correctly in GraphPad Prism. This is not deferred until every SG03 role is known. It is guarded by strict field/profile/owner evidence and begins with *existing safe codecs*, not guessed new ones.

**Implementation contract:**

- A source-bound `SemanticEdit` has at least `{sourceFingerprint, graphUid, nativeObjectOccurrenceId, fieldId, sourceMode, oldValue, newValue, expectedOwnerRevision, expectedNativeProfile}`; no label-only identity or write-from-active-tab assumptions.
- An immutable `PatchPlan` enumerates every source anchor, mirrored/dependent field, expected previous bytes/values, version/profile restriction, units, dependency invalidation and preservation checks. It can be inspected and rejected *before* modifying an archive.
- `prismCapabilities.createFieldLens().representability()` and `groupGraphEditsByWriter()` must be audited and made strict for value type, units, automatic/manual state, native context, owner, profile, all mirrors and dependencies. A regex save path or successful codec call is **never** a write certificate.
- Translate the plan into **existing** `prismCodec`/`prismWriter` transactions, retaining original unknown members, source observations, table/exclusion flags and native cached results **only when not stale**. Source-data/analysis changes that would invalidate native results must have an independently certified invalidation/recalculation policy or be blocked.
- Start with a **batch of multiple user-visible properties** already supported by bounded codecs (choose after inspecting actual writer contracts) that can be represented in two genuinely different graph families. Do not choose a new field because it is easier to flip one byte. The batch must include negative wrong-type/unknown-profile/stale-owner/duplicate-ID and stale-analysis-result cases.
- Verify source SHA and untouched archive-member hashes. Perform Graphitix save → independent Graphitix reread → **installed Prism open, Save As, close, reopen, graphical comparison and property-level readback**. A self-consistent Graphitix roundtrip is E4-like internal evidence, **not E5 native certification**.

**B2 release gate:** two graph families share *one* edit-planning/preflight contract, can edit **several selected fields together** in a user workflow, preserve unrelated native bytes/members and source lineage, and pass native E5 for the exact `format × Prism release × family × field × mode` claimed. Unsupported edits visibly fail closed. Do not advertise new writer scope until the independent installed-Prism run is supplied/performed. If Prism is unavailable, deliver the strict compiler and candidate output as **experimental, disabled for production**, with a clear blocked E5 checklist.

**Do not spend time on** speculative global `MVGraph` writing, every undocumented PCFF field, generic `JSON → PCFF`, replacement ZIP serializers or byte-for-byte entire-file equality when Prism itself legitimately rewrites metadata. Preserve unaffected members/semantic dependencies and verify native behavior; document acceptable Prism-generated noise separately.

### B3 — STATISTICS: original recipe → existing engine → independent numerical result (parallel P0)

**Goal:** actual Prism statistical analyses become executable in Graphitix with the **exact original parameters where mathematically supported**, using Graphitix's canonical data and existing analysis button. Prism saved results are *offline oracle data only* and must **never be imported into Graphitix's state or calculations**.

1. Finish **C09 Box** first: Prism source table/cell/replicate IDs → correct owning HOT/DataView Raw observations and exclusions → native analysis parameter descriptor → existing Box stats settings → ordinary Calculate action/lifecycle → recomputed report/plots → source/owner generation signatures, cancellation and `.graph` reopen. Existing C09 work must be continued, not restarted in a new engine.
2. Independently certify method, alternative/tail, exact-versus-asymptotic choice, test assumptions, missing/excluded data, ties, replicates, confidence interval method, multiplicity correction, report tables and result invalidation. For ambiguous or unavailable methods: show “parameters recognized; execution unsupported”, **do not silently approximate while claiming exact Prism equivalence**.
3. Choose the next two analysis families **by available native oracle and existing Graphitix engine**, preferably Line/Scatter regression and a genuinely different ROC/Survival/ANOVA analysis. Grouped replicate semantics require a source-level experimental-unit contract, not a formatting heuristic.
4. Compare recomputed estimates, p-values, CIs and multiple-test outputs against independent Prism results (separate test-only fixtures); record tolerances, exact method and differences. Never copy the native result sheet as computation input.
5. Verify two tabs of the same component, inactive-run completion, source edits invalidating old results, no stale cross-tab statistics, and full `.graph` reopen with authentic recomputed results/settings.

**B3 release gate:** Box C09 complete across actual owner UI + native numerical oracle + E4; two additional analysis families independently reproduce exact supported Prism methods; results are never sourced from Prism cached values. Without the offline native result oracle, mark `CALCULATION IMPLEMENTED — NUMERICAL PARITY BLOCKED`, not complete.

## 4. What we need from the user: high-information Prism originals, not more axis clones

**Minimum next request:** **two real Prism-authored projects and their native graphical exports**, preferably from Prism **[version omitted] on Windows** (the observed version) or the exact version actually available. See `../research/PRISM_HIGH_INFORMATION_FIXTURE_REQUEST_2026-11-12.md` for a copy-ready specification, naming convention and metadata manifest. Do not fabricate or demand combinations Prism cannot produce.

| Priority | Files to request | Why they unlock progress | Required vs optional |
|---|---|---|---|
| **1. Rich XY atlas** | One `.prism` with several native source datasets/graphs, richly styled Line and Scatter (ideally repeated dataset as two plot instances, duplicate legend labels if Prism permits), plus **per-graph native SVG and PNG** | Tests object identity, typography, axis/plot/legend/annotation semantics and shared XY behavior against Prism's real rendering | **Required for B1 independent XY read fidelity** |
| **2. Rich non-XY atlas** | One independently authored `.prism` with Column/Grouped and Box (or another substantially different family), linked raw tables, different plot/summary/error-bar options, annotations/text, legends, plus native SVG/PNG | Forces the semantic model to generalize beyond XY; avoids a false “three families” conclusion from Line/Scatter only | **Required for B1 generalization gate** |
| **3. Paired native writeback oracle** | For one of the above, *original* `.prism`, then Prism-authored **Save As** after a **documented batch of 3–6 edits** on the same graph; native before/after SVG/PNG | Establishes actual changed property semantics and Prism's own serialization behavior for safe B2 compilation | **Required for B2 E5**, may use one atlas to avoid a third project |
| **4. Statistics oracle** | Original Prism raw tables plus original analysis settings/results for ≥1 exact Box test and one regression/other family; export results as CSV/PDF if convenient | Independent numerical expected results; source results stay test-only and never enter Graphitix runtime | **Required to close B3**, independent parallel work |
| **5. Modern/layout/transport atlas** | Genuine Prism 11+ layout/`MVGraph`, older `.pzfx` or PZFX with native embedded graph; two referenced graphs/tables and one controlled native edit | SG07/SG09 format/version and whole-project composition; no fake modern behavior | **Optional now; required before those specific claims** |

**Every requested native specimen must include:** original editable project (not a screenshot in place of the `.prism`); Prism **exact version/build**, OS, graph/table title→UID mapping where known, list of deliberate graph settings/edits, and native exported SVG + PNG from the same saved state. Keep export canvas size, aspect, font environment, DPI/resolution, line/marker scaling and text handling documented. PDF is useful when SVG unavailable. Do **not** change the files after exporting. Supply the source project and exported image together so one exact graph can be matched to one exact oracle. One clearly written manifest is more valuable than dozens of unexplained samples.

**Do not request A/B/C/D again.** Two rich atlases are preferable to fifty independent one-checkbox tests. Follow-up controlled A/B pairs are justified only for a documented ambiguity affecting B1/B2 interpretation. If user files are not yet available, B0, source-mapping work, test harness wiring and strict SG06 preflight can proceed, but **the native-dependent acceptance cells remain BLOCKED, never silently passed**.

## 5. Independent acceptance and quantitative reporting (E0–E5)

**Required property-level chain:**

- **E0 — present:** property exists in native asset (with source/graph/plot scope).
- **E1 — decoded/provenance:** source fingerprint, native object occurrence, profile, stored mode/value/units and bounded location are supported; `Zval` logical offsets are not physical anchors.
- **E2 — consumed by correct owner:** resolved *actual owning session state*, not a proposed patch or callback returning `true`; same-type tabs remain isolated.
- **E3 — independently observed rendering/computation:** actual SVG/DOM geometry, text, legend, plot styling or numerical calculation agrees with the *separately authored Prism export/oracle*, with documented tolerance; two Graphitix decoders agreeing is not independent.
- **E4 — restore parity:** real `.graph` save/close/reopen, tab switching, inactive import, resize, graph parameters/dimensions/stat results/cache (as applicable) return to equivalent owner state and visual behavior; older `.graph` versions are nonregressing.
- **E5 — native Prism write certification:** Graphitix-generated native file opens in installed Prism, saves, closes and reopens; original data, unknown archive members, unrelated objects and all changed values survive native readback. E5 is **required for newly advertised native writing**, not for ordinary read-only display.

**One line per independent scope**, not one line per test assertion. Minimum machine-readable columns: `fixture_id`, `original_source_sha256`, `prism_version/build`, `transport/serializer/profile`, `graph_family`, `graph_uid`, `native_object_uid/occurrence`, `field_group`, `field_id`, `mode/units`, `operation`, `oracle_type/hash`, `decoder_value/provenance`, `owner_path/value`, `rendered_observation`, `restore_observation`, `writer_capability`, `native_reopen_observation`, `evidence_level`, `status`, `root_cause`, `test_id`, `date`. Store screenshot/vector oracles **outside the distributed source ZIP unless explicitly permitted**; link by hashes and user-approved test locations.

**Statuses:** `PASS`, `FAIL`, `UNSUPPORTED`, `UNKNOWN SEMANTICS`, `DECODED NOT APPLIED`, `OWNER MISMATCH`, `RENDER MISMATCH`, `RESTORE MISMATCH`, `NATIVE WRITE MISMATCH`, `ORACLE MISSING`, `NOT TESTED`, `BLOCKED`, `REGRESSION`. A property with E1 and internal E2/E3 but no Prism-exported reference cannot become a certified native read success. Never average unsupported/unknown/unverified out of the denominator.

**The dashboard must always show** (i) independent authored projects, graph families and profiles; (ii) property classes gained *since baseline*; (iii) supported/failed/unknown/blocked fields by family and read/write/stats separately; (iv) E1/E2/E3/E4/E5 reached counts and exact scope; (v) regressions, performance and cross-tab issues; (vi) pending user evidence. Do not publish a single headline “Prism compatibility %” without a representative, independently stratified denominator. **Large code/test counts without B1/B2/B3 shipped workflows are not progress against the main objective.**

### Mandatory falsification scenarios

For any promoted property class, test: hidden and visible, explicit versus automatic/inherited, zero versus absent, different units, version/profile mismatch, wrong graph source, duplicate title, same dataset used by separate plot instances, multiple source tables, unknown native record, malformed original, stale owner revision, edit after tab switch, two simultaneous same-type owners, close/reopen and source-data/stat-result invalidation. For native writing add unsupported unit/value/mode/field, mirror conflict, unrelated archive member preservation, Prism-native Save As reserialization and rollback on conflict. Any failure remains in the evidence ledger; do not erase it with an unexplained fallback.

## 6. Remainder of SG00–SG10: preserve the architecture, change the order

| SG track | Current status | Execution after the priority reset |
|---|---|---|
| **SG00 / SG01** | Foundational inventory/view exists | Reuse; only adjust as a *specific* B0–B3 identity/provenance failure requires. No repeat structural atlas without a blocker |
| **SG02 / SG03** | Partial native object roles and property provenance | Research text/legend/plot/annotation and compressed Zval authority **in service of B1/B2 field classes**; unknowns stay opaque |
| **SG04 / SG05** | Partial production Line/Scatter read projection, internal browser evidence | **B1 first:** extend to Box/Grouped + non-XY context, build independent native-export visual and owner/reopen contracts |
| **SG06** | No new shared semantic write capability demonstrated | **B2 parallel:** strict cross-family edit planning using existing writer; E5-gated promotion; never broad guessed byte writes |
| **SG07** | Multi-source/layout/MVGraph gaps | Investigate when rich atlas exposes real linked-data/layout blocker; preserve non-support explicitly |
| **SG08 / C09** | C09 partial, analysis parameter-only foundations exist | **B3 parallel:** finish Box owner UI, recompute and numerical oracle; then two more analysis families |
| **SG09** | Existing formats, incomplete semantic parity | Use actual PZFX/Prism 11 authored evidence; stop conflating PCFF with modern MVGraph |
| **SG10** | No release-wide matrix | Windows Chrome/Electron/native Prism certification, performance, archives and security for verified subset only |

**Do not create new milestone labels merely to avoid finishing B1/B2/B3.** Historical C00–C19 and PR0–PR15 ledgers remain intact; exact status belongs in the live progress file. Only demonstrably completed acceptance gates may be promoted.

## 7. Immediate agent handoff: exact order and expected output

**Agent instruction: do not begin by editing Line/Scatter axis code.**

**Batch 0 — One baseline and a genuine decision (no new user files required):**

1. Verify the exact source ZIP/hash and contents; read `AGENTS.md`, `ARCHITECTURE.md`, this roadmap, `00_READ_FIRST.md`, `issues.txt`, the typed contract and live progress. Run existing Prism script suite and repo privacy guard; record tools available/unavailable.
2. Reuse the existing `audit-prism-*`, `prismSourceModel`, `prismGraphSemantics` and C17 ledger. Map native reads and existing safe writer capabilities into one *before* matrix for Line, Scatter, Box/Grouped and one other distinct family. Identify 3 clusters of *real user-visible import failure*, ranked by projected cross-family impact and how many independently authored native oracles are already available.
3. Inspect existing SG06 `createFieldLens`/codec/writer contracts for strictness and record *exactly which existing safe write fields* can support a two-family demo. Do not turn on a new binary field. Separately identify C09's next uncompleted owner-lifecycle action; do not restart C09.
4. Deliver the matrix, ranked three clusters, confirmed architectural blockers and precise missing Prism oracle files. **Then proceed to Batch 1; the audit is finished.**

**Batch 1 — First real cross-family compatibility gain:**

1. Pick *one property class* capable of impacting at least three families—not a single code/flag—and write failing source→owner→native-export/E3→reopen tests with at least one contrasting/negative native example.
2. Implement through existing shared semantics/presentation/owner contracts; reduce duplicated code only after proof. Demonstrate at least Line, Scatter and one non-XY family, adding a fourth contrasting context where available.
3. Publish a before/after matrix specifying **newly corrected user-visible graphs and settings** and any newly found regressions. Without native exports, mark the independent E3 oracle gate pending and ask for the specified two atlas files. Do not claim B1 complete.

**Batch 2 — First *edit multiple fields and save to Prism* vertical slice:**

1. Within existing writer-supported field profiles, implement source-ID-bound `SemanticEdit` and strict type/mode/unit/owner preflight; reject unsupported cases and stale source/result dependencies. Use the current codec/writer, no alternate serializer.
2. Demonstrate combined edits on two different graph families, preserve unrelated data/members, and produce Prism-opening test candidates with expected before/after semantics and E5 certification instructions. Keep new writer capability disabled until installed Prism validates it.
3. Once genuine paired Prism Save As/close/reopen outputs are supplied, certify the exact profile/batch and promote only those fields. A candidate ZIP that merely self-parses is **not a completed write feature**.

**Batch 3 — Statistics parallel owner:** complete existing Box C09 UI and actual re-execution; then implement two other independent analysis families only with exact native parameter and offline numerical oracles. No saved Prism result numbers in UI state or any computation. This lane should run concurrently with B1/B2 using distinct owners/modules.

### Agent deliverable per batch (mandatory, no exceptions)

- Full updated source ZIP + a **root-relative `.patch` packaged in ZIP** based on the *actual user's source*, exact modified-file list and SHA-256 manifest. Independently apply/reverse patch on a fresh extraction; compare every output file against the full ZIP. Never quietly replace newer user changes.
- Production-quality code only when backed by failing tests and source-verified root cause. Report any broader architectural refactor need and add it to root `issues.txt` without duplication. No speculative cleanup, no ignored regressions, no silent unsupported conversions.
- A machine-readable before/after fidelity ledger and a short explicit **compatibility delta**: “newly works / still fails / cannot yet be certified / needs specific user file”. State source identity and every E-stage actually run.
- Dependency-free Node contracts, targeted Jest, sequential Chromium Playwright (`--workers=1`), same-type tab isolation, `.graph` restore, privacy guard; native Prism E5 in the supported Windows environment **only when available**. Mark `NOT RUN`/`BLOCKED` accurately, never as PASS.
- Updated active progress at the **start** and **end** of each batch, plus relevant architecture contract/changelog/issue records; never declare a codepath supported because a model/test file exists.

## 8. Realistic validation on Windows PowerShell

Use the repository's actual scripts; preserve the normal test infrastructure. This block is illustrative and must be updated with *new* failing/proving tests in the active batch. Run it from the project root after dependency installation (`npm ci` when needed):

```powershell
$ErrorActionPreference = 'Stop'
$contracts = @(
  'scripts/test-prism-binary-contract.cjs',
  'scripts/test-prism-import-integration.cjs',
  'scripts/test-prism-semantic-graph.cjs',
  'scripts/test-prism-semantic-relations.cjs',
  'scripts/test-prism-semantic-fields.cjs',
  'scripts/test-prism-semantic-projection.cjs',
  'scripts/test-prism-xy-owner-projection.cjs',
  'scripts/test-prism-xy-presentation.cjs',
  'scripts/test-prism-xy-grid-projection.cjs',
  'scripts/test-prism-regression-line-scatter.cjs',
  'scripts/test-prism-parameter-only-architecture.cjs',
  'scripts/test-prism-numeric-saveback.cjs'
)
foreach ($script in $contracts) {
  node $script
  if ($LASTEXITCODE -ne 0) { throw "Node contract failed: $script" }
}
node scripts/check-no-private-prism-files.cjs
if ($LASTEXITCODE -ne 0) { throw 'Native fixture privacy check failed' }

npx jest --runInBand --selectProjects unit-node --runTestsByPath __tests__/unit/prismWriter.test.js __tests__/unit/prismAnalyses.plotIdentity.test.js
if ($LASTEXITCODE -ne 0) { throw 'Jest Prism regressions failed' }

npx playwright test e2e/prism/prism.xy-asymmetric-grid.spec.js e2e/prism/prism.xy-owner-projection.spec.js e2e/prism/prism.xy-presentation.spec.js e2e/workspace/prism.multi-dataset-import.spec.js e2e/workspace/prism.source-save-retention.spec.js --project=chromium --workers=1
if ($LASTEXITCODE -ne 0) { throw 'Chromium Prism regressions failed' }
```

Full release readiness also requires the repository's broader `npm run test:full`, Windows desktop/Electron, native Prism/11 (where claimed), performance/security and independent export comparison. If the environment lacks Node packages, Electron or Prism, state exactly which gates could not be run; **never infer PASS from a script existing or a synthetic test succeeding.**

## 9. Stop/reconsider and native fixture decision tree

**STOP AND REPORT A LARGER ARCHITECTURAL REFACTOR** if a fix needs a second source identity registry; a universal mutable SVG scene; parallel stat executor; title-based plot binding; undocumented `Zval` location guessed as PCFF offset; non-source-preserving write; owner-state inferred from currently active DOM; reused cached stats from another tab; or blanket `MVGraph` translation. State the cross-component root cause, required refactor boundary, untouched original behavior, risk and smallest correct next proof. Record it in `issues.txt` (deduplicated) *before* implementing a workaround.

**STOP AND REQUEST HIGH-INFORMATION PRISM EVIDENCE** if two native interpretations would lead to different Graphitix renderings or writer bytes and the current corpus cannot disambiguate them. State (1) exact property/profile/graph context, (2) two competing hypotheses, (3) the **single smallest Prism A/B save** that would distinguish them, (4) required original project plus native SVG/PNG, and (5) what code remains read-only until the answer. Do not request twenty loosely related files.

**STOP A WRITE PROMOTION** if any record mirror, units/mode, writer target profile, source dependency, active owner revision, Prism-native reopening or unrelated-member preservation remains unknown. The correct output is an explicit **read-only/experimental capability**, not guessed output.

**STOP THE MILESTONE** if after one well-scoped shared property class the work produces only another Line/Scatter local behavior without demonstrated non-XY applicability. Conduct an architectural review: should semantics be owned by a shared text/plot object contract, `datasetPresentation`, the component adapter, or be family-specific? Only continue after recording that decision and its evidence.

**Do not stop** merely because some Prism-native fixture is absent: implement available parser/source-owner guards, fidelity measurement, existing safe writer preflight and C09 normal statistics lifecycle *within current evidence*, then mark native-dependent claims blocked. Avoid background work promises or imaginary future native certification.

## 10. Exit criteria and what “near-perfect compatibility” may eventually mean

The initial **ambitious proof of concept** is complete only when **all three** are independently demonstrated:

1. **READ:** at least three genuinely different graph families (including a non-XY family) gain an entire shared property class with original Prism export matched, full correct owner state, actual SVG and `.graph` recovery. Failures and unsupported modes are counted and explained.
2. **WRITE:** one shared multi-field semantic edit/preflight workflow spans two different families, preserves native source members, rejects unsafe edits, and passes original Prism opening/Save As/closing/reopening for every advertised field/profile batch.
3. **STATS:** original settings for Box and two additional analysis families drive Graphitix's own calculation path with independent Prism numerical parity, correct owner and result invalidation, and `.graph` recovery; no imported Prism numeric results.

Those are **first platform leverage gates**, not sufficient for release-wide near-perfect compatibility. That broader ambition needs versioned `.prism` and `.pzfx` support, source-table/layout/MVGraph and annotation coverage, multi-source plot identity, methods and results across supported statistics, E5 writeback for supported editable fields and Windows/Electron performance/restore/security. Each must be scored by an independently authored reference corpus with unknowns in the denominator. Until then describe support narrowly (e.g. “Prism classic PCFF XY independent grids imported and restored in tested modes”), never “fully Prism-compatible”.

## 11. References, precedence and historical checkpoints

- **This file:** sole active **implementation roadmap** and batch order, effective 12 November 2026. Dates embedded in the filename reflect original provenance; the header controls revision.
- `PRISM_SEMANTIC_GRAPH_CONTRACT_2026-11-11.md`: normative typed design; interpret its stage descriptions in light of the current production SG04 implementation and the gates above. Update it when a semantic contract changes, not for every checkpoint note.
- `../research/PRISM_HIGH_INFORMATION_FIXTURE_REQUEST_2026-11-12.md`: user-facing source/export/paired-save instructions for B1/B2/B3.
- `../00_READ_FIRST.md` and `roadmap/progress.md`: navigational handoff, never competing execution authority.
- `docs/development/prism-import-compatibility-progress.md`: **sole live execution ledger**, with historical C00–C19 records and dated evidence. Update before/after each coding batch.
- `../research/SG04_XY_ASYMMETRIC_GRID_EVIDENCE_2026-11-11.md`, `SG04_XY_PRESENTATION_INTEGRATION_EVIDENCE_2026-11-11.md`, `SG03_IMPLEMENTATION_EVIDENCE_2026-11-11.md`, and earlier atlas JSON: historical implemented proof, not independent blanket native certification.
- `ARCHIVE_COMPATIBILITY_PLAN_PRE_SEMANTIC_PLATFORM_2026-11-11.md`: old pre-semantic execution plan, preserved for historical evidence **only**. `GRAPHITIX_PRISM_SEMANTIC_REFACTOR_ROADMAP_2026-11-07.md` and historical `docs/development/prism-semantic-refactor-progress.md`: earlier PR0–PR15 closure, **not** the active order.
- Root `AGENTS.md`, `ARCHITECTURE.md`, `issues.txt`, `CHANGELOG.md` and project test scripts remain binding. Any inconsistency with current code must be checked against the exact source baseline and corrected before claiming an implementation result.

**Bottom line for every future coding agent:** **PROVE A REUSABLE COMPATIBILITY GAIN. PROVE NATIVE OUTPUT. PROVE STATISTICAL REPRODUCTION. STOP MEASURING SUCCESS BY HOW MANY PRISM BYTES OR INDIVIDUAL CHECKBOXES WERE REVERSE-ENGINEERED.**
