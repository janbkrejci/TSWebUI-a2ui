import { screen } from "@testing-library/react"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { afterEach, describe, expect, vi, it as vitestIt } from "vitest"
import { componentHarness, renderComponent } from "./renderComponent"
import {
  assertLive,
  boundTestSignal,
  it,
  releaseTestSignal,
  runGuarded,
  settleBody,
  TestBodyAborted,
} from "./testGuard"

// This file must NOT call guardTestBodies(): the "lingering guarded body" case proves that the
// global afterEach in vitest.setup.ts waits for a guarded body on its own.

// Real-time delay; the guard must work without fake timers too.
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const testName = (): string | undefined => expect.getState().currentTestName

const textExample = (): ComponentExample => {
  const example = componentHarness().examples.find(
    (e) => e.component === "Text" && e.name === "minimal"
  )
  if (example === undefined) throw new Error("Text minimal example is missing")
  return example
}

afterEach(() => {
  vi.useRealTimers()
})

describe("guarded it", () => {
  it("passes the test context to the body", (context) => {
    expect(context.task.name).toBe("passes the test context to the body")
    expect(context.signal.aborted).toBe(false)
  })

  it("awaits an async body", async () => {
    await delay(1)
    expect(true).toBe(true)
  })

  const spread: unknown[][] = []
  it.each([
    ["cs", 1],
    ["en", 2],
  ] as const)("spreads array case %s with %i", (locale, n) => {
    spread.push([locale, n])
    expect(testName()).toBe(`guarded it > spreads array case ${locale} with ${n}`)
  })

  it.each(["cs", "en"] as const)("passes primitive case %s as is", (locale) => {
    expect(["cs", "en"]).toContain(locale)
    expect(testName()).toBe(`guarded it > passes primitive case ${locale} as is`)
  })

  it.each([{ label: "one" }])("passes object case $label as is", (testCase) => {
    expect(testCase).toEqual({ label: "one" })
    expect(testName()).toBe("guarded it > passes object case one as is")
  })

  it("ran every array case with its spread arguments", () => {
    expect(spread).toEqual([
      ["cs", 1],
      ["en", 2],
    ])
  })

  const mixed: unknown[] = []
  it.each([undefined, 42, ["https://x"]])("passes mixed case %j as one argument", (...args) => {
    expect(args).toHaveLength(1)
    mixed.push(args[0])
  })

  it("ran every mixed case without spreading its array case", () => {
    expect(mixed).toEqual([undefined, 42, ["https://x"]])
  })
})

// These tests drive the guard pieces with their own AbortController, outside a guarded body.
describe("body guard pieces", () => {
  vitestIt("returns the body's failure to the caller and settles the body", async () => {
    const run = runGuarded(new AbortController().signal, async () => {
      await delay(1)
      throw new Error("boom")
    })
    await expect(run).rejects.toThrow("boom")
    await expect(settleBody(1_000)).resolves.toBeUndefined()
  })

  vitestIt("turns a synchronous throw into a rejection", async () => {
    const run = runGuarded(new AbortController().signal, () => {
      throw new Error("sync")
    })
    await expect(run).rejects.toThrow("sync")
    await settleBody(1_000)
  })

  vitestIt("assertLive is a no-op while the signal is live and throws once it aborts", async () => {
    const controller = new AbortController()
    const seen: string[] = []
    const run = runGuarded(controller.signal, () => {
      assertLive()
      seen.push("live")
    })
    await run
    expect(seen).toEqual(["live"])
    controller.abort()
    expect(() => assertLive()).toThrow(TestBodyAborted)
    await settleBody(1_000)
    // settleBody keeps the signal, so a still-running unguarded body keeps failing assertLive().
    expect(() => assertLive()).toThrow(TestBodyAborted)
    releaseTestSignal()
    expect(() => assertLive()).not.toThrow()
  })

  vitestIt("waits for a timed-out body and stops it before it touches the DOM", async () => {
    const controller = new AbortController()
    let bodyDone = false
    const marker = document.createElement("div")
    marker.dataset.testid = "late-marker"
    const run = runGuarded(controller.signal, async () => {
      try {
        await delay(100)
        assertLive()
        document.body.append(marker)
      } finally {
        bodyDone = true
      }
    })
    // vitest aborts the signal on a timeout and moves on; the body is still running.
    controller.abort()
    expect(bodyDone).toBe(false)
    await settleBody(5_000)
    expect(bodyDone).toBe(true)
    expect(document.body.contains(marker)).toBe(false)
    await expect(run).rejects.toBeInstanceOf(TestBodyAborted)
    releaseTestSignal()
  })

  vitestIt("waits on real time even while fake timers are installed", async () => {
    vi.useFakeTimers()
    let release = (): void => undefined
    runGuarded(
      new AbortController().signal,
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        })
    ).catch(() => undefined)
    await expect(settleBody(30)).rejects.toThrow(
      "the body of a timed-out test is still running after 0.03 s"
    )
    release()
  })

  vitestIt("resolves at once when no body is pending", async () => {
    await expect(settleBody(1_000)).resolves.toBeUndefined()
  })
})

describe("setup file wiring", () => {
  vitestIt("binds the running test's signal", (context) => {
    expect(boundTestSignal()).toBe(context.signal)
  })

  let lingeringDone = false
  vitestIt("leaves a guarded body running at the end of the test", () => {
    // Not awaited, aborted or settled here: only the setup afterEach can wait for it.
    runGuarded(new AbortController().signal, async () => {
      await delay(200)
      lingeringDone = true
    }).catch(() => undefined)
    expect(lingeringDone).toBe(false)
  })

  vitestIt("the setup afterEach waited for the lingering guarded body", () => {
    expect(lingeringDone).toBe(true)
  })
})

describe("renderComponent", () => {
  vitestIt("refuses to render in an aborted body", async () => {
    const controller = new AbortController()
    controller.abort()
    const run = runGuarded(controller.signal, () => renderComponent(textExample().messages))
    await expect(run).rejects.toBeInstanceOf(TestBodyAborted)
    await settleBody(1_000)
    expect(screen.queryByText("Hello, world")).toBeNull()
    expect(document.body.textContent).toBe("")
    releaseTestSignal()
  })

  vitestIt("renders in a live body", async () => {
    await renderComponent(textExample().messages)
    expect(await screen.findByText("Hello, world")).toBeInTheDocument()
  })
})
