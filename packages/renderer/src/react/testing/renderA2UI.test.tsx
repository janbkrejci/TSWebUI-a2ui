import { screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { Action, JsonValue } from "@tswebui/protocol/types"
import type { CatalogJson } from "@tswebui/protocol/validate"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import type { OutgoingMessage } from "../../core/client"
import { BASIC_FUNCTIONS } from "../../core/functions/basic/index"
import { type A2uiFunction, FunctionRegistry } from "../../core/functions/registry"
import { createRegistry, defineComponent } from "../registry"
import type { WidgetProps } from "../types"
import { expectNoRenderErrors, renderA2UI } from "./index"

const CATALOG_ID = "https://example.com/harness-test/catalog.json"

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: CATALOG_ID,
  catalogId: CATALOG_ID,
  $defs: {
    anyComponent: {
      type: "object",
      properties: {
        id: { type: "string" },
        component: { enum: ["Box", "Field", "Btn", "Label", "Boom"] },
      },
      required: ["id", "component"],
      additionalProperties: true,
    },
    anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
  },
}

const Box = defineComponent({
  name: "Box",
  impl: ({ children }: WidgetProps) => <div>{children}</div>,
})

const Label = defineComponent({
  name: "Label",
  impl: ({ api, props }: WidgetProps<{ text?: unknown; accessibility?: { label?: unknown } }>) => (
    <span
      data-testid={api.componentId}
      data-errors={api.validation.errors.join("|")}
      data-label={props.accessibility?.label}
    >
      {String(props.text ?? "")}
    </span>
  ),
})

const Field = defineComponent({
  name: "Field",
  impl: ({ api, props }: WidgetProps<{ value?: unknown }>) => (
    <input
      aria-label={api.componentId}
      value={String(props.value ?? "")}
      onChange={(event) => api.write("value", event.target.value)}
    />
  ),
})

const Btn = defineComponent({
  name: "Btn",
  impl: ({ api, def }: WidgetProps) => (
    <button type="button" onClick={() => void api.dispatch(def.action as Action)}>
      {api.componentId}
    </button>
  ),
})

const Boom = defineComponent({
  name: "Boom",
  impl: (): ReactNode => {
    throw new Error("boom")
  },
})

const registry = createRegistry([Box, Label, Field, Btn, Boom] as never[])

const bindingMap = defineBindingMap({
  Box: [{ path: "children", kind: "childList" }],
  Label: [
    { path: "text", kind: "dynamic" },
    { path: "checks", kind: "checks" },
  ],
  Field: [{ path: "value", kind: "dynamic" }],
  Btn: [{ path: "action", kind: "action" }],
})

const base = { registry, catalog, bindingMap }

const createSurface = (surfaceId = "main", catalogId = CATALOG_ID) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId },
})

const updateComponents = (components: object[], surfaceId = "main") => ({
  version: "1.0",
  updateComponents: { surfaceId, components },
})

const updateDataModel = (path: string, value: JsonValue, surfaceId = "main") => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})

describe("renderA2UI", () => {
  it("renders the initial messages and stays clean", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          { id: "root", component: "Box", children: ["greeting"] },
          { id: "greeting", component: "Label", text: { "@path": "/greeting" } },
        ]),
        updateDataModel("/greeting", "hi"),
      ],
      base
    )
    expect(screen.getByTestId("greeting")).toHaveTextContent("hi")
    expect(h.container.querySelector('[data-a2ui-surface="main"]')).not.toBeNull()
    expectNoRenderErrors(h)
    expectNoRenderErrors()
  })

  it("writes bound values two-way; a literal value creates no data", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          { id: "root", component: "Box", children: ["name", "fixed"] },
          { id: "name", component: "Field", value: { "@path": "/name" } },
          { id: "fixed", component: "Field", value: "" },
        ]),
      ],
      base
    )
    await h.user.type(screen.getByLabelText("name"), "ab")
    expect(h.data("/name")).toBe("ab")
    expect(screen.getByLabelText("name")).toHaveValue("ab")
    const before = h.data("/")
    await h.user.type(screen.getByLabelText("fixed"), "x")
    expect(h.data("/")).toEqual(before)
    expect(h.dispatched).toEqual([])
    expectNoRenderErrors(h)
  })

  it("reads @checks and @accessibility of a received component", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          {
            id: "root",
            component: "Label",
            text: "Total",
            "@accessibility": { label: { "@path": "/label" } },
            "@checks": [
              {
                condition: { "@call": "required", args: { value: { "@path": "/email" } } },
                message: "Required",
              },
            ],
          },
        ]),
        updateDataModel("/label", "Sum"),
      ],
      base
    )
    const node = () => screen.getByTestId("root").dataset
    expect(node().label).toBe("Sum")
    expect(node().errors).toBe("Required")
    await h.push([updateDataModel("/email", "x")])
    expect(node().errors).toBe("")
    expectNoRenderErrors(h)
  })

  it("records dispatched actions and applies the handler reply", async () => {
    const handler = vi.fn((message: OutgoingMessage) =>
      "action" in message ? [updateDataModel("/greeting", "sent")] : []
    )
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          { id: "root", component: "Box", children: ["greeting", "btn"] },
          { id: "greeting", component: "Label", text: { "@path": "/greeting" } },
          {
            id: "btn",
            component: "Btn",
            action: { event: { name: "submit", context: { name: { "@path": "/name" } } } },
          },
        ]),
        updateDataModel("/name", "Ann"),
      ],
      { ...base, handler }
    )
    const { dispatched } = h
    await h.user.click(screen.getByRole("button", { name: "btn" }))
    expect(await screen.findByText("sent")).toBeInTheDocument()
    expect(h.dispatched).toHaveLength(1)
    expect(dispatched).toBe(h.dispatched)
    expect(dispatched[0]).toMatchObject({
      action: {
        name: "submit",
        surfaceId: "main",
        sourceComponentId: "btn",
        context: { name: "Ann" },
      },
    })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ action: { name: "submit" } })
    expectNoRenderErrors(h)
  })

  it("push applies server batches, including new surfaces", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([{ id: "root", component: "Label", text: { "@path": "/greeting" } }]),
        updateDataModel("/greeting", "hi"),
      ],
      base
    )
    await h.push([updateDataModel("/greeting", "pushed")])
    expect(screen.getByTestId("root")).toHaveTextContent("pushed")
    await h.push([
      createSurface("second"),
      updateComponents([{ id: "root", component: "Label", text: { "@path": "/x" } }], "second"),
      updateDataModel("/x", "second-x", "second"),
    ])
    const second = h.container.querySelector('[data-a2ui-surface="second"]')
    expect(second).toHaveTextContent("second-x")
    expect(h.data("/x", "second")).toBe("second-x")
    expect(h.data("/greeting")).toBe("pushed")
    expect(() => h.data("/x", "missing")).toThrow(/no surface/)
    expectNoRenderErrors(h)
  })

  it("a render error shows a chip and lands in errors", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          { id: "root", component: "Box", children: ["ok", "boom"] },
          { id: "ok", component: "Label", text: "still here" },
          { id: "boom", component: "Boom" },
        ]),
      ],
      base
    )
    expect(screen.getByTestId("ok")).toHaveTextContent("still here")
    expect(h.container.querySelector('[data-a2ui-render-error="boom"]')).not.toBeNull()
    expect(h.errors).toHaveLength(1)
    expect(h.errors[0]).toMatchObject({
      error: { code: "RENDER_ERROR", surfaceId: "main", componentId: "boom" },
    })
    expect(h.consoleErrors.length).toBeGreaterThan(0)
    expect(() => expectNoRenderErrors(h)).toThrow()
  })

  it("a validation failure is reported in errors", async () => {
    const h = await renderA2UI(
      [createSurface(), updateComponents([{ id: "root", component: "Unknown" }])],
      base
    )
    expect(h.errors.map((message) => message.error.code)).toContain("VALIDATION_FAILED")
    expect(() => expectNoRenderErrors(h)).toThrow()
  })

  it("passes the locale to functions, applies the theme and cleans up on unmount", async () => {
    const echoLocale: A2uiFunction = {
      name: "echoLocale",
      returnType: "string",
      deps: ["locale"],
      execute: (args, ctx) => `${ctx.locale}:${String(args.value)}`,
    }
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([
          {
            id: "root",
            component: "Label",
            text: { "@call": "echoLocale", args: { value: "x" } },
          },
        ]),
      ],
      {
        ...base,
        functions: new FunctionRegistry([...BASIC_FUNCTIONS, echoLocale]),
        locale: "cs",
        theme: "dark",
      }
    )
    expect(screen.getByTestId("root")).toHaveTextContent("cs:x")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe("dark")
    h.unmount()
    expect(document.documentElement.classList.contains("dark")).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe("")
    expect(vi.isMockFunction(console.error)).toBe(false)
    expect(h.session.closed).toBe(true)
    expect(() => h.unmount()).not.toThrow()
    expect(() => expectNoRenderErrors()).toThrow(/no mounted/)
  })

  it("wraps the surfaces in the wrapper", async () => {
    const Wrap = ({ children }: { children?: ReactNode }) => (
      <section data-testid="wrap">{children}</section>
    )
    await renderA2UI(
      [createSurface(), updateComponents([{ id: "root", component: "Label", text: "in" }])],
      { ...base, wrapper: Wrap }
    )
    expect(screen.getByTestId("wrap")).toContainElement(screen.getByTestId("root"))
  })

  it("renders basic-catalog messages without a catalog option", async () => {
    const Text = defineComponent({
      name: "Text",
      impl: ({ props }: WidgetProps<{ text?: unknown }>) => <p>{String(props.text ?? "")}</p>,
    })
    const h = await renderA2UI(
      [
        createSurface("main", BASIC_CATALOG_ID),
        updateComponents([{ id: "root", component: "Text", text: "basic" }]),
      ],
      {
        registry: createRegistry([Text] as never[]),
        bindingMap: defineBindingMap({ Text: [{ path: "text", kind: "dynamic" }] }),
      }
    )
    expect(screen.getByText("basic")).toBeInTheDocument()
    expectNoRenderErrors(h)
  })

  it("records an action even when the handler throws", async () => {
    const h = await renderA2UI(
      [
        createSurface(),
        updateComponents([{ id: "root", component: "Btn", action: { event: { name: "go" } } }]),
      ],
      {
        ...base,
        handler: () => {
          throw new Error("server down")
        },
      }
    )
    await h.user.click(screen.getByRole("button", { name: "root" }))
    expect(h.dispatched).toHaveLength(1)
    expect(h.dispatched[0]).toMatchObject({ action: { name: "go", sourceComponentId: "root" } })
  })

  it("is cleaned up automatically when the test finishes", async () => {
    await renderA2UI(
      [createSurface(), updateComponents([{ id: "root", component: "Label", text: "dark" }])],
      { ...base, theme: "dark" }
    )
    expect(vi.isMockFunction(console.error)).toBe(true)
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("leaves console.error unspied and <html> light after the previous harness", () => {
    expect(vi.isMockFunction(console.error)).toBe(false)
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })
})
