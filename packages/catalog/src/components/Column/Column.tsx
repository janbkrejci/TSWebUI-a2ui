import type { WidgetProps } from "@tswebui/renderer/react"
import type { ColumnDef } from "@tswebui/schemas/components/Column/schema"
import type { RowDef } from "@tswebui/schemas/components/Row/schema"
import type { ReactNode } from "react"
import { normalizeDnd } from "../Kanban/dndModel"
import { FlexContainer } from "../Row/flex"
import { DndColumn } from "./DndColumn"

/**
 * Column (C11): children stacked vertically; same props as Row. A valid `dnd` makes it a
 * drag-and-drop list (DndColumn); a malformed one (no group) leaves a plain Column.
 */
export function Column(props: WidgetProps<ColumnDef>): ReactNode {
  const dnd = normalizeDnd(props.props.dnd)
  if (dnd !== null) return <DndColumn {...props} dnd={dnd} />
  // Row and Column props differ only in the `component` literal, which FlexContainer never reads.
  return <FlexContainer axis="column" {...(props as unknown as WidgetProps<RowDef>)} />
}
