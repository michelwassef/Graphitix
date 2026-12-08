# Native E1 and bounded Histogram lifecycle verification — 2026-11-17

- `native-graph-type-routing.csv` and `native-graph-type-routing-summary.json`: executed production importer on all 360 canonical Atlas projects.
- `before-after-graph-type-matrix.csv`: keyed 816-view **historical evidence versus current code** comparison, not an implementation before/after comparison.
- `before-after-summary.json`: aggregate counts, known pre-existing CSV drift, and explicit untested layers.

The supplied historical baseline CSV differs on the overlay layout graph UUID `0B1C26F2-057E-4043-8DAB-385633CCFDC6` (Line/line/series-connections versus fresh Box/strip/pcff-record). This difference cannot be attributed to this batch: no graph routing code was changed. The candidate Box/strip interpretation still needs E2 native visual validation. Both historical and fresh summaries classify 648 graph UUID views as E1 admitted and 168 blocked, with one project-level import failure.

Independent bounded tests actually executed:

```
node scripts/test-prism-native-frequency-lineage.cjs <histogram.prism> <drug-response.prism>
python scripts/test-prism-native-frequency-render-browser.py <histogram.prism>
```

Both pass. The latter now additionally exercises real Chromium source-row editing, recomputation and a local `.graph` reopen. This is **not** full native project byte retention or external Prism E5 certification. Full Jest was unavailable because `node_modules` was not distributed.
