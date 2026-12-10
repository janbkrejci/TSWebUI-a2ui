import { screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { describe, expect, it } from "vitest"
import { renderComponent } from "../../testing/renderComponent"
import WindowDefinition from "./index"
import { LazyWindow } from "./LazyWindow"

// Its own file, so the lazy chunk is not resolved yet when the first render runs.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"

const messages = [
  { version: "1.0", createSurface: { surfaceId: "win", catalogId: CATALOG_ID } },
  {
    version: "1.0",
    updateComponents: {
      surfaceId: "win",
      components: [
        { id: "root", component: "Window", child: "body", title: "Lazy" },
        { id: "body", component: "Text", text: "Body" },
      ],
    },
  },
]

describe("LazyWindow", () => {
  it("is the definition's impl and shows the window once the implementation chunk loads", async () => {
    expect(WindowDefinition.impl).toBe(LazyWindow)
    const view = await renderComponent(messages)
    expect(screen.queryByRole("dialog")).toBeNull()
    const dialog = await screen.findByRole("dialog", { name: "Lazy" })
    expect(dialog).toHaveTextContent("Body")
    expectNoRenderErrors(view)
  })
})
