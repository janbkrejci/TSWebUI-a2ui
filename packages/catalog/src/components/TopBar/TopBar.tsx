import type { Action } from "@tswebui/protocol/types"
import type { ConnectionState } from "@tswebui/renderer/core/connection"
import {
  useConnectionState,
  useOptionalA2UIClient,
  usePublishPageTitle,
  type WidgetProps,
} from "@tswebui/renderer/react"
import { TOP_BAR_DEFAULTS } from "@tswebui/schemas/components/TopBar/constants"
import type { TopBarDef } from "@tswebui/schemas/components/TopBar/schema"
import { isTimeZone } from "@tswebui/schemas/runtime/zoned"
import { INITIALS_LIGHTNESS_THRESHOLD } from "@tswebui/schemas/skin/contrast"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { flushSync } from "react-dom"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import {
  getLanguage,
  isLanguage,
  LANGUAGES,
  type Language,
  setLocale,
  useLanguage,
} from "../../runtime/locale"
import { useSkin } from "../../runtime/skin"
import { type StringKey, useT } from "../../runtime/strings"
import {
  getThemePreference,
  setThemePreference,
  THEME_CYCLE,
  type ThemePreference,
  useThemePreference,
} from "../../runtime/theme"
import { getTimeZone, setTimeZone } from "../../runtime/timeZone"
import { Button } from "../../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu"
import { useAppShell } from "../AppShell/shellContext"
import { chartIndex, initialsOf } from "../Avatar/Avatar"
import { safeImageUrl } from "../Image/url"
import { FlagCZ, FlagGB } from "./flags"

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === "boolean" ? value : fallback

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

function normalizeHeight(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : TOP_BAR_DEFAULTS.height
}

const THEME_LABEL: Readonly<Record<ThemePreference, StringKey>> = {
  light: "theme.light",
  dark: "theme.dark",
  system: "theme.system",
}

const THEME_ICON: Readonly<Record<ThemePreference, string>> = {
  light: "lightMode",
  dark: "darkMode",
  system: "desktop",
}

const LANGUAGE_LABEL: Readonly<Record<Language, StringKey>> = {
  cs: "locale.cs",
  en: "locale.en",
}

const FLAG: Readonly<Record<Language, (props: { className?: string }) => ReactNode>> = {
  cs: FlagCZ,
  en: FlagGB,
}

/** Pill classes of a connection outage; token colours only (catalog.md X9). */
const PILL: Readonly<Record<"reconnecting" | "offline", string>> = {
  reconnecting: "border-warning/40 bg-warning/10 text-foreground",
  offline: "border-destructive/40 bg-destructive/10 text-foreground",
}

const DOT: Readonly<Record<"reconnecting" | "offline", string>> = {
  reconnecting: "bg-warning animate-pulse motion-reduce:animate-none",
  offline: "bg-destructive",
}

const CONNECTION_LABEL: Readonly<Record<ConnectionState, StringKey>> = {
  connecting: "connection.connecting",
  online: "connection.online",
  reconnecting: "connection.reconnecting",
  offline: "connection.offline",
}

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/**
 * Connection state indicator; only mounted under an `A2UIClientProvider` (architecture §3.10).
 * Quiet while all is well: connecting and online show nothing, the status element
 * keeps only a screen-reader text; reconnecting and offline show a labelled pill.
 */
function ConnectionIndicator(): ReactNode {
  const t = useT()
  const state = useConnectionState()
  if (state === "connecting" || state === "online") {
    return (
      <span data-slot="top-bar-connection" data-state={state} role="status" className="sr-only">
        {t(CONNECTION_LABEL[state])}
      </span>
    )
  }
  return (
    <span
      data-slot="top-bar-connection"
      data-state={state}
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-label whitespace-nowrap",
        PILL[state]
      )}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT[state])} />
      <span>{t(CONNECTION_LABEL[state])}</span>
    </span>
  )
}

/** The `md` breakpoint of the bar: below it the center may collapse and narrowHidden hides. */
const WIDE_QUERY = "(min-width: 768px)"

function subscribeWide(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {}
  const query = window.matchMedia(WIDE_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

const wideSnapshot = (): boolean =>
  typeof window === "undefined" || typeof window.matchMedia !== "function"
    ? true
    : window.matchMedia(WIDE_QUERY).matches

/** True on a window at least 768 px wide (Tailwind `md`); true where matchMedia is missing. */
function useWideWindow(): boolean {
  return useSyncExternalStore(subscribeWide, wideSnapshot, () => true)
}

interface AccountItem {
  readonly id: string
  readonly label: string
  readonly icon?: unknown
  readonly action: Action
}

interface CompanyOption {
  readonly value: string
  readonly label: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function accountItem(value: unknown): AccountItem | null {
  if (!isRecord(value) || typeof value.id !== "string" || !isRecord(value.action)) return null
  return {
    id: value.id,
    label: typeof value.label === "string" ? value.label : value.id,
    icon: value.icon,
    action: value.action as unknown as Action,
  }
}

function companyOptions(value: unknown): CompanyOption[] {
  if (!Array.isArray(value)) return []
  const out: CompanyOption[] = []
  for (const option of value) {
    if (!isRecord(option)) continue
    const raw = option.value
    if (typeof raw !== "string" && typeof raw !== "number") continue
    const label = typeof option.label === "string" ? option.label : String(raw)
    out.push({ value: String(raw), label })
  }
  return out
}

const GROUP_HEADING = "text-muted-foreground px-2 pt-2 pb-1 text-xs font-label"

interface AccountMenuProps {
  readonly account: Record<string, unknown>
  readonly wide: boolean
  readonly showLocale: boolean
  readonly showTheme: boolean
  readonly onLocale: (next: Language) => void
  readonly onTheme: () => void
  readonly onItem: (action: Action) => void
  readonly onCompany: (value: string) => void
}

/**
 * The account menu: an avatar trigger with initials (or a photo) and a menu with the
 * header, the items, the language and theme groups, the company group on a narrow window, a
 * separator and the sign-out item. Flat radio groups, no submenus: one click from the open menu.
 */
function AccountMenu({
  account,
  wide,
  showLocale,
  showTheme,
  onLocale,
  onTheme,
  onItem,
  onCompany,
}: AccountMenuProps): ReactNode {
  const t = useT()
  const language = useLanguage()
  const preference = useThemePreference()
  const [failedSrc, setFailedSrc] = useState<string>()
  // An item usually opens a window: the closing menu must not pull the focus back to the avatar.
  const chosenRef = useRef(false)
  const choose = (action: Action): void => {
    chosenRef.current = true
    onItem(action)
  }
  const name = nonEmpty(account.name) ?? nonEmpty(account.login) ?? ""
  const login = nonEmpty(account.login)
  const detail = nonEmpty(account.detail)
  const src = safeImageUrl(account.imageUrl)
  const items = Array.isArray(account.items)
    ? account.items.map(accountItem).filter((i): i is AccountItem => i !== null)
    : []
  const signOut = accountItem(account.signOut)
  const company = isRecord(account.company) ? account.company : undefined
  const options = company === undefined ? [] : companyOptions(company.options)
  const companyValue =
    company === undefined || company.value === null || company.value === undefined
      ? ""
      : String(company.value)
  const showCompany = !wide && company !== undefined && options.length > 0

  const initials = initialsOf(name)
  const idx = chartIndex(name)
  const avatar =
    src !== null && failedSrc !== src ? (
      <img
        src={src}
        alt=""
        className="size-8 rounded-full object-cover"
        onError={() => setFailedSrc(src)}
      />
    ) : initials === "" ? (
      <span className="bg-muted text-muted-foreground inline-flex size-8 items-center justify-center rounded-full">
        {renderIcon("person", { size: 16 })}
      </span>
    ) : (
      <span
        data-chart={idx}
        className="font-label inline-flex size-8 items-center justify-center rounded-full text-[13px] leading-none"
        style={{
          backgroundColor: `var(--chart-${idx})`,
          color: `oklch(from var(--chart-${idx}) clamp(0, (${INITIALS_LIGHTNESS_THRESHOLD} - l) * 1000, 1) 0 0)`,
        }}
      >
        {initials}
      </span>
    )

  const selectLocale = (value: string): void => {
    const next = LANGUAGES.find((l) => l === value)
    if (next === undefined || next === getLanguage()) return
    setLocale(next)
    onLocale(next)
  }
  const selectTheme = (value: string): void => {
    const next = THEME_CYCLE.find((p) => p === value)
    if (next === undefined || next === getThemePreference()) return
    setThemePreference(next)
    onTheme()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot="top-bar-account"
          aria-label={name === "" ? t("topBar.account") : `${t("topBar.account")}: ${name}`}
          className="focus-visible:ring-ring/50 shrink-0 rounded-full outline-none transition-opacity hover:opacity-85 focus-visible:ring-[3px]"
        >
          {avatar}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        data-slot="top-bar-account-menu"
        className="min-w-56"
        onCloseAutoFocus={(event) => {
          if (!chosenRef.current) return
          chosenRef.current = false
          event.preventDefault()
        }}
      >
        {name !== "" || login !== undefined || detail !== undefined ? (
          <DropdownMenuLabel data-slot="top-bar-account-header" className="flex flex-col gap-0.5">
            {name !== "" ? <span className="font-label">{name}</span> : null}
            {login !== undefined && login !== name ? (
              <span className="text-muted-foreground text-xs font-normal">{login}</span>
            ) : null}
            {detail !== undefined ? (
              <span className="text-muted-foreground text-xs font-normal">{detail}</span>
            ) : null}
          </DropdownMenuLabel>
        ) : null}
        {items.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            {items.map((item) => (
              <DropdownMenuItem
                key={item.id}
                data-item-id={item.id}
                onSelect={() => choose(item.action)}
              >
                {item.icon !== undefined ? renderIcon(item.icon, { size: 16 }) : null}
                {item.label}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        {showLocale ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup data-slot="top-bar-account-locale">
              <div className={GROUP_HEADING}>{t("topBar.language")}</div>
              <DropdownMenuRadioGroup value={language} onValueChange={selectLocale}>
                {LANGUAGES.map((l) => (
                  <DropdownMenuRadioItem key={l} value={l} lang={l}>
                    {t(LANGUAGE_LABEL[l])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        {showTheme ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup data-slot="top-bar-account-theme">
              <div className={GROUP_HEADING}>{t("topBar.theme")}</div>
              <DropdownMenuRadioGroup value={preference} onValueChange={selectTheme}>
                {THEME_CYCLE.map((p) => (
                  <DropdownMenuRadioItem key={p} value={p}>
                    {t(THEME_LABEL[p])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        {showCompany && company !== undefined ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup data-slot="top-bar-account-company">
              <div className={GROUP_HEADING}>{nonEmpty(company.label) ?? ""}</div>
              <DropdownMenuRadioGroup value={companyValue} onValueChange={onCompany}>
                {options.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        {signOut !== null ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-item-id={signOut.id} onSelect={() => choose(signOut.action)}>
              {renderIcon("logout", { size: 16 })}
              {signOut.label}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Theme dropdown (TS ModeToggle with localized labels, B49 fixed). */
function ThemeToggle({ onChange }: { readonly onChange: () => void }): ReactNode {
  const t = useT()
  const preference = useThemePreference()
  const select = (value: string): void => {
    const next = THEME_CYCLE.find((p) => p === value)
    if (next === undefined || next === getThemePreference()) return
    setThemePreference(next)
    onChange()
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("theme.toggle")}
          data-slot="top-bar-theme-toggle"
        >
          {renderIcon(THEME_ICON[preference], { size: 18 })}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={preference} onValueChange={select}>
          {THEME_CYCLE.map((p) => (
            <DropdownMenuRadioItem key={p} value={p}>
              {t(THEME_LABEL[p])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Language dropdown with flags (TS LocaleToggle). */
function LocaleToggle({ onChange }: { readonly onChange: (next: Language) => void }): ReactNode {
  const t = useT()
  const language = useLanguage()
  const Flag = FLAG[language]
  const select = (value: string): void => {
    const next = LANGUAGES.find((l) => l === value)
    if (next === undefined || next === getLanguage()) return
    setLocale(next)
    onChange(next)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`${t("locale.toggle")}: ${t(LANGUAGE_LABEL[language])}`}
          data-slot="top-bar-locale-toggle"
        >
          <Flag className="h-4 w-6 rounded-[2px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={language} onValueChange={select}>
          {LANGUAGES.map((l) => (
            <DropdownMenuRadioItem key={l} value={l} lang={l}>
              {t(LANGUAGE_LABEL[l])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * TopBar (C44): sticky header with the sidebar trigger, logo and title, the start, center and end
 * slots, the connection status and the built-in theme and locale toggles. Ported from TS
 * `ts-topbar`, `ts-logo`, `mode-toggle` and `locale-toggle`. Inside an AppShell it reads the
 * shell context (trigger) and reports its height. The toggles change the client stores and then
 * fire their change action, only on a real change. A bound `locale` lets the server set the
 * language too (MD5, D7 amendment): a server write is applied through the locale store without
 * localeChangeAction; a toggle change writes the binding and then fires the action. A bound
 * `timeZone` (TZ8) is applied the same way through the client time-zone store.
 *
 * `account` adds an avatar menu at the end; the language and theme choices move into
 * it. Its company choice writes `account.company.value` (a nested two-way binding: `api.write`
 * resolves the dot path like any prop) before `changeAction`, and shows only below 768 px, where
 * `narrowHidden` hides the bar's own picker. `centerCollapse` hides the center below 768 px
 * behind a search icon; the icon or an `a2ui-reveal` event from a center child (TextField
 * `shortcut`) opens the same center node as an overlay over the bar, so it is rendered once.
 */
export function TopBar({ props, api }: WidgetProps<TopBarDef>): ReactNode {
  const t = useT()
  const shell = useAppShell()
  const client = useOptionalA2UIClient()

  const height = normalizeHeight(props.height)
  const bordered = bool(props.bordered, TOP_BAR_DEFAULTS.bordered)
  const showTrigger = bool(props.showSidebarTrigger, TOP_BAR_DEFAULTS.showSidebarTrigger)
  const showTheme = bool(props.showThemeToggle, TOP_BAR_DEFAULTS.showThemeToggle)
  const showLocale = bool(props.showLocaleToggle, TOP_BAR_DEFAULTS.showLocaleToggle)
  const showConnection = bool(props.showConnectionStatus, TOP_BAR_DEFAULTS.showConnectionStatus)
  const centerCollapse = bool(props.centerCollapse, TOP_BAR_DEFAULTS.centerCollapse)
  const account = isRecord(props.account) ? (props.account as Record<string, unknown>) : undefined
  const wide = useWideWindow()
  const collapsed = centerCollapse && !wide
  const [searchOpen, setSearchOpen] = useState(false)
  const searchOpenNow = collapsed && searchOpen
  const centerRef = useRef<HTMLDivElement>(null)
  const searchToggleRef = useRef<HTMLButtonElement>(null)

  // A center child asks to be shown (its shortcut): open now, so it can take the focus next frame.
  useEffect(() => {
    const el = centerRef.current
    if (el === null || !collapsed) return
    const onReveal = (): void => {
      flushSync(() => setSearchOpen(true))
    }
    el.addEventListener("a2ui-reveal", onReveal)
    return () => el.removeEventListener("a2ui-reveal", onReveal)
  }, [collapsed])

  const openedRef = useRef(false)
  useEffect(() => {
    if (!searchOpenNow) {
      openedRef.current = false
      return
    }
    if (openedRef.current) return
    openedRef.current = true
    const el = centerRef.current
    if (el !== null && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>("input, textarea, button")?.focus()
    }
  }, [searchOpenNow])

  const closeSearch = (): void => {
    setSearchOpen(false)
    requestAnimationFrame(() => searchToggleRef.current?.focus())
  }
  const onCenterKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!searchOpenNow || event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    closeSearch()
  }

  const setTopBarHeight = shell?.setTopBarHeight
  useEffect(() => {
    setTopBarHeight?.(height)
  }, [setTopBarHeight, height])

  const title = nonEmpty(props.title)
  usePublishPageTitle(title)
  const logo = props.logo as { imageUrl?: unknown; icon?: unknown } | undefined
  // The skin's logo stands for the generic icon, also when the server sends no logo (KD2).
  const skinLogo = useSkin()?.logo
  const imageUrl = nonEmpty(logo?.imageUrl) ?? skinLogo
  const graphic =
    imageUrl !== undefined ? (
      <img src={imageUrl} alt="" className="size-8 shrink-0 object-contain" />
    ) : logo?.icon !== undefined ? (
      renderIcon(logo.icon, { size: 24, className: "shrink-0" })
    ) : null
  const homeAction = props.homeAction as Action | undefined

  const where = `${api.surfaceId}/${api.componentId}`
  const unnamedHome = homeAction !== undefined && title === undefined
  useEffect(() => {
    if (unnamedHome) {
      warnOnce(
        where,
        `[a2ui] TopBar #${where}: homeAction without a title gives the home button no accessible name (catalog.md C44)`
      )
    }
  }, [unnamedHome, where])

  const localeBound = api.isBound("locale")
  const boundLocale: unknown = localeBound ? props.locale : undefined
  useEffect(() => {
    if (!isLanguage(boundLocale)) {
      if (boundLocale !== undefined && boundLocale !== null && boundLocale !== "") {
        warnOnce(
          `${where}/locale`,
          `[a2ui] TopBar #${where}: locale ${JSON.stringify(boundLocale)} is not "cs" or "en", ignored (catalog.md C44)`
        )
      }
      return
    }
    // A server write applies the language and never dispatches localeChangeAction (no loop).
    if (boundLocale !== getLanguage()) setLocale(boundLocale)
  }, [boundLocale, where])

  // TZ8: a bound time zone is the server's; it is applied to the client store (not persisted).
  const boundTimeZone: unknown = api.isBound("timeZone") ? props.timeZone : undefined
  useEffect(() => {
    if (!isTimeZone(boundTimeZone)) {
      if (boundTimeZone !== undefined && boundTimeZone !== null && boundTimeZone !== "") {
        warnOnce(
          `${where}/timeZone`,
          `[a2ui] TopBar #${where}: timeZone ${JSON.stringify(boundTimeZone)} is not an IANA time zone, ignored`
        )
      }
      return
    }
    if (boundTimeZone !== getTimeZone()) setTimeZone(boundTimeZone)
  }, [boundTimeZone, where])

  let logoNode: ReactNode = null
  if (graphic !== null || title !== undefined) {
    const content = (
      <>
        {graphic}
        {title !== undefined ? <span className="truncate">{title}</span> : null}
      </>
    )
    const classes = "flex min-w-0 items-center gap-2 text-lg font-heading tracking-tight"
    logoNode =
      homeAction !== undefined ? (
        <button
          type="button"
          data-slot="top-bar-logo"
          className={cn(
            classes,
            "focus-visible:ring-ring/50 rounded-md outline-none transition-opacity hover:opacity-80 focus-visible:ring-[3px]"
          )}
          onClick={() => {
            void api.dispatch(homeAction)
          }}
        >
          {content}
        </button>
      ) : (
        <div data-slot="top-bar-logo" className={classes}>
          {content}
        </div>
      )
  }

  const trigger =
    showTrigger && shell?.hasSidebar === true ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="top-bar-sidebar-trigger"
        aria-label={t(shell.isOpen ? "sidebar.closeMenu" : "sidebar.openMenu")}
        aria-expanded={shell.isOpen}
        onClick={shell.toggle}
      >
        {renderIcon("menu", { size: 20 })}
      </Button>
    ) : null

  const themeChangeAction = props.themeChangeAction as Action | undefined
  const localeChangeAction = props.localeChangeAction as Action | undefined
  const hasCenter = Array.isArray(props.center) && props.center.length > 0
  const narrowHidden = new Set(
    Array.isArray(props.narrowHidden)
      ? (props.narrowHidden as unknown[]).filter((id): id is string => typeof id === "string")
      : []
  )
  /** A slot's children; a narrowHidden child is wrapped so it hides below 768 px. */
  const slot = (list: unknown): ReactNode[] => {
    if (narrowHidden.size === 0 || !Array.isArray(list)) {
      return api.renderChildren(list as Parameters<typeof api.renderChildren>[0])
    }
    return (list as unknown[]).map((id) => {
      if (typeof id !== "string") return null
      const child = api.renderChild(id, { key: id })
      return narrowHidden.has(id) ? (
        <div key={id} data-slot="top-bar-narrow-hidden" className="hidden md:contents">
          {child}
        </div>
      ) : (
        child
      )
    })
  }
  const onLocale = (next: Language): void => {
    // Written before the dispatch, so a context bound to the same path sees the new value.
    if (localeBound) api.write("locale", next)
    if (localeChangeAction !== undefined) void api.dispatch(localeChangeAction)
  }
  const onTheme = (): void => {
    if (themeChangeAction !== undefined) void api.dispatch(themeChangeAction)
  }
  const onCompany = (value: string): void => {
    const company = account?.company
    if (!isRecord(company)) return
    const current =
      company.value === null || company.value === undefined ? "" : String(company.value)
    if (value === current) return
    // Written before the dispatch, as a Select does, so the action's context reads the choice.
    if (api.isBound("account.company.value")) api.write("account.company.value", value)
    const changeAction = company.changeAction
    if (isRecord(changeAction)) {
      // The context adds `value`, as a field's changeAction does (X5).
      void api.dispatch(changeAction as unknown as Action, { context: { value } })
    }
  }

  return (
    <header
      data-slot="top-bar"
      className={cn(
        "bg-topbar text-topbar-foreground sticky top-0 z-50 flex w-full items-center justify-between gap-4 px-4",
        // The empty label and message slots of a field would push its control out of the middle.
        "[&_[data-field]>div:empty]:hidden",
        bordered && "border-divider border-b"
      )}
      style={{ height }}
    >
      <div data-slot="top-bar-start" className="flex min-w-0 shrink-0 items-center gap-2">
        {trigger}
        {logoNode}
        {slot(props.start)}
      </div>
      {hasCenter ? (
        <div
          ref={centerRef}
          data-slot={searchOpenNow ? "top-bar-search-overlay" : "top-bar-center"}
          className={cn(
            "flex min-w-0 flex-1 items-center justify-center",
            collapsed && !searchOpenNow && "hidden",
            searchOpenNow && "bg-topbar absolute inset-0 z-10 gap-2 px-4"
          )}
          onKeyDown={onCenterKeyDown}
        >
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center",
              // A collapsing center is a search: its children fill a wide column.
              centerCollapse && "max-w-xl [&>*]:min-w-0 [&>*]:flex-1"
            )}
          >
            {slot(props.center)}
          </div>
          {searchOpenNow ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-slot="top-bar-search-close"
              aria-label={t("topBar.closeSearch")}
              onClick={closeSearch}
            >
              {renderIcon("close", { size: 18 })}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div data-slot="top-bar-end" className="ml-auto flex shrink-0 items-center gap-2">
        {showConnection && client !== null ? <ConnectionIndicator /> : null}
        {collapsed && hasCenter ? (
          <Button
            ref={searchToggleRef}
            type="button"
            variant="ghost"
            size="icon"
            data-slot="top-bar-search-toggle"
            aria-label={t("topBar.openSearch")}
            aria-expanded={searchOpenNow}
            onClick={() => setSearchOpen(true)}
          >
            {renderIcon("search", { size: 20 })}
          </Button>
        ) : null}
        {slot(props.end)}
        {showLocale && account === undefined ? <LocaleToggle onChange={onLocale} /> : null}
        {showTheme && account === undefined ? <ThemeToggle onChange={onTheme} /> : null}
        {account !== undefined ? (
          <AccountMenu
            account={account}
            wide={wide}
            showLocale={showLocale}
            showTheme={showTheme}
            onLocale={onLocale}
            onTheme={onTheme}
            onItem={(action) => {
              void api.dispatch(action)
            }}
            onCompany={onCompany}
          />
        ) : null}
      </div>
    </header>
  )
}
