import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  componentSchema,
  DynamicBoolean,
  DynamicString,
} from "../../schema/common"

export * from "./constants"

/** Props of Window (catalog.md C46). */
export const WindowProps = Type.Object(
  {
    component: Type.Literal("Window"),
    child: ComponentId({
      description:
        "ID of the component shown inside the window. To show several components, wrap them in a Column.",
    }),
    title: Type.Optional(
      DynamicString({
        default: "",
        description:
          "Text in the title bar. When empty, a visually hidden title (@accessibility.label or a localized 'Window') names the window for screen readers. Default empty.",
      })
    ),
    open: Type.Optional(
      DynamicBoolean({
        default: true,
        description:
          'Two-way: bind it to a path ({"@path": "/x"}) to show or hide the window by writing true or false; the close button (and Escape for a modal window) writes false, then fires closeAction. Default true.',
      })
    ),
    state: Type.Optional(
      DynamicString({
        default: "normal",
        description:
          'Two-way window state: "normal", "minimized" or "maximized". The title buttons and a title double-click write it when bound to a path. Default "normal".',
      })
    ),
    x: Type.Optional(
      Type.Number({
        default: 100,
        description:
          "Initial left edge in pixels. Default 100. When neither x nor y is given, each new window in the layer is offset by 24 px down and right (cascade).",
      })
    ),
    y: Type.Optional(
      Type.Number({
        default: 100,
        description:
          "Initial top edge in pixels. Default 100. When neither x nor y is given, each new window in the layer is offset by 24 px down and right (cascade).",
      })
    ),
    width: Type.Optional(
      Type.Number({ default: 400, description: "Initial width in pixels. Default 400." })
    ),
    height: Type.Optional(
      Type.Number({ default: 300, description: "Initial height in pixels. Default 300." })
    ),
    minWidth: Type.Optional(
      Type.Number({ default: 200, description: "Minimum width in pixels. Default 200." })
    ),
    minHeight: Type.Optional(
      Type.Number({ default: 100, description: "Minimum height in pixels. Default 100." })
    ),
    autoFit: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Fit the window height to its content when it opens. Default true.",
      })
    ),
    closable: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Show the close button in the title bar. Default true.",
      })
    ),
    modal: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Dims the window layer behind the window, traps focus inside it and closes it on Escape. Use it for dialogs the agent opens without a trigger. Default false.",
      })
    ),
    closeAction: Type.Optional(
      ActionRef({
        description:
          "Action fired when the user closes the window (close button, Escape on a modal window), after open=false is written. Adds nothing to the action context. Not fired when the agent closes it.",
      })
    ),
  },
  {
    description:
      "A floating window in the window layer with a title bar (minimize, maximize or restore, close), two-way open and state, and modal: true for agent-opened dialogs. Ctrl+F6 moves focus to the next window, Tab stays inside the window. One surface per window is the recommended pattern.",
  }
)

export type WindowDef = Static<typeof WindowProps>

export const schema = componentSchema(WindowProps)
