import { type Static, Type } from "typebox"
import {
  ComponentId,
  componentSchema,
  DynamicString,
  DynamicValue,
  StringEnum,
} from "../../schema/common"

/** One section of Accordion: a header title and the id of its content child. */
export const AccordionItem = Type.Object(
  {
    title: DynamicString({
      description:
        'Section header text shown on the trigger button. Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
    }),
    child: ComponentId({
      description:
        "The ID of the component shown when the section is open. To show several components, wrap them in a Column.",
    }),
  },
  { additionalProperties: false }
)

/** Props of Accordion (catalog.md C15). */
export const AccordionProps = Type.Object(
  {
    component: Type.Literal("Accordion"),
    items: Type.Array(AccordionItem, {
      minItems: 1,
      description:
        "The sections in display order, each with a title and the id of its content child. At least one section.",
    }),
    multiple: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true several sections can be open at once and `value` is an array of indices. Default false: one section at a time, and clicking the open section closes it.",
      })
    ),
    value: Type.Optional(
      DynamicValue({
        description:
          "Two-way: which sections are open, as zero-based indices into `items`. Single mode: a number (null or absent means all closed). Multiple mode: an array of numbers. Bind it to a path to read or set the open sections; a user toggle writes the new value there. Invalid or out-of-range indices are ignored. Default: none open.",
      })
    ),
    variant: Type.Optional(
      StringEnum(["default", "section", "compact"] as const, {
        default: "default",
        description:
          "The look of the headers: 'default' a list of bordered sections; 'section' headers in the type of a level-4 Text heading, so a collapsible form section titles like a plain one; 'compact' small dense headers without borders, for a folded detail inside a list item. Default 'default'.",
      })
    ),
  },
  {
    description:
      "Vertically stacked collapsible sections. Each header toggles its content; Enter and Space toggle, the arrow keys and Home/End move between headers.",
  }
)

export type AccordionDef = Static<typeof AccordionProps>

export const schema = componentSchema(AccordionProps)
