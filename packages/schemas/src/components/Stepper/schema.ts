import { type Static, Type } from "typebox"
import { componentSchema, DynamicNumber, DynamicString } from "../../schema/common"

/** One step of Stepper (catalog.md C41). */
export const StepItem = Type.Object(
  {
    title: DynamicString({
      description:
        'Step title shown under the step circle. A literal, a path binding ({"@path": "/x"}) or formatString.',
    }),
    description: Type.Optional(
      DynamicString({
        description: "Optional small muted text under the title; an empty string hides it.",
      })
    ),
  },
  { additionalProperties: false }
)

/** Props of Stepper (catalog.md C41). */
export const StepperProps = Type.Object(
  {
    component: Type.Literal("Stepper"),
    steps: Type.Array(StepItem, {
      description: "The steps in display order. An empty list renders nothing.",
    }),
    active: Type.Optional(
      DynamicNumber({
        default: 0,
        description:
          "Zero-based index of the current step. Steps before it are done (check icon), it is active, later ones are to do (numbered). A value ≥ the number of steps marks all steps done; a non-finite or missing value counts as 0. Bind it to a path to drive progress from data. Default 0.",
      })
    ),
  },
  {
    description:
      "A horizontal progress indicator of numbered steps with done, active and to-do states joined by connector lines. Read-only: the steps are not clickable.",
  }
)

export type StepperDef = Static<typeof StepperProps>

export const schema = componentSchema(StepperProps)
