/**
 * React contexts and subscription hooks of the renderer (architecture.md §3.1–§3.3; ported from
 * the Omnibus renderer hooks, without `/$client` and `touch`).
 *
 * Every node subscribes to its own definition and to the data paths its props resolve, through
 * `useSyncExternalStore` with identity-cached snapshots. Client state a function reads (locale,
 * theme, time) comes from a `ClientStateSource` instead of a `/$client` data path.
 */
import {
  ARRAY_WILDCARD,
  type BindingMap,
  parsePropPath,
  pathsOfKind,
} from "@tswebui/protocol/bindingMap"
import type {
  ComponentDef,
  ComponentId,
  FunctionDependency,
  JsonValue,
} from "@tswebui/protocol/types"
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react"
import type { AgentCalls } from "../core/agentCalls"
import type { FunctionError, FunctionRegistry, FunctionScope } from "../core/functions/registry"
import { collectDependencies, type ResolveError, readData, resolveDataPath } from "../core/resolve"
import type { ComponentEntry, Surface } from "../core/surface"
import type { Registry } from "./registry"

/** Client-side state that functions may depend on (replaces the Omnibus `/$client` paths). */
export interface ClientStateSource {
  /** Current BCP 47 locale passed to functions (`ctx.locale`). */
  getLocale(): string
  /** Snapshot of one dependency; a different value means it changed. */
  getSnapshot(dep: FunctionDependency): string | number
  /** Observes one dependency; returns an unsubscribe. */
  subscribe(dep: FunctionDependency, listener: () => void): () => void
}

const noop = (): void => {}

/** A client state that never changes. */
export function createStaticClientState(locale = "en-US"): ClientStateSource {
  return {
    getLocale: () => locale,
    getSnapshot: (dep) => (dep === "locale" ? locale : ""),
    subscribe: () => noop,
  }
}

/** What draws the components of one catalog and runs its functions. */
export interface CatalogImplementation {
  readonly registry: Registry
  readonly bindingMap: BindingMap
  readonly functions: FunctionRegistry
}

/**
 * Services shared by every node of a renderer. Its own `registry`, `bindingMap` and `functions`
 * implement every catalog, unless `catalog` tells the catalogs apart.
 */
export interface RendererConfig extends CatalogImplementation {
  /**
   * The implementation of a catalog; undefined for one the renderer does not have. The basic catalog
   * must be there: the fields' own rules call its functions.
   */
  readonly catalog?: (catalogId: string) => CatalogImplementation | undefined
  /** Default: a static `en-US` client state. */
  readonly clientState?: ClientStateSource
  readonly reportFunctionError?: (error: FunctionError) => void
  readonly reportResolveError?: (error: ResolveError) => void
  readonly openUrl?: (url: string) => void
}

/** The config as nodes see it: the client state is always present. */
export interface ResolvedRendererConfig extends RendererConfig {
  readonly clientState: ClientStateSource
}

const DEFAULT_CLIENT_STATE = createStaticClientState()

const RendererContext = createContext<ResolvedRendererConfig | null>(null)

/** Provides the renderer config to every `SurfaceView` below it. */
export function RendererProvider(props: {
  config: RendererConfig
  children?: ReactNode
}): ReactNode {
  const { config, children } = props
  const value = useMemo<ResolvedRendererConfig>(
    () => ({ ...config, clientState: config.clientState ?? DEFAULT_CLIENT_STATE }),
    [config]
  )
  return createElement(RendererContext.Provider, { value }, children)
}

/** The renderer config; throws outside a `RendererProvider`. */
export function useRendererConfig(): ResolvedRendererConfig {
  const config = useContext(RendererContext)
  if (config === null) throw new Error("RendererProvider is missing")
  return config
}

/** The surface being rendered; set by `SurfaceView`. */
export const SurfaceContext = createContext<Surface | null>(null)

/** The surface being rendered; throws outside a `SurfaceView`. */
export function useSurface(): Surface {
  const surface = useContext(SurfaceContext)
  if (surface === null) throw new Error("SurfaceView is missing")
  return surface
}

/** The implementation of a catalog; undefined for "" (a surface without a catalog). */
export function catalogImplementation(
  config: RendererConfig,
  catalogId: string
): CatalogImplementation | undefined {
  if (catalogId === "") return undefined
  return config.catalog === undefined ? config : config.catalog(catalogId)
}

/** Where the function calls of the surface being rendered find their functions. */
export function useFunctionScope(): FunctionScope {
  const config = useRendererConfig()
  const { catalogId } = useSurface()
  return useMemo(
    () => ({
      registry: catalogImplementation(config, catalogId)?.functions,
      catalogs: (id) => catalogImplementation(config, id)?.functions,
    }),
    [config, catalogId]
  )
}

const NO_ANCESTORS: ReadonlySet<ComponentId> = Object.freeze(new Set<ComponentId>())

/** Ids of the components above the current node (cycle guard). */
export const AncestorsContext = createContext<ReadonlySet<ComponentId>>(NO_ANCESTORS)

export function useAncestors(): ReadonlySet<ComponentId> {
  return useContext(AncestorsContext)
}

/** The stored entry of one component, re-rendering when it is upserted. */
export function useComponentEntry(surface: Surface, id: ComponentId): ComponentEntry | undefined {
  const subscribe = useCallback(
    (listener: () => void) => surface.subscribeComponent(id, listener),
    [surface, id]
  )
  const getSnapshot = useCallback(() => surface.getEntry(id), [surface, id])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Lenient read of an absolute pointer: an unaddressable path reads as missing. */
function readLenient(surface: Surface, path: string): JsonValue | undefined {
  try {
    return readData(surface, path)
  } catch {
    return undefined
  }
}

/** Subscribes every path; a path the data model rejects (forbidden segment) is skipped. */
function subscribePaths(
  surface: Surface,
  paths: readonly string[],
  listener: () => void
): () => void {
  const unsubscribes: (() => void)[] = []
  for (const path of paths) {
    try {
      unsubscribes.push(surface.data.subscribe(path, listener))
    } catch {
      // An invalid pointer can never change; resolution reports it.
    }
  }
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe()
  }
}

const EMPTY_VALUES: readonly (JsonValue | undefined)[] = Object.freeze([])

/** Keeps the array identity while the paths have the same content. */
function useStablePaths(paths: readonly string[]): readonly string[] {
  const ref = useRef(paths)
  const prev = ref.current
  if (prev !== paths && (prev.length !== paths.length || prev.some((p, i) => p !== paths[i]))) {
    ref.current = paths
  }
  return ref.current
}

/**
 * Values at `paths`; re-renders only when one of them changes. The snapshot keeps its identity
 * while every value is `===` the previous one (the data model is copy-on-write).
 */
export function useDataSnapshot(
  surface: Surface,
  paths: readonly string[]
): readonly (JsonValue | undefined)[] {
  const stable = useStablePaths(paths)
  const cache = useRef<{
    surface: Surface
    paths: readonly string[]
    values: readonly (JsonValue | undefined)[]
  } | null>(null)
  const subscribe = useCallback(
    (listener: () => void) => subscribePaths(surface, stable, listener),
    [surface, stable]
  )
  const getSnapshot = useCallback(() => {
    if (stable.length === 0) return EMPTY_VALUES
    const values = stable.map((path) => readLenient(surface, path))
    const prev = cache.current
    if (
      prev !== null &&
      prev.surface === surface &&
      prev.paths === stable &&
      prev.values.every((value, i) => value === values[i])
    ) {
      return prev.values
    }
    cache.current = { surface, paths: stable, values }
    return values
  }, [surface, stable])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Length of the array at an absolute pointer; -1 when there is no array. */
export function arrayLengthAt(surface: Surface, path: string): number {
  const value = readLenient(surface, path)
  return Array.isArray(value) ? value.length : -1
}

/**
 * Lengths of the arrays at `paths` (template lists) as one string key. Item edits do not change
 * the key, so the list owner re-renders only when a length changes.
 */
export function useArrayLengths(surface: Surface, paths: readonly string[]): string {
  const stable = useStablePaths(paths)
  const subscribe = useCallback(
    (listener: () => void) => subscribePaths(surface, stable, listener),
    [surface, stable]
  )
  const getSnapshot = useCallback(
    () => stable.map((path) => arrayLengthAt(surface, path)).join(","),
    [surface, stable]
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Where the answers of agent functions (the dependency `agent`) come from. */
export type AgentAnswers = Pick<AgentCalls, "subscribe" | "getVersion">

/** Snapshot key of the client dependencies; changes when one of them changes. */
export function useClientDeps(
  source: ClientStateSource,
  deps: readonly FunctionDependency[],
  agent?: AgentAnswers
): string {
  const key = deps.join(",")
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === "") return noop
      const unsubscribes = (key.split(",") as FunctionDependency[]).map((dep) =>
        dep === "agent" ? (agent?.subscribe(listener) ?? noop) : source.subscribe(dep, listener)
      )
      return () => {
        for (const unsubscribe of unsubscribes) unsubscribe()
      }
    },
    [source, agent, key]
  )
  const getSnapshot = useCallback(
    () =>
      key === ""
        ? ""
        : (key.split(",") as FunctionDependency[])
            .map((dep) => String(dep === "agent" ? agent?.getVersion() : source.getSnapshot(dep)))
            .join("|"),
    [source, agent, key]
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function walkValues(node: unknown, segments: readonly string[], index: number, out: unknown[]) {
  if (index === segments.length) {
    if (node !== undefined) out.push(node)
    return
  }
  const segment = segments[index] as string
  if (segment === ARRAY_WILDCARD) {
    if (Array.isArray(node)) for (const item of node) walkValues(item, segments, index + 1, out)
    return
  }
  if (isPlainObject(node) && Object.hasOwn(node, segment)) {
    walkValues(node[segment], segments, index + 1, out)
  }
}

/** Raw values of `def` at a dot prop path (`*` = every array item). */
export function rawValuesAt(def: ComponentDef, path: string): unknown[] {
  const out: unknown[] = []
  walkValues(def, parsePropPath(path), 0, out)
  return out
}

/** Common props (catalog.md X3) resolved as dynamic even when the binding map omits them. */
export const COMMON_DYNAMIC_PATHS: readonly string[] = Object.freeze([
  "visible",
  "accessibility.label",
  "accessibility.description",
])

/** True for a template child list `{componentId, path}`. */
export function isChildTemplate(value: unknown): value is { componentId: string; path: string } {
  return (
    isPlainObject(value) && typeof value.componentId === "string" && typeof value.path === "string"
  )
}

/** What one node subscribes to. */
export interface NodeDependencies {
  /** Absolute data pointers of the dynamic props (bindings, function arguments). */
  readonly paths: readonly string[]
  /** Client-state dependencies declared by functions. */
  readonly deps: readonly FunctionDependency[]
  /** Absolute array pointers of template child lists (observed by length only). */
  readonly templatePaths: readonly string[]
}

/**
 * Dependencies of a node: every `dynamic` path of the binding map plus the common props; the
 * templates of `children` and of `childList` paths only by their array path. `action`, `checks`
 * and `literal` paths contribute nothing.
 */
export function collectNodeDependencies(
  def: ComponentDef,
  map: BindingMap,
  scope: string,
  functions: FunctionScope
): NodeDependencies {
  const paths = new Set<string>()
  const deps = new Set<FunctionDependency>()
  const dynamic = new Set([...pathsOfKind(map, def.component, "dynamic"), ...COMMON_DYNAMIC_PATHS])
  for (const propPath of dynamic) {
    for (const value of rawValuesAt(def, propPath)) {
      const found = collectDependencies(value, scope, functions)
      for (const path of found.paths) paths.add(path)
      for (const dep of found.deps) deps.add(dep)
    }
  }
  const templatePaths = new Set<string>()
  const listPaths = new Set(["children", ...pathsOfKind(map, def.component, "childList")])
  for (const propPath of listPaths) {
    for (const value of rawValuesAt(def, propPath)) {
      if (isChildTemplate(value)) templatePaths.add(resolveDataPath(value.path, scope))
    }
  }
  return { paths: [...paths], deps: [...deps], templatePaths: [...templatePaths] }
}
