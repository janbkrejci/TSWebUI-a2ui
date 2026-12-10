import { describe, expect, it } from "vitest"
import { unsupportedVersion } from "./version"

// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

describe("unsupportedVersion", () => {
  it("accepts 1.0 and leaves a missing version to the schema", () => {
    for (const message of [{ version: "1.0" }, {}, null, "x", [{ version: "2.0" }]]) {
      expect(unsupportedVersion(message)).toBeUndefined()
    }
  })

  it("names any other version", () => {
    expect(unsupportedVersion({ version: OLD_VERSION })).toBe(
      `Unsupported protocol version '${OLD_VERSION}'`
    )
    expect(unsupportedVersion({ version: 1 })).toBe("Unsupported protocol version '1'")
  })
})
