import { type Static, Type } from "typebox"
import {
  ActionRef,
  ChildList,
  ComponentId,
  componentSchema,
  DynamicNumber,
  DynamicString,
  DynamicStringList,
  fieldBaseProps,
  IconName,
  Options,
  Tone,
} from "../../schema/common"

/** Props of the internal infrastructure probe: exercises every shared schema helper. */
export const ProbeProps = Type.Object(
  {
    component: Type.Literal("_Probe"),
    label: DynamicString({ description: "Label text of the probe." }),
    value: Type.Optional(DynamicString({ description: "Two-way bound text value." })),
    ...fieldBaseProps,
    icon: Type.Optional(IconName({ description: "Icon shown next to the label." })),
    tone: Type.Optional(Tone({ description: "Semantic tone of the probe." })),
    options: Type.Optional(Options({ description: "Selectable options." })),
    child: Type.Optional(ComponentId({ description: "Id of a single child component." })),
    children: Type.Optional(ChildList({ description: "Child components, ids or a template." })),
    count: Type.Optional(DynamicNumber({ description: "A dynamic number." })),
    tags: Type.Optional(DynamicStringList({ description: "A dynamic list of strings." })),
    action: Type.Optional(ActionRef({ description: "Action fired by the probe." })),
  },
  { description: "Internal infrastructure probe; excluded from the production catalog." }
)

export type ProbeDef = Static<typeof ProbeProps>

export const schema = componentSchema(ProbeProps, { checkable: true })
