# SG04 Line/Scatter XY owner-state integration — 11 November 2026

## Scope, source and authority

Baseline: `graphitix-SG04-shadow-projection-20261111-FULL.zip` (1,448 original entries). This is the first **real** SG04 integration of a shared native-derived axis-settings projection. The existing `tableImport.resolvePrismAxisStyle()` remains the authoritative decoder; `prismGraphSemantics` / the SG04 shadow comparator remain separate, read-only evidence. The new common function is a **pure owner-state transform**, not a new parser, renderer, mutable scene state, session store or native writer.

## Production changes

- `Shared.prismSemanticProjection.projectXYAxisSettings()` accepts `line` or `scatter`, a complete *owning* axis-settings object, native-decoded axis style, and existing shared normalizers. It deep-copies the axis state, including nested broken-axis definitions, and sets common Prism axis modes, ranges, tick starts/intervals, tick lengths, formats, stroke/color and frame geometry. It keeps remembered automatic bounds as *hints*. Only Scatter stores manual min/max in its axis state; Line continues to store manual bounds in its existing tab-scoped runtime controls. The existing owner lifecycle and payload/session capture remain authoritative.
- `Shared.prismSemanticProjection.readXYAxisOwner()` independently reads the actual Line or Scatter owner axis state **after application**. Per-field readback reports `applied` only when it agrees with the decoded native setting; missing or corrupted owner fields report `ambiguous` with an explicit mismatch reason. E2 receipts do not assert E3 rendering or E5 write certification.
- Both `line.js` and `scatter.js` now use the shared axis projection/readback. The deleted Scatter-only axis projector and receipt helper had no remaining consumers (the Scatter test hook delegates to the new shared function). Component-specific UI controls, active/inactive owner semantics, plots, fonts, statistics, source selection and session persistence remain in their existing owners.
- Native edit permissions and the `prismWriter`/`prismCodec` path are unchanged. No original native observations or saved Prism statistical results are copied into semantic state.

## Regression evidence and confidence

1. `scripts/test-prism-xy-owner-projection.cjs`: seven real-decoder and negative-case contracts, including manual versus automatic range mode, logarithmic base conversions, deep-copy isolation, owner mismatch denial, and unsupported family fail-closed behavior.
2. `e2e/prism/prism.xy-owner-projection.spec.js`: registered browser scenario for independent Line/Scatter same-component owners; imports two different checked-in Prism fixtures, verifies owner state and SVG axis, tab switches, saves a `.graph` workspace and reopens it. **The repository Playwright command was not executed here (no installed Node Playwright dependencies); the specification must be executed in the supported Windows environment.**
3. A live offline-adapted **system Chromium** smoke test using real application CSS/JS and original import/UI paths separately imported `axis-C-manual-alt.prism` (manual Y 1–21) and `axis-A-auto.prism` (automatic Y 0–20) into simultaneous Scatter tabs, observed separate owning states and SVG elements, and verified actual `.graph` archive save/reopen retained each tab's distinct owner state. A Line source fixture also exercised the real owner/import/SVG path. This is **narrow E2–E4 runtime evidence**, not the full Playwright suite, Electron performance/recovery or general E5 Prism-native saveback.
4. Existing dependency-free native binary, import, semantic provenance/shadow and writer safety contracts must continue to pass. `npm run test:prism:xy-owner` is the dedicated unit/test entry point.

## Unresolved and next work

- SG04 is not complete. The common projection presently covers **XY axis state only**. Grid/frame visibility (Line runtime controls vs Scatter configuration), per-plot style, legend, typography, secondary-axis behavior, and full SVG semantics still need exact owner/renderer contracts; do not claim broad E3 parity.
- Modern multi-source native plot identities may include occurrences beyond a single editable dataset view. Keep these explicitly out-of-scope until SG07; never bind by label or array order.
- Run the new Playwright scenario under the normal installed-dependency runner, including the full Jest regressions and an Electron `.graph` recovery test. Extend native evidence only for differences that remain after the common owner mapping; do not reopen the previously resolved B/C flags experiment.
- Independently advance SG03 compressed-Zval logical provenance and SG08 exact native analysis-parameter execution. Never import cached Prism statistical results.
