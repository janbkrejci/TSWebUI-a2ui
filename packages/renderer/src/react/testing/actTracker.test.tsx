import { screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { CatalogJson } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { createRegistry, defineComponent } from "../registry"
import type { WidgetProps } from "../types"
import { renderA2UI, settlePendingActs, trackAct } from "./index"

const CATALOG_ID = "https://example.com/act-tracker-test/catalog.json"

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: CATALOG_ID,
  catalogId: CATALOG_ID,
  $defs: {
    anyComponent: {
      type: "object",
      properties: {
        id: { type: "string" },
        component: { enum: ["Box", "Label"] },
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
  impl: ({ api, props }: WidgetProps<{ text?: unknown }>) => (
    <span data-testid={api.componentId}>{String(props.text ?? "")}</span>
  ),
})

const registry = createRegistry([Box, Label] as never[])
const bindingMap = defineBindingMap({
  Box: [{ path: "children", kind: "childList" }],
  Label: [{ path: "text", kind: "dynamic" }],
})

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function surface(text: string): unknown[] {
  return [
    { version: "1.0", createSurface: { surfaceId: "main", catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: "main",
        components: [
          { id: "root", component: "Box", children: ["label"] },
          { id: "label", component: "Label", text },
        ],
      },
    },
  ]
}

describe("settlePendingActs", () => {
  it("resolves true at once when nothing is pending", async () => {
    await expect(settlePendingActs(0)).resolves.toBe(true)
  })

  it("resolves false when the limit passes first, true once the scope closed", async () => {
    const run = trackAct(() => sleep(300))
    await expect(settlePendingActs(20)).resolves.toBe(false)
    await expect(settlePendingActs(5_000)).resolves.toBe(true)
    await run
  })

  it("trackAct propagates a rejection and forgets the scope", async () => {
    await expect(
      trackAct(async () => {
        throw new Error("nope")
      })
    ).rejects.toThrow("nope")
    await expect(settlePendingActs(0)).resolves.toBe(true)
  })
})

// The first test leaves a tracked act scope open, as a timed-out test body would. Without the
// global afterEach guard in vitest.setup.ts the next render overlaps it and React's act depth
// stays corrupted, so renders 2–4 commit nothing.
describe("a leaked act scope does not poison later renders", () => {
  it("leaks an open act scope", () => {
    const leaked = trackAct(() => sleep(1_500))
    leaked.catch(() => undefined)
  })

  for (const n of [1, 2, 3, 4]) {
    it(`render ${n} commits`, async () => {
      const view = await renderA2UI(surface(`hello ${n}`), { registry, catalog, bindingMap })
      expect(screen.getByTestId("label")).toHaveTextContent(`hello ${n}`)
      const overlapping = view.consoleErrors.filter((call) =>
        call.some((arg) => String(arg).includes("overlapping act"))
      )
      expect(overlapping).toEqual([])
    })
  }
})
