/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { createRegistry } from "@tswebui/renderer/react"
import { expectNoRenderErrors, renderA2UI } from "@tswebui/renderer/react/testing"
import { buildCatalog } from "@tswebui/schemas/build/catalog"
import { schema } from "@tswebui/schemas/components/_Probe/schema"
import { describe, expect, it } from "vitest"
import { examplePath } from "../../testing/examplePath"
import Probe from "./index"

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("_Probe", name), "utf8")) as Message[]

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

const minimal = loadExample("minimal")

const catalog = buildCatalog([{ name: "_Probe", schema }])

const bindingMap = defineBindingMap({
  _Probe: [
    { path: "label", kind: "dynamic" },
    { path: "value", kind: "dynamic" },
  ],
})

const registry = createRegistry([Probe])

describe("_Probe", () => {
  it("is a valid definition named after its folder", () => {
    expect(Probe.name).toBe("_Probe")
    expect(typeof Probe.impl).toBe("function")
  })

  it("renders the minimal example", async () => {
    const h = await renderA2UI(minimal, { registry, catalog, bindingMap })
    expect(screen.getByTestId("probe")).toHaveTextContent("Probe")
    expectNoRenderErrors(h)
  })

  it("resolves bound label and value from the data model", async () => {
    const h = await renderA2UI(
      [
        minimal[0],
        {
          version: "1.0",
          updateComponents: {
            surfaceId: "probe",
            components: [
              {
                id: "root",
                component: "_Probe",
                label: { "@path": "/l" },
                value: { "@path": "/v" },
              },
            ],
          },
        },
        {
          version: "1.0",
          updateDataModel: { surfaceId: "probe", path: "/", value: { l: "Bound", v: "x" } },
        },
      ],
      { registry, catalog, bindingMap }
    )
    expect(screen.getByTestId("probe")).toHaveTextContent("Bound: x")
    expectNoRenderErrors(h)
  })
})
