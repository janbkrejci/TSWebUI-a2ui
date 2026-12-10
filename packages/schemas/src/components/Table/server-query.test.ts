import { afterEach, describe, expect, it, vi } from "vitest"
import type { TableQuery } from "../../table-query/types"
import {
  clampQueryPage,
  createQueryScheduler,
  defaultQuery,
  filtersFrom,
  filtersOf,
  QUERY_FILTER_DELAY_MS,
  QUERY_SEARCH_DELAY_MS,
  queryDelay,
  queryKey,
  queryToJson,
  readQuery,
  serverPageCount,
  sortingOf,
  sortOf,
  withChange,
  withQueryView,
} from "./server-query"

const base: TableQuery = { page: 3, pageSize: 10, sort: [], filters: {}, search: "" }

afterEach(() => {
  vi.useRealTimers()
})

describe("server query helpers", () => {
  it("maps change kinds to delays", () => {
    expect(queryDelay("page")).toBe(0)
    expect(queryDelay("sort")).toBe(0)
    expect(queryDelay("filter")).toBe(QUERY_FILTER_DELAY_MS)
    expect(queryDelay("search")).toBe(QUERY_SEARCH_DELAY_MS)
    expect([QUERY_FILTER_DELAY_MS, QUERY_SEARCH_DELAY_MS]).toEqual([500, 300])
  })

  it("reads empty values as no query", () => {
    for (const raw of [undefined, null, {}]) {
      expect(readQuery(raw, 10)).toEqual({ query: null, invalid: false })
    }
    expect(readQuery("x", 10)).toEqual({ query: null, invalid: true })
    expect(readQuery([1], 10)).toEqual({ query: null, invalid: true })
  })

  it("normalises a query and flags invalid parts", () => {
    expect(readQuery({ page: 2 }, 20)).toEqual({
      query: { page: 2, pageSize: 20, sort: [], filters: {}, search: "" },
      invalid: false,
    })
    const read = readQuery(
      {
        page: 0,
        pageSize: 2.5,
        sort: [{ key: "a", dir: "desc" }, { key: "b", dir: "up" }, "c"],
        filters: { a: "x", b: "", c: 3 },
        search: 5,
      },
      10
    )
    expect(read.invalid).toBe(true)
    expect(read.query).toEqual({
      page: 1,
      pageSize: 10,
      sort: [{ key: "a", dir: "desc" }],
      filters: { a: "x" },
      search: "",
    })
    expect(readQuery({ page: 1, sort: "a" }, 10).invalid).toBe(true)
    expect(readQuery({ page: 1, filters: [] }, 10).invalid).toBe(true)
  })

  it("builds the default query", () => {
    expect(
      defaultQuery({ pageSize: 5, sort: [{ key: "a", dir: "asc" }], filters: { a: "x", b: "" } })
    ).toEqual({
      page: 1,
      pageSize: 5,
      sort: [{ key: "a", dir: "asc" }],
      filters: { a: "x" },
      search: "",
    })
  })

  it("resets the page only for filter, search and view changes", () => {
    expect(withChange(base, "page")).toBe(base)
    expect(withChange(base, "sort")).toBe(base)
    expect(withChange(base, "selection")).toBe(base)
    expect(withChange(base, "filter").page).toBe(1)
    expect(withChange(base, "search").page).toBe(1)
    expect(withChange(base, "view").page).toBe(1)
  })

  it("counts pages from rowCount", () => {
    expect(serverPageCount(0, 10)).toBe(1)
    expect(serverPageCount(25, 10)).toBe(3)
    expect(serverPageCount(30, 10)).toBe(3)
    expect(serverPageCount(Number.NaN, 10)).toBe(1)
    expect(serverPageCount(10, 0)).toBe(1)
  })

  it("clamps the page to the last one", () => {
    const far = { ...base, page: 5 }
    expect(clampQueryPage(far, 12)).toEqual({ ...far, page: 2 })
    expect(clampQueryPage(far, 0)).toBe(far)
    expect(clampQueryPage(far, 100)).toBe(far)
  })

  it("keys queries independent of the filter key order", () => {
    const a = { ...base, filters: { a: "1", b: "2" } }
    const b = { ...base, filters: { b: "2", a: "1" } }
    expect(queryKey(a)).toBe(queryKey(b))
    expect(queryKey(null)).toBe("")
    expect(queryToJson(a)).toEqual({
      page: 3,
      pageSize: 10,
      sort: [],
      filters: { a: "1", b: "2" },
      search: "",
    })
  })

  it("dispatches view and selection changes at once", () => {
    expect(queryDelay("view")).toBe(0)
    expect(queryDelay("selection")).toBe(0)
  })

  it("reads the selection view with its keys", () => {
    const plain = { page: 1, pageSize: 10, sort: [], filters: {}, search: "" }
    expect(readQuery({ page: 1, selectionView: "selected", selectedKeys: [1, "b"] }, 10)).toEqual({
      query: { ...plain, selectionView: "selected", selectedKeys: [1, "b"] },
      invalid: false,
    })
    expect(readQuery({ page: 1, selectionView: "unselected" }, 10)).toEqual({
      query: { ...plain, selectionView: "unselected", selectedKeys: [] },
      invalid: false,
    })
    // "all" drops the keys silently.
    expect(readQuery({ page: 1, selectionView: "all", selectedKeys: [1] }, 10)).toEqual({
      query: plain,
      invalid: false,
    })
    // An unknown view is dropped and flagged.
    expect(readQuery({ page: 1, selectionView: "some" }, 10)).toEqual({
      query: plain,
      invalid: true,
    })
    // Bad and duplicate keys are dropped and flagged, a non-array is none.
    expect(
      readQuery({ page: 1, selectionView: "selected", selectedKeys: [1, 1, null, "a"] }, 10)
    ).toEqual({
      query: { ...plain, selectionView: "selected", selectedKeys: [1, "a"] },
      invalid: true,
    })
    expect(readQuery({ page: 1, selectionView: "selected", selectedKeys: "a" }, 10)).toEqual({
      query: { ...plain, selectionView: "selected", selectedKeys: [] },
      invalid: true,
    })
  })

  it("writes the view and its keys only when the view is not all", () => {
    const keys = [3, "a"]
    const viewed = withQueryView(base, "selected", keys)
    expect(viewed).toEqual({ ...base, selectionView: "selected", selectedKeys: [3, "a"] })
    expect(viewed.selectedKeys).not.toBe(keys)
    expect(queryToJson(viewed)).toEqual({
      ...queryToJson(base),
      selectionView: "selected",
      selectedKeys: [3, "a"],
    })
    expect(queryKey(viewed)).not.toBe(queryKey(base))
    expect(queryKey(withQueryView(base, "unselected", keys))).not.toBe(queryKey(viewed))
    expect(queryKey(withQueryView(base, "selected", [3]))).not.toBe(queryKey(viewed))
    const back = withQueryView(viewed, "all", keys)
    expect(back).toEqual(base)
    expect("selectionView" in back).toBe(false)
    expect(queryToJson(back)).toEqual(queryToJson(base))
    expect(Object.keys(queryToJson({ ...base, selectionView: "all", selectedKeys: [1] }))).toEqual(
      Object.keys(queryToJson(base))
    )
  })

  it("converts sorting and filters to and from TanStack state", () => {
    const q: TableQuery = {
      ...base,
      sort: [
        { key: "a", dir: "asc" },
        { key: "b", dir: "desc" },
      ],
      filters: { a: "x" },
    }
    expect(sortingOf(q)).toEqual([
      { id: "a", desc: false },
      { id: "b", desc: true },
    ])
    expect(sortOf(sortingOf(q))).toEqual(q.sort)
    expect(filtersOf(q)).toEqual([{ id: "a", value: "x" }])
    expect(
      filtersFrom([
        { id: "a", value: "x" },
        { id: "b", value: "" },
        { id: "c", value: null },
      ])
    ).toEqual({ a: "x" })
  })
})

describe("query scheduler", () => {
  it("fires 0 ms at once and keeps only the latest timer", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const fire = vi.fn()
    const scheduler = createQueryScheduler(fire)
    scheduler.schedule(0)
    expect(fire).toHaveBeenCalledTimes(1)
    scheduler.schedule(500)
    vi.advanceTimersByTime(400)
    scheduler.schedule(500)
    vi.advanceTimersByTime(499)
    expect(fire).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(fire).toHaveBeenCalledTimes(2)
    scheduler.schedule(300)
    scheduler.schedule(0)
    expect(fire).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(1000)
    expect(fire).toHaveBeenCalledTimes(3)
    scheduler.schedule(300)
    scheduler.cancel()
    vi.advanceTimersByTime(1000)
    expect(fire).toHaveBeenCalledTimes(3)
  })
})
