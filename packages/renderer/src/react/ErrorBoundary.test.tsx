import { act, render, screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import type { ComponentDef, JsonValue } from "@tswebui/protocol/types"
import { type ReactNode, useEffect } from "react"
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import type { OutgoingError } from "../core/client"
import { BASIC_FUNCTIONS } from "../core/functions/basic/index"
import { FunctionRegistry } from "../core/functions/registry"
import { Surface } from "../core/surface"
import { type RenderErrorLabel, RenderErrorProvider, reportRenderFailure } from "./ErrorBoundary"
import { RendererProvider } from "./hooks"
import { createRegistry, defineComponent } from "./registry"
import { SurfaceView } from "./SurfaceView"
import type { WidgetProps } from "./types"

const Box = defineComponent({
  name: "Box",
  impl: ({ api, children }: WidgetProps) => <div data-testid={api.componentId}>{children}</div>,
})

const Label = defineComponent({
  name: "Label",
  impl: ({ api, props }: WidgetProps<{ text?: unknown }>) => (
    <span data-testid={api.componentId}>{String(props.text ?? "")}</span>
  ),
})

const Bomb = defineComponent({
  name: "Bomb",
  impl: ({ def, props }: WidgetProps<{ fail?: unknown }>) => {
    if (props.fail) throw new Error(String(def.message ?? "boom"))
    return <span data-testid="bomb">ok</span>
  },
})

let mounts = 0

const Counter = defineComponent({
  name: "Counter",
  impl: ({ def }: WidgetProps) => {
    useEffect(() => {
      mounts += 1
    }, [])
    return <span data-testid="counter">{String(def.caption ?? "")}</span>
  },
})

const registry = createRegistry([Box, Label, Bomb, Counter] as never[])

const bindingMap = defineBindingMap({
  Box: [{ path: "children", kind: "childList" }],
  Label: [{ path: "text", kind: "dynamic" }],
  Bomb: [{ path: "fail", kind: "dynamic" }],
})

const functions = new FunctionRegistry(BASIC_FUNCTIONS)

let surface: Surface
let report: Mock<(message: OutgoingError) => void>

const defs = (...list: ComponentDef[]) => act(() => void surface.upsertComponents(list))
const setData = (path: string, value: JsonValue) => act(() => surface.data.set(path, value))

function view(): ReactNode {
  return <SurfaceView surface={surface} />
}

function mount(label?: RenderErrorLabel) {
  return render(
    <RendererProvider config={{ registry, bindingMap, functions }}>
      <RenderErrorProvider report={report} {...(label === undefined ? {} : { label })}>
        {view()}
      </RenderErrorProvider>
    </RendererProvider>
  )
}

const chip = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-a2ui-render-error="${id}"]`)

const renderError = (message: string, componentId = "b") => ({
  version: "1.0",
  error: { code: "RENDER_ERROR", surfaceId: "s", message, componentId },
})

beforeEach(() => {
  mounts = 0
  surface = new Surface({ id: "s", catalogId: "test" })
  report = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("ErrorBoundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  function failingTree() {
    surface.upsertComponents([
      { id: "root", component: "Box", children: ["b", "a"] },
      { id: "b", component: "Bomb", fail: true },
      { id: "a", component: "Label", text: { "@path": "/t" } },
    ])
    surface.data.set("/t", "A")
  }

  it("shows a chip for a throwing widget and keeps its siblings", () => {
    failingTree()
    const { container } = mount()
    expect(chip(container, "b")?.textContent).toBe("⚠ Bomb #b")
    expect(screen.getByTestId("a").textContent).toBe("A")
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(renderError("boom"))
  })

  it("reports once despite repeated renders, again for a new message", () => {
    failingTree()
    const { container } = mount()
    setData("/t", "B")
    setData("/t", "C")
    defs({ id: "root", component: "Box", children: ["b", "a"] })
    defs({ id: "b", component: "Bomb", fail: true })
    expect(screen.getByTestId("a").textContent).toBe("C")
    expect(chip(container, "b")).not.toBeNull()
    expect(report).toHaveBeenCalledTimes(1)

    defs({ id: "b", component: "Bomb", fail: true, message: "other" })
    expect(report).toHaveBeenCalledTimes(2)
    expect(report).toHaveBeenLastCalledWith(renderError("other"))
  })

  it("a fixed definition restores the widget", () => {
    failingTree()
    const { container } = mount()
    defs({ id: "b", component: "Bomb", fail: false })
    expect(screen.getByTestId("bomb").textContent).toBe("ok")
    expect(chip(container, "b")).toBeNull()
  })

  it("a bound failure stays caught until a new definition version", () => {
    surface.upsertComponents([
      { id: "root", component: "Box", children: ["b"] },
      { id: "b", component: "Bomb", fail: { "@path": "/f" } },
    ])
    surface.data.set("/f", true)
    const { container } = mount()
    expect(chip(container, "b")).not.toBeNull()
    setData("/f", false)
    expect(chip(container, "b")).not.toBeNull()
    defs({ id: "b", component: "Bomb", fail: { "@path": "/f" } })
    expect(screen.getByTestId("bomb").textContent).toBe("ok")
    expect(chip(container, "b")).toBeNull()
  })

  it("uses the injected label", () => {
    failingTree()
    const { container } = mount((info) => `ERR ${info.code} ${info.componentId}`)
    expect(chip(container, "b")?.textContent).toBe("ERR RENDER_ERROR b")
  })

  it("renders the default chip without a RenderErrorProvider", () => {
    failingTree()
    const { container } = render(
      <RendererProvider config={{ registry, bindingMap, functions }}>{view()}</RendererProvider>
    )
    expect(chip(container, "b")?.textContent).toBe("⚠ Bomb #b")
    expect(screen.getByTestId("a").textContent).toBe("A")
  })
})

describe("cycles", () => {
  it("reports CYCLE_DETECTED once", () => {
    const error = vi.spyOn(console, "error")
    surface.upsertComponents([
      { id: "root", component: "Box", children: ["x"] },
      { id: "x", component: "Box", children: ["root"] },
    ])
    const { container } = mount()
    const cycle = container.querySelector('[data-a2ui-cycle="root"]')
    expect(cycle?.textContent).toBe("⚠ Box #root")
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith({
      version: "1.0",
      error: {
        code: "CYCLE_DETECTED",
        surfaceId: "s",
        componentId: "root",
        message: expect.stringContaining("root"),
      },
    })
    setData("/z", 1)
    defs({ id: "x", component: "Box", children: ["root"] })
    expect(container.querySelector('[data-a2ui-cycle="root"]')).not.toBeNull()
    expect(report).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })
})

describe("no remount", () => {
  it("an ordinary definition update keeps the widget mounted", () => {
    surface.upsertComponents([{ id: "root", component: "Counter", caption: "one" }])
    mount()
    expect(mounts).toBe(1)
    defs({ id: "root", component: "Counter", caption: "two" })
    expect(screen.getByTestId("counter").textContent).toBe("two")
    expect(mounts).toBe(1)
  })
})

describe("reportRenderFailure", () => {
  it("dedupes per surface instance", () => {
    const info = {
      code: ERROR_CODES.RENDER_ERROR,
      component: "Bomb",
      componentId: "b",
      message: "boom",
    }
    const other = new Surface({ id: "s", catalogId: "test" })
    expect(reportRenderFailure(surface, info, report)).toBe(true)
    expect(reportRenderFailure(surface, info, report)).toBe(false)
    expect(reportRenderFailure(other, info, report)).toBe(true)
    expect(reportRenderFailure(other, info, undefined)).toBe(false)
    expect(report).toHaveBeenCalledTimes(2)
  })
})
