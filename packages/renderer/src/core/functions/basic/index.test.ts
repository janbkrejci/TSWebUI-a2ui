import { describe, expect, it } from "vitest"
import { BASIC_FUNCTIONS, createBasicFunctionRegistry } from "./index"

/** The basic catalog functions listed in architecture.md §1.9. */
const SPEC_NAMES: readonly string[] = [
  "required",
  "regex",
  "length",
  "numeric",
  "email",
  "formatString",
  "formatNumber",
  "formatCurrency",
  "formatDate",
  "pluralize",
  "openUrl",
  "and",
  "or",
  "not",
]

describe("createBasicFunctionRegistry", () => {
  it("contains exactly the basic functions of architecture §1.9", () => {
    const names = [...createBasicFunctionRegistry().names()].sort()
    expect(names).toEqual([...SPEC_NAMES].sort())
    expect(names).toHaveLength(14)
  })

  it("resolves every basic function by its name", () => {
    const registry = createBasicFunctionRegistry()
    for (const name of SPEC_NAMES) {
      expect(registry.has(name), name).toBe(true)
      expect(registry.get(name)?.name, name).toBe(name)
    }
  })

  it("lists every function once", () => {
    expect(new Set(BASIC_FUNCTIONS.map((fn) => fn.name)).size).toBe(BASIC_FUNCTIONS.length)
  })

  it("returns a fresh registry on each call", () => {
    expect(createBasicFunctionRegistry()).not.toBe(createBasicFunctionRegistry())
  })
})
