/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import {
  createRegistry,
  defineComponent,
  type RendererConfig,
  RendererProvider,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { buildBindingMap, buildCatalog } from "@tswebui/schemas/build/browser"
import { schema } from "@tswebui/schemas/components/Modal/schema"
import { componentSchema, DynamicString } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, it, onTestFinished } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import {
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { Button } from "../../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover"
import ModalDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of open, title,
// description and dismissible; (3) 2W write of `open` on a trigger click and a user close;
// (4) exact closeAction payload (write before dispatch); (5) checks do not apply (Modal is not
// Checkable), the schema rejects `checks`; (6) keyboard (Escape, Tab trap, focus return) and
// ARIA (dialog name and description); (7) vitest-axe; (8) cs and en close label and fallback title.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Modal", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "modal"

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

// --- Test-local trigger stub ------------------------------------------------------------------
// The trigger tests that need a real catalog Button (C18) use it through renderComponent. This
// stub remains because it also renders a popover for the RF10 case and no catalog popover
// component exists yet. It lives only in this file, so folder discovery never picks it up.

const STUB = "_ModalTestButton"

const StubProps = Type.Object({
  component: Type.Literal(STUB),
  label: DynamicString({ description: "Button text." }),
  popover: Type.Optional(
    Type.String({ description: "When set, a popover with this text opens from a More button." })
  ),
})
type StubDef = Static<typeof StubProps>
const stubSchema = componentSchema(StubProps)

function StubButton({ props }: WidgetProps<StubDef>): ReactNode {
  const label = typeof props.label === "string" ? props.label : ""
  return (
    <>
      <Button type="button">{label}</Button>
      {props.popover !== undefined ? (
        <Popover>
          <PopoverTrigger>More</PopoverTrigger>
          <PopoverContent>{props.popover}</PopoverContent>
        </Popover>
      ) : null}
    </>
  )
}

const StubDefinition = defineComponent({ name: STUB, impl: StubButton })

type StubHarness = {
  readonly registry: ReturnType<typeof createRegistry>
  readonly catalog: ReturnType<typeof buildCatalog>
  readonly bindingMap: ReturnType<typeof buildBindingMap>
}
let stubHarness: StubHarness | undefined

function getStubHarness(): StubHarness {
  if (stubHarness !== undefined) return stubHarness
  const h = componentHarness()
  const schemas = [...h.schemas, { name: STUB, schema: stubSchema }]
  stubHarness = {
    registry: createRegistry([...h.components, StubDefinition]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
  }
  return stubHarness
}

/** Like `renderComponent`, with the stub button registered. */
async function renderWithStub(
  messages: readonly unknown[],
  locale: Language = "cs"
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = getStubHarness()
  const previous = getLanguage()
  setLocale(locale)
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
  })
}

/** Modal root with a stub trigger "Open" (`trig`) and a Text body "Body". */
function modalDef(
  props: Record<string, unknown>,
  data?: Record<string, unknown>,
  extra: readonly Record<string, unknown>[] = []
) {
  return surface(
    [
      { id: "root", component: "Modal", trigger: "trig", content: "body", ...props },
      { id: "trig", component: STUB, label: "Open" },
      { id: "body", component: "Text", text: "Body" },
      ...extra,
    ],
    data
  )
}

const dialog = (): HTMLElement | null => screen.queryByRole("dialog")
const overlay = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')
  if (el === null) throw new Error("no overlay")
  return el
}
/** Radix registers its outside-pointer listener in a setTimeout(0) after opening. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const CLOSE_ACTION = { event: { name: "closed", context: { open: { "@path": "/open" } } } }

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `trigger`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.trigger !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Modal props not found in schema")
}

const PROP_NAMES = [
  "trigger",
  "content",
  "open",
  "title",
  "description",
  "size",
  "dismissible",
  "closeAction",
]

describe("Modal definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ModalDefinition.name).toBe("Modal")
    expect(typeof ModalDefinition.impl).toBe("function")
  })

  it("matches the C16 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect([...(part.required ?? [])].filter((n) => n !== "component").sort()).toEqual([
      "content",
      "trigger",
    ])
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(props.open?.default).toBe(false)
    expect(props.size?.default).toBe("md")
    expect(props.size?.enum).toEqual(["sm", "md", "lg", "xl", "full"])
    expect(props.dismissible?.default).toBe(true)
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Modal")
    expect(defs.length).toBe(2)
    const root = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
    const min = defs[0] as Record<string, unknown>
    expect(Object.keys(min).sort()).toEqual(["component", "content", "id", "trigger"])
  })

  it("rejects a missing trigger or content, unknown keys, checks and an unknown size", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Modal", trigger: "t", content: "c" }
    expect(validate(ok)).toBe(true)
    expect(validate({ id: "root", component: "Modal", content: "c" })).toBe(false)
    expect(validate({ id: "root", component: "Modal", trigger: "t" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, size: "huge" })).toBe(false)
  })

  it("binding map lists the prop kinds", () => {
    const bindings = componentHarness().bindingMap.Modal ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("trigger")).toBe("childId")
    expect(kind("content")).toBe("childId")
    for (const path of ["open", "title", "description", "dismissible"]) {
      expect(kind(path), path).toBe("dynamic")
    }
    expect(kind("closeAction")).toBe("action")
    expect(["literal", undefined]).toContain(kind("size"))
  })
})

describe("Modal examples", () => {
  it("renders the minimal example closed with its trigger", async () => {
    const view = await renderComponent(minimal)
    expect(view.container).toHaveTextContent("Open dialog")
    expect(screen.getByRole("button", { name: "Open dialog" })).toBeInTheDocument()
    expect(dialog()).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example and opens it on a trigger click", async () => {
    const view = await renderComponent(full)
    expect(view.container).toHaveTextContent("Show details")
    expect(dialog()).toBeNull()
    await view.user.click(screen.getByRole("button", { name: "Show details" }))
    const el = await screen.findByRole("dialog", { name: "Order details" })
    expect(el).toHaveTextContent("Review the order before you pay.")
    expect(el).toHaveTextContent("Order #1024, 3 items")
    expect(el.getAttribute("data-size")).toBe("lg")
    expect(view.data("/ui/open")).toBe(true)
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("showDetails")
    expect(action?.sourceComponentId).toBe("show")
    expect(action?.context).toEqual({ orderId: "1024" })
    expectNoRenderErrors(view)
  })
})

describe("Modal behaviour (C16 AT)", () => {
  it("AT a real catalog Button trigger opens the modal and dispatches its action once", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Modal",
            trigger: "trig",
            content: "body",
            open: { "@path": "/open" },
          },
          {
            id: "trig",
            component: "Button",
            child: "trigLabel",
            action: { event: { name: "buy", context: { item: { "@path": "/item" }, k: "v" } } },
          },
          { id: "trigLabel", component: "Text", text: "Open" },
          { id: "body", component: "Text", text: "Body" },
        ],
        { open: false, item: "A-7" }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Open" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Body")
    expect(view.data("/open")).toBe(true)
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("buy")
    expect(action?.sourceComponentId).toBe("trig")
    expect(action?.context).toEqual({ item: "A-7", k: "v" })
    expectNoRenderErrors(view)
  })

  it("AT unbound open: the trigger opens it from local state", async () => {
    const view = await renderWithStub(modalDef({}, { other: 1 }))
    const before = view.data("/")
    await view.user.click(screen.getByRole("button", { name: "Open" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Body")
    expect(view.data("/")).toEqual(before)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT a literal open: true renders open", async () => {
    const view = await renderWithStub(modalDef({ open: true }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Body")
    expectNoRenderErrors(view)
  })

  it("AT bound open opens and closes from data without closeAction", async () => {
    const view = await renderWithStub(
      modalDef({ open: { "@path": "/open" }, closeAction: CLOSE_ACTION }, { open: false })
    )
    expect(dialog()).toBeNull()
    await view.push([dataModel("/open", true)])
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    await view.push([dataModel("/open", false)])
    await waitFor(() => expect(dialog()).toBeNull())
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  const closeCases: readonly [string, (view: RenderA2UIResult) => Promise<void>][] = [
    ["Escape", (view) => view.user.keyboard("{Escape}")],
    ["the X button", (view) => view.user.click(screen.getByRole("button", { name: "Zavřít" }))],
    [
      "a backdrop click",
      async () => {
        await tick()
        // Radix sets pointer-events:none on body, so user.click would throw. DismissableLayer
        // defers a primary-button outside pointerdown until the following click.
        fireEvent.pointerDown(overlay())
        fireEvent.click(overlay())
      },
    ],
  ]

  for (const [name, close] of closeCases) {
    it(`AT ${name} closes, writes false, then fires closeAction`, async () => {
      const view = await renderWithStub(
        modalDef({ open: { "@path": "/open" }, closeAction: CLOSE_ACTION }, { open: true })
      )
      await screen.findByRole("dialog")
      await close(view)
      await waitFor(() => expect(dialog()).toBeNull())
      expect(view.data("/open")).toBe(false)
      expect(view.dispatched).toHaveLength(1)
      const action = view.dispatched[0]?.action
      expect(action?.name).toBe("closed")
      expect(action?.sourceComponentId).toBe("root")
      // The context reads /open after the write, so the write came first.
      expect(action?.context).toEqual({ open: false })
      expectNoRenderErrors(view)
    })
  }

  it("AT dismissible:false blocks Escape, backdrop and the X", async () => {
    const view = await renderWithStub(
      modalDef(
        { open: { "@path": "/open" }, dismissible: false, closeAction: CLOSE_ACTION },
        { open: true }
      )
    )
    const el = await screen.findByRole("dialog")
    expect(within(el).queryByRole("button", { name: "Zavřít" })).toBeNull()
    await view.user.keyboard("{Escape}")
    await tick()
    fireEvent.pointerDown(overlay())
    fireEvent.click(overlay())
    await tick()
    expect(dialog()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
    expect(view.dispatched).toEqual([])
    await view.push([dataModel("/open", false)])
    await waitFor(() => expect(dialog()).toBeNull())
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("§10.2 bound dismissible follows the data model", async () => {
    const view = await renderWithStub(
      modalDef({ open: true, dismissible: { "@path": "/d" } }, { d: false })
    )
    const el = await screen.findByRole("dialog")
    expect(within(el).queryByRole("button", { name: "Zavřít" })).toBeNull()
    await view.push([dataModel("/d", true)])
    expect(within(el).getByRole("button", { name: "Zavřít" })).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("AT focus is trapped in the dialog and returns to the trigger", async () => {
    const view = await renderWithStub(
      surface([
        { id: "root", component: "Modal", trigger: "trig", content: "col" },
        { id: "trig", component: STUB, label: "Open" },
        { id: "col", component: "Column", children: ["b1", "b2"] },
        { id: "b1", component: STUB, label: "First" },
        { id: "b2", component: STUB, label: "Second" },
      ])
    )
    const trigger = screen.getByRole("button", { name: "Open" })
    await view.user.click(trigger)
    const el = await screen.findByRole("dialog")
    await waitFor(() => expect(el.contains(document.activeElement)).toBe(true))
    for (let i = 0; i < 5; i += 1) {
      await view.user.tab()
      expect(el.contains(document.activeElement)).toBe(true)
    }
    await view.user.tab({ shift: true })
    expect(el.contains(document.activeElement)).toBe(true)
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(dialog()).toBeNull())
    await waitFor(() => expect(trigger).toHaveFocus())
    expectNoRenderErrors(view)
  })

  it("AT the accessible title comes from title and the description is linked", async () => {
    const view = await renderWithStub(modalDef({ open: true, title: "Order", description: "Desc" }))
    const el = await screen.findByRole("dialog", { name: "Order" })
    const describedBy = el.getAttribute("aria-describedby")
    expect(describedBy).not.toBeNull()
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent("Desc")
    expect(screen.getByText("Order")).not.toHaveClass("sr-only")
    expectNoRenderErrors(view)
  })

  it("AT without title the hidden title is accessibility.label", async () => {
    const view = await renderWithStub(
      modalDef({ open: true, "@accessibility": { label: "Pick a file" } })
    )
    const el = await screen.findByRole("dialog", { name: "Pick a file" })
    expect(screen.getByText("Pick a file")).toHaveClass("sr-only")
    expect(el.hasAttribute("aria-describedby")).toBe(false)
    expectNoRenderErrors(view)
  })

  for (const locale of ["cs", "en"] as const) {
    it(`AT without title or label the hidden title is the localized fallback (${locale})`, async () => {
      const view = await renderWithStub(modalDef({ open: true }), locale)
      const name = locale === "cs" ? "Dialogové okno" : "Dialog"
      const el = await screen.findByRole("dialog", { name })
      const close = locale === "cs" ? "Zavřít" : "Close"
      expect(within(el).getByRole("button", { name: close })).toBeInTheDocument()
      expectNoRenderErrors(view)
    })
  }

  it("§10.2 bound title and description follow the data model", async () => {
    const view = await renderWithStub(
      modalDef(
        { open: true, title: { "@path": "/t" }, description: { "@path": "/d" } },
        { t: "First", d: "One" }
      )
    )
    const el = await screen.findByRole("dialog", { name: "First" })
    expect(el).toHaveTextContent("One")
    await view.push([dataModel("/t", "Second"), dataModel("/d", "Two")])
    expect(screen.getByRole("dialog", { name: "Second" })).toHaveTextContent("Two")
    expectNoRenderErrors(view)
  })

  it("RF10 Escape closes an inner popover first, then the modal", async () => {
    const view = await renderWithStub(
      surface([
        {
          id: "root",
          component: "Modal",
          trigger: "trig",
          content: "inner",
          open: { "@path": "/open" },
          closeAction: CLOSE_ACTION,
        },
        { id: "trig", component: STUB, label: "Open" },
        { id: "inner", component: STUB, label: "Inner button", popover: "Inner" },
      ]).concat([dataModel("/", { open: true })])
    )
    await screen.findByRole("dialog")
    await view.user.click(screen.getByRole("button", { name: "More" }))
    await screen.findByText("Inner")
    expect(
      screen
        .getByText("Inner")
        .closest("[data-overlay-portal]")
        ?.getAttribute("data-overlay-portal")
    ).toBe("modal")
    // Inside the dialog (focus trap, aria-hidden), outside the panel that scrolls.
    const portal = screen.getByText("Inner").closest("[data-overlay-portal]")
    expect(portal?.closest('[data-slot="modal-content"]')).not.toBeNull()
    expect(portal?.closest('[data-slot="modal-panel"]')).toBeNull()
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByText("Inner")).toBeNull())
    expect(dialog()).not.toBeNull()
    expect(view.dispatched).toEqual([])
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(dialog()).toBeNull())
    expect(view.data("/open")).toBe(false)
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["closed"])
    expectNoRenderErrors(view)
  })

  it("size classes and the bottom-sheet layout", async () => {
    const view = await renderWithStub(modalDef({ open: true, size: "sm" }))
    const el = await screen.findByRole("dialog")
    expect(el.getAttribute("data-size")).toBe("sm")
    expect(el).toHaveClass("sm:max-w-sm", "w-full")
    expect(el.querySelector('[data-slot="modal-panel"]')).toHaveClass(
      "rounded-b-none",
      "sm:rounded-b-lg"
    )
    expect(el.parentElement).toHaveClass("items-end", "sm:items-center")
    view.unmount()

    const second = await renderWithStub(modalDef({ open: true, size: "full" }))
    const wide = await screen.findByRole("dialog")
    expect(wide.getAttribute("data-size")).toBe("full")
    expect(wide).toHaveClass("sm:max-w-[98vw]")
    expectNoRenderErrors(second)
  })

  it("default size is md", async () => {
    const view = await renderWithStub(modalDef({ open: true }))
    const el = await screen.findByRole("dialog")
    expect(el.getAttribute("data-size")).toBe("md")
    expect(el).toHaveClass("sm:max-w-lg")
    expectNoRenderErrors(view)
  })

  it("an open modal has no axe violations", async () => {
    const view = await renderWithStub(modalDef({ open: true, title: "Order", description: "Desc" }))
    await screen.findByRole("dialog")
    expect(await axe(document.body)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })
})
