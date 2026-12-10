/**
 * What a Table hands the Toolbar in its `toolbar` slot: the Table renders the slot
 * inside this context, and a Toolbar anywhere in it reads it. Outside a Table the value is null.
 */
import { createContext, type ReactNode, useContext } from "react"

export interface TableToolbarValue {
  /** The table's search input (`showSearch`); the Toolbar shows it when it has no own search. */
  readonly search?: ReactNode
  /** The table's controls (column selector, filter row toggle, create button), after `end`. */
  readonly controls: ReactNode
  /** The selection bar while rows are selected for the bulk menu; it replaces the content. */
  readonly selection: ReactNode | null
}

export const TableToolbarContext = createContext<TableToolbarValue | null>(null)

/** The enclosing Table's toolbar parts, or null outside a Table's `toolbar` slot. */
export function useTableToolbar(): TableToolbarValue | null {
  return useContext(TableToolbarContext)
}
