import type { AgentMessage } from "@tswebui/protocol/agent"
import { BASIC_CATALOG_ID, PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { describe, expect, it } from "vitest"
import { loadCatalogArtifacts } from "./http/catalog"
import {
  createBasicSurface,
  createSurface,
  deleteSurface,
  msg,
  navigateTo,
  updateComponents,
  updateDataModel,
} from "./msg"
import { TOASTER_ID, toast, toasterDef } from "./toasts"
import { validateOutgoing } from "./validateOutgoing"

const root = { id: "root", component: "Text", text: "Hi" }

const inline = { components: [root], dataModel: { a: 1 } }

const built = (): [string, AgentMessage][] => [
  ["surface", msg.surface("s")],
  ["basicSurface", msg.basicSurface("s")],
  ["surfaceInline", msg.surface("s", inline)],
  ["basicSurfaceInline", msg.basicSurface("s", inline)],
  ["components", msg.components("s", [root])],
  ["data", msg.data("s", "/a", 1)],
  ["navigateTo", msg.navigateTo("s", "/orders")],
  ["del", msg.del("s")],
  ["createSurface", createSurface("s")],
  ["createBasicSurface", createBasicSurface("s")],
  ["updateComponents", updateComponents("s", [root])],
  ["updateDataModel", updateDataModel("s")],
  ["deleteSurface", deleteSurface("s")],
  ["navigateToAlias", navigateTo("s", "/orders")],
  ["toast", toast("s", "Saved")],
  ["toaster", msg.components("s", [toasterDef(TOASTER_ID, "Notices")])],
]

describe("msg builders", () => {
  it("stamp version 1.0 on every message", () => {
    expect(PROTOCOL_VERSION).toBe("1.0")
    for (const [name, message] of built()) expect(message.version, name).toBe("1.0")
  })

  it("create TSWebUI and basic surfaces without a theme", () => {
    expect(msg.surface("s")).toEqual({
      version: "1.0",
      createSurface: { surfaceId: "s", catalogId: TSWEBUI_CATALOG_ID },
    })
    expect(msg.basicSurface("s").createSurface.catalogId).toBe(BASIC_CATALOG_ID)
    expect(msg.surface("s").createSurface).not.toHaveProperty("theme")
    expect(msg.surface("s").createSurface).not.toHaveProperty("sendDataModel")
    expect(msg.surface("s", { sendDataModel: true }).createSurface).toEqual({
      surfaceId: "s",
      catalogId: TSWEBUI_CATALOG_ID,
      sendDataModel: true,
    })
    expect(msg.basicSurface("s", { sendDataModel: false }).createSurface.sendDataModel).toBe(false)
  })

  it("create a surface with its first components and data model in one message (VD8)", () => {
    expect(msg.surface("s", inline).createSurface).toEqual({
      surfaceId: "s",
      catalogId: TSWEBUI_CATALOG_ID,
      components: [root],
      dataModel: { a: 1 },
    })
    expect(msg.basicSurface("s", inline).createSurface).toEqual({
      surfaceId: "s",
      catalogId: BASIC_CATALOG_ID,
      components: [root],
      dataModel: { a: 1 },
    })
    expect(msg.surface("s", { components: [root] }).createSurface).not.toHaveProperty("dataModel")
    expect(msg.surface("s", { dataModel: {} }).createSurface).not.toHaveProperty("components")
  })

  it("build components, data and delete payloads", () => {
    expect(msg.components("s", [root]).updateComponents).toEqual({
      surfaceId: "s",
      components: [root],
    })
    // 1.0 always carries `value`; null removes the path (or the whole model).
    expect(msg.data("s").updateDataModel).toEqual({ surfaceId: "s", value: null })
    expect(msg.data("s", "/x").updateDataModel).toEqual({ surfaceId: "s", path: "/x", value: null })
    expect(msg.data("s", undefined, { a: 1 }).updateDataModel).toEqual({
      surfaceId: "s",
      value: { a: 1 },
    })
    expect(msg.data("s", "/x", null).updateDataModel).toEqual({
      surfaceId: "s",
      path: "/x",
      value: null,
    })
    expect(navigateTo("s", "/orders")).toEqual({
      version: "1.0",
      updateDataModel: { surfaceId: "s", path: "/$navigate", value: "/orders" },
    })
    expect(msg.del("s")).toEqual({ version: "1.0", deleteSurface: { surfaceId: "s" } })
  })

  it("build a Toaster with 1.0 bindings", () => {
    expect(toasterDef("t", "Notices")).toEqual({
      id: "t",
      component: "Toaster",
      items: { "@path": "/toasts" },
      position: "bottom-right",
      "@accessibility": { label: "Notices" },
    })
  })

  it("produce schema-valid 1.0 messages", { timeout: 30_000 }, async () => {
    const { validator } = await loadCatalogArtifacts()
    for (const [name, message] of built()) {
      const catalogId = name.toLowerCase().includes("basic") ? BASIC_CATALOG_ID : TSWEBUI_CATALOG_ID
      expect(validator.validateServerMessage(message, catalogId), name).toEqual({ valid: true })
    }
    const surfaceCatalogs = new Map([["s", TSWEBUI_CATALOG_ID]])
    for (const [name, message] of built()) {
      if (name.toLowerCase().includes("basic")) continue
      expect(
        () => validateOutgoing([message], validator, { force: true, surfaceCatalogs }),
        name
      ).not.toThrow()
    }
  })
})
