# Reconstructing GraphPad Prism's semantic file model: independent third-pass discoveries

**Target:** Graphitix import, editing and source-preserving `.prism` / `.pzfx` save.  
**Date:** 2026-11-07.  
**Primary local evidence:** `graphitix-current(20261106-193125)(1).zip`, containing 141 `.prism` and 40 `.pzfx` fixtures; the user's independent audit `prism_deep_model_2026-11-07(1).md`; and the preceding revised audit `prism_deep_model_revised_2026-11-07.md`.  
**Additional independent source:** [PrismBinder](https://github.com/honeymaro/prismbinder), especially its [format documentation](https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md), [empirical measurements](https://github.com/honeymaro/prismbinder/blob/master/docs/measurements.md), [graph-family evidence](https://github.com/honeymaro/prismbinder/blob/master/docs/charts.md) and [PCFF walker](https://github.com/honeymaro/prismbinder/blob/master/tools/pcff/walk.py). Its evidence comes from a *different* corpus and is not automatically proof about the Graphitix fixtures.  
**Code changes:** None to Graphitix production code. A standalone read-only verification tool and machine-readable semantic rules are supplied separately. **Native GraphPad Prism was not executed in this investigation.**

---

## 1. The deeper hypothesis: Prism encodes a *program*, not just a file of numbers and colors

The original audit correctly identified a project-identity/dependency graph and nested PCFF framing. Its decisive conceptual omission was **effective semantics**: Prism stores some state *as instructions*, some *as materialized outputs*, some *as remembered but disabled options*, and some *as multiple redundant encodings of the same logical value*. The format therefore cannot be reconstructed as a flat dictionary of byte offsets, even when every byte has a label.

A useful proposed model is:

```
PRISM DOCUMENT (transport-neutral)
  document objects and project ordering
       |  UUID identities, numeric fenIDs, plot IDs, sheet/view IDs
       v
  DATA PROGRAM                         ANALYSIS PROGRAM
  tables, columns, formats            analysis kind, params, dependencies
  cells, exclusion flags              model definitions, options
       |                                   |
       +-------> computed/materialized result datasets
       |                                   |
       +-----------------------------------+----------+
                                                          v
                                               GRAPH SEMANTIC PROGRAM
                                               input dataset references
                                               graph family, axes and plots
                                               object graph / annotations
                                               property mode (auto/explicit)
                                               latent stored properties
                                                          |
                              +---------------------------+-------------------+
                              v                                               v
                   PCFF classic serializer                             MVGraph serializer
                    (FENGraphSheet)                             (JSON GraphSheet / MVGraph)
                              |                                               |
                   typed records and Zval                       typed axes, figures, colormaps
                   redundant geometry                           results links, optional auxiliary bin
                              +---------------------------+-------------------+
                                                          v
                                               EFFECTIVE RENDERED RESULT
                                                          |
                                  native Prism's normalization/recalculation
```

**Five different edge types must remain distinct:**

1. **Ownership**: a sheet owns a graph; a table owns dataset metadata and physical cells.
2. **Reference**: a graph cites one or more dataset UUIDs/fenIDs; a plot object cites a source dataset/plot ID.
3. **Computation**: an analysis produces result tables and statistics from input datasets and parameters.
4. **Presentation**: drawing objects, axes, text, reference lines, legend entries and graphical styles are connected by IDs and containment.
5. **Encoding equivalence**: a logical setting may be represented in several binary fields or derived units, some of which may be stale.

A correct decoder must recover these *five graphs* and avoid conflating them. A correct writer must mutate the appropriate graph, then prove that the other four remain coherent.

### A definition of genuine semantic completeness

For each **user-observable property**, the decoder must return:

- **Value** (including precise units and coordinate space), **mode** (explicit/automatic/inherited/disabled), and **provenance** (which native record, table property or analysis setting determined it).
- **Scope** (project, sheet, graph, axis, series, point, text run, analysis, dataset or cell).
- **Activation/inheritance rules**: whether hidden options survive toggles, which defaults are effective, and which fallbacks apply.
- **Dependencies**: other records, mirrors and caches that native Prism changes when the property changes.
- **Inverse mapping**: valid raw encodings across each supported record/profile with tested readback.
- **Conflict policy**: what to do when two native fields disagree, as they actually do in real fixtures.

The key distinction is **being able to parse a field** vs **knowing which field Prism obeys**. This report establishes exact algebraic and structural relationships and exposes several conflicts. It does *not* pretend that native authority has been proven for every field.

---

## 2. New discovery A: the drawing-object serializer is algebraically structured

The PCFF tree contains a highly reusable `0x8020` graphical-object structure. The independent verifier scanned **248 graph sections** within **227 PCFF-containing files/members**, covering **181 distinct project files**, and found **3,328 `0x8020` graphical objects**. Every `0x8020` has exactly one `0x00DB` child in the examined corpus.

**Exact on-disk invariant in 3,181 applicable object layouts:**

| Logical quantity | Parent `0x8020` | Child `0x00DB` | Result |
|---|---|---|---|
| Twelve signed geometry coordinates | 12 × little-endian `i16` at offsets `2..25` | 12 × little-endian `i32` at offsets `162..209` | **3,181/3,181 exactly identical integers** |
| 16-bit object state/flags | `u16` at offset `28` | `u16` at offset `36` | **3,181/3,181 exact matches** |
| Object type | `u16` at offset `0` | Not yet conclusively mapped | Six observed values, described below |

The twelve coordinates naturally group into **three four-integer tuples**. They strongly resemble three related rectangles or positional extents; the precise names (frame, content, clipping, transformed bounds, etc.) have *not* been established, so labeling them `rect[0..2]` is more defensible than inventing names. No assumption about pixel, point, twip or display-unit scale is needed to establish the integer mirror relationship.

**Layouts:**

| Parent size | Child `0x00DB` size | Count | Status |
|---:|---:|---:|---|
| 30 | 210 | 2,911 | Expanded mirror proven |
| 30 | 286 | 270 | Expanded mirror proven; additional trailing data |
| 30 | 150 | 38 | Legacy/special profile; expanded mirror not present |
| 30 | 12 | 109 | Legacy/special profile; expanded mirror not present |

Those **147 short child profiles must not be treated as corruption**. Preserving them unmodified is necessary until their separate grammar is reconstructed. A single monolithic `0x00DB` decoder would be a poor design.

### Why this is a meaningful *decoding*, not merely a pattern

This establishes an inverse relationship:

```
semantic coords = (i16[12] from 0x8020 +2)
expanded mirror = (i32[12] at child 0x00DB +162)

assert expanded mirror == sign_extend(semantic coords)

semantic object flags = u16(0x8020+28)
expanded mirror flags = u16(child 0x00DB+36)
```

The representation contains 12 coordinates, **not 24 independent coordinates**. A writer can preserve a canonical tuple and encode both fields consistently. The fact that both match across many kinds of objects makes this a *shared serializer rule*, avoiding scattered axis-, legend-, box-, pie- and annotation-specific patches. This is the strongest direct evidence for a common graphical-object model.

**Caution:** presence of a mirror is not proof of which one Prism reads if the two are deliberately made contradictory. The next native-oracle experiment must patch parent only, child only and both in disposable files to determine read precedence, native normalization and fallback behavior.

### The six observed graphical-object classes

These are values of the first `u16` in `0x8020`, not raw PCFF record types:

| Object-kind code | Objects | Repeatable child signature | High-confidence role / honest limit |
|---:|---:|---|---|
| `10` | **248** | `00DB`, `0021`, `0078`, `0084`, `00A9` | One per graph; graph/container-level object |
| `8` | **496** | `00DB`, `0023`, `002A`, `0022`, `0078`, `0084`, `00A9` | Exactly two per graph; strongly axis-related |
| `9` | **862** | `00DB`, `8028`, `0030`, `0031`, `0078`, `0084`, `00A9` | Plot/series objects, containing native `0x8028` plot state |
| `2` | **958** | `00DB`, `0022`, `0021`, `002F`, `0030`, `0031`, `0078`, `0084`, `00A9`, often `802B`/`902B` | Text/annotation class; exact subtypes to resolve |
| `12` | **322** | Same core text-related signatures with `802B`/`902B` | Text-like / legend-related class; distinguish with IDs and context |
| `14` | **442** | `00DB`, `0030`, `009D`, `0078`, `0084`, `00A9`; often `209D` | Drawing/graphic/auxiliary class; exact semantics not yet established |

**Very important:** kind `9` objects (862) are not numerically equal to an earlier count of Zval plot maps (840). Those counts come from different scopes and serialization profiles; do *not* assert that every raw object produces one named Zval map. This discrepancy is a test of the model, not a reason to force the numbers to match.

### The architectural compression

Instead of mapping each UI graph subtype directly to dozens of offsets, represent an object as:

```
DrawingObject {
  kind; objectIdentity; sourceRecordProfile;
  geometry: [RectTuple, RectTuple, RectTuple];
  visibilityAndMode;
  children: PlotState | AxisState | TextState | DrawingState;
  preservedUnknownChildren;
}
```

Graph-specific code should interpret *which objects exist and their relations*, not redecode the common coordinate grammar. This is also the appropriate place to keep versioned object layouts (`00DB` short vs expanded) separate.

---

## 3. New discovery B: Prism's graph type is encoded by composable fields, not a chart-name enum

Each of the 248 graphs has exactly one `0x0013` graph-summary record. Its byte-level invariants are:

```
graph kind:  u16(0x0013, +14)
mirror A:    u16(0x0013, +38)
mirror B:    u16(0x0013, +40)
flags:       u8 (0x0013, +29)
```

Both mirrors equal the kind at `+14` for **248/248** locally observed graphs, but **independent PrismBinder evidence reports six exceptions at `+40`** in bubble/Cox-style graphs. Therefore `+40` must be treated as a *conditional semantic field*, not a universal copy; `+38` is a stronger candidate for a redundant graph-kind encoding in the currently combined samples.

The local distribution for `+14` is:

| Value | Local graph sections |
|---:|---:|
| 0 | 56 |
| 1 | 46 |
| 2 | 2 |
| 3 | 87 |
| 4 | 26 |
| 5 | 26 |
| 6 | 1 |
| 11 | 4 |
| **Total** | **248** |

The values are **broad families, not complete graph styles**. External controlled examples show value `1` in pie, donut, grouped and bubble charts. Thus `1` cannot uniquely mean “pie”.

### A discriminative family feature, with a decisive counterexample

There are **17** graphs containing the pie/parts-of-whole record `0x80D6`. All **17/17** have bit `0x08` set at `0x0013[29]`. However the bit is set in **one** graph without `0x80D6`: `individual-baseline-xaxis-invisible.prism` (graph kind `3`, flag `0x0C`).

This false positive matters: the bit apparently has meaning outside the pie family and is **not** a safe single-property graph type classifier. The robust inference is:

```
isPartsOfWholeCandidate = (graphKind == 1)
                            && (flags29 & 0x08)
                            && (a validated 0x80D6 graph object exists)
```

The `0x80D6` evidence is strong for *this* corpus; the exact boolean conjunction should still be version-tested before being codified as universal.

**General rule:** graph type should be recovered by a **constraint system** across the `0x0013` family flags, `0x8020` objects, plot `0x8028` objects, specialized record families (e.g. `0x80D6`) and dataset shape. It should not be a linear lookup by a single `+14` value or by the source table format.

---

## 4. New discovery C: active vs *latent* settings are separately encoded

The controlled pie experiments are especially valuable because the four related files explicitly represent:

```
outer border OFF  [previously configured width retained]
outer border ON  = 1 pt
outer border ON  = 3 pt
outer border ON  = 6 pt
```

The relevant **612-byte `0x80D6` record** has the following values:

| UI state | `u32 +16` | `u32 +40` | `f32 +592` | `u32 +48` | `f32 +596` |
|---|---:|---:|---:|---:|---:|
| Off | **8** | 11 | 24 | 10 | 18 |
| On, 1 pt | **9** | 9 | 12 | 8 | 6 |
| On, 3 pt | **9** | 11 | 24 | 10 | 18 |
| On, 6 pt | **9** | 14 | 42 | 11 | 24 |

Two independently useful relationships are directly verified in the *enabled* samples:

```
storedOuterBorderWidthPoints = u32(+40) - 8
relatedGeometryValue         = f32(+592)
                             = 6 * (u32(+40) - 7)
                             = 6 * (storedWidthPoints + 1)
```

The off sample **retains the exact 3-point encoded width fields** while changing the activation code from 9 to 8. A writer that responds to “border off” by zeroing the width would throw away native Prism settings. A decoder that returns `width: null` whenever border is off would likewise lose editable state.

The `+48`/`+596` fields also satisfy `f32(+596) = 6 * (u32(+48) - 7)` in these four samples. They do **not** track the user-selected border width in the same way, particularly at 6 pt. They are therefore a *second encoded quantity*, not automatically a second mirror of outer-border width. Their physical meaning is unresolved.

**Likely semantic schema:**

```
PieBorder {
  active: bool           // candidate u32(+16) 8/9
  rememberedWidthPt: int // candidate u32(+40)-8
  geometricWidth: float  // correlated, 6*(widthPt+1)
  otherWidthCode: int    // separate, not yet identified
}
```

The word **candidate** is deliberate: the source values and algebra are proven over the four samples, while native precedence remains untested. Continuous third values such as **2.5 pt, 4.2 pt** must be explicitly tested. The integer code cannot directly represent all decimal widths unless another field controls fractional precision; there is no justification for promising universal continuous editability from these four integer-spaced examples. Graphitix must not silently quantize a requested 2.5-point width to 2 or 3 points.

This is a generalizable pattern: *feature enablement, latent last-used value, and derived geometric/rendering value are three different semantic entities.* The same type of separation should be tested for axes, grids, error bars, labels, borders, symbols and shadows.

---

## 5. New discovery D: a real contradiction reveals non-authoritative mirrors

The 60-byte `0x0017` axis summaries appear **744 times**, three per graph. Current decoded/candidate fields:

| Offset | Type | Interpretation | Confidence |
|---:|---|---|---|
| `+0` | `f64` | data-range low | Strong; independently corroborated against source values |
| `+8` | `f64` | data-range high | Strong |
| `+16` | `f64` | drawn axis low | Strong |
| `+24` | `f64` | drawn axis high | Strong |
| `+32` | `f64` | crossing position | Strong candidate; requires numeric controlled edits |
| `+40` | `u16` | axis-range/manual flags | Inferred; observed `0`, `12`, `16`, `28` |
| `+42` | `u16` | geometric extent / dimension | Inferred; common `1200`, `1800`, `800` |
| `+44` | `u16` | constant zero in 744 examples | Observed, not semantic explanation |
| `+46` | `u16` | cached/summary log-mode code | **Not universally authoritative** |
| `+48` | `u16` | axis text object reference candidate | Correlation, needs ID-graph proof |
| `+50` | `u16` | constant one in 744 examples | Observed |
| `+52` | `u16` | constant zero in 744 examples | Observed |
| `+54..59` | `3 × u16` | three axis segment references candidate | Strong structural pattern; individual roles open |

The scale record `0x00A5`, in modern 68-byte profiles, has a scale code at `+64`. Comparing matching axis indices gives:

| `0x0017+46` | `0x00A5+64` | Occurrences |
|---:|---:|---:|
| 0 | 0 | 709 |
| 0 | 1 | **3** |
| 1 | 1 | 1 |
| 2 | 2 | 10 |
| 0 | unavailable (legacy) | 21 |

The three disagreements occur in:

- `v10/saveback/line-exchange-native.prism`, axis 1;
- `v10/saveback/scatter-exchange-native.prism`, axis 1;
- `v10/saveback/xy-individual-exchange-native.prism`, axis 1.

In each, the `0x0017` summary reports `0` while `0x00A5` reports `1`. This rules out a simplistic field equation like `Axis.log = u16(0017,+46)` for every modern Prism graph. It also demonstrates why simply copying every decoded value into an independent editable control is dangerous: one of the duplicate fields may be stale, context-specific or selected by another mode bit.

We **cannot** conclude from this disagreement alone that `0x00A5` is always authoritative. The correct controlled test is to deliberately make the fields inconsistent in alternate directions, open in Prism, observe the displayed scale, and resave. Until then, retain *both* source values, report the conflict, and avoid destructive normalization.

### Data extent and display extent are distinct

In the 744 observed axes, only **18** have `dataMax == drawMax`, and only **354** have `dataMin == drawMin`. Automatic padding, clipping, manual limits and transformation are plausible causes. The important semantic fact is that **data domain and viewport domain are separate**, often by design. Editing a graph's displayed limits must not overwrite the original data bounds or infer a range from the input table on every render.

The external [PrismBinder M16 measurement](https://github.com/honeymaro/prismbinder/blob/master/docs/measurements.md) independently validates the offset pattern: log axes may store displayed limits as logarithms (e.g. `-1..3` for a 0.1..1000 range). That suggests a third axis quantity in the canonical model: numeric *display coordinate* vs physical *value-domain limits*. No formula for all log bases, axis breaks or categorical segments is yet proven; they should be profile-specific.

### An exact native axis-reference graph — a more decisive result than position-based axis guesses

A further independent check revealed that the nine `0x8025` axis-segment records have **actual 16-bit IDs** at payload offset `+0` (`u16`), not stable array indices. The next packed field is a `f64` at offset `+2`, so interpreting the first four bytes as an ID is conceptually wrong even though the upper two bytes happen to be zero across these observed fixtures. Across all **248** graphs:

- The three `0x0017` summaries each reference **three segments**, via `u16` values at offsets `+54`, `+56`, `+58`. Concatenated in axis-summary order, they equal the nine `0x8025` IDs **248/248** times.
- Exactly two `0x8020` kind-8 drawn-axis objects have a `0x002A` child whose `u16` value references the **first segment of axis group 0 or 1**. Those two references equal the segment-ID vector at positions `0` and `3` (order-independent) **248/248** times.
- Only **146/248** graphs use the superficially simple IDs `0,1,2,3,4,5,6,7,8`. The other **102/248** encode reordered/nonsequential IDs and can confound a positional decoder.

A controlled multi-graph example contains the ordered segment-ID vector:

```
0x8025 IDs:      [20, 11, 12, 21, 13, 14, 15, 16, 17]
0x0017 group 0:  [20, 11, 12]
0x0017 group 1:  [21, 13, 14]
0x0017 group 2:  [15, 16, 17]
kind-8/0x002A:    20 and 21
```

**A second exact segment relationship:** the `0x8025` first segment in each axis group encodes a packed `f64` lower bound at `+2` and `f64` upper bound at `+10`. Across 744 axes, `0x8025+10` matches the `0x0017` drawn upper bound at `+24` **744/744** times. The segment lower bound matches `0x0017+16` **727/744** times; the other **17/744** store a segment lower bound of `0.5` while the summary stores `0.0`. These are concentrated in a related categorical-looking graph family. This supports distinct concepts for **overall axis domain**, **segment domain** and **rendered position**, rather than indiscriminately copying one range into every storage field. The likely category-offset interpretation still needs native rendered validation.

**This reconstructs a complete native relationship:** `visible axis object → 0x002A segment reference → 0x8025 segment record`, with the three-slot grouping recorded separately in each `0x0017`. It makes the previously unexplained three-axis/nine-segment arrangement intelligible: there are **three logical groups of three segment definitions**, but only two necessarily drawn axis objects. The third group is reserved/logical; its specific uses should be tested rather than invented.

This also changes how axis scaling and tick styling should be attached to Graphitix axis controls. The stable key is the **native segment ID** within its owning graph, not `segment[0]` and `segment[3]` as global IDs. Graph IDs, segment IDs, draw-object IDs and data fenIDs occupy different identity domains and must not be mixed.

---

## 6. New discovery E: the classic PCFF assumption is incomplete—Prism has distinct graph serializers

The external PrismBinder corpus includes:

- **38** classic `FENGraphSheet` graphs with `PCFFGRA4` presentation binaries and sparse JSON metadata;
- **7** `GraphSheet` objects holding `MVGraph` with richly structured JSON (axes, limits, intervals, colormap, legends, dendrogram/cluster result links). Three have **no graph binary**, and four have an auxiliary binary with a signature different from `PCFFGRA4`.

This finding should be tested against new Graphitix fixtures before assuming the proportions apply to Prism as a whole. But it decisively invalidates the universal claim that every modern `.prism` graph's appearance is encoded in the same PCFF grammar.

A dispatch by **graph sheet class and actual stored representation**, not extension or version, is required:

```
GraphSheet metadata
  FENGraphSheet + PCFFGRA4  --> PCFF classic graph object decoder
  GraphSheet + MVGraph JSON --> MVGraph JSON semantic decoder
                                 optional unknown binary is preserved
  unfamiliar combinations   --> preserve bytes, report partial recognition
```

The `MVGraph` path may provide **higher-fidelity extraction sooner** than many classic PCFF areas, because Prism already names the presentation parameters, using typed JSON fields. Unimplemented MV graph support in Graphitix is therefore not just a visualization feature gap: it is a native-file **schema/transport gap**.

In addition, modern ZIP archives contain `misc/used_fonts.bin` (139 observed, PCFF-related but not graph `PCFFGRA4`) and `layouts/<UUID>/data.bin` (one observed). These are distinct serializers/contexts; the idea that decoding all 248 graph sections decodes every file-internal binary is false. A real editor also needs multi-panel layouts, embedded media, text runs and font metadata.

**Actionable schema unification:** a single semantic graph/figure IR with *multiple native adapters* (PCFF classic and MVGraph JSON), not a second isolated Graphitix graph subsystem.

---

## 7. New discovery F: the project format has *semantic data encodings* beyond CSV shapes

The original audit concentrated on graph binaries and identity; a complete scientific Prism decoder must also understand **what Prism thinks the numbers mean**. Independent PrismBinder research documents several nonobvious table representations (source: [format measurements](https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md)):

| Storage situation | Semantic trap | Required canonical representation |
|---|---|---|
| `y_high_low` | Stored spread values can be **offsets**, not absolute lower/upper bounds | `center`, `downOffset`, `upOffset`, mode |
| `y_plus_minus` | Up/down offsets may be asymmetric | Preserve both separately; never reflect one around center |
| `y_cv`, `y_cv_n` | The stored secondary value can be an **SD** even when Prism displays `%CV` | Separate stored representation and computed display transformation |
| `y_sd`, `y_se`, `y_sd_n`, `y_se_n` | Subcolumn count, `n`, and spread meaning vary by table/data format | Drive decoding from table data format, not an isolated column name |
| Cell `EXCLUDED` | Numeric value exists but does not contribute to analyses/plots | Store raw value *and* exclusion mask |
| `CENSORED` | Survival values carry event status separate from time | Preserve censor attributes and link to analysis inputs |
| `SECTION_TITLE` / outlier/validation flags | Non-numeric row role or quality annotation can be encoded independently | Preserve named cell attributes by scope/range |
| In-table transform | A formula may be represented as `TransformDataSource` and its result materialized in CSV | Preserve both expression/provenance and materialized cells |

**Provenance caveat:** these full-format observations were measured in PrismBinder's wider corpus. The Graphitix corpus exposes only a few table types and flags in its JSON field inventory (`y_replicates`, `y_single`, `text`, `CENSORED`, `SECTION_TITLE`). Therefore these cases should initially be imported as *externally evidenced profiles awaiting local native fixtures*, not silently accepted as validated by the Graphitix dataset.

A raw CSV-to-grid import is insufficient for scientific correctness. An excluded high dose must not be plotted as a data point; a censored survival observation must not be counted as an event; an SD displayed as %CV must not be read as a percentage already in the file. Those are **semantic decoding errors**, not merely formatting problems.

### Why the analysis graph matters

The current native `.prism` Graphitix corpus contains only **ten analysis definitions** (eight survival, one nonlinear regression, one correlation). Its nested JSON inventory is much richer than that count suggests because one nonlinear regression case has extensive structured options, but the diversity of modes is weak.

Correct modern `.prism` analysis save requires an explicit dependency closure:

```
raw DataSet edit
 -> analysis inputs impacted? parameters impacted?
 -> stored results.json invalid? constants.json / parameters.dt impacted?
 -> materialized derived view tables invalid?
 -> plots referencing those derived datasets now stale?
 -> graph displayed fit/statistics/annotations now inconsistent?
```

Older `.pzfx` commonly leaves native analysis results to be recalculated on reopen, but **the exact recomputation behavior must be tested**; do not assume every analysis family and application version recalculates identically. The issue is not resolved by adding a local ROC or Survival figure type to Graphitix. Native analysis metadata and materialized outputs must be modeled separately.

### Multi-source figures

At least one fixture (`v10/matched-pzfx/testnew.prism`) combines ordinary observations and derived nonlinear-regression data in a single graph. A graph can therefore refer to datasets owned by **multiple tables**. A one-graph–one-table ownership shortcut is architecturally wrong; table source association should be a **many-to-many relation** involving raw and derived dataset UUIDs/fenIDs.

---

## 8. New discovery G: `.dt` resembles a content identity, but its algorithm and obligation remain unidentified

The modern fixture corpus contains **235** `.dt` members (table data and analysis parameter sidecars). Their stored values are **32 hexadecimal characters**. The earlier census found **49 distinct associated raw content instances and 49 distinct corresponding tokens**, with no observed conflicting mapping in either direction; identical underlying raw members in distinct project contexts may share the same marker. Simple MD5/SHA256-of-the-raw-member hypotheses have **not** reproduced the tokens.

This is evidence for **content-sensitive identity or revision semantics**, not proof of a particular hash algorithm. External PrismBinder found 88 different `.dt` values in its separate data and calls them revision tokens while likewise finding no direct raw-content digest match ([format evidence](https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md)).

Three viable hypotheses remain:

1. Canonicalized content digest (`CSV parsed cells`, row metadata, dataset identities, Unicode/number normalization, seeded digest, etc.).
2. Hash of an internal serialized object representation (not the visible JSON/CSV bytes).
3. Revision/change token, deterministically linked to content in certain native edit workflows, possibly influenced by copy/save behavior.

**Discriminating experiment:** make one data edit, then undo it, redo it, save under a new filename and Save As again without editing. Compare data bytes, metadata, `.dt` and native Prism's reacquired token. If identical content produces different tokens, a pure content hash is falsified. If distinct semantically equivalent textual encodings preserve the same token, raw-byte hashing is falsified. If editing only metadata changes `.dt`, the dependency scope is broader than CSV.

**Do not** update `.dt` by inventing an MD5 formula or always replacing it with random hexadecimal. Also do not leave an old token in place merely because the archive opens: whether the application uses it to invalidate caches or detect changes is exactly what needs testing.

---

## 9. Controlled interventions: what they actually isolate

A reproducible third-pass differential analyzer compared **27 named Prism-authored pairs** from `v10/controlled/`, aligning identical native graph member paths and decompressed Zval tree paths. It produced `prism_deep_semantic_atlas_2026-11-07.json`, retaining changed record paths, byte spans, candidate scalar interpretations and semantic tree leaf changes.

| Intervention | Changed structured records | Zval leaf changes | Conclusion at current evidence tier |
|---|---:|---:|---|
| Red to blue marker | 3 | 2 | Color has compressed semantic RGBA paths and fixed-record mirrors |
| 25% to 50% marker transparency | 5 | 2 | Alpha and style effects; avoid treating opacity as palette identifier |
| Marker size 2 to 6 | 4 | 0 | Size is outside Zval color overlay |
| Triangle up to down | 3 | 0 | Symbol kind is outside Zval overlay |
| Axis thickness 2 to 3 pt | 33 | 0 | Coupled axis geometry, style and label consequences |
| Log10 to log2 | 13 | 0 | Base/transform not encoded as a named Zval color path |
| Bar border on to off | 11 | 3 | Mode change can involve both named overlay and fixed records |
| Pie border 3 to 6 pt | 2 | 0 | Width is a compact fixed-record change, not a sweeping style rewrite |
| Line thickness 1 to 4 pt | 10 | 0 | More than one line record/geometry affected |

The full 27-pair atlas includes font sizes, bold state, tick placement/length, axis visibility, grids, frames, column orientation, pie widths and additional changes. **The labels on two pairs explicitly warn that they are not single-property interventions.** Other comparisons can include secondary UI changes even when file names suggest otherwise; consider them *candidate cause sets*, not validated authority maps.

### The next step is not merely more A/B diffs: it is *solving the causal system*

For a setting changed in Prism, build the following experiment matrix:

| Native experiment | Purpose |
|---|---|
| A = UI baseline, B = one UI property changed | Identify candidate changed record set |
| C = distinct arbitrary value (e.g. 2.5 pt) | Determine continuous numeric domain and unit relationship |
| Patch only candidate field 1 while leaving mirrors at A | Determine whether field 1 is authoritative |
| Patch only candidate field 2 | Determine whether field 2 is authoritative or merely derived |
| Patch all identified related fields | Check whether coherent edit survives |
| Toggle feature off, edit latent setting, toggle back | Distinguish active and remembered values |
| Native open → export → Save As → close → reopen | Observe normalization, calculated results and persistence |
| Round-trip through `.prism` and `.pzfx` for same project | Determine transport differences and missing objects |

Use an **active-learning strategy**: choose experiments that distinguish *competing hypotheses*. For example, if axis `0x0017+46` disagrees with `0x00A5+64`, varying only one at a time is more informative than collecting 20 additional graph types that use identical defaults.

### Automatable inference

A practical investigator should construct constraints:

```
for each known UI property P:
  observed UI values P_i
  corresponding native records R_i
  candidate encodings E_j(P_i) = raw offsets

  solve exact candidate equations; reject those failing on any fixture
  cluster duplicate/mirrored fields
  identify conditional activation flags (on/off)
  test hold-out native-authored examples
  materialize candidate field lenses with evidence and supported profiles
```

**Automate algebraic fitting first:** affine transforms, integer multipliers, bit masks, linear/log domain transforms, enum tables and sentinel transitions. **Use learned statistical correlations only to prioritize experiments**, not as a production writer contract. An offset is supported as a writable field only once its inverse encoding and required mirrors are known for a tested profile.

---

## 10. A semantic schema is more useful than a byte registry

The accompanying `semantic_rules_v3.json` distinguishes four claim levels:

- `observed_exact`: all stated instances satisfy a **testable byte-level invariant**.
- `observed_intervention`: a controlled native-authored A/B example supports a causal association but not inverse authority.
- `external_independent`: observed in PrismBinder, not necessarily in the Graphitix fixtures.
- `hypothesis`: candidate interpretation requiring a native Prism conflict/readback test.

Proposed production-facing schema (conceptual, no new runtime to be installed yet):

```
NativePrismDocument {
  original transport / source members / unknown preservation;
  native version and profile discriminators;
  UUID/fenID/plotID identity index;
  data objects and cell-attribute semantics;
  analysis definitions, materialized results, dependency DAG;
  graphs keyed by their actual native serializer family;
  layouts and font/media references;
}

SemanticField {
  semanticPath;
  ownerScope;                          // project/graph/axis/series/point/etc.
  sourceProfiles: [];                  // layout-specific record lengths and contexts
  sourceObservations: [];              // every raw representation including conflicts
  decodedValue;
  effectiveValue;                     // separate, possibly unresolved
  activationMode;                     // enabled, disabled, auto, inherited
  unitsAndTransform;
  authorityStatus;                    // proven / conflicting / unknown
  encoderContract: {
    inverseEncoding;
    mirrorRelations;
    activationFields;
    invalidationTargets;
    nativeReadbackProof;
  };
}
```

### Two necessary codecs, not two independent editing applications

```
ClassicPcffAdapter  ─┐
                     ├──> NativePrismDocument / SemanticGraph ──> Graphitix canonical per-tab state
ModernMvGraphAdapter ┘                      ↑
                                           └── native save via adapter-specific field lenses
```

`prismBinary`, `prismCodec`, `prismWriter`, `prismDocument` and source-retention logic in Graphitix already represent significant investment; replacing them wholesale would introduce another architectural layer to maintain. The correct refactor is **one identity resolver, one semantic-field/evidence registry, one source-preserving save transaction**, with compact adapters attached to the existing codec, not competing duplicate interpreters.

**Critical Graphitix invariants:** never share mutable source buffers, native-ID maps, drawing-object caches or unsaved editor state across tabs, even tabs with the same component. A reopened Graphitix document must restore semantic state, graph sizes, analysis results and source buffers equivalently to the original session. For performance, reuse owner-scoped immutable decoded record trees and cached fingerprinted source members, not global singleton mutation.

---

## 11. The most important current Graphitix correctness gaps

These are larger than individual unknown offsets:

| Severity | Structural problem | Why it blocks confidence in save/import | Correct class of remedy |
|---|---|---|---|
| Critical | One graph assumed to have one table owner in some source-association paths | Native mixed raw+derived figures exist | Shared many-to-many dataset/graph identity resolver |
| Critical | Native analysis-results dependency/invalidation only partial | An input edit may leave stored results/derived tables stale | Explicit analysis DAG and per-format recalculation policy |
| Critical | Meaningful appearance paths excluded from saveback proof | Save may report success when modified properties are not persisted | Separate local-workspace save from verified native-source save; path-level unsupported warnings |
| High | Fixed 24-byte PZFX `0x000D` directory record assumption | Replicate directories with 36/48 bytes fail association | Parse length `12 + 12N`; complete bounds and ID validation |
| High | Serializer dispatch based chiefly on classic PCFF assumptions | `MVGraph` JSON family and auxiliary binary contexts missed | Class/profile-based adapter selection |
| High | `0x0017`/`0x00A5` duplicated/conflicting scale encodings | A naive unified axis field may overwrite true source semantics | Preserve conflict, test authority before encoding |
| High | Separate on/off vs remembered geometric/style values not modeled | Toggling a property destroys hidden last-used settings | Native activation and latent-value field lenses |
| High | `.dt` markers and dataset caches not fully explained | Correct file opening need not mean correct recomputation | Native mutation oracle and targeted sidecar tests |
| High | Native ROC and many analysis families absent from fixture corpus | Functionality inferred from Graphitix UI, not actual Prism source | Generate representative Prism-authored `.prism` and `.pzfx` reference projects |
| Medium | Fonts and layout PCFF binaries nearly unmodeled | Exports/labels/layouts may change while graphs seem correct | Separate font/layout record profile archaeology |
| Medium | Legacy variable profiles | One version switch cannot handle object- and style-family changes | Per-record-length/profile registry with strict validation |

**Scope warning:** a root-level graph state refactor is warranted for the first three problems; scattering small component-local fixes would conflict with Graphitix's multi-tab and recovery guarantees. The complete source tree has not been reaudited line by line in this third pass; this table builds on confirmed issues from the original second-pass audit plus new corpus counterexamples. No source edits were made here, and no `issues.txt` entries were altered.

---

## 12. A discriminating, finite plan to *close* the semantic gaps

The correct metric is no longer “number of PCFF tags whose sizes we know”. Track each **semantic field family** across six axes:

1. **Read coverage:** native file → correct typed/units/value extraction.
2. **Mode coverage:** explicit, auto, hidden, remembered and inherited state.
3. **Ownership coverage:** project / graph / axis / series / data point / text run / analysis.
4. **Write coverage:** arbitrary supported user values → native binary/JSON encoding without loss.
5. **Native acceptance:** Prism open/render/recompute/Save As/reopen.
6. **Preservation:** no changes to unrelated data, analysis, panels, links or tabs.

### Phase 0 — deepen the empirical corpus, not merely enlarge it

- Capture *new graph serializer families*: authored MVGraph bubble plots, multi-variables heatmaps and PCA; layouts with two different graph panels; Prism 11 modern format variants; legacy PZF if genuinely required.
- Capture missing analyses: ROC (single and multi score), survival with censoring and transformations, multiple comparison ANOVA, nonlinear regression (weighted/unweighted, confidence method), t tests, repeated measures, nested tests, descriptive statistics. **Record generated datasets and graph metadata**, not just input tables.
- Capture each common UI style in a factorial design: axes scale (linear/log2/log10), auto/manual range, captions, title alignment, line thickness at 1 / 2.5 / 4.2, point symbol/size/color/alpha, bar border enabled/disabled, error bars, legend and frame.
- Include Windows/Mac and new versions when accessible, but do not assign synthetic fixtures a false “native certified” status.

### Phase 1 — exact structural resolver (unblocks import fidelity)

- Generalize PZFX `0x000D` directory with exact length and count validation, native IDs and sentinels.
- Build one shared UUID/fenID/plot-object index and many-to-many graph/table ownership graph; reject conflicting IDs rather than falling back to heuristics.
- Dispatch each graph by native class/profile and preserve unknown binary members verbatim.
- Add a schema-status report for every imported file: recognized members, unsupported object kinds, conflicts, unproven semantic paths.

### Phase 2 — reversible core geometry (unblocks main appearance settings)

- Introduce `0x8020` object schema with 3×4 signed coordinate tuples; validate the exact `0x00DB` mirrors for expanded profiles and preserve short profiles separately.
- Reconstruct parent/child object references, text/legend roles and plots; distinguish graph-kind flags from rendering specifics.
- Implement exact reversible width, visibility and mode encoders only for profiles and values supported by native evidence. **Use decimal-value experiments before promising continuous widths**.
- Preserve internal inherited/remembered settings and unknown flags throughout edits.

### Phase 3 — analysis and scientifically correct data representation

- Decode all table formats with `mean`, asymmetric offsets, `n`, exclusion masks, survival censoring and nonnumeric row roles.
- Map raw datasets, analysis settings, results and materialized derived data as a DAG; do not present stale figures as recalculated.
- Test true Prism native ROC and Survival round-trip; explicitly separate Graphitix-calculated results from Prism-authored analyses.
- Resolve `.dt` invalidation and caches with no-edit, edit, undo, copy, delete-row and analysis-param-change experiments.

### Phase 4 — native authority and oracle-driven encoding

- Resolve disagreements by controlled contradictory-field patches, not guesses.
- For each supported field profile, test A/B/C values and native Save As after edit. Compare `prismBinary` reimport, Prism native reopened state, raster geometry and untouched archive entries.
- Require a native authority certificate for each write path; block or explicitly declare unsupported edits in native export. **Do not silently call a partially saved Prism file fully saved.**

### Phase 5 — exhaustive regression, without brittle hard-coded population totals

- Differential fuzzing of all structurally recognized PCFF records, mutating one bounded field at a time in disposable copies; verify parse stability, balance and source preservation.
- Property-based tests for mirrors, object references, transform consistency, annotation placement and analysis DAG invalidation.
- File corpus as stratified holdouts by Prism version, graph family and serializer profile; never train/infer and certify the same examples without independent witnesses.
- Verify absolute tab isolation and exact reopened-session parity after editing two Prism graphs from the same project in separate Graphitix tabs.

### Stop/go rule

Do **not** measure success as “all current 248 graph sections parsed”. Define a **supported native editing contract** (e.g. axis labels, limits, symbol color/size, line width, basic bar/box/pie styling, data and analysis associations), then require 100% read/write/native-reopen consistency for each declared profile before calling that field complete. Keep unknown file content intact indefinitely. That simultaneously enables ambitious coverage and avoids a sprawling fragile decoder.

---

## 13. Technical appendix: trusted bytes vs unresolved meaning

### 13.1 Decoding confidence matrix

| Native element | Structurally read | Semantic field identification | Reversible native write proven here | Main unknown |
|---|---|---|---|---|
| PCFF framing/open-close | Yes; all 248 graphs | Yes | No new write validation | Additional legacy container variants |
| `.pzfx` table directory | Yes; `12+12N` | Numeric references linked to replicated columns | Not changed in this pass | Larger `N`, corner IDs and remaps |
| `0x0013` graph-family header | Yes | Broad enum, flags, exact local mirrors | No | Full cross-family flag system and exceptions |
| `0x0017` axis summary | Yes | Data/display domains and **exact 3 × 3 segment references** | No | Authoritative scale, flags, geometric units |
| `0x00A5` axis scale | Yes | Conflicts identifiable | No | Authority, base parameter mapping across layouts |
| `0x8020` graphical object | Yes | Six classes and twelve exact mirrored coordinates | No | Unit system, rectangles and priority when inconsistent |
| `0x00DB` expanded geometry | Yes | Exact i16→i32 mirrors and state flags | No | Remaining 147 legacy/special objects, other fields |
| `0x8028` plot object | Yes | Source dataset and plot object relationships | Partial previously supported, not certified here | Full style/writer contract and reference lines |
| `0x0852` compressed Zval | Yes | Typed property tree, RGBA subset | Some existing Graphitix paths, not re-certified here | Complete property typing and mirror precedence |
| `0x80D6` Pie fields | Yes | Border toggle, width-related affine encodings in four files | No | Continuous widths, independent secondary fields |
| `GraphSheet/MVGraph` JSON | Externally independently observed | Rich typed graph settings | No | Graphitix-local fixtures, auxiliary binary authority |
| `.dt` | Hex tokens readable | Content-sensitive/revision-like behavior | No | Algorithm and mutation requirements |
| Analysis JSON definitions/results | Yes for limited native classes | Typed options, results and derived view lineage | No full native round-trip here | Recompute, cross-transport and sparse family coverage |
| Layout / font binaries | Envelope present | Not fully decoded | No | Record schema and native effects |

### 13.2 What the reproducibility toolkit checks, and what it cannot

Run `prism_semantics_verify_v3.py` against an **extracted copy** of Graphitix's retained `__tests__/fixtures/prism-binary` directory. The script does not import Graphitix's production parser or reuse its assertions; it uses its own framed-record reader (`prism_diff.py`) and checks exact byte relationships across every graph section. It reports **3328 objects, 3181 expanded coordinate/state mirrors, 248/248 exact segment-reference vectors, 248/248 correct drawn-axis segment references, 744/744 upper-bound mirrors and 727/744 lower-bound mirrors, 248 graph headers, 744 axis summaries, three conflicting axis scale pairs, and zero structural errors** in the specified corpus.

The differential atlas is a *second* evidence source; it compares Prism-authored controlled pairs and reports changed offsets, avoiding premature assignment of every changed byte to an independently editable UI property. Neither tool can run Prism, determine hidden application precedence or prove writeback without a native oracle.

### 13.3 PowerShell reproduction

```powershell
# Extract graphitix-current(20261106-193125)(1).zip to C:\PrismResearch\graphitix
# Extract prism_semantic_reconstruction_v3_toolkit_2026-11-07.zip to C:\PrismResearch\toolkit

cd C:\PrismResearch\toolkit
$fixtures = 'C:\PrismResearch\graphitix\__tests__\fixtures\prism-binary'
python .\prism_semantics_verify_v3.py $fixtures -o .\semantic_invariants_rechecked.json

# Optional: analyze one controlled same-UUID pair
python .\prism_diff.py `
  "$fixtures\v10\controlled\treated-red.prism" `
  "$fixtures\v10\controlled\treated-blue.prism"
```

The complete `semantic_rules_v3.json`, `semantic_invariants_v3.json` and `prism_deep_semantic_atlas_2026-11-07.json` allow others to inspect all underlying evidence without rerunning every test.

---

## 14. Bottom line, without overclaiming

**There is a genuine conceptual leap beyond the previous audit:** Prism's native source is a linked, typed, mode-dependent document and drawing **program**. We can now prove that 3,181 expanded drawing objects replicate twelve coordinates plus flags through a common algebraic serializer; that a graph-family header has redundant kind fields and composable discriminants; that a pie border stores dormant values when disabled; that axis scale summaries and scale records sometimes disagree; and that there is a separate structured-JSON graph family missing from the original model. These findings directly change what Graphitix should decode, preserve and write.

**What we must not claim:** the evidence does *not* fully establish the meaning or native authority of every offset or support arbitrary continuous changes for every field. Completing that would require either far more native-authored option experiments with Prism as an oracle, or verified access to Prism's actual serializer/format definitions—not merely examining 248 already-parsed graph sections. An honest, fully specified semantic *architecture* is now possible; an exhaustive, universally certified *decoder implementation* is not demonstrated by these samples.

The highest-value next task is to implement the exact common object/identity rules in the existing Graphitix pipeline and use native Prism experiments to resolve **the few authoritative conflicts** that block many related editing features. Reconstructing each individual chart style by unrelated heuristics would be much slower and less reliable.
