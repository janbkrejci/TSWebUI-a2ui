/**
 * Protocol inspector panel: a live transcript of the A2UI conversation read from the client's
 * traffic log (`core/log.ts`): server → client UI updates, client → server actions and error
 * messages, and local events (binding writes, local functionCalls). Rows expand to the raw JSON
 * payload. The "Errors" filter keeps rejected server messages and sent error messages. "Data" shows
 * the current data model of every surface instead. Ported from the Omnibus
 * `inspector/Inspector.tsx`; read-only.
 */
import { OVERLAY_Z_INDEX } from "@tswebui/catalog/runtime/overlayProvider"
import { type StringKey, useT } from "@tswebui/catalog/runtime/strings/index"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import type { LogDirection, LogEntry } from "@tswebui/renderer/core/log"
import type { Surface } from "@tswebui/renderer/core/surface"
import type { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

/** The part of the client the panel reads; without a `store` there is no data to show. */
export type InspectorLogSource = Pick<A2UIClient, "getLogs" | "subscribeLogs"> &
  Partial<Pick<A2UIClient, "store">>

export interface InspectorPanelProps {
  readonly log: InspectorLogSource
  readonly onClose: () => void
}

export type InspectorFilter = "all" | LogDirection | "errors"

const FILTERS: readonly InspectorFilter[] = ["all", "server", "client", "local", "errors"]

const FILTER_LABEL: Readonly<Record<InspectorFilter, StringKey>> = {
  all: "inspector.all",
  server: "inspector.server",
  client: "inspector.client",
  local: "inspector.local",
  errors: "inspector.errors",
}

/**
 * Decorative 24×24 stroke glyphs (lucide shapes). Inline because the catalog icon module is a
 * `.tsx` file outside the catalog's `./*` → `./src/*.ts` export map.
 */
const GLYPHS = {
  arrowDown: "M12 5v14M19 12l-7 7-7-7",
  arrowUp: "M12 19V5M5 12l7-7 7 7",
  refresh: "M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5",
  delete: "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  close: "M18 6 6 18M6 6l12 12",
  chevronDown: "m6 9 6 6 6-6",
  chevronRight: "m9 18 6-6-6-6",
} as const

type GlyphName = keyof typeof GLYPHS

function Glyph({ name, size }: { readonly name: GlyphName; readonly size: number }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={GLYPHS[name]} />
    </svg>
  )
}

const DIR_ICON: Readonly<Record<LogDirection, GlyphName>> = {
  server: "arrowDown",
  client: "arrowUp",
  local: "refresh",
}

const DIR_COLOR: Readonly<Record<LogDirection, string>> = {
  server: "text-info",
  client: "text-success",
  local: "text-muted-foreground",
}

const LEGEND: ReadonlyArray<{ readonly key: StringKey; readonly swatch: string }> = [
  { key: "inspector.legendServer", swatch: "bg-info" },
  { key: "inspector.legendClient", swatch: "bg-success" },
  { key: "inspector.legendLocal", swatch: "bg-muted-foreground" },
  { key: "inspector.legendErrors", swatch: "bg-destructive" },
]

/** Whether an entry passes a filter. */
export function matchesFilter(entry: LogEntry, filter: InspectorFilter): boolean {
  if (filter === "all") return true
  if (filter === "errors") return entry.error === true
  return entry.dir === filter
}

function formatTime(at: number): string {
  const d = new Date(at)
  const p2 = (n: number) => String(n).padStart(2, "0")
  const p3 = (n: number) => String(n).padStart(3, "0")
  return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${p3(d.getMilliseconds())}`
}

const ICON_BUTTON =
  "inline-flex size-6 items-center justify-center rounded hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function SurfaceData({ surface }: { readonly surface: Surface }): ReactNode {
  const subscribe = useCallback((cb: () => void) => surface.data.subscribe("/", cb), [surface])
  const data = useSyncExternalStore(subscribe, () => surface.data.get())
  return (
    <section data-surface={surface.id} aria-label={surface.id} className="border-b">
      <div className="px-3 py-1">{surface.id}</div>
      <pre className="bg-muted px-3 py-2 whitespace-pre-wrap break-all">
        {JSON.stringify(data, null, 2)}
      </pre>
    </section>
  )
}

/** The current data model of every surface; it follows every change. */
function DataView({ store }: { readonly store: SurfaceStore }): ReactNode {
  const subscribe = useCallback((cb: () => void) => store.subscribe(cb), [store])
  const surfaces = useSyncExternalStore(subscribe, () => store.list())
  return (
    <div className="min-h-0 flex-1 overflow-y-auto font-mono">
      {surfaces.map((surface) => (
        <SurfaceData key={surface.id} surface={surface} />
      ))}
    </div>
  )
}

const CHIP = "inline-flex items-center gap-1 rounded-full px-2 py-0.5"
const chipClass = (active: boolean): string =>
  `${CHIP} ${active ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"}`

export function InspectorPanel({ log, onClose }: InspectorPanelProps): ReactNode {
  const t = useT()
  // getLogs() returns a new array identity on every push, so the snapshot is stable.
  const subscribe = useCallback((cb: () => void) => log.subscribeLogs(cb), [log])
  const logs = useSyncExternalStore(subscribe, () => log.getLogs())

  const [filter, setFilter] = useState<InspectorFilter>("all")
  const [showData, setShowData] = useState(false)
  const dataStore = showData ? log.store : undefined
  // "Clear" hides entries below this seq mark; the client log is untouched.
  const [clearBeforeSeq, setClearBeforeSeq] = useState(0)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set<number>())

  // A new log source means a new session with a fresh log: reset the view state.
  const [owner, setOwner] = useState(log)
  if (owner !== log) {
    setOwner(log)
    setFilter("all")
    setClearBeforeSeq(0)
    setExpanded(new Set<number>())
  }

  const visible = logs.filter((e) => e.seq >= clearBeforeSeq)
  const counts: Record<InspectorFilter, number> = {
    all: 0,
    server: 0,
    client: 0,
    local: 0,
    errors: 0,
  }
  for (const e of visible) {
    for (const f of FILTERS) if (matchesFilter(e, f)) counts[f] += 1
  }
  const filtered = visible.filter((e) => matchesFilter(e, filter))

  const clear = () => {
    const last = logs[logs.length - 1]
    setClearBeforeSeq(last ? last.seq + 1 : 0)
    setExpanded(new Set<number>())
  }

  const toggleExpanded = (seq: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(seq)) next.delete(seq)
      else next.add(seq)
      return next
    })
  }

  // Autoscroll to the newest entry unless the user scrolled up to read.
  const listRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 40
  }

  // Runs after every render: new entries, filter changes and expanded rows keep the bottom in view.
  useEffect(() => {
    const el = listRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  })

  return (
    <aside
      data-testid="protocol-inspector"
      aria-label={t("inspector.title")}
      style={{ zIndex: OVERLAY_Z_INDEX.toast + 2 }}
      className="fixed inset-y-0 right-0 flex w-[min(28rem,100vw)] flex-col border-l bg-background text-foreground text-xs shadow-lg"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <span className="font-heading text-sm">{t("inspector.title")}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 tabular-nums">{visible.length}</span>
        <span className="flex-1" />
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={clear}
          aria-label={t("inspector.clear")}
          title={t("inspector.clear")}
        >
          <Glyph name="delete" size={14} />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={onClose}
          aria-label={t("inspector.close")}
          title={t("inspector.closeHint")}
        >
          <Glyph name="close" size={14} />
        </button>
      </div>

      <div
        role="group"
        aria-label={t("inspector.filterDirection")}
        className="flex flex-wrap gap-1 border-b px-3 py-2"
      >
        {FILTERS.map((f) => {
          const active = dataStore === undefined && filter === f
          return (
            <button
              key={f}
              type="button"
              data-filter={f}
              aria-pressed={active}
              onClick={() => {
                setFilter(f)
                setShowData(false)
              }}
              className={chipClass(active)}
            >
              {t(FILTER_LABEL[f])}
              <span className="tabular-nums opacity-70">{counts[f]}</span>
            </button>
          )
        })}
        {log.store === undefined ? null : (
          <button
            type="button"
            data-filter="data"
            aria-pressed={showData}
            onClick={() => setShowData(true)}
            className={chipClass(showData)}
          >
            {t("inspector.data")}
          </button>
        )}
      </div>

      {dataStore !== undefined ? <DataView store={dataStore} /> : null}
      <div
        role="log"
        hidden={dataStore !== undefined}
        ref={listRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto font-mono"
      >
        {filtered.length === 0 ? (
          <div className="p-3 text-muted-foreground">{t("inspector.empty")}</div>
        ) : (
          filtered.map((entry) => {
            const open = expanded.has(entry.seq)
            const isError = entry.error === true
            return (
              <div
                key={entry.seq}
                data-dir={entry.dir}
                data-error={isError ? "true" : undefined}
                className={`border-b ${isError ? "border-l-2 border-l-destructive" : ""}`}
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggleExpanded(entry.seq)}
                  className="flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-muted"
                >
                  <span className={`shrink-0 ${DIR_COLOR[entry.dir]}`} aria-hidden="true">
                    <Glyph name={DIR_ICON[entry.dir]} size={12} />
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatTime(entry.at)}
                  </span>
                  <span className={`shrink-0 ${isError ? "text-destructive" : ""}`}>
                    {entry.label}
                  </span>
                  {entry.detail ? (
                    <span className="min-w-0 truncate text-muted-foreground">{entry.detail}</span>
                  ) : null}
                  <span className="ml-auto shrink-0" aria-hidden="true">
                    <Glyph name={open ? "chevronDown" : "chevronRight"} size={12} />
                  </span>
                </button>
                {open ? (
                  <pre className="overflow-x-auto bg-muted px-3 py-2 whitespace-pre-wrap break-all">
                    {JSON.stringify(entry.payload, null, 2)}
                  </pre>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      <div className="flex flex-col gap-1 border-t px-3 py-2 text-muted-foreground">
        {LEGEND.map((row) => (
          <div key={row.key} className="flex items-center gap-2">
            <span className={`size-2 shrink-0 rounded-full ${row.swatch}`} aria-hidden="true" />
            {t(row.key)}
          </div>
        ))}
      </div>
    </aside>
  )
}
