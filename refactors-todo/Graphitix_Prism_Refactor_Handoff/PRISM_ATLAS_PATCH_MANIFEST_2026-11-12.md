# Graphitix–Prism atlas: cumulative root-relative patch manifest

**Release:** 12 November 2026, native plot/source-lineage and safe-edit continuation. **Exact baseline:** user-uploaded `graphitix-prism-ambitious-roadmap-20261112-FULL(1).zip` (the pre-atlas Graphitix program), extracted at the directory containing `index.html`. The patch is **cumulative against that exact original**, including the preceding B0/B2 implementation and this continuation; it is not a delta against the assistant's last ZIP. Native graph binaries and all original user atlas projects/PNGs/PZFXs are **not** distributed.

## Modified existing files

- `CHANGELOG.md`
- `docs/development/prism-import-compatibility-progress.md`
- `issues.txt`
- `js/shared/prismBinary.js`
- `js/shared/prismSourceModel.js`
- `js/shared/prismWriter.js`
- `js/shared/tableImport.js`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/00_READ_FIRST.md`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/GRAPHITIX_PRISM_COMPATIBILITY_REFACTOR_ROADMAP_2026-11-07.md`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/roadmap/progress.md`

## New files

- `refactors-todo/Graphitix_Prism_Refactor_Handoff/PRISM_ATLAS_PATCH_MANIFEST_2026-11-12.md` (this document)
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/research/PRISM_ATLAS_B0_IMPLEMENTATION_EVIDENCE_2026-11-12.md` (historical first batch)
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/research/PRISM_ATLAS_B0_ORIGINAL_PROGRAM_2026-11-12.json`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/research/PRISM_ATLAS_B0_PROPERTY_MATRIX_2026-11-12.csv`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/research/PRISM_ATLAS_B0_PROPERTY_MATRIX_2026-11-12.json`
- `refactors-todo/Graphitix_Prism_Refactor_Handoff/research/PRISM_ATLAS_NATIVE_SOURCE_MODEL_2026-11-12.md` (authoritative current evidence)
- `scripts/audit-prism-atlas-b0.cjs`
- `scripts/test-prism-atlas-native-lineage.cjs`
- `scripts/test-prism-atlas-semantic-writeback.cjs`
- `scripts/test-prism-atlas-statistics-oracle.cjs`

## Apply the patch on Windows

Install Git for Windows, extract the **original user source ZIP** into a directory, and place the distributed `.patch` inside that Graphitix root. In PowerShell:

```powershell
Set-Location 'C:\path\to\Graphitix'
git apply --check -- .\Graphitix_Prism_Native_Model_20261112_CUMULATIVE.patch
if ($LASTEXITCODE -ne 0) { throw 'The cumulative patch does not match the original program.' }
git apply --binary -- .\Graphitix_Prism_Native_Model_20261112_CUMULATIVE.patch
if ($LASTEXITCODE -ne 0) { throw 'Patch application failed.' }
```

**Alternative:** use the provided **full program ZIP** instead of the cumulative patch. Do not stack this cumulative patch on top of the assistant's prior full ZIP or an already patched checkout. The `.patch` is root-relative (`a/path`, `b/path`), so `git apply` strips that prefix automatically.

## Exact external evidence checks

The independent atlas must be extracted outside Graphitix. In the Graphitix program root, these four commands have no `node_modules` requirement:

```powershell
$Atlas = 'C:\path\to\PRISM_REFERENCE_ATLAS'
node scripts/audit-prism-atlas-b0.cjs --input "$Atlas" --output '.\atlas-b0.json'
if ($LASTEXITCODE -ne 0) { throw 'B0 property audit failed.' }
node scripts/test-prism-atlas-native-lineage.cjs "$Atlas"
if ($LASTEXITCODE -ne 0) { throw 'Native plot and lineage test failed.' }
node scripts/test-prism-atlas-semantic-writeback.cjs "$Atlas"
if ($LASTEXITCODE -ne 0) { throw 'Safe candidate writeback test failed.' }
node scripts/test-prism-atlas-statistics-oracle.cjs "$Atlas"
if ($LASTEXITCODE -ne 0) { throw 'Independent statistics oracle failed.' }
```

**Evidence gates:** 15 existing dependency-free Node suites plus the three atlas suites passed. Standard installed Jest/Playwright/Electron and actual Prism application Save As/reopen have **not** passed or been certified in this isolated ZIP environment. A live Chromium experiment stalled at importing rather than producing a graph, so no E2/E3/E4 owner/render/reopen claim is made. Original Prism results are used as an oracle by a standalone test only, never by the application.
