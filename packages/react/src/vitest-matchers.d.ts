import type {} from "@testing-library/jest-dom/vitest"
import type { AxeMatchers } from "vitest-axe"

// vitest-axe 0.1.0 still augments the legacy `Vi` namespace; Vitest 5 reads matchers from the "vitest" module.
declare module "vitest" {
  interface Assertion<T> extends AxeMatchers {}
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}
