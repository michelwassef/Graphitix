# Prism semantic reconstruction V3 — reproducible, read-only toolkit

This package expands the audit of GraphPad Prism's `.prism` and `.pzfx` internals from known record tags into **typed object classes, exact coordinate mirrors, graph-type header relations, axes conflicts, and causal field experiments**. It does not contain proprietary Prism executables, original Graphitix project data or native Prism project fixtures.

## Contents

- `PRISM_SEMANTIC_RECONSTRUCTION_V3_2026-11-07.md`: detailed findings, conflict analysis, architecture and test plan.
- `prism_semantics_verify_v3.py`: standalone invariant checker for all native PCFF graph sections in Graphitix's corpus. Uses `prism_diff.py` for independent nested PCFF parsing.
- `prism_semantic_delta_v3.py`: read-only controlled-pair A/B comparison tool; reports changed ZIP members, binary record paths, byte spans and decompressed named-property changes.
- `prism_diff.py`: generic PCFF record and Zval compressed-tree parser, and two-file structural differ.
- `semantic_rules_v3.json`: 15 evidence-tiered native semantic rules; not a complete normative schema.
- `semantic_invariants_v3.json`: all-fixture observed invariant counts, object kinds, record profiles and specific axis conflicts.
- `prism_deep_semantic_atlas_2026-11-07.json`: detailed raw 27-experiment comparison evidence from the earlier third-pass scripts.
- `prism_native_controlled_deltas_v3_2026-11-07.json`: separate 26-pair structural comparisons reproducible by `prism_semantic_delta_v3.py`.
- `modern_json_field_registry.csv`: nested modern JSON paths observed in the previous pass.
- `pcff_record_registry.csv`: all observed PCFF record types, sizes, and parent scopes from the previous pass.

## Run on Windows PowerShell

1. Extract your own Graphitix ZIP into `C:\PrismResearch\graphitix`. It should contain `__tests__\fixtures\prism-binary`.
2. Extract this research toolkit to `C:\PrismResearch\toolkit`.
3. Open Windows PowerShell and run:

```powershell
cd C:\PrismResearch\toolkit
$fixtures = 'C:\PrismResearch\graphitix\__tests__\fixtures\prism-binary'

python .\prism_semantics_verify_v3.py $fixtures -o .\my_semantic_invariants.json
python .\prism_semantic_delta_v3.py "$fixtures\v10\controlled" -o .\my_controlled_deltas.json

# Optional: inspect the same graph's red vs blue version
python .\prism_diff.py `
  "$fixtures\v10\controlled\treated-red.prism" `
  "$fixtures\v10\controlled\treated-blue.prism"
```

Python 3.10+ is sufficient. No third-party Python packages are needed. The scripts **read your original files only**, write JSON evidence reports in the specified toolkit folder, and do not modify Graphitix source or native Prism project files.

Expected results on the supplied 2026-11-06 Graphitix corpus:

| Check | Expected |
|---|---:|
| `.prism` + `.pzfx` files | 181 |
| PCFF binary streams | 227 |
| Nested graph sections | 248 |
| `0x8020` drawing objects | 3,328 |
| Expanded `0x8020` ⇄ `0x00DB` coordinate matches | 3,181 / 3,181 |
| Expanded object-state field matches | 3,181 / 3,181 |
| Segment upper-bound relation | 744 / 744 |
| Segment lower-bound relation | 727 / 744 |
| Axis summary → segment IDs | 248 / 248 |
| Drawn axis objects → segment IDs | 248 / 248 |
| `0x0013` graph-family +14/+38 matches | 248 / 248 |
| Axis-summary vs scale-record conflicts | 3 |
| Structural verification errors | 0 |

## Notes on confidence

- The figures are **observations in a clustered fixture corpus**, not an unbiased sample of all Prism releases.
- Seeing the same integer encoded in multiple records does not establish which one Prism obeys when they disagree. Test this with disposable copies and native Prism open/render/save/reopen.
- The pie border model is supported by **native-authored controlled states** (off, 1, 3, 6 pt); it does not yet prove decimal/fractional point values or an arbitrary continuous native inverse.
- `MVGraph`/JSON evidence comes from the *independent PrismBinder repository*, not from a newly created Graphitix fixture.
- No native GraphPad Prism process was executed for these analyses.

Independent documentation:

- GraphPad official PZFX XML schema FAQ: https://www.graphpad.com/support/faq/prism-xml-style-sheet-and-schema-that-define-the-pzfx-format/
- PrismBinder graph format: https://github.com/honeymaro/prismbinder/blob/master/docs/charts.md
- PrismBinder data format: https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md
- PrismBinder independent PCFF measurements: https://github.com/honeymaro/prismbinder/blob/master/docs/measurements.md

## Scope of this package

This is a research tool, not a production patch. Do not use its inferred semantic mappings to rewrite arbitrary user Prism files without source-retaining transactions, native authority tests, and a proof that all supported user edits survive native reopen. It intentionally preserves uncertainty rather than inventing values for unrecognized layouts.
