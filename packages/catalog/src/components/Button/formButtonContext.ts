/**
 * Context the Form (C35) provides to its Buttons (catalog.md C18 `block`, §5.5.3). The renderer's
 * `FormConfig` (RF4) knows neither the Form `dataPath` nor grid cells, so the Button owns this
 * context and the Form imports it: `{dataPath, inCell: false}` at the Form root,
 * `{...outer, inCell: true}` around each grid cell and `{...outer, inCell: false}` around the
 * footer. Outside a Form the default value applies.
 */
import { createContext, useContext } from "react"

export interface FormButtonContextValue {
  /** Absolute JSON Pointer of the Form `dataPath`; undefined when the Form has none. */
  readonly dataPath: string | undefined
  /** True inside a Form grid cell (block defaults to true there). */
  readonly inCell: boolean
}

export const FormButtonContext = createContext<FormButtonContextValue>({
  dataPath: undefined,
  inCell: false,
})

export function useFormButtonContext(): FormButtonContextValue {
  return useContext(FormButtonContext)
}
