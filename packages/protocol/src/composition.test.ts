import { describe, expect, it } from "vitest"
import { checkComposition } from "./composition"
import { createValidator } from "./validate"

const ref = (name: string) => ({ $ref: `common_types.json#/$defs/${name}` })
const schemas: Readonly<Record<string, object>> = {
  Box: { allOf: [ref("ComponentCommon"), { properties: { children: ref("ChildList") } }] },
  Shell: {
    allowedParents: ["Surface"],
    properties: {
      id: ref("ComponentId"),
      topBar: ref("ComponentId"),
      tabs: { type: "array", items: { properties: { child: ref("Child") } } },
    },
  },
  Bar: { allowedParents: ["Shell"] },
  Menu: { allowedChildren: ["Text"], properties: { children: ref("ChildList") } },
  Text: {},
}
const check = (components: readonly unknown[], existing: readonly unknown[] = []) =>
  checkComposition(components, existing, ({ component }) => schemas[component]).map(
    ({ code, path }) => `${code} ${path}`
  )

const box = (id: string, children: unknown) => ({ id, component: "Box", children })
const bar = { id: "bar", component: "Bar" }

describe("checkComposition", () => {
  it("checks the root against Surface and reads every child slot of the schema", () => {
    const shell = { id: "root", component: "Shell", topBar: "bar", tabs: [{ child: "bar" }] }
    expect(check([shell, bar])).toEqual([])
    expect(check([{ id: "root", component: "Bar" }])).toEqual(["UNALLOWED_PARENT /0"])
    expect(check([box("root", ["s"]), { ...shell, id: "s" }, bar])).toEqual(["UNALLOWED_PARENT /1"])
    const menu = { id: "root", component: "Menu", children: ["b"] }
    expect(check([menu, box("b", [])])).toEqual(["UNALLOWED_CHILD /0/children/0"])
  })

  it("checks the template of a child list", () => {
    const template = { componentId: "bar", path: "/items" }
    expect(check([box("root", template), bar])).toEqual(["UNALLOWED_PARENT /1"])
    expect(
      check([
        { id: "root", component: "Menu", children: { componentId: "b", path: "/items" } },
        box("b", []),
      ])
    ).toEqual(["UNALLOWED_CHILD /0/children/componentId"])
  })

  it("checks a later update against the components there, pointing into the message", () => {
    // A new parent of an existing child, then a new child of an existing parent.
    expect(check([box("root", ["x", "bar"])], [bar])).toEqual(["UNALLOWED_PARENT /0/children/1"])
    expect(check([bar], [box("root", ["bar"])])).toEqual(["UNALLOWED_PARENT /0"])
    const menu = { id: "root", component: "Menu", children: ["t"] }
    const before = [menu, { id: "t", component: "Text" }]
    expect(check([box("t", [])], before)).toEqual(["UNALLOWED_CHILD /0"])
    // A violation the message does not touch is not its fault.
    expect(check([{ id: "t", component: "Text" }], [box("root", ["bar"]), bar])).toEqual([])
  })

  it("ignores orphans, references that have not arrived and malformed entries", () => {
    expect(check([bar, box("root", ["later"])])).toEqual([])
    expect(check([null, 1, { id: "x" }, { component: "Bar" }, box("root", [1, null])])).toEqual([])
    expect(check([{ id: "root", component: "Unknown", children: ["bar"] }, bar])).toEqual([])
  })
})

describe("A2uiValidator.checkComposition", () => {
  const catalog = (catalogId: string, components: Record<string, object>) => ({
    catalogId,
    components,
  })
  const validator = createValidator({
    catalogs: [catalog("urn:a", schemas as Record<string, object>), catalog("urn:b", { Bar: {} })],
  })
  const run = (component: object, catalogId = "urn:a") =>
    validator.checkComposition([{ id: "root", component: "Bar", ...component }], {
      catalogId,
      components: [],
    }).length

  it("takes the rules from the component's own catalog", () => {
    expect(run({})).toBe(1)
    expect(run({ "@catalogId": "urn:b" })).toBe(0)
    expect(run({}, "urn:b")).toBe(0)
    expect(run({ "@catalogId": "urn:a" }, "")).toBe(1)
    expect(run({}, "")).toBe(0)
  })
})
