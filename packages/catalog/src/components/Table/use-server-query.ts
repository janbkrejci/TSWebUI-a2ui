/**
 * The server-mode query state of the Table (catalog.md C36 T8, architecture.md §8.2).
 *
 * The `query` binding is mirrored in local state (as `selection`): an external change always
 * wins and cancels a pending `queryAction`; the table's own write is recorded as seen, so it does
 * not count as external. Every change is written to `query` at once and `queryAction` follows
 * through one scheduler per table (page, size and sort at once, filters 500 ms, search 300 ms),
 * always with the latest query. An empty `query` on mount is filled with the defaults and fires
 * `queryAction` once. A fixed page size (a single `pageSizeOptions` value) replaces any other
 * `pageSize` of the query: a query with another size on mount is corrected, written and fires
 * `queryAction` once; a later external query with another size is read as the fixed size and not
 * written back. A page past `rowCount` is clamped to the last page. Inert when `enabled` is
 * false (client mode): no writes, no dispatch, no timers.
 */

import type { Action } from "@tswebui/protocol/types"
import type { WidgetApi } from "@tswebui/renderer/react"
import {
  clampQueryPage,
  createQueryScheduler,
  type QueryChangeKind,
  type QueryScheduler,
  queryDelay,
  queryKey,
  queryToJson,
  readQuery,
  withChange,
} from "@tswebui/schemas/components/Table/server-query"
import type { TableQuery } from "@tswebui/schemas/table-query/types"
import { useCallback, useEffect, useRef, useState } from "react"

export interface ServerQueryInput {
  /** Server mode; false keeps the hook inert. */
  readonly enabled: boolean
  readonly api: WidgetApi
  /** The resolved `query` prop. */
  readonly rawQuery: unknown
  readonly queryAction: Action | undefined
  /** The query used when `query` is empty (read on mount and while it stays empty). */
  readonly defaults: () => TableQuery
  /** Page size for a query without a valid one. */
  readonly fallbackPageSize: number
  /** A fixed page size (a single `pageSizeOptions` value): it replaces any other `pageSize` of the query. */
  readonly fixedPageSize?: number
  /** Total rows (`rowCount`), 0 when unknown. */
  readonly rowCount: number
  /** `rowCount` is a lower bound (`rowCountCapped`): a page past it is never clamped. */
  readonly rowCountCapped?: boolean
  readonly paginated: boolean
  readonly where: string
  readonly warn: (id: string, message: string) => void
}

export interface ServerQuery {
  /** The current query (the defaults while `query` is empty). */
  readonly query: TableQuery
  /** Writes `next` (page reset for filter and search) and schedules `queryAction`. */
  readonly change: (next: TableQuery, kind: QueryChangeKind) => void
}

export function useServerQuery(input: ServerQueryInput): ServerQuery {
  const { enabled, api, rawQuery, rowCount, paginated, where, warn } = input
  const fixedPageSize = input.fixedPageSize
  const read = readQuery(rawQuery, input.fallbackPageSize)
  const pageSizeFixed =
    fixedPageSize !== undefined && read.query !== null && read.query.pageSize !== fixedPageSize
  const external =
    fixedPageSize !== undefined && read.query !== null && pageSizeFixed
      ? { ...read, query: { ...read.query, pageSize: fixedPageSize } }
      : read
  const externalKey = queryKey(external.query)
  const [local, setLocal] = useState<TableQuery | null>(external.query)
  const [seen, setSeen] = useState(externalKey)
  if (externalKey !== seen) {
    setSeen(externalKey)
    setLocal(external.query)
  }
  const query = (externalKey !== seen ? external.query : local) ?? input.defaults()
  const key = queryKey(query)

  const latest = useRef(query)
  latest.current = query
  const apiRef = useRef(api)
  apiRef.current = api
  const actionRef = useRef(input.queryAction)
  actionRef.current = input.queryAction
  /** Key of the last own write: an external value equal to it is our echo. */
  const ownKey = useRef(externalKey)
  const alive = useRef(false)
  const mounted = useRef(false)

  const fire = (): void => {
    const action = actionRef.current
    if (!alive.current || action === undefined) return
    const current = apiRef.current
    void current.dispatch(action, {
      coalesceKey: `${current.surfaceId}/${current.componentId}/query`,
      context: { query: queryToJson(latest.current) },
    })
  }
  const fireRef = useRef(fire)
  fireRef.current = fire
  const schedulerRef = useRef<QueryScheduler | null>(null)
  schedulerRef.current ??= createQueryScheduler(() => fireRef.current())
  const scheduler = schedulerRef.current

  const write = useCallback(
    (next: TableQuery, kind: QueryChangeKind): void => {
      const k = queryKey(next)
      latest.current = next
      ownKey.current = k
      setLocal(next)
      const current = apiRef.current
      if (current.isBound("query")) setSeen(k)
      current.write("query", queryToJson(next))
      scheduler.schedule(queryDelay(kind))
    },
    [scheduler]
  )

  const change = useCallback(
    (next: TableQuery, kind: QueryChangeKind): void => {
      if (!enabled) return
      const q = withChange(next, kind)
      if (queryKey(q) === queryKey(latest.current)) return
      write(q, kind)
    },
    [enabled, write]
  )

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      scheduler.cancel()
    }
  }, [scheduler])

  // An external `query` change (not our echo) wins over a pending dispatch.
  useEffect(() => {
    if (externalKey !== ownKey.current) {
      ownKey.current = externalKey
      scheduler.cancel()
    }
  }, [externalKey, scheduler])

  // Mount: an empty query gets the defaults and exactly one `queryAction` (the ref guards
  // StrictMode's double effects).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per table when server mode starts; later prop changes must not fire again
  useEffect(() => {
    if (!enabled || mounted.current) return
    mounted.current = true
    if (external.query === null || pageSizeFixed) write(latest.current, "page")
  }, [enabled])

  // Clamp to the last page when `rowCount` shrank below the current page (§8.2 step 7); never
  // when it is only a lower bound (`rowCountCapped`).
  const capped = input.rowCountCapped === true
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the query key; `latest` holds the same query
  useEffect(() => {
    if (!enabled || !paginated || !mounted.current || capped) return
    const clamped = clampQueryPage(latest.current, rowCount)
    if (clamped !== latest.current) write(clamped, "page")
  }, [enabled, paginated, key, rowCount, capped, write])

  const missingAction = input.queryAction === undefined
  const unbound = !api.isBound("query")
  useEffect(() => {
    if (!enabled) return
    if (missingAction) {
      warn(`${where}:queryAction`, `[${where}] server mode without queryAction: nothing is loaded`)
    }
    if (unbound) {
      warn(
        `${where}:query`,
        `[${where}] server mode with an unbound query: the agent cannot read the query`
      )
    }
    if (external.invalid) {
      warn(`${where}:query.invalid`, `[${where}] query has invalid parts; they are ignored`)
    }
  }, [enabled, missingAction, unbound, external.invalid, where, warn])

  return { query, change }
}
