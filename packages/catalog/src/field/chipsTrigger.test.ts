import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { cn } from "../lib/cn"
import { CHIPS_TRIGGER_CLASS } from "./chipsTrigger"

// jsdom has no layout: the heights are measured by the showcase's browser proof `e2e/layout.ts`.
describe("CHIPS_TRIGGER_CLASS", () => {
  it("keeps the minimum height and a padding that follows --control-height", () => {
    const classes = cn(CHIPS_TRIGGER_CLASS, "justify-between").split(" ")
    expect(classes).toContain("min-h-control")
    const paddings = classes.filter((c) => /^p[ytb]?-/.test(c))
    expect(paddings).toHaveLength(1)
    expect(paddings[0]).toContain("min(0.375rem,")
    expect(paddings[0]).toContain("var(--control-height)")
  })

  it.each(["MultiSelect", "ChoicePicker", "RelationshipPicker"])("is the trigger of %s", (name) => {
    const file = join(import.meta.dirname, "../components", name, `${name}.tsx`)
    const source = readFileSync(file, "utf8")
    expect(source).toMatch(/\bCHIPS_TRIGGER_CLASS,/)
    expect(source).not.toContain("min-h-control")
  })
})
