import type { WidgetProps } from "@tswebui/renderer/react"
import type { ProbeDef } from "@tswebui/schemas/components/_Probe/schema"
import type { ReactNode } from "react"

/** Minimal implementation: shows the resolved label and value. */
export function Probe({ props }: WidgetProps<ProbeDef>): ReactNode {
  return (
    <div data-testid="probe">
      {props.label ?? ""}
      {props.value ? `: ${props.value}` : ""}
    </div>
  )
}
