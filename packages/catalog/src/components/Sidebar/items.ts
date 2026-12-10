/**
 * Navigation item normalisation of Sidebar (catalog.md C45): flat or sectioned `items`, the item
 * scope of each item (architecture.md C2). No React here.
 */
import { type Action, isDataBinding } from "@tswebui/protocol/types"
import { normalizeValue } from "@tswebui/renderer/core/dialect"

/** A navigation item after validation. */
export interface NormItem {
  readonly id: string
  readonly label: string
  readonly icon: string | undefined
  readonly badge: string | undefined
  readonly disabled: boolean
  readonly action: Action | undefined
  /** Item path relative to the bound `items` array: `<i>` or `<s>/items/<i>`. */
  readonly suffix: string
}

/** A section after validation; flat lists become one untitled section. */
export interface NormSection {
  readonly title: string | undefined
  readonly items: readonly NormItem[]
}

export interface NormNav {
  readonly sectioned: boolean
  readonly sections: readonly NormSection[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

const text = (value: unknown): string | undefined => {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return undefined
}

const isAction = (value: unknown): value is Action =>
  isRecord(value) && (isRecord(value.event) || isRecord(value.functionCall))

/**
 * An item's action. The items are data, which the store never normalizes the way it does a
 * component's props, so the wire form (escaped `@@` keys) is turned into the renderer's internal
 * shape here.
 */
const actionOf = (value: unknown): Action | undefined => {
  const action = normalizeValue(value)
  return isAction(action) ? action : undefined
}

/** True when the list holds sections (TS `isSections`: the first entry has an `items` array). */
export function isSectioned(value: readonly unknown[]): boolean {
  const first = value[0]
  return isRecord(first) && Array.isArray(first.items)
}

/**
 * Valid sections and items of `items`. Items without a non-empty string `id` and duplicate ids
 * (the first wins) are dropped with a warning. A label that is not text falls back to the id; an
 * empty badge hides it. Not an array gives an empty navigation.
 */
export function normalizeNav(
  value: unknown,
  where: string,
  warn: (key: string, message: string) => void
): NormNav {
  if (!Array.isArray(value)) return { sectioned: false, sections: [] }
  const seen = new Set<string>()
  const itemsOf = (list: readonly unknown[], prefix: string): NormItem[] => {
    const out: NormItem[] = []
    list.forEach((raw, i) => {
      const id = isRecord(raw) ? raw.id : undefined
      if (!isRecord(raw) || typeof id !== "string" || id === "") {
        warn(
          `${where}:id:${prefix}${i}`,
          `[a2ui] Sidebar #${where}: item ${prefix}${i} has no id and is skipped (catalog.md C45)`
        )
        return
      }
      if (seen.has(id)) {
        warn(
          `${where}:dup:${id}`,
          `[a2ui] Sidebar #${where}: duplicate item id ${JSON.stringify(id)}; the first one wins (catalog.md C45)`
        )
        return
      }
      seen.add(id)
      const badge = text(raw.badge)
      out.push({
        id,
        label: text(raw.label) ?? id,
        icon: typeof raw.icon === "string" && raw.icon !== "" ? raw.icon : undefined,
        badge: badge === "" ? undefined : badge,
        disabled: raw.disabled === true,
        action: actionOf(raw.action),
        suffix: `${prefix}${i}`,
      })
    })
    return out
  }
  if (!isSectioned(value)) {
    return { sectioned: false, sections: [{ title: undefined, items: itemsOf(value, "") }] }
  }
  const sections: NormSection[] = []
  value.forEach((raw, s) => {
    if (!isRecord(raw) || !Array.isArray(raw.items)) return
    const title = text(raw.title)
    sections.push({
      title: title === "" ? undefined : title,
      items: itemsOf(raw.items, `${s}/items/`),
    })
  })
  return { sectioned: true, sections }
}

/** The `path` of the `items` DataBinding, when `items` is bound. */
export function itemsPathOf(def: unknown): string | undefined {
  if (!isRecord(def)) return undefined
  const items = def.items
  return isDataBinding(items) ? items["@path"] : undefined
}

/** The item scope (C2): `<items path>/<suffix>`; undefined when `items` is not bound. */
export function itemScope(itemsPath: string | undefined, suffix: string): string | undefined {
  if (itemsPath === undefined) return undefined
  if (itemsPath === "/") return `/${suffix}`
  return `${itemsPath.replace(/\/$/, "")}/${suffix}`
}

/**
 * Index of the section holding the item `id` (TS `findActiveSectionTitle`); undefined for a flat
 * navigation, an undefined id or no match. Sections are keyed by index, not by title.
 */
export function findActiveSection(nav: NormNav, id: string | undefined): number | undefined {
  if (!nav.sectioned || id === undefined) return undefined
  const index = nav.sections.findIndex((section) => section.items.some((item) => item.id === id))
  return index === -1 ? undefined : index
}
