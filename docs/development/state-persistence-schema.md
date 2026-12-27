# State & Persistence Schema

Current-state review: 2026-11-28, against `Graphitix-summary-native-retention-full.zip`. This describes implemented contracts, not a claim of exhaustive browser, recovery or native Prism certification.

Optional `projectDetails` is an array of document-owned sections (`id`, `title`, `kind`, `notes`, `fields: [{id?,name,value}]`, optional `open`). It lives in the workspace, the archive manifest/session, and canonical journal metadata; it is copied once at checkpoint capture alongside save coverage. Appending a document retains both sets of sections with new incoming section IDs. It is independent of every component's `config.notes`.

Retained Prism descriptors carry `projectNotes` and `baselineProjectNotes` using the same section shape. Table-note sections additionally carry `tableId`. The primary project's free text is imported into `config.notes.text` through the owning Notes callback; `prismBinding.infoNoteId` and `infoNoteBaselineHtml` retain its native identity and the per-tab baseline. Native copy export merges changed note owners and blocks divergent values, including conflicts with source-owned Project Info. Export does not promote the retained baseline. Imported fields carry section-local `native:<original slot>` IDs and newly inserted fields carry `new:<random hex>` IDs. The identities travel with each field across edits, history and checkpoints; native adapters resolve surviving fields against the immutable baseline, not the current array order. Older ID-free sections receive identities only if their field sequence is unchanged at restoration. Previously edited ambiguous sections retain their .graph values but cannot authorize native field edits. Untouched native rich-text records are preserved; edits with unsupported rich formatting are blocked rather than flattened. The current Project Info/floating-note projections are plain text; the tab Notes editor stores HTML. Imported source sections optionally carry `nativeFormattingOmitted: true`, an informational provenance flag for the import notice and reopened fidelity details, excluded from editable-content comparisons. Older archives without this diagnostic retain their existing content. Native export accepts only unstyled text and plain line-break structure from edited tab Notes; both transports reject invalid Unicode scalar input. Full rich-text projection is not yet implemented. Modern version-1 uniform run offsets count Unicode scalar values, inclusive. Native PZFX field edits retain the reserved fields and require unique names and certified structure; Graphitix XML readback alone cannot certify native representability. Source fields remain shared within one retained source, while main Notes text remains tab-owned.

Each retained Prism source descriptor also stores one cloned `nativeAnalysisDescriptors` index containing the complete native analysis definitions, parameters, results and result-view descriptors discovered for that source. Component bindings may retain smaller summaries, but archive capture, recovery and fidelity reporting use the source-owned index as the authoritative cross-graph record.

Imported Prism projections persist under `dataBindings[0].projection` (version 1). `width` is the canonical native table width; `cells` maps each graph-table coordinate to a flat source index or `null`; `local` retains graph-local literals such as Line's empty X column. Optional `rowPlan` describes observation blocks, their native column roles, stable observation keys and visibility rules. Removed custom local values and exclusions stay keyed by observation identity for source undo/redo. Empty default local rows need no retained override. Earlier native bindings can reconstruct row plans from their verified table type and coordinates.

The archive dataset CSV contains the complete native source table once. Optional dataset `rows` and `columns` metadata each store `ids` and `nextId`; canonical journal dataset records retain the same directories. A direct Raw grid permutation moves existing column IDs with their values; row/column splice operations retire deleted IDs and allocate fresh IDs for inserted and padded slots. Source history restores both axes while preserving the high-water sequences, so IDs are not reused on a new branch. Older datasets without either directory receive initial sequential identities. Conflicting sibling metadata rejects hydration or archive creation. Hydration validates the directories, transfers source ownership into the workspace store and materializes each Raw view through its projection. Save checkpoints carry immutable `linkedSourceData`, `linkedSourceRows` and `linkedSourceColumns` read views separately from projected payload data. Untyped matrix replacement remains positional. Admitted native summary XY row and dataset-block operations and categorical condition/dataset-block operations use stable physical axes and shared owner metadata/history transformations. Other metadata profiles, implicit growth, linked duplication and linked schema publication remain gated (GTX-065). Native `prismBinding.sourceProjection` retains the import baseline, while supported raw inverse writes use the checkpoint's complete current native matrix, including verified observation-row count and replicate-range changes. Uncertified summary provenance is retention-only; admitted categorical Mean/SD/N source edits use the same schema-7 inverse transaction with fixed native axes and role mapping. Other typed edits are preserved in `.graph`.

Linked raw and admitted native summary source data are owned by the workspace dataset store after hydration. Each tab tracks its applied source revision and its own saved source revision independently of graph user revisions. Save checkpoints hold immutable source records so all members serialize the same revision across asynchronous work. Coverage is valid only for the same tab, user revision, dataset ID and dataset revision.

Canonical journal version 2 has a dataset directory in metadata and separate `canonical-dataset` records containing the immutable source revision, matrix, physical row/column directories and optional typed source `schema`. Linked `canonical-tab` records persist bindings and omit duplicate Raw matrices; recovery reconstructs those matrices and invalidates derived views whose recorded source revision differs. The metadata, changed tab records, current dataset records and removal of unreferenced records commit in one IndexedDB transaction. Local unload journals use the same structure. Earlier independent version 1 journals remain readable. Portable `.graph` v5/v6 retains one CSV per linked source plus independent per-tab graph state; the optional dataset `revision` field preserves the canonical nonnegative safe-integer source revision across reopen and append. Missing legacy revisions start at zero. Conflicting explicit revisions for a shared dataset are rejected. Journal recovery retains its existing canonical revision through session staging; hydration initializes both applied and saved member revisions from the admitted immutable record. Typed v6 datasets include the appropriate schema or typed projection metadata, as described below. Linked groups and independent scientific XY source lifetimes occupy one namespace during append and archive staging; rehomed independent copies retain physical axes but start revision zero. Unrelated linked groups never merge. Saved numerical output admission must verify physical source identity and effective fit proof before reuse.

Shared grid UI snapshots (`uiState.component.table`) include optional `sort: [{colId, sort}]` in sort-priority order, with physical `cN` column IDs and `asc`/`desc` direction. An empty array explicitly means unsorted; a legacy table snapshot without `sort` restores unsorted. Sorting is a presentation operation, not a source-matrix permutation. Restore sort before viewport and selection, reject malformed sort entries and conflicting table owner stamps, and do not mark the document dirty during hydration. Ordinary column-reorder publication captures the final table UI before committing the payload; local reorder history publishes after restoring source-specific structure. Linked source structural history is implemented for admitted native summary row/condition/dataset operations; broader metadata and history composition remain tracked in GTX-065.

This document describes the current persistence model used by `Main.session`, `.graph` archive save/load flows, and component payload contracts.

PCA 2D physical axis edits store `config.explicitAxisLayout` (version 1) in the owning session and archive payload. It contains numerical scales/ticks, vertical plot margins, and a coordinate-context key. Frame size stays in shared layout state; equal pixels per coordinate unit stays renderer-owned. PCA declares `cartesianRatioSource: 'layout'` so each published coordinate layout supplies the shared resize ratio, including after tick/domain changes; ordinary user ratio locks retain their existing authority. Normal draws and archive hydration use this same model, and render caches must match it before restoring. Changes to analysis data/settings, method, selected axes, manual tick intervals, or equal-axis-length mode invalidate the model. Zoom, ordinary resizing, titles, and appearance preserve it. Older archives without the model retain automatic layout.

Graph image exports store `uiState.export.transparentBackground` per workspace tab. Missing or false means an opaque background matching the graph appearance; true means transparent. Copy and Download project the same value when opened. `Main.session.setExportOptions` writes it immediately and marks the document changed; normal workspace UI capture, duplication, recovery, and archive save/load preserve it. This export preference does not change graph geometry or graph appearance.

## 1. Canonical Workspace State (`Main.session.workspaceState`)

Background workspace preparation is disposable runtime state in `Main.workspacePreparation`, not an archive field or a canonical component session. Prepared payloads are independently copied; graph fragments remain detached. Both are invalidated by owner/document identity, source references, signatures and payload/layout/render-commit versions. Reopening always hydrates normal owner sessions through the existing activation path. Preparation neither changes dirty state nor serializes DOM, managers, promises or component bindings. A loaded-workspace record is committed only after successful graph publication, including the explicit no-primary-graph case for non-renderable saved data.

Defined in `js/main/session.js`.

```js
{
  tabs: WorkspaceTab[],
  activeTabId: string | null,
  nextId: number,
  pendingDuplicateSource: string | null,
  lastActiveGraphId: string | null,
  loadedWorkspaces: Record<string, { tabId, type, payloadSignature, layoutSignature }>,
  renderedWorkspaceByType: Record<string, string>,
  renameFocusId: string | null,
  pendingClosePrompt: object | null,
  sessionFileHandle: FileSystemFileHandle | object | null,
  sessionFileName: string,
  sessionFilePath: string,
  sessionFileScope: 'tab' | 'workspace' | null,
  sessionDirty: boolean,
  sessionUserDirty: boolean,
  sessionRevision: number,
  documentOperation: { active: boolean, token: string, kind: string, status: string, fileName: string } | null,
  draggingTabId: string | null,
  dragStartIndex: number | null,
  dragOverTabId: string | null,
  dragInsertBefore: boolean
}
```

`WorkspaceTab` currently contains:

```js
{
  id: string,
  title: string,
  type: string | null,
  payload: object | null,
  payloadSignature: string | null,
  duplicateSource: string | null,
  isWelcome: boolean,
  allowClose: boolean,
  isRenaming: boolean,
  previewMarkup: string | null,
  previewSignature: string | null,
  previewMeta: object | null,
  renderCache: object | null,
  renderCacheSignature: string | null,
  renderCacheLayoutSignature: string | null,
  archiveRenderCache: object | null,
  archiveRenderCacheSignature: string | null,
  archiveRenderCacheLayoutSignature: string | null,
  layoutState: object | null,
  layoutSignature: string | null,
  userModified: boolean,
  payloadDirty: boolean,
  payloadDirtyReason: string,
  uiState: object | null
}
```

`previewMarkup` is either a bounded SVG thumbnail or one `<img>` containing a PNG data URL.
Canvas-backed graphs and SVGs above the shared size limit use the PNG form. `previewMeta.format`
is `svg` or `png`; PNG metadata also records `rasterized: true`. Checkpoints await pending PNG
work and validate tab owner, payload, layout, and generation before persisting it.

`uiState` carries non-component UI state that the user expects to round-trip across save/reopen but that does not belong in the component payload:

```js
{
  toolbarActiveSection: string | undefined,   // 'general' | 'data' | 'format' | …
  toolbarManualSection: string | undefined,
  component: {
    table: {
      firstDisplayedRow: number | undefined,
      scrollTopPx:        number | undefined,
      selection: { from: { row, col }, to: { row, col } } | undefined,
      columnWidths: Record<string, number> | undefined
    } | undefined,
    // future per-component additions go here
  } | undefined
}
```

The toolbar fields are captured/applied by `Main.session.captureWorkspaceToolbarUiState` / `applyWorkspaceToolbarUiState`. The `component` sub-tree is dispatched via the workspace registry (`Main.components.registry[type].captureUiState` / `applyUiState`) — each component reads its `Shared.hot` instance and uses `Shared.hot.captureHotUiState` / `applyHotUiState` for the table sub-state. Missing fields fall back to component defaults so older `.graph` archives still load.

The component `layout` snapshot keeps graph-frame width and height in absolute CSS pixels. Its surrounding workspace split is separate:

```js
layout.workspace = {
  version: 1,
  tableFraction: number // relative share of the horizontal table/graph split
}
```

Panel width/flex pixels are not archived. On reopen, the split is recalculated against the recipient viewport and normal component minimum widths; vertical responsive layouts use their CSS stacking rules. Older archives with two panel pixel widths are converted to a proportion when possible, otherwise they use responsive defaults.

Document lifecycle state is shared by the web and Electron builds. `sessionFileHandle` is a File System Access API handle in browsers and a lightweight desktop path handle in Electron. `sessionFilePath` is populated only when the desktop bridge has a real filesystem path. Dirty-state updates increment `sessionRevision` and emit `graphitix:document-state-change` so document UI, Autosave, and recovery do not need to duplicate tab-change logic or repeatedly snapshot an unchanged dirty session.

`documentOperation` is transient, plain-data UI state for an active document-level transaction. It is never archived. While it is active, tab activation, add/close, rename, context, and drag mutations are rejected at their command boundaries and the application shell is inert.

Manual archive saves enter `Shared.fileIO` before preparing a checkpoint. FileIO obtains the destination or existing-file write permission during the click, then requests the lazy archive payload. Canceling a picker performs no checkpoint capture or serialization. The save owns its starting document identity, target tab and revision: replacement or owner closure cancels stale work, and newer edits remain dirty. Ownership is checked across readiness, preview capture, serialization and completion; destination metadata is published only after a successful write to the current document. Autosave retains its existing readiness deferral and never opens a picker.

`sessionDirty` means the in-memory workspace has observed any state transition. `sessionUserDirty` means a user-originated change still needs persistence. Lifecycle transitions such as tab activation, archive save, autosave, recovery snapshots, and workspace binding can update runtime/cache metadata without setting `sessionUserDirty` only when they pass explicit `origin: 'lifecycle'` metadata. Missing origin metadata is treated as user-originated so future callers fail dirty rather than silently dropping a user edit.

## 2. Document UI, Autosave, And Recovery

`js/main/documentState.js` owns the filename/status cluster rendered in each workspace toolbar tab row, to the right of the `General`, `Data`, and `Format` tabs. It is not rendered on the Welcome page because the Welcome page has no workspace toolbar.

Autosave is off by default and persisted in `localStorage` under `graphitix.autosave.enabled`. When Autosave is on, there are user-originated changes, and the current `.graph` file has a writable target, `Main.sessionActions.autosaveWorkspace` writes through the same archive save path as manual save. If there is no writable target, Autosave still keeps the private recovery snapshot current without silently overwriting a user file.

Crash recovery is separate from Autosave. The rich checkpoint uses the ordinary save-grade Main.sessionActions.buildWorkspaceArchiveBlob transaction, including live owner reconciliation and exact completed render checkpoints. Browser builds store the archive and metadata together in IndexedDB. Electron commits the same bytes and metadata as one active-recovery.bin envelope under app.getPath('userData')/recovery, through serialized native IPC and a same-directory, file-synchronized atomic replacement. Legacy active-recovery.graph/.json pairs are readable for migration and are removed on clear. This is not a guarantee against storage-device or operating-system power-loss failures.

Dirty document events also use the existing owner-scoped canonical-journal IndexedDB store. A direct, already committed payload mutation or completed native-control capture calls persistCommittedRecoveryState: it synchronously writes the local mirror, schedules the coalesced journal transaction, and schedules the rich checkpoint. Canonical protection does not depend on a future graph draw. The rich checkpoint retains its trailing debounce, rotation barrier, and ordinary save-grade publication-readiness checks. Tracked controls capture after their handlers; stopped propagation uses the existing next-turn fallback, and unload repeats the synchronous capture. The journal stores canonical payload/layout/UI, linked dataset directory and completed, current owner previews. Pending, stale or suppressed images and outdated linked projections are excluded. The immutable linked source matrix can be reused as journal input without another main-thread clone. Owner records are incremental; sources are still written in full, and localStorage still mirrors the entire document. On quota exhaustion the local mirror retries without optional images. Preview publication and removal update the owning journal record without a new user revision.

Both representations carry the same recovery document identity within a document generation. Successful recovery adopts the persisted revision at the session's revision authority before marking recovered changes dirty. Selection ranks recovery metadata first, prefers the rich checkpoint at equal revision, validates individual candidates independently, and only reconstructs journals as required. A newer journal may reuse an earlier rich checkpoint's render cache only for the same recovery document, source owner and component with exact canonical payload/layout and existing archive admission evidence. The ordinary parser and restoration transaction remain authoritative; an admitted parsed archive is reused rather than parsed twice. No inactive component is mounted to manufacture a cache. Browser recovery has a random workspace namespace independent of document-generation identity. The existing IndexedDB stores use `recovery:<scope>:active-recovery`, `recovery:<scope>:meta`, `recovery:<scope>:tab:<id>` and `recovery:<scope>:dataset:<id>`; the synchronous mirror uses `graphitix.canonical-journal.v1:<scope>`. Writes, incremental pruning and save/discard cleanup are restricted to that namespace. The browser Web Locks API holds an exclusive lifetime claim, released automatically when the renderer exits. `sessionStorage` remembers a preferred namespace for reload but is never ownership evidence (duplicated windows may inherit it). Startup with a remembered namespace considers only that namespace, even if it is clean, absent or currently claimed by another window. Only a new window without a remembered namespace discovers abandoned workspaces, newest first. Startup skips live claims, compares revisions only within a workspace, and makes at most one recovery offer. A recovered namespace is adopted under its claim; declining a claimed recovery discards only that record and ends startup recovery. Other abandoned namespaces remain available to genuinely new windows. Even a clean startup remembers its current namespace, preventing later reloads from discovering unrelated history. Legacy global records are migrated only after committing the admitted archive in a new namespace; separately identified legacy documents are preserved independently. Where exclusive ownership cannot be established, only an explicitly accepted separate copy is allowed, and original records are retained. The singleton desktop recovery backend retains its existing atomic storage contract. Prism asset collection considers recovery references from every namespace, including legacy records and local-only mirrors.

Runtime ownership (GTX-082): all component runtime snapshots use explicit owner-session capture and restoration. Version-3 `__runtimeOwner` stamps identify the in-process session lifetime, capture sequence, user revision and payload version. The lifecycle rejects conflicting identities and stale stamps before restoring or publishing a record. Legacy `__internalState` is an obsolete duplicate projection, not an archive field or restoration authority; its owner claims are checked and the mirror itself is omitted. No portable archive schema change is required. Venn notes are included in its explicit runtime representation and continue to persist through the existing payload notes field. Uninitialized owners produce no runtime snapshot; failed publication cannot return an unstored fallback. Original positional and metadata owner claims must agree before workspace normalization.

Advisor state is live, tab-owned state: Box uses `session.state.stats.statsAdvisor`, Line uses `session.state.advisorState`, and Scatter, Pie, ROC, Survival and Histogram use `session.advisor`. Reads and snapshot capture preserve these objects and their answers so mounted controls keep editing the owner. Serialization creates detached copies; loading a payload or applying a runtime snapshot may replace state, followed by rebuilding its controls. Capture must never apply its own exported snapshot back into the live session.

Box, Scatter, Line, Pie, ROC and Survival use `Shared.statsAdvisor` for owner-bound projection and fresh-plan application. Disclosure hides summaries, warnings and questions together. Answer changes retain settings until explicit Apply. Line and Survival runtime capture/remember paths export snapshots without rehydrating their live sessions; explicit payload/runtime application remains the hydration boundary.

Scatter analysis controls are canonical in `session.state.analysisSettings`, separate from statistical results. The existing archive fields (`config.stats`, `config.regression` and overlay flags) retain their schema. Runtime snapshots include `analysisSettings`; older snapshots without that field retain the already hydrated owner settings. User events and advisor Apply patch these settings before controls/rendering.

For grouped raw XY data, the observation unit is an independent analysis choice: Scatter uses `session.state.analysisSettings.observationUnit` / `config.stats.observationUnit` (historical default `individual`); Line uses `session.state.controls.regressionObservationUnit` / `config.regression.observationUnit` (historical default `mean`). The choice is not inferred from marker appearance or axis policy. Entered summary tables retain their typed moments contract. Raw Scatter v3 and Line v2 calculated results must be recalculated from the current owner source under the new Scatter v4 / Line v3 observation signatures; current results retain exact-signature cache admission. Replicate slot identities do not establish biological independence or pairing.

Raw forecasting uses the model-specific `forecast-time-axis-admission-v1` result contract for `arima` and `holtWinters`. The source must have a unique, regularly spaced included time axis; the requested Holt-Winters seasonal period requires two full cycles. An unavailable forecast preserves its model ID and explicit failure reason, not a linear substitute. Saved forecast models and graph caches must match the current signed statistical input; previous calculated forecasts are recomputed from owner data. Forecast graph projections require the result signature even when trend/interval controls are off.

Forecast display extents are calculated from the signed fitted forecast and enabled interval samples, independently of the original-scale statistical inputs. Line forecast render cache metadata requires `lineForecastBoundsVersion: 1` for the forecast statistical contract; obsolete projection caches redraw without invalidating the valid fit. Line raw residual outputs use the `line:residuals` computed-view key, a matching source view revision captured with the analysis inputs, and physical row/replicate coordinates; unavailable cells remain blank. Legacy unkeyed matrices are not certified by relabeling.

Prism analysis provenance is canonical in `session.state.prismAnalysisBridges` for Scatter, Line and ROC. The bridge preserves native equation/options or ROC settings, source dataset UUIDs, result-view metadata and stored result tables/curves; it is serialized in runtime snapshots and `config.prismAnalysisBridges`. Native-results-only bridges must not be treated as Graphitix-recomputed statistics.

Histogram stores advisor state in `config.stats.advisor` and the top-level runtime snapshot `advisor` field. Only the disclosure flag and whitelisted question answers are persisted; recommendations and data summaries are recomputed from the owning tab's included, unbinned source observations, following generated frequency views back to their source. Answer changes do not apply statistical settings. Explicit Apply rechecks the current data, patches the owning `statsSettings`, then projects active controls and schedules an owner-scoped analysis draw. Capturing/remembering a Histogram runtime snapshot does not hydrate the session; explicit runtime application does. Older payloads without advisor state start closed with no answers.

Snapshot capture policy is centralized in `js/main/snapshotPolicy.js` and consumed by `Main.sessionActions` + `Main.documentState`. This keeps manual save, autosave, and recovery behavior consistent:

- Manual save / explicit archive snapshot (`archive-save`, `document-snapshot`):
  - capture render cache by default (`captureRenderCache=true`) to maximize reopen fidelity
  - preserve cache metadata for all graph tabs during snapshot flow
- Autosave (`autosave`):
  - keep snapshots lean (`captureRenderCache=false`) to reduce background overhead
  - preserve active-tab metadata only where possible
- Recovery (`lifecycle-checkpoint` with recovery mode):
  - default lean capture
  - optional **Hi-Fi recovery** opt-in through `localStorage` key `graphitix.recovery.highFidelity.enabled`
  - in Hi-Fi mode, recovery upgrades to render-cache capture only when the workspace is idle (idle gate is policy controlled), so crash restore can rehydrate visuals/stats faster without adding heavy capture on every active edit event
  - checkpoint, worker-transfer, worker-build, serialization, and storage timings are available from `Main.documentState.getRecoveryPerformance()`

Recovery snapshots are eligible only when the workspace has at least one graph tab with meaningful data according to the same `Main.session.graphTabsHaveData()` / `tabHasTableData()` heuristics used by unload prompts. Explicit discard paths clear the private recovery snapshot before continuing, so discarded changes are not offered again on the next launch.

## 3. Session Payload Shape (Archive-Level)

`Main.sessionActions.buildScopeSnapshot(context, 'workspace', options)` is the single
canonical session snapshot builder. Manual archives funnel every tab through
`Main.session.enrichTabSnapshotForArchive`. Lean recovery passes canonical owner state directly to the
archive worker, which performs cloning and runtime-id rehoming off the main thread.

```js
{
  activeIndex: number,    // index in graph tabs only (excludes welcome tab)
  tabs: [
    {
      title: string,
      type: string,
      payload: object | null,
      layout: object | null,
      previewMarkup: string | null,
      previewSignature: string | null,
      previewMeta: object | null,
      matrixSignatures: Array<{ path: Array<string | number>, signature: string }>,
      archiveRenderCache: object | null,
      archiveRenderCacheSignature: string | null,
      archiveRenderCacheLayoutSignature: string | null,
      uiState: object | null
    }
  ]
}
```

`matrixSignatures` is optional for older archives. New archives include the non-enumerable matrix signature sidecars by payload path in each tab's `tab.json`; parsing restores them before the archive cache signature is validated. The main-thread and worker writers emit the same field. This preserves render-cache provenance across JSON cloning and CSV-backed Raw data in both full and lite payload modes.

`Main.session.applySessionData()` expects this same shape when restoring.

New figures have a screen-independent 360 × 360 pixel outer frame. `layout.graphView` stores `{ version: 1, mode: 'fit' }` or `{ version: 1, mode: 'manual', zoomLevel }`. During live use, viewing intent belongs to the component session record's `runtime.graphView`; controls and the current numeric zoom are projections. Fit captures serialize unzoomed frame dimensions and zoom 1, then recalculate display scale using the recipient's browser dimensions. All components share that calculation: 80% of one third of browser width and 80% of browser height, relative to the default frame, capped at 100% and bounded by the shared zoom limits. Panel widths, labels, legends, and summary envelopes do not change default zoom. Manual zoom and resizing replace fit intent and preserve the chosen zoom. Layouts without `graphView` retain their saved numeric zoom and frame dimensions.

Viewing scale never becomes figure geometry or export size. Controls occupy the separate shared frame header and may wrap without constraining graph zoom or manual shrinking; constrained panels keep their existing horizontal scrolling. Saved resize bounds remain authoritative on hydration, including frames smaller than today's new-figure minimum. Canonical drawable dimensions subtract unzoomed frame insets. Shared text-bound measurement still has a documented zoom-dependent export-envelope defect in `issues.txt`.

Font style records are persisted inside each component's existing payload path (`config.fontStyles`, or Venn's `style.fontStyles`) through `Shared.fontControls` import/export. Title-block alignment is the optional `textAlign` property on those records; archives without it retain centered title alignment. Multiline title text remains canonical component state, while SVG line wrappers, measured bounds, and reserves are rendered or derived state and are not additional archive fields.

### Cartesian layout publication metadata

For migrated 2D Cartesian renderers, the durable sizing authority remains the tab-owned `layout`/`.svgbox` user frame. `Shared.cartesianLayout` publishes the completed `userFrame`, `plotRect`, `contentEnvelope`, rendered-axis Lock metadata, owner tab/component, publication generation, payload signature, and layout signature as derived live SVG/resizer metadata. Automatic label/significance/legend/risk-table/panel/metric reserves are **not** independent payload or layout fields. This live publication metadata describes the current rendered projection; it is not durable payload state.

The signatures have separate authority: `payloadSignature` identifies the canonical tab payload, and `layoutSignature` identifies the durable user-frame/layout state. Manual-save render caches may carry those same values only as render-cache provenance, alongside the cached Cartesian publication metadata. This provenance certifies which owner/payload/layout produced a cache; it does not publish new live geometry and is discarded when the cache is stale. A cache signature or cached publication is never a second sizing authority. Rehydration may restore that derived projection metadata and interactions, but it must never merge the cached `contentEnvelope` or measured reserves back over the canonical user frame. Lean recovery may omit the render cache and recompute the same plan from canonical owner state. Download/Copy footers and resizer controls are external UI chrome and are never persisted as graph geometry.

When a component explicitly marks a payload change as render-equivalent, the session updates both the cache envelope signature and any embedded Cartesian payload signature together. This retains valid geometry without weakening exact cache provenance; ordinary payload changes still invalidate the cache.

The archive writer schema shared by the main-thread and worker builders is defined in `js/shared/graphArchiveSchema.js`, which owns README content and per-tab archive file paths. This keeps optional entries such as `preview.json`, `render-cache.json`, and `ui-state.json` aligned between writer implementations.

### Retained Prism source documents

Imported Prism and PZFX Box sessions retain `config.quartileMethod: "prism"`; ordinary Box sessions use the existing linear method when that field is absent. The method belongs to the tab owner and participates in the distribution cache key, graph quartiles and descriptive tables. Categorical XY imports preserve raw replicates and use `config.whisker.rule: "range"`; Box whisker defaults and custom multipliers are owner-scoped and survive tab switches and archive reopen.

For imported numeric XY Scatter replicate graphs, the owning Scatter session persists `config.prismXYPresentation` in source dataset order. Entries record `individual`, `mean`, `mean-sd`, `mean-sem`, `mean-ci` or `mean-range`. A global grouped-mode choice updates every entry; reopening and inactive-tab capture use the owner state. Original-file save translates these choices through the source dataset identities and preserves unrelated native records.

Versions 4–6 `.graph` archives can carry retained `.prism` or `.pzfx` source documents. The `baseline.prism` internal path is used for both transports; `sourceFormat` identifies the actual bytes. A tab's `prismBinding` stores stable Prism sheet/table/dataset/graph IDs and a Graphitix-generated `sourceId`. `manifest.json` stores the matching source descriptor under `sourceDocuments`; the opaque original project bytes live at `sources/<sourceId>/baseline.prism`. Writers include only source projects referenced by the saved tab scope, and parsers validate safe IDs, archive paths, byte limits, byte lengths, and SHA-256 hashes before returning assets. Browser/Electron handles and write permissions are runtime-only and are never serialized. Restored sources require a fresh target association. Original-file writes use shared, source-preserving title/axis/style codecs for Box, Line, Scatter, Survival and Pie, plus supported column/grouped/XY and existing Pie data adapters. Source hashes, stable identities, located records and representability gate every edit. Survival data, unverified structural edits and unencoded settings remain blocked. Native entered-summary documents (including mixed raw/summary) are write-gated in their entirety; local editing and archive retention are available. See [Prism exchange validation](./prism-exchange.md) for the exact native validation scope and remaining release gaps.

Prism source bytes are stored in IndexedDB database schema version 2, with separate `assets` and per-window `owners` stores. Cross-window Web Locks serialize asset reads/writes/collection and hold a lifetime lock for each live owner. Collection unions live binding and pending-save assets, staged/in-flight leases, and source IDs from both local and IndexedDB recovery journals. Journal selection publishes its pins before asynchronous archive construction. Closed-window owner records are removed only after their lifetime lock is available. If coordination, storage upgrade, or recovery-root reading fails, collection stops; age-based deletion is not used.

Source descriptors and bindings use schema version 1. A binding is repeated in the manifest and per-tab metadata; disagreement is corruption. `baselineAssetId` identifies immutable source storage and can differ from `sourceId` while a document is live. Hydration allocates a fresh asset ID before activation, preserving the previous document on rollback; archive writers normalize the asset reference to the archived source ID. Portable archive metadata clears runtime previous-baseline and pending-candidate asset IDs while retaining hashes and recovery proofs. Bindings preserve both table dataset order and associated graph input order. Saveback proof schema 7 is current for eligible new raw and admitted categorical Mean/SD/N native bindings. It fingerprints canonical native/local domains separately and promotes only verified native state, preserving unsaved local edits. Schema 6 admits native-only promotion; schemas 1–5 remain readable for historical comparison but are not eligible for native writeback through the coordinator. `baselinePayloadSignatureKind: graphitix-fast-session-v1` is diagnostic only. Typed native bindings must match the owner's `config.inputData`; uncertified bindings carry `retentionOnly: true` and no proof, while admitted categorical Mean/SD/N retains schema-7 proof and original physical axes. Archive validation rejects inconsistent provenance. Independent unlink clears native authority. See the [saveback audit](./prism-import-saveback-audit-2026-11-20.md) for proof details.

## 4. Component Payload Contract

Each component payload is a JSON-serializable object with top-level keys:

- `type` (required): component type slug
- `data` (common): table matrix / workspace input data
- `config` (common): style + behavior settings
- `exclusions` (common): row/point exclusion metadata
- optional component-specific keys (`stats`, `series`, `analysis`, `style`, etc.)

For DataView-enabled components, top-level `payload.data` is the workspace primary matrix: ordinarily **Raw**, but for a source-bound computed primary (`dataBindings[0].computed`) it is the read-only computed projection. The original canonical linked source remains separately persisted and authoritative; never write a computed primary as original observations. `activeDataViewId` / `dataViews.activeViewId` identifies the visible view, while derived matrices, transform specifications, and replay execution options live under `dataViews`. `Shared.dataViewPersistence.resolveRawDataForPersistence()` is the common Raw-view authority used by component payload capture, shared table write-through, and both archive builders. Full and lite/adaptive `.graph` saves canonicalize ordinary DataViews to Raw; linked/computed primaries are restored from the canonical source and recipe. Independent lite/adaptive saves move the Raw matrix to `raw/data.csv`; linked owners use the shared dataset directory instead. Deterministic transform views may omit their matrices only when their transform and exact execution options are serialized, and are replayed on reopen, while specialized/materialized or user-edited derived views retain their matrices inline because replay would not reproduce the saved session exactly. A source-view matrix mutation recursively invalidates replayability for every existing descendant view, so a descendant generated before the mutation is materialized rather than silently recomputed from newer source data on reopen.

## 5. Default Payload Baselines by Component

Derived from each `createEmptyPayload` implementation.

- `venn` (`js/components/venn.js`)
  - top-level: `type`, `data`, `style`, `notes`, `analysis`
  - `data.table` stores the complete table matrix, including sets beyond the first three columns
  - legacy labels/lists/count fields (`labelA..labelC`, `listA..listC`, `nA..nABC`) remain for backward compatibility; legacy A/B/C values override only their corresponding first three table columns when they differ

- `box` (`js/components/box.js`)
  - top-level: `type`, `data`, `exclusions`, `config`
  - `config.stats` pre-seeded with test/correction/assumption defaults; new sessions request automatic post-hoc selection, while archives missing `postHoc` hydrate as legacy `standard`
  - `config.stats.correctionExplicit` records whether the correction was explicitly selected, so ANOVA-pooled comparisons can default to Holm without replacing a saved correction choice

- `scatter` (`js/components/scatter.js`)
  - top-level: `type`, `data`, `exclusions`, `series`, `config`
  - `config.regression` and `config.stats` pre-seeded

- `pca` (`js/components/pca.js`)
  - top-level: `type`, `data`, `exclusions`, `stats`, `config`
  - defaults for method title, axis selection, rotation quaternion

- `line` (`js/components/line.js`)
  - top-level: `type`, `data`, `exclusions`, `series`, `config`
  - `config.series` initialized

- `heatmap` (`js/components/heatmap.js`)
  - top-level: `type`, `data`, `exclusions`, `stats`, `config`

- `surface` (`js/components/surface.js`)
  - top-level: `type`, `data`, `exclusions`, `stats`, `config`

- `roc` (`js/components/roc.js`)
  - top-level: `type`, `data`, `exclusions`, `stats`, `config`

- `survival` (`js/components/survival.js`)
  - top-level: `type`, `data`, `exclusions`, `stats`, `config`

- `hist` (`js/components/hist.js`)
  - top-level: `type`, `data`, `exclusions`, `config`
  - `config.seriesLayout`: `{ display, arrangement, sharedY }`; `display` is `overlay` or `panels`, and `arrangement` is `auto`, `horizontal`, `vertical`, or `grid`. The contract applies identically to Histogram and Density modes. Separate panels always share the X domain; Histogram panels also share pooled bin edges, while Density panels evaluate each KDE over that common domain. `sharedY` controls whether panel Y domains are common or series-specific. A user layout change updates the owning Histogram session first and then synchronously flushes the complete owner payload/runtime through `Main.session.persistUserModifiedTabState()` before its structural redraw is scheduled. Runtime snapshots may seed `seriesLayout` only for a tab with no existing Histogram owner session; otherwise the live owner value is retained during runtime replay. The second-row panel controls, axis-label reserves, regular tick thinning, and legend viewport envelopes are derived rendering state only: they are recomputed/projected per draw or activation, never persisted independently, and cannot change the common panel plot dimensions.

- `pie` (`js/components/pie.js`)
  - top-level: `type`, `data`, `exclusions`, `config`

## 6. Dirty-Tracking and Signatures

`Main.session` computes payload/layout signatures via `serializePayloadSignature` and tracks deltas in:

- `tab.payloadSignature`
- `tab.layoutSignature`
- `workspaceState.sessionDirty`
- `workspaceState.sessionUserDirty`
- `tab.userModified`
- `tab.payloadDirty`

For clean, loaded tabs, `tab.payload` is authoritative. Save/recovery/archive paths with autosave-like reasons return the existing payload unchanged and do not query the live component. During the migration period, live component state is flushed only for mounted tabs whose payload is dirty. Standard AG Grid edits update payloads directly through `Main.session.updateTabPayload()`, using component `applyTablePayloadChanges()` hooks for non-matrix payload shapes and preserving attached `dataViews` payloads when a component has them. Shared style helpers, Venn controls/analysis/style updates, and tab-state undo/redo also route through explicit user-origin session APIs. Stats-heavy components use `Main.session.persistUserModifiedTabState()` to mark user-origin changes before flushing their mounted component state, while layout-only user actions mark the tab/session user-dirty without forcing payload capture. Dirty state is cleared after successful archive save/load.

## 7. Scope Semantics

Current save/load supports two scopes via `Main.sessionActions`:

- `tab`: single active workspace tab persisted
- `workspace`: all graph tabs persisted

The last used scope is tracked in `workspaceState.sessionFileScope` and influences default save behavior.

## 8. Cross-Component Persistence Validation

Run `npm run test:persistence-matrix` after payload, session, archive, recovery, or shared-control changes.

The browser matrix opens every component, discovers scalar graph parameters from its canonical payload roots, applies safe non-default sentinels, and checks the real manual-save and recovery archive paths. It then resets the component and verifies file reopen and recovery restoration. Structured modes and complex collections are explicitly classified because they require component-specific semantic tests.

## 9. Safe Change Checklist (Persistence)

When adding/changing persisted fields:

1. Update `getPayload()` and `loadFromPayload()` in the owning component together.
2. Ensure `createEmptyPayload()` initializes sensible defaults for missing keys.
3. Keep payload JSON-serializable (avoid DOM nodes/functions/cyclic refs).
4. Verify `buildScopeSnapshot()` and `applySessionData()` still round-trip.
5. Add/update tests for both fresh tab creation and loaded archives.
6. If schema behavior changes materially, note migration/fallback behavior in component loader logic.

Box sessions retain per-graph-type dataset shape and summary styles alongside the active styles. Native Prism imports persist `config.distributionBorderMode: 'coupled'`: Box/Violin body borders and summary strokes share color/width through one owner-scoped edit and undo transaction. Ordinary Graphitix tabs retain independent styles. Newly visited native distribution types get their own presets rather than inheriting a Bar's zero border. The active global styles are session-owned too. These histories belong to the tab and survive dataset reordering and `.graph` reopen; Prism save writes the active representable styles.

Box generated zero reference lines are render projections, tracked by `session.state.layout.autoZeroAxes` in runtime snapshots. `config.axis.additionalTicks` contains user annotations only. Editing a generated line materializes a `box-zero-reference-custom` annotation; hiding it materializes an explicit hidden override. Payload/runtime hydration migrates old generated defaults out of manual annotations while preserving customized lines.

Box `config.styleIndexing: 'column-v1'` identifies shape, point and summary maps keyed by physical table column, including grouped group/condition pairs. A grouped column is `groupIndex * replicatesPerGroup + conditionIndex`; visible trace order never addresses durable styles. Palette arrays remain group-indexed. Column mutations remap style maps through the indexed-style model; changing grouped view or omitting empty/excluded traces does not remap them. Payload hydration migrates older grouped render-index maps once using saved layout, data and exclusions. Native Prism/PZFX series styles project to every column belonging to that source group; inverse saves require equivalent condition styles before writing its one shared series record. Whole-group symbol edits use the existing owner-scoped style mutation/undo path. Imported legend visibility belongs to session controls, and legend symbols project the same styles as graph markers. Obsolete cached Box render geometry is invalidated.

Imported Prism title formatting uses the existing per-owner `config.fontStyles[role].fontStyle` and `inlineSegments` fields for italic/bold/size runs. Single-series Scatter dataset styles use the owning global symbol fields; observation labels remain labels and do not acquire fabricated series identities. No archive schema version change is needed.


### Archive version compatibility and entered-summary presentation

`graphArchive.js` reads ZIP archive versions 3, 4, 5 and 6; unknown versions fail closed. Its current writer selects the version from the content (not from the application version):

| Version | Contract |
| --- | --- |
| 3 | Pre-native-source independent archives; backward read support restored on 27 November. No current v3 writes. |
| 4 | Independent raw-data tabs; optional retained native source documents. |
| 5 | Linked raw datasets, stored once with owner projections and optional native source documents. |
| 6 | Typed summary payloads or typed linked sources/projections; may also include raw tabs and native source documents. |

The older single-graph JSON input is a separate legacy reader, not evidence for supported ZIP v1/v2. The archive-v3 user regression restored all 25 serialized tab states from `testfile-all-components.graph`; final mounted rendering of that file was not certified. No new archive version is required to enable fixed-format summary writeback if the existing contracts suffice.

For Box, Line and Scatter summary sources, `config.inputData` describes the editable matrix layout and statistic roles; `config.summaryDisplay` stores graph-local `{ metric, confidenceLevel }`. Missing presentation settings default to `entered` and `0.95`. The metric is validated against the entered format, and confidence level must be finite and strictly between zero and one. Source cells and roles are not rewritten by presentation changes. Raw v4/v5 payloads do not acquire summary settings. New categorical Box sources use statistic rows (`orientation: rows`); older independent role-column layouts migrate at hydration where supported. XY uses role blocks. N is a sample count, never an allocation of individual observations.

For linked native summary owners, `dataBindings[0].projection` contains the typed role-aware native mapping and the canonical physical matrix is stored once under `datasets/<datasetId>/data.csv` (with typed cell sidecar and physical row/column metadata). The editable owner schema is not the physical native source layout. `linkedSourceData`, `linkedSourceRows`, `linkedSourceColumns` and optional `linkedSourceSchema` carry the canonical checkpoint view; archive admission validates full statistic blocks, owner/source identity, physical coordinates and consistent sibling metadata. Typed native summary projections require v6, no computed primary, and no competing canonical typed `schema` on that physical matrix. They use `projection.summaryRoles` and owner `config.inputData`; restore via the typed projection, not the raw row planner. The separate direct typed-source schema contract is not permission to create arbitrary production linked summary tabs. Retained native identity describes the import baseline, not a substitute for current source identities. Graph-local style, exclusions, statistical settings and caches remain independently owned; source edits invalidate dependent computed results. Scatter persists the 4PL X input scale and parameter confidence method in `config.stats.doseResponseXScale` and `config.stats.parameterConfidenceMethod` (with the existing fit specification), independent of axis scaling and curve-band flags. Legacy defaults and signed result validation remain in the owner loader; a restored fit must match the statistical source, effective settings and owner identity before its cache is reused.

Admitted explicit structural operations and their shared history are implemented as described in `ARCHITECTURE.md`; linked SD/SEM conversion remains a source-level contract without production publication. Other unsupported structural/schema operations remain gated. Native retention-only bindings and original source bytes survive full/lite v6 saves without granting native save authority. Admitted typed native bindings retain the ordinary proof; mounted repeat saves after workspace restoration passed for both transports.

Validation gates: `scripts/archive-typed-rows-release.test.cjs`, `scripts/test-linked-archive-edgecases.cjs`, `e2e/workspace/linked-summary-tabs.spec.js` and `npm run test:persistence-matrix`. Fresh 28 November archive tests (13/13) and linked edge-case checks pass. Previous focused and offline mounted checks cover controlled linked owners and retention; normal-origin IndexedDB, full cache equivalence, complete framework suites and authentic Prism summary round trips remain uncertified. Run these separately; an archive decoder pass is not proof of mounted reopen fidelity.

### Grouped Box experimental design

The existing `config.stats.groupedAnalysis`, `groupedComparisonScope`
and `groupedMultiplicityFamily` remain authoritative dispatch settings.
The optional `groupedComparisonDesign` field stores `independent` or
`nested` for pairwise grouped analyses. When absent, legacy raw comparison
semantics are retained; there is no silent migration to an independent test.
Model-based ANOVA/REML design is inherent in its existing analysis ID.
The explicit field enters the computation signature and ordinary worker payload;
it is cleared for new example/reset payloads and is not borrowed from other
owners. The assumptions disclosure uses the existing owner-owned advanced-open
preference. Effective family counts and display labels are derived, not persisted
as a second settings representation.
