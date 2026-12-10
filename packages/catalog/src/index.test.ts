import { render, screen } from "@testing-library/react"
import { createElement } from "react"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { CATALOG_ID } from "./index"

describe("catalog jsdom smoke", () => {
  it("exports the entry constant", () => {
    expect(CATALOG_ID).toBe("tswebui")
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
