import { describe, expect, it, vi } from "vitest"
import {
  MAX_BUFFERED_BATCHES,
  MAX_BUFFERED_BYTES,
  parseLastEventId,
  SSE_RETRY_MS,
  sseBatchFrame,
  sseBatchFrameBytes,
  sseHeartbeatFrame,
  sseResetFrame,
  sseRetryFrame,
  WireSession,
  type WireSink,
} from "./wire"

type Recorder = WireSink<string> & {
  sent: [number, string][]
  closes: number
  resets: number
}

function recorder(): Recorder {
  const r: Recorder = {
    sent: [],
    closes: 0,
    resets: 0,
    send: (seq, batch) => {
      r.sent.push([seq, batch])
    },
    reset: () => {
      r.resets += 1
    },
    close: () => {
      r.closes += 1
    },
  }
  return r
}

function filled(count: number, maxBuffered?: number): WireSession<string> {
  const wire = new WireSession<string>(maxBuffered === undefined ? undefined : { maxBuffered })
  for (let i = 1; i <= count; i++) wire.push(`b${i}`)
  return wire
}

const seqs = (entries: readonly { seq: number }[] | "reset") =>
  entries === "reset" ? entries : entries.map((entry) => entry.seq)

describe("parseLastEventId", () => {
  it.each([null, undefined, "", "  "])("treats %j as 0", (raw) => {
    expect(parseLastEventId(raw)).toBe(0)
  })

  it.each([
    ["7", 7],
    [" 7 ", 7],
    ["0", 0],
  ])("parses %j", (raw, expected) => {
    expect(parseLastEventId(raw)).toBe(expected)
  })

  it.each(["abc", "-1", "1.5", "1e3", "7x"])("rejects %j", (raw) => {
    expect(parseLastEventId(raw)).toBeNull()
  })
})

describe("WireSession buffer", () => {
  it("starts empty and numbers pushes from 1", () => {
    const wire = new WireSession<string>()
    expect(wire.seq).toBe(0)
    expect(wire.bufferedCount).toBe(0)
    expect(wire.closed).toBe(false)
    expect(wire.push("a")).toBe(1)
    expect(wire.push("b")).toBe(2)
    expect(wire.push("c")).toBe(3)
    expect(wire.seq).toBe(3)
    expect(wire.bufferedCount).toBe(3)
  })

  it("does not filter empty batches", () => {
    const wire = new WireSession<string[]>()
    expect(wire.push([])).toBe(1)
    expect(wire.replay(null)).toEqual([{ seq: 1, batch: [] }])
  })

  it("keeps at most MAX_BUFFERED_BATCHES batches", () => {
    expect(MAX_BUFFERED_BATCHES).toBe(256)
    const wire = filled(300)
    expect(wire.seq).toBe(300)
    expect(wire.bufferedCount).toBe(256)
    const replay = wire.replay("44")
    expect(replay).not.toBe("reset")
    const entries = seqs(replay) as number[]
    expect(entries).toHaveLength(256)
    expect(entries[0]).toBe(45)
    expect(entries.at(-1)).toBe(300)
    expect(wire.replay("43")).toBe("reset")
  })

  it("honours a custom bound", () => {
    const wire = filled(5, 3)
    expect(wire.bufferedCount).toBe(3)
    expect(wire.replay("2")).toEqual([
      { seq: 3, batch: "b3" },
      { seq: 4, batch: "b4" },
      { seq: 5, batch: "b5" },
    ])
    expect(wire.replay("1")).toBe("reset")
  })
})

describe("WireSession byte bound", () => {
  it("sizes a batch as the UTF-8 bytes of its SSE frame", () => {
    const frame = sseBatchFrame(7, ["ab"])
    expect(sseBatchFrameBytes(7, ["ab"])).toBe(new TextEncoder().encode(frame).byteLength)
    expect(sseBatchFrameBytes(7, ["ab"])).toBe(frame.length)
    const wide = sseBatchFrame(7, ["č😀"])
    expect(sseBatchFrameBytes(7, ["č😀"])).toBe(new TextEncoder().encode(wide).byteLength)
    expect(sseBatchFrameBytes(7, ["č😀"])).toBeGreaterThan(wide.length)
  })

  it("defaults to 1 MiB", () => {
    expect(MAX_BUFFERED_BYTES).toBe(1024 * 1024)
    const wire = new WireSession<string>()
    wire.push("x".repeat(1000))
    expect(wire.bufferedCount).toBe(1)
    wire.push("y".repeat(1100 * 1024))
    expect(wire.bufferedCount).toBe(0)
    expect(wire.replay("1")).toBe("reset")
  })

  it("drops the oldest batches until the held frames fit the bound", () => {
    // Seqs 1-9 have one digit, so equal batches have equal frames.
    const size = sseBatchFrameBytes(1, "b")
    const wire = new WireSession<string>({ maxBufferedBytes: size * 3 })
    for (let i = 1; i <= 6; i++) wire.push("b")
    expect(wire.bufferedCount).toBe(3)
    expect(wire.bufferedBytes).toBe(size * 3)
    expect(seqs(wire.replay("3"))).toEqual([4, 5, 6])
    expect(seqs(wire.replay("4"))).toEqual([5, 6])
    expect(wire.replay("2")).toBe("reset")
    expect(wire.replay("0")).toBe("reset")
    wire.push("bb")
    expect(wire.bufferedCount).toBe(2)
    expect(wire.bufferedBytes).toBeLessThanOrEqual(size * 3)
    expect(seqs(wire.replay("5"))).toEqual([6, 7])
    expect(wire.replay("4")).toBe("reset")
  })

  it("keeps the count bound when the bytes allow more", () => {
    const wire = new WireSession<string>({ maxBuffered: 2, maxBufferedBytes: 1_000_000 })
    for (let i = 1; i <= 5; i++) wire.push(`b${i}`)
    expect(wire.bufferedCount).toBe(2)
    expect(seqs(wire.replay("3"))).toEqual([4, 5])
    expect(wire.replay("2")).toBe("reset")
  })

  it("sends a batch larger than the bound live only, and a reconnect before it resets", () => {
    const wire = new WireSession<string>({ maxBufferedBytes: 200 })
    wire.push("a")
    wire.push("b")
    const sink = recorder()
    const attached = wire.attach(sink, "2")
    expect(attached).not.toBe("reset")
    const big = "x".repeat(500)
    expect(wire.push(big)).toBe(3)
    expect(sink.sent).toEqual([[3, big]])
    expect(wire.bufferedCount).toBe(0)
    expect(wire.bufferedBytes).toBe(0)
    expect(wire.replay("2")).toBe("reset")
    expect(wire.replay("0")).toBe("reset")
    expect(wire.replay("3")).toEqual([])
    wire.push("c")
    expect(wire.replay("3")).toEqual([{ seq: 4, batch: "c" }])
    expect(wire.replay("2")).toBe("reset")
    expect(wire.bufferedBytes).toBe(sseBatchFrameBytes(4, "c"))
  })
})

describe("WireSession replay", () => {
  it("replays everything after 0, null or a blank id", () => {
    const wire = filled(3)
    const all = [
      { seq: 1, batch: "b1" },
      { seq: 2, batch: "b2" },
      { seq: 3, batch: "b3" },
    ]
    expect(wire.replay("0")).toEqual(all)
    expect(wire.replay(null)).toEqual(all)
    expect(wire.replay(undefined)).toEqual(all)
    expect(wire.replay(" ")).toEqual(all)
  })

  it("replays only the batches after N", () => {
    const wire = filled(5)
    expect(seqs(wire.replay("3"))).toEqual([4, 5])
    expect(wire.replay("5")).toEqual([])
    expect(new WireSession<string>().replay("0")).toEqual([])
  })

  it("answers reset for an id it cannot replay", () => {
    const wire = filled(3)
    expect(wire.replay("4")).toBe("reset")
    expect(wire.replay("abc")).toBe("reset")
    expect(filled(10, 4).replay("5")).toBe("reset")
    expect(seqs(filled(10, 4).replay("6"))).toEqual([7, 8, 9, 10])
    wire.close()
    expect(wire.replay("0")).toBe("reset")
    expect(wire.replay("3")).toBe("reset")
  })
})

describe("WireSession live sink", () => {
  it("replays synchronously on attach and then sends live pushes", () => {
    const wire = filled(2)
    const sink = recorder()
    const attached = wire.attach(sink, "1")
    expect(attached).not.toBe("reset")
    expect(sink.sent).toEqual([[2, "b2"]])
    wire.push("b3")
    expect(sink.sent).toEqual([
      [2, "b2"],
      [3, "b3"],
    ])
  })

  it("keeps one live sink: a new attach closes the previous one", () => {
    const wire = filled(1)
    const a = recorder()
    const b = recorder()
    const attachA = wire.attach(a, null)
    const attachB = wire.attach(b, "1")
    if (attachA === "reset" || attachB === "reset") throw new Error("unexpected reset")
    expect(a.closes).toBe(1)
    expect(b.closes).toBe(0)
    wire.push("b2")
    expect(a.sent).toEqual([[1, "b1"]])
    expect(b.sent).toEqual([[2, "b2"]])

    expect(attachA.detach()).toBe(false)
    wire.push("b3")
    expect(b.sent.at(-1)).toEqual([3, "b3"])

    expect(attachB.detach()).toBe(true)
    expect(attachB.detach()).toBe(false)
    wire.push("b4")
    expect(b.sent.at(-1)).toEqual([3, "b3"])
    expect(wire.bufferedCount).toBe(4)
    expect(a.closes).toBe(1)
    expect(b.closes).toBe(0)
  })

  it("leaves the live sink untouched on a reset attach", () => {
    const wire = filled(2)
    const live = recorder()
    const rejected = recorder()
    wire.attach(live, "2")
    expect(wire.attach(rejected, "9")).toBe("reset")
    expect(wire.attach(rejected, "nope")).toBe("reset")
    expect(live.closes).toBe(0)
    expect(rejected.sent).toEqual([])
    expect(rejected.closes).toBe(0)
    wire.push("b3")
    expect(live.sent).toEqual([[3, "b3"]])
    expect(rejected.sent).toEqual([])
  })
})

describe("WireSession close", () => {
  it("is idempotent, closes the live sink once and stops pushes and attaches", () => {
    const wire = filled(2)
    const sink = recorder()
    const send = vi.spyOn(sink, "send")
    wire.attach(sink, "2")
    wire.close()
    wire.close()
    expect(wire.closed).toBe(true)
    expect(sink.closes).toBe(1)
    expect(wire.push("b3")).toBe(0)
    expect(wire.seq).toBe(2)
    expect(wire.bufferedCount).toBe(2)
    expect(send).not.toHaveBeenCalled()
    expect(wire.attach(recorder(), "0")).toBe("reset")
  })

  it("reports whether a live sink is attached", () => {
    const wire = filled(1)
    expect(wire.attached).toBe(false)
    const first = wire.attach(recorder(), "1")
    if (first === "reset") throw new Error("unexpected reset")
    expect(wire.attached).toBe(true)
    expect(first.detach()).toBe(true)
    expect(wire.attached).toBe(false)

    const stale = wire.attach(recorder(), "1")
    const current = wire.attach(recorder(), "1")
    if (stale === "reset" || current === "reset") throw new Error("unexpected reset")
    expect(stale.detach()).toBe(false)
    expect(wire.attached).toBe(true)
    wire.close()
    expect(wire.attached).toBe(false)
  })

  it("closes without a live sink", () => {
    const wire = new WireSession<string>()
    wire.close()
    expect(wire.closed).toBe(true)
  })
})

describe("SSE frames", () => {
  it("formats retry", () => {
    expect(SSE_RETRY_MS).toBe(2000)
    expect(sseRetryFrame()).toBe("retry: 2000\n\n")
    expect(sseRetryFrame(500)).toBe("retry: 500\n\n")
  })

  it("formats a batch on one data line", () => {
    expect(sseBatchFrame(3, [{ a: "x\ny" }])).toBe('event: a2ui\ndata: [{"a":"x\\ny"}]\nid: 3\n\n')
  })

  it("formats reset and heartbeat", () => {
    expect(sseResetFrame()).toBe("event: reset\ndata: {}\n\n")
    expect(sseHeartbeatFrame()).toBe(": heartbeat\n\n")
  })
})
