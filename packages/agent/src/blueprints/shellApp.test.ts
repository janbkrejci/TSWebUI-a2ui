import type { AgentMessage } from "@tswebui/protocol/agent"
import type { ActionPayload, ComponentDef, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { loadCatalogArtifacts } from "../http/catalog"
import type { Scenario } from "../types"
import { validateOutgoing as validateBatch } from "../validateOutgoing"
import { type ShellPage, shellApp } from "./shellApp"
import { testContext } from "./testContext"

const SLOW = { timeout: 30_000 }

const action = (name: string, context: Record<string, JsonValue>, surfaceId = "shell") =>
  ({
    name,
    surfaceId,
    sourceComponentId: "root",
    timestamp: "2026-10-31T00:00:00Z",
    context,
  }) satisfies ActionPayload

const hosted: Scenario = {
  name: "hosted",
  start: () =>
    [{ version: "1.0", createSurface: { surfaceId: "hosted", catalogId: "x" } }] as AgentMessage[],
  onAction: (payload) => [{ version: "1.0", deleteSurface: { surfaceId: `echo-${payload.name}` } }],
}

const pages: ShellPage[] = [
  {
    id: "home",
    title: { cs: "Domů", en: "Home" },
    icon: "home",
    section: "Menu",
    content: (lang) => [
      { id: "pageHome", component: "Text", text: lang === "cs" ? "Vítejte" : "Welcome" },
    ],
  },
  { id: "customers", title: "Zákazníci", icon: "list", section: "Menu", agent: hosted },
  { id: "help", path: "/napoveda/", title: "Nápověda", section: { cs: "Další", en: "More" } },
]

const components = (messages: readonly AgentMessage[]): ComponentDef[] =>
  messages.flatMap((message) =>
    "createSurface" in message
      ? (message.createSurface.components ?? [])
      : "updateComponents" in message
        ? message.updateComponents.components
        : []
  )
const surfaceOps = (messages: readonly AgentMessage[]): string[] =>
  messages.flatMap((message) =>
    "createSurface" in message
      ? [`+${message.createSurface.surfaceId}`]
      : "deleteSurface" in message
        ? [`-${message.deleteSurface.surfaceId}`]
        : []
  )

describe("shellApp", () => {
  it("starts on the client path with the frame, the page and its sections", async () => {
    const app = shellApp({ title: { cs: "Aplikace", en: "App" }, logo: "dashboard", pages })
    const start = await app.start(testContext("cs", "/napoveda"))
    // One message: the surface with its components and data model (VD8).
    expect(start).toHaveLength(1)
    expect(start[0]).toMatchObject({
      createSurface: {
        surfaceId: "shell",
        components: expect.arrayContaining([expect.objectContaining({ id: "root" })]),
        dataModel: {
          app: { title: "Aplikace" },
          nav: {
            active: "help",
            sections: [
              { title: "Menu", items: [{ id: "home" }, { id: "customers" }] },
              { title: "Další", items: [{ id: "help" }] },
            ],
          },
        },
      },
    })
    const content = components(start).find((component) => component.id === "content")
    expect(content).toMatchObject({ component: "Column", children: [], visible: false })
  })

  it("an agent-only page reserves no content area; the Toaster stays in the frame", async () => {
    const app = shellApp({ title: "App", pages })
    const ctx = testContext("en", "/customers")
    const start = await app.start(ctx)
    const defs = components(start)
    expect(defs.find((component) => component.id === "root")?.windows).toContain("toaster")
    expect(defs).toContainEqual(expect.objectContaining({ id: "toaster", component: "Toaster" }))
    expect(defs.filter((component) => component.id === "content")).toEqual([
      { id: "content", component: "Column", children: [], visible: false },
    ])
    expect(
      defs.some(
        (component) => Array.isArray(component.children) && component.children.includes("toaster")
      )
    ).toBe(false)
    expect(surfaceOps(start)).toEqual(["+shell", "+hosted"])

    const toHome = components(await app.onAction(action("navigate", { path: "/" }), ctx))
    const homeContent = toHome.find((component) => component.id === "content")
    expect(homeContent).toEqual({
      id: "content",
      component: "Column",
      gap: "lg",
      children: ["pageHome"],
    })
    expect(toHome.map((component) => component.id)).toContain("pageHome")

    const back = components(await app.onAction(action("navigate", { path: "/customers" }), ctx))
    expect(back).toEqual([{ id: "content", component: "Column", children: [], visible: false }])
  })

  it("a page with content still emits the content Column", async () => {
    const start = await shellApp({ title: "App", pages }).start(testContext("en", "/"))
    const defs = components(start)
    expect(defs.find((component) => component.id === "content")).toEqual({
      id: "content",
      component: "Column",
      gap: "lg",
      children: ["pageHome"],
    })
    expect(defs.find((component) => component.id === "root")?.windows).toEqual(["toaster"])
  })

  it("navigates by path, hosts the page agent and routes its actions", async () => {
    const app = shellApp({ title: "App", pages, footer: "v1" })
    const ctx = testContext("en")
    const start = await app.start(ctx)
    expect(components(start).map((component) => component.id)).toContain("sidebarFooter")
    expect(components(start).find((component) => component.id === "pageHome")?.text).toBe("Welcome")
    const toCustomers = await app.onAction(action("navigate", { path: "/customers" }), ctx)
    expect(surfaceOps(toCustomers)).toEqual(["+hosted"])
    expect(await app.onAction(action("ping", {}, "hosted"), ctx)).toEqual([
      { version: "1.0", deleteSurface: { surfaceId: "echo-ping" } },
    ])
    const toUnknown = await app.onAction(action("navigate", { path: "/nope" }), ctx)
    expect(surfaceOps(toUnknown)).toEqual(["-hosted"])
    expect(toUnknown).toContainEqual(
      expect.objectContaining({ updateDataModel: expect.objectContaining({ value: "home" }) })
    )
    expect(await app.onAction(action("ping", {}, "hosted"), ctx)).toEqual([])
    expect(await app.onAction(action("other", {}), ctx)).toEqual([])
  })

  it("shows topBarEnd in the TopBar, also after a language change", async () => {
    const app = shellApp({
      title: "App",
      pages,
      topBarEnd: (lang) => [
        { id: "tools", component: "Row", children: ["hello"] },
        { id: "hello", component: "Text", text: lang },
      ],
    })
    const ctx = testContext("cs")
    const start = await app.start(ctx)
    const change = await app.onAction(action("localeChanged", { locale: "en", page: "home" }), ctx)
    for (const [messages, lang] of [
      [start, "cs"],
      [change, "en"],
    ] as const) {
      const defs = components(messages)
      expect(defs.find(({ id }) => id === "topBar")?.end).toEqual(["tools"])
      expect(defs.find(({ id }) => id === "hello")?.text).toBe(lang)
    }
  })

  it("resends the frame and the page in the new language", async () => {
    const app = shellApp({ title: { cs: "Aplikace", en: "App" }, pages })
    const ctx = testContext("cs")
    await app.start(ctx)
    const reply = await app.onAction(
      action("localeChanged", { locale: "en-US", page: "customers" }),
      ctx
    )
    expect(reply).toContainEqual(
      expect.objectContaining({
        updateDataModel: expect.objectContaining({
          value: expect.objectContaining({ app: { title: "App" } }),
        }),
      })
    )
    expect(surfaceOps(reply)).toEqual(["+hosted"])
  })

  it("lists flat items when no page has a section", async () => {
    const app = shellApp({
      title: "App",
      pages: [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
      ],
    })
    const start = await app.start(testContext("cs", "/b"))
    expect(start).toContainEqual(
      expect.objectContaining({
        createSurface: expect.objectContaining({
          dataModel: expect.objectContaining({
            nav: expect.objectContaining({
              active: "b",
              sections: [
                expect.objectContaining({ id: "a", label: "A" }),
                expect.objectContaining({ id: "b" }),
              ],
            }),
          }),
        }),
      })
    )
  })

  it("rejects no pages and duplicate ids or paths", () => {
    expect(() => shellApp({ title: "App", pages: [] })).toThrow("at least one page")
    expect(() =>
      shellApp({
        title: "App",
        pages: [
          { id: "a", title: "A" },
          { id: "a", title: "B" },
        ],
      })
    ).toThrow("duplicate page id")
    expect(() =>
      shellApp({
        title: "App",
        pages: [
          { id: "a", title: "A" },
          { id: "b", path: "/", title: "B" },
        ],
      })
    ).toThrow("duplicate page path")
  })

  it("forgets the hosted run when the session ends", async () => {
    const app = shellApp({ title: "App", pages })
    const ctx = testContext("cs", "/customers")
    await app.start(ctx)
    ctx.abort.abort()
    expect(await app.onAction(action("ping", {}, "hosted"), ctx)).toEqual([])
    expect(
      await app.onError?.({ code: "X", message: "m", surfaceId: "hosted", path: "/" }, ctx)
    ).toBeUndefined()
  })

  it("ignores an error that names no surface (a 1.0 function call error)", async () => {
    const app = shellApp({ title: "App", pages })
    const ctx = testContext("cs", "/customers")
    await app.start(ctx)
    expect(
      await app.onError?.({ code: "FN_FAILED", message: "m", functionCallId: "c1" }, ctx)
    ).toBeUndefined()
  })

  it("emits valid 1.0 messages", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    // Every batch is A2UI 1.0 and passes the 1.0 validation.
    const validateOutgoing = (
      batch: readonly AgentMessage[],
      catalog: typeof validator,
      options: { force: boolean }
    ) => {
      expect(batch.map((message) => message.version)).toEqual(batch.map(() => "1.0"))
      validateBatch(batch, catalog, options)
    }
    const app = shellApp({
      title: "App",
      logo: "dashboard",
      pages: pages.slice(0, 1),
      footer: "v1",
    })
    const ctx = testContext("cs")
    validateOutgoing(await app.start(ctx), validator, { force: true })
    validateOutgoing(
      await app.onAction(action("localeChanged", { locale: "en", page: "home" }), ctx),
      validator,
      { force: true }
    )
    const agentOnly = shellApp({ title: "App", pages })
    const agentCtx = testContext("cs", "/customers")
    validateOutgoing(
      (await agentOnly.start(agentCtx)).filter(
        (message) => !("createSurface" in message && message.createSurface.surfaceId === "hosted")
      ),
      validator,
      { force: true }
    )
    validateOutgoing(
      await agentOnly.onAction(action("navigate", { path: "/" }), agentCtx),
      validator,
      { force: true }
    )
  })
})
