> **HISTORICAL FIRST BATCH (superseded).** This document records the prior 660-row/2-mismatch checkpoint. The current authoritative 924-row / zero-mismatch / 149 verified plot identities checkpoint is `PRISM_ATLAS_NATIVE_SOURCE_MODEL_2026-11-12.md`. Keep this record for before/after historical traceability; do not treat the four non-importable graphs as silently resolved.

# B0/B1/B2/B3 — independent Prism reference atlas evidence, 12 November 2026

## Evidence boundaries and reproducibility

The user-provided **PRISM_REFERENCE_ATLAS.zip is the primary independent specimen set**. The source material remains OUTSIDE the program distribution. The baseline comparison used the **actual unmodified uploaded Graphitix source ZIP**, not a reconstructed mock: both versions ran the **shipping `Shared.tableImport.openFile(..., inspectPrismOnly: true)`**, shared native parser, and native codec over each native Prism graph. The atlas contains **11 `.prism`, 11 corresponding `.pzfx`, 44 native graphs and 45 Prism-rendered reference PNGs**; nine original native statistical analysis definitions. All share the Prism Win / `1-2-0` profile.

Reproduce using the **same extracted atlas** and an extracted original program:

```powershell
node scripts/audit-prism-atlas-b0.cjs --input "C:\path\to\PRISM_REFERENCE_ATLAS" --output ".\atlas-b0.json" --baseline-root "C:\path\to\original-Graphitix"
node scripts/test-prism-atlas-semantic-writeback.cjs "C:\path\to\PRISM_REFERENCE_ATLAS"
node scripts/test-prism-atlas-statistics-oracle.cjs "C:\path\to\PRISM_REFERENCE_ATLAS"
```

The script outputs a **660-row property-level CSV** and JSON indexed by exact project, graph UID, native graph binary SHA-256, decoded property and source graph classification. It hashes unambiguous original reference PNGs but **does not claim pixel/SVG comparison**: 42 graphs link to a unique original PNG by title, two do not. Linked means identified, NOT visually matched. PZFX siblings are counted and present as an additional transport corpus; this B0 before/after uses `.prism` native binaries and is **not a PZFX renderer fidelity certification**. B0 deliberately does not mistake generated source values or a shared reader/writer round-trip for original Prism visual evidence.

## Before/after: actual native classification impact

| Native/import family verdict | Original Graphitix | This implementation |
|---|---:|---:|
| Native family aligned with imported graph type | 16 | **30** |
| Series component classified consistently | 8 | 8 |
| **Native/import mismatches** | **16** | **2** |
| No importable view in inspected source-binding path | 4 | 4 |

**14 actual graph-level repairs**, with exact source/UID and previous/new values in `PRISM_ATLAS_B0_PROPERTY_MATRIX_2026-11-12.json`: seven grouped native bars in `column-animals` and seven in the merged project previously imported as Box. The root cause was a cross-family native plot semantic bug: Prism-authored **grouped bars with mode 0 / presentation 3 / draw flags `0x040e`** were treated as Boxes due to an incorrect `0x0004` draw-bit assumption. Independently, a genuine grouped-bar layout uses the verified parent signature `[1,1,1,3]`; before this patch, it was not recognized. The corrected **existing shared `prismBinary.extractColumnGraphPresentation()` and graph-family route** uses native mirrored bar-body evidence and exact accepted presentation records. No component-specific workaround, second decoder or new owner state was introduced. Former supported `0x000a` bar flags and unsupported signatures remain explicitly bounded.

**Still incorrect or unavailable:** two native Series graphs (`rainbow-individual-values` and a derived row-statistics graph in the merged project) are presented by the importer as Box; this needs verified cross-family native plot occurrence handling rather than graph-title heuristics. Four graphs have no source-bound importable view: two native odds-ratio graphs, one transform-derived graph in `drug-response`, and one transform-derived graph in the merged project. The latter are evidence of the still-incomplete **derived-analysis→result table→graph lineage**, not just an axis decoder bug. The 42 linked PNGs have not yet been compared to actual rendered Graphitix output; high-impact spacing, missing/hidden series, annotations and visual property differences remain unmeasured.

## Shared semantic native writeback, protected and NOT production-enabled

`Shared.prismWriter.compileSemanticEditCandidate()` is an **experimental offline API** layered entirely over the existing `prismCapabilities`/`prismDocument`/`prismCodec`/`prismSourceModel`/source-preserving ZIP writer. It does **not** create a second writer or enable additional production save controls. It requires the actual source archive SHA-256, exact Prism profile, graph UID, graph binary SHA-256, unique fully resolved original dataset owners, explicit owner tab ID and revision, per-field native baseline, strict native field capability/occurrence identity and **2–24 distinct edits**. Only existing axis-numeric and graph-text codec properties are considered; no data, analysis, result, unsupported mode, guessed plot occurrence or native setting is eligible. Changes are re-decoded, replay must be idempotent, unchanged ZIP entries must preserve their payload and raw archive metadata, and every uncertain case fails closed.

**Four genuinely Prism-authored target graphs** pass **two simultaneous source-preserving edits** each: Column bar, Grouped separated bar, Box graph and Mitotic Index XY Series. Native bodies bar/box/series are all exercised; both title-text and axis-numeric or title-font style paths are exercised as appropriate. **14 explicit invalid/stale/ambiguous/unsupported requests are rejected. 62 bounded internal checks pass**. This demonstrates shared compiler behavior across three distinct native graph families, not Prism-side E5 certification. The active source remains unchanged and the emitted candidate is not copied into the distributable archive. The compiled owner revision is verified against explicit supplied metadata; integrating it with a live owner-session revision and native save UI is still a separate production phase. **Installed Prism Open → Save As → Close → Reopen (E5) is NOT RUN.** Accordingly no new native write support is exposed to users.

## Statistics: original definitions, Graphitix recomputation, independent oracle

Nine Prism-authored analysis definitions across the atlas: **3 nonlinear regression, 2 transforms, 2 row statistics, 1 column statistics and 1 descriptive statistics**. The native regression equations include `One phase decay` and `log(agonist) vs. response — Variable slope`, which differ from the existing concentration-scale 4PL profile. **Do not map these unknown equations by guessing.** B3 must separately verify the exact equation, initial parameters, transformation ownership, source observations and engine result.

The standalone `test-prism-atlas-statistics-oracle.cjs` verified an actual Prism-authored `DESCRIPTIVE_STATISTICS` recipe with mean, SD, SE, median and 95% mean-CI options. It sent **20 original observations into the existing `Shared.boxStatsModel.computeTraceSummary` + `Shared.stats.studentTQuantile` computation**. Only **after** Graphitix computed its result did the test comparator read the original Prism saved `results.json`. Eight independent metrics matched with maximum absolute error **2.27e-13**. The Prism stored numerical results are **never passed to `prismAnalyses.discover()`, Graphitix state or a computation**. The live native `DESCRIPTIVE_STATISTICS` mapping is not yet supported, so this is numeric-engine parity evidence, **not B3 owner-import completion**. C09 remains partially open; further equations and mapping must pass the same offline numerical-oracle gate before enabling import.

## Ranked structural work remaining — no more isolated flag experiments

1. **P0 B1: native graph occurrence semantic projection across Line/Scatter/Column/Grouped/Box, especially 2 remaining Series→Box mismatches, missing/hidden plot variants, nonuniform spacing and annotation ownership.** Use the 44 graph binaries and 45 original PNGs to build E2 owner receipt → actual rendered PNG comparison → E4 multi-tab `.graph` reopen. No new atlas request is justified at this time. B1's cross-family E2/E3/E4 release gate is **NOT MET** even though the grouped native read repair is real.
2. **P0 B4 dependency feeding B1/B3: original analysis-derived graph data lineage and odds-ratio graph import.** Four unavailable graph views and nine analyses constitute evidence of an architectural source-binding gap; fix `prismSourceModel`/`tableImport` at the common owner/UUID boundary, not by inferred graph title or duplicate synthetic tables. Do not import saved computed results as a shortcut.
3. **P0 B2/B3: real native certification and exact statistical analysis execution lifecycle.** Keep the compiler candidate-only until Prism E5 with an existing atlas project is available; finish supported canonical mappings of original parameters to live owners, Graphitix computation and independent saved-value comparisons. Neither a self-roundtrip nor the eight-value descriptive math test means general statistical compatibility.

## Validation limits

Existing Node suites for binary contracts, import, semantic fields/relations/graphs, XY projection and owner tests, writer numeric, parameter-only architecture, C09 Box and unrelated heatmap cache reopen **pass**. The repository privacy checker requires Git metadata and cannot run on this uploaded ZIP (environment limitation, not a source failure). Standard installed Jest, Playwright Chromium and Electron were not run in this environment (no `node_modules`); no new E4 or independent E3 UI certification is claimed. No user original `.prism`, `.pzfx`, PNG, raw graph binary or Prism-saved output archive is shipped.
