import type {
  Action,
  CheckRule,
  ChildList,
  ComponentId,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  DynamicStringList,
  DynamicValue,
  JsonObject,
  JsonValue,
} from "@tswebui/protocol/types"
import { describe, expect, expectTypeOf, it } from "vitest"
import { createRegistry, defineComponent, RegistryError } from "./registry"
import type { ResolvedProps, WidgetApi, WidgetProps } from "./types"

type DemoProps = {
  component: "Demo"
  label: DynamicString
  count?: DynamicNumber
  enabled: DynamicBoolean
  tags?: DynamicStringList
  value?: DynamicValue
  size: "sm" | "lg"
  max?: number
  action?: Action
  child: ComponentId
  children?: ChildList
  checks?: CheckRule[]
  options: { label: DynamicString; value: string }[]
}

const make = (name: string) => defineComponent({ name, impl: () => null })

const stubApi: WidgetApi = {
  surfaceId: "s1",
  componentId: "c1",
  scope: "",
  isBound: () => false,
  write: () => {},
  dispatch: () => Promise.resolve(),
  renderChild: () => null,
  renderChildren: () => [],
  validation: { errors: [], results: [], valid: true, visible: false, touch: () => {} },
  resolve: <T = JsonValue>(value: unknown) => value as T,
  data: () => undefined,
}

describe("createRegistry", () => {
  it("registers and looks up components", () => {
    const registry = createRegistry()
    expect(registry.registeredWidgets()).toEqual([])
    const text = make("Text")
    registry.register(text)
    expect(registry.has("Text")).toBe(true)
    expect(registry.get("Text")).toBe(text)
    expect(registry.getWidget("Text")).toBe(text.impl)
    expect(registry.getWidget("Missing")).toBeUndefined()
    expect(registry.has("Missing")).toBe(false)
  })

  it("rejects a duplicate name in one registry and keeps the first", () => {
    const registry = createRegistry()
    const first = make("Text")
    registry.register(first)
    expect(() => registry.register(make("Text"))).toThrow(RegistryError)
    expect(() => registry.register(make("Text"))).toThrow(/"Text"/)
    expect(registry.get("Text")).toBe(first)
  })

  it("keeps registries independent", () => {
    const a = createRegistry()
    const b = createRegistry()
    a.register(make("Text"))
    expect(b.has("Text")).toBe(false)
    expect(() => b.register(make("Text"))).not.toThrow()
    expect(a.get("Text")).not.toBe(b.get("Text"))
  })

  it("pre-registers components and rejects duplicates in the list", () => {
    const a = make("A")
    const b = make("B")
    const registry = createRegistry([a, b])
    expect(registry.registeredWidgets()).toEqual(["A", "B"])
    expect(() => createRegistry([a, a])).toThrow(RegistryError)
  })

  it("returns a sorted copy of the names", () => {
    const registry = createRegistry([make("Zeta"), make("Alpha"), make("Mid")])
    const names = registry.registeredWidgets()
    expect(names).toEqual(["Alpha", "Mid", "Zeta"])
    names.push("Extra")
    expect(registry.registeredWidgets()).toEqual(["Alpha", "Mid", "Zeta"])
  })

  it("calls the stored implementation", () => {
    const demo = defineComponent({
      name: "Demo",
      impl: (p: WidgetProps<{ label: DynamicString }>) => `${p.api.componentId}:${p.props.label}`,
    })
    const registry = createRegistry()
    registry.register(demo)
    const impl = registry.get("Demo")?.impl as typeof demo.impl
    const out = impl({
      def: { id: "c1", component: "Demo" },
      props: { label: "Hi" },
      api: stubApi,
    })
    expect(out).toBe("c1:Hi")
  })
})

describe("defineComponent", () => {
  it("rejects an empty name", () => {
    expect(() => make("")).toThrow(RegistryError)
  })

  it("returns a frozen definition", () => {
    expect(Object.isFrozen(make("Text"))).toBe(true)
  })
})

describe("types", () => {
  it("resolves dynamic props and keeps raw props", () => {
    type R = ResolvedProps<DemoProps>
    expectTypeOf<R["label"]>().toEqualTypeOf<string | undefined>()
    expectTypeOf<R["count"]>().toEqualTypeOf<number | undefined>()
    expectTypeOf<R["enabled"]>().toEqualTypeOf<boolean | undefined>()
    expectTypeOf<R["tags"]>().toEqualTypeOf<string[] | undefined>()
    expectTypeOf<R["value"]>().toEqualTypeOf<
      string | number | boolean | JsonValue[] | JsonObject | undefined
    >()
    expectTypeOf<R["size"]>().toEqualTypeOf<"sm" | "lg">()
    expectTypeOf<R["max"]>().toEqualTypeOf<number | undefined>()
    expectTypeOf<R["action"]>().toEqualTypeOf<Action | undefined>()
    expectTypeOf<R["child"]>().toEqualTypeOf<string>()
    expectTypeOf<R["children"]>().toEqualTypeOf<ChildList | undefined>()
    expectTypeOf<R["checks"]>().toEqualTypeOf<CheckRule[] | undefined>()
    expectTypeOf<R["options"][number]["label"]>().toEqualTypeOf<string | undefined>()
    expectTypeOf<R["options"][number]["value"]>().toEqualTypeOf<string>()

    const r = {} as R
    // @ts-expect-error `lable` is not a prop of DemoProps
    void r.lable

    defineComponent({
      name: "Demo",
      impl: (p: WidgetProps<DemoProps>) => {
        // @ts-expect-error typo in prop name
        void p.props.lable
        return null
      },
    })

    expectTypeOf<WidgetApi["dispatch"]>().returns.toEqualTypeOf<Promise<void>>()
    expectTypeOf<WidgetApi["write"]>().parameter(1).toEqualTypeOf<JsonValue | undefined>()
  })
})
