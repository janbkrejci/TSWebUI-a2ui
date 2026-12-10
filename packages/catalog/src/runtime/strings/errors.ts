/** `errors` strings. New keys, catalog.md §7; `renderError` is the error-boundary chip text. */
import { defineStrings } from "./define"

export const errorsStrings = defineStrings(
  {
    renderError: "Chyba komponenty {component} #{id}",
  },
  {
    renderError: "{component} #{id} failed",
  }
)
