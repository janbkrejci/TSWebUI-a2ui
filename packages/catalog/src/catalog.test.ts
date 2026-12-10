/**
 * Generic component suite (architecture.md §4.5 points 1–3, P1): every discovered component gets
 * these checks without editing a shared file.
 *
 * This suite owns, for every minimal/full (and extra) example: validation against the built
 * catalog (each component against its own schema), a clean render (no render errors, no
 * console.error) and axe. Per-component test files must not repeat these checks; they keep only
 * extra states and component-specific behaviour.
 */
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { LANGUAGES } from "./runtime/locale"
import { axeSerial } from "./testing/axe"
import { missingExamples } from "./testing/exampleSuite"
import { componentHarness, renderComponent } from "./testing/renderComponent"

const h = componentHarness()

// Heavy examples (Table) took up to 2.2 s under load; 30 s only adds headroom for a stalled
// worker. The global 15 s limit still applies to every other test.
const RENDER_TEST_TIMEOUT_MS = 30_000

describe("catalog ↔ registry", () => {
  it("discovers at least the _Probe component", () => {
    expect(h.schemas.map((s) => s.name)).toContain("_Probe")
  })

  it("registry names equal the catalog components keys", () => {
    expect(h.registry.registeredWidgets()).toEqual(Object.keys(h.catalog.components).sort())
  })

  it("every discovered folder is registered", () => {
    expect(h.schemas.map((s) => s.name).sort()).toEqual(h.registry.registeredWidgets())
  })
})

describe("missingExamples", () => {
  it("reports a component without full.json", () => {
    expect(missingExamples(["A"], [{ component: "A", name: "minimal" }])).toEqual([
      { component: "A", missing: ["full"] },
    ])
  })

  it("reports a component without examples", () => {
    expect(missingExamples(["A"], [{ component: "B", name: "full" }])).toEqual([
      { component: "A", missing: ["minimal", "full"] },
    ])
  })

  it("is empty when both exist (extra examples allowed)", () => {
    const examples = ["minimal", "full", "extra"].map((name) => ({ component: "A", name }))
    expect(missingExamples(["A"], examples)).toEqual([])
  })
})

describe("example validation guard", () => {
  it("rejects an invalid example (negative control)", () => {
    const broken = [
      { version: "1.0", createSurface: { surfaceId: "s", catalogId: TSWEBUI_CATALOG_ID } },
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "s",
          components: [{ id: "root", component: "_Probe", label: 42 }],
        },
      },
    ]
    expect(h.validator.validateServerBatch(broken, TSWEBUI_CATALOG_ID).valid).toBe(false)
  })
})

describe.each(h.schemas.map((s) => s.name))("%s", (component) => {
  it("has examples/minimal.json and examples/full.json", () => {
    expect(missingExamples([component], h.examples)).toEqual([])
  })

  const own = h.examples.filter((e) => e.component === component)
  if (own.length === 0) return

  describe.each(own.map((e) => [e.name, e] as const))("%s", (_name, example) => {
    it("validates against the message schema with the TSWebUI catalog", () => {
      const result = h.validator.validateServerBatch(example.messages, TSWEBUI_CATALOG_ID)
      const detail = result.valid
        ? ""
        : `${result.code}${"path" in result ? ` at ${result.path}` : ""}: ${result.message}`
      expect(result.valid, detail).toBe(true)
    })

    it.each(LANGUAGES)(
      "renders in %s without errors (axe in en)",
      async (locale) => {
        const error = vi.spyOn(console, "error")
        onTestFinished(() => error.mockRestore())
        const view = await renderComponent(example.messages, { locale })
        expectNoRenderErrors(view)
        expect(view.container.querySelector("[data-a2ui-surface]")).not.toBeNull()
        // Axe rules do not depend on the label language; library strings are checked per locale
        // by this render and by the locale tests.
        if (locale === "en") expect(await axeSerial(view.container)).toHaveNoViolations()
        expectNoRenderErrors(view)
        expect(error).not.toHaveBeenCalled()
      },
      RENDER_TEST_TIMEOUT_MS
    )
  })
})
