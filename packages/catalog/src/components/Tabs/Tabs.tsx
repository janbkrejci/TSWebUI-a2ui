import type { WidgetProps } from "@tswebui/renderer/react"
import type { TabsDef } from "@tswebui/schemas/components/Tabs/schema"
import {
  type DragEvent as ReactDragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { TabsContent, TabsList, TabsTrigger, Tabs as UiTabs } from "../../ui/tabs"
import { acceptsGroups, dragStore, normalizeGroups, tabDropContext } from "../Kanban/dndModel"

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** A valid tab index (non-negative integer), else undefined. */
function toIndex(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined
}

/** Reads the `accessibility.label` of ComponentCommon. */
function accessibilityLabel(props: unknown): string | undefined {
  const accessibility = (props as { accessibility?: unknown }).accessibility
  if (accessibility === null || typeof accessibility !== "object") return undefined
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : undefined
}

type TabItemView = {
  readonly title: string
  readonly child: unknown
  readonly icon: unknown
  readonly badge: string
  readonly visible: boolean
}

function toItem(raw: unknown): TabItemView {
  const item = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return {
    title: toDisplayString(item.title),
    child: item.child,
    icon: item.icon,
    badge: toDisplayString(item.badge),
    visible: item.visible !== false,
  }
}

/**
 * Horizontal scroll with a hidden scrollbar (TS `ts-form-layout.tsx` TabsList classes; the TS
 * `display-none` scrollbar utility is invalid and is replaced by `hidden`).
 */
const LIST_CLASS =
  "w-full max-w-full justify-start overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"

/** The tab title marked while an accepted drag is over it. */
const DROP_TARGET_CLASS = "bg-primary/10 outline-2 outline-dashed outline-primary -outline-offset-2"

const BADGE_CLASS =
  "bg-foreground/10 text-foreground inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-label tabular-nums"

/**
 * Tabs (C14): Radix tabs with a two-way active index, ext icon, badge and visible per tab.
 * With `dropGroups` and `dropAction` each tab title is also a drop target for items dragged from
 * a dnd Column of those groups (shared model `../Kanban/dndModel`): a drop dispatches
 * `dropAction` with `{item, from, fromIndex, tab}` and does not select the tab.
 */
export function Tabs({ props, api }: WidgetProps<TabsDef>): ReactNode {
  const tabsProp: unknown = props.tabs
  const tabs = Array.isArray(tabsProp) ? tabsProp.map(toItem) : []
  const bound = api.isBound("value")
  const literal = toIndex(props.value)

  // Unbound: local state seeded from the literal; a changed literal re-seeds it.
  const [local, setLocal] = useState<number>(literal ?? 0)
  const [seed, setSeed] = useState<number | undefined>(literal)
  if (!bound && seed !== literal) {
    setSeed(literal)
    setLocal(literal ?? 0)
  }

  // Radix reports one click twice (mousedown, then focus) before the re-render; the ref holds
  // the latest selection so the second report is ignored.
  const lastSelected = useRef<number | undefined>(undefined)

  // Drop target (ext): on only with non-empty dropGroups and a dropAction.
  const groups = normalizeGroups(props.dropGroups)
  const dropAction = props.dropAction
  const droppable = groups.length > 0 && dropAction !== undefined
  const [dropOver, setDropOver] = useState<number | null>(null)
  useEffect(() => {
    if (!droppable) return undefined
    return dragStore.subscribe(() => {
      if (dragStore.current() === null) setDropOver(null)
    })
  }, [droppable])

  const raw = bound ? literal : local
  // Out of range or not an integer: show index 0 without writing.
  let active = raw !== undefined && raw < tabs.length ? raw : 0
  const shown = tabs.flatMap((tab, i) => (tab.visible ? [i] : []))
  const first = shown[0]
  if (first === undefined) return null
  // Hidden active tab: show the first visible tab without writing (OB).
  if (!shown.includes(active)) active = first

  lastSelected.current = active
  const keepMounted = props.keepMounted === true

  const select = (next: string): void => {
    const i = Number(next)
    if (!Number.isInteger(i) || i === lastSelected.current) return
    lastSelected.current = i
    setLocal(i)
    // Write before dispatch, so a context bound to the same path sees the new index.
    if (bound) api.write("value", i)
    if (props.changeAction !== undefined) {
      void api.dispatch(props.changeAction, { context: { value: i } })
    }
  }

  const label = accessibilityLabel(props)

  // stopPropagation: the innermost target owns the gesture, so an enclosing dnd Column of the
  // same group does not also claim it (one gesture, one action).
  const dropHandlers = (i: number) => {
    const over = (e: ReactDragEvent<HTMLElement>) => {
      if (!acceptsGroups(dragStore.current(), groups)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move"
      setDropOver((cur) => (cur === i ? cur : i))
    }
    return {
      onDragEnter: over,
      onDragOver: over,
      onDragLeave: (e: ReactDragEvent<HTMLElement>) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setDropOver((cur) => (cur === i ? null : cur))
      },
      onDrop: (e: ReactDragEvent<HTMLElement>) => {
        const drag = dragStore.current()
        if (drag === null || dropAction === undefined || !acceptsGroups(drag, groups)) return
        e.preventDefault()
        e.stopPropagation()
        void api.dispatch(dropAction, { context: tabDropContext(drag, i) })
        setDropOver(null)
        dragStore.end()
      },
    }
  }

  return (
    <UiTabs value={String(active)} onValueChange={select} className="w-full min-w-0">
      <TabsList
        className={LIST_CLASS}
        {...(label === undefined ? {} : { "aria-label": label })}
        {...(droppable ? { "data-drop-groups": groups.join(" ") } : {})}
      >
        {shown.map((i) => {
          const tab = tabs[i] as TabItemView
          return (
            <TabsTrigger
              key={i}
              value={String(i)}
              className={cn("flex-none px-3", droppable && dropOver === i && DROP_TARGET_CLASS)}
              {...(droppable ? dropHandlers(i) : {})}
              {...(droppable && dropOver === i ? { "data-drop-target": "true" } : {})}
            >
              {tab.icon !== undefined ? renderIcon(tab.icon, { size: 16 }) : null}
              <span>{tab.title}</span>
              {tab.badge !== "" ? (
                <span data-slot="tabs-badge" className={BADGE_CLASS}>
                  {tab.badge}
                </span>
              ) : null}
            </TabsTrigger>
          )
        })}
      </TabsList>
      {shown.map((i) => {
        const tab = tabs[i] as TabItemView
        const isActive = i === active
        const child = tab.child
        // Inactive panes stay as empty TabsContent so every trigger's aria-controls has a target;
        // their children render only with keepMounted, and `hidden` (plus the CSS class) hides
        // them, since Radix drops its own `hidden` under forceMount.
        return (
          <TabsContent
            key={i}
            value={String(i)}
            forceMount={keepMounted ? true : undefined}
            hidden={!isActive}
            className="min-w-0 data-[state=inactive]:hidden"
          >
            {(isActive || keepMounted) && typeof child === "string" && child !== ""
              ? api.renderChild(child, { key: String(i) })
              : null}
          </TabsContent>
        )
      })}
    </UiTabs>
  )
}
