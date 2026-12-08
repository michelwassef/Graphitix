# Graphitix Prism read/write compatibility — independent audit, 1 November 2026

## Scope and provenance

- Source under review: `graphitix-current(20261101-130858).zip`, extracted without modifying the uploaded original.
- User-supplied corpus: seven named `.pzfx`/`.prism` pairs (with `500bp-bin.pzfx` matched approximately by project name to `500bp-bin-95CI.prism`).
- Methods: static source inspection, independently enumerated ZIP/XML structure, the repository's `Shared.prismBinary` parser, the **production `Shared.tableImport.openFile`** function using Node/JSZip/pako and a minimal ElementTree-derived DOM surrogate, the **production `Shared.prismWriter.preflight`** writer, standalone repository binary/import/saveback tests, and independent comparison of all untouched ZIP members of generated candidates.
- Every sample was read from `/mnt/data`. The source files were NOT overwritten. No GraphPad Prism executable was available here. Browser navigation to a local server was blocked with `ERR_BLOCKED_BY_ADMINISTRATOR`; complete browser-native rendering, JS application tab ownership, and native Prism Save As/reopen were NOT independently executed.
- For the large correlation `.pzfx`, the Node DOM surrogate ran out of call-stack space. This is a **test-harness limitation**, NOT established evidence that the real browser parser fails. The modern `.prism` source table imported successfully.

## Executive conclusion

Graphitix has a mature structural *reader* for selected Prism graph formats, with losslessly framed outer `PCFFGRA4` records, real `Zval` and style interpretation, dataset-reference handling, and conservative ZIP-preserving saveback for a verified subset. It **does not yet implement or demonstrate near-perfect Prism compatibility** across graph semantics, derived analyses, legacy style profiles, or arbitrary export. The primary new, reproduced regression is a specialized column writer incorrectly treating the number of Y datasets as the number of physical CSV columns when a row-title dataset is present.

## Real sample inventory and parsing

| Project | `.pzfx` binary graphs parsed | `.prism` graph binaries parsed | `.prism` analyses | Special note |
|---|---:|---:|---:|---|
| degron-CAS9vpr | 1 | 1 | 0 | Grouped data |
| density-vs-upregulation-day5 | 2 | 2 | 2 | Row-title-column writeback blocked |
| 500bp-bin / 500bp-bin-95CI | 1 | 1 | 1 | 200 replicates per series; Y auto-range 0–10 vs 0–15 and graph height differs |
| Alx1-C2-C26-comparison | 3 | 3 | 0 | Three graph views; source order differs between containers |
| atac_imefa_irreversible_peaks_436-Hox-genes | 1 | 1 | 0 | Row-title-column writeback blocked |
| comptages-bilan | 6 | 6 | 0 | Six graph views; source order differs; all six row-title-column writebacks blocked |
| correlation-graph-simple | 1 | 1 | 1 | Derived Spearman heatmap; raw table is NOT equivalent to the graph |
| **Total** | **15** | **15** | **4** | |

All 30 `PCFFGRA4` graph objects parsed with the source binary parser without errors. This is only structural parsing, not proof that all graph settings or all graph families are interpreted. Across the 15 name-matched graph objects the binary reader extracts identical title strings and the same count of plotted series. In 14 objects with ordinary axis limits, the X bounds agree between containers. The visible primary Y-axis range differs in one pair (`500bp-bin`, apparently automatic), and the graph heights also differ; these source files must not be treated as identical expected renderings. The 15th graph, the correlation output, has no ordinary XY axis ranges.

## Production import and data parity

The real `Shared.tableImport.openFile()` entry point was invoked on all sample files with per-graph IDs and the bundled JSZip/pako libraries. A lightweight XML DOM surrogate was used *only* for legacy `.pzfx` input in Node. Six pairs succeeded in all corresponding graph views: 14 paired graph views, with **17,396 cell strings identical** and **33 further numerically equivalent cells** (different numeric text formatting), no substantive cell mismatches. The large correlation `.prism` source imports a 43,198-row × 5-column table but does **not** reconstruct the Spearman heatmap. In the legacy correlation `.pzfx` the DOM surrogate overflowed; its binary graph was independently decoded, but a production-style XML import could not be completed.

The older 177-byte series-style records in several `.pzfx` specimens lack fields that the corresponding modern 313-byte `.prism` records encode, so an apparent uniform black/fill width fallback cannot be counted as appearance parity. The Alx1 legacy record family is 305 bytes and has much better parity with modern style fields.

## Writer audit — **critical new result**

For each discoverable source-bound `.prism` table, the production importer was used to construct a tab-like payload, `Shared.prismDocument.createSavebackProof()` created the baseline proof, and `Shared.prismWriter.preflight()` was invoked unchanged and with one numerical observation incremented by 0.125. The candidate was reimported and its projected rows compared.

| Project | Associated tables | Numeric edit/reimport passed | Numeric edit blocked | Reason |
|---|---:|---:|---:|---|
| degron-CAS9vpr | 1 | 1 | 0 | Grouped adapter |
| density-vs-upregulation-day5 | 2 | 0 | 2 | CSV has row-title column |
| 500bp-bin-95CI | 1 | 1 | 0 | Replicated XY adapter |
| Alx1-C2-C26-comparison | 3 | 3 | 0 | Column without physical row-title column |
| atac_imefa_irreversible_peaks_436-Hox-genes | 1 | 0 | 1 | CSV has row-title column |
| comptages-bilan | 6 | 0 | 6 | CSV has row-title column |
| correlation-graph-simple | 0 | 0 | 0 | Imported raw table is unassociated with derived graph |
| **Total** | **14** | **5** | **9** | Plus one unassociated case |

The nine failures all produce the same explicit error: `Prism table row or column metadata does not match its source CSV.` This is not a merely transient or corrupt-file problem. In `js/shared/prismWriter.js:387–408`, `buildColumnTablePatches()` asserts `content.numberOfColumns === datasetIds.length`, and separately rejects CSV rows longer than `datasetIds.length`. This omits `table.rowTitlesDataSet`, which occupies a physical CSV column even when hidden in the table UI. The same function later reads/writes `record.cells[sourceIndex]` without applying the row-title offset. For example, `comptages-bilan.prism` legitimately has 6 Y datasets and 7 physical CSV columns. Merely relaxing the equality check would cause wrong-column edits. **Fix the common physical-column map and source-cell mapping rather than deleting the safety check**; reuse the roles/offset approach in `buildMappedTablePatches()`, validate untouched row-title cells, and test both row-title and no-row-title layouts.

For all five successful candidates, the modified numeric observation reimported correctly and every other archive member matched the original bytes after decompression. The counts of verified untouched members were 10, 34, and 46 for each of the three Alx1 candidates. This establishes conservative member-level preservation, not native Prism read/save certification.

## Derived graphs and analyses: major semantic gap

`correlation-graph-simple.prism` contains a real `analyses/<UUID>/parameters.json` with `$id: analyses/correlation/parameters.schema.json`, `analysisClass: CORRELATION`, `experimentalDesign: NONPARAMETRIC` and `graph.heatMap: true`. The result JSON stores Spearman correlation coefficients and statistics. Its native graph is `Spearman r: Correlation of ...`, based on *analysis-result* dataset IDs. The Graphitix import reports the source table `EZH2 KO tmm-rpkm_values-all_genes`, component **box**, not the original heatmap. Reading the underlying 43,197 observations per variable correctly is **not** equivalent to reconstructing the heatmap, its cell data, annotations or statistical dependency graph. This is a core representation problem, not an `if (graphType === heatmap)` switch.

The 500bp project and the density project also contain native analyses. In a successful data-writeback test, `500bp-bin-95CI.prism`'s `analyses/` members remained untouched, even though the raw observation changed. This is deliberately source-preserving but creates an **unverified dependency-recalculation question**: Prism must be tested to determine whether opening and resaving recomputes dependent analyses and graphs. The test does not show that results are actually stale, and should not be described as proof of a calculation bug.

## Architecture and strengths

1. `prismCapabilities.js` provides a centralized supported-field registry and restricted format profile. `prismDocument.js` computes owner-bound saveback proofs, and `prismWriter.js` uses a byte-preserving patch strategy rather than repacking arbitrary archive content. These are sound boundaries.
2. `prismBinary.js` uses bounded PCFF record lengths, nested graph separation, parsed `Zval` property trees, source IDs, series records and internal consistency checks. Structural byte decoding is strong for the supplied 15+15 objects.
3. Graphs linked to one source table are enumerated as distinct graph views; source data ordering can differ from graph order. The 3 Alx1 and 6 comptages variants demonstrate why graph title/IDs matter and ordinal matching is wrong.
4. Unsupported or unsafe modifications generally fail closed instead of silently corrupting original files. The 9 blocked saveback cases illustrate this desirable safety behavior.
5. In-source documentation frankly calls native compatibility **experimental**, and logs unmodeled graph representation gaps rather than claiming universal parity.

## Structural barriers to near-perfect compatibility

- **No general new-file writer.** Current `.prism` saving is source-preserving writeback tied to a valid baseline; arbitrary Graphitix workspaces cannot yet be serialized to a native Prism project. `.pzfx` is import-only.
- **Derived analyses/results.** Need analysis DAG, result tables/coordinates and recomputation/invalidation semantics. The provided correlation heatmap is direct evidence.
- **Graph objects and text.** Annotations/reference lines, explicit custom ticks and labels, second Y-axis, object-level font family, text positions, mixed-run edits, legends/layout and independent opacity/visibility remain partially represented. See the pre-existing `issues.txt` and `docs/development/prism-exchange.md`.
- **Graph-type-specific models.** Column whiskers per dataset, small-sample box rendering, mixed summary/error/N presentations, PCA/result graphs, multi-table graph associations, and nonstandard column formats need a canonical shared data/graph representation before more bytes can improve output.
- **Legacy profile gaps.** `.pzfx` 177-byte style records omit fields decoded from modern `313`-byte records, leaving missing axes/style/color/border fields; do not fill unknowns with invented global colors.
- **Version/machine scope.** All seven supplied `.prism` archives are `formatVersion 1-2-0`. The registry claims `1-5-1` support, but this corpus provides no evidence for it or native Prism 11/Mac compatibility.
- **Owner/session consistency.** Existing `issues.txt` documents Box activation fallbacks from global state and Scatter canonical axis-control inconsistencies. These are incompatible with a promise of perfect cross-tab import/save/reopen fidelity until fixed and regression-tested.
- **Auditing itself.** Some corpus scripts have XML-specific parser shortcuts different from production. Source review documentation explicitly warns about this, including UTF-16 and namespace handling; avoid declaring corpus-level success from nonproduction parsers.

## Tests independently executed

- `node scripts/test-prism-binary-contract.cjs` — **24/24 passed**.
- `node scripts/test-prism-import-integration.cjs` — **passed**.
- `node scripts/test-prism-numeric-saveback.cjs` — **21 checks passed**.
- Production per-graph import — 14 matched view pairs (six projects), 17,429 cell values equivalent; `.prism` correlation raw source imported; legacy correlation blocked by the surrogate DOM test harness.
- Production writer audit on all seven `.prism` inputs — 5 value-change round trips passed; 9 specifically blocked; 1 unassociated.
- All unpatched ZIP members of the five candidates were verified independently against their source archives.
- `scripts/test-prism-corpus-pairing.cjs` — **not executed successfully** because the environment has no installed `jszip` npm package, although bundled JSZip/pako work for source tests.
- Headless Chromium — blocked (`ERR_BLOCKED_BY_ADMINISTRATOR` at localhost). No native Windows Prism executable present; no new native screenshot or reopen evidence.

## Prioritized engineering recommendations

**P0 — Correct the physical table column mapping**. Centralize the layout including row-title, X and Y datasets, and replicate counts; remove the specialized divergent column index assumptions only when general mapping has equivalence tests for both layouts. Test all nine reproduced failures, multiple views of one shared table, title edits and leading/blank row titles. Each changed physical cell must be unique, and all unaffected members must remain byte-exact.

**P0 — Distinguish source-table import from graph restoration**. Classify the provided correlation heatmap graph as unsupported for native graph restoration (while offering clearly labeled raw-data import). Do not advertise a Box reconstruction as a successfully imported native correlation heatmap. Build a proper result-sheet/analysis dependency model for correlation and similar derived graphs.

**P1 — Create a native consistency gate for data edits to analyzed projects**. After a source observation changes, check native Prism Save As/reopen and recalculation of dependent analysis results and graph caches; where this cannot be guaranteed, block source edits or explicitly mark dependent results as requiring recalculation. Do not blindly rewrite result JSON without a validated native contract.

**P1 — Unify version-specific graph adapters into canonical owner-scoped presentation**. Resolve old 177/305 and modern 313-byte series records without heuristics. Implement axis/text/legend/annotation ownership; secondary axes; custom tick labels; per-dataset box conventions. Do not equate a parsed field with a rendered, editable, or writable field.

**P1 — Add independent, identity-based native certification**. For each supported graph family, compare (a) Prism native screenshot of input, (b) Graphitix imported screenshot, (c) edit → saved Prism → reopened/native screenshot, and (d) subsequent edit and reread. Include delayed tab switching, same-component tabs, archive reopen, and all original unrelated ZIP entries. Do not compare graph *order* across containers.

**P2 — Extend general creation/export**. Once the core graph model and serializers are validated, allow new `.prism` creation from Graphitix, with required document, data/sets, data/sheets, graph binary, fonts, IDs, and metadata. Make it a separate task from safe writeback to existing source archives.

**P2 — Widen compatibility matrix**. Include Prism 11, macOS, formatVersion 1-5-1 and truly independent PZFX export where backward compatibility is desired. Avoid inferring universal compatibility from one Prism Windows profile.

## Overall grading (qualitative, not percentage of all Prism features)

- Binary container + selected PCFF structure: **strong on tested examples**.
- Supported source-table import: **strong on six paired projects**.
- Appearance: **partial, not native-certified for these uploads**.
- Analysis/results fidelity: **incomplete**, with one demonstrated native-derived heatmap gap.
- Original `.prism` file writeback: **real but narrow** — 5/14 user-file table edits passed.
- Creating new Prism-compatible documents: **not implemented as a general writer**.
- Near-perfect compatibility as a product claim: **not justified** by available evidence.

### External context

Official GraphPad documentation describes `.prism` as ZIP/CSV/JSON for accessible data and analyses but distinguishes Save from image Export, and documents backward-format compatibility limitations. The graph-binary layout remains a separate proprietary field-serialization problem. Sources: https://www.graphpad.com/guides/prism/latest/user-guide/prism_file_format.htm ; https://www.graphpad.com/guides/prism/latest/user-guide/compatibility_between_prism_versions.htm ; https://www.graphpad.com/guides/prism/latest/user-guide/compatibility_issues_list.htm .
