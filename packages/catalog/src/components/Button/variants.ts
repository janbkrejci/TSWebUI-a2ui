/**
 * Button variant and size classes (catalog.md C18): a token-only port of TSWebUI
 * `getButtonVariantClasses` (X9; fixes B21, hard-coded variant colours). Every variant sets the
 * text colour on the button, so child Text and Icon components inherit it.
 */
import { BUTTON_SIZES, type ButtonSize } from "@tswebui/schemas/components/Button/constants"
import { BUTTON_VARIANTS, type ButtonVariant } from "@tswebui/schemas/schema/constants"
import { cn } from "../../lib/cn"
import { buttonVariants } from "../../ui/button"

type UiVariant = "default" | "destructive" | "outline" | "secondary" | "ghost" | "link"
type UiSize = "sm" | "default" | "lg" | "icon"

const VARIANTS: Record<ButtonVariant, { readonly ui: UiVariant; readonly extra: string }> = {
  default: { ui: "outline", extra: "text-foreground" },
  primary: { ui: "default", extra: "" },
  borderless: { ui: "ghost", extra: "text-foreground" },
  secondary: { ui: "secondary", extra: "" },
  outline: { ui: "outline", extra: "text-foreground" },
  ghost: { ui: "ghost", extra: "text-foreground" },
  destructive: { ui: "destructive", extra: "" },
  success: {
    ui: "default",
    extra: "bg-success text-success-foreground hover:bg-success/90 focus-visible:ring-success/30",
  },
  warning: {
    ui: "default",
    extra: "bg-warning text-warning-foreground hover:bg-warning/90 focus-visible:ring-warning/30",
  },
  info: {
    ui: "default",
    extra: "bg-info text-info-foreground hover:bg-info/90 focus-visible:ring-info/30",
  },
  // No horizontal padding: a link button starts at its container's text edge, so it
  // lines up with the text above it (a KPI's "Open", a history item's actions).
  link: { ui: "link", extra: "px-0 has-[>svg]:px-0" },
}

const SIZES: Record<ButtonSize, UiSize> = { sm: "sm", md: "default", lg: "lg", icon: "icon" }

/** Classes of a button with the given variant and size; `className` wins on conflicts. */
export function buttonClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  className?: string
): string {
  const entry = VARIANTS[variant]
  return cn(buttonVariants({ variant: entry.ui, size: SIZES[size] }), entry.extra, className)
}

/** A valid variant, or "default" for anything else. */
export function normalizeVariant(value: unknown): ButtonVariant {
  return typeof value === "string" && (BUTTON_VARIANTS as readonly string[]).includes(value)
    ? (value as ButtonVariant)
    : "default"
}

/** A valid size, or "md" for anything else. */
export function normalizeSize(value: unknown): ButtonSize {
  return typeof value === "string" && (BUTTON_SIZES as readonly string[]).includes(value)
    ? (value as ButtonSize)
    : "md"
}
