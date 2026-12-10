import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  componentSchema,
  DataBinding,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  StringEnum,
} from "../../schema/common"

export const ALIGNMENTS = ["start", "center", "end"] as const
export const VALIDATION_MODES = ["touched", "submit"] as const

/** One grid cell of a Form row (catalog.md C35 `FormItem`, §5.2). */
export const FormItem = Type.Object(
  {
    child: Type.Optional(
      ComponentId({
        description:
          "The ID of the component shown in this cell, usually an input (TextField, Select, CheckBox…) or a Button. Omit it to leave the cell empty (a spacer). An ID that is not defined shows a 'field not found' text in the cell.",
      })
    ),
    width: Type.Optional(
      Type.String({
        description:
          "The CSS grid track of this cell, copied verbatim into grid-template-columns, for example '1fr', '2fr', '200px', 'minmax(0,1fr)' or 'auto'. Default '1fr'. Cells whose child is hidden drop their track.",
      })
    ),
    align: Type.Optional(
      StringEnum(ALIGNMENTS, {
        description:
          "Horizontal alignment of the child inside the cell: the child shrinks to its own width and sits at the start, centre or end. Without align the child fills the cell width.",
      })
    ),
  },
  { additionalProperties: false }
)

/** One grid row of a Form (catalog.md C35 `FormRow`). */
export const FormRow = Type.Object(
  {
    items: Type.Array(FormItem, {
      description:
        "The cells of the row from left to right. The row is a CSS grid whose columns are the widths of its visible cells; a row whose cells are all hidden is not rendered.",
    }),
  },
  { additionalProperties: false }
)

/** One tab of a Form. */
export const FormTab = Type.Object(
  {
    title: DynamicString({
      description: "The tab title shown in the tab bar. Bind it to a path to make it dynamic.",
    }),
    rows: Type.Array(FormRow, {
      description: "The grid rows shown when this tab is active, top to bottom.",
    }),
    visible: Type.Optional(
      DynamicBoolean({
        default: true,
        description:
          "When false the tab is not shown. Tab indexes (activeTab) still count hidden tabs; a hidden active tab shows the first visible tab. Default true.",
      })
    ),
  },
  { additionalProperties: false }
)

/** One Button in the Form footer. */
export const FooterItem = Type.Object(
  {
    child: ComponentId({
      description:
        "The ID of a Button shown in the footer bar. Give it a formRole (submit, cancel, reset) to get Form behaviour.",
    }),
    position: Type.Optional(
      StringEnum(ALIGNMENTS, {
        default: "end",
        description: "The footer group the Button is placed in: start, center or end. Default end.",
      })
    ),
  },
  { additionalProperties: false }
)

/** Props of Form (catalog.md C35, §5). */
export const FormProps = Type.Object(
  {
    component: Type.Literal("Form"),
    rows: Type.Optional(
      Type.Array(FormRow, {
        description:
          "The grid rows of a form without tabs, top to bottom. Each row is a CSS grid; put inputs and Buttons in its items. Either rows or tabs is required.",
      })
    ),
    tabs: Type.Optional(
      Type.Array(FormTab, {
        minItems: 1,
        description:
          "Splits the form into tabs, each with its own rows. When tabs is set it wins over rows. All tab panels stay mounted, so fields in inactive tabs keep their values and are validated on submit.",
      })
    ),
    footer: Type.Optional(
      Type.Array(FooterItem, {
        default: [],
        description:
          "Buttons of the footer bar below the content, in start, center and end groups. The footer is hidden when the Form is readOnly or all its Buttons are hidden. Default [].",
      })
    ),
    dataPath: Type.Optional(
      Type.String({
        description:
          "Literal absolute JSON Pointer (for example '/form') of the form data. Buttons with a formRole add the value at this path, without fields marked excludeFromSubmit, to their action context as `data`.",
      })
    ),
    errors: Type.Optional(
      DataBinding({
        description:
          'Path to an object of server errors keyed by the absolute JSON Pointer of a field value, for example {"/form/email": "Already taken"}. Each message is shown under its field regardless of validationMode and hides once the user edits that field.',
      })
    ),
    dirty: Type.Optional(
      DataBinding({
        description:
          "Two-way output: path the Form writes true to on the first user change of any of its fields (every keystroke counts, before the field commits). Later changes write nothing while the value is true. Write false from the server after saving or cancelling and the next change writes true again; the Form never writes false. Bind a Save Button's visible or a leave confirmation to it, or set leaveGuard.",
      })
    ),
    touched: Type.Optional(
      DataBinding({
        description:
          "Two-way output: path the Form writes true to when any of its fields first loses focus. Write false from the server to reset it; the next blur writes true again. The Form never writes false.",
      })
    ),
    readOnly: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "When true every input inside the Form is read-only, the footer is hidden and Enter/Escape form behaviours are off. Default false.",
      })
    ),
    disabled: Type.Optional(
      DynamicBoolean({
        default: false,
        description: "When true every input inside the Form is disabled. Default false.",
      })
    ),
    activeTab: Type.Optional(
      DynamicNumber({
        default: 0,
        description:
          "Two-way: zero-based index of the active tab in the full tabs array (hidden tabs included). Bind it to a path to read or set the active tab; a user switch writes the new index there. Out-of-range values show the first tab. Default 0.",
      })
    ),
    tabChangeAction: Type.Optional(
      ActionRef({
        description:
          "Action fired after the user switches tabs. The action context gets `tab` (the new index) added.",
      })
    ),
    changeAction: Type.Optional(
      ActionRef({
        description:
          "Action fired after the user commits a change in any field of the Form (after the field's own changeAction). The action context gets `path` (the field's value pointer) and `value` added.",
      })
    ),
    dirtyAction: Type.Optional(
      ActionRef({
        description:
          "Action fired when the Form turns dirty: on the first user change after the Form was clean (every keystroke counts, before the field commits), or on the first change after the server wrote false to the bound dirty. Later changes fire nothing while the Form stays dirty; without dirty bound it fires once. A readOnly or disabled Form fires nothing. Use it to tell the agent that the Form has unsaved changes.",
      })
    ),
    submitOnEnter: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "When true, Enter in a single-line field triggers the first visible, enabled submit Button of the Form through validation. Default true.",
      })
    ),
    validationMode: Type.Optional(
      StringEnum(VALIDATION_MODES, {
        default: "touched",
        description:
          "When client check messages appear: 'touched' after the field loses focus or after a submit attempt, 'submit' only after a submit attempt. Server errors always show. Default 'touched'.",
      })
    ),
    stickyFooter: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the footer sticks to the bottom edge of the nearest scrolling container (the AppShell content, a Window), so Save stays visible on a Form taller than the screen. No effect with fill (the footer is pinned there already) or while the footer is hidden. Default false.",
      })
    ),
    highlightDirtyFooter: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the footer is highlighted (a primary top border, a tinted background and a shadow, data-dirty) while the Form is dirty, so unsaved changes and Save stand out; clean, it is the plain divider row. Dirty is the bound `dirty` when bound, else the first user change. Works with stickyFooter. Default false.",
      })
    ),
    footerDivider: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "When false the footer has no top divider and sits close under the content, so a small Form (one field and its button, a comment box) reads as one block. Default true.",
      })
    ),
    leaveGuard: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true and the Form is dirty and not readOnly, the browser asks before a reload, a tab close or a typed URL (beforeunload). With dirty bound the bound value decides, so the server clears the guard by writing false to it; without dirty bound the first edit arms it until the Form unmounts. Navigation inside the app is the server's to guard. Default false.",
      })
    ),
    fill: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the Form fills the height of its parent: the content scrolls and the footer stays pinned at the bottom. Default false.",
      })
    ),
    maxWidth: Type.Optional(
      Type.Union([Type.Number({ minimum: 0 }), Type.String({ minLength: 1 })], {
        description:
          "Caps the width of the Form: a number is pixels (640), a string is any CSS length copied verbatim into max-width ('40rem', '960px', '100%'). The Form still fills narrower parents and sits at the start of a wider one. Without it the Form is as wide as its parent.",
      })
    ),
  },
  {
    description:
      "A form container that lays out inputs and Buttons in grid rows, optionally split into tabs, with a footer of Buttons. It validates its fields on submit, shows server errors, and passes readOnly and disabled to every input inside it. Requires rows or tabs.",
    anyOf: [{ required: ["rows"] }, { required: ["tabs"] }],
  }
)

export type FormDef = Static<typeof FormProps>

export const schema = componentSchema(FormProps)
