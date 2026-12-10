import { act, fireEvent, screen, within } from "@testing-library/react"
import { type RendererConfig, RendererProvider, WindowLayerProvider } from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import type { ReactNode } from "react"
import type { Props as RndProps } from "react-rnd"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { getLanguage, LOCALE_STORAGE_KEY, setLocale, toLocaleTag } from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { componentHarness } from "../../testing/renderComponent"

// Drag, resize, center, fit-to-content and parent resize (C46 AT) against a stub Rnd that records
// its props, so the tests call the Rnd callbacks directly. The real Rnd runs in Window.test.tsx.

const rnd = vi.hoisted(() => ({ last: null as RndProps | null }))

vi.mock("react-rnd", () => ({
  Rnd: (props: RndProps) => {
    rnd.last = props
    const { x, y } = props.position ?? { x: 0, y: 0 }
    const size = props.size ?? { width: "auto", height: "auto" }
    return (
      <div
        data-slot="window-frame"
        style={{
          ...props.style,
          position: "absolute",
          transform: `translate(${x}px, ${y}px)`,
          width: size.width,
          height: size.height,
        }}
      >
        {props.children}
      </div>
    )
  },
}))

/** ResizeObserver stub that lets a test fire the observed callbacks. */
const observers = new Set<() => void>()
class ObserverStub {
  private readonly callback: () => void
  constructor(callback: () => void) {
    this.callback = callback
  }
  observe(): void {
    observers.add(this.callback)
  }
  unobserve(): void {}
  disconnect(): void {
    observers.delete(this.callback)
  }
}
vi.stubGlobal("ResizeObserver", ObserverStub)

/** Size reported by the window layer (the frame's parent). */
const layerSize = { width: 1000, height: 800 }
/** Size reported by a modal window's fixed host (the viewport). */
const viewportSize = { width: 1200, height: 900 }
const isLayer = (el: Element): boolean => el.hasAttribute("data-a2ui-window-layer")
const isModalHost = (el: Element): boolean => el.getAttribute("data-slot") === "window-modal-layer"

beforeEach(() => {
  rnd.last = null
  observers.clear()
  layerSize.width = 1000
  layerSize.height = 800
  viewportSize.width = 1200
  viewportSize.height = 900
  const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (
    this: Element
  ) {
    if (isModalHost(this)) return viewportSize.width
    return isLayer(this) ? layerSize.width : 0
  })
  const height = vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (
    this: Element
  ) {
    if (isModalHost(this)) return viewportSize.height
    return isLayer(this) ? layerSize.height : 0
  })
  return () => {
    width.mockRestore()
    height.mockRestore()
  }
})

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"

function windowDef(props: Record<string, unknown>, data?: Record<string, unknown>): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: "win", catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: "win",
        components: [
          { id: "root", component: "Window", child: "body", ...props },
          { id: "body", component: "Text", text: "Body" },
        ],
      },
    },
  ]
  if (data !== undefined) {
    messages.push({
      version: "1.0",
      updateDataModel: { surfaceId: "win", path: "/", value: data },
    })
  }
  return messages
}

// Window is loaded lazily (LazyWindow): every render waits for its chunk, so the tests can query
// the frame right away. LazyWindow.test.tsx covers the suspended first render.
async function settleLazyWindow(): Promise<void> {
  await act(async () => {
    await import("./Window")
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

/** Renders inside a window layer, so the frame's parent is the sized layer. */
async function render(messages: readonly unknown[]): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = componentHarness()
  const previous = getLanguage()
  setLocale("cs")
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
      <OverlayProvider>
        <WindowLayerProvider>{children}</WindowLayerProvider>
      </OverlayProvider>
    </RendererProvider>
  )
  const view = await renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag("cs"),
    wrapper,
  })
  await settleLazyWindow()
  return view
}

const props = (): RndProps => {
  if (rnd.last === null) throw new Error("Rnd not rendered")
  return rnd.last
}
const position = () => props().position
const size = () => props().size

const drag = (x: number, y: number): void => {
  const data = { x, y, node: document.body, deltaX: 0, deltaY: 0, lastX: x, lastY: y }
  act(() => {
    props().onDragStart?.(new MouseEvent("mousedown"), data)
  })
  act(() => {
    props().onDragStop?.(new MouseEvent("mouseup"), data)
  })
}

const resize = (x: number, y: number, width: number, height: number): void => {
  const ref = document.createElement("div")
  ref.style.width = `${width}px`
  ref.style.height = `${height}px`
  act(() => {
    props().onResizeStop?.(
      new MouseEvent("mouseup"),
      "right",
      ref,
      { width: 0, height: 0 },
      { x, y }
    )
  })
}

const fireParentResize = (width: number, height: number): void => {
  layerSize.width = width
  layerSize.height = height
  act(() => {
    for (const callback of observers) callback()
  })
}

const button = (name: string): HTMLElement =>
  within(screen.getByRole("dialog")).getByRole("button", { name })

describe("Window drag and resize clamping (C46 AT, mocked Rnd)", () => {
  it("AT drag stop clamps the position to the parent", async () => {
    const view = await render(windowDef({}))
    expect(position()).toEqual({ x: 100, y: 100 })
    drag(2000, 2000)
    expect(position()).toEqual({ x: 600, y: 760 })
    drag(-50, -10)
    expect(position()).toEqual({ x: 0, y: 0 })
    drag(250, 120)
    expect(position()).toEqual({ x: 250, y: 120 })
    expect(view.data("/")).toEqual({})
    expectNoRenderErrors(view)
  })

  it("a minimized window clamps with its own 200px width", async () => {
    const view = await render(windowDef({ state: "minimized" }))
    expect(size()).toEqual({ width: 200, height: 40 })
    drag(2000, 2000)
    expect(position()).toEqual({ x: 800, y: 760 })
    expectNoRenderErrors(view)
  })

  it("resize stop clamps the edges to the parent and applies the min size", async () => {
    const view = await render(windowDef({}))
    resize(300, 100, 900, 900)
    expect(position()).toEqual({ x: 300, y: 100 })
    expect(size()).toEqual({ width: 700, height: 700 })
    resize(300, 100, 50, 50)
    expect(size()).toEqual({ width: 200, height: 100 })
    expectNoRenderErrors(view)
  })

  it("wires the title bar as the drag handle and resizes only in normal state", async () => {
    const view = await render(windowDef({ state: { "@path": "/s" } }, { s: "normal" }))
    const el = screen.getByRole("dialog")
    expect(props().dragHandleClassName).toBe("window-drag-handle")
    expect(el.querySelector('[data-slot="window-titlebar"]')).toHaveClass("window-drag-handle")
    const cancel = props().cancel ?? ""
    expect(el.querySelector('[data-slot="window-controls"]')?.matches(cancel)).toBe(true)
    expect(props().enableResizing).toBe(true)
    expect(props().disableDragging).toBe(false)
    expect(props().minWidth).toBe(200)
    expect(props().minHeight).toBe(100)
    fireEvent.click(button("Minimalizovat"))
    expect(props().enableResizing).toBe(false)
    expectNoRenderErrors(view)
  })

  it("disables text selection during drag and resize and restores it", async () => {
    document.body.style.userSelect = "text"
    onTestFinished(() => {
      document.body.style.userSelect = ""
    })
    const view = await render(windowDef({}))
    const data = { x: 0, y: 0, node: document.body, deltaX: 0, deltaY: 0, lastX: 0, lastY: 0 }
    act(() => {
      props().onDragStart?.(new MouseEvent("mousedown"), data)
    })
    expect(document.body.style.userSelect).toBe("none")
    act(() => {
      props().onDragStop?.(new MouseEvent("mouseup"), data)
    })
    expect(document.body.style.userSelect).toBe("text")
    const ref = document.createElement("div")
    act(() => {
      props().onResizeStart?.(
        new MouseEvent("mousedown") as unknown as Parameters<
          NonNullable<RndProps["onResizeStart"]>
        >[0],
        "right",
        ref
      )
    })
    expect(document.body.style.userSelect).toBe("none")
    resize(100, 100, 500, 300)
    expect(document.body.style.userSelect).toBe("text")
    // A window removed mid-drag restores the value too.
    act(() => {
      props().onDragStart?.(new MouseEvent("mousedown"), data)
    })
    expect(document.body.style.userSelect).toBe("none")
    view.unmount()
    expect(document.body.style.userSelect).toBe("text")
  })
})

describe("Window minimize, maximize and restore geometry (C46 AT)", () => {
  it("AT restore returns to the saved rect; minimized keeps its own position", async () => {
    const view = await render(windowDef({ state: { "@path": "/s" } }, { s: "normal" }))
    drag(300, 200)
    fireEvent.click(button("Minimalizovat"))
    expect(size()).toEqual({ width: 200, height: 40 })
    expect(position()).toEqual({ x: 300, y: 200 })
    drag(50, 60)
    expect(position()).toEqual({ x: 50, y: 60 })
    fireEvent.click(button("Obnovit"))
    expect(view.data("/s")).toBe("normal")
    expect(position()).toEqual({ x: 300, y: 200 })
    expect(size()).toEqual({ width: 400, height: 300 })
    expect(props().enableResizing).toBe(true)
    fireEvent.click(button("Minimalizovat"))
    expect(position()).toEqual({ x: 50, y: 60 })
    fireEvent.click(button("Obnovit"))
    fireEvent.click(button("Maximalizovat"))
    expect(position()).toEqual({ x: 0, y: 0 })
    fireEvent.click(button("Obnovit"))
    expect(position()).toEqual({ x: 300, y: 200 })
    expect(size()).toEqual({ width: 400, height: 300 })
    expectNoRenderErrors(view)
  })

  it("AT parent resize keeps a maximized window filling the parent", async () => {
    const view = await render(windowDef({ state: { "@path": "/s" } }, { s: "maximized" }))
    expect(position()).toEqual({ x: 0, y: 0 })
    expect(size()).toEqual({ width: 1000, height: 800 })
    expect(props().disableDragging).toBe(true)
    expect(props().enableResizing).toBe(false)
    fireParentResize(1200, 900)
    expect(size()).toEqual({ width: 1200, height: 900 })
    fireParentResize(640, 480)
    expect(size()).toEqual({ width: 640, height: 480 })
    expect(position()).toEqual({ x: 0, y: 0 })
    expectNoRenderErrors(view)
  })

  it("parent resize keeps a normal window visible", async () => {
    const view = await render(windowDef({ x: 550, y: 100 }))
    expect(position()).toEqual({ x: 550, y: 100 })
    fireParentResize(800, 600)
    expect(position()).toEqual({ x: 400, y: 100 })
    expect(size()).toEqual({ width: 400, height: 300 })
    expectNoRenderErrors(view)
  })
})

/** Content height reported by the inner content wrapper. */
const stubContentHeight = (value: number): void => {
  const spy = vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (
    this: Element
  ) {
    return this.getAttribute("data-slot") === "window-content-inner" ? value : 0
  })
  onTestFinished(() => spy.mockRestore())
}

describe("Window center and fit to content (C46 AT)", () => {
  it("center moves the window to the middle of the parent", async () => {
    const view = await render(windowDef({}))
    fireEvent.click(button("Vycentrovat na obrazovku"))
    expect(position()).toEqual({ x: 300, y: 250 })
    expect(size()).toEqual({ width: 400, height: 300 })
    expectNoRenderErrors(view)
  })

  it("AT fit-to-content sets content + paddings + scrollbar + 40 header + 2 border", async () => {
    stubContentHeight(200)
    const view = await render(windowDef({ autoFit: false }))
    expect(size()).toEqual({ width: 400, height: 300 })
    fireEvent.click(button("Přizpůsobit obsahu"))
    // jsdom computes no padding or scrollbar: 200 + 0 + 0 + 40 + 2.
    expect(size()).toEqual({ width: 400, height: 242 })
    expectNoRenderErrors(view)
  })

  it("autoFit fits the height on mount and the frame fades in after measuring", async () => {
    stubContentHeight(200)
    const view = await render(windowDef({}))
    expect(size()).toEqual({ width: 400, height: 242 })
    expect(props().style?.opacity).toBe(1)
    expectNoRenderErrors(view)
  })

  it("fit-to-content stays inside the parent", async () => {
    stubContentHeight(2000)
    const view = await render(windowDef({ y: 100, autoFit: false }))
    fireEvent.click(button("Přizpůsobit obsahu"))
    expect(size()).toEqual({ width: 400, height: 700 })
    expectNoRenderErrors(view)
  })
})

/** A surface whose root is a Window titled `title` with a Text body. */
function windowSurface(surfaceId: string, title: string, props: Record<string, unknown> = {}) {
  return [
    { version: "1.0", createSurface: { surfaceId, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId,
        components: [
          { id: "root", component: "Window", child: "body", title, ...props },
          { id: "body", component: "Text", text: title },
        ],
      },
    },
  ]
}

/** The stub frame translate of the window titled `name`. */
const translateOf = (name: string): string =>
  screen.getByRole("dialog", { name }).parentElement?.style.transform ?? ""

describe("Window cascade (architecture §7.3, mocked Rnd)", () => {
  it("AT cascades three windows without x/y by 24 px", async () => {
    const view = await render([
      ...windowSurface("a", "A"),
      ...windowSurface("b", "B"),
      ...windowSurface("c", "C"),
    ])
    expect(translateOf("A")).toBe("translate(100px, 100px)")
    expect(translateOf("B")).toBe("translate(124px, 124px)")
    expect(translateOf("C")).toBe("translate(148px, 148px)")
    expectNoRenderErrors(view)
  })

  it("a window with x or y keeps its props and takes no slot", async () => {
    const view = await render([
      ...windowSurface("a", "A"),
      ...windowSurface("b", "B", { x: 10 }),
      ...windowSurface("c", "C"),
    ])
    expect(translateOf("A")).toBe("translate(100px, 100px)")
    expect(translateOf("B")).toBe("translate(10px, 100px)")
    expect(translateOf("C")).toBe("translate(124px, 124px)")
    expectNoRenderErrors(view)
  })

  it("deleting a surface frees its slot for the next window", async () => {
    const view = await render([...windowSurface("a", "A"), ...windowSurface("b", "B")])
    await view.push([{ version: "1.0", deleteSurface: { surfaceId: "a" } }])
    expect(screen.queryByRole("dialog", { name: "A" })).toBeNull()
    await view.push(windowSurface("c", "C"))
    expect(translateOf("B")).toBe("translate(124px, 124px)")
    expect(translateOf("C")).toBe("translate(100px, 100px)")
    expectNoRenderErrors(view)
  })
})

describe("Window modal placement (mocked Rnd)", () => {
  it("a modal window without x/y opens centred on the viewport", async () => {
    const view = await render(windowDef({ modal: true, autoFit: false }))
    expect(position()).toEqual({ x: 400, y: 300 })
    expect(size()).toEqual({ width: 400, height: 300 })
    expectNoRenderErrors(view)
  })

  it("the centring uses the fitted height", async () => {
    stubContentHeight(200)
    const view = await render(windowDef({ modal: true }))
    expect(size()).toEqual({ width: 400, height: 242 })
    expect(position()).toEqual({ x: 400, y: 329 })
    expectNoRenderErrors(view)
  })

  it("a tall modal window is capped to the viewport height and centred at the top", async () => {
    stubContentHeight(2000)
    const view = await render(windowDef({ modal: true }))
    expect(size()).toEqual({ width: 400, height: 900 })
    expect(position()).toEqual({ x: 400, y: 0 })
    expectNoRenderErrors(view)
  })

  it("a modal window re-centres on every open", async () => {
    const view = await render(
      windowDef({ modal: true, autoFit: false, open: { "@path": "/open" } }, { open: true })
    )
    drag(10, 10)
    expect(position()).toEqual({ x: 10, y: 10 })
    const setOpen = (value: boolean) => ({
      version: "1.0",
      updateDataModel: { surfaceId: "win", path: "/open", value },
    })
    await view.push([setOpen(false)])
    expect(screen.queryByRole("dialog")).toBeNull()
    await view.push([setOpen(true)])
    expect(position()).toEqual({ x: 400, y: 300 })
    expectNoRenderErrors(view)
  })

  it("a modal window with x or y keeps its position", async () => {
    const view = await render(windowDef({ modal: true, x: 30, y: 40, autoFit: false }))
    expect(position()).toEqual({ x: 30, y: 40 })
    expectNoRenderErrors(view)
  })

  it("a non-modal window still cascades from (100, 100) in the window layer", async () => {
    const view = await render(windowDef({ autoFit: false }))
    expect(position()).toEqual({ x: 100, y: 100 })
    expect(document.querySelector('[data-slot="window-modal-layer"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("a modal window takes no cascade slot", async () => {
    const view = await render([
      ...windowSurface("m", "M", { modal: true, autoFit: false }),
      ...windowSurface("a", "A"),
      ...windowSurface("b", "B"),
    ])
    expect(translateOf("M")).toBe("translate(400px, 300px)")
    expect(translateOf("A")).toBe("translate(100px, 100px)")
    expect(translateOf("B")).toBe("translate(124px, 124px)")
    expectNoRenderErrors(view)
  })

  it("drag of a modal window clamps to the viewport", async () => {
    const view = await render(windowDef({ modal: true, autoFit: false }))
    drag(5000, 5000)
    expect(position()).toEqual({ x: 800, y: 860 })
    expectNoRenderErrors(view)
  })
})
