import path from "node:path";

import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    printWidth: 100,
    ignorePatterns: [
      ".agents/**",
      ".fallowrc.json",
      "blood/web/blood-dom.min.js",
      "convex/_generated/**",
      "fallow-*",
    ],
  },
  lint: {
    ignorePatterns: ["blood/web/blood-dom.min.js"],
    plugins: ["unicorn", "typescript", "oxc", "react", "vitest"],
    jsPlugins: [
      "@shadcn/lint",
      { name: "landmines", specifier: "@interfere/landmines" },
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
    ],
    options: {
      typeAware: true,
    },
    settings: {
      shadcn: {
        note: "See docs/agents/ui-stack.md for ChronoTunes UI tokens and approved exceptions.",
      },
    },
    overrides: [
      {
        // Primitive files own appearance; callers use variants, layout, and contracts.
        files: ["src/components/ui/**"],
        rules: {
          "shadcn/no-restyle": "off",
          "shadcn/no-arbitrary-values": "off",
          "shadcn/require-static-classes": "off",
        },
      },
      {
        files: ["convex/**/*.ts"],
        excludeFiles: ["convex/**/*.test.ts", "convex/test/**", "convex/host_disconnect.ts"],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            {
              property: "field",
              message:
                "A database filter reads the whole table and reruns on every write to it. Use withIndex.",
            },
          ],
        },
      },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "landmines/no-test-doubles": "error",
      "landmines/strict-msw": "error",
      "landmines/no-fixed-sleep": "error",
      "landmines/no-unsignaled-poll": "error",
      "landmines/no-flake-masking": "error",
      "landmines/test-file-names": "error",
      "shadcn/no-restyle": [
        "error",
        {
          allow: ["layout"],
          contracts: [
            {
              pattern: "^Card$",
              allow: ["layout", "spacing", "color", "effects", "motion"],
            },
            { pattern: "^CardContent$", allow: ["layout", "spacing"] },
            { pattern: "^CardTitle$", allow: ["layout", "spacing"] },
            { pattern: "^DialogTitle$", allow: ["layout", "spacing"] },
            { pattern: "^InputOTPSlot$", allow: ["layout", "typography"] },
          ],
        },
      ],
      "shadcn/no-raw-colors": "error",
      "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
      "shadcn/no-inline-styles": "error",
      "shadcn/require-static-classes": "error",
      "shadcn/no-unknown-classes": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-type-assertion": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      // React Compiler correctness (recommended preset)
      "react/error-boundaries": "error",
      "react/globals": "error",
      "react/immutability": "error",
      "react/incompatible-library": "error",
      "react/preserve-manual-memoization": "error",
      "react/purity": "error",
      "react/refs": "error",
      "react/set-state-in-effect": "error",
      "react/set-state-in-render": "error",
      "react/static-components": "error",
      "react/use-memo": "error",
      "react/void-use-memo": "error",
      // React Compiler restriction
      "react/unsupported-syntax": "error",
      "react/invariant": "error",
      "react/rule-suppression": "error",
      "react/syntax": "error",
      "react/todo": "error",
      // React Compiler perf
      "react/no-deriving-state-in-effects": "error",
      // React Compiler suspicious
      "react/capitalized-calls": "error",
      "react/exhaustive-effect-dependencies": "error",
      "react/hooks": "error",
      "react/memo-dependencies": "error",
      // Vitest correctness & hygiene (0 existing violations)
      "vitest/no-conditional-tests": "error",
      "vitest/no-focused-tests": "error",
      "vitest/no-disabled-tests": "error",
      "vitest/no-standalone-expect": "error",
      "vitest/valid-describe-callback": "error",
      "vitest/valid-expect": ["error", { alwaysAwait: true }],
      "vitest/valid-expect-in-promise": "error",
      "vitest/no-identical-title": "error",
      "vitest/no-test-prefixes": "error",
      "vitest/no-test-return-statement": "error",
      "vitest/no-import-node-test": "error",
      "vitest/no-commented-out-tests": "error",
      "vitest/require-awaited-expect-poll": "error",
      "vitest/hoisted-apis-on-top": "error",
      "vitest/prefer-to-have-length": "error",
      "vitest/prefer-to-contain": "error",
      "vitest/prefer-to-be": "error",
      "vitest/prefer-comparison-matcher": "error",
      "vitest/prefer-called-once": "error",
      "vitest/prefer-strict-equal": "error",
      "vitest/prefer-strict-boolean-matchers": "error",
      "vitest/require-to-throw-message": "error",
      "vitest/no-conditional-expect": "error",
      "vitest/valid-title": "error",
      // Configurable Vitest rules aligned with project standards
      "vitest/consistent-vitest-vi": ["error", { fn: "vi" }],
      "vitest/consistent-test-filename": ["error", { pattern: ".*\\.test\\.[tj]sx?$" }],
      "vitest/max-nested-describe": ["error", { max: 2 }],
      "vitest/expect-expect": [
        "error",
        { assertFunctionNames: ["expect", "assert", "expectTypeOf", "assertType"] },
      ],
      "vitest/prefer-lowercase-title": ["error", { ignore: ["describe"] }],
      "vitest/prefer-import-in-mock": ["error", { fixable: false }],
      "vitest/consistent-each-for": "error",
      // Evaluated configurable Vitest rules deliberately disabled per docs/agents/testing.md
      // Rejects workflow testing ("fewer, longer tests") in favor of artificial 1-assertion fragmentation
      "vitest/max-expects": "off",
      // ChronoTunes prefers flat suites with top-level test(...) over mandatory describe blocks
      "vitest/require-top-level-describe": "off",
      // afterEach is necessary for cleanup; factory helpers preferred over beforeEach for setup
      "vitest/no-hooks": "off",
      // Mixed usage (test for top-level/Convex, it inside describe) currently permitted
      "vitest/consistent-test-it": "off",
      // Niche/specialized rules kept off
      "vitest/prefer-expect-assertions": "off",
      "vitest/no-large-snapshots": "off",
      "vitest/prefer-snapshot-hint": "off",
      "vitest/no-restricted-matchers": "off",
      "vitest/no-restricted-vi-methods": "off",
      "vitest/require-hook": "off",
      "vitest/require-mock-type-parameters": ["error", { checkImportFunctions: true }],
    },
  },
  test: {
    coverage: {
      reporter: ["text", "json"],
    },
    maxWorkers: 2,
    projects: [
      // Project for React component tests (jsdom environment)
      {
        resolve: {
          alias: {
            "@/convex": path.resolve(import.meta.dirname, "convex"),
            "@": path.resolve(import.meta.dirname, "src"),
          },
        },
        test: {
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}", "components/**/*.test.{ts,tsx}"],
          name: "react",
          pool: "vmThreads",
          server: { deps: { inline: ["next-intl"] } },
          setupFiles: ["./vitest.setup.ts"],
        },
      },
      // Project for Convex function tests (edge-runtime environment)
      {
        test: {
          environment: "edge-runtime",
          include: ["convex/**/*.test.ts"],
          name: "convex",
          pool: "threads",
          server: { deps: { inline: ["convex-test"] } },
        },
      },
      // Project for Node.js script tests
      {
        test: {
          environment: "node",
          include: ["scripts/**/*.test.ts"],
          name: "scripts",
        },
      },
    ],
  },
});
