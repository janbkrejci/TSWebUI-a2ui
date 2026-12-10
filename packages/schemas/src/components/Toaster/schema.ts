import { type Static, Type } from "typebox"
import { componentSchema, DataBinding, StringEnum } from "../../schema/common"
import { DEFAULT_TOAST_DURATION, DEFAULT_TOAST_POSITION, TOAST_POSITIONS } from "./constants"

export * from "./constants"

/** Props of Toaster (catalog.md C42). */
export const ToasterProps = Type.Object(
  {
    component: Type.Literal("Toaster"),
    items: DataBinding({
      description:
        "Required. Binding to an array of toasts [{id: string|number, text: string, title?: string, tone?: 'neutral'|'info'|'success'|'warning'|'danger'}] that the client reads and writes. Push an entry to show a toast. When its timer runs out or the user closes it, the client writes back the array without that id. Entries without a string or number id are ignored. When several entries share an id, only the first one is shown.",
    }),
    duration: Type.Optional(
      Type.Number({
        default: DEFAULT_TOAST_DURATION,
        description: "How long each toast stays, in ms, before it closes itself. Default 4000.",
      })
    ),
    position: Type.Optional(
      StringEnum(TOAST_POSITIONS, {
        default: DEFAULT_TOAST_POSITION,
        description: "Screen corner or edge where toasts stack. Default bottom-right.",
      })
    ),
  },
  {
    description:
      "Notification toasts driven by a bound data model array. Use at most one per surface; a second one renders nothing.",
  }
)

export type ToasterDef = Static<typeof ToasterProps>

export const schema = componentSchema(ToasterProps)
