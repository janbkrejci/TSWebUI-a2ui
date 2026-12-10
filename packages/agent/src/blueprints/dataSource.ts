/**
 * `DataSource` (D41): where a blueprint reads and writes records. `memorySource` keeps the rows in
 * memory and answers queries with the Table engine (`applyTableQuery`, the same filters, search,
 * selection view, sort and paging as the client mode). `restSource` maps the operations to a JSON REST endpoint.
 * A rejected write throws `FieldErrors` (shown at the fields) or any other error (shown as a toast).
 */
import type { MaybePromise } from "@tswebui/protocol/agent"
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import { applyTableQuery } from "@tswebui/schemas/table-query/query"
import type { TableQuery, TableQueryColumn } from "@tswebui/schemas/table-query/types"

/** One record: a JSON object with its key under the source's key field. */
export type Row = JsonObject

/** One list request: the Table query, the column view and the BCP 47 locale. */
export interface ListRequest {
  readonly query: TableQuery
  readonly columns: readonly TableQueryColumn[]
  readonly locale: string
}

/** One page of rows and the number of rows after filters, search and the selection view. */
export interface ListResult {
  readonly rows: readonly Row[]
  readonly total: number
}

export interface DataSource {
  list(request: ListRequest): MaybePromise<ListResult>
  /** The record, or undefined when it does not exist. */
  get(id: string): MaybePromise<Row | undefined>
  create(values: Row): MaybePromise<Row>
  update(id: string, values: Row): MaybePromise<Row>
  remove(id: string): MaybePromise<void>
}

/** A write rejected per field: field key → message. */
export class FieldErrors extends Error {
  readonly errors: Readonly<Record<string, string>>

  constructor(errors: Readonly<Record<string, string>>) {
    super(Object.values(errors).join("; "))
    this.name = "FieldErrors"
    this.errors = errors
  }
}

/** A failed request of `restSource`. */
export class DataSourceError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "DataSourceError"
    this.status = status
  }
}

export interface MemorySourceOptions {
  /** Initial rows (copied). */
  readonly rows?: readonly Row[]
  /** Key field (default "id"). */
  readonly key?: string
  /** Key of a new record (default `crypto.randomUUID()`). */
  readonly newId?: () => string
  /** Checks a record before it is stored; throw `FieldErrors` to reject it. */
  readonly validate?: (values: Row, id: string | undefined) => void
}

const keyOf = (row: Row, key: string): string => {
  const value = row[key]
  return typeof value === "string" ? value : value === undefined ? "" : String(value)
}

/** Rows kept in memory (per source, shared by every session using it). */
export function memorySource(options: MemorySourceOptions = {}): DataSource {
  const key = options.key ?? "id"
  const newId = options.newId ?? (() => globalThis.crypto.randomUUID())
  const rows: Row[] = (options.rows ?? []).map((row) => structuredClone(row))
  const indexOf = (id: string): number => rows.findIndex((row) => keyOf(row, key) === id)
  return {
    list: ({ query, columns, locale }) => {
      const { rows: page, rowCount } = applyTableQuery(rows, columns, query, locale, {
        rowKey: key,
      })
      return { rows: page.map((row) => structuredClone(row)), total: rowCount }
    },
    get: (id) => {
      const row = rows[indexOf(id)]
      return row === undefined ? undefined : structuredClone(row)
    },
    create: (values) => {
      options.validate?.(values, undefined)
      const row: Row = { ...structuredClone(values), [key]: newId() }
      rows.push(row)
      return structuredClone(row)
    },
    update: (id, values) => {
      const index = indexOf(id)
      const current = rows[index]
      if (current === undefined) throw new DataSourceError(404, `No record ${id}`)
      options.validate?.(values, id)
      const row: Row = { ...current, ...structuredClone(values), [key]: current[key] ?? id }
      rows[index] = row
      return structuredClone(row)
    },
    remove: (id) => {
      const index = indexOf(id)
      if (index >= 0) rows.splice(index, 1)
    },
  }
}

export interface RestSourceOptions {
  /** Collection URL, for example `https://api.example.com/customers`. */
  readonly url: string
  /** Default `globalThis.fetch`. */
  readonly fetch?: typeof fetch
  /** Extra request headers (for example authorization). */
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * The list URL: `page`, `pageSize`, `sort=key:dir,…`, `search`, `filter.<key>=value`, and for a
 * selection view `view=selected|unselected` with one `selected=<key>` per selected
 * key (a large selection makes a long URL).
 */
export function listUrl(url: string, query: TableQuery): string {
  const target = new URL(url)
  target.searchParams.set("page", String(query.page))
  target.searchParams.set("pageSize", String(query.pageSize))
  if (query.sort.length > 0) {
    target.searchParams.set("sort", query.sort.map(({ key, dir }) => `${key}:${dir}`).join(","))
  }
  if (query.search !== "") target.searchParams.set("search", query.search)
  for (const [key, value] of Object.entries(query.filters)) {
    if (value !== "") target.searchParams.set(`filter.${key}`, value)
  }
  const view = query.selectionView
  if (view === "selected" || view === "unselected") {
    target.searchParams.set("view", view)
    for (const key of query.selectedKeys ?? []) target.searchParams.append("selected", String(key))
  }
  return target.href
}

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * A JSON REST endpoint: `GET url?…` (`listUrl`; the endpoint applies the selection view too)
 * answers `{rows, total}`, `GET url/:id` the record (404: none),
 * `POST url` and `PUT url/:id` the stored record, `DELETE url/:id` anything. A 422 answer
 * `{errors: {field: message}}` becomes `FieldErrors`; any other failure `DataSourceError`.
 */
export function restSource(options: RestSourceOptions): DataSource {
  const base = options.url.replace(/\/+$/, "")
  const itemUrl = (id: string): string => `${base}/${encodeURIComponent(id)}`
  async function request(url: string, init: RequestInit = {}): Promise<JsonValue | undefined> {
    const doFetch = options.fetch ?? globalThis.fetch
    const response = await doFetch(url, {
      ...init,
      headers: { accept: "application/json", ...options.headers, ...init.headers },
    })
    const text = await response.text()
    const body = text === "" ? undefined : (JSON.parse(text) as JsonValue)
    if (response.ok) return body
    if (response.status === 422 && isObject(body) && isObject(body.errors)) {
      const errors: Record<string, string> = {}
      for (const [field, message] of Object.entries(body.errors)) errors[field] = String(message)
      throw new FieldErrors(errors)
    }
    throw new DataSourceError(response.status, `${init.method ?? "GET"} ${url}: ${response.status}`)
  }
  const send = async (url: string, method: string, values: Row): Promise<Row> => {
    const body = await request(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    })
    if (!isObject(body)) throw new DataSourceError(502, `${method} ${url}: not a record`)
    return body
  }
  return {
    async list({ query }) {
      const body = await request(listUrl(base, query))
      if (!isObject(body) || !Array.isArray(body.rows) || typeof body.total !== "number") {
        throw new DataSourceError(502, `GET ${base}: expected {rows, total}`)
      }
      return { rows: body.rows.filter(isObject), total: body.total }
    },
    async get(id) {
      try {
        const body = await request(itemUrl(id))
        return isObject(body) ? body : undefined
      } catch (error) {
        if (error instanceof DataSourceError && error.status === 404) return undefined
        throw error
      }
    },
    create: (values) => send(base, "POST", values),
    update: (id, values) => send(itemUrl(id), "PUT", values),
    async remove(id) {
      await request(itemUrl(id), { method: "DELETE" })
    },
  }
}
