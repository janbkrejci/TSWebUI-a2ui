import { describe, expect, it, vi } from "vitest"
import {
  DataSourceError,
  FieldErrors,
  listUrl,
  memorySource,
  type Row,
  restSource,
} from "./dataSource"

const query = { page: 1, pageSize: 2, sort: [], filters: {}, search: "" }
const columns = [{ key: "name" }, { key: "age", type: "number" as const }]
const rows: Row[] = [
  { id: "1", name: "Černá", age: 40 },
  { id: "2", name: "Adam", age: 30 },
  { id: "3", name: "Cibulka", age: 20 },
]

describe("memorySource", () => {
  it("lists with the Table engine: sort, search, page and total", async () => {
    const source = memorySource({ rows })
    const sorted = await source.list({
      query: { ...query, sort: [{ key: "name", dir: "asc" }] },
      columns,
      locale: "cs-CZ",
    })
    expect(sorted.rows.map((row) => row.name)).toEqual(["Adam", "Cibulka"])
    expect(sorted.total).toBe(3)
    const found = await source.list({ query: { ...query, search: "černá" }, columns, locale: "cs" })
    expect(found).toEqual({ rows: [rows[0]], total: 1 })
  })

  it("applies the selection view by the source's key field before paging", async () => {
    const coded: Row[] = [
      { code: "a", name: "Černá", age: 40 },
      { code: "b", name: "Adam", age: 30 },
      { code: "c", name: "Cibulka", age: 20 },
      { code: "d", name: "Dvořák", age: 10 },
    ]
    const source = memorySource({ rows: coded, key: "code" })
    const sort = [{ key: "name", dir: "asc" as const }]
    const selected = await source.list({
      query: { ...query, sort, selectionView: "selected", selectedKeys: ["a", "c", "d"] },
      columns,
      locale: "cs",
    })
    expect(selected.rows.map((row) => row.code)).toEqual(["c", "a"])
    expect(selected.total).toBe(3)
    const unselected = await source.list({
      query: { ...query, selectionView: "unselected", selectedKeys: ["a", "c", "d"] },
      columns,
      locale: "en",
    })
    expect(unselected).toEqual({ rows: [coded[1]], total: 1 })
  })

  it("creates, reads, updates and removes copies", async () => {
    const source = memorySource({ rows, newId: () => "9" })
    const created = await source.create({ name: "Nový", age: 1 })
    expect(created).toEqual({ id: "9", name: "Nový", age: 1 })
    created.name = "changed"
    expect(await source.get("9")).toEqual({ id: "9", name: "Nový", age: 1 })
    // The key never changes.
    expect(await source.update("9", { name: "Jiný", id: "x" })).toEqual({
      id: "9",
      name: "Jiný",
      age: 1,
    })
    await source.remove("9")
    expect(await source.get("9")).toBeUndefined()
    expect(rows).toHaveLength(3)
  })

  it("rejects an update of a missing record and runs validate", async () => {
    const validate = vi.fn((values: Row) => {
      if (values.name === "") throw new FieldErrors({ name: "Required" })
    })
    const source = memorySource({ rows, validate })
    await expect(async () => source.update("nope", {})).rejects.toBeInstanceOf(DataSourceError)
    await expect(async () => source.create({ name: "" })).rejects.toThrow("Required")
    expect(validate).toHaveBeenCalledWith({ name: "" }, undefined)
  })

  it("generates a uuid key by default", async () => {
    const created = await memorySource().create({ name: "A" })
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe("restSource", () => {
  const json = (status: number, body?: unknown): Response =>
    new Response(body === undefined ? null : JSON.stringify(body), { status })

  it("builds the list URL", () => {
    expect(
      listUrl("https://api.test/items", {
        page: 2,
        pageSize: 10,
        sort: [
          { key: "name", dir: "asc" },
          { key: "age", dir: "desc" },
        ],
        filters: { city: "Brno", empty: "" },
        search: "x y",
      })
    ).toBe(
      "https://api.test/items?page=2&pageSize=10&sort=name%3Aasc%2Cage%3Adesc&search=x+y&filter.city=Brno"
    )
  })

  it("adds the selection view and one selected parameter per key", () => {
    const base = { page: 1, pageSize: 10, sort: [], filters: {}, search: "" }
    expect(
      listUrl("https://api.test/items", {
        ...base,
        selectionView: "selected",
        selectedKeys: ["a,b", 7],
      })
    ).toBe("https://api.test/items?page=1&pageSize=10&view=selected&selected=a%2Cb&selected=7")
    expect(
      listUrl("https://api.test/items", { ...base, selectionView: "unselected", selectedKeys: [] })
    ).toBe("https://api.test/items?page=1&pageSize=10&view=unselected")
    expect(
      listUrl("https://api.test/items", { ...base, selectionView: "all", selectedKeys: [1] })
    ).toBe("https://api.test/items?page=1&pageSize=10")
  })

  it("maps the operations to requests", async () => {
    const calls: string[] = []
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      calls.push(`${method} ${String(url)} ${init?.body ?? ""}`.trim())
      if (method === "DELETE") return json(204)
      if (String(url).includes("?")) return json(200, { rows: [{ id: "1" }, 5], total: 7 })
      if (String(url).endsWith("/missing")) return json(404, { error: "no" })
      return json(200, { id: "1", name: "A" })
    }) as unknown as typeof globalThis.fetch
    const source = restSource({ url: "https://api.test/items/", fetch, headers: { x: "1" } })
    expect(await source.list({ query, columns, locale: "cs" })).toEqual({
      rows: [{ id: "1" }],
      total: 7,
    })
    expect(await source.get("a b")).toEqual({ id: "1", name: "A" })
    expect(await source.get("missing")).toBeUndefined()
    await source.create({ name: "A" })
    await source.update("1", { name: "B" })
    await source.remove("1")
    expect(calls).toEqual([
      "GET https://api.test/items?page=1&pageSize=2",
      "GET https://api.test/items/a%20b",
      "GET https://api.test/items/missing",
      'POST https://api.test/items {"name":"A"}',
      'PUT https://api.test/items/1 {"name":"B"}',
      "DELETE https://api.test/items/1",
    ])
    const init = vi.mocked(fetch).mock.calls[3]?.[1]
    expect(init?.headers).toEqual({
      accept: "application/json",
      x: "1",
      "content-type": "application/json",
    })
  })

  it("turns 422 into FieldErrors and other failures into DataSourceError", async () => {
    let answer = json(422, { errors: { name: "Taken" } })
    const fetch = (async () => answer) as unknown as typeof globalThis.fetch
    const source = restSource({ url: "https://api.test/items", fetch })
    const error = await Promise.resolve(source.create({})).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(FieldErrors)
    expect((error as FieldErrors).errors).toEqual({ name: "Taken" })
    answer = json(500)
    await expect(Promise.resolve(source.get("1"))).rejects.toMatchObject({ status: 500 })
    answer = json(200, { nope: true })
    await expect(Promise.resolve(source.list({ query, columns, locale: "cs" }))).rejects.toThrow(
      "expected {rows, total}"
    )
    answer = json(200, [1])
    await expect(Promise.resolve(source.update("1", {}))).rejects.toThrow("not a record")
  })
})
