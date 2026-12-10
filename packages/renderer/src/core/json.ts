/**
 * JSON helpers for the renderer core (ported from the Omnibus client; its `touch` prop
 * itself is dropped, architecture.md §3.1).
 */
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"

function isJsonObject(value: JsonValue): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Structural JSON equality. `undefined` equals `null` at the top level and object keys whose
 * value is `undefined` count as absent; key order is ignored; arrays compare element-wise.
 */
export function sameJson(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  const x = a === undefined ? null : a
  const y = b === undefined ? null : b
  if (x === y) return true
  if (Array.isArray(x) || Array.isArray(y)) {
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false
    return x.every((item, i) => sameJson(item, y[i]))
  }
  if (!isJsonObject(x) || !isJsonObject(y)) return false
  const kx = Object.keys(x).filter((k) => x[k] !== undefined)
  const ky = Object.keys(y).filter((k) => y[k] !== undefined)
  if (kx.length !== ky.length) return false
  return kx.every((k) => Object.hasOwn(y, k) && sameJson(x[k], y[k]))
}
