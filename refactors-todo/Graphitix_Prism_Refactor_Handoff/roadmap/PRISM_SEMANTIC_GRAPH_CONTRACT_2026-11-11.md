**Execution precedence (14 November 2026):** This is the architecture/type contract, not the work order. Follow the active roadmap: Step 1 shared typography; Step 2 fill patterns and independent background/ink; Step 3 owner-executed parameter recipes; Step 4 native dependency transactions. Historical implementation checkpoints below do not override the current capability/evidence ledger. Reuse the existing source graph, renderers, owners and compiler; do not restart B0/SG inventory.

### SG04 shared XY owner and presentation checkpoints (partially implemented 2026-11-11)

`Shared.prismSemanticProjection.projectXYAxisSettings()` provides a pure deep-copying XY axis projection from the authoritative existing `resolvePrismAxisStyle()` result. `projectXYGraphVisibility()` adds a **partial** shared grid/frame/explicit-legend visibility patch; in **2D Line/Scatter** the native X/Y grid pair is retained in each owning axis state and rendered separately (per SG04.3), while other component families and native writing remain unverified; `projectXYSeriesAppearance()` shares native marker/line conversions without owning dataset/plot identities or component state. Line/Scatter commit exclusively into their respective owner sessions. `readXYAxisOwner()` and `readXYGraphVisibilityOwner()` check actual owning controls before producing E2 receipts; mismatches remain ambiguous. Scatter's native legend selection is an owner-scoped override of its data-aware defaults and persists for inactive owners. The legacy shadow-only `compare()` remains read-only. Selected Chromium/SVG/archive evidence is narrow; complete E3/E4/Electron and E5 are not certified. See `../research/SG04_XY_OWNER_INTEGRATION_EVIDENCE_2026-11-11.md` and `../research/SG04_XY_PRESENTATION_INTEGRATION_EVIDENCE_2026-11-11.md`.

# Native semantic graph view (NSGV) — implementation contract

### SG04 first read-only projection shadow (2026-11-11)

`js/shared/prismSemanticProjection.js` exports `Shared.prismSemanticProjection.compare({view, graphId, component, legacyStyle, datasetPresentation, viewDatasetIds})` as a **pure comparison service**, not an E2 component adapter. It validates the source-scoped SG01–SG03 graph, requires the exact native graph UID, refuses non-XY families, compares whitelisted axis mode/range/scale/format/length/grid/tick typography and plot occurrence shape/size/visibility, and reports `equal`, `divergent`, `missing` and `unverified` (partial source provenance) separately. Native plot IDs and source dataset UUIDs must agree; repeated datasets are not coalesced and different native plots cannot match by legend label. Native plot occurrences outside `viewDatasetIds` are counted `outOfScope`, not missing or projected. Unresolved native plot IDs carry diagnostics.

The report contains only source/member SHA-256s, scalar native/legacy values, native record offsets and diagnostics; it contains no source observations, raw PCFF bytes, saved Prism result payload, original ZIP, mutable tab state, or new writable field. `tableImport.openFile()` exposes it **only** when `inspectPrismOnly:true` AND `prismSemanticShadow:true`. It is not attached to normal import results or `.graph` archives, and the importer remains authoritative if optional shadow inspection fails. Report `coverage.applied`, `rendered` and `writable` remain zero by design. The 142-file audit and the limitations are documented in `../research/SG04_SHADOW_IMPLEMENTATION_EVIDENCE_2026-11-11.md`; selected owner-state E2, SVG observations and `.graph` recovery now exist for 2D Line/Scatter; the outstanding gate is independent Prism-original E3 comparison, complete same-component/Electron E4 and cross-family shared semantic proof. These source-side comparisons are not native Prism E5 certification.



**Normative companion to `GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md` · architecture contract; initial SG01 read-only API implemented · 11 November 2026.**

### SG03 bounded source-provenance implementation (2026-11-11)

`binaryInfo.fieldOrigins` contains parser-derived **read-only** anchors, never user-configurable byte offsets. A numeric origin is `{recordType, recordOffset, payloadOffset, byteWidth, encoding, observedValue}`; the semantic builder binds it to the source member path and SHA-256 and refuses inconsistent source/decoded values or contradictory mirrors. The native field remains *authority unknown* even when its source bytes are exact. Supported read families: axis range/mode, scale/notation/tick typography, native axis length, grid/frame, plot marker shape and size, text-style record summary, matched compact/expanded drawing geometry. These do not enable any native write permission or E2 projection. Legacy/incomplete profiles and Zval-sourced colors are partial. **Never interpret offsets into inflated Zval data as offsets into the compressed source member.** See `research/SG03_IMPLEMENTATION_EVIDENCE_2026-11-11.md` and `research/SG03_NATIVE_FIELD_ATLAS_2026-11-11.json` for exact implemented field types and E1-only evidence.

**SG02 axis-style extension:** a native `0x002A` reference under a verified `0x8020` stroke/tick owner produces `axis-style-drawing → styles-axis → x/primaryY`; this does not assert visible axis-spine rendering. Unverified radial legend and annotation references remain unresolved.

### SG02 bounded native-relationship implementation (2026-11-11)

`prismBinary.extractGraphObjectTree()` now exposes direct, offset-anchored `0x8028` plot records and `0x002F` references from the existing PCFF owner tree. `extractTexts()` exposes its actual `0x8020` drawing parent. SG02 adds `semanticRole`/`semanticRoleEvidence` on drawing nodes and source-evidenced `renders-plot`, `defines-plot-frame`, `titles-graph`, `titles-axis`, `labels-plot` edges. Contradictory role claims cannot leave a partial semantic edge. Radial 6-byte references, axis-spine/annotation roles and physical unit interpretation remain unresolved. **All such claims are E1 only**; E2/E3/E4 and native edit compilation are not enabled. See `research/SG02_IMPLEMENTATION_EVIDENCE_2026-11-11.md`.

### SG01 implementation status and deliberate restrictions (2026-11-11)

`js/shared/prismGraphSemantics.js` now exports `Shared.prismGraphSemantics.build`, `validate` and `projectableFields` under `SCHEMA_VERSION = 1`. `build()` consumes an **already decoded** `binaryInfo` and the existing `prismSourceModel` index; SHA-256 values are supplied by the verified asset loader. It copies only whitelisted metadata and never transports `rawPayload`, observations or saved native results. Structural child storage is retained as `childSourceAnchor`, not a second semantic object. Plot-object occurrence IDs remain distinct from dataset IDs; ambiguous plot IDs stay unresolved. Read-only axis range hints and partial styles do not prove display application. `projectableFields` intentionally returns `[]` until E2 owner projection is implemented and certified in SG04. The pseudocode below remains the long-term target, **not a claim of complete SG02–SG06 implementation**. For exact implementation evidence, see `../research/SG00_SG01_IMPLEMENTATION_EVIDENCE_2026-11-11.md`.

## A. Problem and boundary

Prism's saved graph is not a flat list of Graphitix parameters. It is a project/source relationship graph + a graph-object hierarchy + per-object style/geometry/text + a separate analysis dependency graph + one or more native serializers. The existing decoder and lineage model already recover meaningful parts. A *read-only semantic join* is needed to express these facts once and project them consistently into current components. It must not become a second mutable scene renderer or an alternative native binary authority.

**Owns:** a typed, *interpreted view* of one native graph and its source-linked objects/fields, with origins, uncertainties and diagnostics. **Does not own:** raw source observations or exclusions (`tableImport`/source cells), graph/project IDs and dependencies (`prismSourceModel`), presentation identity (`datasetPresentation`), editing state and render lifecycle (component session), statistical values (`prismAnalyses` + engines), original bytes or ZIP save transactions (`prismWriter`).

## B. Exact API proposal, contingent on confirming current source contracts

Suggested *one* module `js/shared/prismGraphSemantics.js` integrated after `prismBinary.inspectGraph()` and `prismSourceModel` have produced their existing results:

```js
// Contract sketch, NOT production code to paste before SG00/SG01.
Shared.prismGraphSemantics.build({
  source: { transport, sourceSha256, serializer, formatVersion, prismVersion, platform },
  graph: { uid, locator, sourceBinarySha256 },
  binaryInfo,           // EXISTING inspectGraph() object; no new parser
  sourceIndex           // EXISTING prismSourceModel index, read only
}) -> NativeGraphView;

Shared.prismGraphSemantics.validate(view) -> { ok, diagnostics };
Shared.prismGraphSemantics.projectableFields(view, ownerType) -> immutable field references;
// No setField(), writeZip(), runStats(), draw(), tab activation, or DOM APIs.
```

*Note:* The proposed builder must consume `inspectGraph()` as available **before** `tableImport.prismBinarySummary` removes unknown provenance. The current `inspectGraph().graphObjectTree` contains raw child payload (`rawPayload`); **strip** that from NSGV rather than copying it or sending it to an owner session. The source-owned original archive already retains it. Build only what can be validated from available data; if the current `inspectGraph` surface does not expose an authoritative origin for a field, either add read-only metadata to that existing API or mark its provenance unresolved—do not manufacture it.

## C. Stable graph identity and source anchor

**Graph reference** must include `sourceSha256`, transport, native graph locator/uid and the graph `data.bin` / template hash where present. `prismSourceModel` is authoritative for source relation; no duplicate source UUID map.

**Object reference:** scoped to `{sourceSha256, graphUidOrLocator, graphBinarySha256, recordOffset, kindCode, occurrence}` when a native record exists. Record offsets are valid **only within the referenced original binary hash** and must not be treated as persistent identifiers across native Save As, insertion or Graphitix regenerated output. If Prism exposes a verified semantic plot ID, store it alongside rather than fabricate one from offset. Duplicate labels are allowed; a missing ID stays unresolved and cannot support writeback.

**Property anchor:** `{memberPath, memberSha256, recordType, recordOffset, payloadOffset?, byteWidth?, interpretationProfile?}` plus scope to graph/object/source. No arbitrary record offset is safe without member and profile verification. An offset is evidence of where a value was read, not a promise that this same offset remains valid after a patch changes record sizes; reparse/rebind after edits.

**Semantic identity must not depend on** graph title, legend label, dataset title, display order alone, `0x8020` kind code alone, the globally last-imported tab, or a mutable browser node.

## D. Data shape (typed pseudocode, not the implementation type system)

```ts
type NativeGraphView = Readonly<{
  version: 1;
  source: NativeSourceRef;
  graph: NativeGraphRef;
  family: { value: string | null; candidates: string[]; evidence: NativeEvidence[] };
  objects: readonly NativeObject[];
  edges: readonly NativeEdge[];
  fields: readonly NativeField[];
  diagnostics: readonly NativeDiagnostic[];
  coverage: NativeCoverage;
}>;

type NativeObject = Readonly<{
  id: string;                 // source/graph scoped; NOT a title
  nativeRole: 'container' | 'axis' | 'plot' | 'legend' | 'text' |
              'annotation' | 'drawing' | 'unresolved';
  roleEvidence: readonly NativeEvidence[];
  sourceAnchor: NativeAnchor | null;
  originalKindCode: number | null;
  serializerProfile: 'expanded-210' | 'expanded-286' | 'short-12' |
                     'short-150' | 'unknown' | string;
  linkedNativePlotId: string | null;
  linkedDatasetUid: string | null;
  childRecordSignature: readonly string[];
  geometry: NativeGeometry | null;  // may be opaque / unknown units
}>;

type NativeField = Readonly<{
  id: string;                 // e.g. graph.axis.primaryY.range.maximum
  ownerObjectId: string;
  role: string;               // scope, not an arbitrary UI config path
  nativeStoredValue: unknown;
  effectiveValue: unknown | null;
  valueMode: 'explicit' | 'automatic' | 'inherited' |
             'remembered' | 'disabled' | 'unresolved';
  units: 'native-int' | 'pt' | 'css-px' | 'data' | 'ratio' |
         'rgba' | 'text' | 'none' | 'unknown';
  coordinateSpace: 'native-local' | 'native-graph' |
                   'data' | 'graphitix-frame' | 'unknown';
  provenance: readonly NativeAnchor[];
  authority: 'verified' | 'hypothesis' | 'conflicted' | 'unknown';
  evidence: readonly NativeEvidence[];
  dependencies: readonly string[];  // ids of fields/edges, not bytes
  readStatus: 'decoded' | 'partial' | 'unresolved' | 'unsupported';
  // NO writeEnabled boolean; writability derives from separate validated native capabilities.
}>;

type NativeEdge = Readonly<{
  from: string; to: string;
  relation: 'contains' | 'references' | 'plots-dataset' |
            'owns' | 'encoding-mirror' | 'anchors-to' | 'inherits' |
            'depends-on' | 'unresolved';
  evidence: readonly NativeEvidence[];
}>;

type NativeEvidence = Readonly<{
  kind: 'native-record' | 'identity-index' | 'structural-invariant' |
        'controlled-native-delta' | 'independent-native-reopen' |
        'render-observation' | 'restoration-observation' | 'hypothesis';
  evidenceId: string; profileId: string | null;
  status: 'observed' | 'verified' | 'hypothesis' | 'contradicted';
}>;

type NativeGeometry = Readonly<{
  nativeTuples: readonly (readonly number[])[];
  mirroredTuples: readonly (readonly number[])[] | null;
  mirrorStatus: 'matched' | 'mismatched' | 'not-applicable' | 'unknown';
  coordinateSpace: 'unknown' | 'native-graph' | 'native-local';
  units: 'unknown' | string;   // NEVER auto-assume 96-DPI CSS units
}>;
```

**Important implementation refinements:** avoid storing one verbose evidence structure on every repeated mark when a shared immutable evidence ID suffices; use plain JSON-safe objects in persistent diagnostics, not Maps/Sets/TypedArrays. Preserve origin information in source-scoped caches, *not* in every rendered SVG item. Never materialize unbounded per-cell or per-point records into a graph-object view when the original table adapter already owns them.

The view's version is the **NSGV schema version**, not Prism's format version. A future migration must preserve legacy imported `.graph` behavior when the native source is missing or not readable.

## E. Semantic graph rules and strict invariants

1. `0x8020` objects: one parent may have exactly one observed `0x00DB` child in the supported samples; treat zero/multiple as diagnostics. Expanded 210/286 mirror tuples and flags are evidence of redundancy, not authority/read precedence. Short 12/150 profiles contain **no proven expanded mirror** and are valid read-only profiles, not corrupted records.
2. Graph family: combine graph header signatures, plot children, column presentation, parts-of-whole and source-table format. A header kind `1` does **not** uniquely mean Pie. On conflict report candidates; never classify a graph on its file name or title.
3. Object role: a numeric kind code is only one input to a role hypothesis. Require graph-local containment and/or native references, source dataset/plot IDs and corroborating field signatures. Two axes in a graph do not prove kind-code global meaning. Unresolved kind stays in the model.
4. Plot instance vs source dataset: one source dataset may feed multiple native plot objects, or many graphs. Distinguish per-plot style/visibility/legend order from dataset observation identity. Use `Shared.datasetPresentation.keyFor` and the existing source index; do not use display label as a write target.
5. Text/legend/annotations: source text, original run style, visibility, position, per-object color and inheritance must remain scoped. Global aggregation of `PCFF_LineStyle::linecolor` or `IPGAxSeg::textcolor` is not proof of a graph-wide paint choice. Unmapped rich text/annotation remains read-only with a precise diagnostic.
6. Units: native geometry rectangles and expanded mirrors begin as **native integer tuples**. Inferring common unit conversion requires controlled native rendered measurements at ≥2 graph sizes and different offsets/zoom; any aspect/padding/physical-size conversion is delegated to existing `chartStyle`/`Shared.exportProjection` once proven.
7. Mode: a stored auto-range numeric bound is a *hint* unless effective/manual mode proves otherwise. Read-only `remembered` disabled values are never applied as active. Zero, `null`, missing, `false`, hidden and unresolved must not collapse.
8. Source lineage: analyses and graph-result relationships belong to the existing immutable source index. No stored native result values may enter the semantic view, owner data, `.graph` derived data, or stats runtime. Keep original archive/result files opaque for native source-preserving round-trip.
9. Scope/error containment: an unsupported field or corrupt graph cannot silently mutate a sibling graph or another tab. For fatal corruption in one graph, reject that graph; recover unrelated verified graphs where the transport permits.
10. Provenance: retain negative evidence and conflict diagnostics; keep evidence stages separate from code-path coverage. One successful output from our own codec is not independent native Prism certification.

## F. Representation-to-Graphitix projection is deliberately not a generic renderer

`tableImport` continues to choose the correct existing component for verified graph/table associations and to reject unsupported source models. A semantic view may propose a field projection *only if* it has (1) unique native source object/field scope, (2) a supported component meaning, (3) a declared unit/mode transform, and (4) a component import handler that returns E2 owner receipt and exposes E3 renderer evidence when tested. The component state remains the canonical writable target; `datasetPresentation` remains the plot identity contract.

The adapter returns per-field decisions `{ nativeFieldId, targetOwnerTabId, targetConfigPath, proposedValue, status, reason }`; it **does not** call a different tab's renderer or trigger a new native stats executor. Legacy manual config paths are allowed as migration paths but never the identity key. Unsupported fields are visible in C17 reports rather than silently dropped. The view should never be used by `draw()` to read the DOM or active tab; draw from each component's canonical session state.

Native types unsupported in Graphitix, such as unknown summary/multi-variable forms, stay as the already-implemented read-only native table/graph inspection surface. A `MVGraph` adapter needs real Prism 11+ specimens and an explicitly separate serializer profile. PZFX embedded PCFF graphs may share a semantic field but need their own locator and transport-proof mapping.

## G. Native edit compilation remains a conservative plan for the existing writer

A semantic edit is initiated by an actual **owner-state diff**, anchored to its verified original source and component owner. Construct a candidate `NativeChangePlan` using the existing plan/exact-source signatures; the edit compiler may normalize property units/modes and identify dependent mirrored record anchors, but the only executable operations are the **existing** `prismCodec` patchers called through `prismWriter`.

Proof obligations, in order:

1. Correct original source SHA, graph/plot/dataset IDs, owner tab and revision.
2. Exact declared serializer/profile and negative-case `representability(value, mode, scope)`; no default native-write permission for unknown objects, unknown units, conflict or ambiguous identity.
3. A verified inverse encoder for the source property and mode. A regex path match in `prismCapabilities` is not enough.
4. Expected old state / source anchor matches; detect externally edited baseline or stale `.graph` source. Resolve offsets **only** against the verified current candidate binary; reparse after size-changing record edits.
5. Dependency closure: all required mirror/related records changed coherently, original member metadata preserved, no unrelated bytes changed, no source observation or native statistical dependency silently stale.
6. Readback in a *separate decode operation* and explicitly versioned native Prism Save As/open/reopen certificate for each newly enabled capability.
7. Only the already accepted native writer promotes source baseline; local-only editor state remains dirty where native save cannot represent it.

The graph-semantic view is **not** a representation from which entire PCFF files may be regenerated. Lossless saveback is a bounded patch to the original archive. Unknown objects/bytes are not required to be semantically understood in order to remain preserved.

## H. Performance, caching, lifecycle, compatibility

- The original native asset and source index are scoped to a verified Prism document, and the semantic view may be cached by a complete fingerprint and schema revision. Do not use globally keyed graph titles, active-tab indices or mutable last-used graph variables.
- A source-derived cache may be reused between two tabs only when deeply immutable. All per-tab applied values, undo/redo, table grids, axes, stat signatures, result caches, render dimensions, async job generations and viewports are isolated owners and must not leak.
- For large projects, lazy graph-view construction; retain compact anchors and field summaries, not every point/CSV row, entire ZIP member or hundreds of graph/SVG clones. Record wall-time/memory and `.graph` archive size before and after integration.
- Stored `.graph` tabs already contain source bindings and native asset hashes. The view may be rebuilt after recovery from that validated asset; it must not invalidate older `.graph` archives, require a user to relink a source to view existing data, or lose cached results/graph dimensions. A failed rebuild yields an inspectable diagnostic, not loss of the original tab.
- No cross-tab impurity or background redraw from `Shared.prismGraphSemantics`. Favor pure functions and existing owner-scoped scheduling. Electron and browser must execute the same decoding contract.

## I. Specific falsification and regression matrix

| Scenario | What must be observed / rejected |
|---|---|
| A/D auto and B/C manual numeric ranges | auto mode different from remembered bounds; C 1–21 spine extends beyond tick positions and restores |
| Two plots of one dataset, same legend text | two independent plot IDs/styles, no collapsed writer target |
| Two graph sheets from one Prism source table | separate graph object/field references and independent component tabs |
| Same component in two tabs | no state/cache/renderer/toolbar/result leakage during import, switch, resize, edit, reopen |
| Expanded `0x00DB` 210/286 | coordinate/flag mirrors validated with offsets and source hash |
| Short 12/150 / malformed or contradictory mirror | profile retained read-only, diagnostics rather than fake matched geometry |
| Zval/object-local text and line colors | colors stay scoped to owning axis/plot/text/legend; no graph-wide color bleed |
| Automatic, disabled, inherited, remembered settings | no accidental promotion to explicit Graphitix state or native write |
| Pie/survival/grouped semantics | family-specific meaning preserved, no universal Cartesian rendering assumption |
| Unknown modern graph class/MVGraph | no PCFF fallback; opaque read-only until real serializer evidence |
| Prism result tampering while raw data/parameters fixed | no change in Graphitix computed statistics or curve overlays |
| Native source edit affecting an analysis | source edit blocked until certified native recalculation/invalidation; original stored result retained opaquely |
| Manually altered record offset/version/profile | writer refuses; no partial writes or silent unrelated member edits |
| Reopened `.graph` without native desktop application | full graph/data/settings/results/cache recovery via existing browser/Electron paths where supported |

**Testing ownership:** structural Node scripts for binary/semantic graphs; Jest for pure contracts and source/owner boundaries; Chromium Playwright for E2–E4 on real components; independent native Windows Prism for E5. Reuse `scripts/audit-prism-import-corpus.cjs`, `scripts/certify-prism-native.cjs` and `scripts/generate-prism-saveback-candidates.cjs`; do not implement a competing test runner.

## J. Migration gates and rollback

**SG01** is read-only and must not route production import by default; audit behavior side-by-side. At **SG04**, switch a graph-family adapter only after its behavior matches or improves on a documented baseline; keep a deterministic, clearly versioned fallback for previously supported `.graph` archives. Remove old code only with confirmed lack of callers and exact regression coverage. At **SG06**, new semantic edit planning remains behind per-field capabilities until independently E5 certified. Disabling the experimental view must leave native import/write path working unchanged; rollback is a versioned adapter gate, not source archive alteration.

On any failure to preserve source identity, render semantics, owner isolation, stats integrity or native save invariants, revert the specific adapter/codec change. Do not “recover” by reading another tab's state, loosening identity checks, copying stale results or falling back to an unverified native writer.

## K. Decisions requiring a real Prism file (and a decision protocol)

1. Are the expanded parent/child coordinate mirrors equally authoritative? Confirm by parent-only, child-only, both patched files in native Prism (after demonstrating a user-visible property depends on those coordinates). Do not experiment solely because two values are equal.
2. Which object signatures map to legends, text, annotations, custom ticks and reference lines? Use XY/Column atlases with distinct role-local changes and independent native export; classify only the proven subset.
3. How are layout panel transforms, font-resource references and graph/panel identities serialized? Require real multi-layout native projects with a single controlled rearrangement, not an isolated `.bin`.
4. How are Prism 11+ `MVGraph` graph types serialized and associated with source tables? Require true native class/profile evidence, then add a dedicated adapter.
5. Which statistical options and numerical methods are truly Prism-equivalent? Require original observations and parameter JSON plus **offline** native results as oracle, matched to existing component engines with explicit method/tolerance.

Each native fixture request must state a *falsifiable question*, why the current corpus cannot answer it, exact expected observable, affected semantic rule and what becomes possible if confirmed. Do not repeat the completed B/C auxiliary-flag experiment or demand native Prism for read-only offline architecture work.
