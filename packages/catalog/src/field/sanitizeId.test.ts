import { describe, expect, it } from "vitest"
import { fieldDomIds, sanitizeId } from "./sanitizeId"

describe("sanitizeId", () => {
  it("replaces non-alphanumerics, collapses runs and trims the edges", () => {
    expect(sanitizeId("a.b  c")).toBe("a-b-c")
    expect(sanitizeId("--x--")).toBe("x")
    expect(sanitizeId("user/name[0]")).toBe("user-name-0")
  })
})

describe("fieldDomIds", () => {
  it("derives control, label and message ids", () => {
    expect(fieldDomIds("s1", "name", "")).toEqual({
      control: "a2ui-s1-name",
      label: "a2ui-s1-name-label",
      message: "a2ui-s1-name-message",
    })
  })

  it("includes the template scope", () => {
    const item = fieldDomIds("s1", "name", "/rows/3")
    expect(item.control).toBe("a2ui-s1-name-rows-3")
    expect(item.control).not.toBe(fieldDomIds("s1", "name", "").control)
  })
})
