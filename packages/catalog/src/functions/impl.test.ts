import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonObject } from "@tswebui/protocol/types"
import { executeAction } from "@tswebui/renderer/core/actions"
import {
  BASIC_FUNCTIONS,
  createBasicFunctionRegistry,
} from "@tswebui/renderer/core/functions/basic/index"
import { FunctionError, FunctionRegistry } from "@tswebui/renderer/core/functions/registry"
import { answerRendererFunction } from "@tswebui/renderer/core/rendererCalls"
import { Surface } from "@tswebui/renderer/core/surface"
import { CLIENT_FUNCTION_DEFINITIONS } from "@tswebui/schemas/build/functions"
import { CLIENT_FUNCTION_NAMES } from "@tswebui/schemas/functions/schemas"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fieldDomIds } from "../field/sanitizeId"
import type { DownloadRequest } from "./download"
import {
  APP_CLIENT_FUNCTION_STORES,
  CLIENT_FUNCTIONS,
  type ClientFunctionStores,
  createCatalogFunctionRegistry,
  createClientFunctions,
  registerClientFunctions,
} from "./impl"

function fakeStores() {
  let locale = "cs-CZ"
  let theme: "light" | "dark" = "light"
  let zone = "UTC"
  const stores = {
    getLocale: () => locale,
    getTheme: () => theme,
    setLanguage: vi.fn((lang: "cs" | "en") => {
      locale = lang === "cs" ? "cs-CZ" : "en-GB"
    }),
    setThemePreference: vi.fn((p: "light" | "dark" | "system") => {
      theme = p === "dark" ? "dark" : "light"
    }),
    getTimeZone: () => zone,
    setTimeZone: vi.fn((next: string) => {
      zone = next
    }),
    navigate: vi.fn<(path: string) => void>(),
    download: vi.fn<(request: DownloadRequest) => void>(),
    focusControl: vi.fn<(domIds: readonly string[]) => boolean>(() => false),
  } satisfies ClientFunctionStores
  return stores
}

describe("agent calls", () => {
  it("every implementation states the callers and activation of the built catalog", () => {
    const registry = createCatalogFunctionRegistry()
    const { functions } = a2uiSchemas.basicCatalog as { functions: Record<string, JsonObject> }
    const definitions: Record<string, JsonObject | undefined> = {
      ...functions,
      ...CLIENT_FUNCTION_DEFINITIONS,
    }
    expect(registry.names()).toHaveLength(23)
    for (const name of registry.names()) {
      const fn = registry.get(name)
      const definition = definitions[name]
      expect(fn?.allowedCallers ?? "rendererOnly", name).toBe(
        definition?.allowedCallers ?? "rendererOnly"
      )
      expect(fn?.requiresUserActivation ?? false, name).toBe(
        definition?.requiresUserActivation ?? false
      )
    }
  })

  const call = (functionCallId: string, name: string, args: JsonObject, surfaceId?: string) => ({
    functionCallId,
    ...(surfaceId === undefined ? {} : { surfaceId }),
    callFunction: { "@call": name, catalogId: TSWEBUI_CATALOG_ID, args },
  })

  const answerTo = (payload: object, { registry, surface }: ReturnType<typeof setup>) => {
    const answer = answerRendererFunction(payload, {
      functions: { catalog: () => ({ registry }), getLocale: () => "cs-CZ" },
      surface: (id) => (id === surface.id ? surface : undefined),
    })
    if (!("rendererFunctionResponse" in answer)) throw new Error("not an answer")
    return answer.rendererFunctionResponse
  }

  it("the agent starts a download and cannot change the theme", () => {
    const test = setup()
    const file = { filename: "a.csv", content: "x" }
    expect(answerTo(call("1", "download", file), test)).toEqual({
      functionCallId: "1",
      value: null,
    })
    expect(test.stores.download).toHaveBeenCalledWith(file)
    for (const payload of [
      call("2", "setTheme", { preference: "dark" }),
      call("3", "download", { filename: "a.csv" }),
      call("4", "download", { ...file, other: 1 }),
      call("5", "download", { filename: "a", url: "javascript:alert(1)" }),
    ]) {
      expect(answerTo(payload, test).error?.code).toBe("INVALID_FUNCTION_CALL")
    }
    expect(test.stores.download).toHaveBeenCalledOnce()
    expect(test.stores.setThemePreference).not.toHaveBeenCalled()
  })

  it("focus tries once more when the field is not rendered yet", () => {
    vi.useFakeTimers()
    const test = setup()
    answerTo(call("1", "focus", { componentId: "q" }, "s"), test)
    expect(test.stores.focusControl).toHaveBeenCalledTimes(1)
    vi.runAllTimers()
    expect(test.stores.focusControl).toHaveBeenCalledTimes(2)
    test.run("focus", { componentId: "q" })
    vi.runAllTimers()
    expect(test.stores.focusControl).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })
})

function setup() {
  const stores = fakeStores()
  const registry = new FunctionRegistry(createClientFunctions(stores))
  const surface = new Surface({ id: "s", catalogId: TSWEBUI_CATALOG_ID })
  const reportError = vi.fn<(error: FunctionError) => void>()
  const ctx = { registry, locale: "cs-CZ", surface, reportError }
  const run = (call: string, args?: object, scope = "/") =>
    executeAction(
      { functionCall: { "@call": call, ...(args === undefined ? {} : { args }) } },
      { surface, sourceComponentId: "b", scope },
      undefined,
      ctx
    )
  return { stores, registry, reportError, run, surface, ctx }
}

describe("createClientFunctions", () => {
  it("declares names, return types and deps", () => {
    const fns = createClientFunctions(fakeStores())
    expect(fns.map((fn) => fn.name)).toEqual([...CLIENT_FUNCTION_NAMES])
    expect(fns.map((fn) => fn.returnType)).toEqual([
      "string",
      "string",
      "void",
      "void",
      "string",
      "void",
      "void",
      "void",
      "void",
    ])
    expect(fns.map((fn) => fn.deps)).toEqual([
      ["locale"],
      ["theme"],
      undefined,
      undefined,
      ["timeZone"],
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  it("getters read the stores", () => {
    const { run, stores } = setup()
    expect(run("getLocale")).toMatchObject({ kind: "local", result: "cs-CZ" })
    expect(run("getTheme")).toMatchObject({ kind: "local", result: "light" })
    stores.setLanguage("en")
    stores.setThemePreference("dark")
    expect(run("getLocale")).toMatchObject({ result: "en-GB" })
    expect(run("getTheme")).toMatchObject({ result: "dark" })
  })

  it("a functionCall action runs setTheme and setLocale locally", () => {
    const { run, stores, reportError } = setup()
    expect(run("setTheme", { preference: "dark" })).toEqual({
      kind: "local",
      call: "setTheme",
      result: undefined,
    })
    expect(stores.setThemePreference).toHaveBeenCalledWith("dark")
    expect(stores.getTheme()).toBe("dark")
    expect(run("setLocale", { locale: "en" })).toMatchObject({ kind: "local", call: "setLocale" })
    expect(stores.setLanguage).toHaveBeenCalledWith("en")
    expect(reportError).not.toHaveBeenCalled()
  })

  it("getTimeZone reads and setTimeZone writes the time-zone store", () => {
    const { run, stores, reportError } = setup()
    expect(run("getTimeZone")).toMatchObject({ kind: "local", result: "UTC" })
    expect(run("setTimeZone", { timeZone: "America/New_York" })).toMatchObject({
      kind: "local",
      call: "setTimeZone",
    })
    expect(stores.setTimeZone).toHaveBeenCalledWith("America/New_York")
    expect(run("getTimeZone")).toMatchObject({ result: "America/New_York" })
    expect(reportError).not.toHaveBeenCalled()
  })

  it("setTimeZone with an invalid zone reports FUNCTION_ERROR and leaves the store", () => {
    const { run, stores, reportError } = setup()
    run("setTimeZone", { timeZone: "Mars/Base" })
    run("setTimeZone", {})
    expect(stores.setTimeZone).not.toHaveBeenCalled()
    expect(stores.getTimeZone()).toBe("UTC")
    expect(reportError).toHaveBeenCalledTimes(2)
    expect(reportError.mock.calls[0]?.[0]?.functionName).toBe("setTimeZone")
  })

  it("navigate pushes the path; an invalid path reports FUNCTION_ERROR", () => {
    const { run, stores, reportError } = setup()
    expect(run("navigate", { path: "/orders/42" })).toMatchObject({ kind: "local" })
    expect(stores.navigate).toHaveBeenCalledWith("/orders/42")
    run("navigate", { path: "orders" })
    run("navigate")
    expect(stores.navigate).toHaveBeenCalledTimes(1)
    expect(reportError).toHaveBeenCalledTimes(2)
    expect(reportError.mock.calls[0]?.[0]?.functionName).toBe("navigate")
  })

  it("navigate takes a bound path, resolved in the template item's scope", () => {
    const { run, stores, surface, reportError } = setup()
    surface.data.set("/hits", [{ path: "/~screen/a" }, { path: "not-a-path" }])
    run("navigate", { path: { "@path": "path" } }, "/hits/0")
    expect(stores.navigate).toHaveBeenCalledWith("/~screen/a")
    run("navigate", { path: { "@path": "path" } }, "/hits/1")
    expect(stores.navigate).toHaveBeenCalledTimes(1)
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  it("navigate in an event context runs once and is left out of the message", () => {
    const { stores, surface, ctx } = setup()
    surface.data.set("/hits", [{ index: 3, path: "/orders/42" }])
    const outcome = executeAction(
      {
        event: {
          name: "pick",
          context: {
            index: { "@path": "index" },
            moved: { "@call": "navigate", args: { path: { "@path": "path" } } },
          },
        },
      },
      { surface, sourceComponentId: "b", scope: "/hits/0" },
      {},
      ctx
    )
    expect(stores.navigate).toHaveBeenCalledTimes(1)
    expect(stores.navigate).toHaveBeenCalledWith("/orders/42")
    expect(outcome).toMatchObject({
      kind: "event",
      message: { action: { name: "pick", context: { index: 3 } } },
    })
    expect(outcome.kind === "event" && Object.keys(outcome.message.action.context ?? {})).toEqual([
      "index",
    ])
  })

  it("invalid arguments report FUNCTION_ERROR and leave the stores alone", () => {
    const { run, stores, reportError } = setup()
    run("setTheme", { preference: "blue" })
    run("setTheme")
    run("setLocale", { locale: "cs-CZ" })
    expect(stores.setThemePreference).not.toHaveBeenCalled()
    expect(stores.setLanguage).not.toHaveBeenCalled()
    expect(reportError).toHaveBeenCalledTimes(3)
    const error = reportError.mock.calls[0]?.[0]
    expect(error).toBeInstanceOf(FunctionError)
    expect(error?.functionName).toBe("setTheme")
    expect(error?.code).toBe("FUNCTION_ERROR")
  })
})

describe("download", () => {
  it("passes the validated request to the store", () => {
    const { run, stores, reportError } = setup()
    expect(
      run("download", { filename: "a.csv", content: "x;y", mimeType: "text/csv" })
    ).toMatchObject({ kind: "local", call: "download", result: undefined })
    expect(stores.download).toHaveBeenCalledWith({
      filename: "a.csv",
      content: "x;y",
      mimeType: "text/csv",
    })
    run("download", { filename: "b.txt", content: "" })
    expect(stores.download).toHaveBeenLastCalledWith({ filename: "b.txt", content: "" })
    run("download", { filename: "c.pdf", url: "https://example.com/c.pdf", mimeType: "x/y" })
    expect(stores.download).toHaveBeenLastCalledWith({
      filename: "c.pdf",
      url: "https://example.com/c.pdf",
    })
    expect(reportError).not.toHaveBeenCalled()
  })

  it("rejects a missing filename, neither or both of content and url, and unsafe URLs", () => {
    const { run, stores, reportError } = setup()
    run("download", { filename: "", content: "x" })
    run("download", { content: "x" })
    run("download", { filename: "a" })
    run("download", { filename: "a", content: "x", url: "/a" })
    run("download", { filename: "a", url: "javascript:alert(1)" })
    run("download", { filename: "a", content: 1 })
    run("download", { filename: "a", content: "x", mimeType: 2 })
    expect(stores.download).not.toHaveBeenCalled()
    expect(reportError).toHaveBeenCalledTimes(7)
    const error = reportError.mock.calls[3]?.[0]
    expect(error).toBeInstanceOf(FunctionError)
    expect(error?.functionName).toBe("download")
    expect(error?.message).toMatch(/exactly one of "content" or "url"/)
    expect(reportError.mock.calls[4]?.[0]?.message).toMatch(/"url" must be/)
  })
})

describe("focus", () => {
  it("asks the store to focus the field's DOM id on the same surface", () => {
    const { run, stores, reportError } = setup()
    expect(run("focus", { componentId: "q" })).toMatchObject({ kind: "local", result: undefined })
    expect(stores.focusControl).toHaveBeenCalledWith([fieldDomIds("s", "q", "/").control])
    expect(reportError).not.toHaveBeenCalled()
  })

  it("inside a template tries the scoped field, then the root-level one", () => {
    const { run, stores } = setup()
    run("focus", { componentId: "q" }, "/items/0")
    expect(stores.focusControl).toHaveBeenCalledWith([
      fieldDomIds("s", "q", "/items/0").control,
      fieldDomIds("s", "q", "/").control,
    ])
  })

  it("an unknown id is no error; a missing componentId is", () => {
    const { run, stores, reportError } = setup()
    stores.focusControl.mockReturnValue(false)
    run("focus", { componentId: "missing" })
    expect(reportError).not.toHaveBeenCalled()
    run("focus", {})
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reportError.mock.calls[0]?.[0]?.functionName).toBe("focus")
  })
})

describe("APP_CLIENT_FUNCTION_STORES.focusControl", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })

  it("focuses and selects the first element found; false when none exists", () => {
    document.body.innerHTML = '<input id="b" value="hello" /><input id="c" />'
    const input = document.getElementById("b") as HTMLInputElement
    expect(APP_CLIENT_FUNCTION_STORES.focusControl(["a", "b", "c"])).toBe(true)
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(5)
    expect(APP_CLIENT_FUNCTION_STORES.focusControl(["nope"])).toBe(false)
    expect(document.activeElement).toBe(input)
  })
})

describe("registration", () => {
  it("createCatalogFunctionRegistry has the basic and the client functions", () => {
    const registry = createCatalogFunctionRegistry()
    expect(registry.names()).toEqual([
      ...BASIC_FUNCTIONS.map((fn) => fn.name),
      ...CLIENT_FUNCTION_NAMES,
    ])
    expect(registry.names()).toHaveLength(23)
    expect(createCatalogFunctionRegistry()).not.toBe(registry)
  })

  it("registerClientFunctions adds them once", () => {
    const registry = createBasicFunctionRegistry()
    expect(registerClientFunctions(registry)).toBe(registry)
    for (const name of CLIENT_FUNCTION_NAMES) expect(registry.get(name)).toBeDefined()
    expect(registry.get("setTheme")).toBe(CLIENT_FUNCTIONS[3])
    expect(() => registerClientFunctions(registry)).toThrow(/already registered/)
  })
})
