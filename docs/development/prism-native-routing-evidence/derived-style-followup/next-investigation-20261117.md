# Derived graph next-step diagnostic — 2026-11-17

## Independent source/graph presentation guard

Command: `node scripts/test-prism-derived-presentation-contract.cjs histogram.prism drug-response.prism`.

**PASS** — `histogram.prism`: original source/analysis UUID relationship to the derived graph retained; native graph title, tick/axis geometry, typography and plot record decoded from the frequency result graph, without binding native saved result counts as source series. Native pattern activation remains `unverified`.

**PASS** — `drug-response.prism`: native presentation has four plotted records; only two verified source observation identities, shapes and colors are projected to the computed primary. No fitted Prism coordinates/statistics are imported.

## Real Chromium

**PASS:** `python scripts/test-prism-native-frequency-render-browser.py histogram.prism` — Histogram 50 source observations / nine recomputed bins, live source edit and bounded archive reopen.

**FAIL:** `python scripts/test-prism-atlas-derived-xy-browser.py drug-response.prism` — after source-owner activation, original Raw AG Grid has 100 editable rows and SVG exists but contains no marks or text. The test aborts at `Canonical source graph did not publish original observations`; remaining assertions are not run. The previous handoff's report of a broad browser timeout was therefore insufficiently specific. Fail is independently reproduced and is **not** a verified production fix.

No Node dependency folder in the distributed source ZIP; full Jest and Playwright runner have **not** been executed. Only the listed targeted scripts were run.

## Fix classification

- **FIX / architectural investigation:** original editable source-owner render activation following derived-owner switch. Shared owner lifecycle and render-cache readiness must be audited across components before production changes.
- **INVESTIGATE:** broad visual parity and source edit / calculation / archive reopening for drug-response and other transformed-data projects.
- **DOCUMENT ONLY:** Prism native histogram fill pattern activation remains unverified; do not activate arbitrary hatch patterns.

No production code changes are justified by the present limited evidence. The next implementation must resolve the original-source activation and prove it in Chromium, then certify two-owner edits and reopened styling; it must not add another Prism renderer or statistic.
