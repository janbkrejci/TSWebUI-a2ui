import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { createValidationFailedMessage } from "@tswebui/protocol/errors"
import type {
  JsonObject,
  RendererActionMessage,
  RendererToAgentMessage,
} from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it, vi } from "vitest"
import {
  A2UIClient,
  type ClientMessageMetadata,
  type ServerMessageBatches,
  type SessionLike,
} from "./client"
import { SerialQueue } from "./queue"

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const track = (promise: Promise<void>) => {
  const state = { settled: false }
  void promise.then(() => {
    state.settled = true
  })
  return state
}

/** A queue whose runner returns a deferred per item, recording the start order. */
const deferredQueue = (onCoalesce?: (replaced: string, replacement: string) => void) => {
  const started: string[] = []
  const runs = new Map<string, ReturnType<typeof deferred<void>>>()
  const queue = new SerialQueue<string>({
    run: (item) => {
      started.push(item)
      const d = deferred<void>()
      runs.set(item, d)
      return d.promise
    },
    onCoalesce,
  })
  const finish = async (item: string) => {
    runs.get(item)?.resolve()
    await flush()
  }
  return { queue, started, finish }
}

describe("SerialQueue", () => {
  it("runs one item at a time in enqueue order", async () => {
    const { queue, started, finish } = deferredQueue()
    void queue.enqueue("A")
    void queue.enqueue("B")
    void queue.enqueue("C")
    expect(started).toEqual(["A"])
    expect(queue.size).toBe(3)
    await finish("A")
    expect(started).toEqual(["A", "B"])
    await finish("B")
    await finish("C")
    expect(started).toEqual(["A", "B", "C"])
    expect(queue.size).toBe(0)
  })

  it("does not start the next item before the active one finishes", async () => {
    const gates = { A: deferred<void>(), B: deferred<void>() }
    const started: string[] = []
    const queue = new SerialQueue<"A" | "B">({
      run: (item) => {
        started.push(item)
        return gates[item].promise
      },
    })
    void queue.enqueue("A")
    void queue.enqueue("B")
    gates.B.resolve()
    await flush()
    expect(started).toEqual(["A"])
    gates.A.resolve()
    await flush()
    expect(started).toEqual(["A", "B"])
  })

  it("replaces a queued entry with the same coalesceKey", async () => {
    const onCoalesce = vi.fn()
    const { queue, started, finish } = deferredQueue(onCoalesce)
    void queue.enqueue("A")
    const b1 = track(queue.enqueue("B1", { coalesceKey: "k" }))
    const b2 = track(queue.enqueue("B2", { coalesceKey: "k" }))
    expect(queue.size).toBe(2)
    expect(onCoalesce).toHaveBeenCalledWith("B1", "B2")
    await finish("A")
    expect(started).toEqual(["A", "B2"])
    expect(b1.settled).toBe(false)
    expect(b2.settled).toBe(false)
    await finish("B2")
    expect(b1.settled).toBe(true)
    expect(b2.settled).toBe(true)
    expect(started).toEqual(["A", "B2"])
  })

  it("keeps the position of a coalesced entry", async () => {
    const { queue, started, finish } = deferredQueue()
    void queue.enqueue("A")
    void queue.enqueue("B1", { coalesceKey: "k" })
    void queue.enqueue("C")
    void queue.enqueue("B2", { coalesceKey: "k" })
    await finish("A")
    await finish("B2")
    await finish("C")
    expect(started).toEqual(["A", "B2", "C"])
  })

  it("never replaces the entry in flight", async () => {
    const { queue, started, finish } = deferredQueue()
    void queue.enqueue("A1", { coalesceKey: "k" })
    void queue.enqueue("A2", { coalesceKey: "k" })
    expect(queue.size).toBe(2)
    await finish("A1")
    await finish("A2")
    expect(started).toEqual(["A1", "A2"])
  })

  it("does not coalesce different keys or items without a key", async () => {
    const { queue, started, finish } = deferredQueue()
    void queue.enqueue("A")
    void queue.enqueue("B", { coalesceKey: "k1" })
    void queue.enqueue("C", { coalesceKey: "k2" })
    void queue.enqueue("D")
    void queue.enqueue("E")
    expect(queue.size).toBe(5)
    for (const item of ["A", "B", "C", "D", "E"]) await finish(item)
    expect(started).toEqual(["A", "B", "C", "D", "E"])
  })

  it("resolves the enqueue promise only after the run settles", async () => {
    const { queue, finish } = deferredQueue()
    const a = track(queue.enqueue("A"))
    await Promise.resolve()
    await Promise.resolve()
    await flush()
    expect(a.settled).toBe(false)
    await finish("A")
    expect(a.settled).toBe(true)
  })

  it("tolerates a rejecting or throwing runner", async () => {
    const started: string[] = []
    const queue = new SerialQueue<string>({
      run: (item) => {
        started.push(item)
        if (item === "throw") throw new Error("sync")
        if (item === "reject") return Promise.reject(new Error("async"))
        return Promise.resolve()
      },
    })
    const sizes: number[] = []
    queue.subscribe(() => sizes.push(queue.size))
    await expect(queue.enqueue("reject")).resolves.toBeUndefined()
    await expect(queue.enqueue("throw")).resolves.toBeUndefined()
    await expect(queue.enqueue("ok")).resolves.toBeUndefined()
    expect(started).toEqual(["reject", "throw", "ok"])
    expect(queue.size).toBe(0)
    expect(sizes.at(-1)).toBe(0)
  })

  it("notifies subscribers on size changes only", async () => {
    const { queue, finish } = deferredQueue()
    const sizes: number[] = []
    const unsubscribe = queue.subscribe(() => sizes.push(queue.size))
    void queue.enqueue("A")
    void queue.enqueue("B", { coalesceKey: "k" })
    void queue.enqueue("B2", { coalesceKey: "k" })
    await finish("A")
    await finish("B2")
    expect(sizes).toEqual([1, 2, 1, 0])
    unsubscribe()
    void queue.enqueue("C")
    expect(sizes).toEqual([1, 2, 1, 0])
    await finish("C")
  })

  it("clear() resolves queued entries without running them", async () => {
    const { queue, started, finish } = deferredQueue()
    const a = track(queue.enqueue("A"))
    const b = queue.enqueue("B")
    queue.clear()
    await expect(b).resolves.toBeUndefined()
    expect(queue.size).toBe(1)
    expect(a.settled).toBe(false)
    await finish("A")
    expect(a.settled).toBe(true)
    expect(started).toEqual(["A"])
    expect(queue.size).toBe(0)
  })
})

// -- A2UIClient integration -----------------------------------------------------

const validator = createValidator()

interface Sent {
  readonly message: RendererToAgentMessage
  readonly args: readonly unknown[]
}

type RecordingSession = SessionLike & { readonly sent: Sent[] }

const recordingSession = (
  reply: (message: RendererToAgentMessage, index: number) => ServerMessageBatches = () => []
): RecordingSession => {
  const sent: Sent[] = []
  return {
    sent,
    initial: () => [],
    send: (...args: [RendererToAgentMessage, ClientMessageMetadata?]) => {
      const [message] = args
      sent.push({ message, args })
      return reply(message, sent.length - 1)
    },
  }
}

const makeClient = (session: SessionLike) =>
  new A2UIClient({ session, validator, catalogs: [{ catalogId: BASIC_CATALOG_ID }] })

const create = (surfaceId = "main", extra: object = {}) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID, ...extra },
})
const setData = (surfaceId: string, path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})

const action = (
  name = "save",
  context: JsonObject = {},
  surfaceId = "main"
): RendererActionMessage => ({
  version: "1.0",
  action: {
    name,
    surfaceId,
    sourceComponentId: "btn",
    timestamp: "2026-01-01T00:00:00.000Z",
    context,
  },
})

const actionNames = (session: RecordingSession) =>
  session.sent.flatMap(({ message }) => ("action" in message ? [message.action.name] : []))

describe("A2UIClient action queue", () => {
  it("transmits one action at a time and applies replies in order", async () => {
    const first = deferred<readonly unknown[]>()
    const session = recordingSession((_message, index) =>
      index === 0 ? first.promise : [setData("main", "/n", 2)]
    )
    const client = makeClient(session)
    const p1 = client.dispatch(action("one"))
    const p2 = client.dispatch(action("two"))
    expect(session.sent).toHaveLength(1)
    await flush()
    expect(session.sent).toHaveLength(1)
    first.resolve([create("main")])
    await Promise.all([p1, p2])
    expect(actionNames(session)).toEqual(["one", "two"])
    expect(client.store.get("main")?.data.get("/n")).toBe(2)
    expect(client.getLogs().some((entry) => entry.error === true)).toBe(false)
  })

  it("coalesces two queued writes with the same coalesceKey", async () => {
    const first = deferred<readonly unknown[]>()
    const session = recordingSession((_message, index) => (index === 0 ? first.promise : []))
    const client = makeClient(session)
    const p0 = client.dispatch(action("query", { q: "" }))
    const pa = client.dispatch(action("query", { q: "a" }), { coalesceKey: "main/table/query" })
    const pab = client.dispatch(action("query", { q: "ab" }), { coalesceKey: "main/table/query" })
    expect(client.getPendingCount()).toBe(2)
    first.resolve([])
    await Promise.all([p0, pa, pab])
    expect(
      session.sent.map(({ message }) => ("action" in message ? message.action.context : null))
    ).toEqual([{ q: "" }, { q: "ab" }])
    expect(client.getLogs().some((entry) => entry.label === "action query coalesced")).toBe(true)
  })

  it("resolves dispatch after the reply has been applied", async () => {
    const reply = deferred<readonly unknown[]>()
    const session = recordingSession(() => reply.promise)
    const client = makeClient(session)
    let seen: unknown
    const state = track(
      client.dispatch(action()).then(() => {
        seen = client.store.get("main")?.data.get("/x")
      })
    )
    await flush()
    expect(state.settled).toBe(false)
    reply.resolve([create("main"), setData("main", "/x", 7)])
    await flush()
    expect(state.settled).toBe(true)
    expect(seen).toBe(7)
  })

  it("returns the pending counter to 0 after session failures", async () => {
    const session = recordingSession((_message, index) => {
      if (index === 0) return Promise.reject(new Error("down"))
      throw new Error("sync down")
    })
    const client = makeClient(session)
    const counts: number[] = []
    client.subscribePending(() => counts.push(client.getPendingCount()))
    const p1 = client.dispatch(action("one"))
    const p2 = client.dispatch(action("two"))
    expect(client.getPendingCount()).toBe(2)
    await expect(p1).resolves.toBeUndefined()
    await expect(p2).resolves.toBeUndefined()
    expect(counts.slice(0, 2)).toEqual([1, 2])
    expect(counts.at(-1)).toBe(0)
    expect(client.isPending()).toBe(false)
    expect(client.getLogs().filter((entry) => entry.label === "session send failed")).toHaveLength(
      2
    )
  })

  it("routes send() actions through the queue but sends errors directly", async () => {
    const first = deferred<readonly unknown[]>()
    const session = recordingSession((_message, index) => (index === 0 ? first.promise : []))
    const client = makeClient(session)
    const p1 = client.send(action("one"))
    const p2 = client.send(action("two"))
    expect(session.sent).toHaveLength(1)
    client.reportError(createValidationFailedMessage("main", { path: "/x", message: "bad" }))
    expect(session.sent).toHaveLength(2)
    expect(session.sent[1]?.message).toHaveProperty("error")
    // Two queued actions plus the error in flight.
    expect(client.getPendingCount()).toBe(3)
    first.resolve([])
    await Promise.all([p1, p2])
    expect(actionNames(session)).toEqual(["one", "two"])
    expect(client.isPending()).toBe(false)
  })

  it("dispose() resolves queued actions without sending them", async () => {
    const first = deferred<readonly unknown[]>()
    const session = recordingSession(() => first.promise)
    const client = makeClient(session)
    const p1 = client.dispatch(action("one"))
    const p2 = client.dispatch(action("two"))
    client.dispose()
    await expect(p2).resolves.toBeUndefined()
    first.resolve([])
    await p1
    expect(actionNames(session)).toEqual(["one"])
    expect(client.getPendingCount()).toBe(0)
  })
})

describe("A2UIClient data model metadata", () => {
  it("attaches a2uiRendererDataModel only for sendDataModel surfaces", async () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([
      create("a", { sendDataModel: true }),
      create("b"),
      setData("a", "/x", 1),
      setData("b", "/y", 2),
    ])
    await client.dispatch(action("save", {}, "a"))
    expect(session.sent[0]?.args[1]).toEqual({
      a2uiRendererDataModel: { version: "1.0", surfaces: { a: { x: 1 } } },
    })
  })

  it("passes no metadata argument when no surface has sendDataModel", async () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create("b"), setData("b", "/y", 2)])
    await client.dispatch(action("save", {}, "b"))
    expect(session.sent[0]?.args).toHaveLength(1)
    expect(session.sent[0]?.message).toEqual(action("save", {}, "b"))
  })

  it("takes the metadata at transmission time", async () => {
    const first = deferred<readonly unknown[]>()
    const session = recordingSession((_message, index) => (index === 0 ? first.promise : []))
    const client = makeClient(session)
    client.applyBatch([create("a", { sendDataModel: true }), setData("a", "/x", 1)])
    const p1 = client.dispatch(action("one", {}, "a"))
    const p2 = client.dispatch(action("two", {}, "a"))
    client.writeLocal("a", "/x", 5)
    first.resolve([])
    await Promise.all([p1, p2])
    expect(session.sent[0]?.args[1]).toEqual({
      a2uiRendererDataModel: { version: "1.0", surfaces: { a: { x: 1 } } },
    })
    expect(session.sent[1]?.args[1]).toEqual({
      a2uiRendererDataModel: { version: "1.0", surfaces: { a: { x: 5 } } },
    })
  })

  it("attaches the metadata to error messages too", () => {
    const session = recordingSession()
    const client = makeClient(session)
    client.applyBatch([create("a", { sendDataModel: true }), setData("a", "/x", 1)])
    client.reportError(createValidationFailedMessage("a", { path: "/x", message: "bad" }))
    expect(session.sent).toHaveLength(1)
    expect(session.sent[0]?.args[1]).toEqual({
      a2uiRendererDataModel: { version: "1.0", surfaces: { a: { x: 1 } } },
    })
  })
})
