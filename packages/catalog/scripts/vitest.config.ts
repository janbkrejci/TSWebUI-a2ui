import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

/** Tests of the catalog snapshot scripts (run by `pnpm catalog:check` and `pnpm verify`). */
export default defineConfig({
  test: {
    name: "catalog-scripts",
    root: fileURLToPath(new URL(".", import.meta.url)),
    environment: "node",
    include: ["**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
