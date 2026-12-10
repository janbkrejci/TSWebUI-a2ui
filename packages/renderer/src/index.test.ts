import { describe, expect, it } from "vitest"
import { RENDERER_PACKAGE } from "./index"

describe("renderer-core smoke", () => {
  it("exports the entry constant", () => {
    expect(RENDERER_PACKAGE).toBe("@tswebui/renderer")
  })
})
