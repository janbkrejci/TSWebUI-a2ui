import { type Static, Type } from "typebox"
import {
  ActionRef,
  Child,
  componentSchema,
  DynamicBoolean,
  DynamicString,
  StringEnum,
} from "../../schema/common"
import { MODAL_SIZES } from "./constants"

export * from "./constants"

/** Props of Modal (catalog.md C16). */
export const ModalProps = Type.Object(
  {
    component: Type.Literal("Modal"),
    trigger: Child({
      description:
        "Required (D23). ID of the component that opens the modal when clicked, usually a Button. The click still runs the trigger's own action. For dialogs the agent opens without a trigger use Window with modal: true.",
    }),
    content: Child({
      description:
        "ID of the component shown inside the modal. To show several components, wrap them in a Column.",
    }),
    open: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          'Ext. Two-way: bind it to a path ({"@path": "/x"}) to open or close the modal by writing true or false; a user close (X, Escape, backdrop) writes false. Default false.',
      })
    ),
    title: Type.Optional(
      DynamicString({
        description:
          "Ext. Dialog title shown at the top. When absent, a visually hidden title (@accessibility.label or a localized 'Dialog') names the dialog for screen readers.",
      })
    ),
    description: Type.Optional(
      DynamicString({ description: "Ext. Short description shown under the title." })
    ),
    size: Type.Optional(
      StringEnum(MODAL_SIZES, {
        default: "md",
        description:
          "Ext. Maximum width: sm 24rem, md 32rem, lg 48rem, xl 64rem, full 98vw. Below 640px the modal is a full-width bottom sheet. Default md.",
      })
    ),
    dismissible: Type.Optional(
      DynamicBoolean({
        default: true,
        description:
          "Ext. When false, Escape, a backdrop click and the close (X) button do not close the modal; only writing open=false does. Default true.",
      })
    ),
    closeAction: Type.Optional(
      ActionRef({
        description:
          "Ext. Action fired after the user closes the modal (X, Escape, backdrop), after open=false is written. Adds nothing to the action context. Not fired when the agent closes it.",
      })
    ),
  },
  {
    description:
      "A dialog opened by clicking its trigger component or by writing its bound open path. It traps focus, returns focus to the trigger on close, and closes on Escape, a backdrop click or the X button unless dismissible is false.",
  }
)

export type ModalDef = Static<typeof ModalProps>

export const schema = componentSchema(ModalProps)
