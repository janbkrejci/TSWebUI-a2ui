/// <reference types="node" />
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { beforeAll, describe, expect, it } from "vitest"
import { loadExamplesNode } from "../build/examples.node"
import { discoverNode } from "../discover.node"
import {
  type AgentFinding,
  type AgentValidationContext,
  createAgentValidationContext,
  formatFindings,
  hasErrors,
  levenshtein,
  nearestName,
  validateAgentMessages,
} from "./validateMessages"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(HERE, "..", "..", "..", "..")
const CLI = "packages/catalog/scripts/a2ui-validate.ts"

let context: AgentValidationContext

beforeAll(async () => {
  context = createAgentValidationContext({ components: await discoverNode() })
})

const validate = (input: unknown): AgentFinding[] => validateAgentMessages(input, { context })

const surface = (id = "s", catalogId: string = TSWEBUI_CATALOG_ID) => ({
  version: "1.0",
  createSurface: { surfaceId: id, catalogId },
})

const update = (components: readonly object[], id = "s") => ({
  version: "1.0",
  updateComponents: { surfaceId: id, components },
})

const data = (value: unknown, path = "/", id = "s") => ({
  version: "1.0",
  updateDataModel: { surfaceId: id, path, value },
})

const errors = (findings: readonly AgentFinding[]) =>
  findings.filter((item) => item.severity === "error")
const warnings = (findings: readonly AgentFinding[]) =>
  findings.filter((item) => item.severity === "warning")
const codes = (findings: readonly AgentFinding[]) => findings.map((item) => item.code)

describe("examples", () => {
  it("every component example (minimal and full) has no errors", async () => {
    const examples = await loadExamplesNode(await discoverNode())
    expect(examples.length).toBeGreaterThanOrEqual(96)
    for (const example of examples) {
      const found = errors(validate(example.messages))
      expect(found, `${example.component}/${example.name}`).toEqual([])
    }
  })
})

describe("input", () => {
  it("parses JSON text and reports line and column", () => {
    const [finding, ...rest] = validate('[\n  {"version": "1.0",}\n]')
    expect(rest).toEqual([])
    expect(finding).toMatchObject({ severity: "error", code: "INVALID_JSON", path: "" })
    expect(finding?.message).toMatch(/line 2, column 21/)
  })

  it("accepts an array, {messages} and a single message with matching pointers", () => {
    const bad = update([{ id: "root", component: "Text", txt: "x" }])
    expect(validate([surface(), bad]).find((f) => f.code === "UNKNOWN_PROP")?.path).toBe(
      "/1/updateComponents/components/0/txt"
    )
    expect(
      validate({ messages: [surface(), bad] }).find((f) => f.code === "UNKNOWN_PROP")?.path
    ).toBe("/messages/1/updateComponents/components/0/txt")
    expect(validate(bad).find((f) => f.code === "UNKNOWN_PROP")?.path).toBe(
      "/updateComponents/components/0/txt"
    )
  })

  it("rejects other input shapes", () => {
    expect(codes(validate(42))).toEqual(["INVALID_INPUT"])
  })

  it("reports an invalid envelope with a hint for the message kind", () => {
    const found = validate([{ version: "1.0", createSurfce: { surfaceId: "s" } }])
    expect(found[0]).toMatchObject({ code: "SCHEMA_INVALID", path: "/0" })
    expect(found[0]?.hint).toMatch(/Did you mean "createSurface"/)
  })

  it("is deterministic", () => {
    const input = [surface(), update([{ id: "root", component: "TextFeld", lable: "x" }])]
    expect(validate(input)).toEqual(validate(structuredClone(input)))
  })
})

describe("inline createSurface (VD8)", () => {
  const inline = (components: readonly object[], dataModel: object = {}) => ({
    version: "1.0",
    createSurface: { surfaceId: "s", catalogId: TSWEBUI_CATALOG_ID, components, dataModel },
  })
  const column = { id: "root", component: "Column", children: ["title"] }
  const title = { id: "title", component: "Text", text: { "@path": "/title" } }

  it("accepts components and data model, and a later update that refers to them", () => {
    expect(validate([inline([column, title], { title: "Hi" })])).toEqual([])
    expect(
      validate([
        inline([column, title]),
        update([
          { ...column, children: ["title", "more"] },
          { id: "more", component: "Text", text: "x" },
        ]),
      ])
    ).toEqual([])
  })

  it("reports schema, topology and data model errors at createSurface", () => {
    expect(
      validate([inline([{ id: "root", component: "Text", text: "x", txt: "x" }])]).find(
        (item) => item.code === "UNKNOWN_PROP"
      )?.path
    ).toBe("/0/createSurface/components/0/txt")
    expect(errors(validate([inline([column])]))).toEqual([
      expect.objectContaining({
        code: "DANGLING_REFERENCE",
        path: "/0/createSurface/components/0",
      }),
    ])
    let deep: object = {}
    for (let i = 0; i < 60; i++) deep = { a: deep }
    expect(errors(validate([inline([column, title], deep)]))).toEqual([
      expect.objectContaining({ code: "DATA_MODEL_DEPTH_EXCEEDED", path: "/0/createSurface" }),
    ])
  })

  it("lints against the inline data model", () => {
    const at = { id: "root", component: "DateTimeInput", label: "At", value: { "@path": "/at" } }
    const found = validate([
      inline([{ ...at, enableDate: true, enableTime: true }], { at: "2026-01-01T10:00:00" }),
    ])
    expect(codes(warnings(found))).toContain("DATE_WITHOUT_OFFSET")
  })
})

describe("schema errors with hints", () => {
  it("UNKNOWN_PROP: a typo gets the nearest prop and the allowed list, one finding", () => {
    const found = validate([
      surface(),
      update([
        {
          id: "root",
          component: "TextField",
          label: "Name",
          value: { "@path": "/name" },
          lable: "Name",
        },
      ]),
    ])
    expect(found).toHaveLength(1)
    const [finding] = found
    expect(finding).toMatchObject({
      severity: "error",
      code: "UNKNOWN_PROP",
      path: "/1/updateComponents/components/0/lable",
      component: "TextField",
      componentId: "root",
    })
    expect(finding?.hint).toMatch(/^Did you mean "label"\? Allowed props of TextField: .*value/)
  })

  it("UNKNOWN_PROP in a union branch picks the matching branch only", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "AppShell", content: "main", sidebar: "nav" },
        { id: "main", component: "Text", text: "x" },
        {
          id: "nav",
          component: "Sidebar",
          items: [{ id: "a", label: "A", lable: "B" }],
        },
      ]),
    ])
    expect(errors(found)).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_PROP",
        path: "/1/updateComponents/components/2/items/0/lable",
        hint: expect.stringMatching(/^Did you mean "label"\? Allowed keys here:/),
      }),
    ])
  })

  it("UNKNOWN_COMPONENT gets the nearest component name", () => {
    const found = validate([surface(), update([{ id: "root", component: "TextFeld" }])])
    expect(found).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_COMPONENT",
        path: "/1/updateComponents/components/0/component",
        hint: 'Did you mean "TextField"?',
      }),
    ])
  })

  it("MISSING_REQUIRED_PROP names the prop and its catalog description", () => {
    const found = validate([surface(), update([{ id: "root", component: "Text" }])])
    expect(found).toEqual([
      expect.objectContaining({
        code: "MISSING_REQUIRED_PROP",
        path: "/1/updateComponents/components/0/text",
        hint: expect.stringMatching(/^Add "text": \S/),
      }),
    ])
  })

  it("INVALID_ENUM lists the allowed values", () => {
    const found = validate([
      surface(),
      update([
        {
          id: "root",
          component: "TextField",
          label: "A",
          value: { "@path": "/a" },
          variant: "long",
        },
      ]),
    ])
    expect(found).toEqual([
      expect.objectContaining({
        code: "INVALID_ENUM",
        path: "/1/updateComponents/components/0/variant",
        hint: expect.stringContaining('"longText"'),
      }),
    ])
  })

  it("INVALID_VALUE collapses union noise into one finding with the expected shape", () => {
    const found = validate([surface(), update([{ id: "root", component: "Text", text: {} }])])
    expect(found).toEqual([
      expect.objectContaining({
        code: "INVALID_VALUE",
        path: "/1/updateComponents/components/0/text",
        message: expect.stringContaining('a data binding {"@path": "/..."}'),
      }),
    ])
  })

  it("UNKNOWN_CATALOG lists the supported catalogIds", () => {
    const found = validate([
      surface("s", "https://example.com/catalog.json"),
      update([{ id: "root", component: "Text", text: "x" }]),
    ])
    expect(found).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_CATALOG",
        path: "/0/createSurface/catalogId",
        hint: expect.stringContaining(BASIC_CATALOG_ID),
      }),
    ])
    expect(found[0]?.hint).toContain(TSWEBUI_CATALOG_ID)
  })

  it("checks a component against the catalog it names", () => {
    const basic = { "@catalogId": BASIC_CATALOG_ID }
    const column = { id: "root", component: "Column", children: ["t"], ...basic }
    const text = { id: "t", component: "Text", text: "x", ...basic }
    expect(validate([surface(), update([column, text])])).toEqual([])
    const bare = { version: "1.0", createSurface: { surfaceId: "s" } }
    expect(validate([bare, update([column, text])])).toEqual([])
    const ours = validate([surface(), update([column, { ...text, align: "end" }])])
    expect(ours).toMatchObject([
      { code: "UNKNOWN_PROP", path: "/1/updateComponents/components/1/align" },
    ])
  })

  it("UNKNOWN_CATALOG names a component or a call without a catalog", () => {
    const text = { id: "root", component: "Text", text: "x" }
    const bare = { version: "1.0", createSurface: { surfaceId: "s" } }
    const at = "/1/updateComponents/components/0"
    expect(validate([bare, update([text])])).toMatchObject([{ code: "UNKNOWN_CATALOG", path: at }])
    const call = { "@call": "formatString", catalogId: "nope", args: { value: "x" } }
    expect(validate([surface(), update([{ ...text, text: call }])])).toMatchObject([
      { code: "UNKNOWN_CATALOG", path: `${at}/text`, componentId: "root" },
    ])
  })

  it("validates basic catalog surfaces against the basic catalog", () => {
    const found = validate([
      surface("s", BASIC_CATALOG_ID),
      update([{ id: "root", component: "Table", rows: { "@path": "/rows" }, columns: [] }]),
    ])
    expect(codes(errors(found))).toEqual(["UNKNOWN_COMPONENT"])
  })
})

describe("topology", () => {
  it("MISSING_ROOT", () => {
    const found = validate([surface(), update([{ id: "main", component: "Text", text: "x" }])])
    expect(codes(errors(found))).toEqual(["MISSING_ROOT"])
    expect(found[0]?.path).toBe("/1/updateComponents/components")
  })

  it("CYCLE after merging all updateComponents of the surface", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "Column", children: ["a"] },
        { id: "a", component: "Card", child: "b" },
      ]),
      update([{ id: "b", component: "Card", child: "a" }]),
    ])
    const cycle = found.find((item) => item.code === "CYCLE")
    expect(cycle).toMatchObject({ severity: "error", componentId: "a" })
    expect(cycle?.path).toBe("/1/updateComponents/components/1")
  })

  it("DANGLING_REFERENCE and ORPHAN use catalog child slots from the binding map", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "AppShell", content: "main" },
        { id: "lost", component: "Text", text: "x" },
      ]),
    ])
    expect(codes(errors(found))).toEqual(["DANGLING_REFERENCE", "ORPHAN"])
  })

  it("reports a component under a parent it may not stand under", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "Column", children: ["bar"] },
        { id: "bar", component: "TopBar" },
      ]),
    ])
    expect(errors(found)).toEqual([
      {
        severity: "error",
        code: "UNALLOWED_PARENT",
        path: "/1/updateComponents/components/1",
        component: "TopBar",
        componentId: "bar",
        message:
          "Component 'bar' (TopBar) cannot be placed under parent 'root' (Column). Allowed parents: ['AppShell'].",
        hint: expect.stringContaining("allowed parent"),
      },
    ])
  })

  it("reports DUPLICATE_ID inside one message", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "Text", text: "a" },
        { id: "root", component: "Text", text: "b" },
      ]),
    ])
    expect(found).toContainEqual(
      expect.objectContaining({ code: "MULTIPLE_ROOTS", path: "/1/updateComponents/components/1" })
    )
  })
})

describe("lint warnings", () => {
  it("COLLECTION_ACTION_LITERAL for Table.rowAction over literal rows", () => {
    const found = validate([
      surface(),
      update([
        {
          id: "root",
          component: "Table",
          columns: [{ key: "id", title: "Id" }],
          rows: [{ id: 1 }],
          rowAction: { event: { name: "open", context: { id: { "@path": "id" } } } },
        },
      ]),
    ])
    expect(warnings(found)).toContainEqual(
      expect.objectContaining({
        severity: "warning",
        code: "COLLECTION_ACTION_LITERAL",
        path: "/1/updateComponents/components/0/rowAction",
        hint: expect.stringContaining('"rows": {"@path": "/rows"}'),
      })
    )
  })

  it("COLLECTION_ACTION_LITERAL for Table.rowActions.*.action over literal rows, none when bound", () => {
    const table = (rows: unknown) => [
      surface(),
      update([
        {
          id: "root",
          component: "Table",
          columns: [{ key: "id", title: "Id" }],
          rows,
          rowActions: [
            { icon: "delete", label: "Delete", action: { event: { name: "delete" } } },
            {
              icon: "edit",
              label: "Edit",
              action: { event: { name: "edit", context: { id: { "@path": "id" } } } },
            },
          ],
        },
      ]),
    ]
    const literal = warnings(validate(table([{ id: 1 }]))).filter(
      (item) => item.code === "COLLECTION_ACTION_LITERAL"
    )
    expect(literal).toEqual([
      expect.objectContaining({ path: "/1/updateComponents/components/0/rowActions/0/action" }),
      expect.objectContaining({
        severity: "warning",
        code: "COLLECTION_ACTION_LITERAL",
        path: "/1/updateComponents/components/0/rowActions/1/action",
        message: expect.stringContaining("Table.rowActions.*.action"),
        hint: expect.stringContaining('"rows": {"@path": "/rows"}'),
      }),
    ])
    expect(codes(warnings(validate(table({ "@path": "/rows" }))))).not.toContain(
      "COLLECTION_ACTION_LITERAL"
    )
  })

  it("COLLECTION_ACTION_LITERAL for Kanban over literal cards, none when bound", () => {
    const kanban = (cards: unknown) => [
      surface(),
      update([
        {
          id: "root",
          component: "Kanban",
          columns: [{ id: "todo", label: "To do" }],
          cards,
          openAction: { event: { name: "open" } },
        },
      ]),
    ]
    const literal = validate(kanban([{ id: "c1", column: "todo", title: "A" }]))
    expect(errors(literal)).toEqual([])
    expect(codes(warnings(literal))).toEqual(["COLLECTION_ACTION_LITERAL"])
    expect(validate(kanban({ "@path": "/cards" }))).toEqual([])
  })

  it("OUTPUT_PROP_LITERAL for a literal two-way prop, none when bound", () => {
    const literal = validate([
      surface(),
      update([{ id: "root", component: "TextField", label: "Name", value: "Jan" }]),
    ])
    expect(literal).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/value",
        hint: expect.stringContaining('"value": {"@path": "/ui/root/value"}'),
      }),
    ])
    const bound = validate([
      surface(),
      update([{ id: "root", component: "TextField", label: "Name", value: { "@path": "/name" } }]),
    ])
    expect(bound).toEqual([])
  })

  it("OUTPUT_PROP_LITERAL for literal Form dirty and touched, none when bound", () => {
    const form = (dirty: unknown, touched: unknown) => [
      surface(),
      update([
        { id: "root", component: "Form", rows: [{ items: [{ child: "name" }] }], dirty, touched },
        { id: "name", component: "TextField", label: "Name", value: { "@path": "/form/name" } },
      ]),
    ]
    const literal = validate(form(false, false))
    // DataBinding-only props: the schema check rejects the literal too.
    expect(codes(errors(literal))).toEqual(["INVALID_VALUE", "INVALID_VALUE"])
    expect(warnings(literal)).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/dirty",
        hint: expect.stringContaining('"dirty": {"@path": "/ui/root/dirty"}'),
      }),
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/touched",
        hint: expect.stringContaining('"touched": {"@path": "/ui/root/touched"}'),
      }),
    ])
    expect(validate(form({ "@path": "/ui/form/dirty" }, { "@path": "/ui/form/touched" }))).toEqual(
      []
    )
  })

  it("OUTPUT_PROP_LITERAL for literal Calendar view and date, none when bound", () => {
    const calendar = (view: unknown, date: unknown) => [
      surface(),
      update([{ id: "root", component: "Calendar", view, date }]),
    ]
    const literal = validate(calendar("week", "2026-11-03"))
    // Both props accept a literal, so only the warnings appear.
    expect(errors(literal)).toEqual([])
    expect(warnings(literal)).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/date",
        hint: expect.stringContaining('"date": {"@path": "/ui/root/date"}'),
      }),
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/view",
        hint: expect.stringContaining('"view": {"@path": "/ui/root/view"}'),
      }),
    ])
    expect(validate(calendar({ "@path": "/ui/cal/view" }, { "@path": "/ui/cal/date" }))).toEqual([])
  })

  it("OUTPUT_PROP_LITERAL for literal AppShell sidePanelOpen and sidePanelWidth, none when bound", () => {
    const shell = (sidePanelOpen: unknown, sidePanelWidth: unknown) => [
      surface(),
      update([
        {
          id: "root",
          component: "AppShell",
          content: "main",
          sidePanel: "chat",
          sidePanelOpen,
          sidePanelWidth,
        },
        { id: "main", component: "Text", text: "Main" },
        { id: "chat", component: "Text", text: "Chat" },
      ]),
    ]
    const literal = validate(shell(true, "24rem"))
    // Both props accept a literal, so only the warnings appear.
    expect(errors(literal)).toEqual([])
    expect(warnings(literal)).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/sidePanelOpen",
        hint: expect.stringContaining('"sidePanelOpen": {"@path": "/ui/root/sidePanelOpen"}'),
      }),
      expect.objectContaining({
        severity: "warning",
        code: "OUTPUT_PROP_LITERAL",
        path: "/1/updateComponents/components/0/sidePanelWidth",
        hint: expect.stringContaining('"sidePanelWidth": {"@path": "/ui/root/sidePanelWidth"}'),
      }),
    ])
    expect(
      validate(
        shell({ "@path": "/ui/shell/sidePanelOpen" }, { "@path": "/ui/shell/sidePanelWidth" })
      )
    ).toEqual([])
  })

  it("MODAL_WITHOUT_TRIGGER suggests Window with modal", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "Modal", content: "body" },
        { id: "body", component: "Text", text: "x" },
      ]),
    ])
    expect(codes(errors(found))).toEqual(["MISSING_REQUIRED_PROP"])
    expect(warnings(found)).toEqual([
      expect.objectContaining({
        code: "MODAL_WITHOUT_TRIGGER",
        path: "/1/updateComponents/components/0",
        hint: expect.stringContaining('"modal": true'),
      }),
    ])
  })

  it("DATE_WITHOUT_OFFSET for a date-time literal and a bound data model value", () => {
    const input = (value: unknown) => [
      surface(),
      update([
        {
          id: "root",
          component: "DateTimeInput",
          enableDate: true,
          enableTime: true,
          value,
        },
      ]),
      data({ when: "2026-10-16T14:30:00" }),
    ]
    const literal = validate(input("2026-10-16T14:30"))
    expect(codes(literal)).toEqual(["OUTPUT_PROP_LITERAL", "DATE_WITHOUT_OFFSET"])
    expect(literal[1]?.hint).toContain('"2026-10-16T14:30:00+02:00"')
    const bound = validate(input({ "@path": "/when" }))
    expect(bound).toEqual([
      expect.objectContaining({
        code: "DATE_WITHOUT_OFFSET",
        message: expect.stringContaining("data path /when"),
      }),
    ])
    expect(codes(validate(input("2026-10-16T14:30:00+02:00")))).toEqual(["OUTPUT_PROP_LITERAL"])
  })
})

describe("helpers", () => {
  it("levenshtein and nearestName", () => {
    expect(levenshtein("lable", "label")).toBe(2)
    expect(levenshtein("", "abc")).toBe(3)
    expect(nearestName("lable", ["value", "label"])).toBe("label")
    expect(nearestName("zzzzzz", ["label"])).toBeUndefined()
    expect(nearestName("textfield", ["TextField"])).toBe("TextField")
  })

  it("formatFindings prints one line per finding, the hint and a summary", () => {
    const found = validate([
      surface(),
      update([
        { id: "root", component: "TextField", label: "A", value: { "@path": "/a" }, lable: "B" },
      ]),
    ])
    const text = formatFindings(found)
    expect(text).toContain(
      "error UNKNOWN_PROP /1/updateComponents/components/0/lable [TextField#root]"
    )
    expect(text).toContain('  hint: Did you mean "label"?')
    expect(text.trimEnd().endsWith("1 error, 0 warnings")).toBe(true)
    expect(hasErrors(found)).toBe(true)
    expect(hasErrors([])).toBe(false)
  })

  it("accepts components or a prebuilt catalog instead of a context", async () => {
    const components = await discoverNode()
    const input = [surface(), update([{ id: "root", component: "Text", text: "x" }])]
    expect(validateAgentMessages(input, { components })).toEqual([])
    expect(
      validateAgentMessages(input, { catalog: context.catalog, bindingMap: context.bindingMap })
    ).toEqual([])
  })
})

// One spawn is the end-to-end check of the CLI (Vite load, stdin, --json, exit code). Argument
// parsing and the usage errors are tested in-process in packages/catalog/scripts/a2ui-validate.test.ts.
describe("a2ui-validate CLI", () => {
  const run = (args: readonly string[], stdin?: string) =>
    spawnSync(process.execPath, ["--experimental-strip-types", CLI, ...args], {
      cwd: REPO_ROOT,
      input: stdin,
      encoding: "utf8",
      env: { ...process.env, INIT_CWD: REPO_ROOT },
    })

  it("exits 1 on a typo and --json prints the findings with the hint", () => {
    const input = JSON.stringify([
      surface(),
      update([
        { id: "root", component: "TextField", label: "A", value: { "@path": "/a" }, lable: "B" },
      ]),
    ])
    const json = run(["--json", "-"], input)
    expect(json.status).toBe(1)
    const parsed = JSON.parse(json.stdout) as AgentFinding[]
    expect(parsed.map((item) => item.code)).toEqual(["UNKNOWN_PROP"])
    expect(parsed[0]?.hint).toContain('Did you mean "label"?')
  })
})
