# Graphitix refactor roadmap blueprint

- **New roadmap** — Copy from “Roadmap template” through the end into
  `refactors-todo/<topic>-roadmap-YYYY-MM-DD.md`. Replace the template heading
  with `# <refactor name>`. Keep the checks and fill in the project decisions.
- **Existing roadmap** — Check the affected packages against this blueprint.
  Fill gaps in place. Preserve priorities, equivalent gates, evidence and links.
  Use the existing completion register where available.
- **Authority** — [AGENTS.md](../AGENTS.md) defines the engineering rules.
  This template makes the decisions and evidence required by §§1.1–1.3 visible
  in each roadmap. Keep project status out of this README.

## Roadmap template

**Updated** [date] · **Package** [ID] · **Step** [S0–S7] · **Next** [specific action]

Follow [AGENTS.md](../AGENTS.md) and the [roadmap blueprint](README.md).
**Fix the cause at the boundary that owns the behavior. Sloppy code and
symptom-only fixes fail review even when every test passes.**

## Scope and ranked queue

- **Outcome** — [Observable behavior or invariant and how to verify it]
- **Preserve** — [Scientific meaning, defaults, legacy archives, unrelated work]
- **Limits** — [Agreed exclusions, unsupported combinations, native READ/WRITE scope]

| Rank / ID | Observable deliverable | Depends on | Affected files and consumers | Step / status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 / [ID] | [Independently verifiable change] | [IDs or none] | [Paths] | S0 / NOT RUN | [Link] |

Apply S0–S7 in order to each package. Pass each applicable step before starting
the next. Only an accepted S7 decision unlocks dependent packages. Batch
independent checks and continue nonoverlapping work when blocked. Repeat S2
after **every** coherent implementation or correction, including tests, tools
and native adapters. Never defer review to the end of a batch.

Use **PASS**, **FAILED**, **BLOCKED**, **NOT RUN** or **N/A**. Only PASS and
N/A justified by agreed scope satisfy a prerequisite. Missing evidence,
skipped required tests and unreviewed images block acceptance. Time pressure
and missing tools never justify N/A. Preserve initial failures. A reported
regression reopens the affected boundary. Retain its exact fixture permanently
and revalidate every affected claim.

## S0 · Prove the cause and choose the boundary

1. Read the relevant [architecture](../ARCHITECTURE.md), issues and prior
   evidence. Inventory tracked and untracked changes, pre-existing failures,
   affected callers and user edits. Record the package's starting revision
   and preserve a diff or snapshot of existing local edits. When resuming,
   keep earlier work on the same package in scope. Leave generated `desktop/app/` alone.
2. Reproduce the reported failure on the unchanged baseline. Keep the exact
   witness. For a failing test, first verify that it observes the correct owner
   and settled result. For a behavior-preserving refactor, capture the existing
   behavior. For a new feature, establish the missing capability and expected result.
3. Trace the action through the actual producers and consumers. For a defect,
   find the **first violated invariant**. Show the last correct state and the
   first incorrect transition. For a refactor, identify the responsibility
   that is missing, duplicated or misplaced. Separate hypotheses from evidence.
   Continue diagnosis while the cause is uncertain.
4. **Normalize to a proven sibling first.** For any affected component, run
   the same operation in the closest equivalent sibling with comparable inputs.
   Trace both code paths to their first meaningful difference. Verify which
   behavior satisfies the intended contract and identify all affected consumers.

For example, if Scatter loses an interval style on undo, try the same edit
and undo in Line. If Line correctly uses a shared history API, make Scatter
use that path too. If both fail, trace the common cause. Verify the specific
Line behavior before reusing it (§3.8 of AGENTS.md).

| Finding | Required decision |
| --- | --- |
| A shared rule is wrong or missing | Fix or extend the closest shared owner once. Exercise affected consumers and an unaffected control. |
| The shared API is correct but callers bypass or misuse it | Route affected callers through the same API as a working sibling. Preserve correct callers and the API's guarantees. |
| A sibling has correct local logic for the same rule | Extract the common logic once and align both components' behavior. Avoid copying a parallel implementation. |
| The behavior is genuinely component-specific | Record which sibling was checked or why none applies. Explain why normalization would be incorrect. Keep only the unique behavior local. |
| The correct fix needs a broader refactor | Stop and mark the affected package BLOCKED. Report the prerequisite, record it once in [issues.txt](../issues.txt) and link it in the queue. Do not implement a workaround. |

**Boundary decision for [ID]** — [Reproducer or baseline → invariant → first
divergence or missing responsibility → owning file/function → sibling and
consumer evidence → chosen fix and rationale]. Record this before S1.
One failing component alone does not establish a local cause.

For example, to diagnose stale colors after reopening, compare the live owner, saved
payload, hydrated owner and first rendered frame. If the owner missed the edit,
fix the command. If the saved payload first diverges, fix capture or serialization.
If only the frame is wrong, inspect projection and cache reuse.
Copying visible controls into the restored session can corrupt another tab.

### Acceptance cases

| Package | Starting state / fixture | Action or transition | Expected result and unchanged state | Evidence / status |
| --- | --- | --- | --- | --- |
| [ID] | [Positive, held-out or negative case] | [Actual action] | [Independent reference and invariant] | [Path / NOT RUN] |

Before coding, cover relevant independent settings and common combinations,
including defaults, legacy files, raw/summary, single/grouped, per-series,
active/dormant, geometry, visibility and paint. Identify prior passing profiles
at risk. For a defect, capture a failing check before the fix. Reuse an existing
witness when it covers the failure. Verify both the repaired contract and
the user-visible outcome on that same case.

## S1 · Implement one coherent fix

- Reuse the established owner, transaction, calculation, UI, render, history
  and persistence paths. Keep one authority per fact. Resolve the exact owner
  at command start. After hydration, commit to its live session immediately
  and project from there. DOM, toolbar mirrors and caches are projections.
- Prevent invalid transitions at their source. Validate inputs and reject
  stale async results at the responsible boundary. Fail explicitly without
  partial mutation. Never mask a defect with defensive cleanup, extra
  redraws, arbitrary delays, blanket cache clearing, silent coercion, swallowed
  errors, guessed identities or fixture-specific branches.
- Write small, cohesive functions with clear names, explicit inputs and
  invariants. Follow existing formatting in production code and tests. Split
  dense one-liners and mixed responsibilities. Reject copy-paste variants,
  shadow state, duplicate engines, test-only production switches and speculative
  helpers. Extract shared code only for proven reuse or a common invariant.
- Preserve intentional compatibility and unrelated edits. Update tests when
  contracts change. Avoid unrelated formatting or cleanup churn.

## S2 · Review, clean, correct and revalidate under Q2

**Functional correctness and engineering quality require separate evidence.**
Record four decisions per step in the S7 record or existing register.
Architecture, consolidation, readability and cleanup must each pass or have
a scope-justified N/A before dependent work begins.

- Review the installed diff, including new files, every changed function and
  relevant callers. Trace success, rejection, undo, disposal and recovery.
  Check serialization, numerical meaning, ownership, async races, leaked
  listeners, cache invalidation, repeated expensive work and sibling behavior.
- Verify the first incorrect transition is now correct, including through
  other affected entry points. If only the symptom changed, return to S0.
  Correct each confirmed defect introduced or exposed within scope at its
  owning boundary. Report wider concerns and record each confirmed issue
  once in [issues.txt](../issues.txt). Keep unrelated work separate.
- Repeat the same case in the affected component and its reference sibling.
  Verify matching behavior for the shared rule and preserve intentional
  differences. Record both results or explain why no equivalent sibling exists.
- Read changed production code and tests for clarity. Can a reviewer follow
  the owner, mutation order, failure path and expected outcome without
  untangling dense expressions? Simplify names, branching and responsibilities
  where needed. Keep setup, action and assertions easy to distinguish.
- Remove temporary probes, noisy logs, stale comments, redundant controls
  and proven-dead code. Check callers, legacy archives and tests before removal.
  Preserve unique regression coverage. Record findings, corrections and evidence
  of disuse. Lint and passing tests cannot replace this review.
- Re-read the corrected diff and run the [validation checks](#validation-checks)
  on the corrected files. Repeat until no unresolved finding or missing required
  evidence remains for this step. Record the result before dependent work.

## S3 · Accept ordinary behavior under Q1

### UI and rendered output

- Create an ordinary graph without importing a file. Exercise visible controls
  with pointer and keyboard. Check accessible names, focus order, visible focus,
  dismissal and recovery. Keep controls reachable when their graph mark is hidden.
- Compare Graph/Data/Format placement, terminology, shared CSS, hierarchy,
  spacing, alignment, labels, units and defaults with siblings. Check enabled,
  disabled, hidden, mixed, empty and invalid states. Reject dead, duplicate or
  orphaned controls, clipped values, overlap and inaccessible overflow.
  Fix shared layout defects in the shared layout or CSS. Reject per-component
  offsets that only hide the problem at the tested viewport.
- Inspect actual mounted desktop and narrow screenshots, including open menus
  and crowded states. Record viewport sizes, image paths and reviewer decisions.
  Check marks, values, geometry and exports. Legend visibility must preserve plot
  geometry. Forced clicks, injected state, payload assertions and unreviewed
  screenshots cannot establish UI acceptance.

### Ownership, persistence and science

- Verify revision and history counts, no-op and rejected edits, active and
  inactive undo/redo, rapid switches and late results after disposal. Check
  owner and generation before publication. Inactive tabs never read active UI.
  Reuse cache entries only for the correct owner, inputs and generation.
- Exercise two independent tabs of the same component with different settings,
  then linked peers. Prove exact isolation outside intended source effects.
  Cold-reopen relevant full/lite/adaptive archives with valid and absent
  caches. Require exact restoration of data,
  exclusions, table state, settings, statistical results, layout, controls, notes,
  previews and rendered scene. Verify cache reuse, the first edit and undo
  after reopen. Include duplicate and recovery paths when affected.
- Check scientific values against independent references, including missing,
  constant, extreme and invalid inputs. Justify tolerances independently.
  Presentation changes must preserve results. For performance claims compare
  repeated runs under the same workload and environment.

## S4–S5 · Native compatibility under Q3

Admit only verified ordinary features after S3. Keep transport code limited to
mapping, provenance and validation. Gate unsupported active semantics. Use
authentic positive, independently authored or held-out, and dormant/negative
witnesses. Repeat S2 for each adapter change.

- **S4 READ** — Compare the unchanged desktop Prism original directly with
  the mounted Graphitix import of that file and graph. Check source identities,
  scientific values, geometry and appearance.
- **S5 WRITE** — After READ passes, capture a visible Graphitix edit before
  export. Compare it directly with desktop Prism renders of the actual exported
  copy and its Save As/reopened copy. Freshly reimport both. Prove intended
  semantics with independent native references, verify recomputed dependencies
  and preserve original bytes and unrelated objects. Recheck affected READ paths.

Inspect matched full images and detail crops at comparable scale. Record each
direction separately. A codec pass, native-only comparison or successful export
cannot establish fidelity. A read-only profile grants no write authority.

## S6 · Final integration review

At each substantial batch boundary and before package closure, review the
complete installed diff across files and steps. Look for rules implemented twice,
diverging defaults, competing owners and repeated work that individual reviews
could miss. Compare actual callers, including siblings outside the diff.

For each affected shared rule, record **rule → files/functions compared →
canonical owner → consolidation or reason for divergence → regression evidence**.
If no overlap was found, name the paths compared. Distinguish inherited
duplication from new duplication. Consolidate equivalent behavior and keep
genuine semantic differences explicit. Avoid unrelated rewrites. Return fixes
to S2 and rerun invalidated checks on the final files. Reuse earlier evidence
only for unchanged, independent paths.

### Validation checks

Run the applicable checks at S2 and S6 on the actual revision and dirty files. Check
[package.json](../package.json) and [workflows](../.github/workflows/) for current commands.

- Run `npm run test:inventory:check`, scoped ESLint and static checks,
  `npm run lint:ui` for HTML/CSS and `git diff --check`. Check new files too.
- Run the [automated change check](#automated-change-check) for affected
  code, including tests and tools. Keep the results with the S2 and S6 evidence.
- Start with targeted unit, integration, architecture and real-vendor browser
  tests. Use the ownership contracts in AGENTS.md §11 for isolation/reopen
  regressions. Expand coverage with shared impact. Run applicable native lanes
  with `GRAPHITIX_REQUIRE_PRIVATE_WITNESSES=1`.
- Verify affected prior profiles, original regressions and negative controls.
  Map new tests to scenarios. Wait for settled owner publication. Never weaken
  exact equality, broaden tolerances, add retries or extend timeouts to hide
  failures. Skipped, unmapped and simulated-vendor cases cannot prove real coverage.

### Automated change check

Scan for new debug output, breakpoints and formatting problems. Use existing
tooling where it covers these checks. For JavaScript, the following read-only
PowerShell example supplements the repository lint rules. Set `$files` to the
affected source, test and tool paths, including new files.

```powershell
if (-not $files) { throw 'Set $files to the affected JavaScript paths first' }
$rules = 'no-console', 'no-debugger', 'max-statements-per-line', 'space-infix-ops'
$options = foreach ($rule in $rules) {
    '--rule'
    "${rule}:warn"
}
$report = npx --no-install eslint --format json $options $files
if ($LASTEXITCODE -ne 0) { throw 'Inspect the ESLint report before proceeding' }
$report | ConvertFrom-Json | Select-Object filePath, warningCount
```

Compare reported locations with added or modified lines since S0, including
staged and unstaged edits. Check new files in full. Confirm coverage of every
intended file. A successful exit can still contain warnings. Remove temporary
probes and correct new violations. Explain any retained diagnostic, such as a
failure-only report, and verify its purpose. Avoid blanket suppressions and
whole-file reformatting. Record the command, scope, findings, decisions and
rerun result. Unresolved findings block acceptance.

## S7 · Acceptance and handoff

For **[package ID]**, link its existing register entry or fill in the record
below as each step completes. A handoff can document a blocker without
marking the package complete.

| Decision | Status | Evidence link or scope justification |
| --- | --- | --- |
| S0 Root cause or missing capability | NOT RUN | [Boundary decision and baseline] |
| S1 Implementation | NOT RUN | [Changed paths and consumers] |
| S2 Architecture | NOT RUN | [First divergence fixed at the owning boundary and verified through callers] |
| S2 Consolidation | NOT RUN | [Sibling comparison, shared path reused or differences justified] |
| S2 Readability | NOT RUN | [Functions and tests reviewed, findings and corrections] |
| S2 Cleanup | NOT RUN | [Automated check, retained diagnostics, removal evidence and revalidation] |
| S3 UI | NOT RUN | [Interactions, screenshots and review] |
| S3 Owner and archive | NOT RUN | [Peer, replay, reopen and cache checks] |
| S3 Science and performance | NOT RUN | [Independent results and measurements] |
| S4 Native READ | NOT RUN | [Identity, paired images and review] |
| S5 Native WRITE | NOT RUN | [Edit, paired images, reimports and review] |
| S6 Integration | NOT RUN | [Cross-file consolidation decisions, final fingerprint and affected checks] |

- **Receipt** — [Date, paths and callers reviewed, findings, corrections, tested revision and dirty-file hashes, exact commands, environment and pass/fail/skip counts]
- **Evidence** — [Fixture paths/hashes, graph IDs, native version and edits, expected and actual results, reviewed images and decisions, limitations]
- **S7 decision** — [Status, evidence link, blocker or unlocked dependencies, next action, what invalidates reused evidence]
- **Retire** — [Move durable contracts to ARCHITECTURE.md, completed changes to CHANGELOG.md and open findings to issues.txt. Update incoming links and remove the finished or abandoned roadmap.]
