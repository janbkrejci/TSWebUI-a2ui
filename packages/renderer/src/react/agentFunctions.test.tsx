/** Bindings, checks and actions that call functions on the agent, and user activation (VD7). */
import { act, screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { Action, JsonValue } from "@tswebui/protocol/types"
import type { CatalogJson } from "@tswebui/protocol/validate"
import { afterEach, describe, expect, it, vi } from "vitest"
import { openUrl } from "../core/functions/basic/openUrl"
import { FunctionRegistry } from "../core/functions/registry"
import { createRegistry, defineComponent } from "./registry"
import { renderA2UI } from "./testing/index"
import type { WidgetProps } from "./types"
import { CHECK_DEBOUNCE_MS } from "./widgetApi"

const CATALOG_ID = "https://example.com/agent-functions/catalog.json"

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: CATALOG_ID,
  catalogId: CATALOG_ID,
  $defs: {
    anyComponent: {
      type: "object",
      properties: { id: { type: "string" }, component: { enum: ["Box", "Label", "Btn"] } },
      required: ["id", "component"],
      additionalProperties: true,
    },
    anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
  },
}

const registry = createRegistry([
  defineComponent({
    name: "Box",
    impl: ({ children }: WidgetProps) => <div>{children}</div>,
  }),
  defineComponent({
    name: "Label",
    impl: ({ api, props }: WidgetProps<{ text?: unknown }>) => (
      <span data-testid={api.componentId} data-errors={api.validation.errors.join("|")}>
        {String(props.text ?? "")}
      </span>
    ),
  }),
  defineComponent({
    name: "Btn",
    impl: ({ api, def }: WidgetProps) => (
      <button type="button" onClick={() => void api.dispatch(def.action as Action)}>
        go
      </button>
    ),
  }),
])

const bindingMap = defineBindingMap({
  Label: [
    { path: "text", kind: "dynamic" },
    { path: "checks", kind: "checks" },
  ],
  Btn: [{ path: "action", kind: "action" }],
})

type Answer = { value: JsonValue } | { error: { code: string; message: string } }

/** Renders `components` below a Box; the agent answers when the test calls `answer`. */
async function mount(
  components: readonly { readonly id: string; readonly [k: string]: unknown }[]
) {
  const asked: { id: string; name: string; args: unknown }[] = []
  const harness = await renderA2UI(
    [
      { version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID } },
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "s",
          components: [
            { id: "root", component: "Box", children: components.map((c) => c.id) },
            ...components,
          ],
        },
      },
    ],
    {
      registry,
      bindingMap,
      catalog,
      functions: new FunctionRegistry([openUrl]),
      handler: (message) => {
        if ("callAgentFunction" in message) {
          const { functionCallId, callFunction } = message.callAgentFunction
          asked.push({
            id: functionCallId,
            name: callFunction["@call"],
            args: callFunction.args,
          })
        }
        return []
      },
    }
  )
  const answer = (index: number, result: Answer) =>
    harness.push([
      {
        version: "1.0",
        agentFunctionResponse: { functionCallId: asked[index]?.id, ...result },
      },
    ])
  return { harness, asked, answer }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("agent functions", () => {
  it("fill a bound prop in when the answer arrives", async () => {
    const { asked, answer } = await mount([
      { id: "a", component: "Label", text: { "@call": "greeting", args: { user: "Ada" } } },
    ])
    expect(screen.getByTestId("a")).toHaveTextContent("")
    expect(asked.map((call) => call.name)).toEqual(["greeting"])
    await answer(0, { value: "Hello Ada" })
    expect(screen.getByTestId("a")).toHaveTextContent("Hello Ada")
    expect(asked).toHaveLength(1)
  })

  it("leave the siblings alone when they fail, and report it once", async () => {
    const { harness, asked, answer } = await mount([
      { id: "a", component: "Label", text: { "@call": "title" } },
      { id: "b", component: "Label", text: "static" },
    ])
    await answer(0, { error: { code: "EXECUTION_ERROR", message: "down" } })
    expect(screen.getByTestId("a")).toHaveTextContent("")
    expect(screen.getByTestId("b")).toHaveTextContent("static")
    expect(harness.errors.map((message) => message.error)).toEqual([
      { code: "EXPRESSION_ERROR", functionCallId: asked[0]?.id, message: "down" },
    ])
  })

  it("do not fail a check while it waits", async () => {
    const check = { condition: { "@call": "isFree" }, message: "Taken" }
    const { answer } = await mount([{ id: "a", component: "Label", text: "x", "@checks": [check] }])
    expect(screen.getByTestId("a")).toHaveAttribute("data-errors", "")
    await answer(0, { value: false })
    expect(screen.getByTestId("a")).toHaveAttribute("data-errors", "Taken")
  })

  it("put their value into the event of an action, which waits for it", async () => {
    const { harness, asked, answer } = await mount([
      {
        id: "b",
        component: "Btn",
        action: { event: { name: "buy", context: { price: { "@call": "price" }, n: 1 } } },
      },
    ])
    expect(asked).toEqual([])
    await harness.user.click(screen.getByRole("button"))
    expect(harness.dispatched).toEqual([])
    await answer(0, { value: { amount: "5" } })
    expect(harness.dispatched.map((m) => m.action.context)).toEqual([
      { price: { amount: "5" }, n: 1 },
    ])
    await harness.user.click(screen.getByRole("button"))
    await answer(1, { error: { code: "X", message: "no" } })
    expect(harness.dispatched).toHaveLength(1)
    expect(harness.errors).toHaveLength(1)
  })

  it("send no event from a surface deleted meanwhile", async () => {
    const { harness } = await mount([
      {
        id: "b",
        component: "Btn",
        action: { event: { name: "buy", context: { p: { "@call": "f" } } } },
      },
    ])
    await harness.user.click(screen.getByRole("button"))
    await harness.push([{ version: "1.0", deleteSurface: { surfaceId: "s" } }])
    expect(harness.dispatched).toEqual([])
    expect(harness.errors).toEqual([])
  })
})

describe("checks that call the agent", () => {
  const isFree = { condition: { "@call": "isFree", args: { code: { "@path": "/code" } } } }
  const taken = { valid: false, message: "Taken" }
  const set = (value: string) => ({
    version: "1.0",
    updateDataModel: { surfaceId: "s", path: "/code", value },
  })
  /** Longer than the debounce. */
  const settle = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, CHECK_DEBOUNCE_MS + 100)))
  const codes = (asked: readonly { args: unknown }[]) =>
    asked.map((call) => (call.args as { code?: string }).code)

  it("ask at once when they mount, and once for a burst of changes", async () => {
    const { harness, asked, answer } = await mount([
      { id: "a", component: "Label", "@checks": [isFree] },
      { id: "b", component: "Label", "@checks": [isFree] },
    ])
    expect(codes(asked), "identical checks share the call").toEqual([undefined])
    await answer(0, { value: { valid: true } })
    for (const code of ["1", "12", "123"]) await harness.push([set(code)])
    expect(asked).toHaveLength(1)
    await settle()
    expect(codes(asked)).toEqual([undefined, "123"])
    await answer(1, { value: taken })
    expect(screen.getByTestId("a")).toHaveAttribute("data-errors", "Taken")
    expect(screen.getByTestId("b")).toHaveAttribute("data-errors", "Taken")
  })

  it("ask again for a value they asked about before", async () => {
    const { harness, asked, answer } = await mount([
      { id: "a", component: "Label", "@checks": [isFree] },
    ])
    const answers = [{ valid: true }, taken, { valid: true }]
    for (const [i, code] of ["1", "2", "1"].entries()) {
      await harness.push([set(code)])
      // The answer about the old value does not speak about the new one.
      expect(screen.getByTestId("a")).toHaveAttribute("data-errors", "")
      await settle()
      await answer(i + 1, { value: answers[i] as JsonValue })
    }
    expect(codes(asked)).toEqual([undefined, "1", "2", "1"])
    expect(screen.getByTestId("a")).toHaveAttribute("data-errors", "")
  })
})

describe("user activation", () => {
  it("openUrl runs on a click and never from a binding", async () => {
    const call = { "@call": "openUrl", args: { url: "https://a2ui.org" } }
    const execute = vi.spyOn(openUrl, "execute").mockReturnValue(undefined)
    const { harness } = await mount([
      { id: "a", component: "Label", text: call },
      { id: "b", component: "Btn", action: { functionCall: call } },
    ])
    expect(execute).not.toHaveBeenCalled()
    await act(() => harness.user.click(screen.getByRole("button")))
    expect(execute).toHaveBeenCalledOnce()
  })
})
