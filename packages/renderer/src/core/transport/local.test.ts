import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { createGenericErrorMessage, ERROR_CODES } from "@tswebui/protocol/errors"
import type { RendererActionMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { A2UIClient, type SessionLike } from "../client"
import { createLocalSession, LocalSession } from "./local"

const validator = createValidator()

const makeClient = (session: SessionLike) =>
  new A2UIClient({ session, validator, catalogs: [{ catalogId: BASIC_CATALOG_ID }] })

const create = (surfaceId = "main", extra: object = {}) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID, ...extra },
})
const components = (surfaceId = "main") => ({
  version: "1.0",
  updateComponents: { surfaceId, components: [{ id: "root", component: "Text", text: "hi" }] },
})
const setData = (surfaceId: string, path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})
const action = (name = "save"): RendererActionMessage => ({
  version: "1.0",
  action: {
    name,
    surfaceId: "main",
    sourceComponentId: "btn",
    timestamp: "2026-01-01T00:00:00.000Z",
    context: {},
  },
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("LocalSession initial messages", () => {
  it("applies the initial batch through the client", async () => {
    const session = new LocalSession({ initial: [create(), components()] })
    const client = makeClient(session)
    await client.init()
    const surface = client.store.get("main")
    expect(surface).toBeDefined()
    expect(surface?.hasRoot).toBe(true)
    expect(surface?.getComponent("root")?.component).toBe("Text")
    client.dispose()
    session.close()
  })

  it("returns a fresh copy of the initial batch on every call", () => {
    const source: unknown[] = [create()]
    const session = new LocalSession({ initial: source })
    source.push(components())
    const first = session.initial() as unknown[]
    expect(first).toHaveLength(1)
    first.push("mutated")
    expect(session.initial()).toHaveLength(1)
  })

  it("defaults to an empty initial batch", () => {
    expect(createLocalSession().initial()).toEqual([])
  })
})

describe("LocalSession handler", () => {
  it("applies the handler reply and passes the stamped message", async () => {
    const seen: unknown[] = []
    const session = new LocalSession({
      initial: [create(), components()],
      handler: (message) => {
        seen.push(message)
        return "action" in message && message.action.name === "save"
          ? [setData("main", "/name", "Ada")]
          : []
      },
    })
    const client = makeClient(session)
    await client.init()
    await client.dispatch(action())
    expect(client.store.get("main")?.data.get("/name")).toBe("Ada")
    expect(seen).toEqual([{ ...action(), version: "1.0" }])
    client.dispose()
    session.close()
  })

  it("supports an async handler", async () => {
    const session = new LocalSession({
      initial: [create(), components()],
      handler: async () => [setData("main", "/name", "Grace")],
    })
    const client = makeClient(session)
    await client.init()
    await client.dispatch(action())
    expect(client.store.get("main")?.data.get("/name")).toBe("Grace")
    client.dispose()
    session.close()
  })

  it("replies with an empty batch without a handler but still records", async () => {
    const session = new LocalSession({ initial: [create(), components()] })
    expect(session.send(action())).toEqual([])
    session.clearSent()
    const client = makeClient(session)
    await client.init()
    const before = client.store.get("main")?.data.get("/")
    await client.dispatch(action())
    expect(client.store.get("main")?.data.get("/")).toEqual(before)
    expect(session.sent).toHaveLength(1)
    client.dispose()
    session.close()
  })

  it("records the message when the handler throws and the client logs the failure", async () => {
    const session = new LocalSession({
      initial: [create()],
      handler: () => {
        throw new Error("boom")
      },
    })
    const client = makeClient(session)
    await client.init()
    await client.dispatch(action())
    expect(session.actions).toHaveLength(1)
    expect(client.getLogs().some((entry) => entry.label === "session send failed")).toBe(true)
    client.dispose()
    session.close()
  })
})

describe("LocalSession push stream", () => {
  it("delivers pushed batches to the client in order", async () => {
    const session = new LocalSession({ initial: [create(), components()] })
    const client = makeClient(session)
    await client.init()
    session.push([setData("main", "/a", 1)])
    await flush()
    expect(client.store.get("main")?.data.get("/a")).toBe(1)
    session.push([setData("main", "/a", 2)])
    session.push([setData("main", "/b", 3)])
    await flush()
    expect(client.store.get("main")?.data.get("/a")).toBe(2)
    expect(client.store.get("main")?.data.get("/b")).toBe(3)
    client.dispose()
    session.close()
  })

  it("buffers batches pushed before init", async () => {
    const session = new LocalSession({ initial: [create()] })
    session.push([setData("main", "/early", true)])
    const client = makeClient(session)
    await client.init()
    await flush()
    expect(client.store.get("main")?.data.get("/early")).toBe(true)
    client.dispose()
    session.close()
  })

  it("drains the buffer and ends after close; push after close throws", async () => {
    const session = new LocalSession()
    const batch = [setData("main", "/x", 1)]
    session.push(batch)
    batch.push(setData("main", "/y", 2))
    session.push([])
    session.close()
    session.close()
    const received: (readonly unknown[])[] = []
    for await (const b of session.stream()) received.push(b)
    expect(received).toEqual([[setData("main", "/x", 1)], []])
    expect(session.closed).toBe(true)
    expect(() => session.push([])).toThrow("LocalSession is closed")
  })

  it("wakes a waiting consumer on close", async () => {
    const session = new LocalSession()
    const iterator = session.stream()[Symbol.asyncIterator]()
    const next = iterator.next()
    session.close()
    await expect(next).resolves.toEqual({ done: true, value: undefined })
  })
})

describe("LocalSession recording", () => {
  it("records actions and errors in order", async () => {
    const session = new LocalSession({ initial: [create(), components()] })
    const client = makeClient(session)
    await client.init()
    await client.dispatch(action("first"))
    client.reportError(createGenericErrorMessage(ERROR_CODES.INVALID_MESSAGE, "main", "bad"))
    await client.dispatch(action("second"))
    expect(session.sent).toHaveLength(3)
    expect(session.actions.map((m) => m.action.name)).toEqual(["first", "second"])
    expect(session.errors).toHaveLength(1)
    expect(session.errors[0]?.error.code).toBe(ERROR_CODES.INVALID_MESSAGE)
    expect(session.sent.every((s) => s.metadata === undefined)).toBe(true)
    client.dispose()
    session.close()
  })

  it("records data model metadata when a surface has sendDataModel", async () => {
    const session = new LocalSession({
      initial: [create("main", { sendDataModel: true }), setData("main", "/name", "Ada")],
    })
    const client = makeClient(session)
    await client.init()
    await client.dispatch(action())
    expect(session.sent[0]?.metadata?.a2uiRendererDataModel?.surfaces.main).toEqual({ name: "Ada" })
    client.dispose()
    session.close()
  })

  it("returns snapshots and clears the record", () => {
    const session = new LocalSession()
    session.send(action("one"))
    const snapshot = session.sent
    session.send(action("two"))
    expect(snapshot).toHaveLength(1)
    expect(session.sent).toHaveLength(2)
    session.clearSent()
    expect(session.sent).toEqual([])
    expect(session.actions).toEqual([])
  })
})
