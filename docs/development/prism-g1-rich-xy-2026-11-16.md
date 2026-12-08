# G1 rich XY and PNAS — original-project evidence, 16 November 2026

## Scope and decision

Starting from `graphitix-prism-g1-four-owner-publication-20261116-full-program.zip`, continue G1 with the **original** `Prism-compatibility-atlas-20261113.zip`, without new statistical method converters or a second renderer. The source-bound real-project benchmark is `docs/development/prism-g0-evidence/g0-project-scorecard-20261116.{json,csv}`. This is **not** a full Prism compatibility certificate.

## Confirmed source→display defect and minimal shared correction

In `user-example-prism-file-rich/baseline.prism` the transformed graph UUID `999221ED-A41B-4FAC-9DD3-E4B7D8D9920E` has native X number-format code **2** and a **linear** axis whose stored coordinate values are already `log10(X)`. Its original Prism render labels the coordinate -8 as **10⁻⁸**, not “-8”. The raw graph UUID `40F5908D-0D04-42F5-A257-3C00BCB526D5` uses ordinary decimal labels. Graphitix's binary reader previously dropped native code 2, so the derived graph displayed -10…-3 even though the points and nonlinear fits were correct.

The correction is restricted to shared boundaries: `js/shared/prismBinary.js` recognizes code 2 for linear-axis *number formatting*; `js/shared/chartStyle.js` implements `power10` in the ordinary axis tick formatter; and `js/shared/axisControls.js` exposes the same number format as an ordinary user-facing axis option. No X values are exponentiated again, the axis scale remains linear, and regression calculations receive exactly the same transformed observations. A real imported graph now displays **10⁻¹⁰…10⁻³**, matching the native labels. Other native graph codes retain their former interpretation.

## Evidence and explicit limits

- The genuine rich project passes `scripts/test-prism-rich-xy-power-ticks.cjs` against both original graph UUIDs. Native binary decoding, unchanged original-source axis settings, two graph-family projections, shared notation formatting and noninteger fallback are tested.
- `scripts/test-prism-atlas-derived-xy-browser.py` executed against the **same rich original project** in Chromium: both original and computed Scatter graphs publish real point marks; two original-source 4PL models are computed (not loaded from Prism); source X and Y edits trigger derived data recomputation and changed fit; a second Scatter graph retains its own owner; `.graph` reopen restores labels, original/derived data, fitted curves, report inputs and read-only computed primary. The test compares 4PL parameters/SSE with authentic Prism reference **only as an offline oracle**.
- `user-figure-pnas/baseline.prism` imports and publishes **four** distinct Scatter owners, with original source bindings and 27 point marks each. This is **E2 only**: it does *not* validate annotations, geometry, source-edit/reopen (E4) or native writeback.
- The original `user-e-distances-copie` forward-activation four-owner test still passes after this change. `node scripts/test-prism-xy-owner-projection.cjs` and the 13-job numerical certification batch pass, with the historical nonexact Dunnett T3 result transparently retained. Full installed-dependency Jest/Playwright, Electron and genuine Prism saveback were not run.
- The original PNAS screenshot contains multiline annotations/reference decoration that Graphitix currently loses or misplaces. Browser captures show the point plots but do not establish annotation/legend and physical-geometry equivalence. This is a **shared native graph decoration/text-layout model gap** already recorded in `issues.txt`; a component-local SVG positioning patch would be architectural slop. Use the existing semantic graph contract to map original annotation identity, line breaks, anchor coordinates and plot/frame geometry before changing production rendering.

## Updated project-level scorecard

| Gate | PASS | FAIL | NOT_TESTED |
|---|---:|---:|---:|
| E1 structural | 45 | 1 | 0 |
| E2 browser owner + graph | **12** | 0 | 34 |
| E3 complete independent numerical **and** visual native parity | 0 | 0 | 46 |
| E4 source edit/recompute/isolation/`.graph` reopen | **3** | 0 | 43 |
| E5 native Prism open/edit/save/reopen | 0 | 0 | 46 |

Changes versus the preceding scorecard: rich original and derived graph E2, derived graph E4, four PNAS owners E2. Source-only rich graph E4 remains NOT_TESTED, as do all PNAS E4 values. No visual native parity E3 or native-writeback E5 promotion.

**Evidence authenticity:** `g0-runtime-receipts.json` fingerprints the exact original project bytes, native graph UUID, test script bytes and output log bytes. A mismatch, stale test or duplicate fails the existing atlas auditor rather than being accepted.

## Next bounded work order

1. **G1/G3:** implement the missing shared PNAS annotation/decoration/geometry projection only after extracting concrete native annotation records and writing a red cross-family semantic test. Compare against the original PNAS PNG; validate independently bound owners and `.graph` after source edits. The open issue already covers this shared architectural requirement.
2. **G0/G3:** resolve `portfolio-grid-lines` graph-only/analysis-only import with an explicit opaque/source-unavailable representation, without manufacturing observations or reusing Prism's stored statistical outputs.
3. Keep the rich-number-format, 4-owner and statistics regressions green. Do not resume individual statistical-option micro-batches without a named original-project failure.

## Reproduction commands

Run from the extracted Graphitix root, with `<atlas>` pointing to the original atlas root:

```text
node scripts/test-prism-rich-xy-power-ticks.cjs <atlas>/seeds/user-example-prism-file-rich/baseline.prism
python scripts/test-prism-atlas-derived-xy-browser.py <atlas>/seeds/user-example-prism-file-rich/baseline.prism
python scripts/test-prism-g1-pnas-owners-browser.py <atlas>/seeds/user-figure-pnas/baseline.prism
python scripts/test-prism-g0-multigraph-browser.py <atlas>/seeds/user-e-distances-copie/baseline.prism --order forward
node scripts/audit-prism-compatibility-atlas.cjs --g0 <atlas> --browser-receipt docs/development/prism-g0-evidence/g0-runtime-receipts.json --output docs/development/prism-g0-evidence/g0-project-scorecard-20261116.json
node scripts/certify-prism-stat-import-batch.cjs --atlas <atlas> --lane numerical
```

The derived XY browser test accepts a **direct path to the original Prism file** as well as its historical atlas-folder argument. The acceptance receipt ran with the original `user-example-prism-file-rich/baseline.prism` bytes, no symlink or rewritten native fixture.
