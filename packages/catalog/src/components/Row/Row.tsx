import type { WidgetProps } from "@tswebui/renderer/react"
import type { RowDef } from "@tswebui/schemas/components/Row/schema"
import type { ReactNode } from "react"
import { FlexContainer } from "./flex"

/** Row (C10): children side by side, full width. */
export function Row(props: WidgetProps<RowDef>): ReactNode {
  return <FlexContainer axis="row" {...props} />
}
