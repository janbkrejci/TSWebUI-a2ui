import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { discoverNode } from "@tswebui/schemas/discover.node"
import { beforeAll, describe, expect, it } from "vitest"
import { createAgentApp } from "../../agent/src/http/app"
import { readSnapshotDir } from "./fsSnapshot"
import type { SnapshotFiles } from "./snapshot"

type Example = { component: string; name: string; messages: unknown[] }

let snapshot: SnapshotFiles

/** The catalog routes do not depend on the agent, so an empty one serves them. */
const app = createAgentApp({ agent: { name: "empty", start: () => [], onAction: () => [] } })

const file = (path: string): string => {
  const content = snapshot[path]
  if (content === undefined) throw new Error(`snapshot has no ${path}`)
  return content
}

beforeAll(async () => {
  snapshot = await readSnapshotDir()
})

describe("server serves the same content as the committed snapshot", () => {
  it("catalog.json is byte-identical", async () => {
    const res = await app.request("/catalogs/tswebui/v1/catalog.json")
    expect(res.status).toBe(200)
    expect(await res.text()).toBe(file("catalog.json"))
  })

  it("rules.txt is byte-identical", async () => {
    const res = await app.request("/catalogs/tswebui/v1/rules.txt")
    expect(res.status).toBe(200)
    expect(await res.text()).toBe(file("rules.txt"))
  })

  it("examples match the served index", async () => {
    const res = await app.request("/catalogs/tswebui/v1/examples/index.json")
    expect(res.status).toBe(200)
    const served = (await res.json()) as Example[]
    expect(served).toEqual(JSON.parse(file("examples/index.json")))
    expect(served).toHaveLength(110)
    for (const example of served) {
      const path = `examples/${example.component}/${example.name}.json`
      expect(JSON.parse(file(path)), path).toEqual(example.messages)
    }
  })

  it("binding-map.json matches the built binding map", async () => {
    expect(JSON.parse(file("binding-map.json"))).toEqual(buildBindingMap(await discoverNode()))
  })
})
