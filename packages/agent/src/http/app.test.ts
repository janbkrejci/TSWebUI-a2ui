import { BASIC_CATALOG_ID, CAPABILITIES_KEY, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { createAjv } from "@tswebui/protocol/validate"
import { discoverNode } from "@tswebui/schemas/discover.node"
import { describe, expect, it } from "vitest"
import { msg } from "../msg"
import {
  isOutgoingValidationEnabled,
  OutgoingValidationError,
  validateOutgoing,
} from "../validateOutgoing"
import { createAgentApp, type HealthResponse, serverCapabilities } from "./app"
import { loadCatalogArtifacts } from "./catalog"
import { NO_AGENT } from "./testAgent"

const SLOW = { timeout: 30_000 }
const app = createAgentApp({ agent: NO_AGENT })
const CATALOG = "/catalogs/tswebui/v1"

describe("server app", () => {
  it("GET /health returns status, uptime and sessions", async () => {
    const res = await app.request("/health")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/json")
    const body = (await res.json()) as HealthResponse
    expect(body.status).toBe("ok")
    expect(body.sessions).toBe(0)
    expect(typeof body.uptime).toBe("number")
    expect(body.uptime).toBeGreaterThanOrEqual(0)
  })

  it("returns 404 for unknown routes", async () => {
    const res = await app.request("/nope")
    expect(res.status).toBe(404)
  })

  it("GET /a2ui/capabilities lists the 1.0 basic and TSWebUI catalogs", async () => {
    const res = await app.request("/a2ui/capabilities")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/json")
    const body = (await res.json()) as unknown
    expect(body).toEqual({
      "1.0": {
        supportedCatalogIds: [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID],
        acceptsInlineCatalogs: false,
      },
    })
    expect(CAPABILITIES_KEY).toBe("1.0")
    expect(body).toEqual(serverCapabilities())
    const ajv = createAjv()
    const validate = ajv.compile({ ...a2uiSchemas.agentCapabilities })
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true)
  })

  it(
    "GET catalog.json serves the built catalog with every discovered component",
    SLOW,
    async () => {
      const res = await app.request(`${CATALOG}/catalog.json`)
      expect(res.status).toBe(200)
      expect(res.headers.get("content-type")).toContain("application/json")
      const body = JSON.parse(await res.text()) as {
        catalogId: string
        $id: string
        components: Record<string, unknown>
      }
      expect(body.catalogId).toBe(TSWEBUI_CATALOG_ID)
      expect(body.$id).toBe(TSWEBUI_CATALOG_ID)
      const discovered = await discoverNode()
      expect(discovered).toHaveLength(54)
      expect(Object.keys(body.components)).toHaveLength(discovered.length)
      expect(Object.keys(body.components)).not.toContain("_Probe")
    }
  )

  it("GET rules.txt serves the plain-text rules", SLOW, async () => {
    const res = await app.request(`${CATALOG}/rules.txt`)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/plain")
    const text = await res.text()
    expect(text).toContain(TSWEBUI_CATALOG_ID)
    expect(text).toContain('"version": "1.0"')
  })

  it(
    "GET examples/index.json serves minimal and full examples of every component",
    SLOW,
    async () => {
      const res = await app.request(`${CATALOG}/examples/index.json`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        component: string
        name: string
        messages: { createSurface?: { catalogId?: string } }[]
      }[]
      expect(Array.isArray(body)).toBe(true)
      for (const example of body) {
        expect(example.messages[0]?.createSurface?.catalogId).toBe(TSWEBUI_CATALOG_ID)
      }
      for (const { name } of await discoverNode()) {
        const names = body.filter((e) => e.component === name).map((e) => e.name)
        expect(names, name).toEqual(expect.arrayContaining(["minimal", "full"]))
      }
    }
  )
})

describe("loadCatalogArtifacts", () => {
  it("memoizes the build", SLOW, async () => {
    const first = loadCatalogArtifacts()
    expect(loadCatalogArtifacts()).toBe(first)
    const artifacts = await first
    expect(artifacts.components).toHaveLength(54)
    expect(artifacts.validator.catalogIds).toEqual(expect.arrayContaining([TSWEBUI_CATALOG_ID]))
  })
})

describe("validateOutgoing", () => {
  const root = { id: "root", component: "Text", text: "Hi" }

  const caught = (fn: () => void): OutgoingValidationError => {
    try {
      fn()
    } catch (error) {
      expect(error).toBeInstanceOf(OutgoingValidationError)
      return error as OutgoingValidationError
    }
    throw new Error("expected validateOutgoing to throw")
  }

  it("accepts valid TSWebUI and basic batches", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    expect(() =>
      validateOutgoing(
        [msg.surface("s1"), msg.components("s1", [root]), msg.data("s1", "/name", "x")],
        validator
      )
    ).not.toThrow()
    expect(() =>
      validateOutgoing(
        [msg.basicSurface("b1"), msg.components("b1", [root]), msg.del("b1")],
        validator
      )
    ).not.toThrow()
  })

  it("throws on a schema-invalid message with a path into the batch", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const error = caught(() =>
      validateOutgoing(
        [msg.surface("s1"), msg.components("s1", [{ id: "root", component: "NoSuchThing" }])],
        validator
      )
    )
    expect(error.issues[0]?.path.startsWith("/1")).toBe(true)
    expect(error.message).toMatch(/^Invalid outgoing batch: \/1/)
  })

  it("uses the surface catalog from surfaceCatalogs or the batch", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const tsOnly = { id: "root", component: "Stat", label: "A", value: "1" }
    expect(() => validateOutgoing([msg.components("s1", [tsOnly])], validator)).not.toThrow()
    caught(() =>
      validateOutgoing([msg.basicSurface("b1"), msg.components("b1", [tsOnly])], validator)
    )
    caught(() =>
      validateOutgoing([msg.components("b1", [tsOnly])], validator, {
        surfaceCatalogs: new Map([["b1", BASIC_CATALOG_ID]]),
      })
    )
  })

  it("throws on an integrity-only failure (duplicate ids)", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const error = caught(() =>
      validateOutgoing([msg.surface("s1"), msg.components("s1", [root, root])], validator)
    )
    expect(error.issues.some((issue) => issue.path === "/1")).toBe(true)
  })

  it("throws on an unsupported catalogId", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const bad = { version: "1.0", createSurface: { surfaceId: "x", catalogId: "urn:nope" } }
    const error = caught(() => validateOutgoing([bad], validator))
    expect(error.issues[0]?.path).toBe("/0/createSurface/catalogId")
  })

  it("throws when the batch is not an array", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    caught(() => validateOutgoing({} as unknown as unknown[], validator))
  })

  it("is enabled unless NODE_ENV is production", SLOW, async () => {
    expect(isOutgoingValidationEnabled({ NODE_ENV: "production" })).toBe(false)
    expect(isOutgoingValidationEnabled({ NODE_ENV: "test" })).toBe(true)
    expect(isOutgoingValidationEnabled({ NODE_ENV: "development" })).toBe(true)
    expect(isOutgoingValidationEnabled({})).toBe(true)
    expect(isOutgoingValidationEnabled()).toBe(true)
    const { validator } = await loadCatalogArtifacts()
    const invalid = [msg.surface("s1"), msg.components("s1", [root, root])]
    const production = { NODE_ENV: "production" }
    expect(() => validateOutgoing(invalid, validator, { env: production })).not.toThrow()
    caught(() => validateOutgoing(invalid, validator, { env: production, force: true }))
  })
})
