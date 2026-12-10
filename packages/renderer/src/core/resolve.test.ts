import {
  BindingMapError,
  bindingsFor,
  defineBindingMap,
  isPropKind,
  type PropBinding,
  type PropKind,
  parsePropPath,
  pathsOfKind,
} from "@tswebui/protocol/bindingMap"
import type { ComponentDef, JsonObject } from "@tswebui/protocol/types"
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import { normalizeValue } from "./dialect"
import { BASIC_FUNCTIONS } from "./functions/basic/index"
import { type FunctionError, FunctionRegistry } from "./functions/registry"
import {
  collectDependencies,
  collectPropDependencies,
  type ResolveContext,
  ResolveError,
  readData,
  resolveDataPath,
  resolveDynamic,
  resolveProps,
} from "./resolve"
import { Surface } from "./surface"

const DATA: JsonObject = {
  title: "Users",
  users: [{ firstName: "Ada", lastName: "Lovelace", amount: 1234.5 }, { firstName: "Alan" }],
  flags: { on: true },
}

let surface: Surface
let ctx: ResolveContext
let reportError: Mock<(error: FunctionError) => void>
let reportResolveError: Mock<(error: ResolveError) => void>

beforeEach(() => {
  surface = new Surface({ id: "s", catalogId: "basic" })
  surface.data.set("/", DATA)
  reportError = vi.fn<(error: FunctionError) => void>()
  reportResolveError = vi.fn<(error: ResolveError) => void>()
  ctx = {
    registry: new FunctionRegistry(BASIC_FUNCTIONS),
    locale: "en-GB",
    surface,
    reportError,
    reportResolveError,
  }
})

describe("resolveDataPath", () => {
  it("resolves a relative path in a template scope", () => {
    expect(resolveDataPath("firstName", "/users/0")).toBe("/users/0/firstName")
  })

  it("treats an empty or missing scope as the root", () => {
    expect(resolveDataPath("title", "")).toBe("/title")
    expect(resolveDataPath("title")).toBe("/title")
    expect(resolveDataPath("title", "/")).toBe("/title")
  })

  it("lets an absolute path ignore the scope", () => {
    expect(resolveDataPath("/title", "/users/1")).toBe("/title")
  })
})

describe("readData", () => {
  it("throws ResolveError on a non-numeric index on an array", () => {
    expect(() => readData(surface, "/users/first")).toThrow(ResolveError)
  })

  it("throws ResolveError on a forbidden segment", () => {
    expect(() => readData(surface, "/flags/__proto__")).toThrow(ResolveError)
  })

  it("returns undefined for missing data", () => {
    expect(readData(surface, "/users/9/firstName")).toBeUndefined()
    expect(readData(surface, "/title/length")).toBeUndefined()
    expect(readData(surface, "/nope")).toBeUndefined()
    expect(readData(surface, "/flags/toString")).toBeUndefined()
  })
})

describe("resolveDynamic", () => {
  it("resolves a relative binding in a template scope", () => {
    expect(resolveDynamic({ "@path": "firstName" }, "/users/0", ctx)).toBe("Ada")
  })

  it("resolves an absolute binding inside a template", () => {
    expect(resolveDynamic({ "@path": "/title" }, "/users/1", ctx)).toBe("Users")
  })

  it("reports a non-numeric index on an array as ResolveError", () => {
    expect(resolveDynamic({ "@path": "/users/first/firstName" }, "/", ctx)).toBeUndefined()
    expect(reportResolveError).toHaveBeenCalledTimes(1)
    const error = reportResolveError.mock.calls[0]?.[0]
    expect(error).toBeInstanceOf(ResolveError)
    expect(error?.path).toBe("/users/first/firstName")
    expect(error?.category).toBe("DataError")
    expect(error?.message).toMatch(/non-numeric/i)
  })

  it("reports a non-numeric index in a nested function argument", () => {
    const call = {
      "@call": "not",
      args: { value: { "@call": "required", args: { value: { "@path": "/users/x/firstName" } } } },
    }
    expect(resolveDynamic(call, "/", ctx)).toBeUndefined()
    expect(reportResolveError).toHaveBeenCalledTimes(1)
    expect(reportError).not.toHaveBeenCalled()
  })

  it("returns undefined without a report for an out-of-range index", () => {
    expect(resolveDynamic({ "@path": "/users/9/firstName" }, "/", ctx)).toBeUndefined()
    expect(reportResolveError).not.toHaveBeenCalled()
  })

  it("returns literals as they are", () => {
    const object = { nested: { "@path": "/title" } }
    expect(resolveDynamic("x", "/", ctx)).toBe("x")
    expect(resolveDynamic(3, "/", ctx)).toBe(3)
    expect(resolveDynamic(false, "/", ctx)).toBe(false)
    expect(resolveDynamic(null, "/", ctx)).toBeNull()
    expect(resolveDynamic(undefined, "/", ctx)).toBeUndefined()
    expect(resolveDynamic(object, "/", ctx)).toBe(object)
  })

  it("resolves arrays element-wise with missing values as null", () => {
    expect(resolveDynamic([{ "@path": "/title" }, { "@path": "/nope" }, 1], "/", ctx)).toEqual([
      "Users",
      null,
      1,
    ])
  })

  it("treats the empty and the root scope the same", () => {
    expect(resolveDynamic({ "@path": "title" }, "", ctx)).toBe("Users")
    expect(resolveDynamic({ "@path": "title" }, "/", ctx)).toBe("Users")
  })

  it("resolves '' and '.' to the scope itself", () => {
    expect(resolveDynamic({ "@path": "" }, "/users/0", ctx)).toEqual({
      firstName: "Ada",
      lastName: "Lovelace",
      amount: 1234.5,
    })
    expect(resolveDynamic({ "@path": "." }, "/users/0", ctx)).toEqual({
      firstName: "Ada",
      lastName: "Lovelace",
      amount: 1234.5,
    })
  })

  it("evaluates a function call with a relative binding in the scope", () => {
    const call = { "@call": "required", args: { value: { "@path": "lastName" } } }
    expect(resolveDynamic(call, "/users/1", ctx)).toEqual({ valid: false })
    expect(resolveDynamic(call, "/users/0", ctx)).toEqual({ valid: true })
  })

  it("reports an unknown function and returns undefined", () => {
    expect(resolveDynamic({ "@call": "nope" }, "/", ctx)).toBeUndefined()
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  it("swallows a ResolveError without a reporter", () => {
    const { reportResolveError: _r, ...silent } = ctx
    expect(resolveDynamic({ "@path": "/users/a" }, "/", silent)).toBeUndefined()
  })
})

describe("collectDependencies", () => {
  it("contains paths of nested function arguments and locale", () => {
    const value = {
      "@call": "not",
      args: { value: { "@call": "formatNumber", args: { value: { "@path": "amount" } } } },
    }
    expect(collectDependencies(value, "/users/0", ctx)).toEqual({
      paths: ["/users/0/amount"],
      deps: ["locale"],
    })
  })

  it("walks formatString templates", () => {
    const value = {
      "@call": "formatString",
      args: { value: "${/title}: ${formatNumber(value: /users/0/amount)}" },
    }
    const deps = collectDependencies(value, "/", ctx)
    expect(deps.paths).toEqual(expect.arrayContaining(["/title", "/users/0/amount"]))
    expect(deps.deps).toEqual(["locale"])
  })

  it("reads the dependencies of a call from its catalog", () => {
    const functions = {
      registry: new FunctionRegistry(),
      catalogs: (id: string) => (id === "basic" ? ctx.registry : undefined),
    }
    const depsOf = (value: unknown) => collectDependencies(value, "/", functions).deps
    const args = { value: "${formatNumber(value: 1)}" }
    expect(depsOf({ "@call": "formatString", catalogId: "basic", args })).toEqual(["locale"])
    // The surface's catalog lacks the function, so the agent has it.
    expect(depsOf({ "@call": "formatNumber", args: { value: 1 } })).toEqual(["agent"])
    expect(depsOf({ "@call": "formatNumber", catalogId: "nope" })).toEqual([])
  })

  it("ignores an invalid template", () => {
    const value = { "@call": "formatString", args: { value: "${" } }
    expect(collectDependencies(value, "/", ctx)).toEqual({ paths: [], deps: [] })
  })

  it("walks lazy args, arrays and dedupes normalized paths", () => {
    const value = {
      "@call": "and",
      args: { values: [{ "@path": "a" }, { "@path": "/u/a/" }, { "@path": "b" }] },
    }
    expect(collectDependencies(value, "/u", ctx).paths).toEqual(["/u/a", "/u/b"])
  })

  it("ignores literals and plain objects", () => {
    expect(collectDependencies({ x: { "@path": "/a" } }, "/", ctx)).toEqual({
      paths: [],
      deps: [],
    })
    expect(collectDependencies("text", "/", ctx).paths).toEqual([])
  })
})

const MAP = defineBindingMap({
  Text: [{ path: "text", kind: "dynamic" }],
  Btn: [
    { path: "label", kind: "dynamic" },
    { path: "action", kind: "action" },
    { path: "checks", kind: "checks" },
    { path: "child", kind: "childId" },
  ],
  Choice: [
    { path: "options", kind: "dynamic" },
    { path: "options.*.label", kind: "dynamic" },
    { path: "children", kind: "childList" },
  ],
})

describe("resolveProps", () => {
  it("resolves dynamic paths and keeps action, checks and unknown props raw", () => {
    const action = { event: { name: "save", context: { name: { "@path": "firstName" } } } }
    const checks = [{ condition: { "@path": "/flags/on" }, message: "x" }]
    const def: ComponentDef = {
      id: "b",
      component: "Btn",
      label: { "@path": "firstName" },
      action,
      checks,
      child: "c",
      extra: { "@path": "/title" },
    }
    const props = resolveProps(def, MAP, "/users/0", ctx)
    expect(props).toEqual({
      label: "Ada",
      action,
      checks,
      child: "c",
      extra: { "@path": "/title" },
    })
    expect(props.action).toBe(action)
    expect(props.checks).toBe(checks)
    expect("id" in props).toBe(false)
    expect("component" in props).toBe(false)
  })

  it("resolves wildcard paths inside a literal array without mutating the def", () => {
    const def: ComponentDef = {
      id: "c",
      component: "Choice",
      options: [
        { label: { "@path": "firstName" }, value: "a" },
        { label: "Fixed", value: { "@path": "/title" } },
      ],
    }
    const snapshot = structuredClone(def)
    const props = resolveProps(def, MAP, "/users/1", ctx)
    expect(props.options).toEqual([
      { label: "Alan", value: "a" },
      { label: "Fixed", value: { "@path": "/title" } },
    ])
    expect(def).toEqual(snapshot)
  })

  it("resolves a binding to a whole array", () => {
    const def: ComponentDef = { id: "c", component: "Choice", options: { "@path": "/users" } }
    expect(resolveProps(def, MAP, "/", ctx).options).toEqual(DATA.users)
  })

  it("does not create a missing dynamic prop", () => {
    const props = resolveProps({ id: "t", component: "Text" }, MAP, "/", ctx)
    expect(props).toEqual({})
  })

  it("resolves nothing for an unknown component type", () => {
    const def: ComponentDef = { id: "x", component: "Nope", text: { "@path": "/title" } }
    expect(resolveProps(def, MAP, "/", ctx)).toEqual({ text: { "@path": "/title" } })
  })
})

describe("collectPropDependencies", () => {
  it("unions dynamic paths and the childList template path", () => {
    const def: ComponentDef = {
      id: "c",
      component: "Choice",
      options: [{ label: { "@path": "firstName" } }, { label: { "@path": "/title" } }],
      children: { componentId: "row", path: "/users" },
    }
    expect(collectPropDependencies(def, MAP, "/users/0", ctx)).toEqual({
      paths: ["/users/0/firstName", "/title", "/users"],
      deps: [],
    })
  })

  it("leaves out action and checks bindings and dedupes", () => {
    const def: ComponentDef = {
      id: "b",
      component: "Btn",
      label: {
        "@call": "formatString",
        args: { value: "${/title} ${formatCurrency(value: /title, currency: 'EUR')}" },
      },
      action: { event: { name: "go", context: { a: { "@path": "/a" } } } },
      checks: [{ condition: { "@path": "/b" }, message: "m" }],
    }
    expect(collectPropDependencies(def, MAP, "/", ctx)).toEqual({
      paths: ["/title"],
      deps: ["locale"],
    })
  })

  it("ignores a static child list", () => {
    const def: ComponentDef = { id: "c", component: "Choice", children: ["a", "b"] }
    expect(collectPropDependencies(def, MAP, "/", ctx).paths).toEqual([])
  })
})

describe("bindingMap", () => {
  it("parses prop paths", () => {
    expect(parsePropPath("options.*.label")).toEqual(["options", "*", "label"])
    expect(() => parsePropPath("")).toThrow(BindingMapError)
    expect(() => parsePropPath("a..b")).toThrow(BindingMapError)
  })

  it("rejects invalid maps", () => {
    const bad = (bindings: readonly PropBinding[]) => () => defineBindingMap({ X: bindings })
    expect(bad([{ path: "a", kind: "weird" as PropKind }])).toThrow(BindingMapError)
    expect(
      bad([
        { path: "a", kind: "dynamic" },
        { path: "a", kind: "literal" },
      ])
    ).toThrow(BindingMapError)
    expect(bad([{ path: "id", kind: "literal" }])).toThrow(BindingMapError)
    expect(bad([{ path: "component.x", kind: "literal" }])).toThrow(BindingMapError)
  })

  it("freezes the map", () => {
    expect(Object.isFrozen(MAP)).toBe(true)
    expect(Object.isFrozen(MAP.Btn)).toBe(true)
  })

  it("looks up bindings without prototype keys", () => {
    expect(bindingsFor(MAP, "Nope")).toEqual([])
    expect(bindingsFor(MAP, "__proto__")).toEqual([])
    expect(bindingsFor(MAP, "toString")).toEqual([])
    expect(bindingsFor(MAP, "Text")).toEqual([{ path: "text", kind: "dynamic" }])
  })

  it("lists paths of one kind in map order", () => {
    expect(pathsOfKind(MAP, "Choice", "dynamic")).toEqual(["options", "options.*.label"])
    expect(pathsOfKind(MAP, "Btn", "action")).toEqual(["action"])
    expect(pathsOfKind(MAP, "Nope", "dynamic")).toEqual([])
  })

  it("checks prop kinds", () => {
    expect(isPropKind("childList")).toBe(true)
    expect(isPropKind("other")).toBe(false)
    expect(isPropKind(1)).toBe(false)
  })
})

describe("resolveDynamic of a received value", () => {
  const ctx1 = (): ResolveContext => {
    const surface1 = new Surface({ id: "s1", catalogId: "basic" })
    surface1.data.set("/", { x: "bound" })
    return { registry: new FunctionRegistry(BASIC_FUNCTIONS), locale: "en", surface: surface1 }
  }

  it("resolves a literal {path} object to itself", () => {
    const literal = { path: "/x" }
    expect(resolveDynamic(normalizeValue(literal), "/", ctx1())).toEqual(literal)
    const nested = { outer: { path: "/x" }, list: [{ call: "f" }] }
    expect(resolveDynamic(normalizeValue(nested), "/", ctx1())).toEqual(nested)
  })

  it("reads an escaped @@path as the literal @path", () => {
    expect(resolveDynamic(normalizeValue({ "@@path": "/x" }), "/", ctx1())).toEqual({
      "@path": "/x",
    })
  })

  it("resolves a binding", () => {
    expect(resolveDynamic(normalizeValue({ "@path": "/x" }), "/", ctx1())).toBe("bound")
  })

  it("collects no dependency from a wrapped literal", () => {
    const literal = normalizeValue({ "@@path": "/x" })
    expect(
      collectDependencies(literal, "/", { registry: new FunctionRegistry(BASIC_FUNCTIONS) }).paths
    ).toEqual([])
  })
})
