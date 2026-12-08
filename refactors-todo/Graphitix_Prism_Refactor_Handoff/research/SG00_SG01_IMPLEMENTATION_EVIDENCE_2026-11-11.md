# SG00/SG01 implementation evidence — November 11, 2026

This is an implementation handoff, not a claim of comprehensive Prism compatibility. The source baseline is `graphitix-prism-semantic-roadmap-20261111-FULL.zip` (1,430 files). The new read-only semantic API is deliberately **not** connected to component owners or the native writer.

## Verified independent native corpus baseline

| Property | Measured | Scope |
|---|---:|---|
| `.prism` / `.pzfx` projects | 142 / 41 | 183 fixture projects, 175 distinct file hashes |
| Physical PCFF graph sections | 250 | 188 `.prism` member binaries, 62 PZFX sections |
| Declared active modern graphs | 187 | One extra physical `.prism` graph not in `document.json` |
| Source-joined read-only graph views | 187 | All declared active modern PCFF graphs, **not** PZFX |
| Distinct PCFF graph binary SHA-256 values | 201 | Includes repeated native binary fixtures |
| Expanded `0x00DB` child profiles | 2,929 × 210; 270 × 286 | 3,199 exact geometry/state mirrors |
| Short opaque child profiles | 109 × 12; 38 × 150 | Not incorrectly interpreted as corrupted geometry |
| Drawing objects | 3,346 | 250 graph sections, zero independent verifier structural errors |
| Active modern analysis entries | 10 | **Not** 10 independent method configurations |

**Discovery (tracked in root `issues.txt`):** `v10/linked/one-table-2-box.prism` holds three graph `data.bin` members but only two listed active graph IDs. Count physical members for PCFF grammar, **but never auto-promote** the unlisted binary to an active user graph. The first SG00 scanner produced 249 because it initially counted only declared modern graphs; comparing its per-file counts with the independent Python verifier isolated the discrepancy. Both current scanners now report 250.

Exact reproducible commands:

```powershell
npm run audit:prism:semantics
npm run test:prism:semantics
python refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit/prism_semantics_verify_v3.py __tests__/fixtures/prism-binary -o native-independent-invariants.json
```

`research/prism-semantic-sg00-corpus.json` is a deterministic evidence inventory, not a native-source archive. It contains hashes, profile counts, decoded structural families, input identity status, diagnostic codes and graph metadata, **never** source observations or raw native record payloads.

## Actual SG01 contract

`js/shared/prismGraphSemantics.js` is loaded after the existing `prismBinary`, `prismSourceModel` and `datasetPresentation` scripts. It exports:

```js
const view = Shared.prismGraphSemantics.build({
  source: { transport: 'prism', sourceSha256, serializer: 'pcffgra4', formatVersion, prismVersion },
  graph: { uid: graphId, locator: graphId, sourceBinarySha256: originalGraphBinarySha256 },
  binaryInfo: await Shared.prismBinary.inspect(graphBinary, inflate, originalTables),
  sourceIndex: await Shared.prismSourceModel.buildModernIndex({ ...originalReadOptions })
});
Shared.prismGraphSemantics.validate(view); // {ok, diagnostics}
Shared.prismGraphSemantics.projectableFields(view); // [] until SG04
```

The caller obtains both SHA-256 digests from the **original asset** and supplies the exact graph ID/locator and already-decoded graph metadata. The view builder confirms source-index hash/transport/graph identity consistency; **it cannot independently authenticate the member bytes**, which it never receives. That obligation stays with the existing source-asset loader. All source record offsets are meaningful only under the asserted original member SHA-256.

The view is pure, deep frozen and JSON-safe. It holds graph/plot occurrences, axis range hints, native drawing records, child record anchors, original geometry tuples, mirror status, source-index relations and explicitly unresolved semantics. Graph plot references that lack a unique native plot ID are **unresolved occurrences**, not fabricated plots. Stored automatic bounds are never promoted to effective manual limits. Decompressed raw `0x00DB` payload bytes, source observations, native cached analysis results, runtime stats, DOM/toolbar/session references and ZIP objects are never copied.

`validate` performs structural checks on the view, including duplicate nodes, dangling edges, invalid modes, malformed tuples and unpermitted write/projection claims. This is a **self-consistency** check, not a Prism authority or visual proof. `projectableFields()` deliberately cannot apply the new model to any component; existing UI behavior, saved `.graph` files and native saveback remain unchanged.

## Executed regressions and evidence limits

- 13 new SG00/SG01 Node contracts verify real modern Box, series and Pie projects; two graphs with equal titles; repeated source dataset / distinct native plot IDs; missing, duplicated and conflicting identifiers; short child profiles and conflicting mirrors; no native-result or raw-byte leakage; deep freeze, deterministic IDs and auto/manual axis modes.
- Seven pre-existing Node Prism regression scripts also pass: binary contract, importer integration, analysis lineage, parameter-only architecture, numeric writer safeguards, Line/Scatter regressions and native 1715 regression.
- Independent Python structural verifier independently confirms all 250 sections and zero corruption.
- A module-load smoke test in headless Chromium confirms browser registration and API shape. Full Jest, application Playwright, Electron and installed Prism E5 remain **not run** for the new semantic API. New E2 owner application, E3 rendering, E4 `.graph` reopen, E5 native edit certification: **none claimed**.
- PZFX graph source binding and Prism 11 `MVGraph` decoding remain future, fixture/profile-gated tasks. The SG00 inventory distinguishes decoded PZFX structure from source-joined modern views.

## Next coding-agent assignment (SG02, not another foundational rewrite)

Trace native references that identify a drawing object as graph frame, axis, legend, title, annotation or plot **within a particular graph**. Start with existing proven `prismBinary.extractGraphFrameGeometry()` and per-axis segment reference logic. Add explicit graph-local evidence edges and tests in *at least three independently authored graph families*. Use original signed integer tuples and separate coordinate-system hypotheses; never assume that kind code alone implies a universal role or apply guessed native pixel units. Preserve SG01 unknown objects and never accept conflicting/missing children as valid projected geometry.

Then begin SG05 *field-level* E1 provenance and actual E2 owner / E3 SVG receipts through existing C17 tooling, enabling SG04 projections in separately reviewed vertical slices. Parallel SG08 stays with the current native-parameter-only statistical engines and ordinary owner sessions. Do not add a new parser, scene renderer, native writer, dataset identity index or result cache. Source data/statistics/session isolation and complete `.graph` restoration remain hard constraints.
