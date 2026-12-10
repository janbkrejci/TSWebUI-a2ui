/// <reference types="node" />
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import { discoverNode } from "../discover.node"
import { buildBindingMap } from "./bindingMap"
import * as browser from "./browser"
import { buildCatalog } from "./catalog"
import { loadExamplesNode } from "./examples.node"
import { stringifyCatalog } from "./json"
import { buildRules } from "./rules"

describe("Node discovery parity", () => {
  for (const includeInternal of [false, true]) {
    it(`builds identical artifacts (includeInternal: ${includeInternal})`, async () => {
      const node = await discoverNode({ includeInternal })
      const vite = discoverSchemas({ includeInternal })
      const defaults = includeInternal ? vite : undefined
      expect(stringifyCatalog(buildCatalog(node))).toBe(
        stringifyCatalog(browser.buildCatalog(defaults))
      )
      expect(buildBindingMap(node)).toEqual(browser.buildBindingMap(defaults))
      expect(buildRules(node)).toBe(browser.buildRules(defaults))
    })
  }

  it("loads the same examples from disk", async () => {
    const node = await loadExamplesNode(await discoverNode({ includeInternal: true }))
    expect(node).toEqual(browser.loadExamples(discoverSchemas({ includeInternal: true })))
    const ids = (list: typeof node) => list.map(({ component, name }) => `${component}/${name}`)
    expect(ids(node).filter((id) => id.startsWith("_Probe/"))).toEqual([
      "_Probe/full",
      "_Probe/minimal",
    ])
    const production = await loadExamplesNode(await discoverNode())
    expect(ids(production).filter((id) => id.startsWith("_Probe/"))).toEqual([])
  })
})
