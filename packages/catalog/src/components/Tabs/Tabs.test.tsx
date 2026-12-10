/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Tabs/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, it, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { dragStore } from "../Kanban/dndModel"
import TabsDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of value, title,
// badge and visible; (3) 2W write of `value` on click and keyboard; (4) exact changeAction payload;
// (5) checks do not apply (Tabs is not Checkable), the schema rejects `checks`; (6) keyboard and
// ARIA; (7) vitest-axe; (8) Tabs renders no library strings, so cs and en render the same.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Tabs", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "tabs"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** Tabs root with `n` tabs T0…Tn-1 over Text children c0…cn-1; `items` overrides per tab. */
function tabsDef(
  props: Record<string, unknown>,
  n = 3,
  items: Record<number, Record<string, unknown>> = {},
  data?: Record<string, unknown>
) {
  const tabs = Array.from({ length: n }, (_, i) => ({
    title: `T${i}`,
    child: `c${i}`,
    ...items[i],
  }))
  const children = Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    component: "Text",
    text: `Pane ${i}`,
  }))
  return surface([{ id: "root", component: "Tabs", tabs, ...props }, ...children], data)
}

const tabsOf = (container: HTMLElement): HTMLElement[] => within(container).queryAllByRole("tab")
const tabNamed = (container: HTMLElement, name: string | RegExp): HTMLElement =>
  within(container).getByRole("tab", { name })
const panel = (container: HTMLElement): HTMLElement => within(container).getByRole("tabpanel")
const selected = (container: HTMLElement): string | undefined =>
  tabsOf(container)
    .find((t) => t.getAttribute("aria-selected") === "true")
    ?.querySelector("span")?.textContent ?? undefined

type PropJson = { description?: string; default?: unknown; minItems?: number }
type ItemJson = { required?: string[]; properties?: Record<string, PropJson> }
type SchemaJson = {
  required?: string[]
  properties?: Record<string, PropJson & { items?: ItemJson }>
}

/** Finds the object part of the component schema that declares `tabs`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.tabs !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Tabs props not found in schema")
}

const PROP_NAMES = ["tabs", "value", "changeAction", "keepMounted", "dropGroups", "dropAction"]
const ITEM_KEYS = ["title", "child", "icon", "badge", "visible"]

describe("Tabs definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(TabsDefinition.name).toBe("Tabs")
    expect(typeof TabsDefinition.impl).toBe("function")
  })

  it("matches the C14 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("tabs")
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    for (const name of ["value", "changeAction", "keepMounted", "dropGroups", "dropAction"]) {
      expect(part.required ?? []).not.toContain(name)
    }
    expect(props.tabs?.minItems).toBe(1)
    expect(props.value?.default).toBe(0)
    expect(props.keepMounted?.default).toBe(false)
    const item = props.tabs?.items ?? {}
    expect([...(item.required ?? [])].sort()).toEqual(["child", "title"])
    for (const key of ITEM_KEYS) expect(item.properties?.[key]?.description, key).toMatch(/\S/)
    expect(item.properties?.visible?.default).toBe(true)
  })

  it("the full example uses every prop and item key", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Tabs")
    expect(defs.length).toBe(2)
    const root = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
    const items = root.tabs as Record<string, unknown>[]
    for (const key of ITEM_KEYS)
      expect(
        items.some((t) => key in t),
        key
      ).toBe(true)
  })

  it("rejects missing or empty tabs, an item without child, unknown keys and checks", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Tabs", tabs: [{ title: "A", child: "a" }] }
    expect(validate(ok)).toBe(true)
    expect(validate({ id: "root", component: "Tabs" })).toBe(false)
    expect(validate({ ...ok, tabs: [] })).toBe(false)
    expect(validate({ ...ok, tabs: [{ title: "A" }] })).toBe(false)
    expect(validate({ ...ok, tabs: [{ title: "A", child: "a", bogus: 1 }] })).toBe(false)
    expect(validate({ ...ok, tabs: [{ title: "A", child: "a", icon: "nope" }] })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
  })

  it("validates dropGroups and dropAction", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Tabs", tabs: [{ title: "A", child: "a" }] }
    expect(validate({ ...ok, dropGroups: ["g"], dropAction: { event: { name: "m" } } })).toBe(true)
    expect(validate({ ...ok, dropGroups: [] })).toBe(true)
    expect(validate({ ...ok, dropGroups: [""] })).toBe(false)
    expect(validate({ ...ok, dropGroups: "g" })).toBe(false)
    expect(validate({ ...ok, dropAction: { name: "m" } })).toBe(false)
  })

  it("binding map lists the item paths with their kinds", () => {
    const bindings = componentHarness().bindingMap.Tabs ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("tabs.*.title")).toBe("dynamic")
    expect(kind("tabs.*.badge")).toBe("dynamic")
    expect(kind("tabs.*.visible")).toBe("dynamic")
    expect(kind("tabs.*.child")).toBe("childId")
    expect(kind("value")).toBe("dynamic")
    expect(kind("changeAction")).toBe("action")
    expect(kind("dropAction")).toBe("action")
    for (const path of ["tabs.*.icon", "keepMounted", "dropGroups"]) {
      expect(["literal", undefined]).toContain(kind(path))
    }
  })
})

describe("Tabs examples", () => {
  it("renders the minimal example with the first pane", async () => {
    const view = await renderComponent(minimal)
    expect(tabsOf(view.container).map((t) => t.textContent)).toEqual(["First", "Second"])
    expect(panel(view.container)).toHaveTextContent("First pane")
    expect(view.container).not.toHaveTextContent("Second pane")
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound title and badge and the hidden tab left out", async () => {
    const view = await renderComponent(full)
    const names = tabsOf(view.container).map((t) => t.querySelector("span")?.textContent)
    expect(names).toEqual(["Overview", "Inbox", "Favourites"])
    expect(tabNamed(view.container, /Inbox/)).toHaveTextContent("Inbox5")
    expect(view.container).not.toHaveTextContent("Advanced settings")
    expectNoRenderErrors(view)
  })
})

describe("Tabs behaviour (C14 AT)", () => {
  it("§10.2 bound value, title and badge follow the data model", async () => {
    const view = await renderComponent(
      tabsDef(
        { value: { "@path": "/t" } },
        3,
        { 0: { title: { "@path": "/n" }, badge: { "@path": "/b" } } },
        {
          t: 1,
          n: "Mail",
          b: "2",
        }
      )
    )
    expect(selected(view.container)).toBe("T1")
    expect(panel(view.container)).toHaveTextContent("Pane 1")
    expect(tabsOf(view.container)[0]).toHaveTextContent("Mail2")
    await view.push([dataModel("/t", 2), dataModel("/n", "Post"), dataModel("/b", "7")])
    expect(selected(view.container)).toBe("T2")
    expect(panel(view.container)).toHaveTextContent("Pane 2")
    expect(tabsOf(view.container)[0]).toHaveTextContent("Post7")
    expectNoRenderErrors(view)
  })

  it("AT click switches the pane and writes the bound value", async () => {
    const view = await renderComponent(tabsDef({ value: { "@path": "/t" } }, 3, {}, { t: 0 }))
    await view.user.click(tabNamed(view.container, "T2"))
    expect(panel(view.container)).toHaveTextContent("Pane 2")
    expect(view.data("/t")).toBe(2)
    expect(view.container).not.toHaveTextContent("Pane 0")
    expectNoRenderErrors(view)
  })

  it("AT unbound literal value switches locally without writing", async () => {
    const view = await renderComponent(tabsDef({ value: 1 }, 3, {}, { other: 1 }))
    expect(selected(view.container)).toBe("T1")
    const before = view.data("/")
    await view.user.click(tabNamed(view.container, "T0"))
    expect(panel(view.container)).toHaveTextContent("Pane 0")
    expect(view.data("/")).toEqual(before)
    expectNoRenderErrors(view)
  })

  it("AT keyboard: arrows, Home and End move and activate; one tab stop", async () => {
    const view = await renderComponent(tabsDef({ value: { "@path": "/t" } }, 4, {}, { t: 0 }))
    await view.user.tab()
    expect(tabNamed(view.container, "T0")).toHaveFocus()
    await view.user.keyboard("{ArrowRight}")
    expect(tabNamed(view.container, "T1")).toHaveFocus()
    expect(view.data("/t")).toBe(1)
    expect(panel(view.container)).toHaveTextContent("Pane 1")
    await view.user.keyboard("{ArrowLeft}")
    expect(view.data("/t")).toBe(0)
    await view.user.keyboard("{End}")
    expect(tabNamed(view.container, "T3")).toHaveFocus()
    expect(view.data("/t")).toBe(3)
    await view.user.keyboard("{Home}")
    expect(view.data("/t")).toBe(0)
    expect(panel(view.container)).toHaveTextContent("Pane 0")
    const stops = tabsOf(view.container).filter((t) => t.tabIndex === 0)
    expect(stops).toHaveLength(1)
    expectNoRenderErrors(view)
  })

  it("ARIA roles and the panel label point at the active trigger", async () => {
    const view = await renderComponent(
      tabsDef({ value: 1, "@accessibility": { label: "Sections" } }, 3)
    )
    const list = within(view.container).getByRole("tablist", { name: "Sections" })
    expect(within(list).getAllByRole("tab")).toHaveLength(3)
    const active = tabNamed(view.container, "T1")
    expect(active).toHaveAttribute("aria-selected", "true")
    expect(tabNamed(view.container, "T0")).toHaveAttribute("aria-selected", "false")
    expect(panel(view.container)).toHaveAttribute("aria-labelledby", active.id)
    expect(active).toHaveAttribute("aria-controls", panel(view.container).id)
    expectNoRenderErrors(view)
  })

  it("AT changeAction gets the new index in its context", async () => {
    const view = await renderComponent(
      tabsDef(
        {
          value: { "@path": "/t" },
          changeAction: {
            event: { name: "tabChanged", context: { k: "x", cur: { "@path": "/t" } } },
          },
        },
        3,
        {},
        { t: 0 }
      )
    )
    await view.user.click(tabNamed(view.container, "T0"))
    expect(view.dispatched).toEqual([])
    await view.user.click(tabNamed(view.container, "T1"))
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("tabChanged")
    expect(action?.sourceComponentId).toBe("root")
    expect(action?.context).toEqual({ k: "x", cur: 1, value: 1 })
    expectNoRenderErrors(view)
  })

  it("selecting a tab without changeAction dispatches nothing", async () => {
    const view = await renderComponent(tabsDef({}, 2))
    await view.user.click(tabNamed(view.container, "T1"))
    expect(panel(view.container)).toHaveTextContent("Pane 1")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT badge and icon render in the trigger", async () => {
    const view = await renderComponent(
      tabsDef(
        {},
        3,
        { 0: { icon: "home", badge: "3" }, 1: { badge: { "@path": "/n" } }, 2: { badge: "" } },
        {
          n: "12",
        }
      )
    )
    const [t0, t1, t2] = tabsOf(view.container)
    const svg = t0?.querySelector("svg")
    expect(svg).toHaveClass("lucide-house")
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(t0?.querySelector('[data-slot="tabs-badge"]')).toHaveTextContent("3")
    expect(t1?.querySelector('[data-slot="tabs-badge"]')).toHaveTextContent("12")
    expect(t1?.querySelector("svg")).toBeNull()
    expect(t2?.querySelector('[data-slot="tabs-badge"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("AT hidden tab is not rendered and a hidden active tab falls back without writing", async () => {
    const view = await renderComponent(
      tabsDef(
        { value: { "@path": "/t" } },
        3,
        { 1: { visible: { "@path": "/v" } } },
        { t: 1, v: false }
      )
    )
    expect(tabsOf(view.container).map((t) => t.textContent)).toEqual(["T0", "T2"])
    expect(selected(view.container)).toBe("T0")
    expect(panel(view.container)).toHaveTextContent("Pane 0")
    expect(view.data("/t")).toBe(1)
    await view.push([dataModel("/v", true)])
    expect(selected(view.container)).toBe("T1")
    expectNoRenderErrors(view)
  })

  it("indexes count hidden tabs", async () => {
    const view = await renderComponent(
      tabsDef({ value: { "@path": "/t" } }, 3, { 0: { visible: false } }, { t: 1 })
    )
    expect(selected(view.container)).toBe("T1")
    await view.user.click(tabNamed(view.container, "T2"))
    expect(view.data("/t")).toBe(2)
    expectNoRenderErrors(view)
  })

  it.each([5, -1, 1.5, "x"])(
    "AT out-of-range value %s shows index 0 without writing",
    async (v) => {
      const view = await renderComponent(tabsDef({ value: { "@path": "/t" } }, 3, {}, { t: v }))
      expect(selected(view.container)).toBe("T0")
      expect(panel(view.container)).toHaveTextContent("Pane 0")
      expect(view.data("/t")).toBe(v)
      expectNoRenderErrors(view)
    }
  )

  it("renders nothing when every tab is hidden", async () => {
    const view = await renderComponent(
      tabsDef({}, 2, { 0: { visible: false }, 1: { visible: false } })
    )
    expect(within(view.container).queryByRole("tablist")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("AT keepMounted keeps inactive panes in the DOM, hidden", async () => {
    const view = await renderComponent(tabsDef({ keepMounted: true, value: 1 }, 3))
    const panes = view.container.querySelectorAll<HTMLElement>('[data-slot="tabs-content"]')
    expect(panes).toHaveLength(3)
    expect(view.container).toHaveTextContent("Pane 0")
    expect(view.container).toHaveTextContent("Pane 2")
    for (const [i, pane] of [...panes].entries()) {
      if (i === 1) {
        expect(pane).toHaveAttribute("data-state", "active")
      } else {
        expect(pane).toHaveAttribute("data-state", "inactive")
        expect(pane).toHaveClass("data-[state=inactive]:hidden")
        expect(pane).not.toBeVisible()
      }
    }
    await view.user.click(tabNamed(view.container, "T2"))
    expect(view.container).toHaveTextContent("Pane 1")
    expectNoRenderErrors(view)
  })

  it("without keepMounted only the active pane content is in the DOM", async () => {
    const view = await renderComponent(tabsDef({ value: 1 }, 3))
    expect(view.container).toHaveTextContent("Pane 1")
    expect(view.container).not.toHaveTextContent("Pane 0")
    expect(view.container).not.toHaveTextContent("Pane 2")
    expectNoRenderErrors(view)
  })
})

describe("Tabs §10.2", () => {
  it.each([
    ["keepMounted", tabsDef({ keepMounted: true, "@accessibility": { label: "Sections" } }, 3)],
    [
      "drop target",
      tabsDef(
        {
          dropGroups: ["g"],
          dropAction: { event: { name: "d" } },
          "@accessibility": { label: "S" },
        },
        3
      ),
    ],
  ] as const)("has no axe violations (%s)", async (_name, messages) => {
    const view = await renderComponent(messages)
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each(["cs", "en"] as const)("renders the agent titles unchanged in %s", async (locale) => {
    const view = await renderComponent(minimal, { locale })
    expect(tabsOf(view.container).map((t) => t.textContent)).toEqual(["First", "Second"])
    expectNoRenderErrors(view)
  })
})

// Drop target: items dragged from a dnd Column (C11) onto a tab title.

const dataTransfer = () => ({
  setData: vi.fn(),
  getData: vi.fn(() => ""),
  effectAllowed: "",
  dropEffect: "",
})

/** A drag event (jsdom has no DragEvent, so a MouseEvent carries it); false when cancelled. */
function dragAt(
  type: "dragenter" | "dragover" | "dragleave" | "drop",
  target: Element,
  dt: ReturnType<typeof dataTransfer>,
  relatedTarget: Element | null = null
): boolean {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 5, relatedTarget })
  Object.defineProperty(event, "dataTransfer", { value: dt })
  return fireEvent(target, event)
}

const grip = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `[data-slot="column-dnd-handle"][data-dnd-item="${id}"]`
  )
  if (el === null) throw new Error(`no grip ${id}`)
  return el
}

const dndList = (id: string, children: string[], group: string) => ({
  id,
  component: "Column",
  children,
  "@accessibility": { label: id },
  dnd: { group, moveAction: { event: { name: `move${id}` } } },
})

const text = (id: string) => ({ id, component: "Text", text: id })

const DROP = { event: { name: "tabDrop", context: { k: "x" } } }

/** A dnd Column L (group g), a Column H (group h) and a Tabs T with 3 tabs, tab 1 hidden. */
function dropSurface(tabsProps: Record<string, unknown> = { dropGroups: ["g"], dropAction: DROP }) {
  return surface(
    [
      { id: "root", component: "Column", children: ["L", "H", "T"] },
      dndList("L", ["a1", "a2"], "g"),
      dndList("H", ["h1"], "h"),
      {
        id: "T",
        component: "Tabs",
        value: { "@path": "/t" },
        changeAction: { event: { name: "tabChanged" } },
        tabs: [
          { title: "T0", child: "c0" },
          { title: "T1", child: "c1", visible: false },
          { title: "T2", child: "c2" },
        ],
        ...tabsProps,
      },
      text("a1"),
      text("a2"),
      text("h1"),
      text("c0"),
      text("c1"),
      text("c2"),
    ],
    { t: 0 }
  )
}

/** dragstart on the grip of `item`, then dragenter and dragover on `target`; the drag's dt. */
function dragOver(item: string, target: Element) {
  const dt = dataTransfer()
  fireEvent.dragStart(grip(item), { dataTransfer: dt })
  const entered = dragAt("dragenter", target, dt)
  const overed = dragAt("dragover", target, dt)
  return { dt, entered, overed }
}

describe("Tabs drop target", () => {
  afterEach(() => {
    dragStore.end()
    vi.restoreAllMocks()
  })

  it("a drop on a tab title fires dropAction once with the full-array index, without selecting", async () => {
    const view = await renderComponent(dropSurface())
    const list = within(view.container).getByRole("tablist")
    expect(list).toHaveAttribute("data-drop-groups", "g")
    const target = tabNamed(view.container, "T2")
    const { dt, overed } = dragOver("a2", target)
    expect(overed).toBe(false)
    expect(dt.dropEffect).toBe("move")
    expect(dragAt("drop", target, dt)).toBe(false)
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("tabDrop")
    expect(action?.sourceComponentId).toBe("T")
    expect(action?.context).toEqual({ k: "x", item: "a2", from: "L", fromIndex: 1, tab: 2 })
    expect(selected(view.container)).toBe("T0")
    expect(view.data("/t")).toBe(0)
    expect(dragStore.current()).toBeNull()
    expect(target).not.toHaveAttribute("data-drop-target")
    expectNoRenderErrors(view)
  })

  it("marks the title while an accepted drag is over it and clears the mark on leave and end", async () => {
    const view = await renderComponent(dropSurface())
    const t0 = tabNamed(view.container, "T0")
    const t2 = tabNamed(view.container, "T2")
    const { dt } = dragOver("a1", t2)
    expect(t2).toHaveAttribute("data-drop-target", "true")
    expect(t0).not.toHaveAttribute("data-drop-target")
    dragAt("dragleave", t2, dt, t0)
    expect(t2).not.toHaveAttribute("data-drop-target")
    dragAt("dragover", t0, dt)
    expect(t0).toHaveAttribute("data-drop-target", "true")
    await act(async () => dragStore.end())
    expect(t0).not.toHaveAttribute("data-drop-target")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("rejects a drag of another group", async () => {
    const view = await renderComponent(dropSurface())
    const target = tabNamed(view.container, "T2")
    const { dt, entered, overed } = dragOver("h1", target)
    expect(entered).toBe(true)
    expect(overed).toBe(true)
    expect(target).not.toHaveAttribute("data-drop-target")
    expect(dragAt("drop", target, dt)).toBe(true)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it.each([
    ["no dropAction", { dropGroups: ["g"] }],
    ["empty dropGroups", { dropGroups: [], dropAction: DROP }],
    ["only dropAction", { dropAction: DROP }],
  ])("is no drop target with %s", async (_name, props) => {
    const view = await renderComponent(dropSurface(props))
    expect(within(view.container).getByRole("tablist")).not.toHaveAttribute("data-drop-groups")
    const target = tabNamed(view.container, "T2")
    const { dt, overed } = dragOver("a1", target)
    expect(overed).toBe(true)
    expect(target).not.toHaveAttribute("data-drop-target")
    dragAt("drop", target, dt)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("inside a dnd Column of the same group the tab title owns the gesture", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["L", "O"] },
          dndList("L", ["a1"], "g"),
          dndList("O", ["T"], "g"),
          {
            id: "T",
            component: "Tabs",
            dropGroups: ["g"],
            dropAction: DROP,
            tabs: [
              { title: "T0", child: "c0" },
              { title: "T1", child: "c1" },
            ],
          },
          text("a1"),
          text("c0"),
          text("c1"),
        ],
        {}
      )
    )
    const target = tabNamed(view.container, "T1")
    const { dt } = dragOver("a1", target)
    dragAt("drop", target, dt)
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action?.name).toBe("tabDrop")
    expect(view.dispatched[0]?.action?.context).toEqual({
      k: "x",
      item: "a1",
      from: "L",
      fromIndex: 0,
      tab: 1,
    })
    expectNoRenderErrors(view)
  })
})
