/**
 * Surface placement (architecture.md §3.8, §7.2, AD8). Once a surface has its `root`, it is
 * classified: a root `AppShell` makes it the shell (the most recently created one wins); every
 * other surface is content.
 *
 * - Shell mode: the shell fills the viewport; content surfaces stack, in creation order, inside
 *   the AppShell content region where AppShell renders `ShellContentSlot`.
 * - Plain mode (no shell): all content surfaces stack in creation order.
 *
 * Landmarks: a top-level host owns the page's main landmark. Plain mode renders the stack in a
 * `<main>` that starts with the host `heading`; in shell mode AppShell renders its content region
 * as `<main>` and puts `ShellHeadingSlot` first. An `embedded` host lives inside a page that owns
 * the landmarks (the gallery): plain mode uses a `div`, AppShell a `div` (`useShellEmbedded`), the
 * heading is not rendered, and windows open in the page's window layer.
 *
 * Deleting the shell returns to the previous shell or to plain mode. Content surfaces remount
 * when the mode switches, because their parent changes. Layout styles only.
 */
import { ROOT_COMPONENT_ID } from "@tswebui/protocol/integrity"
import type { ComponentId } from "@tswebui/protocol/types"
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useRef,
  useSyncExternalStore,
} from "react"
import type { Surface } from "../core/surface"
import type { SurfaceStore } from "../core/surfaceStore"
import { useOptionalA2UIClient } from "./clientContext"
import { AncestorsContext } from "./hooks"
import { SurfaceView } from "./SurfaceView"
import { WindowLayerOutlet, WindowLayerOutletScope, WindowLayerProvider } from "./windowLayer"

/** Where a surface is placed. */
export type SurfacePlacement = "shell" | "content"

/** Root component type that makes a surface the shell. */
export const SHELL_ROOT_COMPONENT = "AppShell"

export interface SurfaceClassification {
  /** The latest-created surface whose root is `AppShell`. */
  readonly shell: Surface | undefined
  /** Every other surface with a root, in creation order (older shells included). */
  readonly content: readonly Surface[]
}

const rootTypeOf = (surface: Surface): string | undefined =>
  surface.getComponent(ROOT_COMPONENT_ID)?.component

/** Pure classification; surfaces without a root are left out of both lists (pending). */
export function classifySurfaces(surfaces: readonly Surface[]): SurfaceClassification {
  let shell: Surface | undefined
  for (const surface of surfaces) {
    if (rootTypeOf(surface) === SHELL_ROOT_COMPONENT) shell = surface
  }
  const content = surfaces.filter((surface) => surface !== shell && surface.hasRoot)
  return { shell, content }
}

const classificationKey = (surfaces: readonly Surface[]): string =>
  surfaces.map((surface) => `${surface.id}:${rootTypeOf(surface) ?? "-"}`).join("|")

/** Reactive classification of a store: follows the surface list and every surface's root. */
export function useSurfaceClassification(store: SurfaceStore): SurfaceClassification {
  const cache = useRef<{
    store: SurfaceStore
    list: readonly Surface[]
    key: string
    value: SurfaceClassification
  } | null>(null)
  const subscribe = useCallback(
    (listener: () => void) => {
      const roots = new Map<Surface, () => void>()
      const sync = (): void => {
        const live = new Set(store.list())
        for (const [surface, unsubscribe] of roots) {
          if (!live.has(surface)) {
            unsubscribe()
            roots.delete(surface)
          }
        }
        for (const surface of live) {
          if (!roots.has(surface)) {
            roots.set(surface, surface.subscribeComponent(ROOT_COMPONENT_ID, listener))
          }
        }
      }
      sync()
      const unsubscribeStore = store.subscribe(() => {
        sync()
        listener()
      })
      return () => {
        unsubscribeStore()
        for (const unsubscribe of roots.values()) unsubscribe()
        roots.clear()
      }
    },
    [store]
  )
  const getSnapshot = useCallback(() => {
    const list = store.list()
    const key = classificationKey(list)
    const prev = cache.current
    if (prev !== null && prev.store === store && prev.list === list && prev.key === key) {
      return prev.value
    }
    const value = classifySurfaces(list)
    cache.current = { store, list, key, value }
    return value
  }, [store])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

interface ShellSlotValue {
  readonly content: readonly Surface[]
  readonly heading: ReactNode
}

const ShellSlotContext = createContext<ShellSlotValue | null>(null)

/** True inside an embedded ShellHost (the page owns the landmarks). */
const ShellEmbeddedContext = createContext(false)

/** True inside an embedded `ShellHost`: the shell must not render page landmarks such as `main`. */
export function useShellEmbedded(): boolean {
  return useContext(ShellEmbeddedContext)
}

/**
 * Rendered by AppShell as the first child of its main landmark: the host `heading` in ShellHost
 * shell mode. Renders nothing outside shell mode, in content surfaces, or in an embedded host.
 */
export function ShellHeadingSlot(): ReactNode {
  const slot = useContext(ShellSlotContext)
  return slot === null ? null : slot.heading
}

const NO_ANCESTORS: ReadonlySet<ComponentId> = Object.freeze(new Set<ComponentId>())

/**
 * One stacked content surface; it can neither render a slot nor register the window layer. It
 * starts a fresh ancestor set, because inside the shell it sits below the shell's own nodes.
 */
function ContentSurface({ surface }: { readonly surface: Surface }): ReactNode {
  return (
    <ShellSlotContext value={null}>
      <AncestorsContext value={NO_ANCESTORS}>
        <WindowLayerOutletScope enabled={false}>
          <div data-a2ui-surface={surface.id} data-a2ui-placement="content">
            <SurfaceView surface={surface} />
          </div>
        </WindowLayerOutletScope>
      </AncestorsContext>
    </ShellSlotContext>
  )
}

/**
 * Rendered by AppShell in its content region after its own content: the stacked content
 * surfaces plus the window layer outlet. Renders nothing outside ShellHost shell mode.
 */
export function ShellContentSlot(): ReactNode {
  const slot = useContext(ShellSlotContext)
  if (slot === null) return null
  return (
    <>
      <div
        data-a2ui-shell-slot=""
        style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
      >
        {slot.content.map((surface) => (
          <ContentSurface key={surface.id} surface={surface} />
        ))}
      </div>
      <WindowLayerOutlet />
    </>
  )
}

export interface ShellHostProps {
  /** Default: the store of the client from `A2UIClientProvider`. */
  readonly store?: SurfaceStore
  /**
   * The host lives inside a page that owns the landmarks (the gallery): no `main` is rendered and
   * `heading` is ignored; windows open in the surrounding window layer. Default `false`.
   */
  readonly embedded?: boolean
  /** Page heading for assistive tech, the first child of the page's main landmark. */
  readonly heading?: ReactNode
}

/** Places every surface of the store: shell mode with an AppShell surface, plain mode otherwise. */
export function ShellHost(props: ShellHostProps): ReactNode {
  const client = useOptionalA2UIClient()
  const store = props.store ?? client?.store
  if (store === undefined) throw new Error("ShellHost needs a store or an A2UIClientProvider")
  const embedded = props.embedded ?? false
  return (
    <ShellEmbeddedContext value={embedded}>
      <ShellHostView store={store} embedded={embedded} heading={embedded ? null : props.heading} />
    </ShellEmbeddedContext>
  )
}

const PLAIN_STYLE = { display: "flex", flexDirection: "column" } as const

function ShellHostView({
  store,
  embedded,
  heading,
}: {
  readonly store: SurfaceStore
  readonly embedded: boolean
  readonly heading: ReactNode
}): ReactNode {
  const { shell, content } = useSurfaceClassification(store)
  const stack = content.map((surface) => <ContentSurface key={surface.id} surface={surface} />)
  return (
    <WindowLayerProvider inherit={embedded}>
      {shell === undefined ? (
        embedded ? (
          <div data-a2ui-placement="plain" style={PLAIN_STYLE}>
            {stack}
          </div>
        ) : (
          <main data-a2ui-placement="plain" style={PLAIN_STYLE}>
            {heading}
            {stack}
          </main>
        )
      ) : (
        <ShellSlotContext value={{ content, heading: heading ?? null }}>
          <div
            key={shell.id}
            data-a2ui-surface={shell.id}
            data-a2ui-placement="shell"
            style={{
              position: "fixed",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <SurfaceView surface={shell} />
          </div>
        </ShellSlotContext>
      )}
    </WindowLayerProvider>
  )
}
