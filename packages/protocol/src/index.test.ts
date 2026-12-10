import { describe, expect, it } from "vitest"
import { PROTOCOL_VERSION } from "./index"

describe("protocol smoke", () => {
  it("exports the entry constant", () => {
    expect(PROTOCOL_VERSION).toBe("1.0")
  })
})
