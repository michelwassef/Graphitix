# Context-aware Prism Grouped graph presentation — design reassessment and implementation

Date: 20 November 2026. Source: the **newly uploaded** `graphitix-current.zip`; the ten corresponding genuine GraphPad Prism files uploaded with the request are preserved under `__tests__/fixtures/prism-binary/v10/grouped-layout/`. This implementation does not assume earlier assistant ZIPs or patches.

## Engineering decision

The original idea was directionally correct but a wholesale binary parser rewrite was **not** justified. The existing `prismBinary` PCFF record reader, graph object schema validation, native dataset/plot identity mapping, and `prismSourceModel` lineage already provide the needed foundations. Replacing them risks introducing second, competing native authorities. The correct refactor is **one context-aware presentation resolver** at the existing `extractColumnGraphPresentation` boundary, plus normal canonical projection/hydration in `tableImport` and Box. No graph-specific Prism renderer or unsupported Graphitix graph type was added.

Three separate, *observed* native authorities are reconciled:

1. `0x0013`, 48-byte graph-property record, little-endian 16-bit values at offsets +14, +38, +40, +42: arrangement and orientation signature **in grouped context**, not a globally meaningful graph type.
2. `0x009C` validated source-backed style/body records, family codes at +67 and +297: native mark family (bar, strip, box/violin). The existing `seriesRecords` validates schema and associates each record with a plot/source identity, excluding native auxiliary/references.
3. `0x8028` source-backed plot records (144 bytes), including +10 mode, +110 presentation selector and **16-bit** +58 drawing flags (orientation high bit); the previous single-byte draw field alone was insufficient for flipped variants.

The `0x80D6` radial record additionally disqualifies pie/donut presentations from being interpreted as grouped bars. Source-table format is verified by the existing importer before a Grouped presentation becomes editable. `0x8028+24` category position is geometrical and **not** used as a two-series or category-location identifier. Counts are limited only by the existing true source association, never by an arbitrary `modes.length === 2` shortcut.

## Differential evidence from ten independently Prism-authored fixtures

| Filename | Native `0x0013` signature | Validated Graphitix graph type | Group layout | Flipped | Point mode |
| --- | --- | --- | --- | --- | --- |
| interleaved-bars.prism | `1,1,1,1` | bar | interleaved | no | none |
| separated-bars.prism | `1,1,1,3` | bar | separated | no | none |
| stacked-bars.prism | `1,1,1,2` | bar | stacked | no | none |
| interleaved-bars-flipped.prism | `2,2,2,6` | bar | interleaved | yes | none |
| separated-bars-flipped.prism | `2,2,2,8` | bar | separated | yes | none |
| stacked-bars-flipped.prism | `2,2,2,7` | bar | stacked | yes | none |
| interleaved-scatter.prism | `1,1,1,1` | strip | interleaved | no | existing strip behavior |
| separated-scatter.prism | `1,1,1,3` | strip | separated | no | existing strip behavior |
| interleaved-scatter+bars.prism | `1,1,1,1` | bar | interleaved | no | overlay |
| separated-scatter+bars.prism | `1,1,1,3` | bar | separated | no | overlay |

A header signature alone is **insufficient**: the two different `1,1,1,1` families and radial graphs illustrate the ambiguity. Mixed point/bar uses strip body records with distinct plotted bar-summary mode; it must not become `strip` simply because style body is strip. Unknown combinations do not fall back to fabricated interleaved graphs.

## Canonical editable state and tab isolation

Native `columnGroupLayout` is exposed as metadata, propagated via `tableImport` canonical graph settings and emitted in every per-graph `prismImportViews` entry. Active Box owner hydration assigns `graphType`, `groupLayout`, `flipAxes` and existing `pointMode` to the same ordinary controls and per-owner state used by graphs created from scratch; inactive Box owners are written to their own owner context and payload patch. These are import-system updates rather than fake user changes. Native original bytes, UUID and provenance remain separate for saveback.

`tableImport.prismNativeGraphPresentationIssue` explicitly classifies a native Grouped graph whose presentation cannot be verified as **unsupported**. The raw source table remains independently inspectable. No Prism-computed statistics are imported.

## Regression and limits

- `npm run test:prism:grouped-presentation`: **passed**. `scripts/test-prism-grouped-presentation-model.cjs` checks ten original archives through both native decoding and the real table importer; source column cardinality, table format, per-graph view, orientation/point overlay, and three-series earlier individual-values control. Five deliberate native mutations each fail closed in the production import inspection. `scripts/test-prism-grouped-scatter-bars.cjs` passes its independent grouped-bar/strip checks.
- `scripts/test-prism-binary-contract.cjs`: 34 checks passed. Also passed: `test-prism-import-integration.cjs`, `test-prism-box-parameter-recovery.cjs`, `test-prism-physical-column-mapping.cjs`, `test-prism-regression-1715.cjs`, `test-prism-semantic-graph.cjs`, `test-prism-semantic-relations.cjs`, `test-prism-xy-owner-projection.cjs`, `test-prism-semantic-projection.cjs`, `test-prism-import-canonical-boundary.cjs`.
- Corpus comparison against 187 older native graphs across 142 archives: zero previously recognized graph-family or orientation regressions; 16 previously recognized grouped cases gain only an explicit `interleaved` layout value, the rest are unchanged.
- `e2e/workspace/prism.grouped-presentation-owner.spec.js` adds a real-browser specification for native import, standard component controls and `.graph` reopen, but **was not executed**: environment blocks Chromium navigation and the Node dependencies are not available. Do not count this as E4 certification.
- The available controlled files include two plotted series each. There is an existing separate three-series **individual-value** control, but **not** a three-plus-series separated/stacked-bar fixture. Removing the arbitrary count limit is architecturally correct; arbitrary-series Prism E5 parity still needs genuine external verification.
- Native Prism **writeback** of changed grouped arrangements is NOT implemented or certified. `issues.txt` GTX-003 tracks value-level native field encoding; until independent inverse mapping and Prism desktop E5, native layout edits must be rejected rather than guessed. Prism-only graph types/options remain out of scope by design.

## Future work

For broader categorical graph families, extend the same shared resolver using controlled one-parameter-at-a-time fixtures, not new parser branches keyed to labels, arbitrary category locations or hardcoded series counts. The next work package should exercise mixed 3+ datasets, orientation, plotting-subtype inverse codecs, source-plot UUID ownership, two-tab import/undo, and exact `.graph` fresh-page restoration in a real browser. Preserve this boundary and source attribution as the authoritative entry point.
