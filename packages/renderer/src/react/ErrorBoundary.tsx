/**
 * Per-component error boundary and render-failure reporting (architecture.md §3.9, AD10, RF11).
 *
 * Every widget sits in an `ErrorBoundary`. A widget that throws renders a compact chip
 * (`⚠ <Component> #id` by default) while its siblings keep rendering, and the failure is reported
 * to the client once per (surface, component, message) as `RENDER_ERROR`. A cycle in the component
 * tree renders the same kind of chip and reports `CYCLE_DETECTED`. A new definition version resets
 * the boundary. The report sink and the chip label come from `RenderErrorProvider`.
 */

import { createGenericErrorMessage, ERROR_CODES } from "@tswebui/protocol/errors"
import type { ComponentId } from "@tswebui/protocol/types"
import { Component, createContext, type ReactNode, use, useEffect, useMemo } from "react"
import type { OutgoingError } from "../core/client"
import type { Surface } from "../core/surface"

/** Code of a render-time failure shown as a chip. */
export type RenderFailureCode = typeof ERROR_CODES.RENDER_ERROR | typeof ERROR_CODES.CYCLE_DETECTED

/** What the chip label is built from. */
export interface RenderFailureInfo {
  readonly code: RenderFailureCode
  /** Component type name, e.g. "Button"; "?" when unknown. */
  readonly component: string
  readonly componentId: ComponentId
  /** The message reported to the client. */
  readonly message: string
}

/** Builds the chip text (injected translator; M04 supplies the localized one). */
export type RenderErrorLabel = (info: RenderFailureInfo) => string

/** Default English label: `⚠ <Component> #id`. */
export const defaultRenderErrorLabel: RenderErrorLabel = ({ component, componentId }) =>
  `⚠ ${component} #${componentId}`

export interface RenderErrorConfig {
  /** Receives each client error message once; default: nothing is sent. */
  readonly report?: (message: OutgoingError) => void
  /** Default: defaultRenderErrorLabel. */
  readonly label?: RenderErrorLabel
}

const RenderErrorContext = createContext<RenderErrorConfig>({})

/** Provides the report sink and the chip label to every node below it. */
export function RenderErrorProvider(
  props: RenderErrorConfig & { children?: ReactNode }
): ReactNode {
  const { report, label, children } = props
  const value = useMemo<RenderErrorConfig>(
    () => ({
      ...(report === undefined ? {} : { report }),
      ...(label === undefined ? {} : { label }),
    }),
    [report, label]
  )
  return <RenderErrorContext value={value}>{children}</RenderErrorContext>
}

/** The current render-error config; `{}` without a provider. */
export function useRenderErrorConfig(): RenderErrorConfig {
  return use(RenderErrorContext)
}

/** Keys already reported, per surface instance (a new surface starts fresh, nothing leaks). */
const reported = new WeakMap<Surface, Set<string>>()

/**
 * Sends the client error message for `info` unless the same (surface, componentId, code, message)
 * was already sent. Returns true when sent (or recorded without a sink).
 */
export function reportRenderFailure(
  surface: Surface,
  info: RenderFailureInfo,
  report: RenderErrorConfig["report"]
): boolean {
  let keys = reported.get(surface)
  if (keys === undefined) {
    keys = new Set()
    reported.set(surface, keys)
  }
  const key = JSON.stringify([info.code, info.componentId, info.message])
  if (keys.has(key)) return false
  keys.add(key)
  report?.(
    createGenericErrorMessage(info.code, surface.id, info.message, {
      componentId: info.componentId,
    })
  )
  return true
}

/** The reported text of a thrown value. */
function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message
  const text = error instanceof Error ? "" : String(error)
  return text === "" ? "Render failed" : text
}

/** The compact inline chip shown instead of a failed widget or a cycle. */
function RenderErrorChip(props: { info: RenderFailureInfo; cycle?: boolean }): ReactNode {
  const { info, cycle = false } = props
  const label = useRenderErrorConfig().label ?? defaultRenderErrorLabel
  return (
    <span
      className="a2ui-error-chip"
      role="note"
      title={info.message}
      data-a2ui-render-error={cycle ? undefined : info.componentId}
      data-a2ui-cycle={cycle ? info.componentId : undefined}
    >
      {label(info)}
    </span>
  )
}

export interface ErrorBoundaryProps {
  readonly surface: Surface
  readonly componentId: ComponentId
  readonly component: string
  /** A changed value clears a caught error (the definition version). */
  readonly resetKey: number
  readonly children?: ReactNode
}

interface ErrorBoundaryState {
  readonly error: { readonly message: string } | null
  readonly resetKey: number
}

interface BoundaryProps extends ErrorBoundaryProps {
  readonly report: RenderErrorConfig["report"]
}

/** The class boundary; the report sink comes in as a prop from `ErrorBoundary`. */
class Boundary extends Component<BoundaryProps, ErrorBoundaryState> {
  constructor(props: BoundaryProps) {
    super(props)
    this.state = { error: null, resetKey: props.resetKey }
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: { message: errorMessage(error) } }
  }

  // A new definition version clears the error in place. A React `key={version}` would remount the
  // widget subtree (losing focus and local state) on every ordinary upsert, so the reset is state.
  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey }
  }

  override componentDidCatch(error: unknown): void {
    const { surface, component, componentId, report } = this.props
    reportRenderFailure(
      surface,
      { code: ERROR_CODES.RENDER_ERROR, component, componentId, message: errorMessage(error) },
      report
    )
  }

  override render(): ReactNode {
    const { error } = this.state
    if (error === null) return this.props.children
    const { component, componentId } = this.props
    return (
      <RenderErrorChip
        info={{ code: ERROR_CODES.RENDER_ERROR, component, componentId, message: error.message }}
      />
    )
  }
}

/** Catches a widget's render error, shows the chip and reports `RENDER_ERROR` once. */
export function ErrorBoundary(props: ErrorBoundaryProps): ReactNode {
  const { report } = useRenderErrorConfig()
  return <Boundary {...props} report={report} />
}

/** The chip for a component that is its own ancestor; reports `CYCLE_DETECTED` once. */
export function CycleChip(props: {
  surface: Surface
  componentId: ComponentId
  component: string
}): ReactNode {
  const { surface, componentId, component } = props
  const { report } = useRenderErrorConfig()
  const info = useMemo<RenderFailureInfo>(
    () => ({
      code: ERROR_CODES.CYCLE_DETECTED,
      component,
      componentId,
      message: `Component cycle: #${componentId} is its own ancestor`,
    }),
    [component, componentId]
  )
  useEffect(() => {
    reportRenderFailure(surface, info, report)
  }, [surface, info, report])
  return <RenderErrorChip info={info} cycle />
}
