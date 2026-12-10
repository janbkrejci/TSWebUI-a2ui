import type { JsonValue } from "@tswebui/protocol/types"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Surface } from "../../surface"
import { evaluateFunctionCall, type FunctionContext, type FunctionError } from "../registry"
import { createBasicFunctionRegistry } from "./index"
import { openInNewWindow } from "./openUrl"

function setup(overrides: Partial<FunctionContext> = {}) {
  const errors: FunctionError[] = []
  const opened: string[] = []
  const ctx: FunctionContext = {
    registry: createBasicFunctionRegistry(),
    surface: new Surface({ id: "s", catalogId: "basic" }),
    locale: "en-GB",
    scope: "/",
    userActivation: true,
    openUrl: (url) => {
      opened.push(url)
    },
    reportError: (error) => {
      errors.push(error)
    },
    ...overrides,
  }
  const run = (url: JsonValue): JsonValue | undefined =>
    evaluateFunctionCall({ "@call": "openUrl", args: { url: url as string } }, ctx)
  return { run, errors, opened }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("openUrl", () => {
  it("opens http(s) URLs", () => {
    const { run, errors, opened } = setup({ baseUrl: "https://example.com/app/" })
    expect(run("https://example.com")).toBeUndefined()
    run("http://x.test/a")
    run("/docs?q=1")
    expect(opened).toEqual([
      "https://example.com/",
      "http://x.test/a",
      "https://example.com/docs?q=1",
    ])
    expect(errors).toHaveLength(0)
  })

  it.each(["javascript:alert(1)", "data:text/html,x", "mailto:a@b.cz", "file:///etc/passwd"])(
    "refuses %s and reports FUNCTION_ERROR",
    (url) => {
      const { run, errors, opened } = setup()
      expect(run(url)).toBeUndefined()
      expect(opened).toEqual([])
      expect(errors).toHaveLength(1)
      expect(errors[0]?.code).toBe("FUNCTION_ERROR")
    }
  )

  it("reports a relative URL without a base, a missing opener and a non-string url", () => {
    const relative = setup()
    relative.run("/docs")
    expect(relative.opened).toEqual([])
    expect(relative.errors).toHaveLength(1)

    const noOpener = setup({ openUrl: undefined })
    noOpener.run("https://example.com")
    expect(noOpener.errors).toHaveLength(1)

    const notString = setup()
    notString.run(42)
    expect(notString.errors).toHaveLength(1)
    expect(notString.opened).toEqual([])
  })
})

describe("openInNewWindow", () => {
  it("opens a new window without opener and referrer", () => {
    const open = vi.fn()
    vi.stubGlobal("window", { open })
    openInNewWindow("https://e.test/")
    expect(open).toHaveBeenCalledWith("https://e.test/", "_blank", "noopener,noreferrer")
  })
})
