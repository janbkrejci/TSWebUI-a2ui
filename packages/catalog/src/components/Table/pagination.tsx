/**
 * Table pagination bar (catalog.md C36 T3), ported from TSWebUI `ts-table-pagination.tsx`
 * (origin/main): the rows-selected count, the rows-per-page Select, "Page n of m" (at least
 * "1 of 1", B39; the Table does not draw the bar at all while it has no rows) and first/previous/next/last buttons with sr-only labels.
 * `showPageSize: false` hides the rows-per-page label and Select (a fixed page size, G5).
 * `countCapped` (server mode, a total counted only up to a cap) shows "Page n of m+" and, where
 * the selection count is not shown, "10 000+ rows"; Last is disabled (the last page is unknown).
 * The page label stays on one line (`whitespace-nowrap`, at least 100px wide, growing with the
 * text, never shrunk by the row). Presentational only: plain props, no TanStack types.
 */

import { formatNumber } from "@tswebui/schemas/runtime/format"
import { type ReactNode, useId } from "react"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select"

export interface TablePaginationProps {
  /** Shows the rows-selected count (only meaningful with the checkbox column). */
  readonly showSelected: boolean
  readonly selectedCount: number
  readonly totalCount: number
  /** 1-based current page. */
  readonly page: number
  /** Number of pages, at least 1. */
  readonly pageCount: number
  readonly pageSize: number
  readonly pageSizeOptions: readonly number[]
  /** False hides the rows-per-page label and Select (a fixed page size). Default true. */
  readonly showPageSize?: boolean
  readonly canPrevious: boolean
  readonly canNext: boolean
  /** `totalCount` is a lower bound: more rows match than were counted. */
  readonly countCapped?: boolean
  readonly onPageSize: (size: number) => void
  readonly onFirst: () => void
  readonly onPrevious: () => void
  readonly onNext: () => void
  readonly onLast: () => void
}

const ICON_SIZE = 16

export function TablePagination(props: TablePaginationProps): ReactNode {
  const t = useT()
  const locale = useLocale()
  const labelId = useId()
  const capped = props.countCapped === true
  const left = renderIcon("chevronLeft", { size: ICON_SIZE })
  const right = renderIcon("chevronRight", { size: ICON_SIZE })
  return (
    <div data-slot="table-pagination" className="flex items-center justify-between px-2 py-4">
      <div className="flex-1 text-sm text-muted-foreground">
        {props.showSelected
          ? t("table.rowsSelected", {
              selected: props.selectedCount,
              total: capped ? `${formatNumber(props.totalCount, locale)}+` : props.totalCount,
            })
          : capped && (
              <span data-slot="table-row-count">
                {t("table.rowsMore", { count: formatNumber(props.totalCount, locale) })}
              </span>
            )}
      </div>
      <div className="flex items-center gap-6 lg:gap-8">
        {props.showPageSize !== false && (
          <div className="flex items-center gap-2">
            <p id={labelId} className="text-sm font-label">
              {t("table.rowsPerPage")}
            </p>
            <Select
              value={String(props.pageSize)}
              onValueChange={(value: string) => props.onPageSize(Number(value))}
            >
              <SelectTrigger aria-labelledby={labelId} className="h-control-sm w-[70px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent side="top">
                {props.pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div
          data-slot="table-page-of"
          className="flex min-w-[100px] shrink-0 items-center justify-center whitespace-nowrap text-sm font-label"
          aria-live="polite"
        >
          {capped
            ? t("table.pageOfMore", { page: props.page, total: props.pageCount })
            : t("table.pageOf", { page: props.page, total: props.pageCount })}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="hidden lg:flex"
            onClick={props.onFirst}
            disabled={!props.canPrevious}
          >
            <span className="sr-only">{t("table.first")}</span>
            <span className="flex">
              {left}
              <span className="-ml-2.5 flex">{left}</span>
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={props.onPrevious}
            disabled={!props.canPrevious}
          >
            <span className="sr-only">{t("table.previous")}</span>
            {left}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={props.onNext}
            disabled={!props.canNext}
          >
            <span className="sr-only">{t("table.next")}</span>
            {right}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="hidden lg:flex"
            onClick={props.onLast}
            disabled={!props.canNext || capped}
          >
            <span className="sr-only">{t("table.last")}</span>
            <span className="flex">
              {right}
              <span className="-ml-2.5 flex">{right}</span>
            </span>
          </Button>
        </div>
      </div>
    </div>
  )
}
