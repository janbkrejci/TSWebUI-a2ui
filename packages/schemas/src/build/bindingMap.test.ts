import { type TSchema, Type } from "typebox"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import { ActionRef, componentSchema, DynamicString } from "../schema/common"
import { buildBindingMap } from "./bindingMap"
import { CatalogBuildError } from "./errors"

const build = (props: Record<string, TSchema>) =>
  buildBindingMap([
    {
      name: "T",
      schema: componentSchema(Type.Object({ component: Type.Literal("T"), ...props })),
    },
  ])

describe("buildBindingMap", () => {
  it("maps every _Probe prop (architecture.md §4.5 point 6)", () => {
    const map = buildBindingMap(discoverSchemas({ includeInternal: true }))
    expect(Object.keys(map)).toContain("_Probe")
    expect(map._Probe?.map(({ path, kind }) => `${path} ${kind}`)).toMatchInlineSnapshot(`
      [
        "accessibility.description dynamic",
        "accessibility.label dynamic",
        "action action",
        "autofocus literal",
        "changeAction action",
        "checks checks",
        "child childId",
        "children childList",
        "count dynamic",
        "disabled dynamic",
        "enterAction action",
        "enterBehavior literal",
        "error dynamic",
        "escapeAction action",
        "excludeFromSubmit literal",
        "hideLabel literal",
        "hint dynamic",
        "icon literal",
        "label dynamic",
        "options dynamic",
        "options.*.description dynamic",
        "options.*.disabled literal",
        "options.*.label dynamic",
        "options.*.value literal",
        "placeholder dynamic",
        "readOnly dynamic",
        "required literal",
        "tags dynamic",
        "tone literal",
        "value dynamic",
        "visible dynamic",
        "weight literal",
      ]
    `)
  })

  it("is frozen and empty without components", () => {
    const map = buildBindingMap(discoverSchemas({ includeInternal: true }))
    expect(Object.isFrozen(map)).toBe(true)
    expect(Object.isFrozen(map._Probe)).toBe(true)
    expect(buildBindingMap([])).toEqual({})
  })

  it("maps an array of primitives as literal", () => {
    const schema = componentSchema(
      Type.Object({ component: Type.Literal("T"), list: Type.Array(Type.String()) })
    )
    expect(buildBindingMap([{ name: "T", schema }]).T).toContainEqual({
      path: "list",
      kind: "literal",
    })
  })

  it("throws on an unknown $ref", () => {
    expect(() => build({ x: Type.Unsafe({ $ref: "#/$defs/Mystery" }) })).toThrow(CatalogBuildError)
  })

  it("throws on a union with conflicting kinds", () => {
    expect(() => build({ x: Type.Union([ActionRef(), DynamicString()]) })).toThrow(
      CatalogBuildError
    )
  })

  it("throws on a prop name with a dot", () => {
    expect(() => build({ "a.b": Type.String() })).toThrow(CatalogBuildError)
  })
})
