# Commands

Use `pnpm install` to install dependencies. With no global Vite+ CLI, use `pnpm exec vp`
for any `vp` command below.

## Development

```bash
pitchfork start --group dev  # Start Convex and Next.js
pitchfork stop --group dev   # Stop both daemons
vp run convex:seed           # Seed the local demo catalog
vp run convex:dashboard      # Open the Convex dashboard
```

Pitchfork runs `vp run dev` and `vp run convex:dev`. Use those commands to run either
daemon in the foreground. The Convex daemon watches for function changes and
pushes them automatically. For a one-shot push to the configured dev deployment,
stop the local stack with `pitchfork stop --group dev`, then run `vp run convex:push`.
To switch from Convex Cloud to a local deployment, run `vp exec convex deployment select local`
before starting the daemons.

## Rules engine

The game rules are written in [Blood](https://github.com/anomalyco/blood) and compiled to a
committed WebAssembly module, so installing, testing and deploying the app need no Blood toolchain.
Both commands need [mise](https://mise.jdx.dev). They install the toolchain pinned in
`engine/toolchain/mise.lock` into `~/.cache/chronotunes`, apart from your other tools.

```bash
vp run engine:test          # Check the rules and explore every line of play in small games
vp run engine:build         # Rebuild engine/bridge/engine_wasm.ts after changing engine/rules
```

A test fails when the committed module is older than its sources. macOS and Linux builds differ by a
few bytes, so CI rebuilds the module and reruns the Convex tests instead of comparing files.

## Linting and formatting

```bash
vp check                    # Check formatting and type-aware lint rules
vp check --fix              # Apply safe lint fixes and format
vp lint --print-config      # Print the resolved lint configuration
```

## Fallow zero-debt gate

```bash
# Canonical gate surface
vp run fallow              # Bare CLI passthrough
vp run fallow:staged       # Audit against HEAD with gate all
vp run fallow:audit        # Covered changed-code audit, gate all
vp run fallow:full         # Audit + dead-code + architecture + duplication + health

# Standalone blocking analyzers
vp run fallow:dead-code     # Full-repository dead-code probe
vp run fallow:architecture # Full-repository cycle, boundary, and policy probe
vp run fallow:dupes         # Duplication gate with advisory near-clone details
vp run fallow:health        # Complexity and coverage-aware health probe

# Inspection utilities
vp run fallow:config        # Show the resolved repository configuration
vp run fallow:recommend     # Review configuration recommendations
vp run fallow:status        # Verify the type-aware companion and protocol
vp run fallow:security      # Unverified security candidates for human review
vp run fallow:suppressions  # Suppression and stale-suppression inventory
```

See [docs/fallow.md](../fallow.md) for gate semantics, dispositions, CI workflows, and configuration. Each gate fails on enforced findings. There are no baselines or regression scripts. Run `vp run test:coverage` before `vp run fallow:full` so its audit and health legs consume fresh Istanbul output. The pull-request workflow feeds that same report to the official pinned Fallow Action's `audit --gate all` run for native summary, Check Run, and review-comment feedback.

## Type generation

```bash
vp run next:typegen           # Generate Next.js types
vp run convex:typegen         # Generate Convex types
```

## Testing

```bash
vp test                     # Run all unit and integration tests
vp test <file>              # Run a single test file
vp test <pattern>           # Run tests matching pattern
vp test watch               # Watch mode
```

## Workflow support

```bash
vp run friction:check       # Validate the unresolved friction inbox
```

## Git hooks (hk)

```bash
mise install                 # Install the pinned tools
hk install --global --mise   # Install global hooks using each repository's pinned hk
hk validate                  # Validate the Pkl configuration
hk check --all               # Check all repository files without modifying them
hk fix --all                 # Fix all repository files
hk run pre-commit --all      # Exercise the configured pre-commit hook
mise run actionlint          # Validate GitHub Actions workflows
```

When upgrading an existing checkout, run both `mise install` and `hk install --global --mise`
to replace any launcher still pointing directly to hk v1. Installing a new version alone does
not rewrite existing hooks.

Pre-commit runs `vp fmt` and `vp lint` on staged files, stashes unstaged edits,
and stages fixes. It also runs the staged Fallow and React Doctor gates. The
commit-msg hook checks Conventional Commit formatting. Pre-push runs the
full checks and a changed-code React Doctor scan, with fresh coverage for Fallow.
With hk v2, `hk fix` leaves fixes unstaged for review. Use `hk fix --all --stage` to
stage them explicitly. Keep the hk version in `mise.toml` and both package imports in
`hk.pkl` aligned.

## Before submitting (must pass)

```bash
vp run convex:typegen        # Requires the local Convex daemon
hk run pre-push </dev/null   # Format, lint, types, tests with coverage, Fallow and React Doctor
hk check --all               # Also rejects lint warnings
vp run build
vp run test:e2e:install      # Once per Playwright browser version
vp run test:e2e:build
vp run test:e2e
```

## CI runners

All jobs under **.github/workflows/** run on GitHub-hosted `ubuntu-latest` runners.
No repository runner variables are required.

## Isolated multiplayer journey

Use a disposable local Convex deployment on `127.0.0.1:37853` with the current functions.
Start with an empty database. Import four fictional tracks with years 1963, 1981, 1999
and 2018, titles Fiction 0 through Fiction 3, artist Cloud Count and the literal playback
identifier `unavailable`. The test creates rooms and players on that instance.

```bash
PLAYWRIGHT=1 NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:37853 vp run build
PLAYWRIGHT=1 NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:37853 vp run start --hostname 127.0.0.1 --port 37856
# In a second terminal
vp run test:round --list    # One multiplayer journey and five recovery journeys
vp run test:round
```

The Playwright build replaces the media SDK. The journey blocks external requests
and uses only the loopback fixture. Three browser profiles exercise a reload,
declining and previewing again, a contested slot, reveal, catalog exhaustion,
rematch and host departure.

Each recovery fixture waits for both players’ first heartbeats before closing
the host tab in the lobby, during placement, with a preview or locked bet, or
on the standings. The public transfer mutation sets up each role
after a random deal. Allow up to 105 seconds for presence expiry and automatic
transfer. Setup ends with the first guest heartbeat sent after the announced
deadline. Each test checks the successor's control, even if the deadline
never clears. During play the survivor resolves the round and places again before
the former host returns as a guest. The header shows a fresh betting window
when placement is confirmed after takeover. Reloading or changing hosts
during betting keeps the original deadline. The clock allows overtime bets.
On the standings the survivor starts a rematch while the previous host stays
offline.

The ordinary navigation suite uses its own in-process socket fixture and does
not need a deployment.
