# Prism exchange: audit and native validation

> **Release transport policy (30 November 2026):** validated native candidates are exported as separate Prism copies. Original-file writes, baseline promotion and write-recovery reconciliation are not available in the release transport. Preserve complete editable work in `.graph`. The native inverse/proof rules and historical encoding evidence below remain applicable to candidate generation, not permission to overwrite the imported file.

Initial audit: 2026-10-31. Native renderer: GraphPad Prism, Windows.
Current-state review: 2026-12-04. See the [current read/write feature matrix](./prism-graph-type-and-feature-gap-register.md#current-readwrite-feature-matrix-4-december-2026) and the December 4 contract below. Dated receipts describe their own tested artifacts and do not imply a fresh native application or browser run.

## December 4 bidirectional encoding and analysis transactions

The compatibility strategy is to generalize *encoding contracts*, not to add a
separate writer per graph family. Read and write are partial inverses on an
explicit native profile and owner. A native edit consists of authoritative
fields, required mirrors, activation state and a bounded dependency closure.
Preserve untouched latent settings, unknown bytes and other owners. A decoded
appearance or a registered route is not permission to write an arbitrary value.

| Encoding family | Established rule / shared implementation | Limits |
| --- | --- | --- |
| Typed scalars | Located field records, fixed-width endian-aware primitives and conflict-checked staging; semantic readback and replay | Validate lengths, representation and record role, never absolute offsets alone |
| Units and enum codes | Shared calibrated axis/plot stroke conversion; whole native width codes/float values and explicitly verified fractional symbol presets | Fractional codes are piecewise, not an extrapolation of the integer formula |
| Bit flags and mirrors | Masked activation bits, preserve unrelated bits; plot/axis mirror fields resolved by owner and style profile | Conflicting mirrors can reflect different authority or an inactive cache |
| Structured graph objects | Shared source/plot/object IDs, scoped field contracts; graph-level authority of existing identity line; explicit two-segment axes | Recognition alone is not a constructive encoder; no arbitrary object insertion |
| Rich text and paint | Typed run/property tree, native font IDs and style channels; source-preserving selective edits | Native alias/precedence and unverified profile gates remain |
| Native analysis recipe | Typed JSON leaf inverse with existing schema and exact analysis/graph/source IDs; ordinary settings, not result substitution | Requires a validated parameter profile and ordinary owner projection |
| Native result cache | Explicit pair: replace the analysis's parameters.json or a qualified owned source CSV and remove only its owned results.json, with downstream impact check | Only native cache policies empirically proven for the recipe; no generic deletion or materialized-table rewrite |

The initial structural census covered 1,181 parsed classic graphs from
related Atlas variants and the controlled corpus. Axis summaries referenced
the nine segment IDs in 1,181/1,181; raw bounds and first-segment bounds
sometimes differed on segmented/custom axes. Plot style comparisons found
3,791/3,791 matching symbol-shape mirrors and several color exceptions
depending on style ownership. These are structural observations, not
independent application certifications. Whole-point width predictions
transferred across line/error/body/axis roles; half-point symbol width
disproved a universal linear numerical equation and required an explicit
piecewise preset.

**Graph writeback witnesses.** The December 4 bidirectional-contract batches
validated 17/17 production graph binaries against previously native-opened,
saved and reopened references (six segmented-axis and eleven identity-line
cases), followed by seven further byte-exact admitted operations across
segmented X geometry, inherited stroke and Y intervals/internal endpoints.
All 11 extension probes reopened pixel-identically, but four negative
operations were not admitted: X regular-tick edits were visually ineffective
(one normalized on resave), and Y origin changes were visually ineffective.
A native PONE resave also normalized an unrelated secondary interval; the
codec candidate itself preserves unrelated bytes. The earlier mounted
approved 1-2-0 XY identity copy passed native Save As/reopen pixel equality.
These binary successes did not themselves admit the container profiles.
The later December 4 container transfer batch below qualifies graph edits
in 1-3-0 and 1-4-1; independent graph/table/summary admission gates still apply. Evidence receipts are recorded in the coordination
log and external private test directories.

**Container transfer (later December 4 batch).** The existing graph writer
now admits format versions 1-3-0 and 1-4-1 in addition to 1-2-0 and 1-5-1.
This was initially a graph-only qualification. The subsequent raw-data
transfer below adds six specific table/container pairs. The analysis
transaction remains limited to its existing 1-2-0 ROC recipe. Unknown versions still fail closed.

The automated transfer probe used actual imported source bindings and
ordinary production preflight with a minimal graph projection. It selected
four distinct authentic source projects per new container version, rejecting
duplicate graph UUIDs. Eight Box-owner graphs passed paired title and 3 pt
axis-width edits (16 field modifications), exact untouched archive member
preservation, native visible changes, native value readback and pixel-identical
Save As/reopening. Re-running the unmodified production preflight with the
new admission registry reproduced all eight tested candidates byte-for-byte.
Native Prism 10 converted the files to 1-2-0 on Save As. Two 1-3-0 projects
also normalized analysis caches; untouched native Save As controls reproduced
the same changes, with analysis result JSON equal between edited and control
resaves in all eight cases. Source SHA-256 values were unchanged. Private
evidence: `Documents/prism-profile-transfer-20261204-102251` (prepare.cjs,
production.cjs, native scripts, prediction and integration reports).
Targeted Jest 273 passed, one private-fixture skip; scoped ESLint passed.
No new component code, codec layer, mounted-browser witness or release-wide
certification was introduced in this batch.

The private corpus contains 79 graphs in 26 format-1-3-0 projects and
256 graphs in 24 format-1-4-1 projects; these are potential beneficiaries,
not certified writable counts. Existing owner and native field locators
continue to reject unrepresentable or unresolved edits. In particular,
some imported views lack a complete source binding, others fail the graph
identity or field gate, and entered-summary and derived-source restrictions
remain. The container admission is not a blanket claim of native style or
data support across all graph families.

**Raw source-data transfer (later December 4 batch).** Reused the existing
source-cell inverse, dependency analysis, graph ownership and archive
writer. No new encoder or component-specific implementation. Two native
witnesses per pair qualify these additional storage profiles:

| Container | Additional raw table write profiles |
| --- | --- |
| 1-3-0 | Column y_single; Grouped y_replicates |
| 1-4-1 | Column y_single; Grouped y_single; Grouped y_replicates; XY y_single |

The 12 graph/table owners come from eight distinct source projects. Actual
imported bindings and projected matrices were used for automated existing-cell
numeric edits with unchanged source row/column roles. Each candidate
reimported to the requested matrix, with one physical CSV cell changed,
and only owned data members modified. Native Prism opened, saved and
reopened every candidate; comparing native Save As to an unedited Save As
control retained the exact intended observation delta and no other observation
changes. All 12 reopened images were pixel-identical to their candidate
images; seven had a detectable visual difference from their original.
All analysis results JSON matched the native controls. One 1-3-0 source
had regenerated unrelated table UUIDs in native Save As; the full multiset
of other CSV contents and all matching persistent tables were equal, not
an assertion of unchanged native table identity. All original file hashes
remained unchanged. Production replay reproduced all 12 candidate archives
byte-for-byte.

The previous 1-2-0/1-5-1 table profiles are unchanged. Untested storage
pairs, entered-summary writes in the two additional container versions,
and unqualified source-data changes invalidating analyses remain blocked (see later dependent-data transfer). Dependency
regression now runs across all four containers (affected subset, unaffected
subset and whole-table analysis cases). 340 targeted Jest tests passed,
one private-fixture skip; scoped ESLint passed. Evidence:
`Documents/prism-data-transfer-20261204-103128` (prepare.cjs, native scripts,
candidate/control copies, integration report). Existing-cell native witnesses
do not establish native parity for all row-extent/title edits; existing
per-operation representability checks still apply. No mounted-browser
or frozen-release certification in this batch.

**Analysis transaction.** For a uniquely bound existing ROC recipe, the
writer can invert the ordinary confidence fraction and Clopper-Pearson/Wilson
method into existing JSON leaves, with normal AUC interval and unchanged
observations. It verifies source fingerprint, graph hash, analysis UUID,
input table/datasets, imported parameter baseline, profile and dependency
impact. It rejects ambiguous independent owners, unsupported options and
unproved downstream dependencies. For each admitted analysis the archive transaction authorizes exactly
one parameter replacement plus its matching cache invalidation; all other
local ZIP records and archive members retain their bytes. Readback verifies
the edited native semantics and absence of the targeted stale result. The
ordinary graph/table writers cannot delete members outside the explicitly paired cache transaction described below.

Two independent ROC owners in the same genuine 1-2-0 project passed actual
production preflight and native Prism 10 opening, recalculation, Save As and
reopening at 99% Wilson. Their resulting JSON values and native rendered
images matched independently patched and native-recalculated references;
all other analyses were unchanged. Original SHA-256 remained unchanged.
The reference patches were constructed independently in Python, not manually
authored through the native GUI. The typed correlation method/CI codec is
bounded to the verified all-vs-all heatmap recipe; it is not yet mounted
owner write support. General modern data edits feeding an analysis remain
blocked.

**Legend typography and dependent-data transfer (subsequent December 4 batch).**
The ordinary Legend font scope now uses the existing text-run writer for
uniform font size, weight, italic, opaque RGB fill and explicitly resolved
text font family. Each native entry must resolve through its drawing and
plot identities, be a single active text run in the verified generated-label
record profile, and agree on the baseline field. Preserve labels, plot
association, generated-label flags and unrelated style fields. Inherited
font IDs and symbol-only fonts remain gated for family changes; mixed entries,
placement/frame changes, transparent text, and unverified legacy/Pie owners
are not certified by this transfer. Seven real production candidates
(three Box/Grouped, one Line, one Scatter and two Survival) applied 30
field edits; two explicitly changed the family to Times New Roman. Native
Save As/reopening produced identical images and verified typography readback.
Other archive members were retained, apart from the target graph and any
required font directory update. Private receipts and reproduction script:
`Documents/prism-legend-transfer-20261204-104540`.

Modern dependent-data writeback has a separate, bounded 1-2-0 policy.
Only existing finite numeric cells in complete raw single-replicate source
tables qualify, with one affected, calculated, all-data analysis and no
unproved downstream or independent projected owners. The native recipe
and schema must match the verified profile: ordinary Column ANOVA with
GLM settings and Dunnett control-versus-all; Column or XY descriptive
statistics with the tested mean/CI/sum/range/median options; or Column
ROC with 95% Clopper-Pearson. Parameter changes combined with source edits,
row/schema/exclusion/label changes, missing caches and other recipes remain
blocked. Only the exact owned results.json may be removed, paired with a
changed source CSV; no general archive-member deletion or result substitution.
Prism regenerates its own results. Six actual production candidates passed
immediate-open and post-Save As result JSON and 11 result-view CSV comparisons
against independent RecalcAll controls, plus exact reopened native images.
Four additional trials (one delayed ANOVA, two Column Statistics, one
Correlation) did not regenerate complete results immediately and are
not admitted. Native result-view table IDs can regenerate; comparisons
resolve the declared result views, not regenerated table UUIDs. Private
receipts: `Documents/prism-dependent-data-20261204-104953`.

Numeric edits now preserve literal dataset titles when their ordinary
display projection is unchanged (including native trailing spaces); the
importer and inverse use the same normalized display-text rule. Owned
dataset metadata may still be serialized even when its semantic contents
are unchanged: existing dependency tracking identifies touched datasets
through those patches. This is a separate no-op byte preservation follow-up,
not an excuse to drop dependency ownership information. The archive
replacement guard accepts genuine cross-realm Uint8Array views without
accepting missing bytes or general deletion.

Targeted seven-suite run and corrected two-suite rerun cover 644 distinct
passing tests and one skipped private fixture; scoped ESLint passed.
No fresh mounted-browser or final combined frozen certification was performed.

**Owner publication finding.** Automatic ROC result publication previously
called the ordinary user-mutation API, advancing userRevision during import
and causing the correct baseline guard to decline. The shared session now
has a separate computed-result publication contract with captured tab
object, component, user revision, linked dataset identity/revision and
explicit result-only field paths. It preserves dirty user controls, updates
payload/cache signatures and advances document revision for persistence.
ROC automatically publishes only result fields; explicit Calculate Statistics
remains user intent. Box deferred worker and Scatter computed-result
publication use the same boundary, keeping their own context/generation
checks. Ordinary setting changes continue through the existing mutation API.
A Graphitix-only scientific p-value display preference is classified as a
local difference, not as the native analysis output p-value style.

**Mounted ROC completion.** The owner-publication correction removes the
baseline-capture blocker. Modern 1-2-0 ROC copies now admit the verified
single-source-pair recipe and ordinary confidence level / interval method
edits. Actual UI export after workspace reopening, sibling-owner isolation,
exact non-target member preservation, and native cache invalidation passed.
The downloaded archive is byte-identical to the independently preflighted
and native-tested candidate (SHA-256
`dde77b6ed465f70d848972193071e94deefa84c39d6f80153e5cfb60d86b4836`).
Prism 10 recalculated it, saved and reopened it; native result JSON and
978 x 958 render were identical to the native-recalculated reference;
other native analyses and the original source remained unchanged. Four
Chromium cases passed, including three ordinary ROC regression cases.
Broad targeted Jest: 323 passed, three private-fixture skips and one
obsolete source-contract assertion; corrected focused rerun: 47/47.
Scoped ESLint passed. External private evidence:
`Documents/prism-mounted-roc-20261204-095932-624008` and
`test-results/prism-publication-download`. This is not a full release
certification or a new numerical-inference parity claim.

**Next owner boundary (correlation).** The authentic five-column correlation
project is correctly discovered as Heatmap through its analysis-result
dataset UUID association. The native result graph has distinct result
dataset UUIDs from the original observations. Code inspection shows that
the correlation discovery path supplies presentation/provenance separately
from the chosen-graph source binding: the latter derives graph ID, binary
bytes and graph dataset IDs from the ordinary association before the
correlation result graph ID is substituted. Consolidate derived graph
association into the common owner contract, retaining both observation
and presentation identities. Then generalize analysis-owner admission
by validated recipe, with independent native method/CI and result graph
recalculation witnesses. Inspection-only results deliberately omit the
source binding, so a missing binding in that mode alone is not proof of
a mounted defect. Correlation export remains unadmitted.

**Graph appearance inverse rules and native closure (4 December).**
The shared graph codecs now admit uniform ordinary XY error-bar width on
verified Line/Scatter mean-uncertainty plots, using plot identity and all
three width representations (8028 +122, 009C +153/+269). Existing line/error
width writes now require semantic readback and matching native code/float
mirrors. Five independent native binary probes rendered visibly changed
widths and reopened pixel-identically; three complete source-bound XY archive
exports reproduce the respective probe graph bytes. Two further graphs
remain blocked at linked-transformation owner admission, not width encoding.

For existing coherent dashed reference marks, the first width is a uint16,
not uint32 (the following bytes are RGB); the second width and dash length
must agree. Width presets, color and alpha use the shared native style
rules; typed grid alpha 16 denotes the opaque default only for the verified
coherent dashed profile, whereas actual translucent alpha is stored in the
typed leaf. Elapsed-time axis code 5 preserves the native MAX_VALUE mark
coordinate sentinel and layout coordinate. Hiding a line clears its active
width/dash state; inactive paint is not compared as visible appearance.
Shade paint writes both paired boundaries, both typed fill channels and the
layout RGB slots. Existing paired-span operations remain source-bound.

Primary tick-label color closes over the typed axis color, raw segment RGB
and identity-matched generated label text runs; the raw/typed mirror matched
192/192 axes in 96 classic graphs. Generated objects must be uniquely
resolved, single-run and consistent with axis color/default black. The
mitotic-index native black-font oracle rendered pixel-identically with this
closure. Label text/position-only experiments did not update the generated
native drawing text, despite decoder success: those edits are now rejected
where that object is present. Axis stroke inheritance into additional marks
and its companion representations requires further owner/authority proof;
axis stroke, line-visibility and no-fill oracle variants with different
native geometry are not claimed pixel-identical to their respective oracles.
Other native patterns, structural creation/deletion, mixed/other font
channels, nonuniform widths and unqualified profiles remain gated.

Four production archives (three XY and a combined mitotic-index graph edit)
passed native Save As/reopen image equality, source hash preservation and
untouched archive-member checks; final production replay was byte-identical.
Evidence: private `Documents/prism-appearance-transfer-20261204-111326`.
Targeted four-suite run: 577 passed, one private skip; final affected writer
suite: 266/266 including two added private regressions, giving 579 distinct
passing tests across these runs. Scoped ESLint zero. Source-bound archive
preflight used actual import bindings, not a fresh mounted-browser export.
No full frozen release or complete graph parity certification.

**Mounted appearance stress regression and exact stroke authority (4 December).**
The previous isolated inverse probes did not establish ordinary UI write
compatibility. The original Mitotic Index mounted stress test failed on
axis and series widths, diamond symbols, and plot-owned shape routing.
Native controlled probes establish that the modern 144-byte plot and
313/317/321-byte style profile uses the positive float at 009C +261/+269
as exact connecting-line/error-bar width, even when the compact code
remains unchanged. The -3 sentinel selects the compact preset. Native
fractional widths differed visibly from integer widths and survived Save
As/reopen. The reader and inverse share this representation; fractional
writes no longer require a preset in the witnessed modern profile.
Axis 0023 records with mirrored code 8 and float 6 are valid default
strokes, not malformed axis groups. The default projects to the existing
ordinary 1px control; explicit fractional axis widths down to the bounded
0.25-point domain use the affine float, with the integer discriminator
rounded from the stored float (not the pre-rounding input). Other profiles
retain their existing limits. Independent axis-width admission no longer
depends on the whole numeric-axis layout. Minor-tick changes compose with
it. Native XY Line admits diamond with the existing shape writer. The
ordinary Line shape editor resolves native plot identity through the same
owner's dataset presentation rather than falling back to slot zero.
Unknown or ambiguous shape scopes cannot mutate a different series.

The global axis color has a native third representation: the two
identity-resolved axis drawing objects' PCFF_BorderStyle::bordercolor
leaves control the outer frame. They matched the line-color leaves on
176/176 recognized axis objects (88 graphs), including 20 objects with a
visible frame. Native border-only patch changed the frame to black with
no font/reference-line changes and survived reopening. The inverse now
writes and verifies both leaves and raw axis RGB; mismatched independent
frame colors remain unqualified. Tick RGB, segment RGB and typed text
probes did not resolve the frame, and are not used as workarounds.

Permanent private-fixture Chromium regression
`e2e/prism/prism.mitotic-appearance.spec.js` edits ordinary mounted
controls cumulatively: axis color/width, curve color/fractional width,
both symbol shapes/colors, uniform error width, fill transparency, shade
color/opacity, reference color and Y minor-tick visibility. The actual
Save dialog download reimports with the requested projected fields (native
8-bit alpha quantization allowed). Both plot identities retain their
requested shapes. Only the target graph binary changes; original and
unrelated ZIP member contents remain identical. Native Prism opened the
exact downloaded archive, saved, closed and reopened it; 1438 x 1241
images are pixel-identical and all four frame edges are black. Evidence:
private `Documents/mitotic-mounted-fix-20261204-114838/final-mounted.prism`,
`final-native.png`, `integration-report.json`, probes and mounted screenshots.
Nine width/shape native probes and one frame-border authority probe passed.
Final four-suite run 579 passed/one private skip, mounted Chromium 1/1,
scoped ESLint and diff check passed. The native source remains unchanged.
The new regression is subject to GTX-053 private fixture provisioning;
not a general frozen release certification. Arbitrary reference-line
widths/patterns, independently styled frames, other native layouts,
subminimum stroke values and remaining graph configuration families are
not certified. The existing marker/error-color coupling is not a new
independent error-color contract.

**Legend placement and viewport diagnostics (4 December).**
The ordinary Cartesian legend drag now has a shared native geometry inverse
for existing visible, uniquely plot-bound legend entries and a verified
unchanged Cartesian plot frame. The native expanded drawing coordinates
(00DB +162, signed 32-bit) are authoritative: compact-only translation
was visually ineffective, while expanded-only and paired translations
moved the legend and reopened identically. The writer translates all
existing entries rigidly, updating each compact signed 16-bit rectangle
and expanded mirror, using the existing typed field transaction. The
first legend origin and native plot frame are cross-checked through the
same geometry reader used during import. The save checkpoint adapter
projects the owner-bound ordinary legend position relative to its plot,
not screen zoom. Signed coordinate overflow and unresolved frame or
entry identities fail closed. Legend position is one atomic semantic
field, not five independently writable coordinates. No new rendering
path or component-specific native state was introduced.

Viewport mode and zoom were already local preferences in the dual-domain
proof; the dialog previously included them in the native blocker list.
It now distinguishes affected native fields from local-only settings.
The cumulative mounted Mitotic Index regression adds drag and actual-size
zoom to the previous 12 appearance operations, downloads and reimports
the edited copy, moves the legend again, exports a second copy, and
reimports with placement within 0.5 CSS px. Separate drag+zoom and both
combined exports opened, saved and reopened pixel-identically in native
Prism (1438 x 1241). Each export changed only its target graph binary.
Evidence: private `Documents/mitotic-legend-write-20261204-121135`
(three mounted exports, native PNGs, probes and integration-report.json).
Five targeted suites: 589 pass, one private skip; cumulative Chromium
1/1; scoped ESLint zero. The user's specifically named Copie file was
not located; the repeat-copy regression uses the original and the
browser-generated copy. Independent mixed/hidden legends, graph frame
resizing combined with a drag, rotated/translated plot frames, old
unqualified proof layouts, arbitrary movable text/drawing objects and
other unverified native legend profiles remain open. No frozen release
certification.

**Composed Cartesian geometry transaction (4 December, subsequent batch).**
This supersedes the earlier unchanged-frame-only legend placement limitation
for the verified combined resize profile. Native experiments show that axis
length controls the rendered size while Prism retains the old kind-10
drawing rectangle even after native Save As. Four Mitotic Index candidates
(axis-only resize, resize with relocated legend, each with and without the
paired frame-coordinate correction) reopened pixel-identically. The frame
correction did not change the native image, but restores the shared reader's
axis/frame cross-check.

The axis and legend inverses now compose at one graph geometry transaction
boundary. Source drawing identity, coordinate mirrors and legend baseline
are validated against the immutable source; the native-unit axis-length delta
advances the far edges of all three frame rectangles, preserving origin and
insets. Both compact signed and expanded signed fields are updated. The
staged frame and its decoded axis lengths are verified before the legend
translation can rebase to that frame. Duplicate/conflicting axis lengths,
inconsistent source geometry, unrepresentable signed coordinates and stale
legend baselines are rejected. Later appearance writers must preserve the
committed legend projection, and final archive candidate replay remains
byte-identical. No second native plotting engine or editable geometry model.

The existing component layout snapshot captures the rendered plot-relative
legend translation from a single committed SVG only when tab, component,
publication generation and Cartesian plot rectangle agree. It is derived
layout metadata, not another user preference; a capture does not reuse an old
measurement. The save planner uses this projection for combined geometry
edits (including implicit legend motion on resize), regardless of whether
drag or resize occurred first. Missing current rendered evidence blocks a
combined edit rather than silently dropping the legend move.

The cumulative Mitotic Index browser regression now checks resize to 440 px
then drag plus the earlier appearance edits; export and reimport; drag then
resize to 490 px; second export and reimport; and resize alone to 420 px with
the imported legend anchor retained. All three final downloaded archives
passed native Prism Save As/reopen with pixel-identical images (1632 x 1241,
1788 x 1240, 1569 x 1240 respectively), and each changes only the owned
graph binary. Original source SHA-256 unchanged. Independent source-bound
codec replay passed for the original and the earlier second copy. Evidence:
private `Documents/mitotic-geometry-20261204-123712/final` and
`integration-report.json`. Initial four targeted suites 579 pass/1 skip;
final affected writer and layout suites 287/287; mounted Chromium 1/1
(three exports), scoped ESLint and diff check pass. Initial browser drag
attempts hit a transient/empty target; final test uses the actual painted
legend label and waits for layout publication.

Do not infer full geometry parity from this result. A separate two-axis
XY probe with a relocated external legend passed binary semantic readback
and native open/save, but native image width changed on reopen (1738 to
1769 pixels); that combined profile is not certified. Independently sized
secondary Y records, unqualified/previously incoherent frame mirrors,
rotated/translated frames, hidden/mixed legends, arbitrary drawing/title
placement and other native geometry profiles remain open. The user's
specifically named Copie file was not available; the tests use the original
and successive copies. No frozen release or new .graph archive
certification was performed.

**Derived transform graph appearance admission (4 December, subsequent batch).**
The previous coordinator rejected every `derivedTransform` binding before
classifying changes. Remove that blanket gate, but require the same verified
native transformation plan as import, resolved against the target binary's
native plot occurrences and immutable archive dependency index. The shared
writer maps source observations to transformed result dataset UUIDs and
plot IDs using that plan, not title matching (which fails when fit curves
share observation names). Validate source sheet/table, analysis identity,
observed source datasets, omitted plot identities and graph binding.
The existing native field contracts and archive preservation checks remain
authoritative. Derived-owner data and analysis-parameter changes remain
blocked; ordinary source edits still require the dependency/cache transaction.
This is not new fit/curve-style support or permission to write computed
data as raw input.

Three mounted Chromium fixtures (drug-response, example-linked-data,
example-linked-data-standard) passed real axis recolor; dose-response also
passed a plot-bound marker recolor. Copy export changes exactly the owned
graph binary, preserves every other archive member, reimports the derived
read-only table with identical values and fit recipe, and rejects subsequent
canonical source edits that would invalidate dependent results. All three
actual downloads passed native Prism Save As/reopen with pixel-identical
images (1201 x 878 and two 1586 x 977). Original source hashes unchanged.
Evidence: private Documents/derived-prism-save-20261204-135022/verification.json
and test-results/derived-prism-appearance. Five focused Jest suites 318 pass,
3 skip; Chromium 3/3; scoped lint/diff checks passed. Other derived recipes,
summary graphs, non-XY families, fit-specific appearance fields and
successive native saves are not newly certified. Original-file replacement
remains disabled at the release transport boundary: the existing native
proof promotion helper is not a replacement transaction or durable recovery
coordinator. Do not restore an unsafe direct overwrite. The save dialog now
explicitly distinguishes separate-copy export and .graph persistence and
reports successful preflight without a misleading certification warning.

**Composed typography and axis appearance audit (4 December, subsequent batch).**
Title formatting uses a shared native text-layout locator validating the
actual 18-byte text owner, object identity, length mirror, layout and known
flag bits, rather than a mutually exclusive automatic/custom mode whitelist.
The edit changes only the relevant mode bits; unrelated flags survive both
fixed-width formatting and variable-length text edits. Eight observed flag
combinations are covered by bundled tests. Seven independently selected
native flag witnesses and the actual combined dose-response browser export
reopen pixel-identically in Prism. The mounted regression exercises axis
color, X minor ticks, Y tick color/italic, X title boldness and marker color
in one transaction; computed data, fit, sibling graph and all other archive
member contents remain unchanged. The final rerun produced identical member
contents to the native-validated copy.

Tick typography now resolves the active native segment fields independently
of complete axis/frame/range writability. For verified broken axes without
custom marks, uniform font settings apply to both active segments, not the
dormant third segment. Local font-size authority shares the mode payload
decoder but is independently qualified, including verified continuation and
alternate-label tails. Explicit-width alternate-label mode is admitted
without an automatic-width transition; the automatic variant remains
unqualified because its native probe changed stored bytes without visible
change. Sixteen production typography writes match independently generated
native probes byte-for-byte, and their native images reopen identically.
Mixed title run edits no longer require preserving inherited values in a
following run when the same native property is explicitly assigned in that
transaction; partial edits still require preservation proof. Combined
recoloring is order-independent. Write failures report the affected writer
stage, or the exact title paths when owner/layout qualification fails;
they do not authorize a partial export.

Reusable `scripts/audit-prism-combined-text-write.cjs` scans external modern
Prism corpora without modifying sources. Example PowerShell invocation:
`node scripts/audit-prism-combined-text-write.cjs REPORT_DIR CORPUS_DIR [MORE_CORPUS_DIRS...]`.
It deduplicates by classic graph binary plus document font directory, uses
registered baseline readers, composes title/rich-run/tick typography, tick
visibility, axis and tick colors and axis stroke width, tests each stage's
semantic readback and replay, and checks the final state retains preceding
stage values. Categorical minor-tick requests are omitted. Unavailable
baseline fields are reported, not counted as successful writes. Of 818
archives, 1,995 graph occurrences and 160 skipped entries, 929 unique
classic graph/font pairs yielded 890 successful attempted batches (including
259 with unavailable requested fields), 39 blocked, zero scan errors and
zero final cross-stage readback failures. 631 passed with no unavailable
fields in this bounded request set. The earlier comparable audit before
the field-local typography/inheritance changes passed 778/929. Remaining
blocks: 34 split-axis tick typography cases (32 custom-mark profiles and
2 unresolved split profiles), five automatic-width alternate-label profiles.
The audit is codec-level, not a full importer, saveback admission, mounted
UI or native application certification of every graph. Unavailable fields,
unexercised series/geometry/analysis properties and other native layouts
remain open. Evidence: private Documents/prism-write-matrix-20261204-141339
(including combined-text-write.json, native cases and PNGs).
Final targeted Jest 596 pass/4 skip; mounted derived appearance 3/3,
final dose-response rerun 1/1; scoped lint and diff check pass. No change
to original-file overwrite policy or frozen release certification.

**Remaining split-axis typography and audit applicability (4 December, follow-up).**
The same 929 classic graph/font identities were rerun: 924 applicable
batches passed, zero blocked, zero scan/cross-stage readback errors,
five explicitly not applicable (correlation Heatmap graphs identified
by the actual derived-graph discovery path). The previous 39 blocks
are accounted for: 32 split-axis custom-label profiles and two touching
split profiles now pass; the five Heatmaps have no Cartesian axis-width
owner and are not newly writable. Of 924 successful batches, 631 had no
unavailable requested fields and 293 had unavailable fields. Comparison
by original graph/file identity found no newly unavailable field.

The shared binary locator now resolves both active segment roles
independently of representable break geometry, masks independent spacing
and alternate-label flags, and reuses the importer's mark-to-text object
identity checks. Native typography updates the segment settings and
uniquely owned single-run custom text objects together, preserving
label text/identity and unrelated styles. Color updates both active
segment mirrors and linked text, including dormant owners. Unknown
or duplicate mark ownership and inconsistent baseline styles fail
closed. Fixed-coordinate geometry and numeric changes precede
variable-length text replacement in the same codec transaction;
touching endpoints do not gain unsupported break geometry.

Five codec-generated native archive probes changed only the selected
graph member, retained all requested fields on two native Save As cycles
and left original source hashes unchanged. Three typography probes
matched independent native interventions byte-for-byte before color
edits. Three of five production probes were pixel-identical on first
reopen; two unrotated custom-label profiles underwent native text-layout
normalization on first Save As. All five were pixel-identical after
the second save/reopen, with text identities and settings retained.
Do not claim first-reopen pixel identity for those two profiles or
guess replacement native geometry. The mounted PONE appearance edit
preserves the sibling owner, marks, break and fit, but the project's
existing entered-summary writeback gate rejects actual native export.
That project-level limitation remains independent of the graph codec.
No blanket UI/export or full release certification follows from this
corpus result. Unavailable fields and unexercised graph families remain
open, including Heatmap appearance writeback and touching break geometry.

**Admission and certification:** the complete current matrix is in the
[feature-gap register](./prism-graph-type-and-feature-gap-register.md#current-readwrite-feature-matrix-4-december-2026).
Native copy export remains separate-copy only. General analysis mapping,
native cache policies, source data invalidation, and structural creation
remain independent work. Full release-wide validation has not been run.

**Fixed mean summary role generalization (4 December, follow-up).**
One shared source-model contract now defines fixed Mean/SD/SEM physical
roles with or without N and the corresponding PZFX format. Both native
transports, import admission and binding validation consume that contract.
No graph-specific inverse, synthetic observations, or removal of the
unchanged-role, physical axis, graph proof and dependency requirements.
Native SD/SEM values remain in their entered units; sample size is an
integer role only where present. Existing graph projections must have a
representable uncertainty metric.

Three controlled numeric XY format variants (SD, SE, SEN) of the genuine
SDN fixture were tested through real linked Scatter/Line cell editing and
copy export in both transports. The legacy witnesses were generated by
Prism itself from the controlled modern fixtures, not the initial
hand-serialized XML (which Prism rejected). All six final browser copies
retain exact edited cells and both original graph binary sections;
native Save As preserves the format and data, and all six native graphs
are pixel-identical on reopening. Three focused Jest suites: 614 pass,
8 skip; scoped lint and diff check pass. Evidence:
private Documents/prism-summary-formats-20261204-153615, including
native-verification.json. The optional mounted cases use
GRAPHITIX_PRISM_FIXED_MEAN_FIXTURES with SD/SE/SEN files in both transports.
New-format native tests cover complete unlabelled numeric XY owners;
categorical owners share the contract but new-format categorical native
save/reopen is not independently certified here.

The PONE project contains 13 entered-summary source tables, all SDN.
Its projected summary graphs are computed/retention-only and ten
source-table-only views lack a graph proof. Source subset selection,
legacy flags and derived analysis dependencies also participate in its
existing project admission failure. Fixing additional statistic formats
does not remove this gate. A proper source-table-owned proof independent
of a graph, exact inverse mapping for graph subsets and transformations,
and verified dependent-result regeneration are required. No gate bypass.
CV has no ordinary summary model; asymmetric limits/offsets require a
nonidentity inverse. Those formats are not admitted by this contract.

## Current entered-summary exchange contract

- **Read:** Box (Column/Grouped), Scatter and Line accept supported entered mean/SD or mean/SEM sources, with or without N, in modern `.prism` and source-qualified legacy `.pzfx` profiles. Native formats are `y_sd`, `y_sd_n`, `y_se`, `y_se_n`; CV and generic entered-error encodings are not admitted by the current typed planner. Shared physical source mapping, typed role validation (`summaryData`), `prismGraphStyle` and ordinary owner presentation are reused. The graph planner requires corroborated native dataset/plot identities and supported mark, connection and uncertainty modes. Valid tables with no representable graph, or datasets omitted by all admitted views, can open as explicitly labelled **data only** owners. This is data access, not reproduction of the rejected graph. Other decoded interval/offset formats can be admitted as independent data-only owners for the supported transport encodings (`y_high_low` in PZFX or verified modern offset encoding, `y_plus_minus` in PZFX); their native graph/write compatibility is not established.
- **Ownership:** Admitted native SD/SEM projections use the existing linked dataset store and shared cell, history and source-axis transactions. Explicit XY observation rows and complete XY dataset blocks, plus categorical condition/dataset operations, are supported for admitted metadata profiles. Insertions select new datasets only in the origin owner; deletion must not empty a sibling. Graph settings, exclusions, analysis results and caches remain owner-local. Linked schema conversion, implicit growth, linked duplication and unsupported analysis/observation metadata profiles remain gated. Fixed-format native writing does not require opening these optional operations.
- **Retention:** `planPrismWorkspaceImport` and `publishNativeSummaryOwner` use the ordinary native `bindImportedTab` document/asset lifecycle. Uncertified typed bindings carry `retentionOnly: true` and no saveback proof. Admitted categorical Mean/SD/N bindings use the ordinary schema-7 native/local proof. Original bytes, native identities and retained graph settings survive `.graph` v6 archive round-trips. Explicit independent unlink relinquishes native edit authority for raw and summary owners. A retained binding is not evidence that native edits are writable.
- **Write:** Bounded fixed-format Mean/SD or Mean/SEM, with or without N, cell edits are implemented in both transports with unchanged physical axes, complete verified native dataset identities and a valid graph proof. Both use the shared fixed-role validator, canonical source inverse and existing raw graph codecs. `summaryWritebackBlockReason` still rejects documents containing unbound or uncertified entered tables/owners, including mixed projects where applicable. Modern `.prism` source-data edits that invalidate stored native results remain blocked except for the explicitly qualified December 4 dependent-data recipes above; dataset-level dependency checks use actual changed physical datasets. Analysis-parameter writeback is a separate, bounded exception for an owned JSON cache. PZFX contains no stored analysis results: preserve the original template and let Prism recalculate on open/view (GraphPad FAQ [643](https://www.graphpad.com/support/faq/when-i-open-a-prism-file-it-recalculates-all-the-curve-fits-which-can-be-slow-with-large-data-sets-how-can-i-stop-this/) and [913](https://www.graphpad.com/support/faq/prism-integrated-saves-prism-files-instruments/)). Existing-cell saveback is not authorization for native structural, schema or unsupported graph edits. Retention-only archives require original reimport to acquire write authority.
- **Remaining implementation:** Extend the existing shared writeback path to verified XY and other entered formats only after their source/graph/role contracts are proven. Legacy XY graphs with analysis-derived plot references remain data-only pending verified lineage. Do not duplicate raw writers, proof, codecs, dependency checks or owner state. Preserve hidden datasets and original native settings; retain fixed-format and unsupported-field gates. Native modern result regeneration, mixed-document coverage and additional graphical properties require certification.
- **Analysis:** The shared Box recipe eligibility/translation and `prismAnalyses.planXYOwnerImport` now support bounded Student/Welch, ordinary one-way ANOVA/post-test profiles, ordinary independent two-way interaction and within-row Sidak, independent OLS and concentration-scale 4PL profiles as applicable. Existing Graphitix engines recompute from raw observations or entered sufficient moments, never fabricated observations or imported native results. Summary 4PL supports log10 or actual nonnegative concentration including zero, and independent profile-likelihood parameter intervals with N; curve confidence bands are a separate option. Native derived fit/band styling and additional analysis profiles remain incomplete. See GTX-011; do not infer general analysis support from one validated recipe.
- **Evidence boundary:** Seven authentic modern projects admit their primary graphs and pass 136 independent numerical comparisons; seven native PZFX exports preserve entered data, five categorical graphs admit, and the two XY regression exports remain data-only. Seven mounted saveback tests pass (two modern and five PZFX), including repeat saves after .graph reopening. For all five categorical PZFX files the first native write changes only the requested SD cell. Native analysis-free reopen/resave and all four edited categorical analysis references pass; browser-generated analyzed candidates are byte-identical to native-tested inputs, and viewed native results match explicit RecalcAll. Focused writer/coordinator/archive tests pass 315/315. Earlier raw 4PL and controlled archive receipts remain bounded; full application suites, exhaustive same-component/cache equivalence, fresh-origin recovery and other native profiles are not certified. Private reference files remain external. See GTX-001/011/016/062/065/070 and the [persistence schema](./state-persistence-schema.md).

The following sections preserve established raw-data contracts and dated evidence; where earlier dated findings conflict with this update, use the current code and this contract.

The supported edits below have working inverse writers. Universal, lossless Prism interoperability is **not deployment-certified**: the structural and shared-model gaps in `issues.txt` remain open. A parser round trip alone does not establish native rendering or analysis recalculation.

**1 December reader follow-up:** Verified single-curve native OLS plots initialize the ordinary editable Scatter trend stroke from source-linked fit-plot identity (color, opacity and decoded thickness), not saved native fitted coordinates or results. Native 10th/90th percentile Box whiskers are decoded but rejected by the common modern/legacy admission contract until the ordinary percentile/outlier renderer exists. This reader work grants no additional native write authority. The current implementation and its verified boundaries are described below. The consolidated [Prism compatibility and feature-gap register](./prism-graph-type-and-feature-gap-register.md) is authoritative for the current graph/table import status, observed rendering mismatches and MAP versus FEATURE/DATA/VERIFY decisions; this document owns the detailed exchange/writeback contract. Open model and certification work is tracked in root `issues.txt`.

The modern archive importer now builds one document-scoped native identity index before graph association. It retains dataset multiplicity, ordered graph plot IDs and native ownership edges across raw tables, derived result tables, analyses and graph inputs. A graph that names datasets owned by multiple raw tables is retained as an explicit multi-source descriptor; it is not projected into a guessed single table. PZFX now shares source/graph projection and bounded typed summary admission, but transport-specific identity and inverse coverage still require evidence; this is not a complete cross-transport guarantee.

When repeated native plot objects share one dataset, the importer retains every decoded plot-level style record in the Prism source binding. Scatter and Line carry native plot IDs into imported point/series styling and use plot-keyed entries before their legacy title fallback. Box now carries imported plot IDs through cached traces and rendered marks, with plot-keyed point/body/summary styles before numeric column fallback. Editing scopes and rendered certification remain open; duplicate records are never silently overwritten in the retained native source.

Imported graph cells also retain an explicit source-cell descriptor. It separates native table and dataset identity, role, replicate/subcolumn, source row and physical column from the displayed value, and carries units/provenance plus `EXCLUDED`, `CENSORED`, `SECTION_TITLE` and other observed flags where the source exposes them. Missing, blank, excluded and censored values are not collapsed. Unknown units remain null. Admitted entered-summary values are editable in Graphitix; only the bounded fixed-format native profiles above are writable. Structural writes are profile-gated separately from local structural editing.

The former `Shared.prismNativeTableViewer` and separate data-copy UI were retired on 26 November. The common Welcome/component import coordinator publishes valid typed summary owners through the existing grid. Unsupported native tables/graphs remain in the inspection/limitations inventory; do not infer that a separate read-only viewer or an editable fallback exists for every unsupported table.

Prism-bound graph tabs also expose a small owner-scoped fidelity detail entry. It reports retained native table/graph identity and source datasets separately from native-only analysis results, unsupported recalculation, and field-gated saveback. It is a disclosure surface, not a compatibility claim or a substitute for native Prism reopen evidence.

The corpus audit also writes a separate `analysis-compatibility-matrix.json`/`.csv` receipt. It lists native parameter and result paths, the mapped Graphitix engine where one exists, native-result retention, and numerical-equivalence status. An imported native result without an independent comparison remains `native-results-only`.

The same index represents every observed modern native analysis as an opaque program, including its class, parameter schema/content, input UUIDs, stored result files, result views and materialized derived datasets. Dependency impact is recursive: a raw source or analysis-parameter edit marks stored results and dependent graphs potentially stale while retaining the original native values. Native `.prism` copy export is blocked for source-data edits that feed a stored analysis except for the explicitly qualified December 4 dependent-data recipes above; graph-only style edits remain eligible. PZFX deliberately omits analysis results, so fixed-cell edits retain analysis definitions and rely on native recalculation on opening/viewing. This is verified for the four categorical summary analysis references above; legacy analysis parameter import is a separate read concern.

The retained source descriptor is the durable owner of this complete native-analysis index. Per-graph bindings may carry compact summaries for component controls, but fidelity reporting resolves the source-owned index so graph-family filtering cannot hide unrelated native analyses after archive recovery.

Original-file save uses one explicit disposition registry. Certified fields produce `exact-native-save`; meaningful changes without a certified inverse produce `blocked-unsupported`; deliberate viewport/UI differences produce `no-native-change-with-local-differences` and remain only in `.graph`. Derived transient paths are omitted without being presented as native settings. Manual graph layout, title colors/alignment and label positions are meaningful and blocked until a native encoder is proven. A local-only native save does not promote the Prism baseline or clear the Graphitix dirty state.

The historical native fixture inventory for this audit contained 141 `.prism` archives and 187 graph sheets: 185 are `FENGraphSheet`, two have no class, and none contains a confirmed `MVGraph`; every graph sheet has `data.bin`. MVGraph/modern `GraphSheet` support therefore remains blocked until reproducible Prism-authored heatmap, dendrogram, PCA/MV-score and user-authored fixtures with A/B edits and native-resaved copies are supplied. Unknown sheets remain opaque and are never sent through the PCFF parser by name or extension.

Fonts and multi-panel layouts are separate contexts. The read-only inventory identifies `misc/used_fonts.bin` and `layouts/<UUID>/data.bin` by path, byte length, signature and hash; these members are retained opaquely and are not parsed as `PCFFGRA4`. Native layout editing remains blocked until two representative multi-panel A/B fixtures establish sheet references and transforms.

Native save preflight now builds one plain `NativeChangePlan` for both `.prism` and PZFX. It records source fingerprint, owner tab/revision, graph ownership, dispositions, dependency invalidation, patch operations and expected readback; the existing writer remains the only patch owner. Modern source identity indexes and decompressed members are reused by source fingerprint or ZIP lifetime, while each tab keeps its own editable projection.

`.graph` archives retain canonical payload/layout/UI state, owner-scoped render-cache provenance, Prism bindings, project notes and hash-verified original source bytes. Reopen therefore remains usable without native relinking; only overwriting the original Prism file is unavailable until the exact baseline is relinked. Cache reuse still requires matching source/payload/layout provenance and owner/component/schema checks.

Survival draws now clear the owner result model when the current summary contains no calculated tests. This prevents a previous same-component tab's statistical result from being captured into the reopened tab's payload; descriptive curve summaries remain available without falsely carrying inferential results.

Grouped Box shape, symbol and summary maps address table columns, independently of interleaved/separated rendering or missing conditions. Native series styles project to every source-group condition in `.prism` and `.pzfx`; original-file saves use the same inverse codec and reject differing condition overrides for one native series. The symbol toolbar supports whole-group edits. Imported legend visibility and symbol shapes/colors survive `.graph` reopen. Focused tests establish parser/writer round trips and Chromium rendering; the modern grouped distribution outputs below additionally have native Prism reopen evidence.

Grouped conversion validation, 2026-11-06: each native series spans the conditions and owns one shared style. Graphitix projects each series/condition pair to a column, with observations down the rows; `grouped.replicatesPerGroup` counts those condition columns. Replicated bar/individual presentation comes from the series records, independently of the graph header code. Single-observation grouped graphs use a separate native presentation. Both transports pass the same owned data and identities to the codec. Bar-to-individual conversion with median-only presentation was saved through the browser and confirmed by the user in native Prism for both formats, including the older PZFX profile without a property tree. The other graph remained unchanged. Median-only and no-summary import and native-series ordering have paired-fixture regression coverage. This does not certify other summary modes or arbitrary legacy style edits.

Grouped distribution import uses the same native body-family codes as Column import. Summary/replicate mode is a separate setting: mode zero can describe a Box, Violin or single-observation Bar and cannot establish the family. Violin's intermediate style fields retain Box codes; its body fields identify Violin. The grouped decoder validates body-family agreement across source series before applying summary and orientation checks. Paired grouped Box/Violin fixtures cover `.prism` and `.pzfx`.

## Grouped distribution save-back (2026-11-06)

The shared codec converts verified modern grouped replicated Bar/Individual presentations into Box/Violin in both containers. Native body and summary borders are coupled; a zero inherited Bar border can hide all Box summaries or later Violin conditions. The importer therefore seeds owner-scoped per-type distribution presets and the style model updates the coupled roles together. The writer validates and writes the effective styles rather than substituting an invisible/visible width behind the UI. Conditions retain source-series identity; dependent cached distribution arrays are not transplanted from another file.

Automatic violin KDE range expansion can introduce a zero reference line. This is generated decoration, not a user-added tick and not a native axis edit. Explicit line customizations remain annotations and remain blocked from native writing until an annotation encoder exists. Native automatic ranges and Graphitix KDE ranges need not produce identical tick limits.

Browser-produced Box/Violin outputs in both formats were opened, saved and reopened by Prism scripting. Target images were identical before/after native reopen and between containers; the sibling graph was identical to the source. Evidence: `artifacts/prism-grouped-distribution-probe/native-final/{manifest.json,render-checks.json}`. Small-sample native Box conventions remain the separate issue in `issues.txt`. Legacy 177-byte style profiles, flipped distributions, point overlays and arbitrary Violin density controls are outside this new conversion adapter. Reverse distribution-to-Bar/Individual conversions still require verified native transition recipes; this change does not claim a complete graph-type matrix.

## Container consistency correction: 2026-10-31

Both transports now feed the binary reader the native table/dataset directory, including analysis-output tables outside an archive's raw-data sheet list. Plot-object and dataset-dependency vectors are independent: dependencies may repeat, and generated reference lines have no source table. Resolve active plots by their own source IDs before projecting data or styles. Never zip the two vectors together or infer extra ROC curves from similarly named sibling tables. ROC's two outcome columns use one shared row adapter; outcome names align classes across referenced curves.

Text flag `0x4000` means automatic/inherited text, **not hidden**. Native automatic graph titles and default `XTitle`/`YTitle` text are retained. Empty text stays empty. Earlier corpus counts that classified this flag as hidden text cannot establish label fidelity and must be rerun; their original artifacts remain historical evidence only. Independent object visibility still needs the native visibility model tracked in `issues.txt`.

Use `npm run audit:prism:parity -- --input "C:\Users\Michel\Documents\testfiles" --project Alx1-C2-C26-comparison,ORC6-roc-analysis --output artifacts/prism-format-parity` for a read-only format-pair check. It starts a fresh local server, verifies checkout provenance and uses production import in headless Chromium. It waits for batch completion and owner readiness, compares imported data and shared styles by graph identity, checks rendered titles and physical axis lengths, requires consecutive identical screenshots, then saves/reopens a `.graph` workspace and compares every graph again. It does not launch Prism or overwrite sources. Native Prism screenshots remain necessary for independent appearance certification.

The ORC6 pair contains one genuine source difference: the raw ORC6 graph caches an automatic Y maximum of 10 in `.prism` and 9 in `.pzfx`. The runner records automatic-cache differences separately; manual bounds and other consumed fields must still agree. Numeric cells are compared as numbers so equivalent scientific/decimal serialization is accepted.

Verified paired scope: all three Alx1 graphs and all six ORC6 graphs import and survive workspace reopen in both formats (`artifacts/prism-format-parity-final/report.json`). A wider PNAS check passes per-format rendering/reopen but rejects full format parity: older PZFX axis thickness/grid/scale/notation records and some marker borders still need version-specific readers feeding the existing common model. Its raw-table X header is now kept separate from the formatted axis title. These are recorded as open work; successful modern-container checks do not certify the older profile. The refreshed read-only inventory contains 148 files/626 graphs and the previously known mislabeled `heatmap-tests.pzfx` input.

Validation includes 265 targeted Jest checks, the 24-case binary contract and import integration gate, ROC same-type isolation/persistence, and focused Chromium import/style/reopen cases. The older-profile failure is retained in `artifacts/prism-format-parity-pnas-legacy-profile/report.json`; it is not counted as passing parity. No native Prism application was launched for this correction.

## Historical source review: bounded dataset-presentation refactor (31 October 2026)

The 2026-10-31 code review traced decoded fields into component consumers and inspected matched native/imported images. Successful import, parser readback, stable screenshots and the earlier passing fixture suite do not establish identical native appearance.

| Audit finding | Current result | Remaining root work |
| --- | --- | --- |
| Source/table/graph identity | Native references and graph-view projection replace many name/order guesses. Legend labels now follow the legend graphic's plot reference. | 12 imported views remain unmatched, two title fallbacks are ambiguous, and 61 native images cannot be uniquely paired. Analysis ancestry and unsupported source table models remain open. |
| Titles, lengths and typography | Common title/axis lengths, whole-text bold/italic/size and mixed title runs import. Shared logarithmic range conversion fixes delayed-owner and tick-origin inconsistencies. | Font family/color/position, axis visibility/direction, secondary axes and legend typography/layout are not fully represented. |
| Dataset presentation | Raw table layout is distinct from the selected component. A shared owner-scoped record now carries source identity, role/family, connection, XY mode and independent visibility through import, Line/Scatter rendering and legends, Box point visibility, runtime/archive state and validated XY saveback. ROC analysis views now route through a dedicated row-wise score adapter while reusing the same graph identity/style path. | Column whiskers and unencoded presentation fields remain graph-model gaps. Entered-summary support has since been added for bounded profiles; see the current contract above. Survival and Pie keep family-specific semantics; PCA result graphs remain unsupported until result coordinates and lineage exist. |
| Box appearance | Standard boxes, points, borders and common symbols import; Box's omitted diamond mapping is corrected. | The matched `BCOR-levels.pzfx` images show native small-sample boxes rendered as full bodies in Graphitix. Its native signature is Box: routing it to Strip would conceal the missing rendering convention. Independent fill/outline alpha remains open. |
| Axis decorations and legend placement | Common ranges, lengths, ticks and frame/grid settings import. | The matched `average-density.pzfx` graph loses native `-3 kb / TSS / TES / 3 kb` ticks and dotted reference lines; its legend order/wrapping also differs. These need explicit tick/annotation/legend models, not inferred numeric replacements. |
| Supported style decoding | Known record schemas, literal RGB channels and source-indexed styles work; an unsupported dataset style now leaves independently decoded sibling styles intact. | System/palette colors, independent marker opacity channels, some legacy widths and object-scoped text/axis colors remain incomplete. Diamond import does not imply certified native diamond edits. |

The earlier 313-object typography result checked only the parent text's bold/italic state. The revised audit retains source run offsets and captures each rendered text node's computed style: 812 eligible objects match, 811 font sizes compare without mismatch, and all ten mixed-run objects compare without mismatch after recapturing the three affected projects. This still excludes unrepresented font/color/layout fields. The color-presence check is a review signal rather than per-dataset appearance certification; native images remain the independent reference.

Source review also found separate container parsing in the audit: it uses UTF-8 text plus Template regexes while production uses a balanced XML boundary and DOM traversal. UTF-16, namespaced and wrapped inputs need a shared transport contract. These limits and the concrete renderer gaps above are recorded in `issues.txt`; the overall exact-appearance goal is not complete.

Focused validation for the review corrections and this bounded refactor passed: the shared-contract, Line, Prism-import, Prism-writer, Scatter-style and Box-model suites pass, including source-identity resolution and Survival family retention. Existing owner/runtime integration coverage remains the lifecycle gate. The historical full browser result predates this source review; it is not a full post-review suite certification.

## Shared writer boundaries and historical raw-profile evidence

`js/shared/prismCapabilities.js` is the save boundary's field registry. It declares the recognized container profile, component scope, owner paths, source identity, units, baseline reader, encoder, representability policy and evidence level. `prismDocument` uses it to classify changed fields; the writer uses the same declarations for preflight, adapter dispatch and readback; the exchange audit prints the registry; generated native cases record the capability IDs they verify. Binary adapters still inspect the actual source records and reject layouts or values they cannot safely encode. The profile is gated by the container format and validated structure; Prism version/platform strings are retained as provenance, not treated as a sufficient capability test.

Import planning keeps source tables separate from graph views for `.prism` and PZFX. Each supported graph view imports into its own tab, including multiple views of one table. A uniquely mapped subset or reordering of source datasets is projected in graph order; the binding retains all source dataset IDs plus a source-cell map, so edits target the original rows and columns in either container while preserving hidden datasets. Ambiguous mappings fail closed. Supported PZFX edits use the same source ownership, graph codec, conflict checks and native readback path as `.prism`; mirrored, numeric-formatted and date-formatted advanced-X columns are writable, while genuinely non-affine transformed displays remain blocked until their inverse adapter exists. Focused coverage verifies compacted blank rows and unchanged sibling views sharing the edited source table. The refreshed collection audit is tracked separately below; native screenshots are paired by Prism sheet title and SVG text identity, never by parser or UI ordinal alone.

Numeric XY Scatter and Line imports retain each dataset's individual, mean, mean/SD, mean/SEM, mean/95% CI or mean/range display while preserving raw replicates. The grouped-mode control can save those display choices to Prism; mixed imported choices remain per dataset until the user chooses a common mode. The shared `Shared.datasetPresentation` record preserves native plot-object identity separately from source dataset ID, then resolves by source dataset ID before order, so reordered graph subsets and duplicate labels do not swap styles. Unknown values remain unknown rather than becoming hidden. Other summary modes, including median and geometric mean, remain unverified.

Survival, ROC and Pie use the same identity/lifecycle foundation but keep family adapters: Survival renders native step and censor semantics, ROC converts Prism's OneWay outcome columns into Graphitix's row-wise class/score model, and Pie preserves slice order/perimeter styling. XY connection, summary and error fields are never applied to those families. PCA result graphs remain an explicit boundary because their plotted coordinates and analysis lineage are not source-table datasets. ROC original-file/PZFX saveback is not certified; the bounded modern analysis transaction is described in the December 4 contract above.

Categorical XY replicate graphs can save Individual values ↔ Box changes for the verified Prism record layout. Type-specific styles are retained per tab. Other type conversions remain blocked. Imported Prism Box tabs use Prism's quartile calculation and categorical XY plots use minimum-to-maximum whiskers. Column whisker choices can differ by dataset, but Graphitix currently has one graph-wide rule; faithful Column conversion requires a shared per-dataset model. See `issues.txt` for remaining work.

| Area | Working path | Remaining boundary |
| --- | --- | --- |
| Container | Retain the imported ZIP or PZFX XML/template source; preserve untouched members, names, order, extras, comments and opaque bytes; verify hashes and candidate readback | Graph container profiles: `1-2-0`, `1-3-0`, `1-4-1`, `1-5-1`; source-data profiles include existing `1-2-0`/`1-5-1` and the six additional raw storage pairs specified above. These are locator gates, not blanket certification. Independent graph/table/summary and analysis restrictions remain |
| Import and source-preserving write | Column, grouped, XY single/replicate, individual-value, ROC, Pie and Survival mappings; `<Table>`, `<Table1024>` and `<HugeTable>` data; graph association and indexed dataset styles; PZFX graph templates where association is unique | Categorical XY presentations use reversible raw-replicate storage and row means. Other numeric XY replicate presentation modes, contingency tables, PCA-derived result graphs, ambiguous/multi-table graph associations and unsupported derived tables remain profile-dependent. Entered summary tables now have an editable typed data model and bounded graphical import; native writeback is still blocked. `.prism` and PZFX source edits use the same graph/table codec and retain untouched archive/XML members. PZFX edits are source-preserving, not arbitrary new-project generation. |
| Source ownership | Multiple imported tabs retain stable source/table/graph/dataset IDs; source bytes survive `.graph` export, reopen, append and recovery | Independent Graphitix owners of one native graph cannot both overwrite that graph; a merge/conflict policy is required |
| Titles | Graph/X/Y text and font size/boldness, including custom-text flags and length mirrors; Prism's automatic `XTitle`/`YTitle` placeholders remain retained source text but follow native hidden rendering | Verified single-run title/axis font family and opaque color writes were added subsequently (24–25 November native receipts). Arbitrary positioning/alignment, unverified font aliases, mixed runs and legend typography remain value/profile-gated. |
| Cartesian axes | Geometry, calibrated thickness, bounds, major intervals/start/length, tick fonts, notation, frame/grid, Box log base and XY log toggles | Independent visibility/direction, asymmetric grids, automatic-limit resets and unencoded state remain profile-gated. Later bounded native batches verify axis stroke colors and existing shaded-span edits; do not treat them as universal inverse coverage. Line/Scatter have a log10 toggle, without Box's independent log-base model |
| Box / Bar | Dataset fills/borders, marker fill/outline/size/shape, Strip summary line color/width and independent Bar error color/width; Bar borders and point outlines remain independent | Independent Box median/whisker styling has no separate control in the inspected Prism Box presentation. Other graph subtypes, whisker conventions and unencoded presentation settings remain outside certification |
| Line | Dataset line color/transparency/width; marker fill/outline color, outline width, size and shape; per-dataset connection/symbol/summary visibility; toolbar aliases and global defaults | Arbitrary marker widths, dash/error-band styles and unencoded graph/display modes need encoder/model work |
| Scatter | Dataset marker fill/outline color, outline width, transparency/size/shape; per-dataset replicate/summary and uncertainty visibility; global defaults resolved against explicit dataset overrides | Arbitrary marker widths, density/canvas/3D presentation and arbitrary overlay/point overrides are not fully interchangeable |
| Survival | Associated derived-curve colors/transparency/width, separate native symbol/censor colors, line-marker legends and probability-to-percentage axis conversion | Raw observations require an analysis/dependency adapter; they remain blocked |
| Pie | Existing slice fills, categories/values, native 12 o'clock start orientation and independent perimeter color/visibility/width | Added/removed categories need structural slice records. Custom native start angles are not decoded yet; Donut/stacked variants, slice dividers and legend geometry are not generally interchangeable |

| Raw data | Existing XY, replicate/grouped/column and Pie cells/titles; source row bounds and count updates | Adding/reordering datasets/replicates/categories and changing source table organization require structural writers. Native analysis recalculation is not established for arbitrary projects containing opaque linked analyses |
| Save transport | Shared original/native choice, owner checkpoints, baseline conflict checks, source leases, recovery journal, write/readback and captured-revision coverage for both containers; desktop writer failure tests | Browser/Electron physical relinking, platform crash/sharing cases and broader version certification remain release work. Browser APIs cannot guarantee compare-and-swap against external applications |

For Scatter, when Prism symbol colors are decoded, Auto preserves them by suppressing density coloring. Choosing Density explicitly still applies it. Importing CSV or other non-Prism data clears that preservation state and keeps the normal data-size-based Auto behavior. The state is saved with the workspace so reopening a Prism import keeps the same rendering. Some PZFX graphs still do not expose decodable series colors; see `issues.txt`.

Graphitix-only table/UI/cache/layout projections are retained in `.graph`, rather than copied into Prism. Unknown **source content** is preserved and does not block an unrelated supported edit. An unknown **user change** must remain a specific compatibility block. Native Graphitix statistics are not translated into Prism analysis definitions.

Prism stores marker fill and outline opacity separately. Box, Line and Scatter currently use one marker opacity, so sources with independently visible outline transparency need a shared per-dataset model before exact exchange can be claimed.

## Fixes from this audit

- PZFX XML extraction now finds the balanced outer document root, so a nested `GraphPadPrismFile` inside an XSL wrapper no longer truncates the document. Binary data carrying a `.pzfx` extension is rejected as a content-format mismatch.
- PZFX's compact 305-byte property-tree series records now decode the same indexed symbol fields as the 313-byte form. The large DNA-methylation PZFX sample's native black single-series markers now decode as black instead of falling through to Graphitix's default blue.
- PZFX `Table1024` nodes use the standard table parser. This restored the 312-column source table in `PDX-PCA.pzfx`; its Loadings, PC scores and Biplot graphs are derived PCA outputs, not source-table graph views, and remain unsupported pending a persisted analysis/result model.
- Corpus intake checks extension against content. The corpus file `heatmap-tests.pzfx` starts with `PCFFGRA4`, not XML, so the audit labels it as a content/extension mismatch rather than silently accepting an empty PZFX project.
- PZFX graph identity no longer depends on complete series styles, plot modes, connections or Pie-slice styles. Dataset references can select a subset of table columns; styles follow the referenced source IDs and preserve their graph positions. A uniquely named fallback remains available when native source references cannot be resolved, while references known to belong elsewhere are excluded.
- Line's real symbol picker writes both `markerFill` and `fill`. The save classifier and codec now recognize both as the same native symbol field, including legacy stroke aliases.
- Line and Scatter store transparency as fractions; Survival stores opacity. The importer and save codec now use those actual renderer conventions. Previously both importers converted translucent marks to percentages, making them fully transparent when drawn. Retained native fixtures now verify both session values and rendered opacity.
- Global Line/Scatter style defaults expand into source-identified datasets through renderer override precedence. Removing a dataset override correctly falls back to its global value. Renamed datasets keep their identities.
- Line/Scatter persisted `logX` / `logY` and `axis.notationX` / `notationY` now reach the shared axis codec. Import applies decoded log/notation settings to the owning component, including inactive payload patches.
- Composed numeric/style/text edits are validated in each codec's input coordinates. Several replacements can resize independently even when their total length change is zero. Untouched byte spans remain checked at each stage.
- Empty style-map transitions no longer block their supported child edits. Point stroke/border aliases write Prism's outline settings and drawing colors. Outlined symbol codes preserve circle, square and both triangle directions; 1/4 pt, 1/2 pt and whole-point widths are encoded explicitly. Bar body and point borders use independent settings. Explicit Bar error color wins over the marker color.
- Strip summary color and width use the same dataset line records as Line graphs. A Prism-authored red median and a 3 pt line match the Graphitix-written graphs pixel for pixel.
- Native line/error/perimeter widths cannot silently round arbitrary fractions to different whole-point presets. Unsupported values block with an explanation; Auto half-point lines and the separately encoded fractional axis/Box widths retain their existing behavior.
- Four routing checks previously selected Scatter before a second Box table completed import. They now assert both imported owners and wait for the final owner before switching. This changes the wait, not the expected settled graph.
- Removed unreachable Line toolbar fallback branches and UI-proof normalization that ran after UI state had already been removed.

## Structural reader and paired-format regression

`prismBinary` produces one graph description for both transports. Record containment is indexed once. Axis summaries carry explicit segment and title references; graph settings reference the graph title. The plot/input vectors identify dataset positions, including unused slots. These links replace consecutive-ID and leading-text assumptions. PZFX graph references are resolved against a source table by dataset membership, so graph subsets are valid and retain source-column mapping. The same resolved locations feed inverse writers.

PZFX table-directory `0x000D` records use the validated variable layout `12 + 12*N` bytes, with `N > 0` and bounds derived from the record payload. The reader accepts the observed one-, two-, three- and synthetic four-entry profiles, retains repeated-entry bytes without assigning semantics, and fails closed on malformed lengths, zero counts, duplicate IDs or non-contiguous indices. The retained 40-fixture PZFX corpus now resolves all 61 graph sections to their native source table; this is E0 structural evidence, not native Prism write certification.

The legacy 177-byte series schema reads literal RGB colors from plot records without interpreting their reserved high byte as alpha. Modern RGBA/property-tree fields retain their own schema. Unknown palette entries and unrecognized layouts stay unsupported. PZFX graph inputs resolve through native table-directory dataset IDs to XML table IDs; displayed graph titles do not define identity. Separate Template elements may reuse IDs, so their source-table names disambiguate independent directories. Existing derived Survival fallback remains explicitly identified.

Graph style and binary summaries expose `coverage`, including field-level decode status, source style schema and decoded formatting runs. Importing rich text preserves the full words and projects bold, italic and size runs into the existing owner-scoped `fontStyles[role].inlineSegments` model. Uniform italics use the role fontStyle. The shared text renderer/editor, title measurement and archive mechanisms handle those spans; no separate Prism text renderer is introduced. Prism saves preserve untouched runs, and changes to mixed title text/formatting are blocked rather than writing stale character positions. Empty grid padding is not part of the graph-data comparison; interior rows, source values and column positions remain checked.

Reusable checks:

- `npx jest --runInBand __tests__/dom/tableImport.prism.test.js __tests__/unit/prismWriter.test.js __tests__/dom/chartStyle.legendViewport.test.js` checks the paired `prism-binary/v10/paired/figure-PNAS` fixtures, explicit expected fields, sparse slots, renumbered IDs with their references, reordered independent axis/text sections, invalid references, independent sheet/table names, mixed-text preservation and source-preserving axis writes.
- `npm run test:prism:corpus-pairing` checks unique sheet identity, duplicate-title SVG disambiguation, label-only fallback and fail-closed ambiguity without relying on graph ordinals.
- `npx playwright test e2e/workspace/prism.multi-dataset-import.spec.js --grep PNAS --project=chromium --workers=1` imports each format through the actual application, checks rendered titles/ticks/marker colors/legend direction and physical axis lengths, switches to a differently styled owner and back, then saves and reopens a `.graph` archive. Frame solving uses its existing 0.75 CSS-pixel tolerance; parser checks retain the exact stored units. Artifacts are written to `artifacts/prism-pnas-diagnosis/browser-{prism,pzfx}`.
- `npm run test:prism:binary`, `npm run audit:prism` and `npm run audit:prism:native` cover the retained reader/import corpus and selected inverse/native paths. Passing parser round trips alone is insufficient evidence of display fidelity.

The PNAS diagnostic native PZC exports both originals through Prism without UI automation, then saves disposable native copies. `artifacts/prism-pnas-diagnosis/native-1793354146819/comparison.json` contains independently native-resaved titles, dimensions and marker styles for all four graphs. These fields agree between containers. Native PNGs differ, so this comparison does not claim cross-format pixel equality. Browser screenshots were inspected against the native reference separately. Source files in Documents are never modified.

## Reusable native pipeline

Run `npm run audit:prism` for the complete retained `.prism` corpus. It imports every discoverable table, checks unchanged save eligibility, changes an observation through the production writer, then reimports the candidate. Results are in `artifacts/prism-audit/exchange-matrix.json`. Blocked and unsupported tables are reported separately from successful round trips.

Run `npm run audit:prism:native` on Windows with licensed Prism installed. Override its location using `PRISM_EXE`; `PRISM_TIMEOUT_MS` controls the completion deadline. Each run uses a fresh timestamped directory under `artifacts/prism-exchange-audit/`. This is a native diagnostic, not a portable CI lane or automatic retry.

The runner uses Prism's supported `.pzc` scripting interface; it requires no mouse, keyboard automation or desktop screenshots:

1. `generate-prism-saveback-candidates.cjs` constructs combined edits using production proofs, identity resolution, codecs and ZIP writing for Box, Bar, Line, Scatter, Survival, Pie, categorical XY and replicated numeric XY.
2. For the supported data cases, it also changes the first native observation. Prism independently imports that observation into a style-only copy, producing a reference plot. This is independent of Graphitix's table writer.
3. The generated script exports source, candidate and reference PNGs, performs native Save As, closes the project, reopens it and exports again. Inputs are never saved over. No existing user document is closed or process killed.
4. Native-saved fields and data are decoded and compared with the requested edits. Candidate/reference pixels must match exactly for data changes; candidate/reopened pixels must match exactly for every family. Where `visibleColorChecks` are specified, the expected composited colors must also occur in the plot area. The six Scatter display cases additionally compare the plot area of each style-only candidate against an independent Prism reference, excluding the intentionally changed title. These checks catch some settings that decode correctly but still draw the old presentation; they do not certify colors for marks hidden by the native display settings.
5. Review the exported candidate plots against the requested colors, symbols, widths, labels and ranges. Pixel stability and semantic readback complement that review; they do not prove an untested field works.

Artifacts include `manifest.json`, the executable PZC and Prism log, input/candidate/native-saved projects, PNGs and `native-report.json`. A missing completion marker, semantic mismatch or pixel mismatch fails the run. On timeout, inspect the log; the runner leaves application windows intact.

Run `npx playwright test e2e/workspace/prism.source-save-retention.spec.js --grep 'Prism (line|box) title( and symbol)? edits save through' --project=chromium --workers=1` for the live edit/save boundary. It commits a numeric cell with Enter in Box and Line, checks for uncaught browser errors, saves through the original-file action, then reimports and verifies the saved value. The Line case also changes symbol color/transparency through the real picker. The browser suite writes native-compatible manifests plus Graphitix screenshots under `artifacts/prism-exchange-audit/live-line/` and `live-xy-*/`. For Prism certification, copy the relevant `manifest.json` to a fresh output directory and run `node scripts/certify-prism-native.cjs --existing-manifest --output <fresh-folder>`. This checks Prism field/data readback and candidate/reopen pixel equality using generated copies. Use fresh output directories for independent runs; do not run multiple native batches concurrently.

For the Box type investigation, run `node scripts/probe-prism-box-type.cjs --output <fresh-folder>` followed by `node scripts/certify-prism-native.cjs --existing-manifest --output <fresh-folder>`. The first command copies only differences between paired Prism-authored fixtures into disposable projects. The second checks their table data, graph type, native Save As/reopen, and plot pixels against each paired reference. These fixture-specific experiments locate native records; they do not establish that a general type conversion preserves a user's styles or statistical choices. Run the live type-change tests in `e2e/workspace/prism.source-save-retention.spec.js` to generate browser-edited candidates and manifests. Certify those manifests in fresh output directories, then compare Graphitix box geometry separately.

Prism scripting references: [command-line launch](https://www.graphpad.com/guides/prism/latest/user-guide/command_line_switches.htm), [commands](https://www.graphpad.com/support/faq/list-of-all-script-commands-for-graphpad-prism/), [open/save](https://www.graphpad.com/guides/prism/latest/user-guide/opening_and_saving_prism_files.htm). Syntax was exercised against the installed Prism build; the online guide describes the latest version.

## Evidence and limits

- Corpus: 109 projects, 150 table cases; 126 data round trips passed, 8 Survival data edits were blocked, 5 cases were profile/binding-blocked, and 11 were unassociated/unsupported. No parser/writer errors or mismatched round trips occurred. These counts include deliberately incomplete fixtures and the broader mixed-type demo project.
- Native batch: 16 cases, 72 requested graph fields and 15 numeric edits. All survived native Save As and reopen; every reopened image was pixel-identical to its candidate, and all 15 data images matched the independent native-import reference.
- Native mixed Scatter fixtures verify individual values, mean, SD, SEM, 95% CI and range by dataset. The first four use Prism-authored control edits; CI and range use controlled binary probes rendered and resaved in Prism. The browser renders the decoded choices and retains them across tab switches and `.graph` reopen. A browser-edited mixed SD/SEM source survives two successive original-file saves; its final raw table and presentation also survive native Prism Save As/reopen: `artifacts/prism-scatter-presentation/native-twice/`.
- Box type investigation: `artifacts/prism-box-type-native-20261030/` contains four Prism fixture-specific XY and Column conversions; both directions matched their Prism-authored plot references, preserved their raw data, and survived native Save As/reopen. This does not validate live Graphitix styles or quartiles. Separate probes in `artifacts/prism-type-change/native-probe/` show a zero body border also removes its median and whiskers; setting the separate line-width field did not restore them. Browser states and screenshots in `artifacts/prism-type-change/strip-to-box/` and `box-to-strip/` expose the type-dependent fallback and shared summary styles. The production writer now supports the verified XY replicate conversions. Live saves in both directions matched Prism-authored plot references and survived native Save As/reopen. Column and other graph types remain blocked.
- Categorical XY Box browser checks verify Prism's quartile values in rendered box geometry and the descriptive table, plus the minimum-to-maximum whisker choice, raw replicates, owner isolation and `.graph` reopen. Column `.prism` and `.pzfx` fixtures also verify rendered quartiles. The browser-edited XY Box project in `artifacts/prism-box-quartile-native-20261030/` retained its data and native appearance after Prism Save As/reopen; its box bounds visually agree with Graphitix. Wider datasets remain to be checked. The matched BCOR-levels images now confirm that Prism's small-sample presentation is not reproduced: Graphitix draws box bodies where native Prism omits them.
- The browser-produced Line symbol fill, outline, width, transparency and title save passed native Save As, semantic readback and visible-color checks. Line and Scatter outlined-marker probes, Bar body/point border independence, Strip summary and outline references, and outlined-marker transparency also passed native render/reopen checks. The initial Bar outline probe required at least 100 blue pixels but the small markers produced 85; the 20-pixel threshold reflects their actual size and the image was visually inspected.
- Focused Jest: 203 checks passed. The nine original-file Save browser scenarios pass. Two retained native Line/Scatter fixtures also pass combined logarithmic/notation/transparency import checks against the rendered marks.
- Focused automated checks cover container preservation, inverse fields, source assets, archive roots, desktop transport, Save routing, import projection, delayed owners and source retention/reopen. The initial 92-case browser run had 88 passes and four premature-batch waits; the corrected four pass independently. Preserve that initial result when reporting the diagnostic rerun.
- Native fixtures exercise selected common features on Prism. They do not certify every field combination, structural edits, arbitrary linked analyses, operating system transport or newer Prism versions. A successful `.graph` reopen is a separate contract from a successful Prism reopen.

## Structural-refactor validation — 2026-10-30

- Focused Jest: 213 checks across import, inverse writer and shared legend suites pass. The new cases use explicit native expectations, including changed object IDs/references and reordered independent sections, rather than a self-round-trip alone.
- Eight targeted browser import scenarios pass across the initial batch and a focused corrected rerun; three additional live numeric Scatter, Scatter-title and Pie-title save scenarios pass. Both PNAS formats retain rendered titles, ticks, marker colors, legend direction, graph dimensions, owner-specific styles and data through tab switching and archive reopen.
- Corpus: 123 projects, 164 table cases; 140 data round trips pass, 8 data edits remain blocked, 5 profile/binding cases remain blocked, and 11 are unassociated/unsupported. The binary/import integration gate passes.
- Native batch: 25 selected candidate/render/native-save/reopen cases pass in `artifacts/prism-exchange-audit/2026-10-30T11-38-47-828Z`. Separately, all four PNAS originals were exported and saved as disposable native copies from each container, providing independent title/dimension/marker references.
- Initial failures are retained under `artifacts/prism-pnas-diagnosis/`: the first browser run exposed automatic Scatter labels replacing imported Y titles; that runtime defect was fixed. Later assertions were corrected to use the existing frame solver tolerance and normalize sparse versus rectangular empty grid padding. A derived-graph expectation was corrected after explicit native input IDs proved it had associated fitted-curve styles with the raw observations. No source-file bytes were changed.
- Editing mixed typography back into Prism, the PNAS dotted zero reference line and some legacy style fields remain unsupported; see `issues.txt`. These focused checks do not certify every Prism version or feature.

## Single-series color and inline-format validation

The PNAS bulk graph has one native dataset but individual observation labels. Its native color was decoded correctly; the Scatter import projection skipped its empty dataset title and never populated the global symbol style used by single-table rendering. The importer now selects the global or per-series target from canonical table format and series count. It preserves the sparse-label legend policy, stores styles in the owning session, and uses the same scalar control projection during import and activation.

Prism font runs were likewise decoded but not passed to the existing inline font system. `resolvePrismFontStyles` now maps native weight flags to bold/italic and projects each run's character interval and size into inline segments. Shared rendering, owner storage, text editing and archive persistence handle the result. Original-file mixed-title edits remain conservatively blocked; unrelated supported saves preserve those native records.

Both PNAS browser cases now assert the bulk's actual magenta point fills, italic MKI67 axis title, italic versus span, mixed EZH2 title/Y-axis spans, explicit normal/bold resets, owner isolation and archive reopen. `graphitix-bulk.png` is written beside the existing graph screenshots. Six focused import scenarios pass, including a delayed single-series import into an inactive owner, as do 180 focused import/writer checks. The additional live bulk-color save passes with native Prism verification.

Run `npx playwright test e2e/workspace/prism.source-save-retention.spec.js --grep "PNAS bulk" --project=chromium --workers=1` to generate `artifacts/prism-pnas-diagnosis/bulk-save/candidate.prism` and its native manifest. The test recolors the bulk through the live controls, saves through the original-file dialog, checks native style readback, preserves all title runs and compares every untouched ZIP entry against the original. Copy that manifest to a fresh directory and run `node scripts/certify-prism-native.cjs --existing-manifest --output <fresh-directory>` for native rendering, visible-color and Save As/reopen checks. The retained run in `bulk-save/native-verified` passes. Inputs in Documents are never overwritten.

## Coupled records to preserve

| Setting | Required native representations |
| --- | --- |
| Title | Text record, preceding `0x802B` byte-length mirror and custom-text marker (`C000` to `8400`, preserving unrelated flags); Pie title visibility also uses bit 4 at `0x80D6 +16` |
| Numeric XY display | Indexed `0x8028 +110/+112` presentation, `+12` SD/SEM/95% CI/range selection, individual-value flag `+58` bit 0x10, and settings byte `0x009C +71`; other codes remain unverified |
| Marker size | Cached size bytes in `0x009C` and `0x8028`, plus the explicit float at `0x009C +289`; a negative float means Auto |
| Marker outline | Solid codes 1/2/3/5 and outlined codes 6/7/8/10; shape appears in `0x009C +34/+109` and `0x8028 +60`. Outline color uses `symbolBorderColor`, `bordercolor`, `0x009C +173/+233` and `0x8028 +76`; width uses `0x009C +157/+273` and `0x8028 +124`. For Bar with outlined points, `0x8028 +76` belongs to the point outline while the body keeps its separate color |
| Dataset color | Typed properties, `0x009C` RGBA settings and `0x8028` COLORREF drawing mirrors; Box fill includes pattern color; Box border includes its transparent border mirror and applicable error color |
| Line/error width | Indexed `0x8028 +92/+122`, settings byte `0x009C +145/+153`, and settings float `+261/+269` |
| Pie perimeter | Border bit 1 at `0x80D6 +16`, width code `+40`, settings float `+592`, and typed border color; preserve independent `+48` |
| Manual range | Summary/range values plus `0x00A5` settings mode 12 and manual flags; changing doubles alone is insufficient |
| Axis thickness | Both axis codes and floats, plus automatic-width flags; the measured exported width is `0.7182 * Prism points + 0.7194` typographic points; the Graphitix CSS-pixel conversion is `0.9576 * Prism points + 0.9592` (96/72); zero-width strokes remain zero |

Keep the current architecture in `ARCHITECTURE.md`, save/recovery schema in `state-persistence-schema.md`, open refactors in root `issues.txt`, and completed work in `CHANGELOG.md`. The superseded saveback roadmap/progress documents have been retired.

## Full collection import comparison

Use `npm run audit:prism:imports -- --input "C:\Users\Michel\Documents\testfiles" --output "<repo>\artifacts\prism-import-corpus\<run>"` to compare a Prism collection. The script reads `.prism` and `.pzfx` sources, inventories graph semantics, exports each UI graph from the read-only source through Prism's script interface, imports each project through Graphitix's real browser workflow, and saves a Prism PNG for every graph plus Graphitix PNG/SVG captures where available. Prism's UI graph ordinal is kept separate from binary parser order. Prism scripting records the selected graph's `%S` sheet name; the runner pairs it to the native graph record by exact sheet-name identity. It leaves duplicate, missing, or unmatched names unpaired and never guesses by ordinal. GraphPad Prism scripting supports PNG export and the `%S` current-sheet variable; `WTitle` is table-only and SVG export is not a supported script command in the tested Prism version. The old ordinal-only screenshots are invalid visual pairs and must not be used as evidence. A tab is captured only when its owning component reports snapshot readiness, fonts have loaded, and two animation frames have settled; it then waits 300 ms between captures and repeats until two consecutive PNG byte streams match. A timeout, missing readiness hook, or unstable image is recorded as an uncaptured tab; it is never silently treated as a valid screenshot. It never saves over a source project.

Run on Windows with GraphPad Prism installed and closed. Use a fresh output directory per run. The script starts a local Graphitix server and headless Chromium itself; `PRISM_EXE`, `PRISM_TIMEOUT_MS`, `PRISM_AUDIT_BASE_URL`, `--native-batch-size`, `--input`, `--output`, and `--phase` can be used to adjust execution. Phases `inventory`, `native`, `render`, and `report` allow a long audit to resume from saved artifacts. The inventory/native export stages are much faster than repeatedly opening projects by hand.

The output includes `inventory.json`, `native-status.json`, `graphitix-imports.json`, `comparison.json`, `comparison.csv`, and `review.html`, with native Prism PNGs and Graphitix PNG/SVG files plus generated Prism scripts and logs. `graphitix-status.json` counts tabs without a successful capture, and each tab records readiness and capture status. `review.html` displays a native image only after identity mapping is verified; every record includes the mapping method or reason it could not be paired. Graphitix views match through stable native graph identity, then source-table association and conservative unique-title fallback. Structural candidates include unapplied settings, graph-type and axis-length differences, missing imports, and ambiguous matches. Label/color signals are review leads. Native text-object values and visibility are retained separately: only visible text contributes to displayed-label and font comparisons, so a stored but hidden title is not misreported as a rendering defect. `coverage.fields` reports what the binary reader decoded; an unsupported/partial field is a lead, not proof of a visible mismatch.

Review every side-by-side pair, starting with structural candidates and then graphs with incomplete native-field coverage. Confirm each mismatch against the imported table's data layout and native source identity. Record one row per root cause in the final issue summary, grouping affected project/graph IDs and preserving screenshots. A native `.pzfx` render is the appearance reference; native `.prism` saveback certification is separate and is not performed by this import audit. Prism's image export and Graphitix's renderer differ, so use screenshots to find visual differences and decoded field/config evidence to classify them instead of requiring raw pixel equality. Fifteen large/atypical charts may be captured from the plot container when no standalone SVG/canvas is exposed; those images support visual review but not automated SVG field checks.

### Historical collection snapshot: 2026-10-31, before the container/text correction

These counts describe the earlier 146-file snapshot. Two native archives have since been added. Label/typography conclusions below used the incorrect automatic-text visibility interpretation and are superseded by the correction above; import counts and retained captures describe that run only.

The supplied `C:\Users\Michel\Documents\testfiles` collection contains 146 `.pzfx`-named files and no `.prism` archives. Content inspection finds 617 graph records; 601 have decoded series styles and 487 have structural source-table matches. Sixteen graphs have no usable series style records, mostly derived outputs. Ten graphs have unresolved marker shapes and 19 have incomplete marker colors. One file (`heatmap-tests.pzfx`) is binary `PCFFGRA4`, not PZFX XML, and is explicitly classified as an extension/content mismatch. `PDX-PCA.pzfx` imports its `<Table1024>` raw table (312 datasets), while its PCA result graphs remain outside the current raw-table model.

The identity-safe Graphitix capture completed: 145 supported projects produced 592 stable tab screenshots; all 592 passed readiness and consecutive-image checks, with no failed imports, page errors or uncaptured tabs. The remaining project is the mislabeled binary file above. Of 617 native graph records, 578 Graphitix tabs matched by source graph ID, two had ambiguous title fallbacks, and 12 remained unresolved. The structural review also found 25 source-table-not-imported cases, 11 unresolved source associations, and derived/unmatched graph views; these are candidates, not all confirmed defects. The revised text comparison matches 812 eligible visible objects, including 811 font-size comparisons and all ten mixed-run objects; the 313 base bold/italic comparisons retain all 40 italic and 279 bold objects. Three projects were recaptured for text-node run evidence, and BCOR-levels was recaptured after its diamond import fix. Color review now has 28 missing-color leads and 14 non-SVG comparisons explicitly marked unverified, after excluding transparent marks, following line/marker/slice roles and recognizing CSS RGBA values. Grouped Line validation compares exact source/import labels, keyed styles, and applied replicate counts: all 109 Line tabs across 21 projects match, including tables with 54–200 replicates and literal names such as `Ezh2 -/-`, `Cecr2`, `Hey1`, `Y1`, and `Y2`. Corpus review also caught Line's table-header inference overriding explicitly hidden Prism x-axis titles; inference is now stored per tab, so Prism-hidden labels remain hidden while ordinary table imports still infer headers. The affected eight projects were recaptured, and the report now has zero displayed-label mismatch signals.

The 2026-10-30 report paired native images by parser ordinal and is invalid for visual conclusions. `artifacts/prism-import-corpus/refactor-final-pass5-2026-10-31/` is the identity-safe Graphitix capture and comparison report. The native phase was repaired after a live Prism run showed that `WTitle` aborts on graph sheets and `ExportSVG` is unsupported. The revised script writes `%S` sheet names and exports PNG; exact unique-name matches are accepted, while duplicate/missing identities remain unpaired. Import/capture and native visual coverage must be reported separately; ambiguous images remain unpaired.

The completed native phase exported 617/617 graph images and paired 556 by exact unique sheet name. The other 61 remain deliberately unpaired because their image names do not uniquely identify a parsed graph. Graphitix imported and captured 592 tabs from 145 supported projects; 12 native graph views had no Graphitix match and two fallback matches were ambiguous. The 28 color-absence signals remain review leads and 14 non-SVG color comparisons remain unverified. They do not establish per-dataset color fidelity. Earlier totals and affected captures are preserved under before-source-review-2026-10-31; do not treat the reduced count as 180 corrected native graphs. The underlying difference is the corrected audit scope, plus the explicitly documented import fixes.

## Source-preserving writeback: physical column identity and native analysis checks

Prism's `data/tables/{uid}/data.csv` contains **physical** columns in the native order: optional `rowTitlesDataSet`, optional `xDataSet`, followed by the `dataSets` (with each Y dataset taking its declared replicate width). A Graphitix graph can hide row titles or reorder/subset the Y datasets. `prismWriter.js` therefore uses the same explicit physical layout in the `column/y_single` and general table adapters. Never use a virtual Y-series index as a CSV offset. A changed observation must preserve the row-title field and every unrelated CSV/ZIP member. Conflicting projections of one physical cell and non-finite numeric edits fail closed.

Run the dependency-free tests from the repository root:

```powershell
node scripts/test-prism-binary-contract.cjs
node scripts/test-prism-import-integration.cjs
node scripts/test-prism-numeric-saveback.cjs
node scripts/test-prism-physical-column-mapping.cjs
node scripts/test-prism-analysis-lineage.cjs
```

Run the optional source-preserving corpus gate on the six supplied modern Prism projects, without bundling those user projects into the repository:

```powershell
node scripts/test-prism-user-corpus-saveback.cjs "C:\PrismSamples"
node scripts/audit-prism-analysis-lineage.cjs "C:\PrismSamples" "C:\PrismSamples\analysis-lineage.json"
```

To produce *separate experimental copies* of Prism projects that contain linked analyses:

```powershell
node scripts/test-prism-user-corpus-saveback.cjs "C:\PrismSamples" --candidate-dir "C:\PrismSamples\native-validation-copies"
```

Every `*-TEST-ONLY.prism` candidate modifies one named observation (see the generated manifest); none should be used as real scientific results. Open each copy in the matching installed Prism version, compare the dependent results before/after opening and after an explicit recalculation, save under another new filename, and upload the Prism-resaved copy. **The current project writer does not recalculate Prism-native analyses, and ZIP member preservation is not evidence that Prism will automatically do so.** The read-only UID lineage audit by itself does not reconstruct an analysis-result figure. The separate source-bound Spearman adapter restores the supported correlation result into Heatmap; it does not implement arbitrary Prism analysis-result import or native writeback. Do not present raw-table Box imports as restoration of native derived heatmaps.

## Prism statistical analyses: native settings versus Graphitix execution (2026-11-01)

Modern `.prism` archives store analysis specifications in `analyses/{UUID}/sheet.json` and `parameters.json`, independently of graph `PCFFGRA4` records. Resolve input datasets by UUID and preserve the original source sheet rather than treating cached results as observations. The supplied corpus includes two nonparametric two-sample Mann–Whitney definitions, one nonparametric Spearman all-pair correlation heatmap, and one ordinary two-way ANOVA with pairwise-comparison settings. These are **not** interchangeable: exact/asymptotic Mann–Whitney p-value policy, missing-row handling for correlation, analysis-input group/replicate roles, and ANOVA post-test family must be matched explicitly.

`Shared.boxStatsModel.mannWhitney` now supports a bounded exact no-tie p-value via dynamic programming for `resamplingMode:'exact'`, including the 23/30-source specimens. Its existing `auto` selection policy is intentionally unchanged. No Prism-specific override of the global statistics engine is warranted. The subsequent `Shared.prismAnalyses` adapter restores one supported, unambiguous Mann–Whitney definition through source-dataset UUIDs and Box owner state; broader analysis and multi-selection UI parity still require further validation. Never silently substitute a different statistical test or approximate p-value.

## Prism analysis import — source-owned settings milestone (2026-11-01)

`Shared.prismAnalyses` reads modern `analyses/{UUID}/{sheet,parameters}.json`,
validates native source sheet and dataset UUIDs, and keeps every analysis definition
in the selected source owner instead of choosing an analysis by tab or title. Box
can automatically configure one nonparametric, two-sided, unpaired Mann–Whitney
test when all input datasets, supported options, untied ranks and bounded exact
workload are validated. A user-selected `prismAnalysisId` can disambiguate
multiple native definitions through the import API, but no multi-analysis UI
selector is implemented yet. Settings are applied using Box's owner-scoped
statistics and selection commit functions; their original native definitions
are preserved in the `.graph` Box payload. This is **not** a Prism results
writer or an import of Prism's cached p-value. Source changes are recomputed
by Graphitix. Unsupported analyses retain identifiers and reasons without
automatic execution. The existing Spearman Heatmap adapter is independent. At this historical milestone two-way ANOVA/native multiple-comparison settings were unsupported; the current bounded factorial/contrast profiles are described above.

The verified `demo_dataset.prism` also contains a nonlinear 4PL analysis.
`Shared.prismAnalyses` records its equation, dataset-specific starts, weighting,
convergence, confidence, diagnostics and curve domain. Its native result-view
tables are retained as owner-scoped Scatter/Line provenance, including the
fitted-curve CSVs. At this historical milestone the profile-likelihood limits were not mapped and the path remained `native-results-only`. This is not a blanket current 4PL restriction: verified native 4PL recipes now recompute with the existing engine. The specific `demo_dataset.prism` profile must still satisfy current admission; no unsupported refit is silently run.

No complete Chromium/Electron save-and-reopen evidence existed for this binding at that milestone. Later bounded mounted checks do not establish full analysis import parity.

## Focused native analysis receipts — 2026-11-07

The paired raw-concentration 4PL fixtures now have a repeatable numerical receipt: 33 source points, 1,000 native curve rows and 16 central-fit fields match within `8.45e-6`. The ORC6 ROC fixture matches AUC, AUC standard error, class counts, p-value and both stored AUC limits within `6.74e-6`; its verified Clopper–Pearson threshold setting is applied only to the unchanged source. These checks preserve native result views and provenance; they do not certify other confidence methods, native recalculation after edits, renderer parity, reopen behavior or Electron behavior.

## Native Spearman Heatmap welcome import routing (2026-11-02)

For a modern binary `.prism` archive with a validated native analysis-result graph, selecting the graph is not the same as selecting its underlying column-data table. The welcome importer first discovers all derived graph views, chooses the verified Spearman graph by source-table and graph UUID, returns `component: heatmap` and its graph ID during `inspectPrismOnly`, and then opens the Heatmap workspace. This must happen before the destination component exists; otherwise its fallback column-table metadata incorrectly routes to Box. Do not duplicate a derived graph as a second Box view. The original 43,197 observations remain editable in the Heatmap Raw grid; the plotted result is only the 5 × 5 Spearman column correlation. Invalid/stale graph IDs and inconsistent native result matrices must not be silently forced into Heatmap. The welcome route has a production-script Chromium regression in `scripts/test-prism-heatmap-welcome-browser.py`.

### Independent native source-table authority (2026-12-04)

Native source-table writes are no longer contingent on a writable native
graph. The retained document owns a versioned table proof keyed to the
source SHA-256, native sheet/table IDs, physical dataset IDs and canonical
source matrix. Graph-bearing owners retain their separate graph proofs.
A source-only owner has no graph proof: its graph/analysis/layout state is
Graphitix-local and disclosed as such during export. This also avoids
treating graph initialization (such as Scatter automatic colors) as a
native table baseline dependency.

The modern writer resolves declared original source tables and exclusive
physical dataset ownership against the native source index. Computed or
analysis-result tables cannot acquire direct cell-write authority.
Both transports write the canonical physical source, not a computed
projection. The coordinator rejects conflicting independent datasets,
inconsistent table proofs, and mismatched editable projections. Source-only
structural row changes remain disallowed. Existing graph proof and
dependency/cache invalidation gates remain in force.

Evidence: ten mounted source-only existing-cell exports (Column, Grouped,
XY raw, Parts of Whole, XY SDN; each modern and legacy), subsequently
opened/saved by Prism 10 with exact physical cell readback and zero graphs.
Seventeen summary regression scenarios passed before the final
graph-proof decoupling; four focused summary/XY source-only scenarios
passed after it. Four Jest suites passed (651 tests, 8 skipped) before
the additional ownership negative test, which also passed. Scoped
ESLint and diff checks passed. Private evidence:
Documents/prism-source-authority-20261204-161814/
source-only-native-verification.json. This is bounded evidence, not
full table-format or analysis-dependency certification.

Still open: labelled/legacy XY summary admission, asymmetric intervals
and CV inverse roles, unsupported native table families, source-only
structural changes, independent proof retention through all archive
recovery paths and broader analysis dependency certification. PONE
retains its protective gate; graph-subset/derived-view admission and
legacy metadata require further verified work. Do not equate source-only
authority with unrestricted mixed-project saveback.
