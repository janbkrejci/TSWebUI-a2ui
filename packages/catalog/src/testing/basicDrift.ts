/**
 * Basic catalog drift comparison of `basic-conformance.test.ts` (architecture.md §4.5 point 5, D9,
 * D20). Test-only module.
 *
 * `driftIssues(basic, ours, name, allow)` lists where `ours` is not an additive superset of
 * `basic`: a missing prop or keyword, a changed default, type or ref, a removed enum value, a
 * different `required`, or an extra restricting keyword. The allowlists name the deliberate
 * widenings by their full issue path (`<Component><JSON pointer inside the component schema>`).
 */
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"

/** Deliberate widenings of basic, keyed by the full issue path. */
export type DriftAllowlists = {
  /** Defaults ours declares where basic has none (an annotation only). */
  readonly extraDefaults?: ReadonlySet<string>
  /**
   * Basic literal string enums ours widens to a DynamicString whose literal form keeps the enum
   * (`{$ref: DynamicString, if: {type: "string"}, then: {enum}}`); the literal form is compared.
   */
  readonly dynamicEnums?: ReadonlySet<string>
  /** Basic `{type: "string"}` props ours widens to a DynamicString (a basic literal stays valid). */
  readonly dynamicStrings?: ReadonlySet<string>
}

const ANNOTATIONS = new Set(["description", "title", "examples", "$comment"])
const SCHEMA_KEYWORDS = new Set([
  "items",
  "additionalProperties",
  "unevaluatedProperties",
  "not",
  "if",
  "then",
  "else",
  "contains",
])
const SCHEMA_LIST_KEYWORDS = new Set(["allOf", "anyOf", "oneOf", "prefixItems"])
const SCHEMA_MAP_KEYWORDS = new Set(["properties", "patternProperties", "$defs"])

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function jsonEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]))
  }
  if (isJsonObject(a) && isJsonObject(b)) {
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length && keys.every((k) => k in b && jsonEqual(a[k], b[k]))
    )
  }
  return false
}

function constMatchesType(value: JsonValue, type: JsonValue): boolean {
  if (value === null) return type === "null"
  if (Array.isArray(value)) return type === "array"
  if (typeof value === "number") {
    return type === "number" || (type === "integer" && Number.isInteger(value))
  }
  return typeof value === type
}

/**
 * Normalizes a schema for comparison: drops annotations (only at schema positions, never property
 * names), drops a `type` implied by `const`, and merges an `allOf` of key-disjoint members into
 * its parent (equivalent in 2020-12).
 */
export function normalize(schema: JsonValue): JsonValue {
  if (!isJsonObject(schema)) return schema
  const out: JsonObject = {}
  for (const [key, value] of Object.entries(schema)) {
    if (ANNOTATIONS.has(key)) continue
    if (SCHEMA_MAP_KEYWORDS.has(key) && isJsonObject(value)) {
      out[key] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]))
    } else if (SCHEMA_LIST_KEYWORDS.has(key) && Array.isArray(value)) {
      out[key] = value.map(normalize)
    } else if (SCHEMA_KEYWORDS.has(key)) {
      out[key] = normalize(value)
    } else {
      out[key] = value
    }
  }
  const constValue = out.const
  const type = out.type
  if (constValue !== undefined && type !== undefined && constMatchesType(constValue, type)) {
    delete out.type
  }
  const allOf = out.allOf
  if (Array.isArray(allOf) && allOf.every(isJsonObject)) {
    const seen = new Set(Object.keys(out).filter((k) => k !== "allOf"))
    const disjoint = allOf.every((member) =>
      Object.keys(member).every((k) => {
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
    )
    if (disjoint) {
      delete out.allOf
      for (const member of allOf) Object.assign(out, member)
    }
  }
  return out
}

/**
 * The literal form `{type: "string", ...then, default}` of a DynamicString restricted by
 * `if: {type: "string"}, then`, or undefined when `schema` has another shape.
 */
function dynamicEnumLiteralForm(schema: JsonObject): JsonObject | undefined {
  const ref = schema.$ref
  const then = schema.then
  if (typeof ref !== "string" || !ref.endsWith("#/$defs/DynamicString")) return undefined
  if (!jsonEqual(schema.if, { type: "string" }) || !isJsonObject(then)) return undefined
  const known = new Set(["$ref", "if", "then", "default"])
  if (Object.keys(schema).some((k) => !known.has(k))) return undefined
  const literal: JsonObject = { type: "string", ...then }
  if (schema.default !== undefined) literal.default = schema.default
  return literal
}

function isDynamicStringRef(schema: JsonObject): boolean {
  const ref = schema.$ref
  return typeof ref === "string" && ref.endsWith("#/$defs/DynamicString")
}

function compare(
  basic: JsonValue,
  ours: JsonValue | undefined,
  path: string,
  issues: string[],
  allow: DriftAllowlists
): void {
  if (!isJsonObject(basic) || !isJsonObject(ours)) {
    if (!jsonEqual(basic, ours)) {
      issues.push(`${path}: expected ${JSON.stringify(basic)}, got ${JSON.stringify(ours)}`)
    }
    return
  }
  if (
    allow.dynamicStrings?.has(path) === true &&
    jsonEqual(basic, { type: "string" }) &&
    isDynamicStringRef(ours) &&
    Object.keys(ours).length === 1
  ) {
    return
  }
  const target =
    (allow.dynamicEnums?.has(path) === true ? dynamicEnumLiteralForm(ours) : undefined) ?? ours
  for (const [key, b] of Object.entries(basic)) {
    const o = target[key]
    const at = `${path}/${key}`
    if (o === undefined) {
      issues.push(
        key === "default"
          ? `${path}: default ${JSON.stringify(b)} expected, got none`
          : `${path}: missing keyword ${key}`
      )
      continue
    }
    if (SCHEMA_MAP_KEYWORDS.has(key) && isJsonObject(b) && isJsonObject(o)) {
      for (const [name, sub] of Object.entries(b)) {
        if (o[name] === undefined) issues.push(`${path}: missing basic prop ${name}`)
        else compare(sub, o[name], `${at}/${name}`, issues, allow)
      }
    } else if (key === "required" && Array.isArray(b) && Array.isArray(o)) {
      const bs = [...b].map(String).sort()
      const os = [...o].map(String).sort()
      if (!jsonEqual(bs, os)) issues.push(`${path}: required ${bs.join(",")} vs ${os.join(",")}`)
    } else if (key === "enum" && Array.isArray(b) && Array.isArray(o)) {
      for (const v of b) {
        if (!o.some((x) => jsonEqual(x, v))) {
          issues.push(`${path}: enum value ${JSON.stringify(v)} missing`)
        }
      }
    } else if (SCHEMA_LIST_KEYWORDS.has(key) && Array.isArray(b) && Array.isArray(o)) {
      if (b.length !== o.length) issues.push(`${at}: ${b.length} members vs ${o.length}`)
      else b.forEach((sub, i) => compare(sub, o[i], `${at}/${i}`, issues, allow))
    } else if (SCHEMA_KEYWORDS.has(key)) {
      compare(b, o, at, issues, allow)
    } else if (!jsonEqual(b, o)) {
      issues.push(`${path}: ${key} ${JSON.stringify(b)} expected, got ${JSON.stringify(o)}`)
    }
  }
  for (const key of Object.keys(target)) {
    if (key in basic) continue
    if (key === "default" && allow.extraDefaults?.has(path) === true) continue
    issues.push(`${path}: extra keyword ${key}`)
  }
}

/** Drift issues of `ours` against `basic`; empty when ours is an additive superset. */
export function driftIssues(
  basic: JsonValue,
  ours: JsonValue | undefined,
  name: string,
  allow: DriftAllowlists = {}
): string[] {
  const issues: string[] = []
  compare(normalize(basic), ours === undefined ? undefined : normalize(ours), name, issues, allow)
  return issues
}
