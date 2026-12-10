import { act, cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { getLanguage, setLocale } from "../../runtime/locale"
import { TablePagination, type TablePaginationProps } from "./pagination"

const noop = (): void => {}

function props(over: Partial<TablePaginationProps>): TablePaginationProps {
  return {
    showSelected: false,
    selectedCount: 0,
    totalCount: 1000,
    page: 1,
    pageCount: 100,
    pageSize: 10,
    pageSizeOptions: [10, 20],
    showPageSize: false,
    canPrevious: false,
    canNext: true,
    onPageSize: noop,
    onFirst: noop,
    onPrevious: noop,
    onNext: noop,
    onLast: noop,
    ...over,
  }
}

function pageLabel(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="table-page-of"]')
  if (el === null) throw new Error("table-page-of not rendered")
  return el
}

/** jsdom does no layout: the single line is guaranteed by these classes. */
function expectSingleLine(el: HTMLElement): void {
  expect(el.classList.contains("whitespace-nowrap")).toBe(true)
  expect(el.classList.contains("shrink-0")).toBe(true)
  expect(el.classList.contains("min-w-[100px]")).toBe(true)
  expect(el.classList.contains("w-[100px]")).toBe(false)
  expect(el.classList.contains("justify-center")).toBe(true)
  expect(el.getAttribute("aria-live")).toBe("polite")
  expect(el.childElementCount).toBe(0)
}

describe("TablePagination page label", () => {
  const initial = getLanguage()
  afterEach(() => {
    cleanup()
    act(() => setLocale(initial))
  })

  it("keeps table.pageOf on one line (cs, 100 pages)", () => {
    act(() => setLocale("cs"))
    const { container } = render(
      <TablePagination {...props({ page: 12, pageCount: 100, canPrevious: true })} />
    )
    const el = pageLabel(container)
    expect(el.textContent).toBe("Stránka 12 z 100")
    expectSingleLine(el)
  })

  it("keeps table.pageOfMore on one line (en, capped count)", () => {
    act(() => setLocale("en"))
    const { container } = render(
      <TablePagination
        {...props({ countCapped: true, page: 1, pageCount: 1000, totalCount: 10000 })}
      />
    )
    const el = pageLabel(container)
    expect(el.textContent).toBe("Page 1 of 1000+")
    expectSingleLine(el)
  })

  it("keeps the label on one line beside the rows-per-page Select", () => {
    act(() => setLocale("cs"))
    const { container } = render(
      <TablePagination {...props({ showPageSize: true, page: 100, pageCount: 100 })} />
    )
    const el = pageLabel(container)
    expect(el.textContent).toBe("Stránka 100 z 100")
    expectSingleLine(el)
  })
})
