import type { WidgetImpl } from "./types"

/** A catalog component: its name and React implementation. */
export interface ComponentDefinition<P = Record<string, unknown>> {
  readonly name: string
  readonly impl: WidgetImpl<P>
}

/** Erased form stored in a registry (contravariant impl, as Omnibus `WidgetProps<never>`). */
export type AnyComponentDefinition = ComponentDefinition<never>

/** Erased component implementation. */
export type Widget = WidgetImpl<never>

/** Raised for invalid definitions and duplicate registrations. */
export class RegistryError extends Error {
  override readonly name = "RegistryError"
}

/** Defines a component; `P` is inferred from the `impl` parameter annotation. */
export function defineComponent<P>(definition: {
  name: string
  impl: WidgetImpl<P>
}): ComponentDefinition<P> {
  const { name, impl } = definition
  if (typeof name !== "string" || name.length === 0) {
    throw new RegistryError("Component name must be a non-empty string")
  }
  return Object.freeze({ name, impl })
}

/** A component registry instance. */
export interface Registry {
  /** Throws RegistryError if the name is already registered in THIS registry. */
  register<P>(component: ComponentDefinition<P>): void
  /** The definition registered under the name, if any. */
  get(name: string): AnyComponentDefinition | undefined
  /** The implementation registered under the name, if any. */
  getWidget(name: string): Widget | undefined
  /** True when the name is registered. */
  has(name: string): boolean
  /** Sorted names (Omnibus `registeredWidgets`). */
  registeredWidgets(): string[]
}

/** Creates an independent registry, optionally pre-registering components. */
export function createRegistry(components?: Iterable<AnyComponentDefinition>): Registry {
  const entries = new Map<string, AnyComponentDefinition>()
  const registry: Registry = {
    register(component) {
      if (entries.has(component.name)) {
        throw new RegistryError(`Component "${component.name}" is already registered`)
      }
      // The impl parameter is contravariant in P; the registry stores the erased form.
      entries.set(component.name, component as unknown as AnyComponentDefinition)
    },
    get: (name) => entries.get(name),
    getWidget: (name) => entries.get(name)?.impl,
    has: (name) => entries.has(name),
    registeredWidgets: () => [...entries.keys()].sort(),
  }
  for (const component of components ?? []) registry.register(component)
  return registry
}
