/**
 * All live surfaces and the application of the four server messages (architecture.md §1.3,
 * §3.1 store row, §3.8; ported from the Omnibus `SurfaceStore`).
 *
 * `apply` is atomic per message: a message that throws a `SurfaceStoreError` leaves the store
 * unchanged. It reads the envelope defensively but performs only the structural checks the store
 * needs to stay consistent; full schema and catalog validation runs before it.
 * DOM-free and React-free.
 */
import { type CatalogScope, catalogProblem } from "@tswebui/protocol/catalogs"
import { type A2uiErrorCode, ERROR_CODES } from "@tswebui/protocol/errors"
import { formatPointer, PointerError, parsePointer } from "@tswebui/protocol/pointer"
import {
  AGENT_TO_RENDERER_KINDS,
  type AgentToRendererKind,
  type JsonObject,
  type JsonValue,
} from "@tswebui/protocol/types"
import { unsupportedVersion } from "@tswebui/protocol/version"
import { normalizeComponent } from "./dialect"
import { type ComponentInput, dispatchListeners, Surface } from "./surface"

/** Error category, matching the official conformance suite's categories. */
export type SurfaceErrorCategory = "IntegrityError" | "CatalogError" | "ValidationError"

export interface SurfaceStoreErrorInit {
  readonly category: SurfaceErrorCategory
  readonly code: A2uiErrorCode
  readonly message: string
  readonly surfaceId?: string
  /** JSON Pointer into the message, for VALIDATION_FAILED. */
  readonly path?: string
}

/** A message the store rejected; the store state is unchanged. */
export class SurfaceStoreError extends Error {
  override readonly name = "SurfaceStoreError"
  readonly category: SurfaceErrorCategory
  readonly code: A2uiErrorCode
  readonly surfaceId: string | undefined
  readonly path: string | undefined

  constructor(init: SurfaceStoreErrorInit) {
    super(init.message)
    this.category = init.category
    this.code = init.code
    this.surfaceId = init.surfaceId
    this.path = init.path
  }
}

export interface SurfaceStoreOptions {
  /**
   * catalogIds a surface, a component and a function call may name. Another id is
   * CATALOG_NOT_SUPPORTED on `createSurface` and CATALOG_NOT_FOUND on the others.
   */
  readonly supportedCatalogIds: Iterable<string>
}

/** What one applied message changed. */
export interface ApplyResult {
  readonly kind: SurfaceMessageKind
  readonly surfaceId: string
  /** Upserted component ids (updateComponents). */
  readonly touchedComponents?: readonly string[]
  /** Normalized data path, default `/` (updateDataModel). */
  readonly dataPath?: string
}

/** Called when the surface list changes or a surface's `root` first appears. */
export type StoreListener = () => void

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Message kinds the store applies; the function calls are A2UIClient's (VD7). */
export const SURFACE_MESSAGE_KINDS = [
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
] as const satisfies readonly AgentToRendererKind[]

/** A message kind the store applies. */
export type SurfaceMessageKind = (typeof SURFACE_MESSAGE_KINDS)[number]

const isSurfaceKind = (kind: AgentToRendererKind): boolean =>
  (SURFACE_MESSAGE_KINDS as readonly string[]).includes(kind)

/** Function calls and their answers: they change no surface. */
export const RPC_MESSAGE_KINDS = AGENT_TO_RENDERER_KINDS.filter((kind) => !isSurfaceKind(kind))

/** A UAX #31-style identifier (ASCII subset is enough for the keys of `extensions`). */
const IDENTIFIER_RE = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u

const invalidMessage = (message: string): SurfaceStoreError =>
  new SurfaceStoreError({ category: "ValidationError", code: ERROR_CODES.INVALID_MESSAGE, message })

const validationFailed = (path: string, message: string, surfaceId?: string): SurfaceStoreError =>
  new SurfaceStoreError({
    category: "ValidationError",
    code: ERROR_CODES.VALIDATION_FAILED,
    message,
    path,
    surfaceId,
  })

const surfaceNotFound = (surfaceId: string): SurfaceStoreError =>
  new SurfaceStoreError({
    category: "IntegrityError",
    code: ERROR_CODES.SURFACE_NOT_FOUND,
    message: `Surface not found for message: ${surfaceId}`,
    surfaceId,
  })

/**
 * The surface's `metadata` and a component's `@metadata`: an object holding only `extensions`, an object whose keys are
 * identifiers. Returns the failing message, or undefined when valid.
 */
function metadataProblem(value: unknown, what: string): string | undefined {
  if (!isObject(value)) return `${what} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "extensions") return `${what} may only hold 'extensions', got '${key}'`
  }
  const extensions = value.extensions
  if (extensions === undefined) return undefined
  if (!isObject(extensions)) return `${what}.extensions must be an object`
  for (const key of Object.keys(extensions)) {
    if (!IDENTIFIER_RE.test(key)) return `${what}.extensions key '${key}' is not an identifier`
  }
  return undefined
}

/** Reads the envelope: version, exactly one message kind, an object payload with a string surfaceId. */
function readEnvelope(message: unknown): {
  kind: SurfaceMessageKind
  payload: Obj
  surfaceId: string
} {
  if (!isObject(message) || !("version" in message)) {
    throw invalidMessage("Missing required version field")
  }
  const unsupported = unsupportedVersion(message)
  if (unsupported !== undefined) throw validationFailed("/version", unsupported)
  const kinds = SURFACE_MESSAGE_KINDS.filter((kind) => Object.hasOwn(message, kind))
  if (kinds.length > 1) throw invalidMessage("Message contains multiple conflicting update actions")
  const [kind] = kinds
  if (kind === undefined) {
    const rpc = RPC_MESSAGE_KINDS.find((key) => Object.hasOwn(message, key))
    if (rpc !== undefined) throw invalidMessage(`'${rpc}' is not a surface message`)
    const other = Object.keys(message).find((key) => key !== "version")
    if (other !== undefined) {
      throw invalidMessage(
        `action '${other}' is not supported in protocol version ${String(message.version)}`
      )
    }
    throw invalidMessage("Message contains no update action")
  }
  const payload = message[kind]
  if (!isObject(payload)) throw validationFailed(`/${kind}`, `${kind} must be an object`)
  const surfaceId = payload.surfaceId
  if (typeof surfaceId !== "string") {
    throw validationFailed(`/${kind}/surfaceId`, "surfaceId must be a string")
  }
  return { kind, payload, surfaceId }
}

/** Live surfaces in creation order plus the message application. */
export class SurfaceStore {
  readonly #supported: ReadonlySet<string>
  readonly #surfaces = new Map<string, Surface>()
  readonly #listeners = new Set<StoreListener>()
  #listCache: readonly Surface[] | undefined

  constructor(options: SurfaceStoreOptions) {
    this.#supported = new Set(options.supportedCatalogIds)
  }

  /** Surfaces in creation order; the array identity changes only on create, delete or reset. */
  list(): readonly Surface[] {
    this.#listCache ??= [...this.#surfaces.values()]
    return this.#listCache
  }

  get(id: string): Surface | undefined {
    return this.#surfaces.get(id)
  }

  /** Observes the surface list and root appearance; returns an idempotent unsubscribe. */
  subscribe(listener: StoreListener): () => void {
    // A wrapper keeps two subscriptions of the same function independent.
    const wrapper: StoreListener = () => listener()
    this.#listeners.add(wrapper)
    return () => {
      this.#listeners.delete(wrapper)
    }
  }

  /** Drops every surface (transport reset, §3.6); notifies when there was any. */
  reset(): void {
    if (this.#surfaces.size === 0) return
    this.#surfaces.clear()
    this.#listCache = undefined
    this.#notify()
  }

  /**
   * Applies one server message. Atomic: on a `SurfaceStoreError` nothing changed. Errors thrown
   * by listeners propagate after the change was committed.
   *
   * @throws {SurfaceStoreError} for a message the store cannot apply.
   */
  apply(message: unknown): ApplyResult {
    const { kind, payload, surfaceId } = readEnvelope(message)
    switch (kind) {
      case "createSurface":
        return this.#create(payload, surfaceId)
      case "updateComponents":
        return this.#updateComponents(payload, surfaceId)
      case "updateDataModel":
        return this.#updateDataModel(payload, surfaceId)
      case "deleteSurface":
        return this.#delete(surfaceId)
    }
  }

  /**
   * `createSurface`: `catalogId` is optional (without it every component and function call names its
   * own), `theme` is refused, `metadata` is kept, and the inline `components` and `dataModel` apply in the same
   * atomic step: everything is checked before the surface exists.
   */
  #create(payload: Obj, surfaceId: string): ApplyResult {
    const { catalogId, theme, sendDataModel, components, dataModel, metadata } = payload
    if (catalogId !== undefined && typeof catalogId !== "string") {
      throw validationFailed(
        "/createSurface/catalogId",
        "createSurface.catalogId must be a string",
        surfaceId
      )
    }
    if (theme !== undefined) {
      throw validationFailed(
        "/createSurface/theme",
        "createSurface.theme is not part of A2UI 1.0",
        surfaceId
      )
    }
    if (sendDataModel !== undefined && typeof sendDataModel !== "boolean") {
      throw validationFailed(
        "/createSurface/sendDataModel",
        "createSurface.sendDataModel must be a boolean",
        surfaceId
      )
    }
    if (components !== undefined && !Array.isArray(components)) {
      throw validationFailed(
        "/createSurface/components",
        "createSurface.components must be an array",
        surfaceId
      )
    }
    if (dataModel !== undefined && !isObject(dataModel)) {
      throw validationFailed(
        "/createSurface/dataModel",
        "createSurface.dataModel must be an object",
        surfaceId
      )
    }
    if (metadata !== undefined) {
      const problem = metadataProblem(metadata, "createSurface.metadata")
      if (problem !== undefined)
        throw validationFailed("/createSurface/metadata", problem, surfaceId)
    }
    // Uniqueness holds among active surfaces only: a deleted id may be created again.
    if (this.#surfaces.has(surfaceId)) {
      throw new SurfaceStoreError({
        category: "IntegrityError",
        code: ERROR_CODES.SURFACE_EXISTS,
        message: `Surface ${surfaceId} already exists`,
        surfaceId,
      })
    }
    if (catalogId !== undefined && !this.#supported.has(catalogId)) {
      throw new SurfaceStoreError({
        category: "CatalogError",
        code: ERROR_CODES.CATALOG_NOT_SUPPORTED,
        message: `Catalog not found: ${catalogId}`,
        surfaceId,
      })
    }
    const inputs =
      components === undefined
        ? []
        : this.#checkComponents(
            components,
            "/createSurface/components",
            { surfaceId, catalogId: catalogId ?? "" },
            () => false
          )
    const surface = new Surface({
      id: surfaceId,
      catalogId: catalogId ?? "",
      sendDataModel,
      // A received message is plain JSON, so an object is a JSON object.
      ...(metadata === undefined ? {} : { metadata: metadata as JsonObject }),
    })
    if (dataModel !== undefined) surface.data.set("/", dataModel as JsonObject)
    if (inputs.length > 0) surface.upsertComponents(inputs)
    this.#surfaces.set(surfaceId, surface)
    this.#listCache = undefined
    this.#notify()
    return {
      kind: "createSurface",
      surfaceId,
      ...(inputs.length > 0 ? { touchedComponents: surface.componentIds() } : {}),
    }
  }

  /** `checkComponents`, and every component and function call has a supported catalog. */
  #checkComponents(
    components: readonly unknown[],
    at: string,
    surface: Pick<CatalogScope, "surfaceId" | "catalogId">,
    exists: (id: string) => boolean
  ): ComponentInput[] {
    const inputs = checkComponents(components, at, surface.surfaceId, exists)
    const problem = catalogProblem(components, {
      ...surface,
      has: (id) => this.#supported.has(id),
    })
    if (problem !== undefined) {
      throw new SurfaceStoreError({
        category: "CatalogError",
        code: ERROR_CODES.CATALOG_NOT_FOUND,
        message: problem.message,
        surfaceId: surface.surfaceId,
        path: `${at}${problem.path}`,
      })
    }
    return inputs
  }

  #updateComponents(payload: Obj, surfaceId: string): ApplyResult {
    const surface = this.#surfaces.get(surfaceId)
    if (surface === undefined) throw surfaceNotFound(surfaceId)
    const components = payload.components
    if (!Array.isArray(components)) {
      throw validationFailed(
        "/updateComponents/components",
        "updateComponents.components must be an array",
        surfaceId
      )
    }
    // Check every entry before mutating anything, so a bad entry rejects the whole message.
    const defs = this.#checkComponents(
      components,
      "/updateComponents/components",
      { surfaceId, catalogId: surface.catalogId },
      (id) => surface.getComponent(id) !== undefined
    )
    const { touched, rootAppeared } = surface.upsertComponents(defs)
    // Root appearance changes how the shell classifies the surface (§3.8).
    if (rootAppeared) this.#notify()
    return { kind: "updateComponents", surfaceId, touchedComponents: touched }
  }

  #updateDataModel(payload: Obj, surfaceId: string): ApplyResult {
    const surface = this.#surfaces.get(surfaceId)
    if (surface === undefined) throw surfaceNotFound(surfaceId)
    const path = payload.path ?? "/"
    if (typeof path !== "string") {
      throw validationFailed(
        "/updateDataModel/path",
        "updateDataModel.path must be a string",
        surfaceId
      )
    }
    const value = payload.value
    if (!Object.hasOwn(payload, "value")) {
      throw validationFailed(
        "/updateDataModel/value",
        "updateDataModel.value is required",
        surfaceId
      )
    }
    try {
      // `null` deletes the path (the root path resets the model to {}); any other value is set.
      // A received message is plain JSON, so a present value is a JSON value.
      if (value === null) surface.data.delete(path)
      else surface.data.set(path, value as JsonValue)
    } catch (error) {
      // DataModel is atomic on a PointerError; listener errors propagate unwrapped.
      if (error instanceof PointerError) {
        throw validationFailed("/updateDataModel/path", error.message, surfaceId)
      }
      throw error
    }
    return { kind: "updateDataModel", surfaceId, dataPath: formatPointer(parsePointer(path)) }
  }

  #delete(surfaceId: string): ApplyResult {
    // Deleting an unknown surface is a safe no-op.
    if (this.#surfaces.delete(surfaceId)) {
      this.#listCache = undefined
      this.#notify()
    }
    return { kind: "deleteSurface", surfaceId }
  }

  #notify(): void {
    dispatchListeners(
      [...this.#listeners],
      (listener) => this.#listeners.has(listener),
      "Store listeners failed"
    )
  }
}

/**
 * Checks component entries (an `id` and a `component` string each, and `@metadata`) and
 * returns them in the internal shape, the original kept as `wire`. Throws on the first bad
 * entry, so nothing is applied.
 */
function checkComponents(
  components: readonly unknown[],
  at: string,
  surfaceId: string,
  exists: (id: string) => boolean
): ComponentInput[] {
  return components.map((entry: unknown, index) => {
    if (!isObject(entry) || typeof entry.id !== "string") {
      throw validationFailed(
        `${at}/${index}/id`,
        `Component at index ${index} is missing an 'id'`,
        surfaceId
      )
    }
    if (typeof entry.component !== "string") {
      const verb = exists(entry.id) ? "update" : "create"
      throw validationFailed(
        `${at}/${index}/component`,
        `Cannot ${verb} component ${entry.id} without a type`,
        surfaceId
      )
    }
    if (entry["@metadata"] !== undefined) {
      const problem = metadataProblem(entry["@metadata"], "@metadata")
      if (problem !== undefined) {
        throw validationFailed(`${at}/${index}/@metadata`, problem, surfaceId)
      }
    }
    if (Object.hasOwn(entry, "@catalogId") && typeof entry["@catalogId"] !== "string") {
      throw validationFailed(`${at}/${index}/@catalogId`, "@catalogId must be a string", surfaceId)
    }
    // A received message is plain JSON, so the entry is a JSON object.
    return { def: normalizeComponent(entry), wire: entry as JsonObject }
  })
}
