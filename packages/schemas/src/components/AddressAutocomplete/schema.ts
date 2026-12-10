import { type Static, Type } from "typebox"
import { componentSchema, DataBinding, DynamicString, fieldBaseProps } from "../../schema/common"

// All FB props apply (catalog.md X4); `placeholder` gets an AddressAutocomplete description.
const { placeholder: _placeholder, ...addressFieldProps } = fieldBaseProps

const AddressAutocompleteProps = Type.Object(
  {
    component: Type.Literal("AddressAutocomplete"),
    label: Type.Optional(
      DynamicString({
        description:
          "The label shown above the address field; it is also the control's accessible name.",
      })
    ),
    value: Type.Optional(
      DataBinding({
        default: null,
        description:
          "Data path holding the chosen address: an object {kod, text, line1, line2, line3, ulice?, cisloDomovni?, cisloOrientacni?, cisloOrientacniPismeno?, cisloEvidencni?, castObce?, obec, psc, okres?} or null. Picking a suggestion loads its detail and writes the Address; typing after a selection writes null (an address is only valid when chosen).",
      })
    ),
    placeholder: Type.Optional(
      DynamicString({
        description:
          "Text shown in the empty input. Defaults to the localized 'Start typing an address…'.",
      })
    ),
    minChars: Type.Optional(
      Type.Number({
        default: 3,
        minimum: 1,
        description:
          "Suggestions are fetched only when the trimmed text has at least this many characters. Literal only.",
      })
    ),
    debounceMs: Type.Optional(
      Type.Number({
        default: 300,
        minimum: 0,
        description:
          "Milliseconds after the last keystroke before the suggestions are fetched. Literal only.",
      })
    ),
    showDetail: Type.Optional(
      Type.Boolean({
        default: false,
        description: "Shows the three formatted address lines under the field.",
      })
    ),
    ruianUrl: Type.Optional(
      Type.String({
        default: "/api/ruian",
        description:
          "Base URL of the RÚIAN proxy; the field calls <ruianUrl>/suggest?q= and <ruianUrl>/address/<kod>. A relative path is resolved against the agent server; an absolute URL is used as is. Literal only.",
      })
    ),
    ...addressFieldProps,
  },
  {
    description:
      "An address field for Czech RÚIAN addresses: an ARIA combobox whose suggestions come from the RÚIAN proxy at ruianUrl. ArrowUp/ArrowDown move through the suggestions, Enter or a click picks one and writes its full Address to the bound path, Escape closes the list and never clears the field. changeAction gets {value} after a selection and after a clear.",
  }
)

export const schema = componentSchema(AddressAutocompleteProps, { checkable: true })

export type AddressAutocompleteDef = Static<typeof AddressAutocompleteProps>
