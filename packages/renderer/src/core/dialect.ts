/**
 * The one step between the wire and the renderer's internal component shape, taken when the store
 * receives a component.
 *
 * A binding is `{"@path"}` and a call `{"@call", args?}` in both. Only the component envelope and
 * the escapes differ: `@checks` and `@accessibility` become the props `checks` and
 * `accessibility`, which the binding map and the widgets read, and an escaped key `@@key` becomes
 * `@key`. DOM-free and React-free.
 */
import {
  type ComponentDef,
  isDataBinding,
  isFunctionCall,
  type JsonValue,
} from "@tswebui/protocol/types"

/**
 * Key of the internal literal wrapper. A literal object whose escaped keys unescape to something
 * that reads as a binding or a call is wrapped as `{ [LITERAL_KEY]: object }` instead.
 */
export const LITERAL_KEY = "$a2uiLiteral"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** True for the internal literal wrapper. */
export const isLiteralWrapper = (value: unknown): value is { readonly [LITERAL_KEY]: JsonValue } =>
  isObject(value) && Object.keys(value).length === 1 && Object.hasOwn(value, LITERAL_KEY)

/** Removes one `@` from an escaped key (`@@foo` → `@foo`); other keys stay. */
const unescapeKey = (key: string): string => (key.startsWith("@@") ? key.slice(1) : key)

/**
 * Wire → internal dynamic value: an escaped key `@@k` → `@k`, recursively through objects, arrays
 * and call arguments. Bindings and a call's `catalogId` stay. Pure: never mutates its input.
 */
export function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (!isObject(value) || isDataBinding(value)) return value
  if (isFunctionCall(value)) {
    return value.args === undefined ? value : { ...value, args: normalizeEntries(value.args) }
  }
  const out = normalizeEntries(value)
  return isDataBinding(out) || isFunctionCall(out) ? { [LITERAL_KEY]: out } : out
}

const normalizeEntries = (value: Obj): Obj =>
  Object.fromEntries(
    Object.entries(value).map(([key, item]) => [unescapeKey(key), normalizeValue(item)])
  )

/** A check rule: the condition normalized, the rest kept. */
function normalizeCheck(rule: unknown): unknown {
  if (!isObject(rule)) return rule
  return { ...rule, condition: normalizeValue(rule.condition) }
}

/**
 * Wire → internal component def: `@checks` → `checks`, `@accessibility` → `accessibility`, every
 * other prop normalized as a dynamic value. An unprefixed `checks` or `accessibility` is not part
 * of the protocol and is dropped. `@catalogId` (the component's catalog) and `@metadata`
 * stay as they are. A ChildList template keeps its plain `path` (VD4). Pure.
 */
export function normalizeComponent(def: Obj): ComponentDef {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(def)) {
    switch (key) {
      case "id":
      case "component":
      case "@catalogId":
      case "@metadata":
        out[key] = value
        break
      case "checks":
      case "accessibility":
        break
      case "@checks":
        out.checks = Array.isArray(value) ? value.map(normalizeCheck) : value
        break
      case "@accessibility":
        out.accessibility = normalizeValue(value)
        break
      default:
        out[unescapeKey(key)] = isChildTemplateShape(value) ? value : normalizeValue(value)
    }
  }
  return out as ComponentDef
}

const isChildTemplateShape = (value: unknown): boolean =>
  isObject(value) &&
  typeof value.componentId === "string" &&
  typeof value.path === "string" &&
  Object.keys(value).length === 2

/**
 * DynamicBoolean coercion (protocol §"DynamicBoolean and CheckRule Coercion", rules 1 and 3):
 * a boolean as is, a ValidationResult to its `valid`, the strings "true"/"false" in any case to
 * the boolean and any other string to false, 0 to false and any other number to true, and null,
 * undefined, any other object or array to false.
 */
export function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value
  if (typeof value === "string") return value.toLowerCase() === "true"
  if (typeof value === "number") return value !== 0
  if (isObject(value) && typeof value.valid === "boolean") return value.valid
  return false
}

/** Removes every internal literal wrapper, recursively; returns the input when there is none. */
export function unwrapLiterals(value: unknown): unknown {
  if (isLiteralWrapper(value)) return unwrapLiterals(value[LITERAL_KEY])
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item: unknown) => {
      const unwrapped = unwrapLiterals(item)
      if (unwrapped !== item) changed = true
      return unwrapped
    })
    return changed ? next : value
  }
  if (!isObject(value)) return value
  let changed = false
  const next: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const unwrapped = unwrapLiterals(item)
    if (unwrapped !== item) changed = true
    next[key] = unwrapped
  }
  return changed ? next : value
}
