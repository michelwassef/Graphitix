# Graphitix ↔ GraphPad Prism: revised structural and semantic reconstruction audit

**Date:** 7 November 2026  
**Input:** `graphitix-current(20261106-193125)(1).zip`, independent audit `prism_deep_model_2026-11-07(1).md`, bundled fixture corpus.  
**Method:** separate read-only Python inventory and PCFF grammar parser; actual Graphitix Node inspector baseline; one-variable temporary inspector probe; semantic reference reconciliation; decompressed-property and byte-level A/B diff; examination of Graphitix's import/save/readiness contracts and GraphPad's official published documentation.  
**Production modifications:** **None.** The research scripts, machine-readable inventories, and this report are separate deliverables. **No new files have been opened, edited, or saved with the proprietary Prism desktop program in this investigation.** The native Prism validation status of existing historical tests is carefully distinguished from new results.

## Executive verdict

The independent audit is directionally correct and contains a meaningful breakthrough: the project is not a collection of unrelated graph-specific file formats. There is a reusable structured PCFF graph representation underneath both legacy XML/PZFX and modern ZIP/JSON Prism containers; the project also contains native object identities and interdependent analyses, derived data, and figures.

However, a **comprehensive predictive/reversible model does not yet exist**. The independent audit prematurely treats graph-format parse success as if it implied comprehensive coverage; significantly under-models auxiliary ZIP members, graph multi-ownership, annotations/layouts, analysis outputs and invalidation; miscounts one repeatedly extracted record population; and proposes a field-lens approach without a complete authority/precedence theory or native behavioral oracle. Graphitix already implements a nontrivial native adapter and transactional writer, so an enthusiastic rewrite would **increase** risk and duplication. The highest-return next step is *formal consolidation*—identity DAG, schema-discriminated record registry, causal field contracts, and native validation—not a third independent production decoder.

**Invariants established here:** 248 parseable graph sections, 155 observed PCFF type codes, 185/187 native modern graph-to-dataset identity reconciliations (two synthetic edge fixtures), 364 distinct PZFX column directory records satisfying a single variable-length grammar, 61/61 PZFX graph associations under a minimal read-only test modification, 241 fully traversable modern named-color trees, and independent confirmation that native graph plots may be composed from datasets with distinct source-table owners. These figures describe the *retained fixtures*, not every Prism version or project in existence.

**Recommended destination:** a versioned **Native Prism Exchange IR** (intermediate representation), with two distinct graphs: the document's UUID/ID **dependency DAG**, and the nested PCFF **presentation object graph**. Properties are attached to their owner and to a contract distinguishing *explicit/inherited/automatic*, *source of truth/mirror/derived cache*, *validated editable/unknown*, and *native recomputation behavior*. Source bytes and unknown records survive by default; only validated and scoped changes are patched. A graph's inputs form an ordered list of dataset identities, **not a unique table pointer**.

---

## 1. Critical audit corrections and omissions

| Finding | Original audit or implicit conclusion | Independent reassessment | Consequence |
|---|---|---|---|
| PZFX directory instances | 889 records (849+28+12) | **364 distinct on-disk records** (338+14+12). 889 is the graph-weighted total, because a multi-graph PZFX template's table directory was scanned again for each graph. All 364 obey the proposed length grammar. | Fix sample-size reporting and fixture-independence assumptions; keep the underlying discovery. |
| PZFX native table sections | 203 across graph contexts | **109 distinct `0x8008` sections** over 40 PZFX templates; 203 is graph-weighted. 59 map to XML `Table*` identities, ~50 are generated/internal. | Avoid mistaking internal/derived native table directories for physical XML tables. |
| Graph records | 248 structural parses | **248 instances but 188 distinct graph-section byte hashes**; many near-duplicates and shared transport baselines. | Report version/family/effect coverage, not just a graph count. |
| Modern project files | JSON/CSV and graphs | Also **235 `.dt` sidecars**, **139 `used_fonts.bin`**, one PCFF layout binary, notes/info, scripts/media-related metadata. | Current document inventory and write dependency model are incomplete. |
| Graph association | Graph points to table, perhaps derived table | There is a genuine **multi-source graph with datasets owned by a raw XY table and by a nonlinear-regression result-view table**. | The canonical graph model cannot have exactly one dataset-owning table. |
| Zval properties | Five roots, 32 names | Independent decoding: **241 trees; 26,754 observed terminal values all four-byte type-1 RGBA**. This is color/presentation *only* in the observed corpus, not a complete native property model. | Target fixed binary records for size, scale, fonts, geometry, flags, annotations; do not make Zval a universal field store. |
| Modern analyses | Some analysis dependency graph | **Only 10 native analysis definitions** in current modern fixtures: 8 Survival, 1 correlation, 1 nonlinear regression. The implementation's supported Mann–Whitney profile has no corresponding retained modern analysis fixture. | ROC, ANOVA, repeated measures, multiple-comparison settings, etc., have **no meaningful native coverage**. |
| `.dt` files | Not discussed | `data.dt`/`parameters.dt` are fixed 32-hex-character markers that correlate with associated content changes, but are **not MD5/SHA256 of the raw member bytes**. Exact function remains unknown. | Before claiming native-safe data editing, test whether and when these markers require updating or are ignored/regenerated. |
| Saveback completeness | Encoded paths vs unsupported paths | Graphitix excludes some visible text/layout properties from its source-save proof (`prismDocument.isPrismIgnoredLayoutPath`). | A green saveback verdict can conceal changed native-relevant appearance; separate *local-only* from *unsaved meaningful* properties. |
| ROC source linkage | Special-case association | Current `tableImport.js` recognizes some ROC graphs by a **title regex** rather than native provenance; normal `prismCapabilities` excludes ROC writeback. | This is an import heuristic, **not demonstrated native ROC analysis editing**. |
| Legacy PZFX schema coverage | XML hierarchy partly summarized | GraphPad publishes **XDR and XSD schemas** for Prism 6/7/8 (and Prism 5 separately). An accessible third-party copy of Prism 7's XDR names **43 element types and 48 distinct attribute names**, including `HugeTable`, `Script`, `XAdvancedColumn`, `Template`. | Adopt authoritative legacy XML contracts, but validate against downloaded original official copies. |

### Evidentiary qualifications

1. The full corpus is **181 filenames**, not 181 independent authoring experiments: only **173 distinct full-file hashes**, **188 distinct PCFF graph-section hashes** among 248 graph instances, and only **46 distinct raw CSV byte hashes** among 227 CSV members.
2. **141 modern archives** contain 139 `document.json` objects declaring versions (137 `1-2-0`, 2 `1-5-1`) and two intentionally synthetic partial documents. No assertion of Prism 11 coverage is justified by this distribution.
3. A parse with no structural exceptions means the **framing is recognized**, not that each field is semantically decoded. It is entirely possible to skip and preserve 95% of the payload while claiming zero parser failures.
4. An experiment using two native-authored samples identifies candidate causal fields, but not automatically which changed bytes are authoritative, replicated, derived, or dirty-state markers.
5. Native Prism opening, visual rendering, analysis recalculation, save, close, and reopen are the ultimate application oracle. Node reimport, XML validation, byte round-trip, and Graphitix screenshot matching provide complementary evidence, not substitutes.

---

## 2. The actual native format should be viewed as five related layers

```
Prism source file
├── Layer A: transport/envelope
│   ├── .prism: ZIP members, paths, entry metadata, ordering, possible compression
│   ├── .pzfx: XML with inline base64+zlib binary Template
│   └── .pzf: legacy native binary transport (not covered by fixtures)
├── Layer B: document ontology and referential integrity
│   ├── document UUIDs and ordering; data/info/analysis/graph/layout/note sheets
│   ├── DataSheets / DataTables / DataSets / data storage & cell attributes
│   ├── AnalysisSheets / parameters / result sets / AnalysisViews
│   └── GraphSheets / linked graphs / layouts / media / scripts / provenance
├── Layer C: typed native PCFF object grammar
│   ├── structure frames, explicit open/close records, numbered record kinds
│   ├── numeric fenIDs, plot IDs, axes, drawings, text, fonts, series, legends
│   ├── nested record layouts and version-/family-specific profiles
│   └── compressed typed Zval color overlay (one known subtree)
├── Layer D: effective behavior
│   ├── raw value vs automatic flag vs inherited value vs native default
│   ├── authoritative field vs mirror vs cache vs obsolete shadow
│   ├── graph effective coordinates/layout/rendering after Prism opens
│   └── analysis recalculation and propagation into result data and graphs
└── Layer E: editing/serialization contract
    ├── source-preserving deterministic patch, referential & semantic validation
    ├── dependency DAG invalidation/recomputation policy
    ├── per-project transaction with per-tab isolation and conflict detection
    └── validated native Prism open/export/resave + lossless user-state restore
```

These layers **cannot be collapsed**. Binary decoding reveals a representation, not necessarily an effective state. Derived visual or statistical results cannot be edited coherently simply by changing an input CSV cell. Conversely, a change of a plot color generally should not rebuild data, analyses, or unrelated graphs.

**Three graphs must be distinguished:** the project *ownership graph* (which file/sheet owns an object), the *computational dependency DAG* (who depends on whom), and the *PCFF presentation graph* (nested drawing objects, style/geometry references, annotations). Confusing these produces errors such as treating a derived table as raw data, binding a line to an unrelated color, or converting one panel graph and inadvertently changing a second panel.

---

## 3. Modern `.prism` member ontology: a broader inventory

Independent inventory of 141 modern files:

| Observed member kind | Instances | Inferred/retrieved role | Current confidence |
|---|---:|---|---|
| `*.json` | **2,061** | Document, sheet, dataset, storage, analysis, views, notes, info, graphs, layouts, constants and metadata | High for structure; variable for semantics |
| `*.csv` | **227** | Stored tabular observations/results, including missing/censored/excluded and possible derived data depending on owner | High for ordinary cells; edge cases open |
| `*.dt` | **235** | 225 table-side markers and 10 analysis-parameter-side markers; exact algorithm and native role unknown | **Unknown** beyond correlation with content |
| `graphs/<UUID>/data.bin` | **187** | PCFF graph presentation and native references | High framing, partial semantics |
| `misc/used_fonts.bin` | **139** | Auxiliary binary font-use metadata; starts `PCFF`, not the regular `PCFFGRA4` graph header | Unknown grammar/authority |
| `layouts/<UUID>/data.bin` | **1** | A distinct PCFF layout/panel representation | Structural envelope recognized, deep semantics unknown |

There are **327 binary members** total (187+139+1). The graph-only PCFF census systematically excludes used-fonts and layout binaries. This matters for edited composites, typography fidelity and potentially native file integrity. Note that *the absence of examples* is not proof that a feature does not exist; some ZIP member families may simply be unrepresented.

### New: recursively enumerating modern JSON fields (not merely schema IDs)

A second independent, reproducible pass traversed **every nested object and array in all 2,061 JSON members**, assigning JSON-Pointer-like path expressions (with `[]` for array items). It found **1,364 distinct `(root schema, nested path)` pairs** across **20 root classes**: 15 schema `$id` values and five filename-based buckets for metadata without `$id`. The companion `recursive-json-ontology.json` records the type distribution, number of observations, number of distinct fixture projects, example scalar values and observed array lengths for every one of these paths. There were **zero JSON parsing/traversal errors**. This is a genuinely deeper *field inventory* than the original audit's 15 root `$id` list; it is nevertheless still **observed data, not a complete normative schema**.

Some especially informative observed path populations:

| Native schema | Distinct observed nested paths | What this exposes | Caveat |
|---|---:|---|---|
| `document.schema.json` | **280** | Document sheet organization, creator/provenance and settings | Internal variation, many fixed defaults |
| `sheets/data_sheet/data_table/data_set.schema.json` | **52** | Dataset `uid`/`fenID`, replicate/run details, cell attributes, censoring, number/text representation | Observed only |
| `sheets/graph_sheet.schema.json` | **13** | Graph metadata and ordered source dataset UUIDs | Most graph formatting is **binary**, not here |
| `analyses/survival/parameters.schema.json` | **28** | Event/censor codes, log-rank/Gehan–Breslow options, CI options and graph settings | Eight instances with little independent option variation |
| `analyses/survival/results.schema.json` | **139** | Analysis-derived results and their representation | Seven result instances, no exhaustive value-domain tests |
| `analyses/nonlinear_regression/parameters.schema.json` | **174** | Equation/initialization, weighting, constraints, fitting method, convergence, confidence method, outlier handling and output graph | **Just one native instance** |
| `analyses/nonlinear_regression/results.schema.json` | **395** | Deep hierarchy of fitted outputs, result details and statistical metadata | **Just one native instance** |

Examples of fields worth investigating directly rather than re-deriving with PCFF archaeology:

```text
AnalysisParams[NONLINEAR_REGRESSION].content.method.fittingMethod = "LS"
AnalysisParams[NONLINEAR_REGRESSION].content.method.weighting.type = "NO_WEIGHTING"
AnalysisParams[NONLINEAR_REGRESSION].content.confidence.ciMethod = "PROFILE_LIKELIHOOD"
AnalysisParams[NONLINEAR_REGRESSION].content.graph.curve.pointCount = 1000
AnalysisParams[NONLINEAR_REGRESSION].content.model.equation.parameters[]
AnalysisParams[SURVIVAL].content.data.eventCode = 1
AnalysisParams[SURVIVAL].content.data.censorCode = 0
AnalysisParams[SURVIVAL].content.calc.ciMethod = "ASYMMETRICAL"
DataSet.replicates[].cellAttributes[].attributes[] = "CENSORED" (observed)
```

The nonlinear-regression example is particularly revealing: **native equation definitions and optimizer/confidence options already exist as typed, readable JSON fields**. It is therefore inefficient to reverse engineer these same high-level options from graph pixels or binary style changes. But no one should assume that strings such as `LS` or `PROFILE_LIKELIHOOD` enumerate *all* valid native options: one sample gives one observed enum member. Use the official Prism UI or app's schema assets to expand their domains with A/B/C experiments. The table's **395** regression-result paths describe the structure of one stored result, not 395 independently decoded statistical operations.

**Implementation value:** import analysis options by UUID through the `parameters.json` ontology when genuinely present, preserving all unknown keys; serialize only fields whose native option semantics and downstream recalculation contract have been tested. This enables new analysis-family coverage without guessing graph bytes, while keeping formatting and drawn fit curves separately modelled in PCFF.

### Suggested modern project object graph

```
PrismDocument(uid/formatVersion/...)
  ├── ordered sheets.data[] ─── DataSheet(uid,fenID,tableUid)
  │                             ├── DataTable(uid,storage policy)
  │                             ├── DataSet(uid,fenID,role,replicates,attributes)
  │                             ├── data.csv / content.json / data.dt
  │                             └── formats: column, grouped, xy, survival,
  │                                 view/derived, and unobserved variations
  ├── ordered sheets.analyses[] ── AnalysisSheet(uid,fenID,class)
  │                                 ├── inputSheets[] / inputDataSets[]
  │                                 ├── parameters.json / parameters.dt
  │                                 ├── results.json (may be absent or stale)
  │                                 └── AnalysisView(uid, dataSheet uid, graphId,...)
  │                                     └── output DataSheet(s) / DataSet(s)
  ├── ordered sheets.graphs[] ── GraphSheet(uid,fenID)
  │                               ├── inputDataSets[]: **ordered many-to-many**
  │                               └── data.bin → numeric fenIDs + plot object IDs
  ├── ordered sheets.layouts[] ── LayoutSheet(...)
  │                                ├── linkedGraphSheets[]
  │                                └── data.bin / media references
  ├── info and floating notes, scripts, media, document metadata
  └── misc/used_fonts.bin, unrecognized original ZIP members
```

**DataSet `uid` and `fenID` belong to different domains.** A `DataSet` is identified by a document-level UUID; native PCFF graph records often use an integer `fenID`; plot object IDs in turn identify graphical instances. A single DataSet can have multiple plot instances and an analysis can create new derived DataSets. The correct mapping is at least:

```
DataSetUUID ⇄ numeric fenID ⇄ owner DataTableUUID / DataSheetUUID
            ⇅ (graph input order)
GraphUUID → [DataSetUUID ...] → [PlotObjectID ...] → style/annotation objects
AnalysisUUID → [source DataSetUUID ...] → [result DataSetUUID ...]
LayoutUUID → [GraphUUID ...] (potential panel geometry and transforms)
```

Do not build a single undifferentiated dictionary keyed by human-readable title. Title and sheet order are presentation metadata, not reliable identity. Validate uniqueness *within the correct scope*: IDs can be legitimately reused across different namespaces or projects. Sentinel and reference-only numeric IDs require explicit typed variants, never coercion to arbitrary dataset UUIDs.

### Real cross-table graph that breaks a single-table model

Fixture: `v10/matched-pzfx/testnew.prism`, graph `XY: Entering replicate data`. The graph declares four dataset inputs: two from the raw XY table and two from a nonlinear-regression result-view table. A writer requiring one `(dataSheetId, tableId, datasetIds[])` binding cannot faithfully claim that it owns all four sources. This is not hypothetical; it is present in the retained corpus. Graphitix's `js/shared/prismWriter.js` `graphIdentity` uses the one-table binding, and the current importer has source-projection accommodations. **Stop before extending this writer through ad hoc graph-specific exceptions.** Introduce a graph-level multi-source identity contract and retain a separate per-tab editable source projection.

### `.dt` sidecars: an intentionally open hypothesis

Observed 225 `data.dt` and 10 `parameters.dt` members contain 32 lowercase hexadecimal digits. Across fixtures, identical associated content gives identical observed tags, and changed associated content can change the tag. They do *not* match the ordinary MD5 or SHA256 digest of the raw neighboring CSV/JSON bytes. Potential explanations include a checksum of canonicalized decoded data, a database/document fingerprint, a dependency version marker, a cached-hash of an internal model, or an opaque token supplied by Prism. **None has been established.**

Differential tests should compare: CSV line ending, numeric spelling, quoting, sorted vs raw cells, deleted rows, excluded/censored flags, header order, row/column dimensions, time stamps and native Prism resave behavior. Patching CSV without updating `.dt` is a **risk to investigate**, not a demonstrated failure. Keep original `.dt` when untouched; do not fabricate a replacement digest algorithm. A third-value edit and native open/recalc/resave are needed to establish whether the marker is required, ignored or regenerated.

---

## 4. Legacy `.pzfx`: XML grammar and native binary coexist

A PZFX file is not "pure XML containing all of Prism". Its XML records cover the externally visible data-table/info/note/script scaffolding, while one or more `<Template>` elements carry compressed, base64-encoded binary representations of graphs and other state. The source table has an XML identity, and the binary graph has a separately encoded numeric dataset/table identity. A robust reader must reconcile *both*.

Observed in **40 XML projects**: 60 `Table` tags; 305 `YColumn`, 399 `Subcolumn`, 1,515 data `d` elements, 48 `RowTitlesColumn`, seven `XColumn`, three `XAdvancedColumn`, 49 `Info`, 24 `FloatingNote`, 40 `Template` elements. **No `HugeTable` appears**, though the official schema defines it. `Script` is another officially defined but not necessarily observed form.

GraphPad's official schema FAQ says Windows schemas use **XML-Data Reduced (XDR)** and Mac uses **W3C XSD**; official packages for Prism 6, 7 and 8 are downloadable, with Prism 5 separately available. Official page: https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/ . An independently accessible Prism 7 XDR-like schema copy on GitHub declares **43 XML element types and 48 distinct attribute names**, including structural entities and formatting/metadata variants. That mirror was **inspected**, but the official schema ZIP itself **could not be downloaded in this runtime**, so it has not been byte-validated against GraphPad's original file; the official archive should supersede the mirror whenever accessible.

The official GraphPad guide also documents `HugeTable` for very large data-table forms; do not hard-code a schema that only accepts `<Table>`. See https://www.graphpad.com/support/faq/prism-integrated-saves-prism-files-instruments/ .

**PZFX format invariants to test explicitly:**

- XML namespace, encoding (UTF-8/UTF-16), possible wrapper roots, whitespace and attribute order, optional sections, unknown extension elements.
- `TableSequence`/`InfoSequence` ordering distinct from native identifiers.
- `Subcolumn` `d` cell ordinal, missing cells, blank vs missing vs excluded, censored observations, representations of replicate arrays and row titles.
- `TableType`, `XFormat`, `YFormat`, `Replicates`, `Subcolumns`, transformed `XAdvancedColumn`, display formatting, locale-independent numeric parsing.
- `HugeTable` and arbitrary replicate count (not only 1/2/3).
- Info/notes/inline text runs, metadata, hyperlink fields and document scripts, without ever executing embedded scripts as part of import.
- Base64 whitespace and compressed size limits, known/unknown zlib wrappers, decompression-bomb protection, binary endianness, damaged close tags, forward compatibility.
- Native Prism's format-specific recalculation behavior: GraphPad documents that PZFX does not persist analysis results in the same way as modern Prism and recalculates analyses on reopen. Verify this for each analysis type and Prism version rather than treating it as an unconditional guarantee.

---

## 5. PCFF framing: established rules and their limitations

A recurrent binary signature is `PCFFGRA4`. The parser recognizes little-endian `u16` record type, a little-endian `u32` payload size plus bytes for non-closing records, and nested open/close sections (`0x8xxx` opens, `0x4xxx` closes) with one legacy Prism-6 closure convention. An audited parser **must** check complete consumption, plausible maximum lengths, no truncated records, exact stack closure, child position and parent scope, and sentinel-aware references. Do not resynchronize heuristically after malformed framing and then claim success.

A structural census across **248 graph sections** reveals **155 observed record codes**, counted including record families and closing markers. This is a *record grammar observation*; the type codes are not all known semantically. The supplied `pcff_record_registry.csv` separately lists each observed code, its parent scopes, payload lengths and occurrence counts. Under-represented layouts are not filled by guesswork.

### Stable graph-level families

| Record | Observed graph scope | Established structural rule | Semantic confidence |
|---|---|---|---|
| `0x8012` | 248 graph sections | Graph-level section enclosing graph identity/presentation records | High |
| `0x0015` | 248 | `u32 plotCount` + `plotCount × u32 plotObjectID`, size `4+4*N` | High |
| `0x0016` | 248 | `u16 inputCount` + `inputCount × 12` bytes, first 4 bytes of each entry are dataset fenID; size `2+12*N` | High on ID; remainder unknown |
| `0x0017` | 744 (=3×248) | 60-byte logical axis summary | Structural high; every field unknown |
| `0x8025` | 2232 (=9×248) | Logical axis segments, 134 bytes (241 graphs) or 122 bytes (7) | Partial; segments need role mapping |
| `0x00A5` | 744 (=3×248) | Axis scale records, 68 bytes (241 graphs) or 32 bytes (7) | Partial; automatic/log/unit semantics need profiles |
| `0x8028` | 862 | 144-byte plot object; first two bytes plot-object ID; dataset/series source ID at payload offset 4 (u16) in observed applicable profiles | Identity high, full style partial |
| `0x009C` | 1110 | 862 plot-level style records plus 248 graph-level four-byte records; observed styles include 177/305/313/317/321 byte layouts | Versioned family; **never dispatch by type alone** |
| `0x0852` | 241 | `Zval` typed compressed property tree, absent in seven older sections | RGBA keys high; incomplete state |
| `0x80D6` | 17 | 612-byte Pie plot subobject in observed fixtures | Structural, not fully semantically decoded |
| `0x8020`, `0x00DB`, `0x80AD`, `0x00AD`, `0x0081`, `0x0082`, etc. | Common | Text, drawing, axis geometry/appearance and other presentation families | Multiple fields still inferred/unknown |

**Do not equate logical axes with visible axes.** Even Pie graphs in the retained corpus have three axis summaries, nine axis-segment slots and three scale records. These are native reserved/presentation structures, not evidence of nine drawn axes.

### Binary profile discriminants

The 241 modern-core-axis graphs use a 134-byte `0x8025`, 68-byte `0x00A5`, and named `0x0852` tree. The seven older-core-axis examples have 122-byte `0x8025`, 32-byte `0x00A5`, no `0x0852`. Of 61 PZFX graph instances, 54 use the newer core profile, seven older. **Extension is not a serializer-version discriminator.** Similarly, `0x009C` has multiple independent lengths; Pie and rich text have their own profile dimensions. A future `1-5-1`/Prism 11 record may mix old and new subfamilies. Dispatch on *validated local record shape + references + provenance*, not one global `if (isPzfx)` or `if (isModern)`.

A serializer profile should include signature, parent scope, payload length discriminator, endianness, field layout, optional feature flags, child grammar, native version evidence, read/write capability, and fallback preservation rule. Unknown profile is not a parse failure if its bytes can be faithfully retained, but it **must block edits that would require decoding that profile**.

---

## 6. Novel correction: parameterized native PZFX table directory

The production `js/shared/prismBinary.js` filters `0x000D` records to exactly 24 bytes inside the native table-directory association logic. That excludes observed valid 36- and 48-byte replicated cases. Independent reconstruction of the actual payload proves:

```
0x000D payload:
  offset 0   u32 columnIndex
  offset 4   u32 nativeDataSetFenID
  offset 8   u32 N
  offset 12  N repetitions of opaque 12-byte subcolumn metadata
  invariant: payloadLength === 12 + 12*N
```

| N | Length | Distinct on-disk records | Graph-weighted duplicated count from original audit |
|---:|---:|---:|---:|
| 1 | 24 | **338** | 849 |
| 2 | 36 | **14** | 28 |
| 3 | 48 | **12** | 12 |
| **Total** | | **364** | **889** |

All 364 distinct records satisfy the formula; all 306 records mapped to physical XML tables are consistent with the corresponding XML replicate/subcolumn counts. Other directories are internal/generated and should not be forced into a physical XML mapping. The 12-byte subentry's full semantics remain unproved.

**Causal implementation check:** The unmodified actual Node inspector returns **49 correctly associated of 61 PZFX graphs**. A *temporary research copy* changing only the record filter to test and accept `size==12+12*N` returns **61/61**; this test made **no edits to Graphitix's production source**. This is stronger evidence than just observing the payload pattern.

**Recommended production change:** a single shared `parseTableDirectoryRecord` under a schema registry, with length-bound, integer overflow, N maximum, parent scope, negative/sentinel ID, unique index, and directory-to-XML consistency checks; both inspector and importer use it. Add tests for N=1/2/3 and synthetic N=4; preserve the existing native IDs and avoid title/ordinal fallbacks. The underlying issue already exists in root `issues.txt`; extend it, do not duplicate it.

---

## 7. Native identity, multi-graph scope, and graph-plot correspondence

### Dataset input list

For `0x0016`, derive `fenID → DataSetUUID` through `data/sets/<UUID>.json`, not through graph title or XML ordinal. Independent comparison finds **185/187** modern graph instances with `0x0016` IDs matching the exact ordered `GraphSheet.inputDataSets` vector after UUID conversion. The remaining two fixtures were deliberately synthetic and lack complete native dataset identity metadata. Dataset references `0xFFFFFFFF` and `0xFFFFFFFD` are **not ordinary owned DataSets**; tag them as explicit semantic variants (`Sentinel`, `Generated`, `UnknownReference`) until native behavior establishes meaning.

### Plot object IDs

The `0x0015` plot-object vector and corresponding `0x8028` plot objects have a separate object ID namespace. A dataset can correspond to more than one plotted object or none; generated reference lines and other objects may not have a normal source dataset. Treat each plot's style, source reference and drawing order independently of the graph input order. The original audit found 186/186 applicable modern graphs with plot object set correspondence; the independent corpus inventory found 862 `0x8028` objects across all formats. These are different denominators and not contradictory.

### Multiple source owners and graph-panel links

A figure may contain raw data, analysis results, reference lines, annotations and overlays. A layout may contain many figures, with reused or linked graphs and panel coordinates. Preservation must be keyed by graph UUID and plot object ID; changing the active Graphitix tab must not mutate the source association of another tab, even if both tabs refer to one Prism project. A legitimate same-table shared-data edit requires an explicit conflict policy (block/merge after proving disjoint cell changes), not hidden shared mutable model state.

**Refactor needed:** introduce `GraphSourceRef[] = [{datasetUid, fenId, tableUid, sheetUid, provenance, presentationRole}]`, plus graph-level input order, per-plot IDs, and an independent editable source projection. Do not destructively collapse derived datasets into raw observations. The writer's table-data operation and its graph appearance operation should address different identity layers but be staged in one source-file transaction.

---

## 8. The compressed `Zval` tree: what is truly decoded

For **241/241 graph sections with `0x0852`**, the independently traversed compressed typed tree exposes these five exact root keys:

```
IPGAxis_Array
PCFF_Graph::bkgndcolor
PCFF_GridLine_Array
PlotWithPoints_Array
SEDObject_Array
```

Across 241 trees there are **32 distinct encountered property/name keys**, and **26,754 terminal typed entries**, all observed as **type-1 four-byte RGBA** values in this corpus. Other native Prism files may contain other types, so this is a measured property of the available samples, *not a global law*. The tree's plot map contains **840 XYPlot_Map** objects corresponding to the 840 relevant plot instances in these graph sections; 22 older plot instances lack the tree.

The ontology includes axis text colors, background, grid, line/fill/border variants, symbol/error/connection colors and plot maps. Color bytes encode actual channel and alpha data; in an A/B intervention, red-to-blue and opacity edits are visible at named leaf paths. But the tree does **not** carry all font parameters, marker size, axis scale, geometry, graph body modes, reference objects, text runs, or complete statistical graph state. Those still live in fixed and nested PCFF records.

**Don't merge unrelated color scopes.** `IPGAxSeg::textcolor` may refer to a particular axis segment, not an entire graph; `SEDObject_Array` can contain many text, line and drawing objects. A recursive aggregation of every `PCFF_LineStyle::linecolor` into one chart-wide color pool loses semantic ownership. The decoder needs a parent/object/role path, not an unconstrained collection of valid RGB quadruples.

A source-preserving Zval writer must preserve unrecognized typed node tags and array ordering, enforce framing and post-inflation size limits, edit only selected leaf nodes, re-encode internal lengths, and validate the entire tree after reserialization. Prefer a typed AST rather than text substitution inside decompressed bytes.

---

## 9. Controlled experiments: a semantic-mining program, not guesswork

Existing controlled Prism-authored pairs reveal the causal fingerprint of edits:

| Experiment | Changed records/path | Strong inference | What remains unproved |
|---|---|---|---|
| Marker red→blue | Graph `0x8028`, plot `0x009C`, `0x0852`; `PCFF_Plot::symbolcolor` and `::errorcolor` | RGBA color has both typed named form and fixed-record mirror(s) | Which representation Prism treats as authoritative if they disagree |
| Marker transparency 25→50% | Two RGBA paths `ff0000bf → ff00007f`; style record alpha tracks | Four-byte alpha is opacity in observed record format | All graph/fill/marker subfamilies and legacy modes |
| Marker size 2→6 | `0x0013`, `0x8028`, `0x009C`, `0x0081`, no Zval leaf changes | Size is not an RGBA-tree setting | Units, mode flags, mirrored cached bounds, arbitrary continuous values |
| Axis thickness 2→3 pt | Many axis/drawing-family records; tree unchanged | More than one native object is affected | Parent mode, authoritative width vs geometry and quantization |
| Y axis linear→log10 | Scale/header/axis records, tree unchanged | Transform encoded outside named colors | Base-2, auto-range behavior, label formatting and invalid-data policy |
| Box→violin or bar | Graph binary and document metadata, data tables intact | Body family is presentation and need not rewrite observations | Other summary modes, cached extents, orientation and effects |

Independent `prism_diff.py` reproduced the red→blue result by **matching binary members by UUID**: one graph changed exactly three record types, another graph in the same project remained unchanged. For marker size, four record types changed and no decoded Zval path changed. Repeating a full-template compare without graph identity mapping in a multi-graph project produces false attribution.

### A/B/C/D native oracle design

1. **A**: Save an unmodified native baseline in Prism; record version, OS, file format and all selected UI field settings. Close and reopen A once to eliminate initialization artifacts.
2. **B**: Change exactly one semantic property in the UI to value B; Save As, close, reopen. Re-import native baseline and B with the research parser.
3. **C**: Change the same property to a third value C, chosen to test units, nonlinearity and rounding (e.g., thickness 2, 3 and 2.37 pt; font size 10, 14 and 12.5 pt). Build an empirical map of changes and mode flags.
4. **D**: Copy A, patch only candidate authoritative fields with Graphitix's *separately isolated* candidate lens, then reopen D in native Prism. Record actual displayed C, possible repair warnings, generated results, and native Save As output D'.
5. Compare **semantic Prism readback**, normalized PCFF records, unaffected ZIP members, Prism image exports, graph object IDs, analysis settings and native recalc. If D and D' disagree, classify every mirror/cache delta before declaring the lens safe.
6. Repeat for reverse edits (C→A), setting *automatic*→manual→automatic, blank/unknown values, first/last series, grouped replicate counts, data modifications, copied graphs, two graphs using same dataset, and cross-format Prism↔PZFX.
7. Save a corpus manifest of baseline hash, edit instruction, Prism build/platform, graph UUID, field path, expected values, observed outcome, diff report, confidence and false-positive test.

A useful **orthogonal factorial** variant tests interactions: axis log base × auto-range; marker size × error bars; color × transparency; graph family × replicate count; text run × font change; data edit × analysis recalc. Use this sparingly after single-factor causal isolation. An animation-like rapid screenshot capture cannot replace opening/reopening the actual saved file.

### Normalize nondeterministic bytes before comparing

Dates/timestamps, ZIP member ordering, serialization run order, regenerated UUIDs, recomputed extents, compressed stream differences and document `modificationDate` may legitimately change on save. Maintain both **raw hashes** (for preservation) and **canonical structural fingerprints** (for semantic comparison). Never ignore all differences in a general field family simply because a baseline native save changes it; each ignored field needs a reproducible justification. Distinguish *Prism normalizes it* from *Graphitix lost it*.

---

## 10. Native behavior contract: values are more than offsets

For each property, the answer to “can Graphitix write the decoded value?” is not simply yes/no. The model must resolve at least:

- **State mode:** explicit manual, auto, inherited/default, latent-but-inactive, or not present.
- **Source of truth:** one primary field, replicated exact mirrors, alternative profile encodings, or calculated cache.
- **Dependency:** graph header, plot style, geometry, text placement, legend layout, axis scale, table cell, analysis result and `.dt` marker.
- **Units/transforms:** Prism pt vs Graphitix CSS px, integer codes, fixed-point storage, log bases, font scaling, alpha vs transparency, endian/layout-dependent conversion. Do not assume exact real-valued reversibility for quantized fields.
- **Identity:** owner graph UUID, plot ID, DataSet UUID/fenID, table ID, axis role, text object/run ID, analysis UUID, layout panel index.
- **Native correction:** what Prism updates automatically upon open, analyze, redraw and resave, and whether it preserves values when the corresponding option is inactive.

**Authority is a testable hypothesis.** Suppose thickness appears in record P, mirrors M1 and M2, and a geometric cache C. To identify authority, construct controlled combinations on a disposable file: P-new/M-old/C-old, P-old/M-new/C-old, all-new/C-old, etc., reopen in Prism, and observe selected UI property, rendering, native resave. A Prism overwrite or read-repair warning is evidence—not a reason to bypass validation. Some fields may have no single authority: the effective value may be a function of flags and parent mode.

Proposed abstract lens:

```
NativeFieldLens {
  id; ownerType; ownerIdentity; semanticPath;
  storageProfiles[]; recordPathSelectors[];
  decode: bytes -> {stateMode, value, unit, provenance, confidence};
  inverse: (newValue, originalState, context) -> scoped patch plan;
  activationFlags[]; mirrors[]; derivedCaches[];
  fieldConstraints; versionDiscriminants;
  readOnlyReason?; nativeOracleCases[];
}
```

Do **not** implement this as a parallel codec directly imported by every graph component. Centralize in the existing `prismBinary`/`prismCodec`/`prismWriter` responsibilities and expose semantic, tab-owned values to components. The field registry expresses verified schemas and relationships, and the existing writer applies staged byte edits transactionally.

### Evidence and capability tiers

| Tier | Proof available | Permitted behavior |
|---|---|---|
| **T0: opaque** | Original bytes only | Preserve unchanged; do not claim decoded |
| **T1: structurally decoded** | Exact length/child grammar/validated references | Import structural metadata; preserve unknown subfields |
| **T2: semantically decoded** | Native A/B/C differences + alternative values/modes | Show editable conceptual value in Graphitix, but original-file write may still be blocked |
| **T3: encoder verified** | Deterministic inverse, all mirrors/flags addressed, native structural reimport passes | Allow experimental, clearly flagged writeback for exact profile; not universal |
| **T4: native-certified** | Prism open, UI semantic readback, export/image comparison, resave/reopen; negative cases tested | Mark native-write supported for exact field/profile/graph family |
| **T5: cross-version validated** | Multiple Prism major versions, platforms, graph families and modes | Broader support claims, still with explicit bounds |

**Critical distinction:** an import read being present does **not** imply a safe source writer exists. It is reasonable to offer optimistic experimental export modes, but they must be opt-in and labeled, and never secretly overwrite the only copy of someone's scientific work.

---

## 11. Analyses: the most dangerous missing portion

There are only **10 modern native analysis definitions** in the retained fixture corpus. The audit's statement that this establishes a broadly reusable analysis DAG is true *architecturally*, but not evidence of field coverage. Survival, correlation and nonlinear regression vary substantially in their stored parameter/result structures; other common statistics have no proven model from these files.

### Example: Survival dependency chain

```
Raw Survival DataSet(s) and censored cell attributes
  → AnalysisSheet(SURVIVAL), ordered input dataset UUIDs
  → analysis parameters / stored results
  → AnalysisView (e.g., survival proportions)
  → derived DataSheet and DataSet(s) with distinct fenIDs
  → graph UUID + native plot object styles/annotations
  → optional layout panel referencing graph
```

The same pattern generalizes *in shape* to ROC and fitted models, but their result structures, recalculation rules, output tables, axes, annotations and embedded statistics are not interchangeable. A source-cell edit can leave the derived curve and analysis statistics stale in a modern `.prism` ZIP. Native `.pzfx` may instead recalculate on open, but every analysis class must be behaviorally tested. A reader must distinguish **source observations**, **persisted derived outputs**, **reported statistics**, and **displayed curves** rather than folding all four into Graphitix's active table.

### Four legitimate save policies, not a single magic one

1. **Preserve results but forbid source edits** while analysis is unsupported: safe for an appearance-only edit; not an answer to a scientific data-edit request.
2. **Native recalculation contract**: modify raw source, keep analysis definition, and rely on demonstrated native Prism recalc. Requires native open/resave verification and a documented limitation for Graphitix-only reimport before Prism opens.
3. **Graphitix recomputation contract**: recompute native result tables/statistics with an explicitly equivalent engine and serialize every downstream native representation. This requires validation of algorithms/options, not merely compatible output shapes.
4. **Explicit invalidation/block**: when neither native nor Graphitix recomputation is proved, fail the original-file save of a data change (or produce a separately labelled export with stale-result warning). Never silently attach old p values or old survival estimates to modified input data.

### ROC specifically

The importer has a special `roc-analysis-title` pathway, triggered by a graph-title match, not the complete native analysis provenance. The current allowed native-write component set omits ROC. Therefore **importing ROC-looking curves is not proof of writing native ROC analyses**, and changing ROC source scores and saving unchanged derived sensitivities/specificities or AUC would violate scientific correctness. Do not infer analysis class from a graph label alone when original native IDs and parameters could be recovered.

### Required analysis corpus matrix

Acquire **minimum controlled A/B/C native fixtures** for: unpaired/paired t tests, Mann–Whitney/Wilcoxon, ordinary/repeated-measures/mixed-model ANOVA and post-hoc multiplicity, nonlinear regression and confidence bands, linear regression, Kaplan–Meier/log-rank/Cox where supported, ROC binary/multiclass/multi-score, descriptive tables, contingency/proportions, normality, correlations and transformations. For each, capture sources, parameters (all options), results, generated data tables, graphs, manually edited graphs, and altered input after calculation. Include at least one file with *two analyses on the same table* and *one graph containing both raw and derived results*.

---

## 12. Separate graph/data presentation from analysis, text and layout

A graph style or body-family change can preserve raw datasets byte-for-byte, as shown by Box→Bar and Box→Violin fixture pairs. But these edits can affect plot order, extents, error-bar cache, title geometry, legend, annotations and underlying graph layout. Writing only a type code is insufficient.

### Unresolved graph presentation families

- **Axes**: logical axis roles (bottom/top/left/right, segments, secondary axes), explicit/automatic min/max, log base, tick intervals, custom tick positions/labels, zero lines, axis breaks, crossing position, frame, grid and title placement.
- **Series/plot**: body family, raw points vs summary, replicate display, uncertainty type, mapping of colors/symbols to datasets, independent visibility, legend order, reference/threshold line, dual Y axes, continuous marker sizes and line widths.
- **Styles**: RGB/RGBA, indexed/system palette, theme inheritance, outline vs fill, opacity, patterns, stroke dashing, connectors, per-point/per-row color, Pie/Donut slice border/labels.
- **Text**: UTF-8/UTF-16, run-level fonts, superscript/subscript, bold/italic, size/weight, glyph fallback, rich text and title visibility, manual positioning, wrapping, rotation, fonts used metadata.
- **Annotations/drawings**: arbitrary labels, reference lines, free drawings, arrows, brackets, region fills, in-graph objects, transformed coordinates, reference to data and graph.
- **Layouts**: nested panels, page size, panel size/placement, graph links, copied vs linked graphics, group labels, clipping, page export, media assets and cross-graph style dependencies.

Modern layouts and the `used_fonts.bin` family remain largely unexplored in the original audit. The **one observed PCFF layout binary** is especially high-information: it can reveal a separate structured serializer for panel positioning and links to graph sheet identities. It should be independently inventoried before implementing native multi-panel edit/save. However, one file is insufficient to infer version-independent layout grammar.

### The ignored-property/save-proof hazard

`js/shared/prismDocument.js` considers several paths locally ephemeral, including UI state and derived hints (appropriately), but also visible settings such as certain title font colors/alignment, label position and broad layout paths. Current comments correctly say some have no native writer. Nevertheless **ignoring a meaningful user edit cannot establish that it persisted**. Audit every ignored path against its observed UI effect:

- `local-only`: legitimately local to Graphitix workspace, not claimed as Prism-native; explicitly tell users it will not persist to original Prism file.
- `derived-only`: recomputable Graphitix local transient; safe to omit from native source proof.
- `native-writable`: verify it through a lens and source readback.
- `unsupported-meaningful`: block exact original-file writeback or prompt to save a Graphitix project; it must not disappear behind a success indicator.

The exact policy must be implemented at one canonical point in the save transaction, not scattered `ignore` patterns in unrelated components.

---

## 13. Transaction and architecture: what should be shared, and what must not be shared

**Production architecture constraints:** Graphitix already contains `prismBinary`, `prismCodec`, `prismWriter`, `prismCapabilities`, `prismDocument`, `prismAnalyses`, import/source-retention layers, owner-scoped tabs, and tested saveback. Do not create another production Prism parser or a new unrelated parallel save engine. A sweeping rewrite is **not** supported by evidence and risks regression in existing Box/Line/Scatter/Survival/Pie cases.

Introduce a **single, document-scoped, immutable canonical source model**, created once when opening a Prism file, and referenced through independent *tab-owned editable projections*. A project can support many tabs sharing *read-only source blobs* but must never share mutable render/analysis state. All projections must be entirely isolated by tab, including tabs of the same component. Heavy parsed PCFF/cache objects can be content-addressed and shared **read-only**; changes are copy-on-write in the owning tab.

An **atomic native save transaction** must:

1. Resolve exact source file fingerprint and imported graph/table/analysis IDs; fail on ambiguous or stale source.
2. Enumerate changed owner-scoped semantic paths, including changes in multiple Graphitix tabs targeting one native file.
3. Classify each path (writable, unsupported-meaningful, local-only, derived), reject unresolved conflicts and unvalidated profiles.
4. Compute dependencies (raw data→analysis→result views→graphs→layouts and auxiliary members such as `.dt` if proven).
5. Emit a precise patch plan: ZIP member / XML node / PCFF record path / byte range / text run / property tree leaf with expected old value and hash.
6. Apply the transaction to an **independent copy** of the source; no in-place mutation during staging. Preserve unknown members/attributes and unaffected graph bytes.
7. Validate changed and unchanged references; reparse generated data, nested binary framing, typed trees, and check all affected graphs and all unmodified objects.
8. Compare semantic saved projection to user state for every meaningful field, plus untouched member hashes. Abort on unsupported meaningful changes or mismatches.
9. Atomically publish to a new path (or user-explicit overwrite with backup) and retain a native source manifest, operation log and cache fingerprints.
10. Verify Graphitix close/reopen parity and, for tier T4 certification, native Prism open/resave/export for the applicable profile.

A raw-data edit and a graph style edit should not be applied by separate competing writers that independently rewrite stale snapshots; they need one transaction's dependency and conflict plan. If two tabs edit the same table, ensure deterministic cell-level conflict detection or explicit blocking. If one tab only adjusts a graph while another changes its source table, preserve graph-specific style ownership and recompute dependent caches from the proposed final data.

### Reopen/restore parity

Graphitix reopening must restore full imported document identities, graph size, all graph parameters, observation data (including missing/excluded/censored semantics), statistics, analytical results, presentation and tab-owned caches. After reopening, a user should not notice the original tab was closed. The serialized state needs a versioned schema, immutable source member hash references, optional cached parse/analysis results, dirty-state provenance and revalidation of source existence/hashes before native save. A “cached screenshot” is not a substitute for a source editable model.

---

## 14. Evidence-driven schema registry: proposed fields and algorithms

Build a central **declarative PCFF record registry** from empirical observations. Each record entry should contain:

```
RecordSchema {
  typeId, semanticRole?, evidenceTier,
  allowedParents, payloadSizeRules, depthConstraints,
  discriminants: {localVersion, lengths, flags, graphFamily, childTypes},
  scalarFields: [{offset, type, length, endianness, unit, modeFlags, certainty}],
  arrays: [{countOffset, elementSize, idReferenceDomain, scope}],
  children: {allowedTypes, ordering, cardinality},
  preserveUnknown: true,
  nativeOracleFixtureIDs[], relatedMirrors[], derivedCaches[]
}
```

Work from repeated structural invariants before semantic interpretation. Strong candidate parameterized record grammars are observable in `0x0015`, `0x0016` and `0x000D`. For `0x009C` and `0x00DB`, derive schema profiles by *local discriminants* rather than maintaining an ever-growing one-size array of special offsets. Unknown chunks and unknown padding should be retained without canonicalization until experiments prove they are irrelevant.

### Discover semantic subtypes using composition and clustering

A useful automated approach combines:

1. **Record tree alignment** by actual graph UUID + sibling identity, using ID-tagged LCS for inserted/deleted objects rather than ordinal sequence indexes alone.
2. **Normalized field candidate detection** on aligned payloads: test for u8/u16/u32/signed integer/float32/float64/bitmask/UTF-16/length-prefixed string/color/enum with endianness and boundary constraints.
3. **Cross-fixture invariants**: variance and mutual information against controlled UI parameters, graph family, Prism version and auxiliary flags. Exclude artificial duplicates in weighting.
4. **Mirror search**: identify exact/scaled affine relationships, quantization, inverted alpha, geometry scaling, count/header parity and numerical order invariants across independent fields.
5. **Authority challenge**: patch only candidate primary, only mirror(s), all fields, conflicting flags, then native Prism open/resave; classify effective precedence empirically.
6. **Dependency perturbation**: perform controlled raw data edit, inspect changed statistical results, cached extents, `.dt`, graph binary and native Prism resave. Only then decide which changes the writer must synthesize.
7. **Uncertainty ledger**: store every hypothesis with counterexample search and expected behavior, not only a success count.

This is much faster than manually guessing an offset for each graph and parameter. However, automated correlation can only nominate hypotheses; one controlled native intervention must establish causality before enabling a writer.

### Canonical field registry example (illustrative, not a proof of a new encoder)

```
axis.y.scale = {mode:"manual", transform:{kind:"log", base:10}, min:1, max:1000}
series[plotId].marker.fill = {rgba:[255,0,0,127], sourceDatasetUid:"..."}
series[plotId].marker.size = {value:2.37, unit:"pt", profile:"..."}
text[objectId].runs = [{text:"EC50",font:{...}}, {text:"2",baseline:"subscript"}]
analysis[uuid].sources = [datasetUid1,datasetUid2]
analysis[uuid].outputs = [resultDataSetUid1,...]
layout[uuid].panels = [{graphUid, coordinateSpace, nativeTransform}]
```

Field validity requires matching the actual native file. These are **semantic targets**, not proof that all are writable today.

---

## 15. Corpus expansion: maximize information per native intervention

More files are not automatically better. Capture an orthogonal **covering array** of meaningful factors: Prism major/minor version, Windows/Mac, transport `.prism`/`.pzfx`, graph family, raw/data-derived/combined sources, replicate counts 0/1/2/3/4+, number of plots, absent/automatic/manual modes, multiple graphs per project, nested layout, special annotations and font runs, analysis types and edit states.

A high-value sequence:

**Wave 1—identity and dependency**: one graph drawn from two data tables; one graph combining raw and nonlinear-regression view; two graphs sharing one DataSet; one layout linking two graphs; one source table supporting two analyses; one table with four replicates. These directly test and break wrong general assumptions.

**Wave 2—presentation authority**: axis 2/3/2.37 pt; marker red/blue/alpha; log 2/log 10/linear + auto min/max; manually moved title; run-level font size 10/12.5/14; reference line and custom tick; one-plot/two-plot/grouped Pie. For every one: A/B/C/D native oracle.

**Wave 3—scientific dependency**: change one observation in Survival, one censored flag, one ROC score/class, one regression data point, and one analysis option; inspect analyses/result tables/graph data/.dt and native recomputation. Include multiple analyses per table and two derived graph series.

**Wave 4—compatibility**: Prism 9, 10.1, 10.6, 11 (where legally/technically available); Windows and Mac; older PZFX `HugeTable`, non-affine `XAdvancedColumn`, historical system colors, Unicode rich text, embedded images/notes/scripts; malformed references and unknown record families.

Prioritize **native-generated pairs** with recorded Prism UI action over anonymous online Prism files. Public fixture search can help breadth, but legally permitted access and anonymity/privacy must be respected; public scientific data files may contain personal labels or study metadata. Never run a public file's embedded scripts or executable commands.

---

## 16. Graphitix-specific implementation audit and root-cause actions

### P0: scientific correctness and false save success

- **Source data→analysis invalidation** (`prismWriter` + `prismAnalyses` + `prismDocument`): current analysis handling is not comprehensive. Prevent silent preservation of stale derived analysis outputs after source edit; test separate `.prism` and `.pzfx` policies. This is broader than a Survival or ROC component bug; fix shared model first.
- **Saveback path classification** (`prismDocument.isPrismIgnoredLayoutPath`, `compareSavebackProof`, `prismCapabilities`): include meaningful but unsupported edited paths in user-facing failure/warning; keep true local-only paths intentionally excluded. Establish distinct original-file save versus Graphitix workspace-save guarantees.
- **Graph multi-owner support** (`prismWriter.graphIdentity` and source projection/import association): graph input list may span multiple tables and derived sources. This demands a small planned architectural refactor rather than a local title-based exception.

### P1: strong demonstrated bugs and cheap structural wins

- **PZFX `0x000D` fixed-length parser defect**: convert 24-byte-only recognition to shared validated variable-length directory grammar, as independently proved 49→61 associations in read-only inspector. Add N=4 synthetic case and negative malformed case.
- **Authoritative legacy XML schema integration**: obtain original official GraphPad package and add schema-aware validation for supported legacy versions, preserving unknown extensions and supporting `HugeTable`; existing parser's encoding-aware extraction should remain intact.
- **Field- and object-scope identity**: stop graph-wide style color pooling from mixing axis, annotation and plot colors. Fix by native object role and ID, not by stricter RGB syntax.
- **Corpus quality / test provenance**: manifest controlled pairs, version, hashes, graph member IDs, identical/near-duplicate families, native versus synthetic status and evidence tier.

### P2: native completeness and performance

- **`.dt` and `used_fonts.bin` role**: investigate dependency before touching them; add one native A/B/C audit per family. Preserve opaque members byte-for-byte on unrelated edits.
- **Native layout parser**: inventory existing one layout and acquire controlled native layout moves/panel links before implementing writing.
- **Record registry + three-way diff**: unify current low-level offset implementations across graph components without wholesale rewrite; improve locale/unit/automatic mode mapping.
- **ROC and statistical analyses**: expand native fixture corpus to real analysis definitions and results and implement source-ID-based native mapping before writeback.

### P3: formal and reproducible certification

- **Golden Prism oracle suite**: verify open, UI field values, rendering, native save and reopen for exact supported serializer profiles; quarantine unproven profiles.
- **Metamorphic/round-trip properties**: untouched source exact preservation; write+read monotonicity; set same value yields no semantically meaningful diff; edit one graph leaves unrelated graphs identical; tab order independent; archive-reopen equivalent; changing and reverting a field restores normalized native state.
- **Coverage dashboard**: build a table of matrix `field × record profile × graph family × transport × Prism version × platform` with T0–T5 evidence; use weighted controlled experiments, not universal “percent parsed”.

### Existing issue ledger discipline

`issues.txt` already contains entries about PZFX source association, Prism save semantics, multi-table datasets and native annotation/text fidelity. Update the *existing corresponding issues* rather than appending duplicate bug lines. A production agent tasked with applying the fixes should first compare the Box/Line/Scatter/Survival/Pie components and normalize the shared Prism behavior. Do not remove any older branch until usage and negative regression tests establish it is redundant. The report itself deliberately does not mutate `issues.txt` inside the supplied program ZIP.

---

## 17. Acceptance criteria that define meaningful progress toward “full decoding”

### Layer A: transport

- Every encountered valid member is classified or preserved opaque; malformed framing fails explicitly; no loss of unknown ZIP/XML fields; byte-identical untouched assets.
- `.prism`/`.pzfx` cross-transport graph section identity is correctly recognized without assuming all sections are identical.

### Layer B: document ontology

- Every native UUID/fenID has scoped role, owner, and links. All graph `inputDataSets` and PCFF plot IDs reconcile exactly or are explicitly typed as generated/sentinel/unknown.
- Multi-owner graphs, multiple graphs per table, and analysis-derived table refs are not collapsed or inferred through titles.

### Layer C: PCFF native records

- All encountered record types have **structural** parser coverage (framing, parent, length, preservation), but **semantic** completeness is reported separately by field lens and counterexample profile.
- Each native field controlled in Graphitix is reversible with automatic/manual semantics and preserves unrelated typed records; supported continuous values are tested beyond fixture constants.

### Layer D: behavior

- A native Prism open/readback/resave agrees with user edits. Derived analysis results are recomputed, invalidated or correctly blocked according to documented behavior; no stale scientific results masquerade as current.
- Layouts, annotations, text and fonts maintain native identity and appearance on edits within certified bounds.

### Layer E: application integrity

- All importing/saving/reopening flows preserve **true per-tab isolation** and owner-based state, even for two tabs of the same component editing one project.
- Reopening is semantically indistinguishable from the original session in data, graphs, scale, analysis results and cached visual state.
- Every unsupported meaningful source edit has a user-visible diagnostic rather than a false “save succeeded.”

**Quantitative reporting:** publish separate percentages for (a) document object/ID structural coverage, (b) recognized record-family structural coverage, (c) semantically decoded user-visible fields, (d) native-certified bidirectional write coverage, (e) analysis dependency correctness, and (f) graph-family/version coverage. Do not combine those into a fabricated single “Prism format is X% decoded” number. An unknown byte count is not the same as an unknown *capability*.

---

## 18. What could produce the greatest next breakthrough?

The strong discovery is that Prism is **self-consistent across more layers than previously used**. A modern graph's JSON input UUID list and binary dataset IDs agree; a PZFX XML Y-column replicate structure predicts a binary 0x000D record length; one 0x0015 plot list predicts 0x8028 children; Zval plot maps track the plot object count; the same PCFF graph sometimes survives unchanged across `.prism` and `.pzfx` transports. These cross-layer invariants permit **constraint-solving** rather than manual field archaeology.

A next-generation format miner should assemble all identities and constraint equations first, then hunt inconsistencies. For each suspect record family, use automatically generated candidate parsers, weight by independent fixtures, and reject parsers that violate cross-section identity, declared counts, row/column shapes, timestamp/sidecar transitions, or Prism native behavior. The goal is **minimum description length with falsifiable schema constraints**: one parameterized record grammar is better than 24/36/48 special cases, but only when count, scope, and external corroboration also fit. A shorter parser that ignores data or merges different object kinds is not deeper understanding.

There are four particularly promising investigations:

1. **Decode the 12-byte 0x000D subcolumn triplets** by comparing N=1/2/3 datasets and Prism-authored changes to X/Y formats and replicate counts; determine which bytes are record position, variable type, state flags and link identity. Use the XML schema as external constraints.
2. **Solve the Zval ↔ fixed-record mirror precedence** with native contradictory-patch experiments and methodically classify 0x8028/0x009C/0x8020/0x00DB/0x00A5 field relationships.
3. **Determine what `.dt` represents** by controlled one-cell, formatting-only, parameter-only and native resave experiments. If it is a canonical digest, extract the algorithm; if a serial/version/checkpoint marker, learn Prism's invalidation rule. Either result is high leverage for safe analyses.
4. **Recover the generalized dependency DAG and layout linked-graph contract** from native analyses, result sheets, graph inputs, layout references and PCFF object IDs. This addresses entire feature families at once rather than adapting one ROC/Survival file at a time.

### Important ceiling

An arbitrary closed binary format may contain intentionally redundant and version-dependent encodings, app-dependent defaults, hidden enum mappings and algorithmic caches. **There is no honest way to certify every semantic field from the existing fixtures alone.** Even a perfect grammar cannot predict Prism's resave transformations without the application oracle (or a sufficiently complete independent compatible implementation). The recommended approach is to make unknowns explicit, attack them with high-information native experiments and preserve unknown bytes without loss.

---

## 19. Reproducible files and PowerShell usage

The companion archive `prism_reconstruction_research_toolkit_2026-11-07.zip` contains read-only scripts (`independent_inventory.py`, `recursive_json_ontology.py`, `prism_diff.py`, `validate_directory.py`, `verify_project_links.py`, `probe_pzfx_inspector.cjs`), selected recorded evidence, a structural CSV registry, and a README. The original Graphitix application is **not** changed by these scripts. Some original scripts are purpose-built for this corpus and have been made parameter-driven in the distributed archive.

```powershell
# 1. Extract the Graphitix source ZIP to a safe research copy,
#    for example C:\PrismResearch\graphitix
# 2. Extract the companion toolkit to C:\PrismResearch\toolkit
$Repo = 'C:\PrismResearch\graphitix'
$Toolkit = 'C:\PrismResearch\toolkit'
$Fixtures = Join-Path $Repo '__tests__\fixtures\prism-binary'

# Rebuild the complete JSON schema + PCFF record inventory.
python (Join-Path $Toolkit 'independent_inventory.py') $Fixtures --out (Join-Path $Toolkit 'fresh_ontology.json')

# Enumerate 1,364 observed nested paths, types, counts and examples.
python (Join-Path $Toolkit 'recursive_json_ontology.py') $Fixtures --out (Join-Path $Toolkit 'nested_json_fields.json')

# Independently validate PZFX native column/subcolumn directory records.
python (Join-Path $Toolkit 'validate_directory.py') $Fixtures

# Independently verify modern graph binary fenIDs versus JSON dataset UUIDs.
python (Join-Path $Toolkit 'verify_project_links.py') $Fixtures

# Compare corresponding graphs in two Prism-authored controlled files.
python (Join-Path $Toolkit 'prism_diff.py') `
  (Join-Path $Fixtures 'v10\controlled\treated-red.prism') `
  (Join-Path $Fixtures 'v10\controlled\treated-blue.prism') `
  --out (Join-Path $Toolkit 'red_blue_confirmed.json')

# Download the OFFICIAL GraphPad legacy schema bundle for local inspection
# (not included in the toolkit; do not substitute a third-party mirror).
Invoke-WebRequest 'https://cdn.graphpad.com/faq/1638/file/schemasstylesheets.zip' `
  -OutFile (Join-Path $Toolkit 'official_graphpad_schemasstylesheets.zip')
Expand-Archive (Join-Path $Toolkit 'official_graphpad_schemasstylesheets.zip') `
  -DestinationPath (Join-Path $Toolkit 'official_graphpad_schemas') -Force
```

To run the bundled Graphitix Node inspector comparison, see the toolkit README; the source-defined Node scripts in the original repository remain the authority for Graphitix behavior. The research tools **do not** attempt Prism native open/resave and therefore cannot certify T4 or T5 field support.

---

## 20. Sources and provenance

**Direct inputs and primary code evidence**

- Independent audit uploaded with this task, and `graphitix-current(20261106-193125)(1).zip`; inspected source include `js/shared/prismBinary.js`, `prismCodec.js`, `prismWriter.js`, `prismCapabilities.js`, `prismDocument.js`, `prismAnalyses.js`, `tableImport.js`, `issues.txt`, `docs/development/prism-exchange.md`, `__tests__/fixtures/prism-binary`.
- Machine-derived outputs: `independent-ontology.json` (full schema/record/fixture inventory), `recursive-json-ontology.json` (all 1,364 nested observed JSON paths), `pcff_record_registry.csv`, `tree-ontology.json`, `current_inspector_result.json`, `probed_inspector_result.json`, `red-blue-delta.json`, `size-2-6-delta.json`. The temporary inspector probe was *not* a change to application code.

**External references**

- GraphPad, official Prism PZFX schema/styling FAQ: https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/ . Describes the official XDR/XSD Prism 6–8 archive and separate Prism 5 artifacts. The official ZIP was **not** parsed in this session.
- GraphPad, Prism integration and XML/`HugeTable` behavior: https://www.graphpad.com/support/faq/prism-integrated-saves-prism-files-instruments/ .
- GraphPad, old PZF versus PZFX: https://www.graphpad.com/guides/prism/latest/user-guide/pzf_vs__pzfx_file_format.htm .
- GraphPad, source working copies/backups: https://www.graphpad.com/guides/prism/latest/user-guide/backing_up_prism_files.htm .
- GraphPad, script commands: https://www.graphpad.com/support/faq/list-of-all-script-commands-for-graphpad-prism/ .
- Public, **unverified official provenance**, Prism 7 XDR schema mirror inspected for element/attribute names: https://github.com/zygi/bio_tool_skills/blob/master/graphpad-prism/skills/graphpad-prism-skill/reference/Prism7XMLSchema.xml . Do not substitute this for the actual official bundle in production verification.

## Final judgment

**The most impactful result is not one more set of byte offsets.** It is a revised experimental and architectural program: separate the multiple identity domains, infer grammars by constraint from entire projects, distinguish authoritative values from mirrors and caches, treat analyses and layouts as dependencies, preserve everything unknown, and certify exact edited values against native Prism. The original audit has a credible foundation; the amended model both corrects its evidence and establishes the path from a successful structural parser to a trustworthy scientific editing application. The immediate PZFX association bug is demonstrably fixable; comprehensive native editing remains a multi-phase research and engineering effort, not a capability proven by this corpus.
