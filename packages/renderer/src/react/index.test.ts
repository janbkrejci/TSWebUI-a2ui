import { render, screen } from "@testing-library/react"
import { createElement } from "react"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import {
  type ActionDispatcher,
  RENDERER_REACT_ENTRY,
  type WidgetActionsConfig,
  WidgetActionsProvider,
} from "./index"
import { useWidgetActions } from "./widgetApi"

describe("renderer-react jsdom smoke", () => {
  it("exports the entry constant", () => {
    expect(RENDERER_REACT_ENTRY).toBe("react")
  })

  it("renders a div that jest-dom finds and axe accepts", async () => {
    const { container } = render(createElement("div", null, "smoke"))
    expect(screen.getByText("smoke")).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it("axe reports an img without alt", async () => {
    const { container } = render(createElement("img", { src: "smoke.png" }))
    const results = await axe(container)
    expect(results).not.toHaveNoViolations()
    expect(results.violations.map((v) => v.id)).toContain("image-alt")
  })
})

describe("renderer-react entry exports", () => {
  it("exports WidgetActionsProvider, which provides its config to the nodes below it", () => {
    const dispatcher: ActionDispatcher = { dispatch: () => Promise.resolve() }
    const config: WidgetActionsConfig = { dispatcher, dev: false }
    let seen: WidgetActionsConfig | undefined
    function Probe() {
      seen = useWidgetActions()
      return createElement("div", null, "wa")
    }
    render(createElement(WidgetActionsProvider, { config }, createElement(Probe)))
    expect(screen.getByText("wa")).toBeInTheDocument()
    expect(seen).toBe(config)
  })
})
