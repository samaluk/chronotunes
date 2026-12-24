# Testing

These guidelines adapt Kent C. Dodds' testing principles from Kody: https://github.com/kentcdodds/kody/blob/main/docs/contributing/testing-principles.md

Use the repository's existing commands and framework-specific setup; the principles below govern test design.

## Browser navigation tests

Run `vp run test:e2e:install` once, then `vp run test:e2e:build` and
`vp run test:e2e`. The test runner starts a production server on loopback port 33163.
Use the dedicated test build: it enables the `@next/playwright` testing API and
points Convex at loopback. Regular builds leave the testing API disabled.

The tests in `e2e/` check initial loading shells, prefetched navigation, locale
changes, and recovery after losing the network. Convex responses use a browser
WebSocket fixture, so these tests need no account, deployed backend, or catalog.
They verify the UI's behavior at the transport boundary, while Convex function
tests cover lobby mutations. They do not test Convex's service availability or
YouTube playback.

Use `instant()` to pause dynamic Next.js responses and assert the visible shell.
Wait for the destination URL inside its callback before asserting page content.
For an initial `page.goto()`, pass Playwright's `baseURL` to `instant()`. Offline
checks run against `next build` and `next start`, as development mode does not
represent production offline behavior. CI retains traces when a test fails.

## File locations

Tests live alongside source files:

```text
convex/lobbies.ts         -> convex/lobbies.test.ts
engine/rules/*.blood      -> engine/rules/rules_tests.blood
components/game/Timer.tsx -> components/game/Timer.test.tsx
```

## Convex function tests

```typescript
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "./_generated/api";
import schema from "./schema";

test("create lobby generates 6-char code", async () => {
  const t = convexTest(schema);
  const result = await t.mutation(api.lobbies.create, { displayName: "Host" });
  expect(result.code).toHaveLength(6);
});
```

## Component tests

```typescript
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { PlayerCard } from "./PlayerCard";

test("displays player name", () => {
  render(<PlayerCard player={{ displayName: "Alice", coins: 3 }} />);
  expect(screen.getByText("Alice")).toBeInTheDocument();
});
```

## Testing principles

- Choose the lightest test layer that can falsify the behavior. Escalate to integration or end-to-end tests only when the behavior genuinely depends on those boundaries.
- Prefer fewer, longer tests when multiple actions and assertions belong to one meaningful workflow.
- Treat each test like a manual tester's script: explicit setup, realistic actions, and all relevant assertions for the journey.
- Do not split one coherent flow merely to achieve one assertion per test. Multiple related assertions in one test are desirable (we reject arbitrary caps like `max-expects` in favor of complete workflow testing).
- Keep suites flat where practical. Prefer top-level `test(...)` over mandatory or deep `describe` nesting (`max-nested-describe` is capped at 2; `require-top-level-describe` is deliberately off).
- Avoid shared mutable setup in `beforeEach` that hides dependencies or forces `let` reassignments. Prefer inline setup or explicit factory helpers (`setup()`). Reserve `afterEach`/`afterAll` for essential teardown, server stops, and mock cleanup.
- Avoid shared mutable state between tests. If later assertions depend on the same rendered object, request, response, or state transition, they likely belong in the same test.
- Build helpers that return ready-to-use objects or fixtures instead of mutable globals.
- Keep test names behavior-focused, specific, and lowercase (e.g. `test("creates lobby ...")` or `it("renders error ...")`), while `describe` blocks name the component or unit (e.g. `describe("GameView", ...)`).
- Provide explicit TypeScript type parameters for all test mocks (e.g. `vi.fn<() => void>()`, `vi.importActual<typeof import("...")>("...")`) to avoid silent fallback to `any`.
- Test observable behavior and stable contracts rather than implementation details.
- Avoid tests that merely pin incidental copy, descriptions, warnings, or configuration strings. Prefer structured output or user-visible outcomes.
- Do not test guarantees already enforced by the type system unless runtime behavior adds something materially different.
- Keep tests deterministic and able to run offline where practical. Prefer local fakes and fixtures over live third-party services.
- Keep the bar high for slower integration and E2E tests; reserve them for important cross-boundary behavior and a small number of critical journeys.
- Prefer asserting meaningful intermediate states inside the broader workflow that causes them rather than isolated transition-only tests.
- Add regression tests when the failure is plausible to recur or the affected workflow is important enough to justify ongoing maintenance.
- Use async/await for asynchronous tests; avoid done callbacks.
- Do not use `.only` or `.skip` in committed code.

## Review heuristic

Before adding a new test, ask:

1. What behavior could this test falsify?
2. Is there a lighter test layer that can prove the same thing honestly?
3. Does this assertion belong to an existing workflow test?
4. Am I testing behavior, or merely pinning implementation detail or prose?
5. Will this test remain useful enough to justify its maintenance and runtime cost?

## Landmines testing guardrails

Oxlint registers the unified `@interfere/landmines` plugin and explicitly enables
the six `landmines/` rules listed below as errors. No Landmines preset is enabled.
Playwright runs without retries locally and in CI, so a passing rerun cannot
hide a failure. The CI browser-test step enforces a five-minute suite limit.

The original adoption backlog was **128 violations across 26 files**:

| Rule                           | Violations | Files |
| ------------------------------ | ---------: | ----: |
| `landmines/no-test-doubles`    |        128 |    26 |
| `landmines/strict-msw`         |          0 |     0 |
| `landmines/no-fixed-sleep`     |          0 |     0 |
| `landmines/no-unsignaled-poll` |          0 |     0 |
| `landmines/no-flake-masking`   |          0 |     0 |
| `landmines/test-file-names`    |          0 |     0 |

Follow-up work is tracked in [#688](https://github.com/samaluk/chronotunes/issues/688).

Rules with per-file exact-count allowlists (`strict-msw`, `no-fixed-sleep`, `no-unsignaled-poll`,
and `no-flake-masking`) start clean, so no allowances are needed. When violations
fall below an allowance, the rule reports a stale count until the config is updated.

`no-test-doubles` supports per-file exact-count allowlists as of Landmines
0.5.0. This repo uses narrow `oxlint-disable-next-line` directives marked
`TODO(landmines)` to identify individual test doubles. Remove each directive
when replacing that test double with real behavior. The filename rule starts
clean after renaming the browser fixture to `e2e/convex.fixture.ts`; it has no
suppressions.
