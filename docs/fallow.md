# Fallow zero-debt gate

## Factory read/build boundary

The typed fixture refactor removes all ten factory clone allowances from the
current reviewed ledger. Small typed read-result adapters preserve first/collect
cardinality, and lobby/player builders preserve explicit scenario transactions.
No replacement factory allowances or suppressions are needed.

## Membership and editable-bet guards

The guard refactor removes three lobby membership clone allowances and one
editable-bet allowance. Lobby mutations share an optional first-match lookup;
betting still requires unique membership. Lock-in and cancellation share the
phase, membership, and editable-bet checks, but keep their own errors and writes.
The sixteen allowances at that point covered eleven theme/UI vocabulary groups
and five distinct lifecycle/read-model groups, with reasons in the ledger below.

ChronoTunes uses blocking Fallow audits and full-repository checks with an explicit reviewed-clone list. Every gate — pre-commit, pre-push, and pull-request CI — fails on enforced findings; there is no baseline. The migration from the adoption-era `new-only` gate was tracked in [#313](https://github.com/samaluk/chronotunes/issues/313). Generic validation is PR-first; default-branch workflows are reserved for genuinely post-merge behavior. Phase 1 aligns tooling and enforcement only; clone extraction and dead-code cleanup are separate work.

## Version and execution model

- The `fallow` and `fallow-type-aware` dev dependencies are explicitly pinned to `4.0.0` in the manifest and lockfile, alongside Fallow's platform packages and bundled MCP server. The official Action is pinned to the matching `v4.0.0` release commit `3378684aca41d3248103fc624ccf29ab9953df48`. Renovate groups both npm packages and the Action, but their release ages are evaluated separately. Verify all three pins on the PR before merging.
- pnpm's strict one-day minimum release-age and trust policies remain enabled without Fallow exceptions.
- For a grouped upgrade, check the Action's one-day Renovate minimum release age from its official GitHub release publication time. pnpm checks the npm packages against their own registry publication times.
- Keep `fallow` and `fallow-type-aware` pinned to exactly the same version: their wire protocol is version-coupled. Upgrade both packages and the matching Action together, then verify `pnpm fallow:status` before running the gates.
- The reusable CI workflow keeps the lockfile-controlled `vp run fallow:full` full gate authoritative and uploads one fresh coverage report. The normal failing `ci / Fallow feedback` job consumes that artifact on `ubuntu-latest` for the official Action's pull-request summary, Check Run, and inline review feedback. Missing coverage fails the job instead of silently skipping analysis. The Action posts feedback even when its analysis gate fails; neither the job nor its steps use `continue-on-error`, and `fail-on-findings: true` makes counted warnings blocking.
- The repo-local MCP entry in `.opencode/opencode.json` runs `pnpm exec fallow-mcp`.
- The committed `.agents/skills/fallow` and `.agents/skills/fallow-setup` skills are official pointers to the version-matched skills in `node_modules/fallow/skills/`, not independently maintained copies. Keep project policy here, not in the generated pointers.
- Refresh pointers after an upgrade with `pnpm exec fallow setup agent install --harness codex --without guide --without mcp --without hooks`, then run `pnpm exec fallow setup agent status`. Both shared skill rows must say `installed` and `pointer skill` for the pinned version. The initial conversion used `--force` only to replace the previously unmarked vendored skill. Existing hk hooks and the repo-local MCP entry remain authoritative; other agent surfaces are deliberately not installed.
- `.fallow/` is ignored local tool state, not a committed baseline.

Official references: [agent skills](https://fallow.tools/docs/integrations/agent-skills/), [Git hooks](https://fallow.tools/docs/cli/hooks/), [GitHub Action](https://fallow.tools/docs/integrations/ci-github/), and [duplication](https://fallow.tools/docs/analysis/duplication/).

### 3.51.0 adoption

The [3.51.0 release](https://github.com/fallow-rs/fallow/releases/tag/v3.51.0)
requires companion protocol 11. The initial companion-only update left the
3.50.0 CLI without a matching sidecar. Renovate refreshed the grouped PR once
all three artifacts cleared the one-day release-age policy. The CLI now finds
the 3.51.0 companion, and both shared skill pointers report 3.51.0.

The release now compares type arguments when looking for clones. Unfiltered
semantic and near-duplicate scans with 3.50.0 and 3.51.0 on the same source tree
retain all 16 reviewed fingerprints and occurrence counts, with 471 duplicated
lines (3.77%) before allowances. The blocking scan reports zero unreviewed
groups. No gate settings or allowances changed.

### 3.50.0 adoption

Fallow 3.50.0 requires companion protocol 10, rejects unknown keys in nested
configuration, and detects more unused type exports.
[3.50.0 release notes](https://github.com/fallow-rs/fallow/releases/tag/v3.50.0)

The frozen install passes the supply-chain checks. The companion reports
3.50.0 with protocol 10, and both shared skill pointers report `installed` for
3.50.0. The repository configuration loads successfully, and `pnpm fallow:ci`
passes with fresh coverage from 398 tests and zero dead-code findings.

Unfiltered semantic and near-duplicate scans with 3.49.0 and 3.50.0 report the
same 16 fingerprints and occurrence counts, with 471 duplicated lines (3.77%)
before allowances. The blocking scan hides the 16 reviewed groups and reports
zero unreviewed groups.

In local testing, the staged audit could not find the configured relative
coverage file in its temporary snapshot under either version. Passing the
coverage path explicitly cleared that error. The staged audit passed with
3.49.0, and 3.50.0 failed the complete type-aware check. The full CI audit
passed with coverage and type-aware analysis in the normal checkout.

### 3.49.0 adoption

Unfiltered semantic and near-duplicate scans of the same tree report the same
16 clone groups in 3.48.0 and 3.49.0. The reviewed CSS group at
`src/app/globals.css:56-82,94-107` retains both token ranges and its 117-token
count. The [3.49.0 release notes](https://github.com/fallow-rs/fallow/releases/tag/v3.49.0)
document a one-time key change for groups with merged occurrences. The ledger
replaces `dup:d9ff721b:2` with `dup:4aec9a2c:2`, retaining the two-instance limit.
With fresh coverage from 398 passing tests, `pnpm fallow:ci` reports zero
unreviewed clone groups. A mismatched count still fails the duplication gate.

### 3.48.0 adoption

Fallow now checks exports in `fixtures/` and `__fixtures__/` files that tests
import by name. It also lets projects configure which JSDoc tags keep exports.
ChronoTunes uses the default export-tag behavior.

The frozen install passes the supply-chain checks, the companion reports
3.48.0 with protocol 9, and both shared pointer skills report 3.48.0. Unfiltered
semantic and near-duplicate scans with 3.47.0 and 3.48.0 on the same tree match
all 16 reviewed fingerprints and occurrence counts, with 471 duplicated lines
(3.77%) before allowances. All 398 tests pass with fresh coverage, and
`pnpm fallow:ci` passes with zero unreviewed clone groups.

### 3.47.0 adoption

`fallow audit` now rejects the global `--dupes-mode`, `--dupes-near`, and
`--dupes-ignore-imports` flags. The audit uses the existing `duplicates` settings
in `.fallowrc.json`, which already select semantic mode, near clones, and ignored
imports. The standalone duplication command and gate settings are unchanged.

The companion reports protocol 9, and both shared pointer skills match 3.47.0.
Unfiltered reports from 3.46.0 and 3.47.0 on the same source tree retain all 16
reviewed fingerprints and occurrence counts, with 471 duplicated lines (3.77%)
before allowances and zero unreviewed groups after allowances.

### 3.46.0 adoption

Both npm packages and the official Action move together to 3.46.0. The companion
reports protocol 9, and both shared pointer skills are refreshed to 3.46.0.
Unfiltered semantic/near reports on the same source tree at 3.44.0 and 3.46.0
retain all 31 reviewed fingerprints and occurrence counts: 791 duplicated lines
(6.23%) before allowances, with zero unreviewed groups after allowances. No
clone-list, threshold, or rule changes are needed.

The new public-package, entry-export, CSS-health, and security surfaces remain
opt-in and are not enabled by the repository's configuration or gate commands.
Both CI checkouts already fetch full history, so the shallow-history audit
warning requires no workflow change.

### 3.44.0 adoption

Both npm packages remain pinned together at 3.44.0. The vendored skill references
are refreshed from the installed 3.44.0 bundle, preserving project notes.
Unfiltered semantic/near reports from 3.43.2 and 3.44.0 on the same source tree
confirm three rotated groups, one retired group, and one newly detected CSS
mapping group. The reviewed-clone refresh below records their actual locations;
the CSS token group changes from six to seven instances as token spans change.
The gate still enforces the same thresholds and count-locks all 31 live groups.

### 3.43.2 adoption

Fallow 3.43 no longer bundles its type-aware companion. Install
`fallow-type-aware@3.43.2` explicitly alongside `fallow@3.43.2`; the existing
complete-evidence gates remain enabled for all three TypeScript projects.
`pnpm fallow:status` verifies companion 3.43.2 with protocol 7.

Unlike the 3.42.0 refresh below, 3.43.2 needs no clone fingerprint changes:
`pnpm fallow:dupes` still hides the same 31 reviewed groups and reports zero
unreviewed groups. The count-locked `ignoredClones` and reviewed-clone ledger
remain unchanged. The vendored skill and references are refreshed from the
installed 3.43.2 bundle, preserving the ChronoTunes execution notes.

### 3.42.0 adoption

The 3.41+/3.42.0 clone-token span correction rotates seven reviewed fingerprints
without changing their source pairs. Both versions were run on the same tree;
each new instance remains inside its old line span, including the two pairs
whose line ranges are unchanged but whose token boundaries moved. The reviewed
ledger below records the replacements and the newly visible start/restart
preamble. No threshold, rule, or occurrence-count relaxation is needed.

The vendored skill and all references match the installed 3.42.0 bundle, apart
from the preserved ChronoTunes execution notes. This includes the updated
mutation CLI options, mutation task inspection, and MCP tool contracts.

### 3.40.0 adoption

All three new rules (`duplicate-export-aliases`, `unlisted-binaries`, and
`unused-namespace-members`) are explicitly errors, including in staged audits.
The `just` binary exception from this adoption was removed with the Justfile.

The upgrade retains complete evidence for all three configured TypeScript
projects and semantic/near clone detection with fingerprint/count exceptions.
Existing clone handles must still match; do not regenerate the allowlist just
to make an upgrade pass. Historical adoption measurements below are not current
release measurements.

Upstream also adds optional route/caller cloud inventory, targeted mutation
kill matrices, workspace settings, support-only production entries, and Rust
MCP routing. This single-package JavaScript app has no Rust workspace, migrated
configuration, cloud upload, or production-only gate requiring those features.
The existing Vitest configuration remains detected; expanded security sinks,
dependency/config discovery, class-member credit, and cache invalidation fixes
apply automatically. Security candidates remain a human-review surface, not a
substitute for the blocking zero-debt gate. Hosted cloud MCP is optional; the
repository keeps its lockfile-controlled local MCP server. The refreshed skill
includes the new doctor preflight and hosted MCP documentation.

Upgrade verification: 45 test files / 381 tests pass; fresh coverage is 74.59%
of lines and 67.55% of branches. The full zero-debt gate passes with zero dead
code, zero unreviewed clones, health 79/B, zero security candidates, and three
existing reasoned duplication suppressions (none stale). Removing the clone
allowlist for inspection exposes the same 31 reviewed theme, UI scaffolding,
Convex handler, and typed-fixture groups; the committed handles are unchanged.
Temporary negative probes confirm that unused files, all three new rules,
forbidden boundaries, fresh semantic clones, and excessive uncovered complexity
still fail. A broken test project's `extends` fails the covered audit and health
commands specifically through `type-aware-require`; a candidate-free dead-code
scan alone does not need to start that semantic analysis.

### 4.0.0 adoption

The CLI and companion use protocol 21. The official Action reads
`typeAware.require: "complete"` from the project config. The audit blocks on
counted warnings, and the project-wide architecture command covers cycles,
boundaries, and policy findings that v4 moved out of dead-code.

The migration retains v3's duplication normalization and current file scope.
V3 excluded `*.test.*` from duplication. V4 would additionally exclude paths
such as `convex/test/`, so the config keeps the narrower v3 exclusion. The
standalone duplication threshold is zero.

Unfiltered runs of 3.59.1 and 4.0.0 on the same source tree matched these eight
blocking groups by file, span, and occurrence count. The reasons are recorded
under their v3 keys in the ledger below. The migration audit flags the new
fingerprints as added ignore patterns because the keys changed. Each entry
keeps the same source spans and occurrence count.

| v3 key           | v4 key                   |
| ---------------- | ------------------------ |
| `dup:17900347:7` | `dup:342847a517900347:7` |
| `dup:f9db1a25:2` | `dup:69324837f9db1a25:2` |
| `dup:0ac88ddf:2` | `dup:c1b445ad0ac88ddf:2` |
| `dup:4aec9a2c:2` | `dup:b6c523b94aec9a2c:2` |
| `dup:74ee6e0c:2` | `dup:5655bc0474ee6e0c:2` |
| `dup:550f178f:2` | `dup:db6e39ee550f178f:2` |
| `dup:f90e8df4:2` | `dup:7ffb7679f90e8df4:2` |
| `dup:1592b763:2` | `dup:97eb4ba51592b763:2` |

The reviewed skeleton groups `dup:00e1ba20:2` and `dup:037cfe24:3` still match
the same source spans. V4 reports them as advisory near clones, so they stay
visible in the report without allowance keys. The other six v3 keys matched no
group in either run and were removed.

## Gate semantics

`.fallowrc.json` sets:

```json
{
  "typeAware": { "enabled": true, "require": "complete" },
  "audit": { "gate": "all", "typeAware": true, "failOnFindings": true }
}
```

`gate: all` is the config default: bare `fallow audit`, the staged-diff pre-commit gate, and CI all fail on every finding — new or inherited. There is nothing left to attribute.

There are no committed Fallow baselines, regression snapshots, freshness checks, custom JSON parsers, SARIF uploads, or duplicate analysis wrappers.

## Commands

```bash
# Canonical gate surface
vp run fallow              # Bare CLI passthrough
vp run fallow:staged       # Pre-commit: audit scoped to the staged diff (gate all)
vp run fallow:audit        # Covered changed-code audit (gate all)
vp run fallow:full         # Audit + dead-code + architecture + duplication + health

# Standalone blocking analyzers
vp run fallow:dead-code    # Full-repository dead-code probe
vp run fallow:architecture # Full-repository cycle, boundary, and policy probe
vp run fallow:dupes        # Duplication gate with advisory near-clone details
vp run fallow:health       # Coverage-aware complexity and CRAP probe

# Inspection utilities
vp run fallow:config       # Show the resolved repository configuration
vp run fallow:recommend    # Review configuration recommendations
vp run fallow:status       # Verify the type-aware companion and protocol
vp run fallow:security     # Unverified security candidates for human review
vp run fallow:suppressions # Suppression and stale-suppression inventory
```

`fallow:full` starts with the covered changed-code audit and then runs the four project-wide analyzers. The audit uses `gate: all`, so every finding in changed files blocks; each standalone analyzer also exits nonzero for its own findings. The standalone duplication command uses a zero threshold for all blocking clone groups. The reviewed `duplication.ignoredClones` entries bind a fingerprint to its occurrence count.

`fallow:full` consumes fresh Istanbul coverage produced by `vp run test:coverage` in the same step chain for both audit and health — keep that ordering wherever these run.

## Type-aware analysis and dynamic surfaces

Type-aware analysis is currently complete for:

- `tsconfig.fallow.json` (application sources inherited from `tsconfig.json`)
- `tsconfig.tests.json` (Vitest and test helpers)
- `convex/tsconfig.json` (Convex backend)

Fallow 3.52.0 resolves semantic API entry points through the `chronotunes`
TypeScript path mapping. It lists the source modules behind the public Convex
RPC API because the companion skips generated `.d.ts` bindings. The test project
inherits the mapping, and the Convex project mirrors it relative to its own
config. Next.js builds with `tsconfig.json` because its config loader accepts
only one target for an exact path alias.

The static locale catalog in `src/i18n/messages.ts` replaces a template-literal JSON import. This makes both locale catalogs visible to the graph and keeps the type-aware companion at `complete` without a dynamic-import escape hatch.

`includeEntryExports` is intentionally left at its default. Next.js route files, Convex functions, generated bindings, and tool configuration are consumed by their frameworks or external tools rather than by ordinary TypeScript imports. Enabling entry-export checks currently creates unknown-symbol noise for those externally consumed surfaces. Re-enable it only when the framework entry contracts can be modeled without false positives; this decision is a zero-debt follow-up, not a suppression.

## Analysis configuration

The configuration enables:

- `private-type-leak`, stale suppressions, and missing suppression reasons as errors.
- Loose duplication plus advisory near-duplicate detection with `minLines: 8`, `minTokens: 60`, `minOccurrences: 2`, and import wiring ignored. The reviewed `ignoredClones` list is keyed by fingerprint and current occurrence count, so content or count changes report again.
- Health thresholds of cyclomatic 20, cognitive 15, CRAP 30, and unit size 60.
- Istanbul coverage from `coverage/coverage-final.json` for CRAP and coverage-gap analysis.
- Five explicit zones: Convex backend, app routes, components, shared library, and i18n. The generated Convex API is excluded from analysis entirely (see below), so it is no longer a zone. The rules prevent i18n from importing application code and keep backend/framework direction explicit. Boundary inspection reports zero violations.
- Boundary coverage for every matched file. Only the named tool/config files are allowed to remain unmatched because they are not runtime modules.

The remaining exclusions are narrow and intentional:

- `scripts/**` contains tooling surfaces, not application entry points.
- `convex/_generated/**` is machine-written by `convex codegen` and regenerated wholesale; inline annotations there would not survive regeneration, so the generated bindings are excluded from analysis entirely.
- `src/components/ui/*.tsx` exports are the generated-style shadcn component surface and are consumed by convention.
- `@edge-runtime/vm` is a provider/runtime dependency; `tailwindcss` is consumed by the build pipeline; `react-doctor` and `shadcn` are CLI dev tools.

## Initial zero-debt status and dispositions

Full-repository probes on the stack tip (Fallow 3.20.0, 302 tests):

- Dead code: **0 findings** (`dead-code --type-aware --fail-on-issues` exits 0). The adoption-era backlog — 48 unused files, 1 unused export, 2 unused types, 37 private-type leaks, 3 unused dependencies — is fully retired.
- Duplication: **0 unreviewed clone groups**; `dupes --mode semantic --near --threshold 5e-324 --fail-on-issues` exits 0 with only individually reviewed fingerprint/count exceptions.
- Health: score **79/100 (grade B)**, `health --type-aware --coverage … --fail-on-issues` exits 0 with no function above thresholds.
- Boundaries: five zones, zero violations.
- Suppressions: zero suppressions, zero stale suppressions.
- Vitest: 37 files, 302 tests; Istanbul matches 617 of 1,434 functions.

Dispositions for the advisory surfaces named in #313's exit criterion 5:

- Security candidates: the two open-redirect candidates in `src/app/landing-page-content.tsx` were **resolved** — post-create/join navigation validates the server/lobby code against the lobby-code shape and navigates via `router.push` instead of assigning `window.location.href`. `fallow security` now reports zero items.
- Coverage gaps: the CRAP gate forces coverage wherever untested complexity breaches the health thresholds (the game hot paths decomposed in this stack all carry render suites); remaining uncovered files are UI shells, generated bindings, and config entry points where behavior is pinned by type-aware analysis. Coverage-gap findings stay `off` in rules because the CRAP gate is the enforcement surface.
- Duplication dispositions: one genuine repeated range-normalization block was refactored; the remaining 25 stable groups are individually fingerprinted below because extraction would reduce clarity or discard intentional fixture/design-token structure. A changed clone body or occurrence count is intentionally unreviewed and blocks until reclassified.

### Reviewed-clone ledger (v3)

`duplicates.ignoredClones` is Fallow's official reviewed-clone list, not a baseline.
The table records the sixteen keys carried over from the v3 review. See the
4.0.0 adoption notes above for their current dispositions. The settings-validator consolidation retired `dup:569d2cc6:2` by
sharing one backend validator between schema and API. Changed content or
occurrence counts must be reviewed again; do not
regenerate this list merely to make a gate pass.

| Reviewed key     | Locations                                                                                                                                                                                                      | Review reason                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `dup:00e1ba20:2` | `src/components/ui/skeletons.tsx:76-89`, `src/components/ui/skeletons.tsx:91-111`                                                                                                                              | Distinct loading-state compositions intentionally repeat skeleton structure.                    |
| `dup:17900347:7` | `src/app/globals.css:56-63`, `src/app/globals.css:64-71`, `src/app/globals.css:72-79`, `src/app/globals.css:83-90`, `src/app/globals.css:94-101`, `src/app/globals.css:102-109`, `src/app/globals.css:114-121` | Distinct design tokens intentionally repeat theme declaration and mapping structure.            |
| `dup:f9db1a25:2` | `src/app/globals.css:10-27`, `src/app/globals.css:28-45`                                                                                                                                                       | Distinct design tokens intentionally repeat theme declaration and mapping structure.            |
| `dup:0ac88ddf:2` | `src/app/globals.css:55-74`, `src/app/globals.css:93-112`                                                                                                                                                      | Distinct design tokens intentionally repeat theme declaration and mapping structure.            |
| `dup:4aec9a2c:2` | `src/app/globals.css:56-82`, `src/app/globals.css:94-107`                                                                                                                                                      | Distinct design tokens intentionally repeat theme declaration and mapping structure.            |
| `dup:037cfe24:3` | `src/components/ui/skeletons.tsx:113-124`, `src/components/ui/skeletons.tsx:143-160`, `src/components/ui/skeletons.tsx:162-182`                                                                                | Distinct loading-state compositions intentionally repeat skeleton structure.                    |
| `dup:74ee6e0c:2` | `src/components/ui/card.tsx:23-55`, `src/components/ui/card.tsx:59-88`                                                                                                                                         | UI primitives retain distinct slot and forwarding wrappers.                                     |
| `dup:e19c3ce8:2` | `src/components/ui/dialog.tsx:97-129`, `src/components/ui/progress.tsx:41-66`                                                                                                                                  | UI primitives retain distinct slot and forwarding wrappers.                                     |
| `dup:550f178f:2` | `src/components/ui/card.tsx:17-45`, `src/components/ui/card.tsx:53-75`                                                                                                                                         | UI primitives retain distinct slot and forwarding wrappers.                                     |
| `dup:407c8433:2` | `convex/rounds.ts:94-106`, `convex/rounds.ts:162-175`                                                                                                                                                          | Distinct backend operations retain their own lifecycle guards, validation, and database writes. |
| `dup:7dc45697:2` | `src/components/ui/dialog.tsx:97-120`, `src/components/ui/progress.tsx:19-42`                                                                                                                                  | UI primitives retain distinct slot and forwarding wrappers.                                     |
| `dup:f90e8df4:2` | `src/components/ui/skeletons.tsx:137-151`, `src/components/ui/skeletons.tsx:156-170`                                                                                                                           | Distinct loading-state compositions intentionally repeat skeleton structure.                    |
| `dup:3f3c0fc5:2` | `convex/games.ts:261-269`, `convex/games.ts:321-329`                                                                                                                                                           | Distinct backend operations retain their own lifecycle guards, validation, and database writes. |
| `dup:1592b763:2` | `convex/rounds.ts:13-29`, `convex/tracks.ts:73-89`                                                                                                                                                             | Distinct backend operations retain their own lifecycle guards, validation, and database writes. |
| `dup:685b72e7:2` | `convex/rounds.ts:70-81`, `convex/rounds.ts:170-181`                                                                                                                                                           | Distinct backend operations retain their own lifecycle guards, validation, and database writes. |
| `dup:4001ac65:2` | `convex/games.ts:194-207`, `convex/games.ts:605-618`                                                                                                                                                           | Distinct backend operations retain their own lifecycle guards, validation, and database writes. |

### Historical reviewed clone groups

The historical tables are retained for provenance; the versioned refreshes below
supersede their keys. The latest refresh lists retired keys explicitly.

The list below is the complete pair-level result from Fallow 3.20.0 with semantic and near detection enabled. The count suffix is part of each reviewed key; adding an instance or changing the normalized content creates a new finding.

| Fingerprint               | Count | Review reason                                                               |
| ------------------------- | ----: | --------------------------------------------------------------------------- |
| `dup:80dd416f`            |     4 | Light and dark theme tokens intentionally share CSS declaration structure.  |
| `dup:bd1723a3`            |     5 | Light and dark theme tokens intentionally share CSS declaration structure.  |
| `dup:e03487a3`            |     2 | Light and dark theme tokens intentionally share CSS declaration structure.  |
| `dup:c77b3abb6f87acd9-8`  |     2 | Typed test factories intentionally mirror collection result adapters.       |
| `dup:c75cbecd`            |     2 | Typed test factories intentionally mirror collection result adapters.       |
| `dup:496d9440`            |     2 | Typed test factories intentionally mirror single-record query adapters.     |
| `dup:c77b3abb6f87acd9-11` |     3 | Typed test factories intentionally mirror single-record lookup adapters.    |
| `dup:c77b3abb6f87acd9-2`  |     2 | Typed test factories intentionally mirror single-record lookup adapters.    |
| `dup:c77b3abb6f87acd9-3`  |     2 | Typed test factories intentionally mirror lobby setup and lookup data.      |
| `dup:4b86aae9`            |     2 | Typed test factories intentionally mirror single-record lookup adapters.    |
| `dup:c77b3abb6f87acd9-14` |     2 | Typed test factories intentionally mirror single-record query adapters.     |
| `dup:9ced35c1`            |     2 | Typed test factories intentionally mirror single-record query adapters.     |
| `dup:c77b3abb6f87acd9-16` |     2 | Typed test factories intentionally mirror single-record lookup adapters.    |
| `dup:68751c8d`            |     3 | Skeleton components intentionally repeat loading-state composition.         |
| `dup:00e1ba20`            |     2 | Skeleton components intentionally repeat loading-state composition.         |
| `dup:c77b3abb6f87acd9-7`  |     2 | Skeleton components intentionally repeat loading-state composition.         |
| `dup:c77b3abb6f87acd9-6`  |     2 | Generated-style card primitives intentionally repeat slot wrappers.         |
| `dup:c77b3abb6f87acd9-4`  |     2 | Generated-style card primitives intentionally repeat slot wrappers.         |
| `dup:c77b3abb6f87acd9-13` |     2 | Generated-style UI primitives intentionally repeat forwarding wrappers.     |
| `dup:c77b3abb6f87acd9-10` |     2 | Generated-style UI primitives intentionally repeat forwarding wrappers.     |
| `dup:c77b3abb6f87acd9-5`  |     2 | Betting mutations intentionally repeat distinct validated database writes.  |
| `dup:c77b3abb6f87acd9-1`  |     3 | Betting and round mutations intentionally repeat distinct lifecycle checks. |
| `dup:c77b3abb6f87acd9-9`  |     2 | Round mutations intentionally repeat distinct phase validations.            |
| `dup:c77b3abb6f87acd9-15` |     2 | Round and bet handlers intentionally combine distinct game reads.           |
| `dup:c77b3abb6f87acd9-12` |     2 | Lobby and schema declarations intentionally mirror record fields.           |

Six further groups were reviewed when Fallow 3.34.0 stopped filtering copied blocks inside object-literal arguments and callback-bearing method chains. The block behind each pair is unchanged pre-existing code that the older filter simply skipped; extraction was declined because a shared helper would have to take the differing outcome messages or phase literals as parameters, which reads worse than the repetition it removes.

| Fingerprint    | Count | Review reason                                                                      |
| -------------- | ----: | ---------------------------------------------------------------------------------- |
| `dup:8cb5faaf` |     3 | Lobby membership lookups intentionally repeat the session-scoped player query.     |
| `dup:871cad5f` |     2 | Lobby membership lookups intentionally repeat the session-scoped player query.     |
| `dup:38c2a012` |     2 | Host transfer intentionally repeats the same membership lookup twice.              |
| `dup:3f3c0fc5` |     2 | Track deal and first-round seeding intentionally share the draw-and-pick steps.    |
| `dup:3951da88` |     2 | Read-only queries intentionally repeat the lobby → game → round null guard chain.  |
| `dup:685b72e7` |     2 | Round mutations intentionally repeat phase and turn-player guards with own errors. |

### 3.42.0 reviewed clone refresh

These entries supersede the corresponding historical fingerprints above. Each
pair still has exactly two occurrences; the config replaces only these seven
keys rather than regenerating the allowlist. Locations are the 3.42.0 spans.

| Previous fingerprint         | Current fingerprint | Count | Reviewed locations and reason                                                                                                                                                                                                           |
| ---------------------------- | ------------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dup:3c73ba2e`               | `dup:0a132f27`      |     2 | `convex/bets.ts:122-145,159-182`: lock-in and cancellation repeat betting/player guards but retain operation-specific errors and writes.                                                                                                |
| `dup:776f017f`               | `dup:91240e15`      |     2 | `convex/test/factories/games.ts:144-164`, `players.ts:129-149`: typed single-record test adapters retain collection-specific IDs and result types.                                                                                      |
| `dup:38c2a012`               | `dup:e613a573`      |     2 | `convex/lobbies.ts:102-113,298-320`: join and host transfer repeat session-scoped membership lookup with different preceding guards and subsequent checks. This corrects the older ledger's description of both sites as host transfer. |
| `dup:cc5cd00c`               | `dup:569d2cc6`      |     2 | `convex/lobbies.ts:185-199`, `convex/schema.ts:14-30`: mutation and schema validators intentionally mirror lobby settings fields.                                                                                                       |
| `dup:3951da88`               | `dup:1592b763`      |     2 | `convex/rounds.ts:13-29`, `convex/tracks.ts:73-89`: read-only queries retain the lobby → game → round null guards before different projections.                                                                                         |
| `dup:79167fa1`               | `dup:f90e8df4`      |     2 | `src/components/ui/skeletons.tsx:137-151,156-170`: betting and results skeletons share a card layout but differ in loading-state composition.                                                                                           |
| `dup:d998b0f0`               | `dup:acff5a98`      |     2 | `convex/bets.ts:66-74`, `convex/rounds.ts:65-73`: bet preview and placement preview share Convex arguments/session/game reads before distinct validations and writes.                                                                   |
| Previously inline-suppressed | `dup:1dbd0da0`      |     2 | `convex/games.ts:193-208,605-620`: `start` and `playAgain` share host/session scaffolding but require different lobby statuses and error messages. Extraction would parameterize those lifecycle differences rather than clarify them.  |

The last group was previously covered by the broad span adjacent to
`convex/games.ts:180`. Tightened spans no longer reach that suppression.
The existing suppression still covers other scaffolding and remains non-stale;
the newly exposed pair is now explicitly count-locked in `ignoredClones`.
The standalone duplication gate hides 31 reviewed groups and reports zero
unreviewed groups at 3.42.0.

### Cycle policy

`circularDependencies.ignoreLazyImports` is enabled. `convex/test.setup.ts` exposes its convex-test modules through a lazy `import.meta.glob`, so the setup module holds an import edge to every `convex/*.test.ts` that reads `modules` from it. Those edges are load-on-demand, cannot initialize circularly, and only became visible once 3.34.0 applied the shared extglob rewrite to `import.meta.glob`. Ignoring lazy edges is the documented mechanism for that shape rather than a per-file suppression, so the rule stays on and the cycles are not enumerated one by one.

## CI and hooks

Pull requests use the reusable `.github/workflows/ci-reusable.yml`: `test:coverage`, one coverage artifact upload, the preserved Frog validation, and `fallow:full` in the authoritative `ci / ci` job. The normal failing `ci / Fallow feedback` job runs the official SHA-pinned Action on `ubuntu-latest`, consuming the artifact without any failure bypass. It can go red on findings, missing coverage, setup errors, or tool failures.

The hk configuration runs:

- pre-commit: Vite+ formatting and linting plus `vp run fallow:staged`. hk stashes unstaged edits so Fallow can audit against HEAD in the checkout with complete type-aware evidence and coverage;
- pre-push: normal checks, Next type generation, coverage tests, and the full zero-debt `vp run fallow:full` scan.

## Zero-debt status

All exit criteria from #313 are green and enforced:

```bash
vp run fallow:audit   # exit 0 (audit --gate all with fresh coverage)
vp run fallow:dead-code
vp run fallow:architecture
vp run fallow:dupes
vp run fallow:health
```

Representative failure probes (exit criterion 6), run before flipping hooks/CI to strict gates:

| Probe                       | Injected finding                    | Result |
| --------------------------- | ----------------------------------- | ------ |
| `vp run fallow:audit`       | unused file/export                  | exit 1 |
| `vp run fallow:dead-code`   | unused file/export                  | exit 1 |
| `vp run fallow:audit`       | forbidden i18n → component import   | exit 1 |
| `vp run fallow:dupes`       | new semantic clone                  | exit 1 |
| `vp run fallow:health`      | uncovered cyclomatic/CRAP violation | exit 1 |
| covered type-aware commands | broken configured test project      | exit 1 |
| `vp run fallow:full`        | each applicable finding above       | exit 1 |

During the migration, the standalone probes were also observed failing on the real inherited debt as each category was driven to zero (dead-code 91 → 0, health hotspots 42 → 0, duplication 102 → 0 unreviewed groups); per-PR evidence is in the #342–#348 PR descriptions.

`vp run fallow:full` chains the strict changed-code audit, dead-code, architecture, duplication, and health analyses. The hk pre-commit runs the staged-diff audit (`fallow:staged`, gate all), pre-push runs the covered full scan, and reusable CI runs it once per PR. The native PR feedback is audit-based with `gate: all`.

### 3.44.0 reviewed clone refresh

These dispositions supersede the corresponding historical entries. Reports were
compared with the allowlist disabled in a temporary config, on the same source
tree, using each version's semantic and near-duplicate detection.

| Previous key           | Current key      | Reviewed locations and reason                                                                                                                                                                                                           |
| ---------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dup:2606856d:6`       | `dup:17900347:7` | `src/app/globals.css:56-63,64-71,72-79,83-90,94-101,102-109,114-121`: light/dark semantic tokens intentionally repeat CSS declaration structure. The new token spans yield seven instances rather than six; no declarations were added. |
| `dup:e9c7fa61:3`       | `dup:037cfe24:3` | `src/components/ui/skeletons.tsx:113-124,143-160,162-182`: timeline, betting, and results skeletons retain distinct loading compositions.                                                                                               |
| `dup:1dbd0da0:2`       | `dup:4001ac65:2` | `convex/games.ts:195-208,607-620`: start/restart retain different lifecycle guards and errors; only clone boundaries change.                                                                                                            |
| Not detected in 3.43.2 | `dup:f9db1a25:2` | `src/app/globals.css:10-27,28-45`: theme-inline mappings intentionally repeat CSS variable declarations for distinct design tokens. Reviewed directly; this is not a replacement for the bet/round pair.                                |
| `dup:acff5a98:2`       | Retired          | `convex/bets.ts:66-74`, `convex/rounds.ts:65-73`: the preview pair is no longer reported by 3.44.0; no new allowance replaces it.                                                                                                       |

Six additional keys already matched no group in the unfiltered 3.43.2 report and
remain absent in 3.44.0. They are removed, not re-fingerprinted:
`dup:80dd416f:4`, `dup:bd1723a3:5`, `dup:e03487a3:2`,
`dup:68751c8d:3`, `dup:6f87acd9:2`, and `dup:531b7506:3`.
The other 27 live keys remain unchanged. All 31 configured keys match exactly
one current group and its occurrence count; no stale clone allowances remain.
