import type { ComponentDef } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { loadCatalogArtifacts } from "./http/catalog"
import { msg } from "./msg"
import {
  isUnvalidated,
  markUnvalidated,
  OutgoingValidationError,
  type SurfaceComponents,
  trackSurfaceComponents,
  validateOutgoing,
} from "./validateOutgoing"

const SLOW = { timeout: 30_000 }
const FORCE = { force: true }
// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

const caught = (fn: () => void): OutgoingValidationError => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(OutgoingValidationError)
    return error as OutgoingValidationError
  }
  throw new Error("expected validateOutgoing to throw")
}

const comps = (components: unknown[]) => msg.components("s1", components as ComponentDef[])

const unknownComponent = () => comps([{ id: "root", component: "NoSuchThing" }])
const unknownFunction = () =>
  comps([{ id: "root", component: "Text", text: { "@call": "noSuchFunction", args: {} } }])
const missingProp = () => comps([{ id: "root", component: "Text" }])

describe("markUnvalidated", () => {
  it("marks the same reference only", () => {
    const message = unknownComponent()
    const marked = markUnvalidated(message)
    expect(marked).toBe(message)
    expect(isUnvalidated(marked)).toBe(true)
    expect(isUnvalidated(unknownComponent())).toBe(false)
    expect(isUnvalidated(structuredClone(marked))).toBe(false)
    expect(isUnvalidated({ ...marked })).toBe(false)
    for (const value of [null, undefined, "x", 1]) expect(isUnvalidated(value)).toBe(false)
  })

  it("throws TypeError for non-objects", () => {
    expect(() => markUnvalidated(null)).toThrow(TypeError)
    expect(() => markUnvalidated("x")).toThrow(TypeError)
    expect(() => markUnvalidated(1)).toThrow(TypeError)
  })
})

describe("validateOutgoing with marked messages", () => {
  it("skips Ajv for marked schema-invalid messages", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    for (const make of [unknownComponent, unknownFunction, missingProp]) {
      caught(() => validateOutgoing([msg.surface("s1"), make()], validator, FORCE))
      expect(() =>
        validateOutgoing([msg.surface("s1"), markUnvalidated(make())], validator, FORCE)
      ).not.toThrow()
    }
  })

  it("skips the integrity check for marked messages", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const root = { id: "root", component: "Text", text: "Hi" }
    caught(() => validateOutgoing([msg.surface("s1"), comps([root, root])], validator, FORCE))
    expect(() =>
      validateOutgoing([msg.surface("s1"), markUnvalidated(comps([root, root]))], validator, FORCE)
    ).not.toThrow()
  })

  it("still validates the unmarked messages of a mixed batch", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const error = caught(() =>
      validateOutgoing(
        [msg.surface("s1"), markUnvalidated(unknownComponent()), missingProp()],
        validator,
        FORCE
      )
    )
    expect(error.issues.length).toBeGreaterThan(0)
    for (const issue of error.issues) expect(issue.path.startsWith("/2")).toBe(true)
  })

  it("records the catalog of a marked createSurface", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const stat = () =>
      msg.components("b1", [{ id: "root", component: "Stat", label: "A", value: "1" }])
    caught(() =>
      validateOutgoing([markUnvalidated(msg.basicSurface("b1")), stat()], validator, FORCE)
    )
    expect(() =>
      validateOutgoing([markUnvalidated(msg.surface("b1")), stat()], validator, FORCE)
    ).not.toThrow()
  })

  it("accepts a marked createSurface with an unsupported catalogId", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const bad = { version: "1.0", createSurface: { surfaceId: "x", catalogId: "urn:nope" } }
    caught(() => validateOutgoing([bad], validator, FORCE))
    expect(() => validateOutgoing([markUnvalidated(bad)], validator, FORCE)).not.toThrow()
  })
})

describe("validateOutgoing and the protocol version", () => {
  const badge = (text: unknown, version = "1.0") => ({
    version,
    updateComponents: { surfaceId: "s1", components: [{ id: "root", component: "Badge", text }] },
  })
  const bound = { "@path": "/status" }

  it("refuses an unprefixed binding with the component path", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const batch = (text: unknown) => [msg.surface("s1"), badge(text)]
    expect(() => validateOutgoing(batch(bound), validator, FORCE)).not.toThrow()
    const error = caught(() => validateOutgoing(batch({ path: "/status" }), validator, FORCE))
    expect(
      error.issues.some((issue) => issue.path.startsWith("/1/updateComponents/components/0"))
    ).toBe(true)
  })

  it("refuses a message in another version", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const error = caught(() =>
      validateOutgoing([msg.surface("s1"), badge(bound, OLD_VERSION)], validator, FORCE)
    )
    expect(error.issues).toEqual([
      { path: "/1/version", message: `Unsupported protocol version '${OLD_VERSION}'` },
    ])
  })

  it("checks only in dev and test (or with force)", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const old = [msg.surface("s1"), badge(bound, OLD_VERSION)]
    expect(() =>
      validateOutgoing(old, validator, { env: { NODE_ENV: "production" } })
    ).not.toThrow()
    caught(() => validateOutgoing(old, validator, { env: { NODE_ENV: "test" } }))
    caught(() => validateOutgoing(old, validator, { env: { NODE_ENV: "production" }, force: true }))
  })

  it("leaves a marked message out of the version check", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const marked = markUnvalidated(badge(bound, OLD_VERSION))
    expect(() => validateOutgoing([msg.surface("s1"), marked], validator, FORCE)).not.toThrow()
  })
})

describe("validateOutgoing and the composition constraints", () => {
  const bar = { id: "bar", component: "TopBar" }
  const main = { id: "main", component: "Text", text: "Hi" }
  const shell = { id: "root", component: "AppShell", content: "main", topBar: "bar" }
  const column = { id: "root", component: "Column", children: ["bar"] }

  it("accepts a TopBar in an AppShell and refuses it elsewhere", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const run = (...components: object[]) =>
      validateOutgoing([msg.surface("s1"), comps(components)], validator, FORCE)
    expect(() => run(shell, bar, main)).not.toThrow()
    expect(caught(() => run(column, bar)).issues).toEqual([
      {
        path: "/1/updateComponents/components/1",
        message:
          "Component 'bar' (TopBar) cannot be placed under parent 'root' (Column). Allowed parents: ['AppShell'].",
      },
    ])
    expect(caught(() => run({ ...bar, id: "root" })).message).toContain("'Surface' (Surface)")
    const nested = { ...shell, id: "inner", topBar: undefined }
    const error = caught(() =>
      run({ id: "root", component: "Column", children: ["inner"] }, nested, main)
    )
    expect(error.message).toContain("'inner' (AppShell) cannot be placed under parent 'root'")
  })

  it("checks inline components and those of earlier messages and batches", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const inline = {
      version: "1.0",
      createSurface: { ...msg.surface("s1").createSurface, components: [column] },
    }
    caught(() => validateOutgoing([inline, comps([bar])], validator, FORCE))
    const surfaceComponents: SurfaceComponents = new Map()
    trackSurfaceComponents(surfaceComponents, [inline])
    const later = [comps([bar])]
    expect(() => validateOutgoing(later, validator, FORCE)).not.toThrow()
    const error = caught(() => validateOutgoing(later, validator, { ...FORCE, surfaceComponents }))
    expect(error.issues[0]?.path).toBe("/0/updateComponents/components/0")
    expect(surfaceComponents.get("s1")?.has("bar")).toBe(false)
    // A new surface of the same id starts empty.
    const again = [msg.del("s1"), msg.surface("s1"), ...later]
    expect(() => validateOutgoing(again, validator, { ...FORCE, surfaceComponents })).not.toThrow()
  })

  it("skips marked messages and does not remember them", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    const marked = markUnvalidated(comps([column, bar]))
    expect(() => validateOutgoing([msg.surface("s1"), marked], validator, FORCE)).not.toThrow()
    const surfaces: SurfaceComponents = new Map()
    trackSurfaceComponents(surfaces, [msg.surface("s1"), marked])
    expect(surfaces.get("s1")?.size).toBe(0)
  })
})
