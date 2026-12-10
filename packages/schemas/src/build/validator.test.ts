import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import { loadExamples } from "./examples"
import { createCatalogValidator } from "./validator"

const withProbe = discoverSchemas({ includeInternal: true })
const validator = createCatalogValidator(withProbe)
const example = (name: string) => {
  const found = loadExamples(withProbe).find(
    (entry) => entry.component === "_Probe" && entry.name === name
  )
  if (found === undefined) throw new Error(`Missing _Probe example ${name}`)
  return found.messages
}
const probeMinimal = example("minimal")
const probeFull = example("full")

const update = (component: object) => ({
  version: "1.0",
  updateComponents: { surfaceId: "s", components: [component] },
})

const probeWithAction = (action: object) => [
  probeMinimal[0],
  update({ id: "root", component: "_Probe", label: "P", action }),
]

describe("createCatalogValidator", () => {
  it("accepts basic components on the basic catalog id", () => {
    expect(
      validator.validateServerMessage(
        update({ id: "t", component: "Text", text: "Hi" }),
        BASIC_CATALOG_ID
      )
    ).toEqual({ valid: true })
  })

  it("rejects an unknown component on the TSWebUI catalog", () => {
    const result = validator.validateServerMessage(
      update({ id: "x", component: "Nope" }),
      TSWEBUI_CATALOG_ID
    )
    expect(result.valid).toBe(false)
    expect(result.valid === false && result.code).toBe("VALIDATION_FAILED")
  })

  it("accepts the agent's functions only with `openFunctions`", () => {
    const open = createCatalogValidator(withProbe, { openFunctions: true })
    const check = (condition: object) =>
      update({ id: "t", component: "TextField", label: "T", value: "", "@checks": [{ condition }] })
    const valid = (v: typeof open, condition: object) =>
      v.validateServerMessage(check(condition), TSWEBUI_CATALOG_ID).valid
    const agentCall = { "@call": "isFree", args: { value: { "@path": "/a" } } }
    expect(valid(validator, agentCall)).toBe(false)
    expect(valid(open, agentCall)).toBe(true)
    expect(valid(open, { "@call": "isFree", args: [] })).toBe(false)
    expect(valid(open, { "@call": "isFree", arguments: {} })).toBe(false)
    // The catalog's own functions keep their schema.
    expect(valid(open, { "@call": "required", args: { value: "x" } })).toBe(true)
    expect(valid(open, { "@call": "required", args: {} })).toBe(false)
  })

  it("accepts both _Probe examples", () => {
    expect(validator.validateServerBatch(probeMinimal, TSWEBUI_CATALOG_ID)).toEqual({ valid: true })
    expect(validator.validateServerBatch(probeFull, TSWEBUI_CATALOG_ID)).toEqual({ valid: true })
  })

  it("validates client function calls", () => {
    const getLocale = probeWithAction({
      event: { name: "e", context: { locale: { "@call": "getLocale" } } },
    })
    expect(validator.validateServerBatch(getLocale, TSWEBUI_CATALOG_ID)).toEqual({ valid: true })
    const setTheme = probeWithAction({
      functionCall: { "@call": "setTheme", args: { preference: "dark" } },
    })
    expect(validator.validateServerBatch(setTheme, TSWEBUI_CATALOG_ID)).toEqual({ valid: true })
    const badTheme = probeWithAction({
      functionCall: { "@call": "setTheme", args: { preference: "blue" } },
    })
    expect(validator.validateServerBatch(badTheme, TSWEBUI_CATALOG_ID).valid).toBe(false)
  })

  it("rejects _Probe with the production component list", () => {
    const production = createCatalogValidator(discoverSchemas())
    expect(production.validateServerBatch(probeMinimal, TSWEBUI_CATALOG_ID).valid).toBe(false)
  })
})

describe("createCatalogValidator bindings", () => {
  const production = createCatalogValidator(discoverSchemas())
  const badge = (text: unknown) => update({ id: "root", component: "Badge", text })

  it("accepts an @path binding and refuses an unprefixed one", () => {
    const bound = badge({ "@path": "/x" })
    expect(production.validateServerMessage(bound, TSWEBUI_CATALOG_ID)).toEqual({ valid: true })
    expect(production.validateServerMessageByComponent(bound, TSWEBUI_CATALOG_ID)).toEqual({
      valid: true,
    })
    expect(production.validateServerMessage(badge({ path: "/x" }), TSWEBUI_CATALOG_ID).valid).toBe(
      false
    )
  })
})
