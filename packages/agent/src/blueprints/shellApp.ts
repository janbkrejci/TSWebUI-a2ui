/**
 * Blueprint `shellApp` (D41): the frame of an application. AppShell with a TopBar (title, theme,
 * locale, connection) and a Sidebar listing the pages, grouped by `section`. Every page has a
 * client path (D43): the session starts on `ctx.path`, a Sidebar item calls the client function
 * `navigate`, and the client's `navigate` action (also on back and forward) swaps the page. A page
 * shows its own components (`content`), hosts an agent below them (`agent`, for example a
 * `crudResource`), or both. The Toaster lives in the frame (AppShell `windows`), independent of
 * the page. `localeChanged` resends the frame and the page in the new language.
 */
import type { AgentMessage } from "@tswebui/protocol/agent"
import type {
  ActionPayload,
  ComponentDef,
  JsonObject,
  JsonValue,
  RendererError,
} from "@tswebui/protocol/types"
import { type HostedRun, hostedAction, hostedError, hostedFunction, startHosted } from "../host"
import { msg } from "../msg"
import { languageFromAcceptLanguage } from "../session"
import { TOASTER_ID, toasterDef } from "../toasts"
import type { Language, Scenario, ScenarioContext } from "../types"
import { blueprintStrings } from "./strings"
import { type Text, textOf } from "./text"

export interface ShellPage {
  /** Unique page id, also the Sidebar item id. */
  readonly id: string
  /** Client path (default "/" for the first page, else `/<id>`). */
  readonly path?: string
  /** Sidebar label. */
  readonly title: Text
  /** Sidebar icon (a catalog icon name). */
  readonly icon?: string
  /** Sidebar section; pages of one section are listed together, in order of first use. */
  readonly section?: Text
  /** The page's components; the first one is the page root. */
  readonly content?: (lang: Language) => ComponentDef[]
  /** An agent hosted on the page: its surfaces render below the content. */
  readonly agent?: Scenario
}

export interface ShellAppOptions {
  /** Agent name (default "shellApp"). */
  readonly name?: string
  /** Application title in the TopBar. */
  readonly title: Text
  /** TopBar logo icon (a catalog icon name). */
  readonly logo?: string
  /** Components at the right of the TopBar; the first one is their root. */
  readonly topBarEnd?: (lang: Language) => ComponentDef[]
  /** The pages; the first one is the home page and the fallback of an unknown path. */
  readonly pages: readonly ShellPage[]
  /** Text at the bottom of the Sidebar. */
  readonly footer?: Text
  /** Surface id of the frame (default "shell"). */
  readonly surfaceId?: string
}

export const SHELL_APP_ACTIONS = { navigate: "navigate", localeChanged: "localeChanged" } as const

/** The `content` of a page without its own components: renders nothing (see `content()`). */
const EMPTY_CONTENT: ComponentDef = {
  id: "content",
  component: "Column",
  children: [],
  visible: false,
}

const LOCALE_CALL = { "@call": "getLocale" } as const

const normalizePath = (path: string): string => {
  const trimmed = path.replace(/[?#].*$/, "").replace(/\/+$/, "")
  return trimmed === "" ? "/" : trimmed.startsWith("/") ? trimmed : `/${trimmed}`
}

/** Checks the options and resolves the page paths. */
function resolvePages(pages: readonly ShellPage[]): ReadonlyMap<string, string> {
  if (pages.length === 0) throw new Error("shellApp needs at least one page")
  const paths = new Map<string, string>()
  const seen = new Set<string>()
  pages.forEach((page, index) => {
    const path = normalizePath(page.path ?? (index === 0 ? "/" : `/${page.id}`))
    if (paths.has(page.id)) throw new Error(`shellApp: duplicate page id "${page.id}"`)
    if (seen.has(path)) throw new Error(`shellApp: duplicate page path "${path}"`)
    paths.set(page.id, path)
    seen.add(path)
  })
  return paths
}

/** Builds the agent of an application frame. */
export function shellApp(options: ShellAppOptions): Scenario {
  const surfaceId = options.surfaceId ?? "shell"
  const pages = options.pages
  const paths = resolvePages(pages)
  const home = pages[0] as ShellPage
  const runs = new Map<string, HostedRun>()

  const pathOf = (page: ShellPage): string => paths.get(page.id) ?? "/"
  const pageOfPath = (value: JsonValue | undefined): ShellPage => {
    if (typeof value !== "string") return home
    const path = normalizePath(value)
    return pages.find((page) => pathOf(page) === path) ?? home
  }
  const pageOfId = (value: JsonValue | undefined): ShellPage =>
    pages.find((page) => page.id === value) ?? home

  const navigateTo = (page: ShellPage): JsonValue => ({
    functionCall: { "@call": "navigate", args: { path: pathOf(page) } },
  })

  function frame(lang: Language): ComponentDef[] {
    const t = blueprintStrings(lang)
    const topBarEnd = options.topBarEnd?.(lang) ?? []
    return [
      {
        id: "root",
        component: "AppShell",
        content: "content",
        topBar: "topBar",
        sidebar: "sidebar",
        windows: [TOASTER_ID],
      },
      {
        id: "topBar",
        component: "TopBar",
        title: { "@path": "/app/title" },
        ...(options.logo === undefined ? {} : { logo: { icon: options.logo } }),
        ...(topBarEnd[0] === undefined ? {} : { end: [topBarEnd[0].id] }),
        homeAction: navigateTo(home),
        showSidebarTrigger: true,
        showThemeToggle: true,
        showLocaleToggle: true,
        showConnectionStatus: true,
        localeChangeAction: {
          event: {
            name: SHELL_APP_ACTIONS.localeChanged,
            context: { locale: LOCALE_CALL, page: { "@path": "/nav/active" } },
          },
        },
      },
      ...topBarEnd,
      {
        id: "sidebar",
        component: "Sidebar",
        items: { "@path": "/nav/sections" },
        activeItem: { "@path": "/nav/active" },
        collapsibleSections: true,
        ...(options.footer === undefined ? {} : { footer: "sidebarFooter" }),
      },
      ...(options.footer === undefined
        ? []
        : [
            {
              id: "sidebarFooter",
              component: "Text",
              text: textOf(options.footer, lang),
              variant: "caption",
            },
          ]),
      toasterDef(TOASTER_ID, t.toastsLabel),
    ]
  }

  /**
   * The `content` Column with the page root, plus the page's components. A page without its own
   * components (for example one that only hosts an agent) gets an empty hidden Column instead:
   * AppShell requires `content`, and the client keeps the previous page's def unless it is
   * overwritten. A hidden Column renders nothing, so the page area collapses and the hosted
   * surfaces start at the top of the content area.
   */
  function content(page: ShellPage, lang: Language): ComponentDef[] {
    const own = page.content?.(lang) ?? []
    const root = own[0]
    if (root === undefined) return [EMPTY_CONTENT]
    return [{ id: "content", component: "Column", gap: "lg", children: [root.id] }, ...own]
  }

  /** Sidebar items: a flat list when no page has a section, else titled sections. */
  function navSections(lang: Language): JsonValue {
    const item = (page: ShellPage): JsonValue => ({
      id: page.id,
      label: textOf(page.title, lang),
      ...(page.icon === undefined ? {} : { icon: page.icon }),
      action: navigateTo(page),
    })
    if (pages.every((page) => page.section === undefined)) return pages.map(item)
    const sections: { title: string; items: JsonValue[] }[] = []
    for (const page of pages) {
      const title = page.section === undefined ? "" : textOf(page.section, lang)
      let section = sections.find((entry) => entry.title === title)
      if (section === undefined) {
        section = { title, items: [] }
        sections.push(section)
      }
      section.items.push(item(page))
    }
    return sections
  }

  const model = (page: ShellPage, lang: Language): JsonObject => ({
    app: { title: textOf(options.title, lang) },
    nav: { sections: navSections(lang), active: page.id },
    toasts: [],
  })

  /** Stops the session's hosted run and starts the page's agent; returns their messages. */
  async function host(
    page: ShellPage,
    lang: Language,
    ctx: ScenarioContext
  ): Promise<AgentMessage[]> {
    const messages = runs.get(ctx.sessionId)?.stop() ?? []
    runs.delete(ctx.sessionId)
    if (page.agent === undefined) return messages
    const started = await startHosted(page.agent, ctx, lang)
    if (!ctx.signal.aborted) {
      const { sessionId } = ctx
      runs.set(sessionId, started.run)
      ctx.signal.addEventListener("abort", () => runs.delete(sessionId), { once: true })
    }
    return [...messages, ...started.messages]
  }

  const runOf = (ctx: ScenarioContext): HostedRun | undefined => {
    const run = runs.get(ctx.sessionId)
    if (run !== undefined) run.lang = ctx.locale
    return run
  }

  const languageOf = (action: ActionPayload, ctx: ScenarioContext): Language => {
    const locale = action.context.locale
    return typeof locale === "string" && locale !== ""
      ? languageFromAcceptLanguage(locale)
      : ctx.locale
  }

  async function onAction(action: ActionPayload, ctx: ScenarioContext): Promise<AgentMessage[]> {
    if (action.surfaceId !== surfaceId) return (await hostedAction(runOf(ctx), action)) ?? []
    const lang = languageOf(action, ctx)
    switch (action.name) {
      case SHELL_APP_ACTIONS.navigate: {
        const page = pageOfPath(action.context.path)
        return [
          msg.components(surfaceId, content(page, lang)),
          msg.data(surfaceId, "/nav/active", page.id),
          ...(await host(page, lang, ctx)),
        ]
      }
      case SHELL_APP_ACTIONS.localeChanged: {
        const page = pageOfId(action.context.page)
        return [
          msg.components(surfaceId, [...frame(lang), ...content(page, lang)]),
          msg.data(surfaceId, "/", model(page, lang)),
          ...(await host(page, lang, ctx)),
        ]
      }
      default:
        return []
    }
  }

  async function onError(
    error: RendererError,
    ctx: ScenarioContext
  ): Promise<AgentMessage[] | undefined> {
    return hostedError(runOf(ctx), error)
  }

  return {
    name: options.name ?? "shellApp",
    start: async (ctx) => {
      const page = pageOfPath(ctx.path)
      return [
        msg.surface(surfaceId, {
          components: [...frame(ctx.locale), ...content(page, ctx.locale)],
          dataModel: model(page, ctx.locale),
        }),
        ...(await host(page, ctx.locale, ctx)),
      ]
    },
    onAction,
    onError,
    onFunction: (call, ctx) => hostedFunction(runOf(ctx), call),
  }
}
