# Scientific color system — full-family audit, 29 November 2026

## Scope and reproducibility

Current working tree (HEAD e857b89e, existing uncommitted changes retained). Chromium, actual Graphitix components and publication-style controls; no production palette definitions or renderer code changed. Research candidates were injected only in the audit browser's catalog response. All nine categorical families were compared independently, restoring the preceding palette through the existing owner undo command between candidates. The original sequential run is retained as defect evidence, not used as the independent editorial comparison.

The review atlas is `artifacts/color-system-full-audit-20261129/index.html`. It contains 257 publication-width figure renders, 736 simulations (184 single-column cases x four vision conditions), and 93 contact sheets. The single/double-column presets were applied, then complete serialized SVG figures were rasterized at 336/692 CSS pixels (approximately 89/183 mm at 96 CSS dpi). Base cases use the component preview SVG and real SVG serializer; additional Scatter/Heatmap cases use their export SVG where available. This is not a certification of every final file export route or physical printing process. Machado full-severity protan/deutan/tritan simulations use linear sRGB; grayscale uses luminance. These are screening tools, not human accessibility certification.

| Family | Independent figures | Additional figures |
|---|---:|---|
| Box | 19 | 13 bar/observations |
| Scatter | 19 | 13 six-group overlapping scatter; 10 density (8 ramps) |
| Line | 19 | — |
| PCA | 19 | — |
| Histogram | 19 | — |
| ROC | 19 | — |
| Survival | 19 | — |
| Pie | 19 | 13 stacked proportions |
| Venn | 19 | 13 UpSet |
| Heatmap | 8 correlations | 7 value matrix |
| Surface | 9 | — |
| Total | 188 | 69 |

All 11 base families rendered (11/11 first pass); all nine independent categorical family tests passed. Five additional mode tests passed; the density picker test failed, including an explicit capture retry. All eight density ramps subsequently rendered via a direct existing owner-payload commit and projection (one test passed), which does not certify the picker. Both versions of that evidence are retained. The final gallery uses the independent runs rather than the contaminated sequential runs, and the density projection results. Audit fixtures, browser logs, machine-readable captures, source SVGs, simulations and source provenance are in the ignored artifacts directory. No research test added to production or left in e2e.

## Palette sources and redistribution

All seven proposed third-party ordered arrays were checked exactly against permissively licensed upstream source files, without importing or executing them.

- Paul Tol, `tol_colors.py`, v2022.10, https://sronpersonalpages.nl/~pault/data/tol_colors.py. Header: Copyright (c) 2022, Paul Tol. All rights reserved. Standard 3-clause BSD. SHA-256 149ca0aa2e7936a866a25444c70598cf160dabd94d26eecfc4b4005e3e83cb90. Bright 7, Muted 9, High Contrast 3 categorical colors in original order; exclude auxiliary black and Muted bad-data gray from categorical assignment. Include full BSD-3-Clause notice and disclaimer at distribution.
- Nan Xiao's py-ggsci, pinned commit 10f075ee2aedef5ae5256c154f7c6fd9274254c5, https://github.com/nanxstats/py-ggsci/blob/10f075ee2aedef5ae5256c154f7c6fd9274254c5/src/ggsci/data.py and LICENSE at same commit. MIT, Copyright (c) 2025, py-ggsci authors. Data SHA-256 dc8493de986d6c509d7db3653c895c56dbf10651d6d9746bf810e20b6a194e3a; LICENSE SHA-256 b70929b8ef8b55f86bad4b21ac303cc67f2ce3732f61f47f809eca1528cbb158. AST literal extraction confirms JCO 10, JAMA 7, NPG 10 and AAAS 10 colors equal the evaluated OctavaPlot arrays in order. Retain the MIT notice. Do not copy GPL R ggsci or OctavaPlot code. Use journal-inspired labels without implying endorsement.
- Source records, exact hex arrays, and excluded auxiliary colors: `palette-provenance.json`. Existing ColorBrewer and Crameri provenance is unaffected. No new runtime dependency or license change required. Notices still need to accompany the eventual shipped catalog; they are not yet shipped because the palettes remain research-only.

## Visual findings and admission decisions

Okabe–Ito remains preferred general categorical default for newly authored multi-series graphs, subject to shared owner/appearance work. Keep neutral defaults where scientifically appropriate for single-series data and preserve all historical saved styling. Tol Bright: strong practical seven-color set; Tol Muted: nine colors, excellent fill and category range, pale sand/cyan weak for isolated marks. Tol High Contrast: a useful small-set choice only, maximum three distinct category colors. Do not imply universal accessibility.

Editorial: admit JAMA (restrained, seven colors), JCO (ten colors, strong numerical separation and fills; yellow/gray/light blue need mark-aware treatment), and NPG (recognizable editorial character, ten colors, weaker CVD separation in later entries). AAAS is a useful benchmark but defer admission; repeated red/green-related perceptual ambiguity in simulations, especially for dense categories. None should replace accessibility-oriented defaults. Treat all four as editorial, not journal-mandated or endorsed.

- Box strip and bar/observations: pale standalone points on white and black points on deep JAMA/JCO/Muted fills can become hard to distinguish. Shared contrast policy for mark, outline and fill roles, not modifications to saved palette values.
- Scatter and PCA: small isolated symbols and overlapping categories require shape/outline redundancy; grouped Scatter fixture uses six deterministic groups with 20 points each. JCO/JAMA/NPG render correctly from independent baselines.
- Line, ROC, Survival: thin strokes and closely spaced curves need distinct line styles and appropriate marker or label redundancy; light yellow and cyan are not equally readable as dark strokes.
- Hist: overlapping translucent fills require distinguishable boundaries; evaluate composited marks, not only raw palette hex.
- Pie/stacked: visually strong editorial fills; use legible legend and slice boundaries, particularly where similar hues meet.
- Venn/UpSet: opacity mixtures create ambiguous overlaps. UpSet JCO renders active dots gray, visually close to inactive gray dots; membership role must not depend on third categorical slot. Keep semantic roles separate.
- Heatmap: actual current correlation and values matrices; diverging blue/orange suitable for centered signed data; dense labels are small at 89 mm independently of palette choice. Avoid conflating category colors and quantitative values.
- Surface and density: Viridis, Cividis where available, Magma/Inferno/Plasma are useful ordered ramp candidates; Turbo is a less suitable default for ordered magnitude. Surface shading and point background contrast influence perceived colors. Existing maps only were tested here; new M3 maps still require implementation and evaluation.

## Confirmed defects and boundaries

GTX-071: pure reproduction using actual shipped schemes and nine Line series: Normal -> Colorblind-friendly (8) -> Normal (9) yields 9 -> 8 -> 8 distinct colors. `remapPresetDatasetColors` infers old identity from paint index and overwrites target assignments even on explicit replacement. Mounted research palette switches reproduce the same defect in Box, Line, PCA and Pie. Fix at stable dataset-slot assignment and owner transaction; distinguish explicit replace from match and preserve custom colors on reopen. Do not patch renderers.

GTX-039: actual bar observation and UpSet semantic membership contrast findings above. Shared mark/role appearance policy; keep original colors in persisted source.

GTX-072: Scatter density selection initially left payload Turbo after selecting Viridis; capture/persistence then obtained Viridis but a Cividis selection still returned Viridis. Neighboring fill/border controls use persistScatterStyleMutation; density listener only schedules refresh. Trace the existing owner mutation path; direct owner projection validates appearance of eight maps but does not fix picker persistence. No tab leakage claimed without evidence.

Existing GTX-074 owner/appearance restoration issue is a separate open gate; rendering passes do not certify archive/undo/active owner correctness. All three relevant existing issue entries updated without duplicates. Broader architectural correction belongs to M2/M3 rather than an audit-only workaround.

## Release gate

Family coverage and source licensing checks completed, with equivalent editorial screening across nine categorical families and appropriate quantitative screening for the other two. Do not claim every supported graph subtype, data distribution, browser, export format, color-vision phenotype or physical print condition was certified. Before promotion: resolve the owner and categorical assignment defects, verify mark contrast policy and membership semantics, run full owner/undo/save/reopen and rendering/export parity on all relevant families, include source notices. Retain legacy scheme IDs/colors and exact saved appearance. No production code changed in this audit.
