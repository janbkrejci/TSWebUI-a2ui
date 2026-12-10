import { isDataBinding } from "@tswebui/protocol/types"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import { useComponentEntry, useDataSnapshot, useSurface } from "@tswebui/renderer/react"
import { isIconName } from "../../runtime/icons"
import { useT } from "../../runtime/strings"

const NO_PATHS: readonly string[] = Object.freeze([])

function hasOwnLabel(accessibility: unknown): boolean {
  if (typeof accessibility !== "object" || accessibility === null) return false
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== ""
}

/**
 * Localized label (`icon.<name>`) of the registry Icon that is the Button's child, used as the
 * accessible name of an icon-only Button (catalog.md C18, X10). A bound name is read live in
 * `scope`. Undefined for a non-Icon child, an Icon with its own `accessibility.label` (the
 * button is then named by its content), an `svgPath` icon or an unknown name.
 */
export function useChildIconLabel(childId: unknown, scope: string): string | undefined {
  const t = useT()
  const surface = useSurface()
  const entry = useComponentEntry(surface, typeof childId === "string" ? childId : "")
  const def = entry?.def as Record<string, unknown> | undefined
  const isIcon = def?.component === "Icon" && !hasOwnLabel(def.accessibility)
  const name: unknown = isIcon ? def?.name : undefined
  const paths = isDataBinding(name) ? [resolveDataPath(name["@path"], scope)] : NO_PATHS
  const [bound] = useDataSnapshot(surface, paths)
  const value: unknown = isDataBinding(name) ? bound : name
  return isIconName(value) ? t(`icon.${value}`) : undefined
}
