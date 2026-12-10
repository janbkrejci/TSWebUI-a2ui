/**
 * `focus` and `download` as `functionCall` actions of a real Button on a rendered surface, with the
 * app stores: focus moves `document.activeElement` to the TextField input of the
 * given id, an unknown id does nothing, download saves a file with the name and content.
 */
import { screen } from "@testing-library/react"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fieldDomIds } from "../field/sanitizeId"
import { renderComponent } from "../testing/renderComponent"

const SURFACE = "s"

function surface(buttonAction: object) {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: TSWEBUI_CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          { id: "root", component: "Column", children: ["q", "go"] },
          { id: "q", component: "TextField", label: "Search", value: { "@path": "/q" } },
          {
            id: "go",
            component: "Button",
            child: "goLabel",
            action: { functionCall: buttonAction },
          },
          { id: "goLabel", component: "Text", text: "Go" },
        ],
      },
    },
    { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/q", value: "abc" } },
  ]
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("focus in a rendered surface", () => {
  it("moves the focus to the TextField input of the given id and selects its text", async () => {
    const view = await renderComponent(surface({ "@call": "focus", args: { componentId: "q" } }))
    const input = screen.getByRole("textbox", { name: "Search" })
    expect(input.id).toBe(fieldDomIds(SURFACE, "q", "").control)
    await view.user.click(screen.getByRole("button", { name: "Go" }))
    expect(document.activeElement).toBe(input)
    expect((input as HTMLInputElement).selectionStart).toBe(0)
    expect((input as HTMLInputElement).selectionEnd).toBe(3)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("an unknown id leaves the focus where it was and reports nothing", async () => {
    const view = await renderComponent(
      surface({ "@call": "focus", args: { componentId: "missing" } })
    )
    const go = screen.getByRole("button", { name: "Go" })
    await view.user.click(go)
    expect(document.activeElement).toBe(go)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })
})

describe("download in a rendered surface", () => {
  it("saves a file with the given name and content", async () => {
    const blobs: Blob[] = []
    const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL")
    const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL")
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: (blob: Blob) => {
        blobs.push(blob)
        return "blob:mock"
      },
    })
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: () => undefined,
    })
    try {
      const names: string[] = []
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
        this: HTMLAnchorElement
      ) {
        names.push(this.download)
      })
      const view = await renderComponent(
        surface({
          "@call": "download",
          args: { filename: "orders.csv", content: "id\n1\n", mimeType: "text/csv" },
        })
      )
      await view.user.click(screen.getByRole("button", { name: "Go" }))
      expect(names).toEqual(["orders.csv"])
      expect(blobs).toHaveLength(1)
      expect(blobs[0]?.type).toBe("text/csv")
      expect(await blobs[0]?.text()).toBe("id\n1\n")
      expect(view.dispatched).toEqual([])
      expectNoRenderErrors(view)
    } finally {
      for (const [key, original] of [
        ["createObjectURL", originalCreate],
        ["revokeObjectURL", originalRevoke],
      ] as const) {
        if (original) Object.defineProperty(URL, key, original)
        else Reflect.deleteProperty(URL, key)
      }
    }
  })
})
