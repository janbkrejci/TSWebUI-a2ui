/**
 * Shared TypeBox building blocks for catalog component schemas (architecture.md §4.2).
 *
 * Every component `schema.ts` imports only `typebox`, this module and its own `constants.ts`,
 * because the server loads schemas under `tsx` through `discover.node.ts`. What the client reads at
 * runtime lives in the `constants.ts` modules, which import no TypeBox. Keep this file free of React, Node APIs and
 * JSON imports; protocol types are imported type-only.
 */
import type * as P from "@tswebui/protocol/types"
import { type Static, type TSchema, type TSchemaOptions, type TUnsafe, Type } from "typebox"
import { BUTTON_VARIANTS, CONFIRMATION_POSITIONS, TONES, type ToneT } from "./constants"

export * from "./constants"

/** `$id` of the official `common_types.json`; the catalog build makes these refs relative. */
export const COMMON_TYPES_ID = "https://a2ui.org/specification/v1_0/common_types.json"

/** Names of the `common_types.json` `$defs` this module references. */
export type CommonTypeName =
  | "ComponentCommon"
  | "Checkable"
  | "DynamicString"
  | "DynamicNumber"
  | "DynamicBoolean"
  | "DynamicStringList"
  | "DynamicValue"
  | "DataBinding"
  | "ComponentId"
  | "Child"
  | "ChildList"
  | "Action"

/** Absolute `$ref` to a `common_types.json` definition. */
export const commonTypeRef = (name: CommonTypeName): string => `${COMMON_TYPES_ID}#/$defs/${name}`

/** Options accepted by the `$ref` factories; `description` is what the LLM reads. */
export type PropOptions = TSchemaOptions

const refType = <T>(name: CommonTypeName, options?: PropOptions): TUnsafe<T> =>
  Type.Unsafe<T>({ $ref: commonTypeRef(name), ...options })

// ---------------------------------------------------------------------------
// $ref factories onto common_types.json (siblings of $ref are valid in 2020-12)
// ---------------------------------------------------------------------------

export const DynamicString = (options?: PropOptions): TUnsafe<P.DynamicString> =>
  refType<P.DynamicString>("DynamicString", options)

export const DynamicNumber = (options?: PropOptions): TUnsafe<P.DynamicNumber> =>
  refType<P.DynamicNumber>("DynamicNumber", options)

export const DynamicBoolean = (options?: PropOptions): TUnsafe<P.DynamicBoolean> =>
  refType<P.DynamicBoolean>("DynamicBoolean", options)

export const DynamicStringList = (options?: PropOptions): TUnsafe<P.DynamicStringList> =>
  refType<P.DynamicStringList>("DynamicStringList", options)

export const DynamicValue = (options?: PropOptions): TUnsafe<P.DynamicValue> =>
  refType<P.DynamicValue>("DynamicValue", options)

export const DataBinding = (options?: PropOptions): TUnsafe<P.DataBinding> =>
  refType<P.DataBinding>("DataBinding", options)

export const ComponentId = (options?: PropOptions): TUnsafe<P.ComponentId> =>
  refType<P.ComponentId>("ComponentId", options)

/** `Child` (an alias of `ComponentId`): what the basic catalog uses for single-child props. */
export const Child = (options?: PropOptions): TUnsafe<P.ComponentId> =>
  refType<P.ComponentId>("Child", options)

export const ChildList = (options?: PropOptions): TUnsafe<P.ChildList> =>
  refType<P.ChildList>("ChildList", options)

/** An `Action` (`event` or `functionCall`), resolved at dispatch time. */
export const ActionRef = (options?: PropOptions): TUnsafe<P.Action> =>
  refType<P.Action>("Action", options)

/** `allOf` member shared by every component (`id`, `@accessibility`, `@metadata`). */
export const ComponentCommonRef: { readonly $ref: string } = {
  $ref: commonTypeRef("ComponentCommon"),
}

/** `allOf` member of components that accept `@checks`. */
export const Checkable: { readonly $ref: string } = { $ref: commonTypeRef("Checkable") }

/** Catalog-local `$ref` to `$defs/CatalogComponentCommon`. */
export const CATALOG_COMPONENT_COMMON_REF = "#/$defs/CatalogComponentCommon"

/** A string enum emitted as `{type: "string", enum: [...]}`, like the basic catalog. */
export const StringEnum = <const T extends readonly string[]>(
  values: T,
  options?: PropOptions
): TUnsafe<T[number]> => Type.Unsafe<T[number]>({ type: "string", enum: [...values], ...options })

// ---------------------------------------------------------------------------
// Icons (X8, S16, catalog.md C03)
// ---------------------------------------------------------------------------

/** The 59 icon names of the official basic catalog, in its order. */
export const BASIC_ICON_NAMES = [
  "accountCircle",
  "add",
  "arrowBack",
  "arrowForward",
  "attachFile",
  "calendarToday",
  "call",
  "camera",
  "check",
  "close",
  "delete",
  "download",
  "edit",
  "event",
  "error",
  "fastForward",
  "favorite",
  "favoriteOff",
  "folder",
  "help",
  "home",
  "info",
  "locationOn",
  "lock",
  "lockOpen",
  "mail",
  "menu",
  "moreVert",
  "moreHoriz",
  "notificationsOff",
  "notifications",
  "pause",
  "payment",
  "person",
  "phone",
  "photo",
  "play",
  "print",
  "refresh",
  "rewind",
  "search",
  "send",
  "settings",
  "share",
  "shoppingCart",
  "skipNext",
  "skipPrevious",
  "star",
  "starHalf",
  "starOff",
  "stop",
  "upload",
  "visibility",
  "visibilityOff",
  "volumeDown",
  "volumeMute",
  "volumeOff",
  "volumeUp",
  "warning",
] as const

/** TSWebUI extension icon names (catalog.md C03), in its order. */
export const EXTENSION_ICON_NAMES = [
  "chevronUp",
  "chevronDown",
  "chevronLeft",
  "chevronRight",
  "arrowUp",
  "arrowDown",
  "arrowUpward",
  "arrowDownward",
  "checkCircle",
  "cancel",
  "remove",
  "filter",
  "sort",
  "group",
  "schedule",
  "trendingUp",
  "trendingDown",
  "barChart",
  "pieChart",
  "openInNew",
  "logout",
  "label",
  "layers",
  "gridView",
  "list",
  "inbox",
  "chat",
  "bolt",
  "contentCopy",
  "lightMode",
  "darkMode",
  "desktop",
  "description",
  "save",
  "undo",
  "redo",
  "link",
  "map",
  "dashboard",
  "business",
  "cloudUpload",
  "clear",
  "dragIndicator",
  "expandMore",
  "expandLess",
] as const

/** Every icon name: basic first, then extensions. */
export const ICON_NAMES = [...BASIC_ICON_NAMES, ...EXTENSION_ICON_NAMES] as const

export type IconNameT = (typeof ICON_NAMES)[number]

/** An icon name for `icon` props (the Icon component widens it with `svgPath` and bindings). */
export const IconName = (options?: PropOptions): TUnsafe<IconNameT> =>
  StringEnum(ICON_NAMES, options)

// ---------------------------------------------------------------------------
// Tone (X9)
// ---------------------------------------------------------------------------

export const Tone = (options?: PropOptions): TUnsafe<ToneT> => StringEnum(TONES, options)

// ---------------------------------------------------------------------------
// Button variants and the confirmation dialog (catalog.md C18), shared by Button and Table menus
// ---------------------------------------------------------------------------

/** One button of the confirmation dialog footer (catalog.md C18 `ConfirmationButton`, TS `TsConfirmation.buttons[]`). */
export const ConfirmationButtonSchema = Type.Object(
  {
    label: DynamicString({ description: "Button text." }),
    variant: Type.Optional(
      StringEnum(BUTTON_VARIANTS, {
        default: "default",
        description:
          "Visual style, the same values and look as the Button 'variant'. Default 'default'.",
      })
    ),
    confirm: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true, clicking closes the dialog and dispatches the parent Button action with the context captured when the Button was clicked. Several confirm buttons all run the parent action. Default false.",
      })
    ),
    position: Type.Optional(
      StringEnum(CONFIRMATION_POSITIONS, {
        default: "right",
        description:
          "Footer group of the button: 'left', 'center' or 'right'. Buttons in a group keep the array order. Default 'right'.",
      })
    ),
    action: Type.Optional(
      ActionRef({
        description:
          "Only for buttons without confirm: dispatched on click with its context resolved at that click, then the dialog closes; the parent action is not dispatched. Without it the button only closes the dialog. Ignored when confirm is true.",
      })
    ),
  },
  {
    additionalProperties: false,
    description:
      "A confirmation dialog button: label, variant, confirm flag, footer position and an optional own action.",
  }
)

export type ConfirmationButtonDef = Static<typeof ConfirmationButtonSchema>

/** `confirmation` of a Button (catalog.md C18, port of TS `TsConfirmation`). */
/**
 * The confirmation dialog schema with its own `description` (Table menu items explain their own
 * dispatch); `ConfirmationSchema` is the Button's.
 */
export const Confirmation = (options?: PropOptions) =>
  Type.Object(
    {
      title: DynamicString({ description: "Dialog title." }),
      text: DynamicString({ description: "Dialog text under the title." }),
      buttons: Type.Optional(
        Type.Array(ConfirmationButtonSchema, {
          description:
            "Footer buttons. When missing or empty the dialog shows the default pair on the right: Cancel ('default', only closes) then Confirm ('primary', confirm: true).",
        })
      ),
    },
    {
      additionalProperties: false,
      description:
        "Asks for confirmation before the action is dispatched. The action context is captured when the Button is clicked and sent unchanged on confirm. With formRole 'submit' the dialog opens only after the Form validates. Escape closes the dialog without dispatching.",
      ...options,
    }
  )

/** `confirmation` of a Button (catalog.md C18, port of TS `TsConfirmation`). */
export const ConfirmationSchema = Confirmation()

export type ConfirmationDef = Static<typeof ConfirmationSchema>

// ---------------------------------------------------------------------------
// Option (catalog.md C25)
// ---------------------------------------------------------------------------

/** One choice of Select, MultiSelect, Combobox, RadioGroup and ButtonGroup. */
export const OptionSchema = Type.Object(
  {
    label: DynamicString({ description: "Text shown for the option." }),
    value: Type.Union([Type.String(), Type.Number(), Type.Boolean()], {
      description: "Value written to the bound path when the option is selected.",
    }),
    disabled: Type.Optional(
      Type.Boolean({ default: false, description: "When true the option cannot be selected." })
    ),
    description: Type.Optional(
      DynamicString({ description: "Secondary text shown under the option label." })
    ),
  },
  {
    additionalProperties: false,
    description: "A selectable option: label, value and optional disabled flag and description.",
  }
)

export type OptionT = Static<typeof OptionSchema>

/** `options`: `Option[]`, a `string[]` shorthand (label = value) or a DataBinding to either. */
export const Options = (options?: PropOptions) =>
  Type.Union([Type.Array(OptionSchema), Type.Array(Type.String()), DataBinding()], options)

// ---------------------------------------------------------------------------
// Field base props (FB, catalog.md §2.1)
// ---------------------------------------------------------------------------

export const ENTER_BEHAVIORS = ["submit", "next", "none"] as const

export type EnterBehaviorT = (typeof ENTER_BEHAVIORS)[number]

/**
 * Props shared by every input component. Spread into the component's `Type.Object`.
 * `label`, `value` and `@checks` are not included: label and value differ per component and
 * `@checks` comes from `componentSchema(..., { checkable: true })`.
 */
export const fieldBaseProps = {
  required: Type.Optional(
    Type.Boolean({
      default: false,
      description:
        "Marks the field as required: shows an asterisk, sets aria-required and adds an implicit check that the value is not empty. Literal only.",
    })
  ),
  disabled: Type.Optional(
    DynamicBoolean({
      default: false,
      description:
        "Disables the control. Inherited from an ancestor Form. Bind it to toggle at runtime.",
    })
  ),
  readOnly: Type.Optional(
    DynamicBoolean({
      default: false,
      description:
        "Shows the value without allowing edits, writes or actions; the control stays focusable. Inherited from an ancestor Form.",
    })
  ),
  placeholder: Type.Optional(
    DynamicString({ description: "Placeholder text shown while the control is empty." })
  ),
  hint: Type.Optional(
    DynamicString({ description: "Helper text shown under the control when no error is shown." })
  ),
  error: Type.Optional(
    DynamicString({
      description:
        "Server error for this field. Bind it to a path in the errors part of the data model.",
    })
  ),
  hideLabel: Type.Optional(
    Type.Boolean({
      default: false,
      description:
        "Hides the visible label but keeps its slot for row alignment; the label becomes the aria-label.",
    })
  ),
  autofocus: Type.Optional(
    Type.Boolean({
      default: false,
      description: "Focuses the control on mount and when its Form tab becomes active.",
    })
  ),
  changeAction: Type.Optional(
    ActionRef({
      description:
        "Action fired after a committed user change. The context gets the new `value` added.",
    })
  ),
  enterBehavior: Type.Optional(
    StringEnum(ENTER_BEHAVIORS, {
      description:
        "What Enter does: submit the enclosing Form, move focus to the next field, or nothing. Defaults to submit inside a Form and none outside.",
    })
  ),
  enterAction: Type.Optional(
    ActionRef({
      description:
        "Action fired on Enter instead of enterBehavior. The context gets the current `value` added.",
    })
  ),
  escapeAction: Type.Optional(
    ActionRef({
      description:
        "Action fired on Escape after open popups are closed. The context gets the current `value` added. Escape never clears the field.",
    })
  ),
  excludeFromSubmit: Type.Optional(
    Type.Boolean({
      default: false,
      description: "When true, the Form leaves this field's path out of its submitted data.",
    })
  ),
}

// ---------------------------------------------------------------------------
// CatalogComponentCommon and componentSchema
// ---------------------------------------------------------------------------

/** Catalog `$defs.CatalogComponentCommon`: basic `weight` plus TSWebUI `visible`. */
export const CatalogComponentCommon = {
  type: "object",
  properties: {
    weight: {
      type: "number",
      description:
        "The relative weight of this component within a Row or Column. This is similar to the CSS 'flex-grow' property. Note: this may ONLY be set when the component is a direct descendant of a Row or Column.",
    },
    visible: DynamicBoolean({
      default: true,
      description:
        "When false the component renders nothing: no box and no gap, and its cell is removed from Form and Sidebar layouts. Bind it to show or hide the component at runtime.",
    }),
  },
} as const

export type ComponentSchemaOptions = {
  /** Adds the `Checkable` member, so the component accepts `@checks`. */
  readonly checkable?: boolean
  /** Top-level description; defaults to the description of `props`. */
  readonly description?: string
  /** The only component types it may stand under; `Surface` is the parent of a surface's `root`. */
  readonly allowedParents?: readonly string[]
  /** The only component types it may contain, in all its child props. */
  readonly allowedChildren?: readonly string[]
}

/** JSON shape produced by {@link componentSchema}. */
export type ComponentSchemaJson = {
  readonly type: "object"
  readonly description?: string
  readonly allowedParents?: readonly string[]
  readonly allowedChildren?: readonly string[]
  readonly allOf: readonly object[]
  readonly unevaluatedProperties: false
}

type ObjectLike = TSchema & {
  readonly additionalProperties?: unknown
  readonly description?: unknown
  readonly properties?: { readonly component?: { readonly const?: unknown } }
}

/**
 * Wraps a component's props object into the official component shape:
 * `allOf [ComponentCommon, CatalogComponentCommon, Checkable?, props]` with
 * `unevaluatedProperties: false` at the top level. `props` must pin `component` with a
 * literal and must not set `additionalProperties: false`.
 */
export function componentSchema<T extends TSchema>(
  props: T,
  options: ComponentSchemaOptions = {}
): TUnsafe<Static<T>> & ComponentSchemaJson {
  const source = props as ObjectLike
  if (source.additionalProperties === false) {
    throw new Error(
      "componentSchema: props must not set additionalProperties: false (use unevaluatedProperties at the top level)"
    )
  }
  if (typeof source.properties?.component?.const !== "string") {
    throw new Error("componentSchema: props must contain component: Type.Literal(<Name>)")
  }
  const description =
    options.description ?? (typeof source.description === "string" ? source.description : undefined)
  const allOf: object[] = [ComponentCommonRef, { $ref: CATALOG_COMPONENT_COMMON_REF }]
  if (options.checkable === true) allOf.push(Checkable)
  allOf.push(props)
  return Type.Unsafe<Static<T>>({
    type: "object",
    ...(description === undefined ? {} : { description }),
    ...(options.allowedParents === undefined ? {} : { allowedParents: options.allowedParents }),
    ...(options.allowedChildren === undefined ? {} : { allowedChildren: options.allowedChildren }),
    allOf,
    unevaluatedProperties: false,
  }) as TUnsafe<Static<T>> & ComponentSchemaJson
}
