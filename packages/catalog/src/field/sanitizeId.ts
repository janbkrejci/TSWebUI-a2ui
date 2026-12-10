/**
 * DOM ids of form fields (catalog.md §2.1). `sanitizeId` is a port of TSWebUI
 * `ts-form/utils.ts sanitizeId`.
 */

/** Non-alphanumeric characters become "-", runs of "-" collapse and edge dashes are trimmed. */
export function sanitizeId(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
}

/** DOM ids of one field: the focusable control, its label and its message slot. */
export interface FieldDomIds {
  readonly control: string
  readonly label: string
  readonly message: string
}

/**
 * DOM ids of a field, unique per surface, component and template scope. The scope is part of the
 * id because a template repeats component ids; the surface id keeps ids unique across surfaces.
 */
export function fieldDomIds(surfaceId: string, componentId: string, scope: string): FieldDomIds {
  const base = `a2ui-${sanitizeId(`${surfaceId}-${componentId}-${scope}`)}`
  return { control: base, label: `${base}-label`, message: `${base}-message` }
}
