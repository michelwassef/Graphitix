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

# 2026-11-13 — Derived Prism graph presentation: source-bound native plot identities

**Confirmed root cause and implemented gain:** the `drug-response.prism` derived graph plots *result-dataset UUIDs*, whereas the editable Graphitix owner holds the *original source-dataset UUIDs*. The standard visual importer required direct UUID equivalence, so it discarded its two valid observation styles and substituted the default Scatter palette/shapes. The bounded adapter now maps only the native observed plot IDs through the verified transform lineage to the original source identities and delegates appearance conversion to the same shared XY projection used by ordinary graphs. Fitted-curve plot records remain distinct and provide only line presentation; all fitted values continue to be computed by Graphitix. Curve colors are paired by matching native indices, excluded plot identities and exact series titles, never by arbitrary fallback order.

**Verified:** two independent Prism-authored drug-response projects (standalone and merged/copy), two observed styles per project, 10 rejected synthetic lineage/style corruption cases, and actual Chromium SVG circle/square fill/border colors plus 4PL curve strokes before and after `.graph` save/reopen, including source edits. Existing Prism binary/import/owner, source-linked transformations and internal native-writeback tests pass. The original projects are NOT redistributed. No fitted Prism numeric result is imported.

**Axis decision:** Graphitix continues showing X coordinates `-10…-3` because that is what its derived table contains (`X'=log10(X)`). Prism instead labels those points by inverse-transformed original concentrations. That is a distinct, optional axis-label formatting feature and should not be conflated with data transformation or automatically applied to Graphitix's computed-primary graph. Full independent Prism PNG parity, user-editable per-native-plot curves in all families, unsupported statistical confidence methods and application E5 remain open.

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

# 13 NOVEMBER 2026 — SCATTER RECOMPUTATION AND OWNER ISOLATION (VERIFIED)

**What advanced:** Scatter's existing owner-bound statistics engine now creates actual read-only Residuals/Residual QQ AG Grid results during normal regression execution and automatically repeats that regression after Raw source changes, publishing the same immutable result IDs. Source revisions and pending-owner checks reject late work. No parallel scheduler or duplicate mathematical engine. Unlike older source-only publication tests, live Chromium now covers Raw edit → recompute → **five-edit burst coalescing** → `.graph` archive-save/reopen with new owner → same-component A/B tab divergence and restore. This closes the **Scatter diagnostics execution** slice of the prior open contract; Line and other owner analyses, native Prism parameter-only 4PL import, derived Prism graph rendering, independent PNG E3 and native Prism E5 remain open.

**Evidence:** `../research/SCATTER_OWNER_RECOMPUTATION_2026-11-13.md`, `scripts/test-computed-scatter-browser.py`. Existing Heatmap, Histogram browser E4 and shared/Prism Node regressions pass. No independent native Prism numerical oracle or full Jest/Node Playwright/Electron certification is claimed for this change.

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

# Latest independent E1–E4 — native Prism temporal X coordinate conversion (2026-11-12)

- **New structural read gain, source→owner→render→reopen:** native `timeSpan` X values (`9:00:00` through `33:00:00`) converted to numeric **hours** only for the independently supported Prism/1-2-0 `ZERO_DATE` profile. All 9 match the authored PZFX oracle. Original physical CSV cells and native source identity retained; unknown profiles fail closed. Real Chromium now reaches the Mitotic Index Line SVG (formerly no plot), preserves clock X ticks and Graphitix `.graph` serialization/reopen in a new tab owner.
- **Cross-family browser control:** original Scatter and Box also render SVG geometry through actual app importing; these are functioning-baseline controls, **not newly fixed** rendering semantics nor pixel-level comparison. New `scripts/test-prism-atlas-temporal-x.cjs` and `scripts/test-prism-atlas-typed-xy-browser.py`.
- **Still open:** Prism PNG E3 whole-image differences (Mitotic Index shaded Darkness region and bracket/annotations), same-type A/B tab isolation and full multi-property/size/cache/stats `.graph` E4, B3 live original-parameter recomputation, native desktop Prism E5. Keep B1 incomplete; the 40 source-supported atlas graph variants need broader property-level rendering evidence. Do not prioritize the two user-excluded odds-ratio graphs. No new Prism files necessary.
- **Next major architectural gate:** source-bound graph presentation semantics (multi-layer region/annotation and geometry model) shared across Line, Scatter, Column/Grouped and Box, validated against multiple original Prism PNGs. See `../research/PRISM_ATLAS_NATIVE_TEMPORAL_X_E1_E4_EVIDENCE_2026-11-12.md`.

---

# Current E3/E4 milestone — independently Prism-authored category mean overlays (2026-11-12)

- Original Prism rainbow individual-value graph: four real category mean bars vs former 20 per-series mean marks; independently recomputed means 343.6, 314.4, 464, 617.2. Same native mode signature verified in second merged native project, with grouped Bar negative control. Original 20 source observations remain editable and intact.
- Actual Chromium Box owner and SVG E2/E3 **PASS for this narrow property**; exact category tick centers/line orientation/width and data values verified against original native observations and original Prism PNG's graph semantics.
- Actual `.graph` checkpoint→serialize→parse→restore E4 **PASS for one owner**, including new owner tab ID, same presentation and four recomputed means; no Prism result numbers imported. Native source projects and reference PNGs remain outside distributed ZIP.
- NOT CERTIFIED: whole-graph image/typography parity; two simultaneous Box tabs; three distinct graph families; all Prism atlas visual variants; live native analysis parameter recomputation; installed-Prism E5. **B1/B2/B3 remain open.** The read-only odds-ratio entered-error input exclusion is unchanged.
- Evidence: `../research/PRISM_ATLAS_CATEGORY_MEAN_E3_E4_EVIDENCE_2026-11-12.md`, `scripts/test-prism-atlas-summary-scope.cjs`, `scripts/test-prism-atlas-rendering-browser.py`. No additional Prism files needed for next atlas-backed visual tests.

---

# CURRENT SCOPE BOUNDARY — 12 November 2026 (supersedes earlier odds-ratio priority)

**Explicit user decision:** do not implement Graphitix input for entered mean/error/upper/lower-limit values. The two Prism odds-ratio atlas graphs are intentionally read-only unsupported source types; remove forest rendering from the active acceptance path. Native `.prism` `y_high_low` stores offsets while PZFX `upper-lower-limits` stores absolute bounds; shared [version omitted]-specific presentation conversion now reproduces all three independently authored values without altering original CSV or importing statistics. Current evidence is E1 / offline source-display proof, **not** Prism graph rendering or E5. Next work: B1 genuine supported XY/Column/Grouped/Box/Strip owner+PNG+reopen, B3 owner-recomputed stats, B2 supported-source E5; see roadmap §0A and new research evidence.

---

# CURRENT native atlas checkpoint — 12 November 2026 (source lineage and identity)

**This section supersedes the older B0/B2 navigation immediately below without overwriting its historical record.** Actual original ZIP versus latest code: **924 property records / 44 native graphs**, family-aligned **16 → 32**, mismatch **16 → 0**, plus 8 series-component-aligned graphs. **40 importable; 4 explicit unsupported** (2 forest/odds-ratio presentations, 2 transform-derived graphs). All **149** original PCFF plot occurrences are bound through dual native plot index + dataset-fenID evidence; two transformed graphs carry verified transform→nonlinear-fit ancestry, without importing original computed values. Source/result preload ordering root cause fixed. Strict B2 candidates: 4 graphs, 63 internal checks, 15 negative requests, E5 **NOT RUN**. B3: original descriptive 8-value recomputation matched, live owner recipe **NOT IMPLEMENTED**. See `research/PRISM_ATLAS_NATIVE_SOURCE_MODEL_2026-11-12.md`.

**Next P0:** *owner E2 + independent Prism-export PNG E3 + `.graph` E4* across ≥3 graph families; implement genuine unsupported family/derived recomputation rather than cosmetic graph-box conversion; preserve original native assets and only enable B2 after E5. No more atlas files requested. Never treat model coverage as visual/functional certification.

---

# Graphitix–Prism roadmap navigation — current 12 November 2026

**Sole active execution plan:** `refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md` (filename retained; **fully rewritten 12 Nov**). **Immediate order B0 → B1 READ + B2 WRITE + B3 STATS in parallel.** A verified user-facing compatibility gain, not a discovered record offset, determines success.

- **B0:** bounded, source-verified baseline/capability matrix (existing corpus and independent oracles); stop auditing once the top three shared failure families and existing safe writer capabilities are known.
- **B1:** whole semantic property class imported/rendered/restored across ≥3 genuinely distinct families including a non-XY challenge. Prism-original SVG/PNG, true owner and browser E2–E4; *Line+Scatter-only work is not sufficient*.
- **B2:** strict existing-writer multi-property semantic edit plan spanning ≥2 families; never enable a newly expanded native writer claim without installed-Prism E5 reopen proof.
- **B3:** Box C09 exact source-parameter analysis through the normal statistics engine and two further methods with independent Prism numerical oracles; native cached result values must never be imported.

**User files required for certification:** `../research/PRISM_HIGH_INFORMATION_FIXTURE_REQUEST_2026-11-12.md`: (1) rich native XY atlas + Prism SVG/PNG, (2) independently authored rich non-XY Column/Box atlas + exports, (3) same-source native before/after multi-edit Save As pair, (4) optional initially but required for stats certification: original analysis/parameter/output oracle. No more tiny axis flag clones.

**Actual implementation ledger:** `docs/development/prism-import-compatibility-progress.md` (top dashboard is current; historical records below remain historical). **Normative architecture:** `PRISM_SEMANTIC_GRAPH_CONTRACT_2026-11-11.md`. **Handoff:** `../00_READ_FIRST.md`. **Source baseline:** `graphitix-SG04-independent-XY-grids-20261111-FULL.zip` (1,458 files). **Status:** SG00/01 foundation, SG02/03/04 partial; independent SG05, broad SG06 writeback, SG08 stats and release gates incomplete.

`ARCHIVE_COMPATIBILITY_PLAN_PRE_SEMANTIC_PLATFORM_2026-11-11.md`, `GRAPHITIX_PRISM_SEMANTIC_REFACTOR_ROADMAP_2026-11-07.md`, the older checkpoint template and `docs/development/prism-semantic-refactor-progress.md` are historical, **not** alternative coding orders. Do not re-run completed B/C auxiliary flag experiments. Preserve the existing project code and source provenance.
