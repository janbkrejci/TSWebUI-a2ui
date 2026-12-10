import { type Static, Type } from "typebox"
import { ActionRef, componentSchema, DataBinding, DynamicString } from "../../schema/common"

/** Props of FilterChips (catalog.md C52). */
export const FilterChipsProps = Type.Object(
  {
    component: Type.Literal("FilterChips"),
    items: DataBinding({
      description:
        "Binding to the active filter conditions, an array of {value: string | number, label: string, tone?: neutral|info|success|warning|danger}. One removable chip per item; an empty or missing array renders nothing (no box, no gap).",
    }),
    removeAction: ActionRef({
      description:
        "Fired when a chip's remove button is clicked (or Backspace/Delete pressed on it). The context gets `value` (the chip's value) added.",
    }),
    clearAction: Type.Optional(
      ActionRef({
        description:
          "When set and at least two chips show, a trailing link-style button removes them all and fires this action. Adds nothing to the context.",
      })
    ),
    clearLabel: Type.Optional(
      DynamicString({
        description: "Text of the clear-all button. Defaults to the library text 'Clear all'.",
      })
    ),
  },
  {
    description:
      "Removable chips of the active filter conditions under a list toolbar. Each chip shows its label and a remove button; the chips wrap onto further lines.",
  }
)

export type FilterChipsDef = Static<typeof FilterChipsProps>

export const schema = componentSchema(FilterChipsProps)
