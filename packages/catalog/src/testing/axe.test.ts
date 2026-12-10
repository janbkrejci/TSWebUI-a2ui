import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { axeSerial } from "./axe"

// The element is appended without Testing Library, so cleanup() between tests keeps it.
let el: HTMLElement

beforeAll(() => {
  el = document.createElement("main")
  const button = document.createElement("button")
  button.type = "button"
  button.textContent = "OK"
  el.append(button)
  document.body.append(el)
})

afterAll(() => {
  el.remove()
})

describe("axeSerial", () => {
  it("leaks an axe run, as a timed-out test would", () => {
    const leaked = axeSerial(el)
    leaked.catch(() => undefined)
  })

  it("next run waits instead of failing with 'Axe is already running'", async () => {
    expect(await axeSerial(el)).toHaveNoViolations()
  })

  it("runs concurrent calls one after another", async () => {
    const results = await Promise.all([axeSerial(el), axeSerial(el)])
    for (const result of results) expect(result).toHaveNoViolations()
  })
})
