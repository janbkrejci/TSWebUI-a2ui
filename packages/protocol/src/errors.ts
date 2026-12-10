import type { ErrorObject } from "ajv/dist/2020"
import { PROTOCOL_VERSION } from "./constants"
import { formatPointer, getAtPath, parsePointer } from "./pointer"
import type {
  JsonObject,
  JsonValue,
  RendererError,
  RendererErrorMessage,
  RendererValidationCode,
} from "./types"

/** Client error codes (architecture.md §3.9; VALIDATION_FAILED is the official schema's special variant). */
export const ERROR_CODES = {
  /** A server message does not match the schema or catalog; carries a JSON Pointer `path`. */
  VALIDATION_FAILED: "VALIDATION_FAILED",
  /** The input is not JSON or has no known envelope key. */
  INVALID_MESSAGE: "INVALID_MESSAGE",
  /** A message refers to a surfaceId the client does not know. */
  SURFACE_NOT_FOUND: "SURFACE_NOT_FOUND",
  /** `createSurface` for a surfaceId that already exists. */
  SURFACE_EXISTS: "SURFACE_EXISTS",
  /** `createSurface` names a catalogId the client does not support. */
  CATALOG_NOT_SUPPORTED: "CATALOG_NOT_SUPPORTED",
  /** A component or a function call has no catalog, or names one the client does not support. */
  CATALOG_NOT_FOUND: "CATALOG_NOT_FOUND",
  /** A component failed to render; carries `componentId`. */
  RENDER_ERROR: "RENDER_ERROR",
  /** The component tree contains a cycle. */
  CYCLE_DETECTED: "CYCLE_DETECTED",
  /** A catalog function call failed or is unknown. */
  FUNCTION_ERROR: "FUNCTION_ERROR",
  /** A structural rule outside the schema failed (for example a reused surfaceId). */
  INTEGRITY_ERROR: "INTEGRITY_ERROR",
  /** A key with a single `@` that the protocol does not reserve. */
  INVALID_RESERVED_KEY: "INVALID_RESERVED_KEY",
  /** A component placed under a parent its catalog `allowedParents` excludes. */
  UNALLOWED_PARENT: "UNALLOWED_PARENT",
  /** A child its parent's catalog `allowedChildren` excludes. */
  UNALLOWED_CHILD: "UNALLOWED_CHILD",
  /** A `callRendererFunction` that is malformed or not allowed. */
  INVALID_FUNCTION_CALL: "INVALID_FUNCTION_CALL",
  /** An action that cannot be sent: a malformed event, `userMessage` or metadata. */
  INVALID_ACTION: "INVALID_ACTION",
  /** A function that was allowed to run and failed. */
  EXECUTION_ERROR: "EXECUTION_ERROR",
  /** A function call of a binding, check or action failed on the agent; carries `functionCallId`. */
  EXPRESSION_ERROR: "EXPRESSION_ERROR",
  /** The agent has no function of this name. */
  UNKNOWN_FUNCTION: "UNKNOWN_FUNCTION",
} as const

/** One of the client error codes. */
export type A2uiErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

/** Codes sent through the generic error variant (the schema forbids the validation codes there). */
export type GenericErrorCode = Exclude<A2uiErrorCode, RendererValidationCode>

/** Result of mapping Ajv errors: pointer into the validated message plus a short English sentence. */
export type ValidationFailure = { readonly path: string; readonly message: string }

/** Wraps an error into a `renderer_to_agent.json` message. */
export function createClientErrorMessage(error: RendererError): RendererErrorMessage {
  return { version: PROTOCOL_VERSION, error }
}

/**
 * Builds an error message of the validation variant (default code VALIDATION_FAILED). Only `path`
 * and `message` are copied from `failure`, because the variant has `additionalProperties: false`.
 */
export function createValidationFailedMessage(
  surfaceId: string,
  failure: ValidationFailure,
  code: RendererValidationCode = ERROR_CODES.VALIDATION_FAILED
): RendererErrorMessage {
  return createClientErrorMessage({
    code,
    surfaceId,
    path: failure.path,
    message: failure.message,
  })
}

/**
 * Builds a generic client error message about a surface; `details` cannot override `code`,
 * `surfaceId` or `message`. The schema allows only one of `surfaceId` and `functionCallId`, so a
 * `functionCallId` in `details` is dropped.
 */
export function createGenericErrorMessage(
  code: GenericErrorCode,
  surfaceId: string,
  message: string,
  details?: JsonObject
): RendererErrorMessage {
  const { functionCallId: _dropped, ...rest } = details ?? {}
  return createClientErrorMessage({ ...rest, code, surfaceId, message })
}

/**
 * Builds the generic error about a function call (`callRendererFunction`), which carries
 * `functionCallId` and no `surfaceId`; `details` cannot override `code`, `functionCallId`,
 * `message`, and a `surfaceId` in it is dropped.
 */
export function createFunctionCallErrorMessage(
  code: GenericErrorCode,
  functionCallId: string,
  message: string,
  details?: JsonObject
): RendererErrorMessage {
  const { surfaceId: _dropped, ...rest } = details ?? {}
  return createClientErrorMessage({ ...rest, code, functionCallId, message })
}

/**
 * Validates one component object against the catalog schema of `componentName` alone.
 * Returns `undefined` when the catalog has no such component, `[]` when valid, else the Ajv errors
 * (instancePath relative to the component).
 */
export type ComponentValidator = (
  componentName: string,
  component: unknown
) => readonly ErrorObject[] | undefined

export type ToValidationFailedOptions = { readonly validateComponent?: ComponentValidator }

type Segments = readonly string[]

type Kind = "unknown" | "required" | "union" | "other"

type Candidate = {
  readonly kind: Kind
  /** Effective path (for unknown/required: the property itself). */
  readonly segments: Segments
  /** All errors of this candidate (several for a union candidate). */
  readonly errors: readonly ErrorObject[]
}

const KIND_PRIORITY: Record<Kind, number> = { unknown: 3, required: 2, union: 1, other: 0 }

const MAX_ENUM_VALUES = 12

const segmentsOf = (instancePath: string): Segments => parsePointer(instancePath)

const keyOf = (segments: Segments): string => formatPointer(segments)

const isUnder = (segments: Segments, prefix: Segments): boolean =>
  segments.length >= prefix.length && prefix.every((s, i) => segments[i] === s)

const stringParam = (e: ErrorObject, name: string): string | undefined => {
  const params: Record<string, unknown> = e.params
  const value = params[name]
  return typeof value === "string" ? value : undefined
}

const valueAt = (root: unknown, segments: Segments): JsonValue | undefined => {
  try {
    return getAtPath(root as JsonValue, formatPointer(segments))
  } catch {
    return undefined
  }
}

const jsonType = (value: unknown): string => {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return typeof value
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isUnion = (e: ErrorObject): boolean => e.keyword === "oneOf" || e.keyword === "anyOf"

const unknownProperty = (e: ErrorObject): string | undefined =>
  e.keyword === "additionalProperties"
    ? stringParam(e, "additionalProperty")
    : e.keyword === "unevaluatedProperties"
      ? stringParam(e, "unevaluatedProperty")
      : undefined

const toCandidates = (errors: readonly ErrorObject[]): Candidate[] => {
  const unionPaths = new Set(errors.filter(isUnion).map((e) => keyOf(segmentsOf(e.instancePath))))
  const unions = new Map<string, { segments: Segments; errors: ErrorObject[] }>()
  const candidates: Candidate[] = []
  for (const e of errors) {
    if (isUnion(e)) continue
    const segments = segmentsOf(e.instancePath)
    const key = keyOf(segments)
    if (unionPaths.has(key)) {
      const existing = unions.get(key)
      if (existing) existing.errors.push(e)
      else {
        const union = { segments, errors: [e] }
        unions.set(key, union)
        candidates.push({ kind: "union", segments, errors: union.errors })
      }
      continue
    }
    const unknown = unknownProperty(e)
    const missing = e.keyword === "required" ? stringParam(e, "missingProperty") : undefined
    if (unknown !== undefined) {
      candidates.push({ kind: "unknown", segments: [...segments, unknown], errors: [e] })
    } else if (missing !== undefined) {
      candidates.push({ kind: "required", segments: [...segments, missing], errors: [e] })
    } else {
      candidates.push({ kind: "other", segments, errors: [e] })
    }
  }
  return candidates
}

const pick = (candidates: readonly Candidate[]): Candidate | undefined => {
  let best: Candidate | undefined
  for (const c of candidates) {
    if (
      best === undefined ||
      c.segments.length > best.segments.length ||
      (c.segments.length === best.segments.length &&
        KIND_PRIORITY[c.kind] > KIND_PRIORITY[best.kind])
    ) {
      best = c
    }
  }
  return best
}

const formatValues = (values: readonly unknown[]): string => {
  const shown = values
    .slice(0, MAX_ENUM_VALUES)
    .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
  return values.length > MAX_ENUM_VALUES ? `${shown.join(", ")}, …` : shown.join(", ")
}

type Context = {
  readonly message: unknown
  /** Component path in component mode; property names are shown relative to it. */
  readonly base?: Segments
  readonly label?: string
}

const describe = (chosen: Candidate, all: readonly Candidate[], ctx: Context): string => {
  const { segments } = chosen
  const prop =
    ctx.base !== undefined
      ? segments.slice(ctx.base.length).join("/")
      : (segments[segments.length - 1] ?? "")
  const name = prop === "" ? "message" : `"${prop}"`
  const on = ctx.label !== undefined ? ` on ${ctx.label}` : ""
  const first = chosen.errors[0]
  if (first === undefined) return "Message does not match the A2UI schema."

  switch (chosen.kind) {
    case "unknown": {
      const objectPath = first.instancePath
      const missing = [
        ...new Set(
          all
            .filter((c) => c.kind === "required" && c.errors[0]?.instancePath === objectPath)
            .map((c) => c.segments[c.segments.length - 1] ?? "")
        ),
      ]
      const suffix =
        missing.length > 0
          ? ` Missing required property ${missing.map((m) => `"${m}"`).join(", ")}.`
          : ""
      return `Unknown property ${name}${on}.${suffix}`
    }
    case "required":
      return `Missing required property ${name}${on}.`
    case "union": {
      if (chosen.errors.every((e) => e.keyword === "type")) {
        const types: string[] = []
        for (const e of chosen.errors) {
          const params: Record<string, unknown> = e.params
          const t = params.type
          for (const each of Array.isArray(t) ? t : [t]) {
            if (typeof each === "string" && !types.includes(each)) types.push(each)
          }
        }
        const got = jsonType(valueAt(ctx.message, segments))
        return `Invalid type for ${name}${on}: expected ${types.join(" or ")}, got ${got}.`
      }
      return `Invalid value for ${name}${on}: does not match any allowed form.`
    }
    case "other":
      break
  }

  const params: Record<string, unknown> = first.params
  if (first.keyword === "enum" && Array.isArray(params.allowedValues)) {
    const value = JSON.stringify(valueAt(ctx.message, segments))
    return `Invalid value ${value} for ${name}${on}; expected one of: ${formatValues(params.allowedValues)}.`
  }
  if (first.keyword === "const") {
    return `Invalid value for ${name}${on}; expected ${JSON.stringify(params.allowedValue)}.`
  }
  if (first.keyword === "type") {
    const t = params.type
    const expected = Array.isArray(t) ? t.join(" or ") : String(t)
    const got = jsonType(valueAt(ctx.message, segments))
    return `Invalid type for ${name}${on}: expected ${expected}, got ${got}.`
  }
  return `Invalid value for ${name}${on}: ${first.message ?? "is invalid"}.`
}

const select = (errors: readonly ErrorObject[], ctx: Context): ValidationFailure => {
  const candidates = toCandidates(errors)
  const chosen = pick(candidates)
  if (chosen === undefined) return { path: "/", message: "Message does not match the A2UI schema." }
  return { path: formatPointer(chosen.segments), message: describe(chosen, candidates, ctx) }
}

/** Finds the first `anyComponent` union failure: a oneOf whose branches disagree on `component`. */
const findComponentUnion = (errors: readonly ErrorObject[]): Segments | undefined => {
  for (const e of errors) {
    if (e.keyword !== "oneOf") continue
    const at = e.instancePath
    const isComponentUnion = errors.some(
      (o) =>
        (o.keyword === "const" && o.instancePath === `${at}/component`) ||
        (o.keyword === "required" &&
          o.instancePath === at &&
          stringParam(o, "missingProperty") === "component")
    )
    if (isComponentUnion) return segmentsOf(at)
  }
  return undefined
}

/**
 * Reduces Ajv `allErrors` output to one VALIDATION_FAILED `{ path, message }` (architecture §3.9, R2).
 * `path` is a JSON Pointer from the root of `message` (for example `/updateComponents/components/3/text`).
 *
 * For a component that matches no `anyComponent` branch, the branch is chosen by its `component`
 * value and re-validated with `options.validateComponent`; the deepest branch error wins. Without a
 * validator the branch cannot be isolated (Ajv schemaPaths are relative to each $ref'd component),
 * so the result is the first deepest error of any branch under that component.
 */
export function toValidationFailed(
  ajvErrors: readonly ErrorObject[],
  message: unknown,
  options: ToValidationFailedOptions = {}
): ValidationFailure {
  const base = findComponentUnion(ajvErrors)
  if (base === undefined) return select(ajvErrors, { message })

  const componentPath = formatPointer([...base, "component"])
  const value = valueAt(message, base)
  if (!isPlainObject(value) || typeof value.component !== "string") {
    return {
      path: componentPath,
      message: 'Missing or invalid property "component"; expected a component name.',
    }
  }
  const name = value.component
  const ctx: Context = { message, base, label: name }

  if (options.validateComponent === undefined) {
    const baseKey = keyOf(base)
    const under = ajvErrors.filter((e) => {
      const segments = segmentsOf(e.instancePath)
      if (!isUnder(segments, base)) return false
      if (e.keyword === "oneOf" && keyOf(segments) === baseKey) return false
      if (e.keyword === "const" && keyOf(segments) === componentPath) return false
      return true
    })
    return select(under, ctx)
  }

  const branch = options.validateComponent(name, value)
  if (branch === undefined) return { path: componentPath, message: `Unknown component "${name}".` }
  if (branch.length === 0) {
    return {
      path: formatPointer(base),
      message: `Component "${name}" does not match exactly one catalog schema.`,
    }
  }
  const rebased = branch.map((e) => ({
    ...e,
    instancePath: formatPointer([...base, ...segmentsOf(e.instancePath)]),
  }))
  return select(rebased, ctx)
}
