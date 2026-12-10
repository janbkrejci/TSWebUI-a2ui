/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { ERROR_CODES } from "./errors"
import { checkTopology as checkTopologyFromIndex } from "./index"
import {
  basicChildRefs,
  INTEGRITY_ISSUE_CODES as C,
  type ChildRefs,
  checkMessageIntegrity,
  checkSurfaceLifecycle,
  checkTopology,
  INTEGRITY_WIRE_CODES,
  type IntegrityIssue,
  isValidIdentifier,
  isValidPathSyntax,
  MAX_NESTING_DEPTH,
  mergeComponents,
} from "./integrity"
import type { ComponentDef } from "./types"

const c = (id: string, component: string, props: Record<string, unknown> = {}): ComponentDef => ({
  id,
  component,
  ...props,
})

/** root Card -> c2 Card -> … -> c<levels> Text; `levels` components deep. */
const cardChain = (levels: number): ComponentDef[] => {
  const ids = Array.from({ length: levels }, (_, i) => (i === 0 ? "root" : `c${i + 1}`))
  return ids.map((id, i) => {
    const next = ids[i + 1]
    return next === undefined ? c(id, "Text", { text: "Leaf" }) : c(id, "Card", { child: next })
  })
}

const nestedObject = (depth: number): unknown => {
  let value: unknown = 1
  for (let i = 0; i < depth; i += 1) value = { next: value }
  return value
}

const updateComponents = (components: unknown[]) => ({
  version: "1.0",
  updateComponents: { surfaceId: "s1", components },
})

describe("basicChildRefs", () => {
  it("finds child, content, trigger, children and tabs[].child", () => {
    expect(basicChildRefs(c("a", "Card", { child: "x" }))).toEqual([{ id: "x", at: "/child" }])
    expect(basicChildRefs(c("m", "Modal", { trigger: "t", content: "b" }))).toEqual([
      { id: "b", at: "/content" },
      { id: "t", at: "/trigger" },
    ])
    expect(basicChildRefs(c("r", "Row", { children: ["a", 3, "b"] }))).toEqual([
      { id: "a", at: "/children/0" },
      { id: "b", at: "/children/2" },
    ])
    expect(
      basicChildRefs(c("l", "List", { children: { componentId: "i", path: "/items" } }))
    ).toEqual([{ id: "i", at: "/children/componentId", template: { path: "/items" } }])
    expect(basicChildRefs(c("l", "List", { children: { componentId: "i" } }))).toEqual([
      { id: "i", at: "/children/componentId", template: { path: undefined } },
    ])
    expect(
      basicChildRefs(
        c("t", "Tabs", { tabs: [{ title: "A", child: "a" }, { title: "B" }, { child: "c" }] })
      )
    ).toEqual([
      { id: "a", at: "/tabs/0/child" },
      { id: "c", at: "/tabs/2/child" },
    ])
  })

  it("does not treat other string props as references", () => {
    expect(basicChildRefs(c("t", "Text", { text: "other" }))).toEqual([])
  })
})

describe("checkTopology", () => {
  it("reports a missing root, also for an empty list", () => {
    const missing = {
      code: C.MISSING_ROOT,
      componentId: null,
      message: "Missing root component: no component has id 'root'.",
    }
    expect(checkTopology([])).toEqual([missing])
    expect(checkTopology([c("c1", "Text", { text: "No Root" })])).toEqual([missing])
  })

  it("reports multiple root definitions", () => {
    expect(checkTopology([c("root", "Text"), c("root", "Text")])).toEqual([
      {
        code: C.MULTIPLE_ROOTS,
        componentId: "root",
        message: "Duplicate component ID 'root': the root component is defined more than once.",
      },
    ])
  })

  it("reports duplicate ids once per extra occurrence", () => {
    const issues = checkTopology([
      c("root", "Column", { children: ["c1"] }),
      c("c1", "Text"),
      c("c1", "Text"),
      c("c1", "Text"),
    ])
    expect(issues).toEqual([
      { code: C.DUPLICATE_ID, componentId: "c1", message: "Duplicate component ID 'c1'." },
      { code: C.DUPLICATE_ID, componentId: "c1", message: "Duplicate component ID 'c1'." },
    ])
  })

  it("reports a self-reference", () => {
    expect(checkTopology([c("root", "Column", { children: ["root"] })])).toEqual([
      {
        code: C.CYCLE,
        componentId: "root",
        message: "Self-reference detected: component 'root' references itself at '/children/0'.",
      },
    ])
  })

  it("reports a cycle exactly once", () => {
    expect(
      checkTopology([
        c("root", "Column", { children: ["c1"] }),
        c("c1", "Column", { children: ["root"] }),
      ])
    ).toEqual([
      {
        code: C.CYCLE,
        componentId: "root",
        message: "Circular reference detected: Circular component reference root -> c1 -> root.",
      },
    ])
  })

  it("reports dangling references in children, child, tabs and templates", () => {
    expect(checkTopology([c("root", "Column", { children: ["missing_child"] })])).toEqual([
      {
        code: C.DANGLING_REFERENCE,
        componentId: "root",
        message:
          "Dangling reference: component 'root' references non-existent component 'missing_child' at '/children/0'.",
      },
    ])
    expect(checkTopology([c("root", "Card", { child: "nope" })])).toEqual([
      {
        code: C.DANGLING_REFERENCE,
        componentId: "root",
        message:
          "Dangling reference: component 'root' references non-existent component 'nope' at '/child'.",
      },
    ])
    const tabs = checkTopology([
      c("root", "Tabs", {
        tabs: [
          { title: "Overview", child: "tab_one" },
          { title: "Details", child: "missing_tab" },
        ],
      }),
      c("tab_one", "Text"),
    ])
    expect(tabs).toEqual([
      {
        code: C.DANGLING_REFERENCE,
        componentId: "root",
        message:
          "Dangling reference: component 'root' references non-existent component 'missing_tab' at '/tabs/1/child'.",
      },
    ])
    const template = checkTopology([
      c("root", "List", { children: { componentId: "missing_id", path: "/items" } }),
    ])
    expect(template.map((issue) => issue.code)).toEqual([C.DANGLING_REFERENCE])
    expect(template[0]?.message).toContain("references non-existent component 'missing_id'")
  })

  it("reports orphans", () => {
    expect(checkTopology([c("root", "Text", { text: "Root" }), c("orphan", "Text")])).toEqual([
      {
        code: C.ORPHAN,
        componentId: "orphan",
        message: "Component 'orphan' is not reachable from 'root'.",
      },
    ])
  })

  it("reports a template without path", () => {
    expect(
      checkTopology([c("root", "List", { children: { componentId: "item" } }), c("item", "Text")])
    ).toEqual([
      {
        code: C.TEMPLATE_MISSING_PATH,
        componentId: "root",
        message:
          "Child list template of component 'root' at '/children/componentId' has no data 'path'.",
      },
    ])
  })

  it("enforces the component nesting depth limit", () => {
    expect(MAX_NESTING_DEPTH).toBe(50)
    expect(checkTopology(cardChain(51))).toEqual([])
    expect(checkTopology(cardChain(52))).toEqual([
      {
        code: C.COMPONENT_DEPTH_EXCEEDED,
        componentId: "c52",
        message:
          "Global recursion limit exceeded: component 'c52' is nested at depth 51 (limit 50).",
      },
    ])
    expect(checkTopology(cardChain(4), basicChildRefs, { maxDepth: 3 })).toEqual([])
    expect(checkTopology(cardChain(5), basicChildRefs, { maxDepth: 3 })).toEqual([
      {
        code: C.COMPONENT_DEPTH_EXCEEDED,
        componentId: "c5",
        message: "Global recursion limit exceeded: component 'c5' is nested at depth 4 (limit 3).",
      },
    ])
  })

  it("uses the longest path for depth when a component is shared", () => {
    // root -> a -> b -> c and root -> c: c is at depth 3, not 1.
    const components = [
      c("root", "Column", { children: ["c", "a"] }),
      c("a", "Card", { child: "b" }),
      c("b", "Card", { child: "c" }),
      c("c", "Text"),
    ]
    expect(checkTopology(components, basicChildRefs, { maxDepth: 3 })).toEqual([])
    expect(
      checkTopology(components, basicChildRefs, { maxDepth: 2 }).map((i) => i.componentId)
    ).toEqual(["c"])
  })

  it("counts a ChildList template as reachable", () => {
    expect(
      checkTopology([
        c("root", "List", { children: { componentId: "item", path: "/items" } }),
        c("item", "Text", { text: "Reachable" }),
      ])
    ).toEqual([])
  })

  it("does not count a plain string prop as a child reference", () => {
    expect(
      checkTopology([c("root", "Text", { text: "orphan_id" }), c("orphan_id", "Text")])
    ).toEqual([
      {
        code: C.ORPHAN,
        componentId: "orphan_id",
        message: "Component 'orphan_id' is not reachable from 'root'.",
      },
    ])
  })

  it("honours a custom childRefs function instead of the default", () => {
    const slots: ChildRefs = (def) =>
      Array.isArray(def.slots)
        ? def.slots
            .filter((slot: unknown): slot is string => typeof slot === "string")
            .map((id, index) => ({ id, at: `/slots/${index}` }))
        : []
    const components = [
      c("root", "Canvas", { slots: ["a"], child: "b" }),
      c("a", "Text"),
      c("b", "Text"),
    ]
    expect(checkTopology(components, slots)).toEqual([
      { code: C.ORPHAN, componentId: "b", message: "Component 'b' is not reachable from 'root'." },
    ])
  })

  it("reports a cycle among orphans and terminates on cycles", () => {
    const issues = checkTopology([
      c("root", "Text"),
      c("x", "Card", { child: "y" }),
      c("y", "Card", { child: "x" }),
    ])
    expect(issues.map((issue) => [issue.code, issue.componentId])).toEqual([
      [C.CYCLE, "x"],
      [C.ORPHAN, "x"],
      [C.ORPHAN, "y"],
    ])
    const reachableCycle = checkTopology(
      [
        c("root", "Card", { child: "a" }),
        c("a", "Card", { child: "b" }),
        c("b", "Card", { child: "a" }),
      ],
      basicChildRefs,
      { maxDepth: 1 }
    )
    expect(reachableCycle.map((issue) => issue.code)).toEqual([C.CYCLE, C.COMPONENT_DEPTH_EXCEEDED])
  })

  it("is re-exported from the package index", () => {
    expect(checkTopologyFromIndex).toBe(checkTopology)
  })
})

describe("mergeComponents", () => {
  it("replaces the same id and does not mutate the input", () => {
    const first = mergeComponents(new Map(), [
      c("root", "Column", { children: ["t"] }),
      c("t", "Text"),
    ])
    const second = mergeComponents(first, [c("t", "Text", { text: "Updated" })])
    expect(first.get("t")).toEqual(c("t", "Text"))
    expect(second.get("t")).toEqual(c("t", "Text", { text: "Updated" }))
    expect(second.size).toBe(2)
    expect(checkTopology([...second.values()])).toEqual([])
  })
})

describe("isValidPathSyntax", () => {
  it.each([
    ["/a/b", true],
    ["a/b", true],
    ["", true],
    ["/a~0b/c~1d", true],
    ["/invalid/escape/~2", false],
    ["/trailing~", false],
    ["/user/~2invalid", false],
  ])("%s -> %s", (path, expected) => {
    expect(isValidPathSyntax(path)).toBe(expected)
  })
})

describe("checkMessageIntegrity", () => {
  it("reports duplicate ids inside one message", () => {
    expect(
      checkMessageIntegrity(
        updateComponents([c("root", "Text"), c("c1", "Text"), c("c1", "Text"), c("root", "Text")])
      )
    ).toEqual([
      { code: C.DUPLICATE_ID, componentId: "c1", message: "Duplicate component ID 'c1'." },
      {
        code: C.MULTIPLE_ROOTS,
        componentId: "root",
        message: "Duplicate component ID 'root': the root component is defined more than once.",
      },
    ])
  })

  it("reports invalid binding and data model paths", () => {
    expect(
      checkMessageIntegrity(
        updateComponents([c("root", "Text", { text: { "@path": "/invalid/escape/~2" } })])
      )
    ).toEqual([
      {
        code: C.INVALID_PATH,
        componentId: "root",
        message:
          "Invalid path syntax: '/invalid/escape/~2' in component 'root' at '/updateComponents/components/0/text'.",
        pointer: "/updateComponents/components/0/text",
      },
    ])
    expect(
      checkMessageIntegrity({
        version: "1.0",
        updateDataModel: { surfaceId: "s1", path: "/user/~2invalid", value: "Alice" },
      })
    ).toEqual([
      {
        code: C.INVALID_PATH,
        componentId: null,
        message:
          "Invalid path syntax: '/user/~2invalid' in updateDataModel; expected a JSON Pointer.",
        pointer: "/updateDataModel/path",
      },
    ])
    expect(
      checkMessageIntegrity(
        updateComponents([c("root", "Text", { text: { "@path": "/a~0b/~1c" } })])
      )
    ).toEqual([])
  })

  it("enforces the data model nesting depth limit", () => {
    const dataModel = (path: string | undefined, value: unknown) => ({
      version: "1.0",
      updateDataModel: { surfaceId: "s1", ...(path === undefined ? {} : { path }), value },
    })
    expect(checkMessageIntegrity(dataModel(undefined, nestedObject(50)))).toEqual([])
    expect(checkMessageIntegrity(dataModel(undefined, nestedObject(51)))).toEqual([
      {
        code: C.DATA_MODEL_DEPTH_EXCEEDED,
        componentId: null,
        message:
          "Global recursion limit exceeded: updateDataModel value is nested 51 levels deep (limit 50).",
      },
    ])
    expect(checkMessageIntegrity(dataModel("/a/b", nestedObject(49))).map((i) => i.code)).toEqual([
      C.DATA_MODEL_DEPTH_EXCEEDED,
    ])
    expect(checkMessageIntegrity(dataModel("/a", [[1]]), { maxDepth: 3 })).toEqual([])
    const inline = (value: unknown) => ({
      version: "1.0",
      createSurface: { surfaceId: "s1", dataModel: value },
    })
    expect(checkMessageIntegrity(inline(nestedObject(50)))).toEqual([])
    expect(checkMessageIntegrity(inline(nestedObject(51)))).toEqual([
      {
        code: C.DATA_MODEL_DEPTH_EXCEEDED,
        componentId: null,
        message:
          "Global recursion limit exceeded: createSurface dataModel is nested 51 levels deep (limit 50).",
        pointer: "/createSurface/dataModel",
      },
    ])
  })

  it("ignores garbage and other message kinds", () => {
    for (const input of [
      null,
      1,
      "x",
      [],
      {},
      { updateComponents: 1 },
      { updateComponents: { components: [1, null] } },
    ]) {
      expect(checkMessageIntegrity(input)).toEqual([])
    }
    expect(
      checkMessageIntegrity({ version: "1.0", createSurface: { surfaceId: "s", catalogId: "x" } })
    ).toEqual([])
    expect(checkMessageIntegrity({ version: "1.0", deleteSurface: { surfaceId: "s" } })).toEqual([])
  })
})

describe("official basic catalog examples", () => {
  const exampleDir = fileURLToPath(
    new URL("../schemas/a2ui/v1_0/catalogs/basic/examples/", import.meta.url)
  )
  const files = readdirSync(exampleDir)
    .filter((name) => name.endsWith(".json"))
    .sort()

  it("has the 43 vendored examples", () => {
    expect(files).toHaveLength(43)
  })

  it.each(files)("%s is integrity-clean", (name) => {
    const { messages } = JSON.parse(readFileSync(join(exampleDir, name), "utf8")) as {
      messages: unknown[]
    }
    const surfaces = new Map<string, Map<string, ComponentDef>>()
    for (const message of messages) {
      expect(checkMessageIntegrity(message)).toEqual([])
      const update = (
        message as { updateComponents?: { surfaceId: string; components: ComponentDef[] } }
      ).updateComponents
      if (update === undefined) continue
      const current = surfaces.get(update.surfaceId) ?? new Map<string, ComponentDef>()
      surfaces.set(update.surfaceId, mergeComponents(current, update.components))
    }
    expect(surfaces.size).toBeGreaterThan(0)
    const issues = [...surfaces.values()].flatMap((components) =>
      checkTopology([...components.values()])
    )
    if (name === "incremental-dashboard.json") {
      // The loading placeholders are replaced by the real panels and never referenced again.
      // The renderer tolerates this, but the strict checker flags them on purpose (AD9).
      expect(issues.map((issue) => [issue.code, issue.componentId])).toEqual([
        [C.ORPHAN, "panel_a_loading"],
        [C.ORPHAN, "panel_b_loading"],
      ])
    } else {
      expect(issues).toEqual([])
    }
  })
})

const update = (components: unknown[]) => ({
  version: "1.0",
  updateComponents: { surfaceId: "main", components },
})
const text = (props: Record<string, unknown>, id = "root") => ({
  id,
  component: "Text",
  text: "a",
  ...props,
})
const codes = (issues: readonly IntegrityIssue[]) => issues.map((issue) => issue.code)
const check = (message: unknown) => checkMessageIntegrity(message)

describe("reserved keys", () => {
  it("accepts the reserved component keys at the component root", () => {
    expect(
      check(
        update([
          text({
            "@catalogId": "https://example.com/c.json",
            "@accessibility": { label: { "@path": "/l" } },
            "@metadata": { extensions: { vendor_x: 1 } },
            "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/v" } } } }],
          }),
        ])
      )
    ).toEqual([])
  })

  it("accepts @path bindings, @call calls and @index", () => {
    expect(
      check(
        update([
          text({
            text: { "@path": "/a" },
            label: { "@call": "formatString", args: { value: "x" }, catalogId: "c" },
            index: { "@call": "@index", args: { offset: 1 } },
          }),
        ])
      )
    ).toEqual([])
  })

  it("treats @@ keys as literals", () => {
    expect(
      check(update([text({ context: { "@@path": "/literal", "@@metadata": { "@@x": 1 } } })]))
    ).toEqual([])
  })

  it("accepts a plain object with path and call keys", () => {
    expect(check(update([text({ context: { path: "/a", call: "x" } })]))).toEqual([])
  })

  it.each([
    [
      "an unknown key at the root",
      text({ "@if": true }),
      "@if",
      "/updateComponents/components/0/@if",
    ],
    [
      "a bare @ key",
      text({ context: { "@": 1 } }),
      "@",
      "/updateComponents/components/0/context/@",
    ],
    [
      "a nested @metadata",
      text({ context: { "@metadata": {} } }),
      "@metadata",
      "/updateComponents/components/0/context/@metadata",
    ],
    [
      "@path next to other keys",
      text({ text: { "@path": "/a", extra: 1 } }),
      "@path",
      "/updateComponents/components/0/text/@path",
    ],
    [
      "@call with an unknown key",
      text({ text: { "@call": "f", returnType: "string" } }),
      "@call",
      "/updateComponents/components/0/text/@call",
    ],
  ])("refuses %s", (_label, component, key, pointer) => {
    const issues = check(update([component]))
    expect(codes(issues)).toEqual([C.INVALID_RESERVED_KEY])
    expect(issues[0]?.message).toContain(`'${key}'`)
    expect(issues[0]?.pointer).toBe(pointer)
  })

  it("does not flag a bare metadata key (the schema refuses it)", () => {
    expect(check(update([text({ metadata: {} })]))).toEqual([])
  })

  it("scans inline createSurface components and callRendererFunction args", () => {
    expect(
      codes(
        check({
          version: "1.0",
          createSurface: { surfaceId: "main", components: [text({ "@x": 1 })] },
        })
      )
    ).toEqual([C.INVALID_RESERVED_KEY])
    expect(
      codes(
        check({
          version: "1.0",
          callRendererFunction: {
            functionCallId: "c1",
            callFunction: { "@call": "openUrl", catalogId: "c", args: { url: { "@y": 1 } } },
          },
        })
      )
    ).toEqual([C.INVALID_RESERVED_KEY])
  })
})

describe("unprefixed path", () => {
  it("refuses @path in a ChildList template", () => {
    const issues = check(
      update([
        { id: "root", component: "List", children: { componentId: "item", "@path": "/items" } },
      ])
    )
    expect(codes(issues)).toEqual([C.PREFIXED_PATH])
    expect(issues[0]?.message).toContain("unprefixed 'path'")
  })

  it("accepts the unprefixed template path and checks its syntax", () => {
    expect(
      check(
        update([
          { id: "root", component: "List", children: { componentId: "item", path: "/items" } },
        ])
      )
    ).toEqual([])
    expect(
      codes(
        check(
          update([
            { id: "root", component: "List", children: { componentId: "item", path: "/a~" } },
          ])
        )
      )
    ).toEqual([C.INVALID_PATH])
  })

  it("refuses @path in the updateDataModel envelope; value null is fine", () => {
    expect(
      codes(
        check({ version: "1.0", updateDataModel: { surfaceId: "main", "@path": "/a", value: 1 } })
      )
    ).toEqual([C.PREFIXED_PATH])
    expect(
      check({ version: "1.0", updateDataModel: { surfaceId: "main", path: "/a", value: null } })
    ).toEqual([])
    expect(
      codes(
        check({ version: "1.0", updateDataModel: { surfaceId: "main", path: "/~2", value: 1 } })
      )
    ).toEqual([C.INVALID_PATH])
  })

  it("requires a JSON Pointer as the updateDataModel path", () => {
    for (const path of ["not_a_pointer", "invalid path [0]"]) {
      const issues = check({
        version: "1.0",
        updateDataModel: { surfaceId: "main", path, value: 1 },
      })
      expect(codes(issues)).toEqual([C.INVALID_PATH])
      expect(issues[0]?.pointer).toBe("/updateDataModel/path")
    }
    for (const path of ["", "/", "/a/0"]) {
      expect(
        check({ version: "1.0", updateDataModel: { surfaceId: "main", path, value: 1 } })
      ).toEqual([])
    }
  })

  it("checks the syntax of @path bindings", () => {
    expect(codes(check(update([text({ text: { "@path": "/a~x" } })])))).toEqual([C.INVALID_PATH])
  })
})

describe("identifiers", () => {
  it.each(["user_card", "_x", "root", "\u{10400}abc", "Ünïcode"])("accepts %s", (id) => {
    expect(isValidIdentifier(id)).toBe(true)
    expect(check(update([text({}, id)]))).toEqual([])
  })

  it.each(["user-card", "1st_item", "123invalid_id", "a b", "😀", ""])("refuses %s", (id) => {
    expect(isValidIdentifier(id)).toBe(false)
    if (id === "") return
    const issues = check(update([text({}, "root"), text({}, id)]))
    expect(codes(issues)).toEqual([C.INVALID_IDENTIFIER])
    expect(issues[0]?.message).toBe(
      `Component id '${id}' must be a valid Unicode identifier (UAX #31).`
    )
    expect(issues[0]?.pointer).toBe("/updateComponents/components/1/id")
  })

  it("refuses a component type name that is not an identifier", () => {
    const issues = check(update([{ id: "root", component: "😀" }]))
    expect(codes(issues)).toEqual([C.INVALID_IDENTIFIER])
    expect(issues[0]?.pointer).toBe("/updateComponents/components/0/component")
  })

  it("still reports duplicate ids", () => {
    expect(codes(check(update([text({}), text({})])))).toEqual([C.MULTIPLE_ROOTS])
  })
})

describe("function call depth", () => {
  const nested = (depth: number): unknown => {
    let value: unknown = { "@path": "/a" }
    for (let i = 0; i < depth; i += 1) value = { "@call": "not", args: { value } }
    return value
  }

  it("uses only the global limit", () => {
    expect(check(update([text({ text: nested(10) })]))).toEqual([])
    expect(check(update([text({ text: nested(MAX_NESTING_DEPTH) })]))).toEqual([])
    const issues = check(update([text({ text: nested(MAX_NESTING_DEPTH + 1) })]))
    expect(codes(issues)).toEqual([C.FUNCTION_CALL_DEPTH_EXCEEDED])
    expect(issues[0]?.message).toContain("Global recursion limit exceeded")
  })
})

describe("checkSurfaceLifecycle", () => {
  const create = (surfaceId: string) => ({ version: "1.0", createSurface: { surfaceId } })
  const remove = (surfaceId: string) => ({ version: "1.0", deleteSurface: { surfaceId } })

  it("refuses a second createSurface for the same id", () => {
    const { issues, surfaces } = checkSurfaceLifecycle([create("main"), create("main")])
    expect(codes(issues)).toEqual([C.SURFACE_ID_REUSED])
    expect(issues[0]?.message).toBe("Surface 'main' already exists; delete it first.")
    expect(issues[0]?.pointer).toBe("/1/createSurface/surfaceId")
    expect([...surfaces]).toEqual(["main"])
  })

  it("allows re-creating after deleteSurface", () => {
    expect(checkSurfaceLifecycle([create("main"), remove("main"), create("main")]).issues).toEqual(
      []
    )
  })

  it("chains batches through existing", () => {
    const first = checkSurfaceLifecycle([create("a"), create("b")])
    expect(first.issues).toEqual([])
    expect(codes(checkSurfaceLifecycle([create("b")], first.surfaces).issues)).toEqual([
      C.SURFACE_ID_REUSED,
    ])
    const second = checkSurfaceLifecycle([remove("b")], first.surfaces)
    expect([...second.surfaces]).toEqual(["a"])
    expect(checkSurfaceLifecycle([create("b")], second.surfaces).issues).toEqual([])
    // The input set is not changed.
    expect([...first.surfaces]).toEqual(["a", "b"])
  })
})

describe("INTEGRITY_WIRE_CODES", () => {
  it("maps every issue code to an error code", () => {
    expect(Object.keys(INTEGRITY_WIRE_CODES).sort()).toEqual(Object.values(C).sort())
    expect(INTEGRITY_WIRE_CODES.INVALID_RESERVED_KEY).toBe(ERROR_CODES.INVALID_RESERVED_KEY)
    expect(INTEGRITY_WIRE_CODES.SURFACE_ID_REUSED).toBe(ERROR_CODES.INTEGRITY_ERROR)
    expect(INTEGRITY_WIRE_CODES.CYCLE).toBe(ERROR_CODES.INTEGRITY_ERROR)
    expect(INTEGRITY_WIRE_CODES.INVALID_IDENTIFIER).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(INTEGRITY_WIRE_CODES.PREFIXED_PATH).toBe(ERROR_CODES.VALIDATION_FAILED)
  })
})
