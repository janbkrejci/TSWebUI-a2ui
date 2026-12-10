/**
 * Conformance runner for the official `accessibility_check` action (`accessibility.yaml`, 1.0).
 *
 * What this checks: the renderer core's plumbing of `@accessibility` (literal and bound values,
 * later data updates, the legacy bare `accessibility` key) into the resolved component props.
 * The surfaces render through `renderA2UI` over minimal stub components of the basic catalog that
 * map the resolved `accessibility` prop to `aria-label`, `aria-describedby`, `aria-live` and
 * `aria-hidden`. The `accessibilityTree` of a case is read back from that DOM and its `axeCore`
 * rules run with axe-core on the container. The real catalog components get their own
 * accessibility proof with the 1.0 catalog (V2).
 *
 * A case with `steps` renders its first step and pushes the later ones; its top-level
 * `messages` and `assertions` repeat the first step (the top-level tree lists the bindings, not
 * values) and are not read.
 *
 * The file is `.ts` with `React.createElement`, because the renderer-core project includes
 * `test/**\/*.test.ts` in the node environment; `./jsdomGlobals` installs the DOM first.
 */
import "./jsdomGlobals"
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import axe from "axe-core"
import { createElement, Fragment, type ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { toBoolean } from "../../src/core/dialect"
import { createRegistry, defineComponent } from "../../src/react/registry"
import { type RenderA2UIResult, renderA2UI } from "../../src/react/testing/renderA2UI"
import type { WidgetProps } from "../../src/react/types"
import { basicCatalog } from "./basicCatalog"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const ACCESSIBILITY_KEYS: readonly string[] = [
  "label",
  "description",
  "live",
  "hidden",
  "role",
  "checked",
]

/** ARIA attributes of the resolved `accessibility` prop, plus a description element. */
function aria(
  props: Obj,
  componentId: string
): { attrs: Record<string, string>; extra: ReactNode } {
  const a11y = isObject(props.accessibility) ? props.accessibility : {}
  const attrs: Record<string, string> = { "data-cid": componentId }
  let extra: ReactNode = null
  if (typeof a11y.label === "string") attrs["aria-label"] = a11y.label
  if (typeof a11y.description === "string") {
    const id = `${componentId}-description`
    attrs["aria-describedby"] = id
    extra = createElement("span", { id, key: id, hidden: true }, a11y.description)
  }
  if (typeof a11y.live === "string") attrs["aria-live"] = a11y.live
  if (a11y.hidden !== undefined) attrs["aria-hidden"] = String(toBoolean(a11y.hidden))
  return { attrs, extra }
}

type Stub = (input: WidgetProps) => ReactNode

const container =
  (tag: string): Stub =>
  ({ def, props, api, children }) => {
    const { attrs, extra } = aria(props, def.id)
    const own = typeof def.child === "string" ? api.renderChild(def.child) : children
    return createElement(tag, attrs, own, extra)
  }

const STUBS: Readonly<Record<string, Stub>> = {
  Column: container("div"),
  Row: container("div"),
  Card: container("div"),
  List: container("div"),
  Text: ({ def, props }) => {
    const { attrs, extra } = aria(props, def.id)
    return createElement("span", attrs, String(props.text ?? ""), extra)
  },
  Icon: ({ def, props }) => {
    const { attrs, extra } = aria(props, def.id)
    return createElement("span", { "aria-hidden": "true", ...attrs }, extra)
  },
  Button: ({ def, props, api }) => {
    const { attrs, extra } = aria(props, def.id)
    const child = typeof def.child === "string" ? api.renderChild(def.child) : null
    return createElement("button", { type: "button", ...attrs }, child, extra)
  },
  TextField: ({ def, props }) => {
    const { attrs, extra } = aria(props, def.id)
    const id = `${def.id}-input`
    return createElement(
      Fragment,
      null,
      createElement("label", { htmlFor: id }, String(props.label ?? "")),
      createElement("input", {
        id,
        type: "text",
        readOnly: true,
        value: String(props.value ?? ""),
        ...attrs,
      }),
      extra
    )
  },
  CheckBox: ({ def, props }) => {
    const { attrs, extra } = aria(props, def.id)
    const id = `${def.id}-input`
    return createElement(
      Fragment,
      null,
      createElement("input", {
        id,
        type: "checkbox",
        readOnly: true,
        checked: props.value === true,
        ...attrs,
      }),
      createElement("label", { htmlFor: id }, String(props.label ?? "")),
      extra
    )
  },
  ChoicePicker: ({ def, props }) => {
    const { attrs, extra } = aria(props, def.id)
    const selected = Array.isArray(props.value) ? props.value : []
    const options = Array.isArray(props.options) ? props.options.filter(isObject) : []
    return createElement(
      "div",
      { role: "radiogroup", ...attrs },
      options.map((option) =>
        createElement(
          "label",
          { key: String(option.value) },
          createElement("input", {
            type: "radio",
            name: def.id,
            readOnly: true,
            checked: selected.includes(option.value),
          }),
          String(option.label ?? "")
        )
      ),
      extra
    )
  },
}

const registry = createRegistry(
  Object.entries(STUBS).map(([name, impl]) => defineComponent({ name, impl }))
)

/** The accessibility node of one element, read from the DOM. */
function nodeOf(root: HTMLElement, componentId: string): Record<string, unknown> {
  const element = root.querySelector<HTMLElement>(`[data-cid="${componentId}"]`)
  if (element === null) throw new Error(`no element for #${componentId}`)
  const describedBy = element.getAttribute("aria-describedby")
  const description =
    describedBy === null ? undefined : root.querySelector(`#${describedBy}`)?.textContent
  const tag = element.tagName.toLowerCase()
  const input = element instanceof HTMLInputElement ? element : undefined
  const role =
    element.getAttribute("role") ??
    (tag === "button"
      ? "button"
      : input?.type === "checkbox"
        ? "checkbox"
        : input?.type === "text"
          ? "textbox"
          : undefined)
  return {
    label: element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "",
    description,
    live: element.getAttribute("aria-live") ?? undefined,
    hidden: element.getAttribute("aria-hidden") === "true",
    role,
    checked: input?.type === "checkbox" ? input.checked : undefined,
  }
}

/** Asserts a step's `accessibilityTree` and `axeCore` rules; throws on a mismatch. */
async function assertStep(root: HTMLElement, assertions: unknown, where: string): Promise<void> {
  if (!isObject(assertions)) throw new Error(`${where}: 'assertions' must be an object`)
  const tree = assertions.accessibilityTree ?? {}
  if (!isObject(tree)) throw new Error(`${where}: 'accessibilityTree' must be an object`)
  for (const [componentId, want] of Object.entries(tree)) {
    if (!isObject(want)) throw new Error(`${where}: tree of #${componentId} must be an object`)
    const node = nodeOf(root, componentId)
    for (const [key, value] of Object.entries(want)) {
      if (!ACCESSIBILITY_KEYS.includes(key)) throw new Error(`${where}: unsupported key '${key}'`)
      if (node[key] !== value) {
        throw new Error(
          `${where}: #${componentId}.${key} expected ${JSON.stringify(value)}, got ${JSON.stringify(node[key])}`
        )
      }
    }
  }
  const rules = assertions.axeCore ?? []
  if (!Array.isArray(rules) || !rules.every((rule) => typeof rule === "string")) {
    throw new Error(`${where}: 'axeCore' must be a list of rule ids`)
  }
  if (rules.length === 0) return
  const result = await axe.run(root, { runOnly: { type: "rule", values: rules } })
  if (result.violations.length > 0) {
    const ids = result.violations.map((violation) => violation.id).join(", ")
    throw new Error(`${where}: axe-core violations: ${ids}`)
  }
}

const stepsOf = (testCase: ConformanceCase): Obj[] => {
  const steps = testCase.input.steps
  if (Array.isArray(steps)) return steps.filter(isObject)
  return [{ messages: testCase.input.messages, assertions: testCase.input.assertions }]
}

async function adapter(testCase: ConformanceCase): Promise<undefined> {
  const steps = stepsOf(testCase)
  let harness: RenderA2UIResult | undefined
  try {
    for (const [index, step] of steps.entries()) {
      const messages = step.messages
      if (!Array.isArray(messages)) throw new Error(`step ${index}: 'messages' must be an array`)
      if (harness === undefined) {
        harness = await renderA2UI(messages, {
          registry,
          bindingMap: basicCatalog().bindingMap,
        })
      } else {
        await harness.push(messages)
      }
      if (harness.errors.length > 0) {
        throw new Error(`step ${index}: renderer errors ${JSON.stringify(harness.errors)}`)
      }
      await assertStep(harness.container, step.assertions, `step ${index}`)
    }
  } finally {
    harness?.unmount()
  }
  return undefined
}

/** Cases this runner does not run, with the reason (Czech, like the skip lists). */
const SKIPPED: Readonly<Record<string, string>> = {
  "accessibility.yaml#test_accessibility_v1_0_legacy_bare_accessibility_dual_read":
    "přechodové čtení holého klíče accessibility odstranil přechod na A2UI 1.0: validátor ho odmítne a renderer ho nečte",
}

const cases: readonly ConformanceCase[] = casesFor("accessibility_check").map((c) => ({
  ...c,
  skipReason: SKIPPED[c.id] ?? c.skipReason,
}))

describe("conformance accessibility_check", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("accessibility_check", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(7)
    expect(report.skipped.map((skip) => skip.id)).toEqual(Object.keys(SKIPPED))
  })

  it("fails a case whose accessibility tree does not hold", async () => {
    const template = cases.find((c) => c.name === "test_accessibility_live_region_assertive")
    if (template === undefined) throw new Error("assertive case not selected")
    const broken: ConformanceCase = {
      ...template,
      input: {
        ...template.input,
        assertions: { accessibilityTree: { alert_box: { label: "Something else" } } },
      },
    }
    expect((await runCase(broken, adapter)).status).toBe("failed")
  })
})
