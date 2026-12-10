import type {
  Action,
  CheckRule,
  ChildList,
  ChildTemplate,
  ComponentDef,
  ComponentId,
  DataBinding,
  FunctionCall,
  JsonValue,
  Metadata,
} from "@tswebui/protocol/types"
import type { ReactNode } from "react"
import type { CheckFailure } from "../core/checks"

/** Options for {@link WidgetApi.dispatch}. */
export interface DispatchOptions {
  /** Scope used to resolve the action context (item actions); defaults to the node scope. */
  scope?: string
  /** A queued, not yet sent action with the same key is replaced (Table query typing, Slider). */
  coalesceKey?: string
  /** Component-provided context keys (catalog X5); they win on key conflicts. */
  context?: Record<string, JsonValue>
  /** Sent with an event action as `action.metadata`. */
  metadata?: Metadata
}

/** Options for {@link WidgetApi.renderChild}. */
export interface RenderChildOptions {
  /** Scope of the child, e.g. the absolute item path for template items. */
  scope?: string
  /** React key of the rendered child. */
  key?: string
}

/** Validation state of a Checkable component (checks engine, architecture §3.6). */
export interface WidgetValidation {
  /**
   * Messages of the failing checks of severity `error`, in order. A failure without a message
   * (a rule without `message` whose function returns none) contributes "".
   */
  errors: string[]
  /**
   * Every failing check's result in rule order, `warning` and `info` included.
   * Warnings and info never block.
   */
  results: readonly CheckFailure[]
  /** True when no check fails. */
  valid: boolean
  /** True when errors should be shown (after blur or a submit attempt). */
  visible: boolean
  /** Marks the component as touched, so its errors become visible. */
  touch(): void
}

/** The API a component implementation receives from the renderer (architecture §3.3). */
export interface WidgetApi {
  /** Id of the surface the component belongs to. */
  surfaceId: string
  /** Id of the component definition. */
  componentId: string
  /** '' at top level or the absolute item path, e.g. '/orders/rows/3'. */
  scope: string
  /** True when the prop is a DataBinding, so writes will land. */
  isBound(prop: string): boolean
  /** Two-way write, local only; undefined removes the value; no-op when the prop is a literal. */
  write(prop: string, value: JsonValue | undefined): void
  /** Dispatches an action; settles after the server answer has been applied (Omnibus behaviour). */
  dispatch(action: Action | undefined, opts?: DispatchOptions): Promise<void>
  /** Renders one child component by id. */
  renderChild(id: ComponentId, opts?: RenderChildOptions): ReactNode
  /** Renders a child list: explicit ids or a template over a data array. */
  renderChildren(list: ChildList | undefined): ReactNode[]
  /** Validation state from the checks engine. */
  validation: WidgetValidation
  /** Resolves nested dynamic values outside the binding map. */
  resolve<T = JsonValue>(value: unknown, scope?: string): T
  /** Scoped data model read, escape hatch. */
  data(path: string): JsonValue | undefined
}

/** Props kept as they are on the wire: resolved at dispatch, by the checks engine or by rendering. */
export type RawProp = Action | ChildList | ChildTemplate | CheckRule | ComponentId

/** Resolution of one prop value type: Dynamic* become their literal part or undefined. */
export type ResolvedValue<V> = DataBinding extends V
  ? Exclude<V, DataBinding | FunctionCall> | undefined
  : ResolvedNonDynamic<V>

/** Resolution of a non-dynamic value: raw props stay, arrays and objects resolve recursively. */
export type ResolvedNonDynamic<V> = V extends RawProp
  ? V
  : V extends readonly (infer E)[]
    ? ResolvedValue<E>[]
    : V extends object
      ? ResolvedProps<V>
      : V

/** Component props with every dynamic value resolved (AD11). */
export type ResolvedProps<T> = { [K in keyof T]: ResolvedValue<T[K]> }

/** Props passed to a component implementation. */
export interface WidgetProps<P = Record<string, unknown>> {
  /** The raw component definition. */
  def: ComponentDef
  /** Props with all dynamic values resolved via the binding map (AD11). */
  props: ResolvedProps<P>
  /** Renderer API for the component. */
  api: WidgetApi
  /** Pre-rendered children (from `children` ids or a template). */
  children?: ReactNode
}

/** A component implementation. */
export type WidgetImpl<P = Record<string, unknown>> = (props: WidgetProps<P>) => ReactNode
