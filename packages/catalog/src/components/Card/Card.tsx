import type { WidgetProps } from "@tswebui/renderer/react"
import type { CardDef, CardPadding, CardVariant } from "@tswebui/schemas/components/Card/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"
import {
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Card as UiCard,
} from "../../ui/card"

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** A plain work surface on the page background (DD1): no border, no shadow, denser padding. */
const SURFACE_CLASS =
  "bg-surface text-surface-foreground gap-4 rounded-lg border-0 py-4 shadow-none"

/**
 * Card (C13): a bordered card, or with variant "surface" a plain work surface, with an optional
 * header, a single body child and a footer.
 */
export function Card({ props, api }: WidgetProps<CardDef>): ReactNode {
  const title = toDisplayString(props.title)
  const description = toDisplayString(props.description)
  const paddingProp: unknown = props.padding
  const padding: CardPadding = paddingProp === "none" ? "none" : "default"
  const flush = padding === "none"
  const variant: CardVariant = props.variant === "surface" ? "surface" : "bordered"
  const surface = variant === "surface"
  const edge = surface ? "px-4" : undefined
  const flushEdge = surface ? "py-4" : "py-6"
  const child: unknown = props.child
  const footer: unknown = props.footer

  return (
    <UiCard
      data-padding={padding}
      data-variant={variant}
      className={cn(surface && SURFACE_CLASS, flush && "gap-0 overflow-hidden py-0")}
    >
      {title !== "" || description !== "" ? (
        <CardHeader className={cn(edge, flush && flushEdge)}>
          {title !== "" ? <CardTitle>{title}</CardTitle> : null}
          {description !== "" ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
      ) : null}
      <CardContent className={flush ? "px-0" : edge}>
        {typeof child === "string" && child !== "" ? api.renderChild(child) : null}
      </CardContent>
      {typeof footer === "string" && footer !== "" ? (
        <CardFooter className={cn(edge, flush && flushEdge)}>{api.renderChild(footer)}</CardFooter>
      ) : null}
    </UiCard>
  )
}
