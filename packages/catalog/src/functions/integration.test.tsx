import { screen } from "@testing-library/react"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { Action } from "@tswebui/protocol/types"
import {
  createRegistry,
  defineComponent,
  type RendererConfig,
  RendererProvider,
  type WidgetProps,
} from "@tswebui/renderer/react"
import { expectNoRenderErrors, renderA2UI } from "@tswebui/renderer/react/testing"
import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { buildCatalog } from "@tswebui/schemas/build/catalog"
import type { ProbeDef } from "@tswebui/schemas/components/_Probe/schema"
import { discoverSchemas } from "@tswebui/schemas/discover"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { getLanguage, getLocale, LOCALE_STORAGE_KEY, setLocale } from "../runtime/locale"
import {
  getTheme,
  getThemePreference,
  setThemePreference,
  THEME_STORAGE_KEY,
} from "../runtime/theme"
import { createCatalogClientState } from "./clientState"
import { createCatalogFunctionRegistry } from "./impl"

const withProbe = discoverSchemas({ includeInternal: true })
const catalog = buildCatalog(withProbe)
const bindingMap = buildBindingMap(withProbe)

/** Test-local _Probe: shows the label and dispatches its action on click. */
function ActionProbe({ props, api }: WidgetProps<ProbeDef>): ReactNode {
  return (
    <div>
      <span data-testid="label">{props.label ?? ""}</span>
      <button type="button" onClick={() => void api.dispatch(props.action as Action | undefined)}>
        go
      </button>
    </div>
  )
}

const registry = createRegistry([defineComponent({ name: "_Probe", impl: ActionProbe })])

const messages = (template: string, action: object) => [
  { version: "1.0", createSurface: { surfaceId: "s", catalogId: TSWEBUI_CATALOG_ID } },
  {
    version: "1.0",
    updateComponents: {
      surfaceId: "s",
      components: [
        {
          id: "root",
          component: "_Probe",
          label: { "@call": "formatString", args: { value: template } },
          action: { functionCall: action },
        },
      ],
    },
  },
]

async function mount(template: string, action: object) {
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  // The harness's client state is static; this provider makes theme and locale live.
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>{children}</RendererProvider>
  )
  return renderA2UI(messages(template, action), {
    registry,
    catalog,
    bindingMap,
    functions,
    wrapper,
  })
}

const initialLanguage = getLanguage()
const initialPreference = getThemePreference()

beforeEach(() => {
  setThemePreference("light")
  setLocale("cs")
})

afterEach(() => {
  setThemePreference(initialPreference)
  setLocale(initialLanguage)
  localStorage.removeItem(THEME_STORAGE_KEY)
  localStorage.removeItem(LOCALE_STORAGE_KEY)
})

describe("client functions in a rendered surface", () => {
  it("setTheme switches the theme and getTheme in formatString re-evaluates", async () => {
    const h = await mount("Theme: ${getTheme()}", {
      "@call": "setTheme",
      args: { preference: "dark" },
    })
    expect(screen.getByTestId("label")).toHaveTextContent("Theme: light")
    await h.user.click(screen.getByRole("button", { name: "go" }))
    expect(getTheme()).toBe("dark")
    expect(screen.getByTestId("label")).toHaveTextContent("Theme: dark")
    expect(h.dispatched).toEqual([])
    expectNoRenderErrors(h)
  })

  it("setLocale switches the locale and getLocale in formatString re-evaluates", async () => {
    const h = await mount("Locale: ${getLocale()}", {
      "@call": "setLocale",
      args: { locale: "en" },
    })
    expect(screen.getByTestId("label")).toHaveTextContent("Locale: cs-CZ")
    await h.user.click(screen.getByRole("button", { name: "go" }))
    expect(getLocale()).toBe("en-GB")
    expect(screen.getByTestId("label")).toHaveTextContent("Locale: en-GB")
    expect(h.dispatched).toEqual([])
    expectNoRenderErrors(h)
  })
})
