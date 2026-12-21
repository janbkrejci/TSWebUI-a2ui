import { defineConfig } from "vitest/config"

const jsdomSetup = ["./vitest.setup.ts"]

// jsdom render tests take at most about 1.5 s idle (Table R5 sets its own 60 s). Under load from
// parallel worktrees (load average 5-9 on 8 CPUs) single tests in arbitrary files went past 15 s.
// 30 s is still about 20x the slowest idle test, so real hangs still fail.
const jsdomTestTimeout = 30_000

// Hooks such as beforeEach renders, the act-settle guard in vitest.setup.ts (30 s limit) and the
// Table body guard (25 s limit, 30 s hook timeout) need more than vitest's 10 s hook default
// under load; 35 s covers the longest of them plus 5 s.
const jsdomHookTimeout = 35_000

// Catalog tests that depend on fresh module state: vi.mock (Window.rnd), a lazy chunk not yet
// loaded (LazyWindow), a warn-once memo (Row and Column share the malformed-weight warning).
const catalogIsolated = [
  "packages/catalog/src/components/Window/Window.rnd.test.tsx",
  "packages/catalog/src/components/Window/LazyWindow.test.tsx",
  "packages/catalog/src/components/Row/Row.test.tsx",
  "packages/catalog/src/components/Column/Column.test.tsx",
]

export default defineConfig({
  test: {
    // Under full-suite load the default (all cores minus one) overloads the machine: jsdom
    // renders with v8 coverage went past the 15 s timeout and forks workers failed to start
    // ("Timeout waiting for worker to respond"). Half the cores keeps verify stable.
    maxWorkers: "50%",
    projects: [
      {
        test: {
          name: "protocol",
          environment: "node",
          include: [
            "packages/protocol/src/**/*.test.ts",
            "packages/protocol/test/**/*.test.ts",
            // Guide checks: A2UI examples and file links in tswebui-docs.
            "tswebui-docs/guide/**/*.test.ts",
          ],
        },
      },
      {
        test: {
          name: "schemas",
          environment: "node",
          // The catalog-wide lint tables take about 1 s idle and went past vitest's 5 s default
          // under full-suite coverage load.
          testTimeout: 30_000,
          include: ["packages/schemas/src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "renderer-core",
          environment: "node",
          include: [
            // Top-level renderer files (package entry); React code lives in src/react.
            "packages/renderer/src/*.test.ts",
            "packages/renderer/src/core/**/*.test.ts",
            "packages/renderer/test/**/*.test.ts",
          ],
        },
      },
      {
        test: {
          name: "renderer-react",
          environment: "jsdom",
          setupFiles: jsdomSetup,
          testTimeout: jsdomTestTimeout,
          hookTimeout: jsdomHookTimeout,
          include: ["packages/renderer/src/react/**/*.test.{ts,tsx}"],
        },
      },
      {
        test: {
          name: "catalog",
          environment: "jsdom",
          // Files in one worker share the module cache: re-importing the catalog per file was
          // about half of this project's time. vitest.setup.ts cleans the DOM after each test.
          // Files that need their own module instances run in catalog-isolated.
          isolate: false,
          setupFiles: jsdomSetup,
          testTimeout: jsdomTestTimeout,
          hookTimeout: jsdomHookTimeout,
          include: [
            "packages/catalog/src/**/*.test.{ts,tsx}",
            "packages/catalog/test/**/*.test.{ts,tsx}",
          ],
          exclude: catalogIsolated,
        },
      },
      {
        test: {
          name: "catalog-isolated",
          environment: "jsdom",
          setupFiles: jsdomSetup,
          testTimeout: jsdomTestTimeout,
          hookTimeout: jsdomHookTimeout,
          include: catalogIsolated,
        },
      },
      {
        test: {
          name: "react",
          environment: "jsdom",
          setupFiles: jsdomSetup,
          testTimeout: jsdomTestTimeout,
          hookTimeout: jsdomHookTimeout,
          include: ["packages/react/src/**/*.test.{ts,tsx}"],
        },
      },
      {
        test: {
          name: "agent",
          environment: "node",
          include: ["packages/agent/src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "showcase",
          environment: "jsdom",
          setupFiles: jsdomSetup,
          testTimeout: jsdomTestTimeout,
          hookTimeout: jsdomHookTimeout,
          include: ["packages/showcase/src/**/*.test.{ts,tsx}"],
        },
      },
      {
        test: {
          // The development server of the showcase, started in node.
          name: "showcase-server",
          environment: "node",
          include: ["packages/showcase/test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "kit",
          environment: "node",
          include: ["scripts/kit/**/*.test.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html"],
      include: ["packages/*/src/**/*.{ts,tsx}"],
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/*.d.ts",
        // Not library code: component examples and test helpers are not measured.
        "**/examples/**",
        "**/testing/**",
        "**/test-support.{ts,tsx}",
        // _Probe is a test-only component; production discovery excludes it.
        "packages/{catalog,schemas}/src/components/_Probe/**",
      ],
      // Line thresholds from architecture.md §10.5, enforced. Each glob is
      // checked on the sum of its files (relative to the repo root), not per file.
      thresholds: {
        "packages/protocol/src/**": { lines: 95 },
        "packages/schemas/src/**": { lines: 80 },
        "packages/renderer/src/core/**": { lines: 90 },
        "packages/renderer/src/react/**": { lines: 85 },
        "packages/catalog/src/**": { lines: 80 },
        "packages/react/src/**": { lines: 85 },
        "packages/agent/src/**": { lines: 80 },
      },
    },
  },
})
