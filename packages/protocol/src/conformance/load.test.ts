/// <reference types="node" />
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { parse } from "yaml"
import {
  type ConformanceCase,
  ConformanceLoadError,
  casesFor,
  catalogPathsOf,
  declaredProtocolVersions,
  EXPECT_KEYS,
  type JsonObject,
  loadConformance,
  MAPPED_ACTIONS,
  REASON_ACTION,
  resolveCatalogPath,
  SKIPPED_FILES_LIST,
} from "./load"

const coreDir = fileURLToPath(new URL("../../conformance/core/", import.meta.url))
const skipDir = fileURLToPath(new URL("../../conformance/skip/", import.meta.url))
const schemasDir = fileURLToPath(new URL("../../schemas/a2ui/v1_0/", import.meta.url))

/** File → SHA-256 of the upstream files (`conformance/SHA256SUMS`, `shasum -a 256` format). */
const UPSTREAM_SHA256: Readonly<Record<string, string>> = Object.fromEntries(
  readFileSync(new URL("../../conformance/SHA256SUMS", import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const [hash, file] = line.split(/\s+/)
      return [file, hash]
    })
)

/** File → reason of the whole files that do not run. */
const SKIPPED_FILES: Readonly<Record<string, string>> = JSON.parse(
  readFileSync(join(skipDir, SKIPPED_FILES_LIST), "utf8")
)

/** Cases whose messages carry another version; they prove the refusal. */
const NEGATIVE_TEST_CASES = ["message_processor_v1_0.yaml#test_unsupported_protocol_version_error"]

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const rawOf = (c: ConformanceCase): JsonObject => ({
  name: c.name,
  action: c.action,
  ...c.input,
  ...c.expected,
})

const readRawFile = (file: string): JsonObject[] => {
  const document: unknown = parse(readFileSync(join(coreDir, file), "utf8"))
  if (!Array.isArray(document)) throw new Error(`${file} is not a sequence`)
  return document.filter(isRecord)
}

const suite = loadConformance()

describe("vendored conformance files", () => {
  it("are byte-identical to upstream", () => {
    const files = readdirSync(coreDir).sort()
    expect(files).toEqual(Object.keys(UPSTREAM_SHA256).sort())
    for (const file of files) {
      const hash = createHash("sha256")
        .update(readFileSync(join(coreDir, file)))
        .digest("hex")
      expect(hash, file).toBe(UPSTREAM_SHA256[file])
    }
  })
})

describe("loadConformance", () => {
  it("loads every file and records per-file counts", () => {
    expect(suite.files).toEqual(Object.keys(UPSTREAM_SHA256).sort())
    const total = suite.files.reduce((sum, file) => sum + readRawFile(file).length, 0)
    expect(total).toBe(879)
    expect(suite.selected.length + suite.excluded.length).toBe(total)

    const counts: Record<string, { selected: number; excluded: number }> = {}
    for (const file of suite.files) counts[file] = { selected: 0, excluded: 0 }
    for (const c of suite.selected) (counts[c.file] as { selected: number }).selected++
    for (const c of suite.excluded) (counts[c.file] as { excluded: number }).excluded++
    // Files on the skip list have their own test below.
    for (const file of Object.keys(SKIPPED_FILES)) delete counts[file]
    expect(counts).toMatchInlineSnapshot(`
      {
        "accessibility.yaml": {
          "excluded": 0,
          "selected": 7,
        },
        "actions.yaml": {
          "excluded": 0,
          "selected": 18,
        },
        "adapter_conformance.yaml": {
          "excluded": 22,
          "selected": 0,
        },
        "add_catalog.yaml": {
          "excluded": 3,
          "selected": 0,
        },
        "agent_function_routing.yaml": {
          "excluded": 43,
          "selected": 0,
        },
        "agent_to_renderer.yaml": {
          "excluded": 4,
          "selected": 0,
        },
        "catalog.yaml": {
          "excluded": 73,
          "selected": 0,
        },
        "common_types.yaml": {
          "excluded": 11,
          "selected": 12,
        },
        "composition_constraints.yaml": {
          "excluded": 0,
          "selected": 10,
        },
        "data_context.yaml": {
          "excluded": 0,
          "selected": 11,
        },
        "data_deletion.yaml": {
          "excluded": 0,
          "selected": 7,
        },
        "data_model.yaml": {
          "excluded": 0,
          "selected": 52,
        },
        "data_model_pointers.yaml": {
          "excluded": 0,
          "selected": 7,
        },
        "error_responses.yaml": {
          "excluded": 2,
          "selected": 22,
        },
        "expressions.yaml": {
          "excluded": 0,
          "selected": 98,
        },
        "functions.yaml": {
          "excluded": 11,
          "selected": 105,
        },
        "index_function.yaml": {
          "excluded": 0,
          "selected": 4,
        },
        "message_processor_scaling.yaml": {
          "excluded": 3,
          "selected": 0,
        },
        "message_processor_v1_0.yaml": {
          "excluded": 5,
          "selected": 79,
        },
        "multi_catalog.yaml": {
          "excluded": 0,
          "selected": 8,
        },
        "node_resolution.yaml": {
          "excluded": 32,
          "selected": 0,
        },
        "reserved_keys.yaml": {
          "excluded": 0,
          "selected": 10,
        },
        "rpc_functions.yaml": {
          "excluded": 0,
          "selected": 40,
        },
        "validation_result.yaml": {
          "excluded": 0,
          "selected": 6,
        },
        "validator_v1_0.yaml": {
          "excluded": 1,
          "selected": 49,
        },
      }
    `)
    expect({
      selected: suite.selected.length,
      excluded: suite.excluded.length,
    }).toMatchInlineSnapshot(`
      {
        "excluded": 334,
        "selected": 545,
      }
    `)
  })

  it("selects the expected number of cases per action", () => {
    const perAction = Object.fromEntries(MAPPED_ACTIONS.map((a) => [a, casesFor(a).length]))
    expect(perAction).toMatchInlineSnapshot(`
      {
        "accessibility_check": 7,
        "data_model": 52,
        "dispatch_action": 18,
        "evaluate_function": 100,
        "get_renderer_capabilities": 2,
        "get_renderer_data_model": 1,
        "handle_rpc": 40,
        "parse_expression_template": 92,
        "process_messages": 86,
        "resolve_path": 11,
        "select_catalog": 6,
        "validate": 118,
        "validate_common_type": 12,
      }
    `)
  })

  it("selects only 1.0 and version-neutral cases", () => {
    for (const c of suite.selected) {
      if (c.action === "resolve_path" || c.action === "data_model") continue
      for (const version of declaredProtocolVersions(rawOf(c))) expect(version, c.id).toBe("1.0")
    }
  })

  it("keeps the negative tests that send a foreign version under expectError", () => {
    const ids = suite.selected.map((c) => c.id)
    for (const id of NEGATIVE_TEST_CASES) expect(ids).toContain(id)
  })

  it("excludes every case of the skipped files with the file's reason", () => {
    expect(Object.keys(SKIPPED_FILES).sort()).toEqual(
      suite.files.filter((file) => /_v0_\d\.yaml$/.test(file))
    )
    for (const [file, reason] of Object.entries(SKIPPED_FILES)) {
      expect(suite.selected.some((c) => c.file === file)).toBe(false)
      const cases = suite.excluded.filter((c) => c.file === file)
      expect(cases.length, file).toBe(readRawFile(file).length)
      for (const c of cases) expect(c.reasons).toEqual([reason])
    }
  })

  it("records exclusion reasons", () => {
    for (const c of suite.excluded) expect(c.reasons.length, c.id).toBeGreaterThan(0)
    const unmapped = suite.excluded.filter(
      (c) =>
        [
          "from_json",
          "to_json",
          "round_trip",
          "validation_schema",
          "common_types_schema",
          "agent_to_renderer_schema",
          "resolve_nodes",
        ].includes(c.action) && !(c.file in SKIPPED_FILES)
    )
    expect(unmapped.length).toBeGreaterThan(0)
    for (const c of unmapped) expect(c.reasons).toContain(REASON_ACTION)
  })

  it("excludes every case of the upstream actions architecture §10.3 leaves unmapped", () => {
    for (const action of ["common_types_schema", "agent_to_renderer_schema", "resolve_nodes"]) {
      expect(
        suite.selected.some((c) => (c.action as string) === action),
        action
      ).toBe(false)
      const cases = suite.excluded.filter((c) => c.action === action)
      expect(cases.length, action).toBeGreaterThan(0)
      for (const c of cases) {
        if (!(c.file in SKIPPED_FILES)) expect(c.reasons, c.id).toContain(REASON_ACTION)
      }
    }
  })

  it("maps validate_common_type to the 1.0 common types cases", () => {
    const cases = casesFor("validate_common_type")
    expect(cases).toHaveLength(12)
    for (const c of cases) {
      expect(c.file, c.id).toBe("common_types.yaml")
      expect(Array.isArray(c.input.steps) && c.input.steps.length > 0, c.id).toBe(true)
      expect(c.catalogFiles, c.id).toEqual([])
      expect(c.expected, c.id).toEqual({})
    }
    // Upstream writes the 1.0 version as "1.0" since 36725ee (it was "v1.0" before); the schema
    // generation case (`common_types_schema`) stays out as an unmapped action.
    const v10 = readRawFile("common_types.yaml").filter((raw) => raw.protocolVersion === "1.0")
    for (const raw of v10) {
      const id = `common_types.yaml#${String(raw.name)}`
      const selected = suite.selected.some((c) => c.id === id)
      expect(selected, id).toBe(raw.action === "validate_common_type")
      if (!selected) {
        expect(suite.excluded.find((c) => c.id === id)?.reasons, id).toContain(REASON_ACTION)
      }
    }
  })

  it("splits each case into input and expected", () => {
    const ids = new Set<string>()
    for (const c of suite.selected) {
      expect(c.id).toBe(`${c.file}#${c.name}`)
      expect(ids.has(c.id)).toBe(false)
      ids.add(c.id)
      for (const key of ["name", "action", "description", "features", ...EXPECT_KEYS]) {
        expect(key in c.input, `${c.id}: ${key}`).toBe(false)
      }
      for (const key of Object.keys(c.expected)) expect(EXPECT_KEYS).toContain(key)
    }
    // Upstream tags cases with `features`; it is metadata and never reaches a runner's input.
    expect(readRawFile("actions.yaml").some((raw) => "features" in raw)).toBe(true)
    for (const c of suite.excluded) {
      expect(ids.has(c.id)).toBe(false)
      ids.add(c.id)
    }
  })
})

describe("catalog paths", () => {
  it("resolve to existing vendored files for every selected case", () => {
    for (const c of suite.selected) {
      const files = catalogPathsOf(rawOf(c), c.id).map((path) => {
        const resolved = resolveCatalogPath(path)
        if (!("file" in resolved)) throw new Error(`${c.id}: ${path} not resolved`)
        expect(existsSync(resolved.file), resolved.file).toBe(true)
        return resolved.file
      })
      expect(c.catalogFiles).toEqual(files)
    }
    expect(suite.selected.some((c) => c.catalogFiles.length > 0)).toBe(true)
  })

  it("map the documented paths", () => {
    const basic = join(schemasDir, "catalogs", "basic", "catalog.json")
    const common = join(schemasDir, "json", "common_types.json")
    expect(resolveCatalogPath("catalogs/basic/v1/catalog.json")).toEqual({ file: basic })
    expect(resolveCatalogPath("specification/v1_0/catalogs/basic/catalog.json")).toEqual({
      file: basic,
    })
    expect(resolveCatalogPath("specification/v1_0/common_types.json")).toEqual({ file: common })
    expect(resolveCatalogPath("conformance/test_data/x.json")).toEqual({
      excludedReason: "katalog není vendorovaný: conformance/test_data/x.json",
    })
    expect(existsSync(basic)).toBe(true)
    expect(existsSync(common)).toBe(true)
  })
})

describe("skip list", () => {
  const dirs: string[] = []
  const makeSkipDir = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "a2ui-skip-"))
    dirs.push(dir)
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
    return dir
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const expectLoadError = (files: Record<string, string>, message?: RegExp) => {
    const dir = makeSkipDir(files)
    // One load per assertion: every load parses the whole vendored YAML suite.
    let error: unknown
    try {
      loadConformance({ skipDir: dir })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(ConformanceLoadError)
    if (message) expect(error).toMatchObject({ message: expect.stringMatching(message) })
  }

  it("rejects a key that matches no selected case", () => {
    expectLoadError(
      {
        "process_messages.json": JSON.stringify({
          "message_processor_v1_0.yaml#does_not_exist": "x",
        }),
      },
      /neodpovídá žádnému vybranému případu/
    )
  })

  it("rejects a key of an excluded case", () => {
    const rpc = suite.excluded.find((c) => c.file === "agent_function_routing.yaml")
    expect(rpc).toBeDefined()
    expectLoadError(
      { "validate.json": JSON.stringify({ [rpc?.id ?? ""]: "x" }) },
      /neodpovídá žádnému vybranému případu/
    )
  })

  it("rejects a selected case listed under another action", () => {
    expectLoadError(
      {
        "data_model.json": JSON.stringify({
          "validator_v1_0.yaml#test_v10_topology_self_reference_error": "x",
        }),
      },
      /neodpovídá žádnému vybranému případu akce data_model/
    )
  })

  it("rejects a skipped file that does not exist", () => {
    expectLoadError({ [SKIPPED_FILES_LIST]: JSON.stringify({ "nope.yaml": "x" }) }, /neexistuje/)
  })

  it("rejects an unknown action file", () => {
    expectLoadError({ "foo.json": "{}" }, /neznámá akce/)
  })

  it("rejects non-string and empty reasons", () => {
    const reason = /důvod u klíče .* není neprázdný řetězec/
    expectLoadError(
      {
        "validate.json": JSON.stringify({
          "validator_v1_0.yaml#test_v10_topology_self_reference_error": 1,
        }),
      },
      reason
    )
    expectLoadError(
      {
        "validate.json": JSON.stringify({
          "validator_v1_0.yaml#test_v10_topology_self_reference_error": "",
        }),
      },
      reason
    )
    expectLoadError({ "validate.json": "[]" }, /obsah není JSON objekt/)
  })

  it("rejects a malformed skip list before reading any conformance file", () => {
    const dir = makeSkipDir({ "foo.json": "{}" })
    const missingCoreDir = join(tmpdir(), "a2ui-core-does-not-exist-612faa58")
    expect(() => loadConformance({ skipDir: dir, coreDir: missingCoreDir })).toThrow(/neznámá akce/)
  })

  it("sets skipReason on a valid entry only", () => {
    const id = "validator_v1_0.yaml#test_v10_topology_self_reference_error"
    const dir = makeSkipDir({ "validate.json": JSON.stringify({ [id]: "důvod" }), ".gitkeep": "" })
    const skipped = loadConformance({ skipDir: dir }).selected.filter((c) => c.skipReason !== null)
    expect(skipped.map((c) => [c.id, c.skipReason])).toEqual([[id, "důvod"]])
    const validate = casesFor("validate", { skipDir: dir })
    expect(validate.find((c) => c.id === id)?.skipReason).toBe("důvod")
    expect(validate).toHaveLength(casesFor("validate").length)
  })

  it("loads the real skip directory", () => {
    const allowed = new Set([
      ".gitkeep",
      SKIPPED_FILES_LIST,
      ...MAPPED_ACTIONS.map((action) => `${action}.json`),
    ])
    const files = readdirSync(skipDir)
    for (const file of files) expect(allowed.has(file), file).toBe(true)
    expect(() => loadConformance()).not.toThrow()
    const byPair = (a: readonly [string, unknown], b: readonly [string, unknown]): number =>
      a[0].localeCompare(b[0])
    for (const action of MAPPED_ACTIONS) {
      const skipped = suite.selected
        .filter((c) => c.action === action && c.skipReason !== null)
        .map((c): [string, unknown] => [c.id, c.skipReason])
        .sort(byPair)
      const file = `${action}.json`
      if (!files.includes(file)) {
        expect(skipped, action).toEqual([])
        continue
      }
      const content: unknown = JSON.parse(readFileSync(join(skipDir, file), "utf8"))
      if (!isRecord(content)) throw new Error(`${file} is not a JSON object`)
      expect(skipped, action).toEqual(Object.entries(content).sort(byPair))
    }
  })

  it("treats a missing skip directory as empty", () => {
    const missing = join(tmpdir(), "a2ui-skip-does-not-exist-612faa58")
    const loaded = loadConformance({ skipDir: missing })
    expect(loaded.selected.every((c) => c.skipReason === null)).toBe(true)
    // Without the file list, the version-neutral cases of the old files are selected too.
    expect(loaded.selected.length).toBeGreaterThan(suite.selected.length)
  })
})
