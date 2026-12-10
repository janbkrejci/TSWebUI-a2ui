/**
 * Which catalog a component and a function call belong to (protocol §"Catalog resolution", VD9): the
 * catalog they name, else the surface's. There is no fallback. Shared by the validator and the
 * renderer, so it loads no schema.
 */
import { PROTOCOL_VERSION } from "./constants"
import { formatPointer } from "./pointer"
import { type FunctionCall, isFunctionCall } from "./types"

/** A surface as catalog resolution sees it. */
export interface CatalogScope {
  readonly surfaceId: string
  /** The surface's `catalogId`; "" when it names none. */
  readonly catalogId: string
  /** True for a supported catalog. */
  has(catalogId: string): boolean
}

/** The catalog something belongs to, or why there is none. */
export type CatalogResolution =
  | { readonly catalogId: string; readonly problem?: undefined }
  | { readonly catalogId?: undefined; readonly problem: string }

/** A failed resolution at `path`, a JSON Pointer relative to the component list. */
export interface CatalogProblem {
  readonly path: string
  readonly message: string
}

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** True for a system function (`@index`): it belongs to no catalog. */
export const isSystemCall = (call: FunctionCall): boolean => call["@call"].startsWith("@")

const noDefault = (what: string, scope: CatalogScope): CatalogResolution => ({
  problem: `${what} names no catalog and surface '${scope.surfaceId}' has no default catalogId.`,
})

/** The catalog of a component in wire form. */
export function catalogOfComponent(
  component: { readonly [key: string]: unknown },
  scope: CatalogScope
): CatalogResolution {
  const own = component["@catalogId"]
  const catalogId = typeof own === "string" ? own : scope.catalogId
  if (typeof own !== "string" && catalogId === "") {
    return noDefault(`Component '${String(component.component)}'`, scope)
  }
  return scope.has(catalogId)
    ? { catalogId }
    : { problem: `Catalog '${catalogId}' is not supported by surface '${scope.surfaceId}'.` }
}

/**
 * The catalog of a function call; never that of the component or the call around it. Not for system
 * functions.
 */
export function catalogOfCall(call: FunctionCall, scope: CatalogScope): CatalogResolution {
  const catalogId = call.catalogId ?? scope.catalogId
  if (call.catalogId === undefined && catalogId === "") {
    return noDefault(`Function '${call["@call"]}'`, scope)
  }
  return scope.has(catalogId) ? { catalogId } : { problem: `Catalog not found: ${catalogId}` }
}

/** A function call and where it is. */
export interface CallAt {
  readonly call: FunctionCall
  readonly path: readonly string[]
}

/** Every function call in a wire value, calls in arguments included, outer ones first. */
export function* callsIn(value: unknown, path: readonly string[] = []): Generator<CallAt> {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) yield* callsIn(item, [...path, String(i)])
    return
  }
  if (!isRecord(value)) return
  if (isFunctionCall(value)) yield { call: value, path }
  for (const [key, item] of Object.entries(value)) {
    // `@metadata` holds free data, never a call.
    if (key !== "@metadata") yield* callsIn(item, [...path, key])
  }
}

/** The first component or call of raw wire components whose catalog cannot be resolved. */
export function catalogProblem(
  components: readonly unknown[],
  scope: CatalogScope
): CatalogProblem | undefined {
  for (const [i, component] of components.entries()) {
    if (!isRecord(component)) continue
    const { problem } = catalogOfComponent(component, scope)
    if (problem !== undefined) return { path: `/${i}`, message: problem }
    for (const { call, path } of callsIn(component)) {
      if (isSystemCall(call)) continue
      const found = catalogOfCall(call, scope)
      if (found.problem !== undefined) {
        return { path: formatPointer([String(i), ...path]), message: found.problem }
      }
    }
  }
  return undefined
}

/** Throws when a catalog is written for another protocol version than the surfaces. */
export function checkCatalogVersions(
  catalogs: Iterable<{ readonly catalogId: string; readonly protocolVersion?: unknown }>
): void {
  for (const { catalogId, protocolVersion = PROTOCOL_VERSION } of catalogs) {
    if (protocolVersion !== PROTOCOL_VERSION) {
      throw new Error(
        `Protocol version mismatch: cannot mix catalog '${catalogId}' (${String(protocolVersion)}) with surface version ${PROTOCOL_VERSION}.`
      )
    }
  }
}
