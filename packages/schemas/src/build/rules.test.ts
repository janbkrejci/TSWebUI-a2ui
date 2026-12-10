import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import { CLIENT_FUNCTION_NAMES } from "./functions"
import { buildRules } from "./rules"

const withProbe = () => discoverSchemas({ includeInternal: true })

describe("buildRules", () => {
  it("is deterministic and states the protocol rules", () => {
    const text = buildRules(withProbe())
    expect(buildRules([...withProbe()].reverse())).toBe(text)
    expect(text.endsWith("\n")).toBe(true)
    expect(text).toContain(TSWEBUI_CATALOG_ID)
    expect(text).toContain(`"version": "${PROTOCOL_VERSION}"`)
    expect(text).toContain("C1:")
    expect(text).toContain("C2:")
    expect(text).toContain("C3:")
    for (const name of CLIENT_FUNCTION_NAMES) expect(text).toContain(`- ${name}:`)
  })

  it("lists the _Probe requirements", () => {
    const text = buildRules(withProbe())
    const block = text.slice(text.indexOf("## _Probe"))
    expect(block).toContain("Required: id, label\n")
    expect(block).toMatch(/^Actions: .*\baction\b/m)
    expect(block).toContain("Children: child, children\n")
    expect(block).not.toMatch(/^Bindable \(dynamic\): .*\bvisible\b/m)
  })

  it("speaks the wire format", () => {
    const text = buildRules(withProbe())
    expect(text).toContain('{"@path"')
    expect(text).toContain("@accessibility.label")
    expect(text).toContain("@checks")
    expect(text).not.toContain('{"path"')
    expect(text).not.toContain('{"call"')
    expect(text).toMatch(/- getTheme: .*returns string\)/)
  })

  it("marks an empty component list", () => {
    expect(buildRules([])).toContain("(no components)")
  })
})

describe("buildRules per component", () => {
  const rules = buildRules(discoverSchemas())
  const section = (name: string): string =>
    rules.split("\n\n").find((block) => block.startsWith(`## ${name}\n`)) ?? ""

  it("describes the basic props", () => {
    expect(section("Video")).toContain("Bindable (dynamic): description, posterUrl, url")
    expect(section("TextField")).toContain("Required: id, label, value\n")
  })
})
