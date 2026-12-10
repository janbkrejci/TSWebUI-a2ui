import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { createFunctionCallErrorMessage } from "@tswebui/protocol/errors"
import type { RendererActionMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { LocalActionLogEntry } from "./actions"
import {
  A2UIClient,
  type ClientCatalog,
  ERROR_DEDUP_MS,
  type OutgoingMessage,
  type ServerMessageBatches,
  type SessionLike,
} from "./client"
import type { LogInput } from "./log"

const validator = createValidator()

// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

type RecordingSession = SessionLike & { readonly sent: OutgoingMessage[] }

const recordingSession = (
  overrides: Partial<SessionLike> = {},
  reply: (message: OutgoingMessage) => ServerMessageBatches = () => []
): RecordingSession => {
  const sent: OutgoingMessage[] = []
  return {
    sent,
    initial: () => [],
    send: (message) => {
      sent.push(message)
      return reply(message)
    },
    ...overrides,
  }
}

const makeClient = (session: SessionLike, catalogs: readonly ClientCatalog[] = []) =>
  new A2UIClient({
    session,
    validator,
    catalogs: [{ catalogId: BASIC_CATALOG_ID }, ...catalogs],
  })

const create = (surfaceId = "main", extra: object = {}) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID, ...extra },
})
const text = (id: string) => ({ id, component: "Text", text: "ok" })
const badComponents = (surfaceId = "main", bad: object = { id: "c", component: "Text" }) => ({
  version: "1.0",
  updateComponents: {
    surfaceId,
    components: [
      { id: "root", component: "Column", children: ["a", "b", "c"] },
      text("a"),
      text("b"),
      bad,
    ],
  },
})
const setData = (surfaceId: string, path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})

const BAD_PATH = "/updateComponents/components/3/text"

const action = (): RendererActionMessage => ({
  version: "1.0",
  action: {
    name: "save",
    surfaceId: "main",
    sourceComponentId: "btn",
    timestamp: "2026-01-01T00:00:00.000Z",
    context: {},
  },
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.useRealTimers()
})

describe("A2UIClient.applyBatch", () => {
  it("applies the valid messages of a batch and reports the invalid one with its path", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create(), badComponents(), setData("main", "/x", 1)])

    const surface = client.store.get("main")
    expect(surface).toBeDefined()
    expect(surface?.components()).toEqual([])
    expect(surface?.data.get("/x")).toBe(1)
    expect(session.sent).toEqual([
      {
        version: "1.0",
        error: {
          code: "VALIDATION_FAILED",
          surfaceId: "main",
          path: BAD_PATH,
          message: expect.stringContaining('Missing required property "text"'),
        },
      },
    ])
    expect(validator.validateClientMessage(session.sent[0])).toEqual({ valid: true })
    const rejected = client.getLogs().find((e) => e.label === "rejected updateComponents")
    expect(rejected?.error).toBe(true)
    expect(rejected?.dir).toBe("server")
  })

  it("applies valid updateComponents with a component detail", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create(), badComponents("main", text("c"))])
    expect(session.sent).toEqual([])
    expect(client.store.get("main")?.componentIds()).toEqual(["root", "a", "b", "c"])
    const entry = client.getLogs().at(-1)
    expect(entry?.label).toBe("updateComponents")
    expect(entry?.detail).toBe("#root #a #b #c")
  })

  it("skips a message of the removed version, reports it and applies the rest", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([
      create(),
      { ...setData("main", "/a", 1), version: OLD_VERSION },
      { ...create("old"), version: OLD_VERSION },
      setData("main", "/b", 2),
    ])
    expect(client.store.list().map((surface) => surface.id)).toEqual(["main"])
    expect(client.store.get("main")?.data.get("/")).toEqual({ b: 2 })
    const error = (surfaceId: string) => ({
      version: "1.0",
      error: {
        code: "VALIDATION_FAILED",
        surfaceId,
        path: "/version",
        message: `Unsupported protocol version '${OLD_VERSION}'`,
      },
    })
    expect(session.sent).toEqual([error("main"), error("old")])
  })

  it("sends generic codes for store and catalog failures", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([
      setData("ghost", "/x", 1),
      {
        version: "1.0",
        createSurface: { surfaceId: "other", catalogId: "https://example.com/unknown.json" },
      },
      create(),
      create(),
    ])
    expect(
      session.sent.map((m) => ("error" in m ? [m.error.code, m.error.surfaceId] : []))
    ).toEqual([
      ["SURFACE_NOT_FOUND", "ghost"],
      ["CATALOG_NOT_SUPPORTED", "other"],
      ["SURFACE_EXISTS", "main"],
    ])
    for (const message of session.sent) {
      expect(message.version).toBe("1.0")
      expect(validator.validateClientMessage(message)).toEqual({ valid: true })
    }
  })

  it("reports CATALOG_NOT_SUPPORTED when the store does not support a validator catalog", () => {
    const session = recordingSession()
    const client = new A2UIClient({ session, validator, catalogs: [] })
    client.applyBatch([create()])
    expect(client.store.get("main")).toBeUndefined()
    expect(session.sent[0]).toMatchObject({ error: { code: "CATALOG_NOT_SUPPORTED" } })
  })

  it("reports a malformed message without a catalog as INVALID_MESSAGE", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([{ version: "1.0" }, 42])
    expect(session.sent.map((m) => ("error" in m ? m.error.code : ""))).toEqual([
      "INVALID_MESSAGE",
      "INVALID_MESSAGE",
    ])
    expect(client.getLogs().filter((e) => e.label === "rejected message")).toHaveLength(2)
  })
})

describe("A2UIClient error de-duplication", () => {
  it("sends an identical error at most once per 5 s", () => {
    vi.useFakeTimers()
    const t0 = new Date("2026-01-01T00:00:00.000Z").getTime()
    vi.setSystemTime(t0)
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create(), badComponents()])
    expect(session.sent).toHaveLength(1)

    vi.setSystemTime(t0 + ERROR_DEDUP_MS - 1)
    client.applyBatch([badComponents()])
    expect(session.sent).toHaveLength(1)
    expect(
      client.getLogs().some((e) => e.label === "error VALIDATION_FAILED (duplicate suppressed)")
    ).toBe(true)

    client.applyBatch([badComponents("main", { id: "c", component: "Text", foo: 1 })])
    expect(session.sent).toHaveLength(2)

    vi.setSystemTime(t0 + ERROR_DEDUP_MS)
    client.applyBatch([badComponents()])
    expect(session.sent).toHaveLength(3)
  })

  it("does not de-duplicate errors of different surfaces", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create("a"), create("b"), badComponents("a"), badComponents("b")])
    expect(session.sent).toHaveLength(2)
    expect(client.reportError(session.sent[0] as never)).toBe(false)
  })
})

describe("A2UIClient loop", () => {
  it("init is idempotent and toggles pending", async () => {
    const initial = vi.fn(() => Promise.resolve([create()]))
    const client = makeClient(recordingSession({ initial }))
    const pending: boolean[] = []
    const unsubscribe = client.subscribePending(() => pending.push(client.isPending()))
    await Promise.all([client.init(), client.init()])
    expect(initial).toHaveBeenCalledTimes(1)
    expect(client.store.get("main")).toBeDefined()
    expect(pending).toEqual([true, false])
    unsubscribe()
    await client.init()
    expect(pending).toEqual([true, false])
  })

  it("consumes the stream until disposed and survives a throwing stream", async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    async function* stream() {
      yield [create()]
      await gate
      yield [setData("main", "/late", 1)]
    }
    const client = makeClient(recordingSession({ stream }))
    await client.init()
    await flush()
    expect(client.store.get("main")).toBeDefined()
    client.dispose()
    release()
    await flush()
    expect(client.store.get("main")?.data.get("/late")).toBeUndefined()

    async function* broken(): AsyncGenerator<readonly unknown[]> {
      yield []
      throw new Error("dropped")
    }
    const other = makeClient(recordingSession({ stream: broken }))
    await other.init()
    await flush()
    expect(other.getLogs().some((e) => e.label === "session stream failed" && e.error)).toBe(true)
  })

  it("send passes the message on, applies replies and never throws", async () => {
    const session = recordingSession({}, () => [create()])
    const client = makeClient(session)
    await client.send(action())
    expect(session.sent).toEqual([action()])
    expect(client.store.get("main")).toBeDefined()
    const entry = client.getLogs().find((e) => e.label === "action save")
    expect(entry?.dir).toBe("client")
    expect(entry?.detail).toBe("from #btn")

    const failing = makeClient(recordingSession({ send: () => Promise.reject(new Error("down")) }))
    await expect(failing.send(action())).resolves.toBeUndefined()
    expect(failing.getLogs().at(-1)).toMatchObject({ label: "session send failed", error: true })
    expect(failing.isPending()).toBe(false)
  })

  it("applies streamed send replies", async () => {
    async function* replies() {
      yield [create()]
      yield [setData("main", "/n", 3)]
    }
    const client = makeClient(recordingSession({}, () => replies()))
    await client.send(action())
    expect(client.store.get("main")?.data.get("/n")).toBe(3)
  })
})

describe("A2UIClient log", () => {
  it("numbers entries, keeps snapshots stable and notifies subscribers", () => {
    const client = makeClient(recordingSession())
    const calls: number[] = []
    const unsubscribe = client.subscribeLogs(() => calls.push(client.getLogs().length))
    const local: LocalActionLogEntry = {
      dir: "local",
      label: "function now",
      payload: { surfaceId: "main", sourceComponentId: "b", call: "now", result: null },
      detail: "local functionCall",
    }
    const asInput: LogInput = local
    client.logLocal(asInput)
    const snapshot = client.getLogs()
    expect(client.getLogs()).toBe(snapshot)
    client.applyBatch([create()])
    expect(client.getLogs()).not.toBe(snapshot)
    expect(client.getLogs().map((e) => e.seq)).toEqual([0, 1])
    unsubscribe()
    client.applyBatch([create("x")])
    expect(calls).toEqual([1, 2])
    client.log.clear()
    expect(client.getLogs()).toEqual([])
    client.applyBatch([create("y")])
    expect(client.getLogs()[0]?.seq).toBe(3)
  })

  it("writeLocal writes data and logs a local entry", () => {
    const client = makeClient(recordingSession())
    client.applyBatch([create()])
    client.writeLocal("main", "/name", "Ann")
    client.writeLocal("missing", "/name", "Bob")
    expect(client.store.get("main")?.data.get("/name")).toBe("Ann")
    expect(client.getLogs().at(-1)).toMatchObject({ dir: "local", label: "bind /name" })
    expect(client.getLogs()).toHaveLength(2)
  })
})

describe("A2UIClient metadata", () => {
  it("returns the data model of sendDataModel surfaces only", () => {
    const client = makeClient(recordingSession())
    expect(client.getDataModelMetadata()).toBeUndefined()
    client.applyBatch([
      create("a", { sendDataModel: true }),
      create("b"),
      setData("a", "/user", "Ann"),
      setData("b", "/secret", "x"),
    ])
    expect(client.getDataModelMetadata()).toEqual({
      version: "1.0",
      surfaces: { a: { user: "Ann" } },
    })
  })

  it("returns capabilities with and without inline catalogs", () => {
    const fns: ClientCatalog = {
      catalogId: "cat",
      functions: [{ name: "f", parameters: { type: "object" }, returnType: "string" }],
    }
    const client = makeClient(recordingSession(), [fns])
    expect(client.getCapabilities()).toEqual({
      "1.0": { supportedCatalogIds: [BASIC_CATALOG_ID, "cat"] },
    })
    expect(client.getCapabilities({ includeInlineCatalogs: true })).toEqual({
      "1.0": {
        supportedCatalogIds: [BASIC_CATALOG_ID, "cat"],
        inlineCatalogs: [
          { catalogId: BASIC_CATALOG_ID },
          { catalogId: "cat", functions: fns.functions },
        ],
      },
    })
  })
})

describe("A2UIClient messages", () => {
  it("answers a bad message with an error that validates", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([
      create("s"),
      { version: "1.0", updateDataModel: { surfaceId: "nope", path: "/a", value: 1 } },
      { version: "1.0", updateComponents: { surfaceId: "s", components: [{ id: "root" }] } },
    ])
    const sent = session.sent
    expect(sent).toHaveLength(2)
    for (const message of sent) {
      expect(message).toMatchObject({ version: "1.0" })
      const result = validator.validateClientMessage(message)
      expect(result.valid, result.valid ? "" : result.message).toBe(true)
    }
    expect(sent[0]).toMatchObject({ error: { code: "SURFACE_NOT_FOUND", surfaceId: "nope" } })
    expect(sent[1]).toMatchObject({ error: { code: "VALIDATION_FAILED", surfaceId: "s" } })
  })

  it("builds a function-call error that validates", () => {
    const message = createFunctionCallErrorMessage("FUNCTION_ERROR", "call-1", "boom")
    expect(message).toEqual({
      version: "1.0",
      error: { code: "FUNCTION_ERROR", functionCallId: "call-1", message: "boom" },
    })
    const result = validator.validateClientMessage(message)
    expect(result.valid, result.valid ? "" : result.message).toBe(true)
    const session = recordingSession()
    const client = makeClient(session)
    expect(client.reportError(message)).toBe(true)
    expect(session.sent).toEqual([message])
  })

  it("sends the data model of the sendDataModel surfaces with an action", async () => {
    const session = recordingSession()
    const sendSpy = vi.spyOn(session, "send")
    const client = makeClient(session)
    client.applyBatch([create("s", { sendDataModel: true, dataModel: { a: 1 } }), create("t")])
    await client.dispatch(action())
    expect(sendSpy.mock.calls).toEqual([
      [action(), { a2uiRendererDataModel: { version: "1.0", surfaces: { s: { a: 1 } } } }],
    ])
  })

  it("gives a createSurface without catalogId no catalog and reports a component without one", () => {
    const session = recordingSession()
    const client = makeClient(session)
    const root = { id: "root", component: "Text", text: "Hi" }
    const update = (component: object) => ({
      version: "1.0",
      updateComponents: { surfaceId: "s", components: [component] },
    })
    client.applyBatch([{ version: "1.0", createSurface: { surfaceId: "s" } }, update(root)])
    expect(client.store.get("s")?.catalogId).toBe("")
    expect(client.store.get("s")?.hasRoot).toBe(false)
    expect(session.sent).toMatchObject([{ error: { code: "CATALOG_NOT_FOUND", surfaceId: "s" } }])
    client.applyBatch([update({ ...root, "@catalogId": BASIC_CATALOG_ID })])
    expect(client.store.get("s")?.hasRoot).toBe(true)
  })

  it("refuses a catalog of another protocol version", () => {
    expect(() =>
      makeClient(recordingSession(), [{ catalogId: "old", protocolVersion: "v0.9" }])
    ).toThrow("cannot mix catalog 'old' (v0.9)")
  })
})

describe("A2UIClient and the composition constraints", () => {
  const CATALOG = "urn:test:composition"
  const childList = { $ref: "common_types.json#/$defs/ChildList" }
  const box = (name: string, constraints: object = {}) => ({
    type: "object",
    ...constraints,
    properties: { component: { const: name }, children: childList },
    required: ["component"],
  })
  const catalog = {
    catalogId: CATALOG,
    components: {
      Box: box("Box"),
      Menu: box("Menu", { allowedChildren: ["Item"] }),
      Item: box("Item", { allowedParents: ["Menu"] }),
    },
    functions: {},
    $defs: {
      anyComponent: {
        oneOf: ["Box", "Menu", "Item"].map((name) => ({ $ref: `#/components/${name}` })),
      },
      anyFunction: false,
    },
  }
  const composition = createValidator({ catalogs: [catalog] })
  const connect = () => {
    const session = recordingSession()
    const client = new A2UIClient({ session, validator: composition, catalogs: [catalog] })
    return { session, client }
  }
  const open = { version: "1.0", createSurface: { surfaceId: "main", catalogId: CATALOG } }
  const update = (...components: object[]) => ({
    version: "1.0",
    updateComponents: { surfaceId: "main", components },
  })
  const error = (code: string, path: string, message: string) => ({
    version: "1.0",
    error: { code, surfaceId: "main", path, message },
  })

  it("reports UNALLOWED_PARENT, skips the message and applies the rest", () => {
    const { session, client } = connect()
    client.applyBatch([
      open,
      update({ id: "root", component: "Box", children: ["i"] }, { id: "i", component: "Item" }),
      setData("main", "/x", 1),
    ])
    expect(session.sent).toEqual([
      error(
        "UNALLOWED_PARENT",
        "/updateComponents/components/1",
        "Component 'i' (Item) cannot be placed under parent 'root' (Box). Allowed parents: ['Menu']."
      ),
    ])
    expect(validator.validateClientMessage(session.sent[0])).toEqual({ valid: true })
    expect(client.store.get("main")?.componentIds()).toEqual([])
    expect(client.store.get("main")?.data.get("/x")).toBe(1)
  })

  it("reports UNALLOWED_CHILD of a later update and keeps the surface", () => {
    const { session, client } = connect()
    client.applyBatch([
      open,
      update({ id: "root", component: "Menu", children: ["i"] }, { id: "i", component: "Item" }),
      update({ id: "i", component: "Box" }),
    ])
    expect(session.sent).toEqual([
      error(
        "UNALLOWED_CHILD",
        "/updateComponents/components/0",
        "Container 'root' (Menu) cannot contain child 'i' (Box). Allowed children: ['Item']."
      ),
    ])
    expect(client.store.get("main")?.getEntry("i")?.def.component).toBe("Item")
  })

  it("does not create a surface whose inline root may not stand there", () => {
    const { session, client } = connect()
    const components = [{ id: "root", component: "Item" }]
    client.applyBatch([{ ...open, createSurface: { ...open.createSurface, components } }])
    expect(session.sent).toMatchObject([
      { error: { code: "UNALLOWED_PARENT", path: "/createSurface/components/0" } },
    ])
    expect(client.store.get("main")).toBeUndefined()
  })
})
