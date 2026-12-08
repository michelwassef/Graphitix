# SG02 — Source-evidenced native graph relationships (11 November 2026)

**Status: SG02 core native relationship pass implemented and tested; SG02 remains PARTIAL.** No owner projection (E2), visual verification (E3), graph session recovery (E4), or native Prism write certification (E5) is claimed. The SG01 serializer, source index, and writer remain unique authorities. This implementation is not intended to increase native write permissions.

## What was proved and how

The PCFF tree already captures native record containment. SG02 extends that *existing* extractor to retain two kinds of **direct** drawing-child links without duplicating PCFF decoding:

- `0x8020` drawing → nested `0x8028` plot object (144-byte profile): retain exact `recordOffset`, native plot ID and native source dataset ID. Join the **native plot ID**, not drawing order, against an unambiguous existing `prismSourceModel` input occurrence. Reject a missing/duplicated ID or contradiction with decoded plot-style index. Drawings are never identified by legend text or dataset names.
- `0x8020` drawing → `0x802B/0x902B` text parent → native text content: `extractTexts()` now exposes the direct drawing parent offset. The existing `0x0013/0x0017` references identify title/axis-label roles. New E1 edges `titles-graph`/`titles-axis` require this actual ownership; text values are NOT copied into the semantic view.
- `0x8020` kind-12 text drawing → direct 2-byte `0x002F` target → unique plot ID: E1 `labels-plot` edges. The 6-byte `0x002F` radial profile is not interpreted or truncated to a fake 2-byte target; its text stays unclassified with an explicit diagnostic.
- `0x8020` expanded mirror-matched kind-10 frame → independently cross-checked decoded X/Y axis lengths: E1 `defines-plot-frame`. The frame tolerance is the existing binary reader's 2 CSS-pixel axis-length cross-check, not a new asserted native coordinate unit. Native geometry remains integers with unknown coordinate space and units. No Pie axes are invented.

Semantic drawing roles are assigned only when there is a **single noncontradictory claim**. Contradictory drawing roles publish neither semantic role nor role-specific edges; every original native drawing remains available for inspection. Plot occurrences and external dataset references retain their source-index identity. The view remains deterministic, deeply frozen, source-hash scoped, JSON-safe, and read-only.

## Measured corpus results (not a compatibility percentage)

| Independent measurement | Observed |
|---|---:|
| Original projects | 183 |
| Physical PCFF graph sections | 250 |
| Distinct PCFF binary hashes | 201 |
| Declared active modern source-joined graph views | 187 |
| Unique cross-checked graph frames | 187 |
| Drawing → plot occurrence edges | 599 |
| Drawing → graph title edges | 187 |
| Drawing → axis title edges | 522 |
| Native 2-byte legend reference → plot edges | 244 |
| Native text drawings left unclassified | 21 |

All nine family labels with active modern views are individually enumerated in `SG02_NATIVE_RELATION_ATLAS_2026-11-11.json` (one family label `unknown` has no joined active views). These counts measure *graph evidence extracted*, not independent Prism-authored test coverage or user-visible import accuracy. PZFX source joining is pending even where physical PCFF graph grammar is readable.

## Falsification/regression evidence

- A standalone SG02 Node contract tests Box, Line/XY, Pie and Strip native fixtures, exact embedded `0x8028` IDs, direct text ancestry and `0x002F` references, plot reordering, same-dataset multiple plot occurrences, duplicate/unresolvable native IDs, conflicting style mappings, contradictory text/plot roles, mirror mismatches, unsupported 6-byte radial references, read-only/immutable state, and intentionally corrupted semantic edges.
- Existing SG01 and binary-parser contract tests must remain green. The bundled corpus scanner and independent PCFF verifier remain separate from the source-index join.
- Source observations, raw `0x00DB` payloads, stored Prism statistical outputs and ZIP handles never appear in semantic views. Source edits, statistical engines, rendering, native writing and runtime tab state remain untouched.

## Remaining SG02 / SG03 work (do not prematurely close)

1. Establish primary/secondary axis drawing and actual visible-grid ownership using **explicit native axis-segment references**, not coordinates alone. Current axis labels already have text ownership; axis lines/decoration do not yet have certified draw-to-axis links.
2. Reconstruct the 6-byte radial `0x002F` link semantics from controlled Prism-authoritative evidence. Until then, labels in that profile are text drawings, not plot-linked legend entries.
3. Distinguish arbitrary text/annotation, legend geometry and custom ticks using direct parent/reference evidence; unknown native text remains unclassified.
4. Promote source anchors for plot/text/axis style *fields* (SG03); this SG02 change establishes object relationships, not unit decoding, field authority or E2 component projection.
5. Build C17 E2/E3/E4 receipts only when SG04 migrates a common projection path. The `.graph` tab recovery and native Prism writer are unchanged here.

## Reproduce

```powershell
npm run test:prism:semantics
npm run test:prism:semantic-relations
npm run audit:prism:semantics
npm run audit:prism:semantic-relations
node scripts/test-prism-binary-contract.cjs
```

For legacy/modern structural invariants, continue using `refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit/prism_semantics_verify_v3.py` on the fixture directory. Native Prism E5 requires independent Windows Prism Save As/reopening and was not performed in this SG02 implementation.
