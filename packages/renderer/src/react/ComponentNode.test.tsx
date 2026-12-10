import { act, render, screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import type { ComponentDef, JsonValue } from "@tswebui/protocol/types"
import { type FunctionDependency } from "@tswebui/protocol/types"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BASIC_FUNCTIONS } from "../core/functions/basic/index"
import { type A2uiFunction, FunctionRegistry } from "../core/functions/registry"
import { Surface } from "../core/surface"
import { type ClientStateSource, collectNodeDependencies, RendererProvider } from "./hooks"
import { createRegistry, defineComponent } from "./registry"
import { SurfaceView } from "./SurfaceView"
import type { WidgetProps } from "./types"

const renders = new Map<string, number>()
const bump = (key: string) => renders.set(key, (renders.get(key) ?? 0) + 1)
const count = (key: string) => renders.get(key) ?? 0

const Box = defineComponent({
  name: "Box",
  impl: ({ api, children }: WidgetProps) => {
    bump(api.componentId)
    return <div data-testid={api.componentId}>{children}</div>
  },
})

interface LabelProps {
  text?: unknown
  accessibility?: { label?: string; description?: string }
}

const Label = defineComponent({
  name: "Label",
  impl: ({ api, props }: WidgetProps<LabelProps>) => {
    const key = `${api.componentId}@${api.scope}`
    bump(key)
    return (
      <span
        role="group"
        data-testid={key}
        aria-label={props.accessibility?.label}
        aria-description={props.accessibility?.description}
      >
        {String(props.text ?? "")}
      </span>
    )
  },
})

const Pair = defineComponent({
  name: "Pair",
  impl: ({ api, def }: WidgetProps) => (
    <div data-testid={api.componentId}>
      {api.renderChild(String(def.first))}
      {api.renderChild(String(def.second), { scope: "/other", key: "b" })}
    </div>
  ),
})

const Repeater = defineComponent({
  name: "Repeater",
  impl: ({ api, def }: WidgetProps) => (
    <div data-testid={api.componentId}>{api.renderChildren(def.items as never)}</div>
  ),
})

const registry = createRegistry([Box, Label, Pair, Repeater] as never[])

// Deliberately without `visible`/`accessibility`: the common props are always resolved.
const bindingMap = defineBindingMap({
  Box: [{ path: "children", kind: "childList" }],
  Label: [{ path: "text", kind: "dynamic" }],
  Pair: [
    { path: "first", kind: "childId" },
    { path: "second", kind: "childId" },
  ],
  Repeater: [{ path: "items", kind: "childList" }],
})

const echoLocale: A2uiFunction = {
  name: "echoLocale",
  returnType: "string",
  deps: ["locale"],
  execute: (args, ctx) => `${ctx.locale}:${String(args.value)}`,
}

const echo: A2uiFunction = {
  name: "echo",
  returnType: "string",
  execute: (args) => String(args.value),
}

const functions = new FunctionRegistry([...BASIC_FUNCTIONS, echoLocale, echo])

function createClientState(initial: string) {
  let locale = initial
  const listeners = new Set<() => void>()
  const state: ClientStateSource & { setLocale(next: string): void } = {
    getLocale: () => locale,
    getSnapshot: (dep: FunctionDependency) => (dep === "locale" ? locale : ""),
    subscribe: (dep, listener) => {
      if (dep !== "locale") return () => {}
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setLocale(next) {
      locale = next
      for (const listener of [...listeners]) listener()
    },
  }
  return state
}

let surface: Surface
let clientState: ReturnType<typeof createClientState>

const defs = (...list: ComponentDef[]) => surface.upsertComponents(list)
const setData = (path: string, value: JsonValue) => surface.data.set(path, value)

function mount() {
  return render(
    <RendererProvider config={{ registry, bindingMap, functions, clientState }}>
      <SurfaceView surface={surface} />
    </RendererProvider>
  )
}

const textOf = (testId: string) => screen.getByTestId(testId).textContent

beforeEach(() => {
  renders.clear()
  surface = new Surface({ id: "s", catalogId: "test" })
  clientState = createClientState("en-US")
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("SurfaceView", () => {
  it("renders nothing until root exists", () => {
    defs({ id: "a", component: "Label", text: "A" })
    const { container } = mount()
    expect(container).toBeEmptyDOMElement()
    act(() => {
      defs({ id: "root", component: "Box", children: ["a"] })
    })
    expect(screen.getByTestId("root")).toBeInTheDocument()
    expect(textOf("a@")).toBe("A")
  })
})

describe("ComponentNode subscriptions", () => {
  beforeEach(() => {
    setData("/a", "a0")
    setData("/b", "b0")
    defs(
      { id: "root", component: "Box", children: ["a", "b"] },
      { id: "a", component: "Label", text: { "@path": "/a" } },
      { id: "b", component: "Label", text: { "@path": "/b" } }
    )
  })

  it("re-renders only nodes bound to the changed path", () => {
    mount()
    expect(textOf("a@")).toBe("a0")
    const before = { root: count("root"), a: count("a@"), b: count("b@") }
    act(() => setData("/a", "x"))
    expect(textOf("a@")).toBe("x")
    expect(count("a@")).toBe(before.a + 1)
    expect(count("b@")).toBe(before.b)
    expect(count("root")).toBe(before.root)
    act(() => setData("/a", "x"))
    expect(count("a@")).toBe(before.a + 1)
  })

  it("a definition update re-renders only that node", () => {
    mount()
    const before = { root: count("root"), a: count("a@"), b: count("b@") }
    act(() => {
      defs({ id: "b", component: "Label", text: "literal" })
    })
    expect(textOf("b@")).toBe("literal")
    expect(count("b@")).toBe(before.b + 1)
    expect(count("a@")).toBe(before.a)
    expect(count("root")).toBe(before.root)
  })
})

describe("templates", () => {
  beforeEach(() => {
    setData("/items", [{ name: "one" }, { name: "two" }, { name: "three" }])
    defs(
      { id: "root", component: "Box", children: { componentId: "item", path: "/items" } },
      { id: "item", component: "Label", text: { "@path": "name" } }
    )
  })

  const itemTexts = () =>
    screen.getAllByTestId(/^item@/).map((el) => [el.dataset.testid, el.textContent])

  it("renders one node per item with the item scope", () => {
    mount()
    expect(itemTexts()).toEqual([
      ["item@/items/0", "one"],
      ["item@/items/1", "two"],
      ["item@/items/2", "three"],
    ])
  })

  it("follows array length changes", () => {
    mount()
    act(() => setData("/items/3", { name: "four" }))
    expect(itemTexts()).toHaveLength(4)
    expect(textOf("item@/items/3")).toBe("four")
    act(() => setData("/items", [{ name: "one" }, { name: "two" }]))
    expect(itemTexts()).toEqual([
      ["item@/items/0", "one"],
      ["item@/items/1", "two"],
    ])
  })

  it("a relative binding re-renders only its item", () => {
    mount()
    const before = {
      root: count("root"),
      i0: count("item@/items/0"),
      i1: count("item@/items/1"),
      i2: count("item@/items/2"),
    }
    act(() => setData("/items/1/name", "TWO"))
    expect(textOf("item@/items/1")).toBe("TWO")
    expect(count("item@/items/1")).toBe(before.i1 + 1)
    expect(count("item@/items/0")).toBe(before.i0)
    expect(count("item@/items/2")).toBe(before.i2)
    expect(count("root")).toBe(before.root)
  })
})

describe("structure", () => {
  it("renders a placeholder for a missing child and replaces it later", () => {
    const error = vi.spyOn(console, "error")
    defs({ id: "root", component: "Box", children: ["ghost"] })
    const { container } = mount()
    const placeholder = container.querySelector('[data-a2ui-placeholder="ghost"]')
    expect(placeholder).toHaveTextContent("#ghost?")
    act(() => {
      defs({ id: "ghost", component: "Label", text: "here" })
    })
    expect(container.querySelector("[data-a2ui-placeholder]")).toBeNull()
    expect(textOf("ghost@")).toBe("here")
    expect(error).not.toHaveBeenCalled()
  })

  it("stops at a cycle", () => {
    const error = vi.spyOn(console, "error")
    defs(
      { id: "root", component: "Box", children: ["x", "y"] },
      { id: "x", component: "Box", children: ["root"] },
      { id: "y", component: "Box", children: ["y"] }
    )
    const { container } = mount()
    expect(container.querySelector('[data-a2ui-cycle="root"]')).not.toBeNull()
    expect(container.querySelector('[data-a2ui-cycle="y"]')).not.toBeNull()
    expect(error).not.toHaveBeenCalled()
  })

  it("renders a marker for an unknown component and keeps siblings", () => {
    defs(
      { id: "root", component: "Box", children: ["u", "a"] },
      { id: "u", component: "Nope" },
      { id: "a", component: "Label", text: "A" }
    )
    const { container } = mount()
    expect(container.querySelector('[data-a2ui-unknown="Nope"]')).not.toBeNull()
    expect(textOf("a@")).toBe("A")
  })

  it("renderChild passes scope and key", () => {
    setData("/other/v", "other")
    setData("/v", "top")
    defs(
      { id: "root", component: "Pair", first: "p", second: "q" },
      { id: "p", component: "Label", text: { "@path": "v" } },
      { id: "q", component: "Label", text: { "@path": "v" } }
    )
    mount()
    expect(textOf("p@")).toBe("top")
    expect(textOf("q@/other")).toBe("other")
  })

  it("renderChildren handles ids and templates of any childList prop", () => {
    setData("/rows", ["r0", "r1"])
    defs(
      { id: "root", component: "Box", children: ["ids", "tpl"] },
      { id: "ids", component: "Repeater", items: ["a", "b"] },
      { id: "tpl", component: "Repeater", items: { componentId: "row", path: "/rows" } },
      { id: "a", component: "Label", text: "A" },
      { id: "b", component: "Label", text: "B" },
      { id: "row", component: "Label", text: { "@path": "" } }
    )
    mount()
    expect(textOf("a@")).toBe("A")
    expect(textOf("b@")).toBe("B")
    expect(textOf("row@/rows/0")).toBe("r0")
    expect(textOf("row@/rows/1")).toBe("r1")
    act(() => setData("/rows/2", "r2"))
    expect(textOf("row@/rows/2")).toBe("r2")
  })
})

describe("common props", () => {
  it("visible from a binding hides and shows the node", () => {
    setData("/show", false)
    defs(
      { id: "root", component: "Box", children: ["a", "b"] },
      { id: "a", component: "Label", text: "A", visible: { "@path": "/show" } },
      { id: "b", component: "Label", text: "B", visible: false }
    )
    mount()
    expect(screen.getByTestId("root")).toBeEmptyDOMElement()
    act(() => setData("/show", true))
    expect(textOf("a@")).toBe("A")
    expect(screen.queryByTestId("b@")).toBeNull()
  })

  it("resolves accessibility label and description", () => {
    setData("/lbl", "first")
    defs(
      { id: "root", component: "Box", children: ["a"] },
      {
        id: "a",
        component: "Label",
        text: "A",
        accessibility: { label: { "@path": "/lbl" }, description: "d" },
      }
    )
    mount()
    const el = screen.getByTestId("a@")
    expect(el).toHaveAttribute("aria-label", "first")
    expect(el).toHaveAttribute("aria-description", "d")
    act(() => setData("/lbl", "second"))
    expect(screen.getByTestId("a@")).toHaveAttribute("aria-label", "second")
  })
})

describe("function calls", () => {
  beforeEach(() => {
    setData("/n", 1)
    setData("/plain", "p")
    defs(
      { id: "root", component: "Box", children: ["f", "g"] },
      {
        id: "f",
        component: "Label",
        text: { "@call": "echoLocale", args: { value: { "@path": "/n" } } },
      },
      { id: "g", component: "Label", text: { "@path": "/plain" } }
    )
  })

  it("recomputes when an argument changes", () => {
    mount()
    expect(textOf("f@")).toBe("en-US:1")
    act(() => setData("/n", 2))
    expect(textOf("f@")).toBe("en-US:2")
  })

  it("recomputes when the locale changes, without touching other nodes", () => {
    mount()
    const before = { root: count("root"), g: count("g@") }
    act(() => clientState.setLocale("cs-CZ"))
    expect(textOf("f@")).toBe("cs-CZ:1")
    expect(count("g@")).toBe(before.g)
    expect(count("root")).toBe(before.root)
  })
})

describe("collectNodeDependencies", () => {
  it("collects dynamic and common props, skips actions, checks and template paths", () => {
    const map = defineBindingMap({
      W: [
        { path: "text", kind: "dynamic" },
        { path: "action", kind: "action" },
        { path: "checks", kind: "checks" },
        { path: "children", kind: "childList" },
      ],
    })
    const def: ComponentDef = {
      id: "w",
      component: "W",
      text: { "@call": "echoLocale", args: { value: { "@path": "n" } } },
      action: { event: { name: "go", context: { x: { "@path": "/act" } } } },
      checks: [{ condition: { "@path": "/chk" }, message: "m" }],
      children: { componentId: "c", path: "rows" },
      visible: { "@path": "/show" },
      accessibility: { label: { "@path": "/lbl" }, description: { "@path": "/desc" } },
    }
    expect(collectNodeDependencies(def, map, "/scope", { registry: functions })).toEqual({
      paths: ["/scope/n", "/show", "/lbl", "/desc"],
      deps: ["locale"],
      templatePaths: ["/scope/rows"],
    })
  })
})
