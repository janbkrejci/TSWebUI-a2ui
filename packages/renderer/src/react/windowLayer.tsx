/**
 * Window layer (architecture.md §3.8, §7.2, AD8): the DOM element `Window` components portal
 * into. In shell mode it is a layer inside the AppShell content region (registered by
 * `WindowLayerOutlet`); otherwise it is a fixed viewport layer owned by `WindowLayerProvider`.
 * A host embedded in another app uses the layer of that app.
 *
 * Both layers use `pointer-events: none`, so an empty overlay never blocks clicks; a Window sets
 * `pointer-events: auto` on itself. Layout styles only.
 */
import { createContext, type ReactNode, useCallback, useContext, useState } from "react"
import { createPortal } from "react-dom"

type Register = (element: HTMLElement | null) => void

const TargetContext = createContext<HTMLElement | null>(null)
const RegisterContext = createContext<Register | null>(null)

/** DOM element Window components portal into; null until the layer element is mounted. */
export function useWindowLayer(): HTMLElement | null {
  return useContext(TargetContext)
}

/** Portals children into the current window layer; renders null while there is no target. */
export function WindowPortal(props: { readonly children?: ReactNode }): ReactNode {
  const target = useWindowLayer()
  return target === null ? null : createPortal(props.children, target)
}

/**
 * Owns the viewport layer and accepts a content-region layer registered by `WindowLayerOutlet`.
 * The target is the registered region element, else the surrounding layer (with `inherit`), else
 * the viewport element.
 */
export function WindowLayerProvider(props: {
  /** Use the window layer of the surrounding app. */
  readonly inherit?: boolean
  readonly children?: ReactNode
}): ReactNode {
  const outer = useContext(TargetContext)
  const [viewport, setViewport] = useState<HTMLElement | null>(null)
  const [region, setRegion] = useState<HTMLElement | null>(null)
  // A ref callback: called with the element on mount and with null on unmount.
  const register = useCallback<Register>((element) => setRegion(element), [])
  return (
    <RegisterContext value={register}>
      <TargetContext value={region ?? (props.inherit === true ? outer : null) ?? viewport}>
        {props.children}
        <div
          data-a2ui-window-layer="viewport"
          style={{ position: "fixed", inset: 0, pointerEvents: "none" }}
          ref={setViewport}
        />
      </TargetContext>
    </RegisterContext>
  )
}

/**
 * Rendered by AppShell inside its content region (which must be `position: relative`):
 * registers an absolutely positioned layer there. Renders nothing without a registration.
 */
export function WindowLayerOutlet(): ReactNode {
  const register = useContext(RegisterContext)
  if (register === null) return null
  return (
    <div
      data-a2ui-window-layer="region"
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      ref={register}
    />
  )
}

/** Disables the outlet registration below it when `enabled` is false (stacked content surfaces). */
export function WindowLayerOutletScope(props: {
  readonly enabled: boolean
  readonly children?: ReactNode
}): ReactNode {
  if (props.enabled) return props.children
  return <RegisterContext value={null}>{props.children}</RegisterContext>
}
