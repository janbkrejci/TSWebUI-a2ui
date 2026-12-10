import { type Static, Type } from "typebox"
import {
  ActionRef,
  BUTTON_VARIANTS,
  Child,
  ConfirmationSchema,
  componentSchema,
  DynamicBoolean,
  DynamicString,
  ICON_NAMES,
  StringEnum,
} from "../../schema/common"
import { BUTTON_SIZES, FORM_ROLES } from "./constants"

// The variants and the confirmation dialog live in schema/common, so Table menu items share them;
// re-exported here under their old names.
export {
  BUTTON_VARIANTS,
  type ButtonVariant,
  CONFIRMATION_POSITIONS,
  type ConfirmationButtonDef,
  ConfirmationButtonSchema,
  type ConfirmationDef,
  type ConfirmationPosition,
  ConfirmationSchema,
} from "../../schema/common"
export * from "./constants"

export const BUTTON_MENU_TONES = ["default", "danger"] as const
export type ButtonMenuTone = (typeof BUTTON_MENU_TONES)[number]

/** One item of the Button "…" menu. */
export const ButtonMenuItemSchema = Type.Object(
  {
    label: DynamicString({ description: "Item text." }),
    icon: Type.Optional(
      StringEnum(ICON_NAMES, { description: "Optional catalog icon shown before the label." })
    ),
    action: ActionRef({
      description:
        "The action dispatched when the item is chosen. Its context is resolved at that moment.",
    }),
    tone: Type.Optional(
      StringEnum(BUTTON_MENU_TONES, {
        default: "default",
        description:
          "'danger' shows the item in the destructive colour (delete, archive); 'default' is plain. Default 'default'.",
      })
    ),
    confirmation: Type.Optional(ConfirmationSchema),
    disabled: Type.Optional(
      DynamicBoolean({
        description: "When true the item cannot be chosen. Default false.",
      })
    ),
    disabledReason: Type.Optional(
      DynamicString({
        description:
          "Shown under the label of a disabled item and linked through aria-describedby, so screen readers read why it is blocked.",
      })
    ),
  },
  {
    additionalProperties: false,
    description:
      "A Button menu item: label, optional icon, action, tone, optional confirmation dialog (the same as the Button's) and a disabled state with its reason.",
  }
)

export type ButtonMenuItemDef = Static<typeof ButtonMenuItemSchema>

/** Props of Button (catalog.md C18). */
export const ButtonProps = Type.Object(
  {
    component: Type.Literal("Button"),
    child: Child({
      description:
        "The ID of the child component. Use a 'Text' component for a labeled button, an 'Icon' for an icon-only button (with size 'icon'), or a Row of Icon + Text. Not rendered when 'menu' is set.",
    }),
    action: ActionRef({
      description:
        "The action dispatched when the button is clicked. Its context is resolved at click time. Inside a Form with a dataPath, the submit, cancel and reset roles add the Form data as `data` unless the context already has `data`. Ignored when 'menu' is set.",
    }),
    variant: Type.Optional(
      StringEnum(BUTTON_VARIANTS, {
        default: "default",
        description:
          "Visual style. 'default' is a neutral bordered button; 'primary' is the main call to action (theme primary colour); 'borderless' has no border or background; 'secondary' is a muted filled button; 'outline' is bordered; 'ghost' shows a background only on hover; 'destructive' is for dangerous actions such as delete; 'success', 'warning' and 'info' use the status colours; 'link' looks like a text link. Default 'default'.",
      })
    ),
    disabled: Type.Optional(
      DynamicBoolean({
        description:
          "When true the button cannot be clicked. Bind it to a path to enable the button from the data model. Default false.",
      })
    ),
    loading: Type.Optional(
      DynamicBoolean({
        description:
          "When true the button shows a spinner, is marked busy and cannot be clicked. Bind it to a path to show server-side work. Default false.",
      })
    ),
    size: Type.Optional(
      StringEnum(BUTTON_SIZES, {
        default: "md",
        description:
          "Button size: 'sm', 'md' or 'lg'; 'icon' is a square icon-only button, which then needs a 'tooltip' or '@accessibility.label'. Default 'md'.",
      })
    ),
    block: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the button takes the full width of its container. Inside a Form grid cell it defaults to true unless size is 'icon'. Default false.",
      })
    ),
    fieldAligned: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Ext. When true the button is framed like a form field: an empty label slot above it and an empty message slot below it, so in a Row next to fields it lines up with their controls. A Form grid cell frames its buttons already. Default false.",
      })
    ),
    tooltip: Type.Optional(
      DynamicString({
        description:
          "Text shown in a tooltip on hover and focus, also when the button is disabled. Set it for icon-only buttons. A failing check message replaces it.",
      })
    ),
    shortcut: Type.Optional(
      Type.String({
        description:
          "Ext. Keyboard shortcut that runs the button's action like a click, e.g. 'mod+k' ('mod' is Ctrl, or Cmd on macOS). Modifiers: mod, ctrl, meta, alt, shift, joined with '+' before the key. Ignored while the button is disabled, loading or hidden, or while a modal is open above it. Shown in the tooltip and in aria-keyshortcuts.",
      })
    ),
    disabledReason: Type.Optional(
      DynamicString({
        description:
          "Why the button is blocked. Shown while the button is disabled ('disabled' true or a failing check), in the tooltip on hover and on keyboard focus, and linked through aria-describedby so screen readers read it. A failing check message wins.",
      })
    ),
    menu: Type.Optional(
      Type.Array(ButtonMenuItemSchema, {
        minItems: 1,
        description:
          "Ext. Turns the button into a '…' menu trigger (icon moreHoriz, accessible name 'More actions' unless @accessibility.label is set; with 'menuLabel' a text and chevronDown trigger). 'child' is not rendered and 'action', 'confirmation', 'formRole' and 'shortcut' are ignored. Enter, Space, ArrowDown or a click opens the menu, the arrows move between items, Escape closes it. Choosing an item dispatches its action, after its confirmation dialog when it has one.",
      })
    ),
    menuLabel: Type.Optional(
      DynamicString({
        description:
          "Ext. With 'menu': the trigger shows this text and a chevronDown icon instead of the '…' icon (a labelled menu such as 'Print ▾'); its accessible name is this text unless @accessibility.label is set. Without 'menu' it has no effect.",
      })
    ),
    confirmation: Type.Optional(ConfirmationSchema),
    formRole: Type.Optional(
      StringEnum(FORM_ROLES, {
        default: "none",
        description:
          "Meaning of the button inside a Form: 'submit' validates the Form first and dispatches only when it is valid; 'cancel' and 'reset' clear the Form's validation state and dispatch; 'none' is a plain button. Outside a Form it has no effect. Default 'none'.",
      })
    ),
  },
  {
    description:
      "A clickable button that dispatches an action. Its label is a child component (Text, Icon, or a Row of Icon + Text). Any failing check disables it and shows the first message as its tooltip.",
  }
)

export type ButtonDef = Static<typeof ButtonProps>

export const schema = componentSchema(ButtonProps, { checkable: true })
