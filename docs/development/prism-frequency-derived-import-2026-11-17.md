# Native Prism frequency-derived graph integration — 17 November 2026

## Purpose and evidence

`histogram.prism` and `drug-response.prism` were inspected as native ZIP packages and through the production Graphitix import reader. Both use a primary editable table, a native analysis that generates a secondary read-only dataset, and a graph bound to that derived output. The native histogram source has 50 original observations; Prism's offline frequency-output oracle contains 9 bins. The drug-response project uses the already-supported `LOG10(X)` transform, not a histogram.

## What this change does

- `js/shared/prismAnalyses.js`: a **strict, UUID-bound** `FREQUENCY_DISTRIBUTION` plan accepts the proven single-column, single-dataset, automatic-bin, count-bar profile only; any unknown binning, replication, output or graph shape remains unsupported. Native saved bin-count values are not used as active calculations.
- `js/shared/tableImport.js`: creates a derived Histogram graph view of the original source and a separate explicit source-table-only view. It does **not** re-bin Prism's saved frequency table.
- `js/main.js` and `js/main/prismDocuments.js`: recognize Histogram as an import target and apply the validated frequency recipe to the bound Histogram owner.
- `js/components/hist.js`: owner-local import operation configures the existing frequency computation and schedules a normal Histogram draw.

## Verified

1. Production-reader integration test: `node scripts/test-prism-native-frequency-lineage.cjs <histogram.prism> <drug-response.prism>` — PASS. This checks graph/table/analysis/result dataset UUID lineage, original source-only view, rejection of the unsupported source graph, and no regression of existing computed X-transform import. Changing Prism saved results cannot change the plan.
2. Chromium actual Histogram renderer: `python scripts/test-prism-native-frequency-render-browser.py <histogram.prism>` — PASS. All 50 raw values produce 9 bins matching Prism's saved numeric reference **as an offline oracle**, and Histogram bars render. This proves a **bounded E2/E3 numerical case**, not global visual parity.
3. `scripts/test-computed-hist-browser.py` validates ordinary Graphitix Histogram edits, read-only computed view and `.graph` reopen independently of a native Prism source binding.

## Not certified and mandatory follow-up

**The full native two-tab import (source + derived Histogram) has not yet been certified through persistent Prism-byte storage, cross-tab edits, full linked recalc and fresh-page `.graph` reopen.** The isolated initial harness used an insecure origin and its cryptographic source-retention API was unavailable. A local HTTP-origin E4 test is required before declaring native end-to-end compatibility. Do not bypass the source-integrity validation to make this test pass.

Native variants involving manually configured bins, multiple datasets, relative/cumulative frequencies, dot stacks, styling or different source formats must remain explicit gaps until supported with independent fixtures.

## Architectural boundary

The general contract is **editable source → typed analysis recipe → Graphitix-computed read-only view → independent graph owner**. Analysis results are never imported from Prism. Resolve graph type from validated graph+analysis UUID lineage, not a filename or source-table type alone. Do not create a Prism-specific statistical engine, duplicate owner cache or detached editable copy of computed results.

## Additional regression receipt — same-day handoff follow-up

The production `histogram.prism` test was extended to edit an original observation
through the real Chromium/AG Grid cell editor, wait for a **new computed-view
revision**, verify that the 50-observation frequency total is retained and bin
values change, and serialize/reapply the ordinary `.graph` archive. The
reopened Histogram keeps the edited raw observation and recalculated bins.

This demonstrates **bounded E2 + native-oracle bins + edit/recompute + local
`.graph` reopen** for the imported Histogram owner. It does **not** demonstrate
native-project source-byte retention, original-source-plus-derived multi-tab
import, two-owner isolation, or a Prism application E5 reopen. Browser
navigation to both local HTTP and routed HTTPS origins is administratively
blocked in this execution environment (`ERR_BLOCKED_BY_ADMINISTRATOR`), so a
secure-origin full native binding gate could not run; the source security
checks were not disabled. The remaining work is a genuine architecture-level
source/derived owner transaction, not a special-case Histogram workaround.

Reproduction:

```
node scripts/test-prism-native-frequency-lineage.cjs histogram.prism drug-response.prism
python scripts/test-prism-native-frequency-render-browser.py histogram.prism
```

The corpus-wide native routing script was also rerun on the 360-project
Atlas: **816 views, 648 E1 admitted, 168 E1 blocked, one project import failure**.
The admission totals are **unchanged**, but one graph UUID has a different
component/origin in the supplied historical CSV versus a fresh run: `portfolio-overlay-graphs-in-a-layout` UUID `0B1C26F2-057E-4043-8DAB-385633CCFDC6` now resolves Box/strip via PCFF instead of Line via connection inference. This discrepancy is **pre-existing evidence drift**, not caused by this test-only patch; E2 correctness remains **INVESTIGATE**. The rerun
receipts and baseline/current keyed comparison are in
`docs/development/prism-native-routing-evidence/handoff-followup/`.


## Native derived-graph styling follow-up — 17 November 2026

**Confirmed architectural root cause:** `tableImport` excluded the native result
plot (`chosenGraph=null`) when importing a source-bound frequency analysis. This
correctly prevented saved result values from becoming the input, but also
silently suppressed the result graph's **own** PCFF styling. The two distinct
relationships are now handled separately: `chosenGraph` remains the original
source association, while `presentationGraph` resolves the verified derived
native graph by UUID and decodes its binary properties. It never projects the
saved result-dataset observations or curve coordinates into the source.

The existing shared `resolvePrismAxisStyle`/`resolvePrismFontStyles` contracts
are now applied to the Histogram owner, using its normal durable session state.
These imports cover graph title, X/Y axis titles, axis color/width, major tick
length and intervals, supported number format, grid/frame visibility,
supported Y log mode, manual bounds where present, and tick/title typography.
The normal Cartesian layout solver and shared resizable graph frame satisfy the
native axis lengths, rather than introducing Prism-only coordinates. The
pending length target is owner-scoped and consumed after applying the resize.

**Verified original `histogram.prism`:** native title `Frequency distribution`,
X title `Bin Center`, Y title `Number of values`; X/Y target lengths
288/192 CSS px; axis width 1 Prism pt (=1.4376 imported CSS px); X/Y major
intervals 1/5 and tick lengths 8/8 px; 11 pt bold Arial X/Y ticks; 12 pt
bold axis titles; 14 pt bold graph title. Real Chromium confirms the final
rendered axis segments have lengths 288 and 192 CSS px, live source editing
recomputes bins, and `.graph` reopens with the exact tested graph styles and
axis lengths. A Node import regression confirms the native result plot UUID
belongs to the analysis result dataset; native series records are **not**
remapped to editable original source observations.

**Intentionally not claimed:** complete native-image E3 parity, native writer
roundtrip E5, native Prism-byte retention/full two-tab E4, arbitrary frequency
plot modes, native fill-pattern activation where the PCFF decoder reports
`activation=unverified`, manual/other binning strategies, asymmetric grids,
and any unsupported Prism option. Existing `drug-response.prism` `LOG10(X)`
lineage regression passes. A wider drug-response Chromium regression was
attempted but timed out; it is **not** a new pass. The 360-project E1 routing
scorecard has not been rerun for this patch. Installed Jest and the full
Playwright test runner were unavailable (`node_modules` absent); the targeted
Chromium driver is not a substitute for them.

### Files changed for this follow-up

Production: `js/shared/tableImport.js`, `js/main/prismDocuments.js`,
`js/components/hist.js`.
Regression: `scripts/test-prism-native-frequency-lineage.cjs`,
`scripts/test-prism-native-frequency-render-browser.py`.
Evidence and governance: this document, central register, roadmap, canonical
progress tracker; no new issue-ledger entry since the outstanding full E4 and
visual parity issues already appear in `issues.txt`.
