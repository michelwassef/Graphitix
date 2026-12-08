# Graphitix ↔ GraphPad Prism: evidence-driven format reconstruction

**Analysis date:** 2026-11-07  
**Repository:** `graphitix-current(20261106-193125).zip`  
**Scope:** Read-only structural archaeology of retained `.prism`/`.pzfx` project fixtures; comparison with `js/shared/prismBinary.js` and current writer/import model. No production code modified.  
**Verification:** independent Python PCFF parser and graph/analysis-link checkers; Graphitix's actual Node `prismBinary.inspectAll` run on selected PZFX binary templates.

## Executive conclusion

The correct model is **not a separate decoder for each graph or each file extension**. It is a factored system:

```
PrismProject
  transport:                 ZIP+JSON+CSV (.prism) | XML+PCFF binary (.pzfx)
  identity graph:            document → sheets → tables → datasets → analyses → results → graphs
  PCFF graph grammar:       structured nested records with explicit IDs and cross references
  PCFF serialization lenses: common axis profile, series/plot profile, drawing/text objects,
                             optional compressed typed Zval properties
  effective-property rules: inherited/automatic vs explicit + authoritative vs mirrors/cache
  native behavior contract: Prism rendering and analysis recalculation on reopen/resave
```

The **large efficiency gain** comes from inferring *parameterized record schemas*, resolving source identities with foreign keys, and learning semantic field contracts via controlled A/B/C native experiments. A verified example: a column directory thought to have 24-, 36-, and 48-byte variants is a **single variable-length record** with length `12 + 12 * N`, and `N` is stored at payload byte offset 8. All 889 observed instances fit this equation; the existing Graphitix parser wrongly accepts only 24 bytes. Generalizing the record rule resolves the binary-to-table link in all 61 PZFX graph instances in the retained corpus, compared with only 49 using the existing restriction.

## 1. Corpus, reliability, limits

| Measure | Independent observation |
|---|---:|
| Projects | **181** (141 `.prism`, 40 `.pzfx`) |
| Embedded PCFF graph sections | **248** (187 modern, 61 PZFX) |
| Parse failures | **0** in this corpus |
| Modern `document.json` objects with version | **139** (137 `1-2-0`, 2 `1-5-1`) |
| Modern JSON documents encountered | **2,061** |
| Distinct top-level JSON `$id` schema references | **15** |
| Modern dataset metadata (`DataSet`) | **896** |
| Modern graph metadata (`FENGraphSheet`) | **185** (two other graphs in deliberately synthetic files) |
| Modern analysis definitions | **10** (8 Survival, 1 nonlinear regression, 1 correlation) |
| Reconstructed modern graph references to owning tables | **596/597** (one intentionally synthetic unlinked UUID) |
| PZFX `0x000D` directory records | **889** |
| Cross-format same-name matched graph comparisons | **53** across 34 matched project filenames |

**Evidence is substantially clustered.** Many fixtures are controlled near-duplicates and some are deliberately malformed/synthetic. The dominant modern on-disk format version is `1-2-0`, not a representative survey of Prism–11 across platforms and releases. This corpus is excellent for causal comparisons, less good for population-wide support estimates. No native GraphPad Prism process was run in this investigation. The repository does retain *previous* native certification outputs and scripts (`docs/development/prism-exchange.md`); those are useful but are not a replacement for version-specific external validation.

## 2. The unified project and object model

### Modern `.prism`

A modern project contains structured, independently identifiable objects:

- `document.json`: project format version, sheet UUID lists, metadata.
- `data/sheets/<UUID>/sheet.json`: DataSheet → table (including source/result type) → dataset UUIDs.
- `data/sets/<UUID>.json`: per-dataset **`uid`** and numerical **`fenID`**, storage/replicates, cell attributes (including `CENSORED` for Survival), formatting.
- `data/...`: numerical/string tables, CSV or data-table storage and attached metadata.
- `analyses/<UUID>/sheet.json`: analysis class, original input dataset UUIDs, result-sheet IDs.
- `analyses/<UUID>/parameters.json`: typed statistical inputs/options.
- `analyses/<UUID>/results.json`: calculated results, which may become stale if underlying observations are patched without recalculation.
- `analyses/<UUID>/result_sheets/<UUID>.json`: **AnalysisView UUID → derived `DataSheet` UUID**.
- `graphs/<UUID>/sheet.json`: graph identity, title, ordered input dataset UUIDs.
- `graphs/<UUID>/data.bin`: binary PCFF graph presentation; dataset references are **numeric fenIDs**.

Example: `v10/controlled/survival-baseline-20261026.prism`:

```
Original observations  (DataSet fenID 2,3,4)
  → AnalysisSheet SURVIVAL, its inputDataSets[] contain observation UUIDs
  → AnalysisView "Survival proportions", dataSheet UUID
  → derived DataSheet (format:"view"), DataSet fenID 6,7,8
  → GraphSheet.inputDataSets[] contains corresponding derived dataset UUIDs
  → graph PCFF 0x0016 references numeric fenID 6,7,8
  → PCFF 0x8028 plot objects present styles for individual series
```

This is a **dependency DAG**, not a flat pair `(table, graph)`. The same model generalizes to ROC, fitting, PCA and other analysis-generated outputs once their actual fixtures are collected. It also explains the current Survival save inconsistency: raw observations can be changed while stored derived data and statistical results remain unchanged.

Independent check across 141 modern archives: **187** graph metadata instances; **596/597** graph dataset UUID references resolve to one owning DataSheet; **8** graphs use analysis-produced datasets (**7 Survival, 1 nonlinear-regression**). One unresolved graph is `prism-unlinked.prism`, deliberately synthetic. Across the binary ↔ JSON bridge, **185/185** real graph instances with metadata have exact ordered agreement after mapping `fenID → dataset UUID`; two synthetic fixtures contain fake IDs.

### Older `.pzfx`

PZFX stores explicit XML `<Table>`, `<YColumn>`, `<XColumn>`, `<Subcolumn>`, etc., and an embedded base64/zlib `<Template>`, which inflates to `PCFFGRA4` binary. The binary includes a **native table directory**, independently of XML table ordering. XML IDs such as `Table0` correspond to binary table sections (`0x8008`), and their `0x000D` children supply numeric dataset identities.

**Crucial policy difference:** GraphPad documents that PZFX does **not** include stored analysis *results* and recalculates them on open; modern `.prism` can contain result JSON. For analytical edits, the correctness protocol must be transport-specific. See official GraphPad older file-format guide: https://www.graphpad.com/guides/prism/latest/user-guide/pzf_vs__pzfx_file_format.htm.

## 3. One nested PCFF grammar, not hundreds of independent graph types

Independently decoded all 248 graph sections with the signature `PCFFGRA4` and record frames:

- `u16` little-endian record type;
- for non-closing records, `u32` little-endian payload length plus payload;
- structure open and close families (`0x8xxx`/`0x4xxx`); a verified Prism-6 legacy closing convention requires special handling;
- graph-level `0x8012` section containing axis, plotting, text, drawing, and property records.

**All 248 graphs** use *three logical axis summaries* (`0x0017`), *nine logical axis-segment records* (`0x8025`), and *three axis scale records* (`0x00A5`), **including Pie**. Do not interpret nine slots as nine visibly drawn axes. They are native reserved logical segments.

### Two observed core axis-serializer profiles

| Core axis profile | Graphs | Segment record `0x8025` | Scale `0x00A5` | `0x0852` named property tree |
|---|---:|---:|---:|---|
| Modern | **241** | 9 × 134 bytes | 3 × 68 bytes | Present |
| Older | **7** | 9 × 122 bytes | 3 × 32 bytes | Absent |

All 7 older graph instances are PZFX within the retained fixtures, but the format **must not be selected by extension**, because 54 of 61 PZFX graph sections contain the modern profile. Dispatch should use validated record structure and independent sub-record profiles; additional versions may exist outside the corpus.

**Do not mistakenly conclude there are only two universal Prism formats.** The profiles above describe the *core axis schema*. Independently, `0x009C` style records use sizes including 177, 249, 305, 313, 317, 321; other families (Pie, text, geometry, annotations) have their own versioned/specialized layouts. Factor these dimensions rather than inventing one monolithic version switch.

## 4. Exact and independent identity rules

### Graph inputs: `0x0016`

Payload = `u16 count` followed by `count` elements of **12 bytes each**, with the first `u32` of each element being the numeric dataset `fenID`. The record length is therefore `2 + 12 * count`. Values `0xFFFFFFFF` and `0xFFFFFFFD` have special reference/placeholder semantics, not source-dataset ownership. Match each regular fenID to `data/sets/<UUID>.json` and then to `graphs/<UUID>/sheet.json.inputDataSets` in order.

**Observed:** 185/185 valid modern graph instances with metadata have exactly matching ordered UUID vectors. No graph names, table positions, or heuristic source title matches are needed.

### Plot objects: `0x0015` + `0x8028`

The `0x0015` record has a `u32 count`, followed by `count` `u32 plot object IDs` (`length = 4 + 4 * count`). Individual `0x8028` 144-byte plot records begin with the plot-object ID (u16) and contain a numeric source dataset ID at payload byte offset 4 (u16); generated reference lines can use `0xFFFD` as the source ID. **186/186** applicable modern graph instances have plot vectors matching the exact set of plot-object IDs (604 plots total). Order and ID domain are distinct from the graph's dataset-input vector.

### Named overlay: `0x0852` `Zval` tree

The `Zval` payload contains an independently length-checked zlib-compressed **typed tree**, framed by `Zval`/`Zend`. For **241/241** modern graphs the root keys are exactly:

```
IPGAxis_Array
PCFF_Graph::bkgndcolor
PCFF_GridLine_Array
PlotWithPoints_Array
SEDObject_Array
```

Every such tree contains **3 × 3 axis presentation entries**, two grid entries, and a variable-length `SEDObject_Array`. There is an `XYPlot_Map` for **every one of the 840 plot objects** observed in these trees (counts match in 241/241 graphs).

This does **not** mean the graph format consists of only 32 named properties! The tree is largely a color/presentation overlay. Marker sizes, axis transformations, geometric extents, layout, flags, font runs and other values are recorded in the surrounding binary records. Confusing `Zval` with the complete graph state is an error.

## 5. New, production-relevant discovery: `0x000D` is parameterized, not a fixed 24-byte record

The current `js/shared/prismBinary.js:885-898` has:

```js
const columns = childrenOf(outer, section)
  .filter(record => record.type === 0x000D && record.size === 24);
```

The independently observed grammar is:

```
Record type:       0x000D    (native table column/dataset directory)
Payload[0..3]:    u32 column index
Payload[4..7]:    u32 numeric dataset ID (fenID)
Payload[8..11]:   u32 N (number of repeated subcolumn entries)
Payload[12..]:    N entries × 12 bytes
Required length:  12 + N*12
```

| `N` | Byte length | Count |
|---:|---:|---:|
| 1 | 24 | 849 |
| 2 | 36 | 28 |
| 3 | 48 | 12 |
| **Total** | | **889/889 satisfy exact formula** |

The matched XML tables corroborate the interpretation of `N`: for instance, `YFormat="replicates" Replicates="2"` has the 36-byte layout and a 3-replicate table has the 48-byte layout. **The general formula** should replace both the current hard-coded 24 and any naive whitelist of `[24,36,48]` because larger counts are predictable.

Independent resolution of 61 PZFX graph instances:

| Recognition criterion | Graphs linked to exactly one native table |
|---|---:|
| Existing `size === 24` | **49/61** |
| Validated `size === 12 + 12*N` | **61/61** |

The latter result does not mean binary table directories always have an XML counterpart: the 61 graphs' template containers include **203 table directory sections**, while 126 sections match physical XML `<Table>` IDs, and others are internal/generated. Use project graph links, not one-to-one table counts.

**Production confirmation:** running the existing `prismBinary.inspectAll()` across **all 40 PZFX fixtures / 61 graph sections** yields **49 matched and 12 unresolved**; representative files `grouped-individual-2-bar-upper.pzfx` and `C&RwKingFisher_Fig2.pzfx` return `sourceAssociation: {status:'unresolved', reason:'source-references-unmapped'}`. The independent formula-based parser resolves both correctly, including their dataset IDs. This is a real limitation of the shipped inspector's native association, although downstream import fallback can sometimes conceal it.

**Recommended fix contract (not implemented):** parse the repeated payload count with bounds, validate complete length, unique/ordered column indices, valid dataset-ID sentinel handling, and table identity before exposing it to Graphitix. Add fixture tests for N=1,2,3 and a synthetic N=4; never silently fall back to positional association when a valid native link exists.

## 6. Cross-transport equivalence: what the evidence proves

For 34 `.prism`/`.pzfx` matched project basenames, graph-title matching or single-graph pairing yielded **53 graph pairs**. **9/53** graph sections are **byte-for-byte identical**, even though the `.prism` binary was stored as a ZIP member and PZFX was stored as XML-embedded compressed/base64 template data.

One exact example is `v10/controlled/grouped-individual-2-bar-upper.*`: the extracted shared PCFF **graph section** is 20,638 bytes with SHA-256 `062776a7d2882cabf2213a47d225f80a28b4fe1a6cdaa78f6259297f31b52d9f` in both file types. The whole template bytes are not necessarily equal, because PZFX can include additional directory sections/envelopes.

The median aligned *record payload byte-equality* across all 53 graph pairs is approximately **99.94%**, yet only 9 are fully byte-identical, and differing record structures occur for some older profiles. This strongly supports a **shared graph serializer** with transport-dependent wrappers and schema evolution, not proof that every cross-transport save will produce the same appearance. Avoid the earlier cherry-picked “99.24% signature match” as if it were a comprehensive equivalence result; its pairing method selected the closest among several graphs.

The official GraphPad PZF identifier (`PCFFGRA4` at file start) adds historical context, but `.pzf` was not in this fixture corpus, so no `.pzf` compatibility claim is made: https://www.graphpad.com/support/faq/how-can-a-prism-file-be-identified/.

## 7. Controlled interventions identify *which* bytes cause appearance

The linked fixture corpus contains valuable Prism-authored A/B experiments. Align the same **graph member UUID** between files, then compare nested records *and decompressed* semantic tree paths. Failing to align graph members causes false positives in multi-graph projects.

| Controlled perturbation | Independent structural observation | Inference |
|---|---|---|
| Marker **red → blue** | Only `0x8028`, `0x009C`, `0x0852` change on one graph. `Zval` paths `PCFF_Plot::symbolcolor` and `::errorcolor` change `ff0000ff → 0000ffff` | Color lives in typed RGBA properties *and* fixed-record mirrors |
| Red marker transparency **25 → 50%** | Two RGBA paths change `ff0000bf → ff00007f`; `0x009C` alpha bytes follow | Alpha is opacity (191→127 ≈ 75%→50%), not an unrelated palette index |
| Marker **size 2 → 6** | `0x0013`, `0x8028`, `0x009C`, `0x0081` change; **no** decompressed `Zval` changes | Size is a fixed-record/geometry concern, separate from named color overlay |
| Axis thickness **2 → 3 pt** | 33 records differ across axis/drawing families; `Zval` unchanged | Many changes are consequences of an axis edit, **not** necessarily independent authoritatives |
| Y axis **linear → log10** | 22 records change; `Zval` unchanged | Scale semantics outside named-color tree |
| Box **→ violin** | Original data ZIP members remain byte-identical; only graph binary and document metadata differ | Graph type is a presentation/geometry transformation, not a new table format |
| Box **→ bar** | As above; data unchanged | Supports independent data/presentation identities |

These are *causal candidate* sets, not a license to write every changed byte. The true write contract requires discovery of **authoritative fields**, **mode flags**, **mirrors**, and **derived geometry**. Fields may be represented in multiple records, and only native Prism reopen/resave can establish which representations take priority and when its caches are regenerated.

A strong experiment uses **three values**, not just two: establish A↔B differences, selectively write a third value C to a disposable file, open in Prism, observe C, resave, and compare the normalized native output. This distinguishes coincidental dirty records from genuine semantic controls and verifies continuously variable settings.

## 8. Factor the serialization rather than hard-code graph types

Proposed internal model, to implement incrementally rather than in a large rewrite:

```
NativeDocumentIR {
  transport, projectVersion, sourceBytes, unknownNodes,
  objects: Map<UUID, DataSheet | DataSet | Analysis | AnalysisView | Graph | Layout>,
  fenToUuid: Map<number, UUID>,
  graphRecords: Map<graphUUID, PCFFGraph>,
  dependencies: DAG,
  errors: [...]
}

PCFFGraph {
  graphSectionId, plotObjectIds[], inputFenIds[],
  axisProfile, seriesProfiles[], typedPropertyTree?,
  originalRecordBytes[], recognizedFieldLenses[], opaqueRecords[]
}

FieldLens {
  semanticPath, ownerUUID, evidenceTier,
  decode(recordSchema), encode(target, originalBytes),
  activationFlags[], mirrors[], nativeReadbackChecks[],
  supportedLayoutProfiles[]
}
```

A *field lens* must be able to distinguish: (a) explicit value, (b) automatic/inherited mode, (c) non-authoritative mirrors/caches, (d) unrecognized source bytes. Import extracts semantic state but does not overwrite opaque bytes. Save applies only validated field lenses and patches the original graph members; unsupported user-visible changes are flagged, not silently marked saved.

**Architectural discipline:** Do not replace the existing transactional Prism save, graph owner isolation, or known-good decoders. `prismBinary`, `prismCodec`, `prismWriter` and the source-retention layer are substantial and have existing native certification. Introduce a shared schema/identity resolver and migrate the duplicated logic in small testable steps. Do **not** build another sprawling parallel codec.

## 9. Exploit external sources Prism already supplies

1. **Official PZFX schemas**: GraphPad publishes XML XDR (Windows) and W3C XSD (Mac) variants for Prism 5–8; they are also included in the installed application folder. Download and inspect them for the XML data object contract before writing new XML heuristics. https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/. The ZIP was **not** downloaded into this environment; do not claim it was analyzed.
2. **Modern self-describing `$id` references**: Across 2,061 JSON files in the current corpus, there are 15 root schema identifier paths. Search the installed Prism application/resources for their schema files or generate structural class contracts from retained JSON metadata. These are more productive than guessing the JSON ontology.
3. **Prism working extract**: GraphPad documents that Prism+ extracts working copies into `C:\Users\<user>\AppData\Roaming\GraphPad Software\Prism\10.0\Data`, typically folders with `.bak` names and `backup_info.json`. Monitor **copies** of these folders during one-property UI edits, then native Save As; compare per-member hashes and normalized records. Do not modify the live backup/work folder or assume every UI action immediately flushes to disk. https://www.graphpad.com/guides/prism/latest/user-guide/backing_up_prism_files.htm.
4. **Prism scripting + native exporter**: existing `scripts/audit-prism-import-corpus.cjs` and `scripts/certify-prism-native.cjs` can act as an independent rendering and resave oracle. Generate controlled variants through Prism's supported scripting operations where possible; use UI automation for other settings. https://www.graphpad.com/support/faq/list-of-all-script-commands-for-graphpad-prism/.
5. **Independent parsers**: open-source packages that read PZFX XML and modern ZIP data are useful as *independent table cross-checks*, not native graph truth sources.

## 10. Specific implementation and test sequence

**P1 — Fix the demonstrated PZFX directory schema, then test in the existing inspector.** Generalize `0x000D` as `12 + 12*N`; validate ID/position/count; verify all 61 graph associations, including 2- and 3-replicate cases. The new evidence belongs in the existing `[open][P2][2026-10-31] PZFX graph-to-table association` entry rather than creating a duplicate issue (a patch is included). Run existing Jest, PZFX and source-linking integration tests before and after.

**P1 — Centralize project identities.** On import, build `UUID ↔ fenID ↔ owner sheet ↔ native plot object` maps before graph-specific code runs. Prefer graph-level declared input IDs, and reserve per-plot source dataset IDs for style ownership/reference lines. Refuse accidental fallback to table positions when valid native identities disagree.

**P1 — Add analysis dependency awareness to Save.** For `.prism`, identify raw changed datasets → affected analyses → stored result JSON/data tables → dependent graph plots. Do not claim native-save completeness when stored results may be stale. For `.pzfx`, test that native Prism reliably recalculates on open. This must be shared across Survival, ROC, nonlinear regression, etc.

**P1 — Repair unsupported-edit detection.** Property paths excluded from saveback proof (e.g., manual title position, font colors) must not be silently marked saved. Classify as native-writable, unsupported-but-meaningful, or ephemeral; blocking or explicitly warning preserves correctness.

**P2 — Record-schema registry and A/B/C delta miner.** Build a registry for repeated PCFF record families, schema discriminants and native readback profiles. Make the corpus runner automatically report a) exact identity changes, b) record insert/delete/modify, c) decompressed property changes, d) affected semantic owners. Do not scatter hardcoded offsets by component.

**P2 — Capture missing graph/analysis families.** The current corpus has no sufficient set of ROC-native analysis cases. Capture raw ROC Prism tables, generated ROC result data, multi-score graphs, edited curves/reference lines, and paired `.prism`/`.pzfx` saves; also collect multiple modern version profiles and more Pie/Survival layouts. The present analysis cannot certify ROC-native writeback or universal graph save.

**P3 — Third-value native oracle tests.** For each field, manipulate a fresh source fixture in Prism, identify A/B/C values, patch a disposable copy via the candidate codec, open and export from Prism, perform native Save As, then compare semantic readback, pixels, untouched sheet hashes and restore parity. Keep negative fixtures: unknown schema, malformed lengths, intentionally ambiguous native IDs.

## 11. Reproducibility (Windows PowerShell)

Using the evidence toolkit and an extracted **copy** of the fixture directory:

```powershell
# Extract the archaeology toolkit into C:\PrismResearch\toolkit,
# and extract the Graphitix ZIP into C:\PrismResearch\graphitix.
cd C:\PrismResearch\toolkit
$fixtures = 'C:\PrismResearch\graphitix\__tests__\fixtures\prism-binary'
python .\verify_prism_grammar.py $fixtures -o .\verified_invariants.json
python .\trace_pzfx_links.py $fixtures .\pzfx_links.json
python .\trace_dependencies.py $fixtures .\dependency_dag.json
python .\native_ontology.py $fixtures .\native_ontology.json
```

These commands read `.prism` and `.pzfx` fixture files; they do not mutate source projects. Python 3.10+ is sufficient and no third-party Python libraries are needed.

## 12. What remains genuinely unknown

- Native **authoritative versus mirrored** fields for many 0x8020/0x00DB geometry, axis flag, rich text, legend and annotation records.
- Full variable-layout schemas for graph-family/style records (`0x009C`, `0x80D6` Pie, fonts/inline formatting, legacy cases).
- Whether graph-specific cached or drawing data can safely be invalidated, omitted or left untouched during save.
- Exact Prism recalculation/invalidation semantics for stored modern results across versions and analysis families.
- Native version/OS variations not represented by the heavily clustered current fixture set.
- Whether a field that can be decoded can be changed independently **and** remain visually correct in an actual native Prism reopen (semantic reimport cannot certify this).

Therefore, **“full comprehension” is not yet attained**, but the project model is much more constrained than a black-box byte-offset investigation: common framing, identities, dependency DAG, replicated directories, core axis profiles, object/series references, typed color overlay, and source-preserving writes are now independently demonstrable. Future effort should be spent on **unresolved semantic lenses and native behavior**, not rediscovering the same transport/record grammar for each graph family.
