/**
 * One rendered component node (architecture.md §3.1–§3.3, §3.6, §3.7; ported from the Omnibus
 * `renderer/Renderer.tsx` `ComponentNode`, without `/$client`).
 *
 * A node subscribes to its own definition, to the data paths of its dynamic props and to the
 * client state its functions declare, resolves its props through the binding map (AD11) and
 * renders its children by id or by template (RF7). A missing child renders a `#id?` placeholder
 * (progressive render), a cycle renders an error chip and reports CYCLE_DETECTED, `visible: false`
 * renders nothing (X3, RF11). Each widget sits in an ErrorBoundary (§3.9). Its WidgetApi (`widgetApi.ts`) writes
 * bound props, dispatches actions in the node or item scope and exposes the checks validation.
 */

import { type BindingMap, pathsOfKind } from "@tswebui/protocol/bindingMap"
import { type ChildList, type ComponentDef, type ComponentId } from "@tswebui/protocol/types"
import { memo, type ReactNode, useMemo } from "react"
import type { AgentCalls } from "../core/agentCalls"
import type { FunctionScope } from "../core/functions/registry"
import {
  type ResolveContext,
  type ResolvedProps,
  resolveDataPath,
  resolveDynamic,
  resolveProps,
} from "../core/resolve"
import type { Surface } from "../core/surface"
import { CycleChip, ErrorBoundary } from "./ErrorBoundary"
import {
  AncestorsContext,
  arrayLengthAt,
  catalogImplementation,
  collectNodeDependencies,
  isChildTemplate,
  type NodeDependencies,
  type ResolvedRendererConfig,
  useAncestors,
  useArrayLengths,
  useClientDeps,
  useComponentEntry,
  useDataSnapshot,
  useFunctionScope,
  useRendererConfig,
  useSurface,
} from "./hooks"
import type { WidgetApi } from "./types"
import { createWidgetApi, useNodeValidation, useWidgetActions } from "./widgetApi"

export {
  CycleChip,
  defaultRenderErrorLabel,
  ErrorBoundary,
  type ErrorBoundaryProps,
  type RenderErrorConfig,
  type RenderErrorLabel,
  RenderErrorProvider,
  type RenderFailureCode,
  type RenderFailureInfo,
  reportRenderFailure,
  useRenderErrorConfig,
} from "./ErrorBoundary"

export interface ComponentNodeProps {
  /** Id of the component definition. */
  readonly id: ComponentId
  /** '' at top level or the absolute item path of a template item. */
  readonly scope: string
}

const NO_BINDINGS: BindingMap = Object.freeze({})

const NO_DEPENDENCIES: NodeDependencies = Object.freeze({
  paths: Object.freeze([]),
  deps: Object.freeze([]),
  templatePaths: Object.freeze([]),
})

/** Absolute pointer of item `index` of the array at `base`. */
function itemPath(base: string, index: number): string {
  return base === "/" ? `/${index}` : `${base}/${index}`
}

/** Renders a child list: explicit ids or one node per item of the template array. */
function renderChildList(
  list: ChildList | undefined,
  scope: string,
  surface: Surface
): ReactNode[] {
  if (Array.isArray(list)) {
    return list
      .filter((id): id is string => typeof id === "string")
      .map((id) => <ComponentNode key={id} id={id} scope={scope} />)
  }
  if (!isChildTemplate(list)) return []
  const base = resolveDataPath(list.path, scope)
  const length = arrayLengthAt(surface, base)
  return Array.from({ length: Math.max(length, 0) }, (_, index) => (
    <ComponentNode key={String(index)} id={list.componentId} scope={itemPath(base, index)} />
  ))
}

function buildContext(
  config: ResolvedRendererConfig,
  functions: FunctionScope,
  surface: Surface,
  locale: string,
  agent: AgentCalls | undefined
): ResolveContext {
  return {
    ...functions,
    locale,
    surface,
    ...(agent === undefined ? {} : { agent }),
    ...(config.openUrl === undefined ? {} : { openUrl: config.openUrl }),
    ...(config.reportFunctionError === undefined
      ? {}
      : { reportError: config.reportFunctionError }),
    ...(config.reportResolveError === undefined
      ? {}
      : { reportResolveError: config.reportResolveError }),
  }
}

/** Props resolved per the binding map plus the common props (`visible`, `accessibility`). */
function resolveNodeProps(
  def: ComponentDef,
  bindingMap: BindingMap,
  scope: string,
  ctx: ResolveContext
): ResolvedProps {
  const mapped = new Set(pathsOfKind(bindingMap, def.component, "dynamic"))
  let props: Record<string, unknown> = { ...resolveProps(def, bindingMap, scope, ctx) }
  if (!mapped.has("visible") && props.visible !== undefined) {
    props = { ...props, visible: resolveDynamic(props.visible, scope, ctx) }
  }
  const accessibility = props.accessibility
  if (
    typeof accessibility === "object" &&
    accessibility !== null &&
    !Array.isArray(accessibility)
  ) {
    const next: Record<string, unknown> = { ...accessibility }
    for (const key of ["label", "description"] as const) {
      if (!mapped.has(`accessibility.${key}`) && next[key] !== undefined) {
        next[key] = resolveDynamic(next[key], scope, ctx)
      }
    }
    props = { ...props, accessibility: next }
  }
  return props
}

function NodeImpl({ id, scope }: ComponentNodeProps): ReactNode {
  const config = useRendererConfig()
  const surface = useSurface()
  const ancestors = useAncestors()
  const cycle = ancestors.has(id)
  const entry = useComponentEntry(surface, id)
  const def = cycle ? undefined : entry?.def
  const { clientState } = config
  const functions = useFunctionScope()
  // A component belongs to the catalog it names, else to the surface's.
  const implementation = catalogImplementation(config, def?.["@catalogId"] ?? surface.catalogId)
  const bindingMap = implementation?.bindingMap ?? NO_BINDINGS

  const dependencies = useMemo(
    () =>
      def === undefined
        ? NO_DEPENDENCIES
        : collectNodeDependencies(def, bindingMap, scope, functions),
    [def, bindingMap, functions, scope]
  )
  const actions = useWidgetActions()
  const { agentCalls } = actions
  // The node re-renders when a subscribed value, a client dependency or a template length
  // changes; resolution then reads the current data model.
  useDataSnapshot(surface, dependencies.paths)
  useClientDeps(clientState, dependencies.deps, agentCalls)
  useArrayLengths(surface, dependencies.templatePaths)

  const locale = clientState.getLocale()
  const ctx = useMemo(
    () => buildContext(config, functions, surface, locale, agentCalls),
    [config, functions, surface, locale, agentCalls]
  )
  const props = def === undefined ? undefined : resolveNodeProps(def, bindingMap, scope, ctx)

  const childAncestors = useMemo(
    () => Object.freeze(new Set([...ancestors, id])) as ReadonlySet<ComponentId>,
    [ancestors, id]
  )

  const validation = useNodeValidation(def, bindingMap, scope, ctx)

  const api = useMemo<WidgetApi>(
    () =>
      createWidgetApi({
        surface,
        componentId: id,
        scope,
        def,
        ctx,
        actions,
        validation,
        renderChild: (childId, opts) => (
          <ComponentNode key={opts?.key ?? childId} id={childId} scope={opts?.scope ?? scope} />
        ),
        renderChildren: (list) => renderChildList(list, scope, surface),
      }),
    [surface, id, scope, def, ctx, actions, validation]
  )

  if (cycle) {
    return <CycleChip surface={surface} componentId={id} component={entry?.def.component ?? "?"} />
  }
  if (entry === undefined || def === undefined || props === undefined) {
    return (
      <div className="a2ui-placeholder" data-a2ui-placeholder={id} aria-hidden="true">
        #{id}?
      </div>
    )
  }
  if (props.visible === false) return null
  const Widget = implementation?.registry.getWidget(def.component)
  if (Widget === undefined) {
    return (
      <div className="a2ui-unknown" data-a2ui-unknown={def.component}>
        unknown component “{def.component}” (#{id})
      </div>
    )
  }
  const children =
    Array.isArray(def.children) || isChildTemplate(def.children)
      ? renderChildList(def.children as ChildList, scope, surface)
      : undefined
  return (
    <ErrorBoundary
      surface={surface}
      componentId={id}
      component={def.component}
      resetKey={entry.version}
    >
      <AncestorsContext value={childAncestors}>
        {/* The registry stores erased implementations (WidgetImpl<never>); props match the def. */}
        <Widget def={def} props={props as never} api={api}>
          {children}
        </Widget>
      </AncestorsContext>
    </ErrorBoundary>
  )
}

/** A memoized node: re-renders only on its own subscriptions or a changed id/scope. */
export const ComponentNode = memo(NodeImpl)
