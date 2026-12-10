import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { A2UIClient } from "@tswebui/renderer/core/client"
import { describe, expect, it } from "vitest"
import { NAVIGATE_ACTION, navigateMessage } from "./navigation"
import { CLIENT_CATALOGS, NO_VALIDATION } from "./session"

const client = () =>
  new A2UIClient({
    session: { initial: () => [], send: () => [] },
    validator: NO_VALIDATION,
    catalogs: CLIENT_CATALOGS,
  })

const surface = [
  { version: "1.0", createSurface: { surfaceId: "main", catalogId: TSWEBUI_CATALOG_ID } },
  {
    version: "1.0",
    updateComponents: {
      surfaceId: "main",
      components: [{ id: "root", component: "Column", children: [] }],
    },
  },
]

const now = new Date(0)

describe("navigateMessage", () => {
  it("is null before any surface exists", () => {
    expect(navigateMessage(client(), "/orders", now)).toBeNull()
  })

  it("sends the action from the root of the surface", () => {
    const c = client()
    c.applyBatch(surface)
    expect(navigateMessage(c, "/orders", now)).toEqual({
      version: "1.0",
      action: {
        name: NAVIGATE_ACTION,
        surfaceId: "main",
        sourceComponentId: "root",
        timestamp: now.toISOString(),
        context: { path: "/orders" },
      },
    })
  })
})
