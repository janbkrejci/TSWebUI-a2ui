/** Localized text of the render-error chip (`errors.renderError`). */
import { t } from "@tswebui/catalog/runtime/strings/index"
import type { RenderErrorLabel } from "@tswebui/renderer/react"

export const renderErrorLabel: RenderErrorLabel = ({ component, componentId }) =>
  t("errors.renderError", { component, id: componentId })
