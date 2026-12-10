import type { WidgetProps } from "@tswebui/renderer/react"
import { ALERT_VARIANTS, type AlertVariant } from "@tswebui/schemas/components/Alert/constants"
import type { AlertDef } from "@tswebui/schemas/components/Alert/schema"
import type { IconNameT } from "@tswebui/schemas/schema/common"
import { type ReactNode, useState } from "react"
import { getIcon, renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { AlertDescription, AlertTitle, Alert as UiAlert } from "../../ui/alert"
import { Button } from "../../ui/button"

/**
 * Token classes per variant (X9, replaces the hard-coded colours of TS bug B21). Every string is
 * written out literally so Tailwind can scan it. `default` keeps the ui Alert card colours.
 */
export const ALERT_CLASSES: Record<AlertVariant, string> = {
  default: "",
  information:
    "border-info/50 bg-info/10 text-info [&>svg]:text-info *:data-[slot=alert-description]:text-current",
  success:
    "border-success/50 bg-success/10 text-success [&>svg]:text-success *:data-[slot=alert-description]:text-current",
  warning:
    "border-warning/50 bg-warning/10 text-warning [&>svg]:text-warning *:data-[slot=alert-description]:text-current",
  destructive:
    "border-destructive/50 bg-destructive/10 text-destructive [&>svg]:text-destructive *:data-[slot=alert-description]:text-current",
}

/** Default icon per variant (TS `defaultIconMap`). */
export const ALERT_DEFAULT_ICONS: Record<AlertVariant, IconNameT> = {
  default: "info",
  information: "info",
  success: "checkCircle",
  warning: "warning",
  destructive: "info",
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Alert (C08): a callout with a variant icon, title, text, rich child and optional close. */
export function Alert({ props, api }: WidgetProps<AlertDef>): ReactNode {
  const [dismissed, setDismissed] = useState(false)
  const t = useT()

  if (dismissed) return null

  const variantProp: unknown = props.variant
  const variant: AlertVariant =
    typeof variantProp === "string" && (ALERT_VARIANTS as readonly string[]).includes(variantProp)
      ? (variantProp as AlertVariant)
      : "default"

  const iconName: unknown = props.icon
  let Lucide = getIcon(iconName)
  if (Lucide === null) {
    // Unknown name: reuse the registry's warn-once-per-name, then use the variant default.
    if (typeof iconName === "string" && iconName !== "") renderIcon(iconName)
    Lucide = getIcon(ALERT_DEFAULT_ICONS[variant])
  }
  const CloseIcon = getIcon("close")

  const title = toDisplayString(props.title)
  const text = toDisplayString(props.text)
  const child: unknown = props.child
  const closable = props.closable === true

  const close = (): void => {
    // Write before dispatch, so an action context reading the `visible` path sees false.
    if (api.isBound("visible")) api.write("visible", false)
    else setDismissed(true)
    void api.dispatch(props.dismissAction)
  }

  return (
    <UiAlert
      className={ALERT_CLASSES[variant]}
      data-variant={variant}
      role={variant === "destructive" ? "alert" : "status"}
    >
      {Lucide !== null ? (
        <Lucide size={16} aria-hidden="true" focusable="false" data-slot="icon" />
      ) : null}
      {title !== "" ? (
        <AlertTitle className={closable ? "pr-8" : undefined}>{title}</AlertTitle>
      ) : null}
      <AlertDescription className={closable ? "pr-8" : undefined}>
        {text !== "" ? <p>{text}</p> : null}
        {typeof child === "string" && child !== "" ? api.renderChild(child) : null}
      </AlertDescription>
      {closable ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-2 right-2 text-current opacity-70 hover:opacity-100"
          aria-label={t("common.close")}
          onClick={close}
        >
          {CloseIcon !== null ? <CloseIcon aria-hidden="true" focusable="false" /> : null}
        </Button>
      ) : null}
    </UiAlert>
  )
}
