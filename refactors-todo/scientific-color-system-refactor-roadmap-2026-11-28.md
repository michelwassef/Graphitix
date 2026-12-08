# Graphitix — Scientific color system refactor roadmap

**Date:** 28 November 2026  
**Status:** Proposed implementation plan; no production implementation performed.  
**Baseline:** Local working tree at HEAD e857b89e, including uncommitted changes. Re-read the current working tree before implementation; this is not a request to revert it.  
**Scope:** Palette selection, color assignment, graph appearance, quantitative colormaps, accessibility, persistence, export and related design documentation. No statistical-engine, unrelated UI, or Prism feature expansion.  
**Target:** Publication-quality scientific visualization, independently implemented under Graphitix's MIT license.

## 0. Read first: decision and implementation discipline

OctavaPlot is a useful design reference, not an implementation template. Its catalog breadth, swatches, provenance and diagnostics are valuable, but its collection mixes categorical colors, sequential shades and editorial samples. The scientific value of a palette depends on what the color encodes, the actual graphical marks, the background and the number of categories. Graphitix should prioritize semantic accuracy, accessible defaults and a restrained presentation over raw preset count.

Follow AGENTS.md, especially owner-session authority, tab isolation, exact reopening, component homogeneity and the canonical documentation roles. This roadmap is an execution document, not a second architecture map or issue registry. Use the existing implementation wherever it is sound. Do not write a second theme engine, create a parallel palette state store, import OctavaPlot code, or add compatibility workarounds at individual renderers.

**Key rules**
- Never alter an existing saved scheme ID's historical definition or reinterpret a saved color, range, opacity, identity, or explicit user override merely by opening a file.
- A change to a default applies only at confirmed new-graph creation, not hydration, duplication, recovery, Prism import, example restoration or derived graph reconstruction.
- All graph mutations use the existing owner-session transaction and undo mechanisms. No durable graph-affecting state in global palette objects, active DOM or shared mutable defaults.
- A palette command changes the properties it explicitly promises; it must not reset graph dimensions, analysis options, line widths, opacity, fill patterns, typography, axes, zoom, unrelated colors or linked siblings.
- No silent color reassignment after rename, reorder, hide, filtering, insertion, deletion or input format conversion. Explicit palette application is allowed to reassign colors, in a well-defined order.
- Color changes never change data, numerical normalization or statistical results. Quantitative domain changes are separate, explicit style operations.
- Keep web/desktop/offline behavior identical. No CDN, external runtime requests, unnecessary packages or per-component copy-pasted color math.
- Preserve verified native Prism color mappings, source assets and write authority gates. A new palette or scale does not authorize an unsupported native writeback.
- Keep each milestone independently testable and reviewable. If a necessary identity/ownership contract is not established, stop that affected path, document the dependency and complete only the safe scope. Never mask it with label heuristics or defensive cleanup.

## 1. Re-evaluation of the initial audit

### 1.1 Evidence and limits

Source review used Graphitix's current local source and OctavaPlot's public main branch, including:
- Graphitix: js/shared/colorSchemes.js, palette.js, theme/themeCatalog.js, themeCompiler.js, themeAdapters.js, themeRuntime.js, heatmapScaleModel.js, scatterDensityModel.js, plot3d.js; js/main/styleSync.js; js/shared/publicationStyles.js; issues.txt; AGENTS.md; current package scripts and related tests.
- OctavaPlot: src/model/graph/palettes.ts, src/model/options/heatGradients.ts, src/ui/inspector/sections/PalettePicker.tsx, src/chart/heatmap/heatColours.ts, src/state/commands.ts and palette tests.
- OctavaPlot has 59 named dataset palettes (37 published styles, 15 ggsci-derived journal/software palettes, seven other) and 27 heat gradients. Graphitix has six standard categorical choices, separate surface choices and a historical compatibility catalog. Catalog size is not a quality metric.

An exploratory independent calculation used Machado et al. full-severity protan/deutan/tritan matrices in linear sRGB, clipping, CIELAB and minimum pairwise Delta E76, with threshold 10 matching OctavaPlot's diagnostic. This is a screening heuristic, not a recognized universal accessibility pass/fail criterion. It was computed on opaque swatches, not on actual rendered figures. Reproduce in a checked-in audit before selecting release defaults. Report precise method, thresholds, order, and worst pairs.

| Candidate (original order unless noted) | Largest leading prefix above heuristic | Minimum simulated Delta E76 among first six |
|---|---:|---:|
| Graphitix normal | 3/9 | 8.3 |
| Graphitix vivid | 2/9 | 0.5 |
| Graphitix soft | 2/9 | 0.9 |
| Graphitix colorblind-8 (Okabe–Ito) | 8/8 | 16.1 |
| Reordered Okabe–Ito candidate | 8/8 | 17.0 |
| Tol Bright | 7/7 | 13.1 |
| Tol Muted (previously proposed non-source order) | 9/9 | 16.8 |
| OctavaPlot AAAS default | 3/10 | 5.7 |
| OctavaPlot JCO | 10/10 | 16.8 |
| OctavaPlot NPG | 7/10 | 10.3 |
| OctavaPlot JAMA | 7/7 | 15.7 |

Only 10 of 59 OctavaPlot entries passed for at least six leading colors in that particular test; 34 passed at least four. Some entries are intended for fewer than six colors or are ordered scales, so these counts are not comparative scientific usability scores. No human perception study or comprehensive live rendering certification has been performed. The prior audit's subjective numeric design scores are not acceptance evidence.

### 1.2 Revised decisions (supersede the initial recommendations)

1. **Default is a provisional decision, not a foregone conclusion.** The current Okabe–Ito set is already a strong starting point. Compare its existing order, a new reordered candidate and Tol Bright/High contrast at actual publication sizes. Prefer the least disruptive solution that passes the design/engineering gates. Do not rename or reorder colorblind-8 itself. The first four entries in the reordered candidate are the same as the existing colorblind-8; improvement applies later, not to all plots.
2. **Do not force a colorful Box or single-series default.** Neutral gray/black with visible outlines is a legitimate scientific choice, especially single-series/ungrouped figures. Preserve current defaults initially; choose new neutral versus multiseries color behavior by explicit graph-creation policy only after the controlled comparison. A default must not change when a second series is later added.
3. **Use Tol's original published order for Tol presets.** The previous proposed Muted order was not the source order; do not ship it under the original name. If an alternative order is later justified, give it an explicitly identified Graphitix variant and test it separately.
4. **Do not import journal palettes in the first release by default.** JCO, NPG and JAMA are worthwhile editorial candidates, not mandated journal colors or evidence of publisher endorsement. OctavaPlot is GPL-3.0 and ggsci GPL >=3. A specific permissive upstream source or written permission for redistribution of the data collection is required before bundling these entries. Do not assume a GPL project can be incorporated into an MIT project merely because the data consist of hex codes. Individual colors and curated collections/code may raise different legal questions; no categorical legal conclusion is asserted here. If unresolved, exclude them. Users can define their own palettes when supported.
5. **Replace the proposed universal 3:1 rule with a mark-aware assessment.** Use WCAG non-text contrast guidance where essential boundaries/marks must be perceived and 4.5:1 for normal-sized UI text (or the applicable large-text standard). A fill with a high-contrast outline, direct labels, or an alternate encoding may be adequate even when the fill itself is below 3:1. Print and CVD performance are separate. No claim of WCAG certification from a palette.
6. **Quantitative scales require semantic context.** Signed values alone do not prove zero is a meaningful midpoint; nonnegative ratios may diverge around 1, for example. Do not infer the biology from values or labels. Use fixed domains for known correlation types and explicit center/domain controls for generic values; preserve existing legacy auto-domain semantics on old graphs.
7. **No automatic recoloring of custom colors in the name of accessibility.** For new defaults or an explicit accessible appearance policy, use role-specific strokes/symbols and disclose adjustments. Preserve legacy dark rendering exactly until an independently versioned policy is certified. Never mutate canonical user colors from SVG/CSS inspection.
8. **Overflow must be deliberate.** Avoid an arbitrary infinite-color generator or silent modulo wrap. A warning plus stable, reproducible redundant encodings (where supported) is preferable. No hard category limit and no automatic graph-type change.
9. **Prioritize the colormap core before advanced UI.** The picker is not the root fix for an insufficient heatmap scale model. Separate quantitative scale implementation from categorical migration and release gates; if Prism fidelity is not certified, ship categorical improvements alone first.
10. **Custom reusable mappings are a later, opt-in feature.** No new global study-level graph state, live cross-tab palette synchronization or hidden propagation. Defer if the owner/identity work is not complete.

## 2. Target design specification

### 2.1 Categorical catalog and exact candidates

Keep the primary picker deliberately small. The final number is determined by meaningful roles and test results, not a quota. Group recommended scientific sets, restrained classic/fill sets, and optional editorial sets; legacy is collapsed or available on existing graphs. Do not hide a currently selected legacy palette.

| ID proposal (new, not aliases) | User-facing label | Source-ordered colors | Admission |
|---|---|---|---|
| existing colorblind-8 | Okabe–Ito | Existing definition unchanged: #0072B2 #D55E00 #009E73 #CC79A7 #E69F00 #56B4E9 #000000 #F0E442 | Already shipped; reference |
| okabe-ito-graphitix-v1 | Okabe–Ito (Graphitix order) | #0072B2 #D55E00 #009E73 #CC79A7 #000000 #E69F00 #56B4E9 #F0E442 | Provisional general default; compare to existing |
| tol-bright-v1 | Tol Bright | #4477AA #EE6677 #228833 #CCBB44 #66CCEE #AA3377 #BBBBBB | Pending source/license and rendered checks |
| tol-high-contrast-v1 | Tol High contrast | #004488 #DDAA33 #BB5566 | Pending source/license; small-series alternative |
| tol-muted-v1 | Tol Muted | #CC6677 #332288 #DDCC77 #117733 #88CCEE #882255 #44AA99 #999933 #AA4499 | Pending source/license; source order; exclude bad-data gray #DDDDDD |
| existing soft | Soft | Current nine-color definition unchanged | Keep; useful fills, not preferred for thin lines |
| existing grayscale | Grayscale | Existing definitions including Box-specific sequence unchanged | Keep; recommend patterns/symbols |
| colorbrewer-dark2-v1 | Brewer Dark2 | Retrieve exact eight-color original set under verified license | Optional candidate, especially strong mark contrast; benchmark first |
| optional editorial | JCO-inspired, Nature-inspired, JAMA-inspired | Independently sourced definitions only | Deferred until permission/license and quality gates |

The proposed IDs are illustrative names, not an instruction to create redundant aliases for an already identical existing palette. A color value is not a brand promise. Labels should be concise: "Okabe–Ito", "Tol Bright", etc. Document the source and exact ordering. Keep the existing Pastel, Normal, Vivid, historical colorblind, highcontrast aliases and appearance variants readable. Never relabel a historical ID as a different palette. Do not equate Vivid with scientific quality.

For new multiseries graphs, evaluate first 2, 3, 4, 6, 8 and 9+ assignments. Avoid changing default for one component without comparing all equivalent component behaviors. For a single series, a neutral fill/outline or dark blue is appropriate; no statistical meaning attaches to any default hue. Do not assume the first dataset is the control or imply red = disease, green = healthy without explicit user designation. If users choose a custom control accent, it belongs to the graph's explicit style.

### 2.2 Visual grammar and graphical roles

Separate data identity from graphical role. A group has a stable base color; the graph decides how to present it. Reuse existing color, opacity, stroke, symbol, pattern and dash properties, not new duplicated style fields.

| Graph family | Preferred use | Important safeguards |
|---|---|---|
| Box/Bar/Violin | Distinct categorical fills, visible outlines, neutral single series | Individual values and summary marks readable on fill; error bars and significance distinct; existing fill patterns preserved |
| Scatter/PCA | Distinct marker colors, optional shape/outline redundancy | Small/dense points, overlap, per-point styles, grouped vs raw vs summary identity; confidence ellipses linked to group where appropriate |
| Line | Base series color, distinguishable marker and line styles | Thin lines, overlapping curves, fitted curves, bands, raw replicates, error bars; no loss of current dash/shape overrides |
| Histogram | Grouped fill/outline, explicitly configured transparency | Overlap, density/normal fit roles, bins/stacked/group modes; no change to computation |
| ROC/Survival | High-visibility curves, optional dashes and symbols | Reference lines neutral, censor marks and bands linked to their curve; pairwise comparisons and legends intact |
| Pie/stacked bars | Distinct adjacent fills, visible boundaries or labels | Actual adjacency, opacity, perimeter, label contrast; keep native divider behavior |
| Venn/UpSet | Categorical set color or neutral count marks | Venn compositing can create misleading overlaps; UpSet bars/dots encode membership/count, not arbitrary series hue |
| Heatmap | Dedicated continuous scale | Numeric domain, center, legend, missing values and annotations distinct |
| Surface/density | Dedicated sequential scale unless meaningful center is specified | Colorbar and actual rendered values agree; 3D lighting effects and transparent export tested |

For new defaults, related observations, fits and confidence bands should normally share a base hue; uncertainty may use lighter/translucent fill and a distinct boundary. Confidence and prediction intervals need explicit visual distinction, not arbitrary unrelated hues or identical bands. A global fit across several groups may appropriately be neutral and independently styled. Keep reference axes, baseline, significance, annotations and text neutral by default; do not overwrite intentional custom settings. Preserve independent existing overlay roles and their source colors in saved/imported graphs.

Use distinct symbols/dashes/patterns as optional redundant encodings, especially monochrome or overflow. A palette-only operation never silently changes non-color styles. An "accessible encoding" operation, if introduced, is explicit, undoable and separate.

### 2.3 Quantitative scale selection and numeric contract

Use established full-resolution maps rather than improvised few-stop approximations:
- Sequential core: Viridis, Cividis, Batlow, Magma, Inferno; retain Plasma and other existing supported maps. Optional light-background-friendly single-hue scale after provenance and testing.
- Diverging core: Vik, Broc, optionally ColorBrewer RdBu (blue low / red high explicitly named) and BrBG. Pin exact source variant and direction.
- Legacy: preserve existing RGB blue-white-red, surface-blue-red, Turbo, Grayscale and existing numeric mapping exactly; Turbo is an optional legacy/non-uniform map, not a recommended scientific default. A gray ramp can remain useful as a sequential scale.
- Cyclic only if an actual periodic data feature with a specified period exists; not a new feature for this refactor.
- Missing/NaN is not zero, low or midpoint. Define a distinct existing or new missing-value appearance for the new model; maintain old appearance for old graphs. Provide an accessible legend key when appropriate.

Domain policy is a separate choice from map identity. Sequential means low -> high, not "positive values only". Diverging is appropriate for a meaningful reference: e.g., log2 fold-change or z-score centered at zero, ratio around 1 only when explicitly selected, Pearson/Spearman (and supported correlations with known bounds) fixed -1..1 and centered at zero. Verify actual metric semantics before mapping; do not change statistics. New generic Heatmap value graphs should offer sequential by default when intent is unknown; preserve a visible explicit diverging option. Compare new-graph behavior to familiar scientific workflow before default adoption.

For diverging scales define symmetric range by default around chosen center when the metric or user requests comparable magnitudes. For asymmetric domains, support explicit unequal ranges with piecewise normalized halves only if the UI clearly indicates their different slopes; otherwise defer asymmetric UI. A numeric colorbar must label real values, including the actual center. Domain and colorbar must never be independently recomputed. Define explicit behavior for min=max, all missing, empty, zero-only, single-sided divergence, manual bounds, out-of-range clipping, NaN/infinity, reverse, negative zero and precision. No silent swapping or auto-expansion of manual ranges in new behavior: validate and keep the last valid committed state; legacy policies remain unchanged. Preserve current heatmap value-domain conventions for existing graphs, including symmetric signed auto ranges.

Do not reduce upstream scientific maps to three stops. Prefer a pinned source table (typically 256 entries) with source-defined sampling and deterministic interpolation/rounding; test exact endpoints, center convention (even-sized source LUT), intermediate samples and reverse. Do not claim a three-point RGB blend or arbitrary interpolation is the original map. Use the same scalar-to-normalized-position and normalized-position-to-paint contract for cells/points/surfaces and legends. Resolve lighting/opacity as a renderer presentation concern; keep scale paint and values authoritative. For dark backgrounds, do not separately lift different quantitative colors in a way that changes ordering or relative perception. Use a faithful map/legend pair; any new validated appearance transform must be coherent, versioned and tested for perceptual consequences.

### 2.4 UI specification

Preserve current compact scheme swatch control, appearance control and normal configuration density. Reuse shared color picker, current popup semantics and keyboard behavior. No sidebar overhaul.
- Categorical picker: Recommended scientific, Classic/neutral, optional Editorial, Legacy; visible current choice, swatches in assignment order, count, brief purpose and accessible source details. Avoid long labels, journal logos, marketing text, massive previews or required user decisions at every selection.
- Show a context-specific advisory for actual rendered/selected series and their resolved effective paints. A prospective palette preview can use intended assignments; clearly distinguish preview from the current figure. If count is unknown, show palette capacity and a neutral message rather than invent a diagnosis. Warnings are non-blocking and do not occur as modal interruptions.
- Distinguish "N unique colors", "Potential color-vision collision", "Low contrast on this background" and "Colors repeat". Never show an unconditional green "colorblind safe" badge. Use an explainable detail view identifying actual groups/pairs and mark types, not raw mathematical jargon in the main UI. Show diagnostic limitations.
- Keep "replace" and existing custom color matching semantics available, with clear labels. Nearest-color matching is not equivalent to preservation; retain/replace/match behavior must be explicit, previewable and a single undo. If adding a "preserve custom colors" choice, first establish the existing model's ability to distinguish inherited/default from explicit overrides; never infer authorship solely from equality to a preset.
- Appearance (Light/Dark and any existing explicit graph backgrounds) is independent from color choice. Publication formatting must explicitly distinguish layout/typography from color changes; preserve existing preset behavior until a versioned UI change is approved, then make recoloring opt-in.
- Quantitative picker: separate groups Sequential / Diverging / Legacy, gradient preview low-to-high with actual direction, reverse action, domain/range and center controls where supported, missing value key. A gradient reversal changes the mapping, not the numerical data or domain. Avoid controls that look enabled but cannot affect the current family.
- Optional simulation mode (normal/protan/deutan/tritan/grayscale): read-only rendering preview, not persisted as canonical colors, clearly indicated, no export of simulated colors by accident. Make later if renderer and ownership complexity is excessive.
- Use current design tokens, CSS priority budget, compact spacing, accessible names, visible keyboard focus, Arrow/Home/End/Escape/Enter navigation, focus restoration, viewport collision handling, no hover-only critical information and no tab-switch leakage. Test Firefox and Chromium; desktop packaging inherits same web assets.

## 3. Root architecture and implementation boundaries

### 3.1 Confirmed current code facts, not speculative runtime diagnoses

- colorSchemes.js owns a large catalog, composite appearance IDs, UI menu state, component-specific apply, matching and payload signatures. themeCatalog.js registers those definitions and stores type defaults; themeAdapters.js generic adapters delegate to legacyApplySchemeToPayload via themeCompiler. This is an incomplete separation, not a reason to create a parallel abstraction.
- palette.js exposes a mutable shared DEFAULT_SCATTER_COLORS array (also mirrored on window), with an in-place setter. Multiple components and main.js reference the shared array. No production call site for setDefaultScatterColors was found in the initial tracked-source search outside its definition. This establishes a risky compatibility seam, not a demonstrated tab leak. Check untracked code, tests, bootstrap and runtime usage before retirement.
- buildColorMap explicitly assigns by index modulo palette length. Other family-specific assignments also use modulo. This is a verified code-level collision when the unique key count exceeds palette capacity, not evidence that every renderer is affected in exactly the same way.
- Normal and Vivid entries have fields named sequential that are not generally valid ordered scales. Scatter trend/confidence/prediction defaults use palette or indexed sequential colors; a separate density palette already exists. Surface has a restricted list of ramp IDs.
- The heatmap normalizer only retains negative/zero/positive colors and min/max settings. Heatmap has existing domain logic for positive, negative, constant and symmetric diverging ranges. This supports a bounded legacy adapter rather than rewriting the heatmap renderer or changing numerical analyses.
- publicationStyles.patchCommonPayload invokes colorSchemes.applyToPayload before applying typography and format properties; it explicitly selects a scheme. This is a confirmed coupling and must be preserved or deliberately separated through a documented UI change, not silently changed.
- styleSync.js contains explicit field lists (including heatmap config.colors and surface config.settings.colorRamp). Any new persisted fields must be evaluated at the same existing style transfer and save/restore boundaries.
- GTX-039 (mark contrast), GTX-062 (Line label-keyed identity), GTX-065 (linked structural transaction and remapping), GTX-010/001/016 (native observation/style fidelity and write authority), GTX-023/028 (heavy Heatmap/cache lifecycle), GTX-043/044 (assets and existing test failures) are dependencies, not all tasks to fix within this roadmap.

The two newly confirmed code-level findings are tracked in root issues.txt as GTX-071 (palette overflow) and GTX-072 (coupled color responsibilities). These supplement, rather than duplicate, GTX-039 and GTX-062/065.

### 3.2 Ownership model and single source of truth

Use the existing Shared.themeCatalog as the authoritative immutable built-in preset registry; extract catalog data from colorSchemes.js into a small data-only source if needed. No independent competing registry. A possible internal separation within js/shared/theme/ is catalog data, pure color math/diagnostics and continuous scale evaluation. Names and file count are deliberately not mandatory: first audit reusable helpers (themeRuntime, colorSchemes, colorPicker, chartStyle, plot3d, vendor color functions) and consolidate actual duplication only where responsibilities match.

Represent three logical axes:
1. Categorical definition: stable id, immutable ordered colors, kind, display metadata, provenance/license and version.
2. Quantitative definition: stable id, kind, immutable source samples, interpolation/sampling contract, provenance/license and version; state contains only owner-specific mapping settings.
3. Graph appearance: existing tokens and explicit user appearance state.

The existing combined legacy scheme IDs remain resolvable as historical preset contracts (including special per-type definitions and dark variants). A new categorical selection should project only data-color roles; appearance and quantitative selections are independent. If the current persisted composite ID can support this without ambiguity, reuse it for compatibility. Otherwise design a minimal explicit versioned field change after auditing archive/recovery/schema consumers; no compulsory broad migration. Explicit saved colors remain authoritative. Do not make a palette ID a replacement for saved resolved colors.

Candidate minimal scale shape (illustrative, not final API): paletteId or custom stop data (mutually exclusive), direction/reversed, mode, owner-specific domain settings and center if applicable; separate missing appearance. Avoid storing derived LUTs, normalized fractions or duplicated min/max in durable state. Stable built-ins resolve from bundled immutable version; custom data must travel with the graph. Use existing heatmap valueScale fields where sufficient; avoid redundant parallel representations.

All applying operations run through existing session owner transaction: resolve explicit tab ID + type -> read canonical live session -> compute pure style patch -> commit through established owner path -> snapshot/persist/undo -> invalidate appropriate caches -> project active UI only when owner matches. During import/hydration resolve from saved payload, not current UI. Validate that undo stores only the intended style delta (or the existing correct atomic history representation), not stale table/stat snapshots.

### 3.3 Identity, assignment and overflow

Audit each family's real dataset, series, group, native plot, slice, set and observation identities. Use datasetPresentation/linkedDatasets and existing graph-local stable owner keys/transactions where admitted. Respect shared-source data ownership but maintain distinct owner styling. Distinguish logical series from observations, replicate columns, display names and legend entries. Never use a group label as new authoritative identity, especially when labels are duplicated. Existing legacy label keys require documented migration with exact precedence; preserve ambiguous saved styles rather than guessing.

New graph initial assignment is deterministic. A deliberate reapply uses current stable dataset order. Structural changes preserve surviving assignments and assign only new slots according to a documented deterministic rule (unused colors first, then explicit overflow policy); no mass recoloring by index after reorder. Hidden groups do not lose their assignment. For same-label groups, keep independent styles. Do not let a global default edit mutate any existing graph.

Overflow policy:
- Always detect actual reused colors and expose capacity and affected visible groups.
- Prefer the user's chosen larger vetted set or existing alternate encoding; do not auto-switch to a different palette.
- If repeating is unavoidable, use deterministic assignment and explicit redundancy when the user requests it (shape/dash/pattern; family capability-dependent). No color-only promise for dozens of groups. Use direct labels or other existing features where useful.
- Preserve existing overflow behavior for old saved graphs until explicitly applying new policy. No changes to native imports. Test > capacity, hidden groups, duplicate labels, order changes and legend correspondence.

### 3.4 Color math and diagnostic engineering

One pure implementation for parsing supported sRGB formats, linear conversion, relative luminance/contrast, alpha compositing as actually rendered, CIELAB and CIEDE2000 (or a validated equivalent chosen and documented), Machado simulation and grayscale assessment. Reuse existing helpers where correct; do not conflate existing nearest-color matching metric with the diagnostic metric or alter saved matching behavior without explicit versioning. Validate standard reference vectors and independent fixtures (including CIEDE2000 reference pairs if implemented). No external dependency unless it removes genuine complexity and license/size/runtime costs are justified.

Use full and representative partial CVD severity, normal vision, grayscale, effective background, opacity, outlines and actual distinct mark colors. Report worst pairs and method. Define engineering thresholds as advisory, calibrate against actual mark sizes and perceptual references. Delta E76 >=10 is for historical comparison only; do not present it as a clinical threshold or directly transplant it to CIEDE2000. For a new recommended default, require no unresolved high-risk collision at first 2–4 series with intended mark styling in the baseline matrix; more series are graded, not promised universally. Grayscale distinguishability may be achieved via labels/shapes/dashes, not luminance separation alone.

Diagnostics must never mutate the graph. Cache palette-only calculations by immutable palette version and simulation parameters. Effective mark diagnostics depend on owner colors, active/visible datasets, mark roles, opacity, background and appearance; use existing owner generation/signature caching only when needed. For very large series counts, avoid main-thread quadratic work on every redraw: compute on demand, cache results, bound or cancel expensive checks and label sampled/incomplete analyses honestly. Never scan every cell/point just to draw a picker. If worker needed, use existing owner-scoped worker conventions. No new timers/global pending owner without clear lifetime.

### 3.5 Rendering, persistence, export and Prism

- Check SVG, canvas, any WebGL/3D backend, legend, preview and export all consume the same canonical paint mapping. Render-time appearance is not an authoritative palette. Do not derive saved styles from generated pixels or data-appearance attributes.
- Existing dark theme runtime performs contrast lifting, including quantitative roles. Keep legacy rendering unchanged; audit role classification, actual contrast and perceptual distortion before introducing a new render policy. Explicit custom colors must be retained in payload; if user wants exact paint export, ensure the selected appearance/export policy is transparent. Transparent export cannot assume a white page; warn if appropriate rather than claiming universal contrast.
- Preserve native .graph legacy payloads with and without explicit colors/IDs, aliases, legacy dark paired IDs, unknown/missing IDs, custom colors and caches. Unknown values must follow existing documented compatibility fallback, not silently become the new default. If changing schema, update schema validation, archive worker, recovery journal, lite/adaptive hydration, duplication, styleSync, undo and signatures in the same milestone. Prove historical file round trips with archived fixtures. Do not add a generic archive repair that rewrites all owners.
- Color-only edits invalidate visual caches and previews/signatures when relevant, not data/analysis caches unnecessarily. Preserve geometry, statistics and results. Persist reusable caches under existing schema and owner guards. Test stale render-cache rejection and correct first frame on reopen, not just eventual repaint.
- Prism: reuse the existing canonical import/projection/writer boundary, not separate palette assignments for imported graphs. Imported explicit colors, opacity, patterns, marker borders, line styles and graph background win over defaults. Legacy native colors are exact even if advisory reports them poor. After deliberate recolor, use existing native field representability checks; unsupported continuous multi-stop scales or patterns cannot be silently approximated as a faithful native export. Offer existing .graph save path for unsupported states and preserve original Prism assets. Do not grant new write authority. Test representative supported raw and summary native files, native readback and native-application verification where already available; disclose what is not certified.
- Publication presets: confirm sizing/font/grid/axes policy and whether scheme selection is advertised in current UI. Keep old saved graphs unchanged. If separating recoloring from formatting, implement explicit color option using existing style transaction, including undo and tests; no silent global change to publisher presets.

## 4. Execution milestones and gates

Each milestone starts by inspecting current code and checking dependencies. Work in a small set of cohesive changes, using existing test harness and current uncommitted code. Do not add broad feature flags, second render pipelines, unneeded new adapters or fallback ladders. Record evidence with commit/working tree, test results and changed files. Every gate requires actual tests and mounted checks where stated, not simply source inspection.

### M0 — Establish baseline, evidence and provenance (required before implementation)

- [ ] Read AGENTS.md, ARCHITECTURE.md, current issue entries, state-persistence schema and theme/load order; inventory all live consumers including untracked files, tests, workers, web/desktop bootstrap and exports.
- [ ] Identify actual old/new graph initialization routes, payload ownership, default selection, custom overrides, style copy, imported native styles, quantitative renderers and color math helpers. Build concise component x feature x owner boundary matrix.
- [ ] Freeze historical scheme definitions and rendering behavior with actual pre-change fixtures, including legacy aliases, dark/light, Box-specific gray, native imported palettes, custom overrides and absent/unknown IDs. Archive genuine old .graph examples privately as appropriate; do not expose private Prism fixtures.
- [ ] Capture same representative new and old graphs in every family at standard application size and publication size (e.g. 85/90 mm and 180 mm actual physical-width targets from existing presets), white/dark/transparent where supported. Record resolved paint values, legend, symbol, line/border/opacity, geometry and pixel snapshots with fixed data.
- [ ] Reproduce the palette audit, independently verify Tol's original orders, compare candidate palettes in realistic figures (not swatches alone), add CVD/grayscale/white-background/print previews. Compare old Okabe–Ito, reordered candidate, Tol Bright/High contrast/Muted and one permissively sourced fallback. Check missing permission explicitly.
- [ ] Prepare source/license manifest for every admitted map, including exact version, URL, source checksum, license notice, author, direction, sample count and any modifications. Do not copy GPL code/data collections without clearance. Check actual files in existing libs/licenses and third-party provenance controls.
- [ ] Run focused baseline suites and record unrelated known failures before change; no claim that current broad test suite is clean. Agree on the documented new-graph default and neutral single-series policy from the actual visual evidence.
**Exit:** baseline fixtures and decision table reproducible, source licenses recorded, identity/owner dependencies classified. If design default cannot be certified, leave current creation policy and proceed only with safe catalog options.

### M1 — Minimal catalog extraction and compatibility (behavior-preserving)

- [ ] Establish one immutable built-in source using existing registry. Move definitions only where necessary; preserve deep values, type-specific overrides, aliases and pairing semantics. Keep legacy names/IDs resolvable.
- [ ] Make palette-only pure lookup and graph-local assignment APIs explicit. Verify callers of shared mutable default alias and setter, retire/demote only after proving absence or replacing actual consumers. Do not make the legacy global a runtime palette store.
- [ ] Add admission validation (unique stable IDs, valid colors, nonempty lists, correct map kind, approved source); fail development tests for invalid catalog, not by guessing at runtime.
- [ ] Reuse existing theme compiler/adapter boundaries; remove a legacy delegate only after all of its actual supported behaviors have a single replacement and parity tests. Avoid new passthrough wrapper layers.
- [ ] Add core metadata and palette diagnostics reference tests. No default, rendering, UI, archive or statistics change in this milestone.
**Exit:** old scheme snapshots and browser fixtures identical, existing theme tests and owner isolation pass, static checks clean for touched code; no duplicate mutable default path added.

### M2 — Categorical selection and new-graph design (first releasable increment)

- [ ] Implement admitted palette options through the existing colorSchemes transaction. Ensure palette-only changes do not alter appearance, density, axis styling or unrelated overlay/annotations; keep deliberate legacy whole-theme application distinct where still exposed.
- [ ] Normalize assignment per graph family using existing stable owner identity/structural remap contracts. For unresolved GTX-062/065 paths, fix at the correct shared boundary or explicitly gate new behavior; do not invent key schemes. Compare raw/summary/linked/imported and ordinary graphs.
- [ ] Implement approved new-graph defaults, including neutral single-series policy, at the single creation boundary. Leave import/reopen/duplicate/legacy missing-ID fallback unchanged. Keep existing manual colors and current recolor modes. Do not hardcode condition names.
- [ ] Improve mark-aware role styling for new defaults only; coordinate fits/bands with group where appropriate, preserve explicit independent overlay colors, and keep significance/reference neutral. Resolve GTX-039 with tested shared appearance policy where essential marks need contrast, not blanket pixel recoloring.
- [ ] Implement explicit overflow notice and assignment stability; preserve old state on reopening. Optional alternate encoding uses existing capabilities; do not promise unsupported graph styles.
- [ ] Minimal picker update: grouped swatches, names/capacity, provenance and short advisory. Keep keyboard behavior, tab owner, undo and visible graph consistency.
**Exit:** every supported categorical family has a mounted test, new graph screenshots reviewed at print sizes, identity mutation/reopen/export pass, old fixtures pixel/paint-equivalent. No unrelated statistical/geometry regression. If any family is not safe, keep old behavior and document exact gate rather than claiming full delivery.

### M3 — Shared quantitative scale model (scientific priority; independent release gate)

- [ ] Define immutable built-in LUT/source representation, custom stop validation, normalized sample contract and explicit domain policy. Pin vetted upstream tables and license notices. Reuse existing scale code if it matches these semantics.
- [ ] Keep old Heatmap three-color path byte-/appearance-compatible. Integrate new scale state into existing heatmap owner/config and range controls; distinguish generic values and known correlation views; handle missing, clipping, constant, invalid, reverse, centers, manual overrides.
- [ ] Render cells and legends from the same pure mapping; compare to independent numerical source samples and full-resolution LUT endpoints. Preserve current value/cluster/correlation calculations and layout.
- [ ] Migrate scatter density and surface one at a time to the same scale contract only where the actual renderer supports faithful mapping. Keep old ramp IDs and paint interpolation intact for old graphs. Compare SVG/Canvas/3D paths, lighting, legends and export. Do not modify bandwidth/grid/statistics.
- [ ] Version persisted state only if necessary, with migration tests across archive/schema/worker/recovery/styleSync/undo/cache. Prove Prism import retention and safe native export refusal for unsupported new scale states.
**Exit:** numeric mapping tests, mounted heatmap/density/surface tests, legacy fixtures, same-type isolation/reopen and source/export verification pass. New quantitative maps not promoted as recommended before this gate.

### M4 — Context-aware diagnostics and picker polish

- [ ] Run verified pure diagnostic against actual resolved series/mark count, assignments, backgrounds and opacity. Distinguish current graph from preview. Do not scan unrelated tables or use active singleton in deferred operations.
- [ ] Complete keyboard, accessibility and overflow guidance with precise warnings; inspect picker in compact/narrow/zoomed app layout, dark mode and both browsers.
- [ ] Optional read-only simulation/grayscale preview only if existing render infrastructure can implement it without mutating state or duplicating rendering. Provide visible exit and test save/export while preview active. If too complex, defer.
- [ ] Improve publication formatting option only after auditing current preset contracts and documenting intentional behavior change. Apply palette changes with the same command, not a second subsystem.
**Exit:** usability review of primary task (one-click palette changes), keyboard tests, owner-switch during popup/preview, contrast regression, no extra render on picker open, bounded diagnostics performance. No blanket accessibility certification claims.

### M5 — Optional custom and reusable palettes (separate product decision)

- [ ] If useful after release of M2–M4, define custom categorical palette creation/editing with nonempty valid sRGB colors and explicit application; use existing color picker. Persist custom definition with graph-local assignments or an immutable self-contained snapshot sufficient for reopen.
- [ ] If a user palette library is introduced, it is a template preference only, never authoritative for previously applied graph colors. Editing/deleting a template must not change existing graphs. Version/import/export if justified; no network dependency.
- [ ] Explicit copy/apply condition mapping between graphs via existing styleSync or an audited command; preview conflicts, duplicate labels and unmatched groups, require unambiguous mapping, copy values not references. No auto-sync on shared raw source. Use owner-level history for selected target(s) and no impact on unrelated tabs.
**Exit:** custom palette edit/rename/delete, copying/matching, independent same-component owners, archive/recovery and no live template coupling tested. Defer entirely if the identity contract is incomplete.

### M6 — Final release certification and cleanup

- [ ] Run complete appropriate validation lanes and update canonical docs/test inventories via existing generation scripts. Regenerate welcome-example thumbnails if new defaults affect them; don't hand-edit generated files.
- [ ] Verify desktop synced assets and offline/web bootstrap and packaged app behavior. No unnecessary dependency or GPL contamination; include license notices in shipped artifacts.
- [ ] Review all touched code for duplicated helpers, stale aliases, redundant shims, generic wrappers, excessive CSS and test-only special cases. Delete only proven unused code. Confirm old compatibility mechanisms still required.
- [ ] Close verified issues only on evidence, update ARCHITECTURE.md for actual boundaries, CHANGELOG.md for completed behavior and issues.txt for remaining confirmed gaps. Remove completed/abandoned roadmap after migration of still-valid tasks to canonical docs, as AGENTS.md requires.
**Exit:** no known new regressions; release evidence records remaining pre-existing failures and explicitly untested native/environment cases. No claims of universal accessibility or full Prism compatibility.

## 5. Validation matrix and engineering acceptance criteria

Use deterministic synthetic data and permitted genuine fixtures, existing test support, Jest/Playwright lanes and source assertions. A unit test is not a replacement for owner-session and mounted-browser evidence.

| Area | Required scenario | Acceptance |
|---|---|---|
| Catalog | All legacy IDs, aliases, variants, explicit type overrides; pinned upstream data | Exact historical definitions; new IDs unique and immutable; source checksums/licensing recorded |
| Color math | Reference sRGB/luminance/contrast/alpha; CVD matrices and reference colors; Lab/Delta E independent reference vectors | Documented numerical tolerance (e.g. channel rounding <=1 byte where appropriate); deterministic; invalid inputs handled according to contract |
| Categorical assignment | 1,2,3,4,6,8,9,12+ groups; missing/duplicate names; repeated colors, raw and summary | Correct stable owner keys; surviving assignments unchanged; overflow indicated; no misleading guarantee |
| Existing overrides | Group, point, fill/stroke, confidence, opacity, hatch, dash, explicit custom axis/background | Palette-only respects documented replace/match/preserve scope; non-color fields identical; undo restores exact prior state |
| Appearance | White, dark, custom, transparent; small points/lines, adjacent segments, overlap | Readable essential marks or redundant encoding, legend matches rendered marks, old dark rendering unchanged |
| Quantitative | Endpoints, source sample oracle, monotonic sequential lightness where source promises it, diverging arm balance/center, reverse, domain, missing, constant, extreme ranges | Same scalar mapping and legend across renderers; explicit range policy; no fabricated data, unexpected clipping or meaning change |
| Isolation | Same-component A/B with different palettes, custom styles, data counts, popup open, async/preview, activation order, linked siblings | No state/cache/UI/undo leakage; only explicit target changes; no stale callbacks |
| Persistence | Old .graph, new .graph, save/reopen, lite, recovery, duplicate, raw/summary transitions, cache activation | Exact effective appearance and graph geometry, style controls, statistics/tests/results; correct first frame; stale cache rejected |
| Export | SVG/PNG and all supported other exports, normal/dark and transparent where supported; multiple plot sizes | Same figure semantics, resolved colors, opacity, legends; no accidental simulation export, clipping or geometry drift |
| Prism | Representative raw/summary/grouped/XY, box/line/scatter/pie/heatmap and other already-admitted families, custom native styles | No import recoloring, native original assets preserved, only certified writer fields modified, safe unsupported export path, no new authority |
| Performance | Heavy heatmap/density/large categorical, rapid tab switches, picker open/close | No data recomputation for color-only change; no unnecessary redraw/large clone; compare to baseline under same conditions and explain measured regressions |
| UI | Keyboard, accessible names, zoom, compact/narrow layout, focus, tooltips, scroll and browser/desktop | No clipped control, inaccessible hover-only warnings, focus loss or layout shift; existing design language maintained |

### Existing validation assets and commands (verify current paths before running)

- __tests__/dom/colorSchemes.core.test.js, colorSchemes.customChoice.test.js, colorSchemes.defaultIsolation.test.js, colorSchemes.undo.test.js, theme.runtime.test.js, publicationStyles.core.test.js.
- __tests__/unit/colorSchemes.colorMath.test.js, theme.catalog.test.js, theme.compiler.test.js, theme.adapters.test.js, box.fillColorTheme.test.js.
- __tests__/integration/pca.colorScheme.roundTrip.test.js; __tests__/shared/plot3d.test.js; existing heatmap, density, archive/schema, styleSync, ownership and cache suites.
- e2e/box/box.dark-theme.stats.regression.spec.js; e2e/layout/dark-theme.resize-text.spec.js; e2e/ownership/component.persistence-matrix.spec.js; existing cross-component, linked-summary, native source/saveback and browser contract suites.
- scripts/check-dark-appearance-contract.cjs; existing Prism parity and saveback boundary scripts; use admitted atlas fixtures, do not require new files unless truly necessary.
- Focused Jest: npm run test:unit -- --runTestsByPath [unit paths]; npm run test:dom -- --runTestsByPath [DOM paths]; use the established sharded integration lane for integration projects.
- Mounted: npx playwright test [relevant specs] --project=chromium; repeat relevant cross-browser tests with --project=firefox. npm run test:persistence-matrix; npm run test:e2e:contracts:chromium and :firefox.
- Release: npm run test:static; npm run test:full:jest; npm run test:full:chromium; npm run test:e2e:firefox or the appropriate Firefox gate; npm run test:prism:boundaries and test:prism:binary plus relevant owner/projection/native acceptance scripts. Follow existing test runner governance rather than creating duplicate suites.
- If registry/dependency map or tests change: npm run docs:component-contracts; npm run docs:arch-map; npm run docs:testing-inventory and relevant inventory checks. If thumbnails change: npm run assets:welcome-examples and :check. Verify npm run pages:check and desktop sync/build path where relevant.
- Measure performance on the same fixtures/machine before and after; use existing benchmark infrastructure. Set a justified tolerance before evaluating new behavior. Do not claim a speedup or a green suite without evidence.

### Design review deliverables

Produce a compact comparison atlas of real rendered Graphitix figures at standard and publication widths: 4-group box/bar with points, 4- and 8-series line, dense scatter/PCA, histogram overlap, survival/ROC with bands, pie/stacked adjacency, Venn, UpSet, expression heatmap, correlation heatmap and 3D surface. Include normal vision, simulated deficiencies and grayscale at least for representative mark families, white and dark where appropriate. Use identical data, geometry, fonts, line widths and opacity when comparing palettes; then review the role-aware styling separately. Check figure in actual exported format and downscaled publication size. Review legibility, visual hierarchy, moderate saturation, group identity and colorbar fidelity. Aesthetic choices are designer judgments supported by evidence, not numerical scientific proofs.

## 6. Risks, dependencies and stop conditions

| Risk | Mitigation / stop condition |
|---|---|
| Existing files silently recolor | Freeze old definitions, version only new creation behavior, certify old assets before enabling |
| Cross-tab palette leak | Owner transaction, immutable registry, no shared mutable live assignments; stop affected component if ownership not proven |
| Legacy identity ambiguity | Resolve via existing verified owner/identity boundary, not display-name guessing; preserve ambiguous originals |
| New quantitative maps alter old interpretation | Keep old normalization and interpolation path exact, version new modes and map data; stop if domain/colorbar inconsistent |
| Misleading accessible claims | Distinguish CVD heuristic, contrast and redundant encoding; review rendered marks, no universal pass label |
| Licensing ambiguity | Admit only cleared data/code sources, preserve notices; defer Tol or editorial candidates if permission unclear |
| Native saveback mismatch | No authority expansion; certify fields and explicit unsupported-state policy; use .graph where necessary |
| Added complexity/performance | Reuse existing modules and test lanes; no parallel stores/adapters, per-point diagnostics or duplicate caches; benchmark |
| Palette bloat/UI clutter | Curated core, deferred editorial catalog/custom library, no feature proliferation |
| Publication deadline | M2 can ship independently after its gates; M3–M5 do not weaken safety or force migration |

Decisions requiring evidence before shipping: exact new default order and neutral Box policy, source/license clearance for Tol and editorial palettes, quantitative defaults for generic heatmap values, dark adaptation versioning, migration schema if any, behavior of publication presets when recoloring is not requested, and overflow encoding scope. No additional confirmation is needed to implement evidence-gathering or behavior-preserving work; do not treat these provisional choices as approval to alter saved behavior.

## 7. Source and provenance register (initial research, not a final redistribution manifest)

- OctavaPlot palette source: https://github.com/itrus/OctavaPlot/blob/main/src/model/graph/palettes.ts ; heatmap source: https://github.com/itrus/OctavaPlot/blob/main/src/model/options/heatGradients.ts ; picker: https://github.com/itrus/OctavaPlot/blob/main/src/ui/inspector/sections/PalettePicker.tsx ; repository GPL-3.0. Reference only, no code transplantation.
- Paul Tol, primary technical notes and explicit fixed ordering: https://sronpersonalpages.nl/~pault/ . The page did not expose a license in the text checked; verify redistribution terms/permission for source data before bundling. Do not treat khroma's packaging license as automatic clearance for original source data.
- Okabe/Ito original linked by Wong's correction: https://www.nature.com/articles/s41592-023-01974-0 ; already present in Graphitix, preserve attribution and verify source record.
- ggsci package: https://nanx.me/ggsci/ and https://cran.r-project.org/package=ggsci ; GPL >=3, journal-inspired not official.
- Crameri Scientific Colour Maps: https://www.fabiocrameri.ch/colourmaps/ ; pinned release archive via https://doi.org/10.5281/zenodo.1243862 . MIT; verify notice from exact selected release and include it.
- Crameri, Shephard & Heron (2020), The misuse of colour in science communication, Nature Communications 11, 5444. https://doi.org/10.1038/s41467-020-19160-7 .
- Choosing Suitable Color Palettes for Accessible and Accurate Science Figures (2024). https://doi.org/10.1002/cpz1.1126 .
- ColorBrewer original source and applicable license: https://github.com/axismaps/colorbrewer ; confirm exact source-version license and acknowledgment of Cynthia Brewer, Mark Harrower and Penn State where applicable; preserve full notices. Do not assume an Apache-style historical license is identical to Apache-2.0 without checking.
- Matplotlib official colormaps and license: https://matplotlib.org/stable/gallery/color/colormap_reference.html and https://matplotlib.org/stable/project/license.html ; Viridis-family source https://github.com/BIDS/colormap . Verify Cividis source separately, pin all actual tables. No new runtime Matplotlib dependency.
- Machado, Oliveira & Fernandes (2009), A physiologically-based model for simulation of color vision deficiency. https://pubmed.ncbi.nlm.nih.gov/19834201/ ; obtain coefficients from an appropriately licensed primary source and independently verify.
- CIEDE2000 reference vectors: https://www.ece.rochester.edu/~gsharma/ciede2000/ ; verify implementation against published test pairs if used.
- W3C non-text contrast: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast ; use of color: https://www.w3.org/WAI/WCAG22/Understanding/use-of-color ; text contrast: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum . Apply in context, not as palette certifications.
- Nature figure guide: https://research-figure-guide.nature.com/figures/preparing-figures-our-specifications/ and https://research-figure-guide.nature.com/figures/building-and-exporting-figure-panels/ . Guidance on accessible colors and publication figures, not official endorsement of a journal-inspired preset.

## 8. Completion definition

Graphitix's scientific color system is complete for this scope when users can create visually coherent, accessible figures without specialized color knowledge, choose deliberately among a small documented palette collection, encode quantitative values accurately, retain full manual control and reopen historical or new projects without unintended changes. All supported families share the same color semantics and owner boundaries where appropriate. The implementation is independently licensed, testable, free of avoidable duplication, and explicit about unresolved cases. Extra palettes or advanced template features are not required to claim the core refactor complete.

No production code was changed as part of this planning audit. The numerical results are exploratory baseline evidence; the implementation must reproduce and extend them before release. This roadmap intentionally does not certify human accessibility, print gamut, browser rendering, native writeback or the current broad test suite.
