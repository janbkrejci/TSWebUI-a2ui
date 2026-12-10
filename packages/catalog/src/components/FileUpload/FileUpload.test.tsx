/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { type RendererConfig, RendererProvider } from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/FileUpload/schema"
import { formatFileSize } from "@tswebui/schemas/runtime/format"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { AgentUrlProvider } from "../../runtime/agentUrl"
import {
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import {
  type FileRef,
  UploadError,
  type UploadOptions,
  type UploadService,
  UploadServiceProvider,
} from "../../runtime/upload"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { ACCEPT_ALIASES, expandAccept, matchesAccept, toFileRefs } from "./FileUpload"
import FileUploadDefinition from "./index"

// FileUpload (C31 parts 1 and 2). architecture.md §10.2 mapping: (1) schema and the full example;
// (2) bound read of value (invalid items skipped, single mode keeps one, external updates);
// (3) 2W write of the FileRef array after each upload batch and each removal; (4) exact
// changeAction, enterAction and escapeAction payloads with `value`; (5) the implicit required
// check and an explicit `length` check, aria-invalid and aria-describedby; (6) keyboard on the drop
// zone (Tab, Enter, Space, Escape) and ARIA (role=button, accessible name, aria-labels of row
// buttons); (7) vitest-axe with files, without a label, add link and hideLabel; (8) cs and en drop, add,
// rejection, download and remove texts. Part 2 adds: progress rows with cancel, failure rows with
// retry and remove, the write only after a successful upload, the Form submit gate during uploads,
// and their ARIA (progressbar, labelled row buttons, live failure text), axe and cs/en texts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("FileUpload", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "fileupload"
const LABEL = "Attachments"
const BOUND = { "@path": "/files" }

const ref = (name: string, size = 3, extra: Partial<FileRef> = {}): FileRef => ({
  id: `id-${name}`,
  name,
  size,
  type: "application/pdf",
  url: `/files/${name}`,
  ...extra,
})

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** A FileUpload root labelled "Attachments", bound to /files unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { files: [] }
) => surface([{ id: "root", component: "FileUpload", label: LABEL, value: BOUND, ...props }], data)

/** A fake upload service: each file becomes a FileRef named after it. */
function fakeService(fail: readonly string[] = []) {
  return {
    upload: vi.fn(async (file: File, _options?: UploadOptions): Promise<FileRef> => {
      if (fail.includes(file.name)) throw new Error("boom")
      return {
        id: `id-${file.name}`,
        name: file.name,
        size: file.size,
        type: file.type,
        url: `/files/${file.name}`,
      }
    }),
  }
}

/** Like `renderComponent`, with `service` injected through `UploadServiceProvider`. */
async function renderWith(
  messages: readonly unknown[],
  service: UploadService,
  locale: Language = "cs",
  agentBaseUrl?: string
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = componentHarness()
  const previous = getLanguage()
  setLocale(locale)
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const providers = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <UploadServiceProvider service={service}>
        <OverlayProvider>{children}</OverlayProvider>
      </UploadServiceProvider>
    </RendererProvider>
  )
  const wrapper =
    agentBaseUrl === undefined
      ? providers
      : ({ children }: { children?: ReactNode }) => (
          <AgentUrlProvider baseUrl={agentBaseUrl}>{providers({ children })}</AgentUrlProvider>
        )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
  })
}

const file = (name: string, size = 3, type = "application/pdf"): File => {
  const f = new File(["x".repeat(Math.min(size, 16))], name, { type })
  Object.defineProperty(f, "size", { value: size })
  return f
}

const input = (): HTMLInputElement => {
  const el = document.querySelector<HTMLInputElement>('input[type="file"]')
  if (el === null) throw new Error("file input not found")
  return el
}
const zone = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[role="button"][id^="a2ui-"]')
  if (el === null) throw new Error("drop zone not found")
  return el
}
const group = (): HTMLElement => screen.getByRole("group")
const rows = (): string[] =>
  Array.from(document.querySelectorAll("[data-file-row]")).map(
    (r) => r.querySelector(".truncate")?.textContent ?? ""
  )

const pick = (files: readonly File[]): void => {
  fireEvent.change(input(), { target: { files } })
}
const drop = (target: HTMLElement, files: readonly File[]): void => {
  const dataTransfer = { files, types: ["Files"] }
  fireEvent.dragEnter(target, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
}

const CHANGE = { event: { name: "filesChanged", context: { field: "files" } } }

describe("FileUpload schema and examples", () => {
  it("registers under the name FileUpload", () => {
    expect(FileUploadDefinition.name).toBe("FileUpload")
  })

  it("the full example lists the bound files", async () => {
    await renderComponent(full)
    expect(rows()).toEqual(["report.pdf", "empty.csv"])
  })

  it("matches the C31 props table", () => {
    const json = JSON.parse(JSON.stringify(schema)) as unknown
    const queue: unknown[] = [json]
    let props: Record<string, Record<string, unknown>> | undefined
    let required: unknown
    while (queue.length > 0 && props === undefined) {
      const node = queue.shift() as { properties?: Record<string, unknown>; allOf?: unknown[] }
      if (node?.properties?.accept !== undefined) {
        props = node.properties as Record<string, Record<string, unknown>>
        required = (node as { required?: unknown }).required
      } else if (Array.isArray(node?.allOf)) queue.push(...node.allOf)
    }
    if (props === undefined) throw new Error("props not found")
    expect(required).toEqual(["component"])
    expect(props.value?.$ref).toContain("DataBinding")
    expect(props.value?.default).toEqual([])
    expect(props.accept?.type).toBe("string")
    expect(props.multiple?.type).toBe("boolean")
    expect(props.multiple?.default).toBe(false)
    expect(props.maxSize?.type).toBe("number")
    expect(props.maxFiles?.type).toBe("integer")
    expect(props.showDropZone?.default).toBe(true)
    expect(props.dropLabel?.$ref).toContain("DynamicString")
    expect(props.addFileLabel?.$ref).toContain("DynamicString")
    expect(props.label?.$ref).toContain("DynamicString")
    for (const name of [
      "required",
      "disabled",
      "readOnly",
      "placeholder",
      "hint",
      "error",
      "hideLabel",
      "autofocus",
      "changeAction",
      "enterBehavior",
      "enterAction",
      "escapeAction",
      "excludeFromSubmit",
    ]) {
      expect(props[name], name).toBeDefined()
    }
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "c", component: "FileUpload" }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, value: BOUND })).toBe(true)
    expect(validate({ ...base, value: [] })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(validate({ ...base, multiple: "yes" })).toBe(false)
    expect(validate({ ...base, maxFiles: 0 })).toBe(false)
    expect(validate({ ...base, maxFiles: 1.5 })).toBe(false)
    expect(validate({ ...base, maxSize: -1 })).toBe(false)
  })
})

describe("FileUpload accept", () => {
  it.each([
    ["excel", ACCEPT_ALIASES.excel?.join(",")],
    ["word", ACCEPT_ALIASES.word?.join(",")],
    ["image", "image/*"],
    ["pdf", ".pdf,application/pdf"],
    ["text", ".txt,text/plain"],
    ["json", ".json,application/json"],
    ["markdown", ".md,text/markdown"],
    ["zip", ".zip,.7z,.rar,application/zip,application/x-7z-compressed,application/vnd.rar"],
    ["PDF", ".pdf,application/pdf"],
    ["csv", ".csv"],
    [".CSV", ".CSV"],
    ["application/xml", "application/xml"],
    [" pdf , csv ,, image ", ".pdf,application/pdf,.csv,image/*"],
    ["pdf,.pdf,application/pdf,image,image/*", ".pdf,application/pdf,image/*"],
    ["", undefined],
    [" , ", undefined],
    [undefined, undefined],
  ])("expands %j", (accept, expected) => {
    expect(expandAccept(accept)).toBe(expected)
  })

  it("the excel and word aliases include extensions and Office MIME types", () => {
    expect(ACCEPT_ALIASES.excel).toEqual([
      ".xls",
      ".xlsx",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ])
    expect(ACCEPT_ALIASES.word).toEqual([
      ".doc",
      ".docx",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ])
  })

  it("matchesAccept checks extension, wildcard and exact MIME", () => {
    const pdf = { name: "A.PDF", type: "" }
    expect(matchesAccept(pdf, undefined)).toBe(true)
    expect(matchesAccept(pdf, ".pdf")).toBe(true)
    expect(matchesAccept(pdf, ".csv")).toBe(false)
    expect(matchesAccept({ name: "x.png", type: "image/png" }, "image/*")).toBe(true)
    expect(matchesAccept({ name: "x.txt", type: "text/plain" }, "image/*")).toBe(false)
    expect(matchesAccept({ name: "x", type: "Application/PDF" }, "application/pdf")).toBe(true)
    expect(matchesAccept({ name: "x", type: "application/json" }, "application/pdf")).toBe(false)
  })

  it("the input gets the expanded accept and a dropped non-matching file is ignored", async () => {
    const service = fakeService()
    const view = await renderWith(field({ accept: "pdf,image", multiple: true }), service)
    expect(input()).toHaveAttribute("accept", ".pdf,application/pdf,image/*")
    drop(zone(), [file("notes.txt", 3, "text/plain"), file("a.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf")]))
    expect(service.upload).toHaveBeenCalledTimes(1)
  })

  it("toFileRefs keeps valid items only", () => {
    expect(toFileRefs(undefined)).toEqual([])
    expect(toFileRefs({ id: "x" })).toEqual([])
    expect(toFileRefs([ref("a"), { id: 1 }, null, ref("b")])).toEqual([ref("a"), ref("b")])
  })
})

describe("FileUpload binding and writes", () => {
  it("reads the bound value, skips invalid items and follows external updates", async () => {
    const view = await renderComponent(
      field({ multiple: true }, { files: [ref("a.pdf"), { name: "bad" }, ref("b.pdf")] })
    )
    expect(rows()).toEqual(["a.pdf", "b.pdf"])
    await view.push([dataModel("/files", [ref("c.pdf")])])
    expect(rows()).toEqual(["c.pdf"])
    await view.push([dataModel("/files", "nope")])
    expect(rows()).toEqual([])
    expectNoRenderErrors(view)
  })

  it("single mode shows at most one file", async () => {
    await renderComponent(field({}, { files: [ref("a.pdf"), ref("b.pdf")] }))
    expect(rows()).toEqual(["a.pdf"])
  })

  it("picking files uploads them through the service and writes the FileRefs", async () => {
    const service = fakeService()
    const view = await renderWith(field({ multiple: true }), service)
    pick([file("a.pdf"), file("b.pdf", 5)])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf"), ref("b.pdf", 5)]))
    expect(service.upload).toHaveBeenCalledTimes(2)
    expect(rows()).toEqual(["a.pdf", "b.pdf"])
    expect(input().value).toBe("")
  })

  it("dropping files uploads them and appends to the current value", async () => {
    const service = fakeService()
    const view = await renderWith(field({ multiple: true }, { files: [ref("a.pdf")] }), service)
    drop(zone(), [file("b.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf"), ref("b.pdf")]))
    expect(zone()).not.toHaveAttribute("data-dragging")
  })

  it("drag enter and leave highlight the zone with a depth counter", async () => {
    await renderWith(field(), fakeService())
    const dataTransfer = { files: [], types: ["Files"] }
    fireEvent.dragEnter(zone(), { dataTransfer })
    fireEvent.dragEnter(zone(), { dataTransfer })
    expect(zone()).toHaveAttribute("data-dragging")
    fireEvent.dragLeave(zone(), { dataTransfer })
    expect(zone()).toHaveAttribute("data-dragging")
    fireEvent.dragLeave(zone(), { dataTransfer })
    expect(zone()).not.toHaveAttribute("data-dragging")
  })

  it("single mode: a second pick replaces and a two-file drop keeps the first", async () => {
    const service = fakeService()
    const view = await renderWith(field({}, { files: [ref("old.pdf")] }), service)
    pick([file("a.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf")]))
    drop(zone(), [file("b.pdf"), file("c.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("b.pdf")]))
    expect(service.upload).toHaveBeenCalledTimes(2)
    expect(rows()).toEqual(["b.pdf"])
  })

  it("dedupes by name and size within a batch and against the value", async () => {
    const service = fakeService()
    const view = await renderWith(field({ multiple: true }, { files: [ref("a.pdf")] }), service)
    pick([file("a.pdf"), file("b.pdf"), file("b.pdf"), file("a.pdf", 7)])
    await waitFor(() =>
      expect(view.data("/files")).toEqual([ref("a.pdf"), ref("b.pdf"), ref("a.pdf", 7)])
    )
    expect(service.upload).toHaveBeenCalledTimes(2)
  })

  it("remove writes the array without the item and fires changeAction", async () => {
    const view = await renderWith(
      field({ multiple: true, changeAction: CHANGE }, { files: [ref("a.pdf"), ref("b.pdf")] }),
      fakeService()
    )
    await view.user.click(screen.getByRole("button", { name: "Odstranit a.pdf" }))
    expect(view.data("/files")).toEqual([ref("b.pdf")])
    expect(rows()).toEqual(["b.pdf"])
    expect(zone()).toHaveFocus()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("filesChanged")
    expect(view.dispatched[0]?.action.sourceComponentId).toBe("root")
    expect(view.dispatched[0]?.action.context).toEqual({ field: "files", value: [ref("b.pdf")] })
  })
})

describe("FileUpload uploadUrl", () => {
  it.each([
    ["the default", {}, undefined, "/api/uploads"],
    ["the prop", { uploadUrl: "/custom/up" }, undefined, "/custom/up"],
    ["the default against the agent", {}, "http://agent.test/", "http://agent.test/api/uploads"],
    [
      "the prop against the agent",
      { uploadUrl: "files" },
      "http://agent.test",
      "http://agent.test/files",
    ],
    [
      "an absolute prop",
      { uploadUrl: "https://up.test/x" },
      "http://agent.test",
      "https://up.test/x",
    ],
  ] as const)("uploads to %s", async (_label, props, agentBaseUrl, expected) => {
    const service = fakeService()
    const view = await renderWith(field(props), service, "cs", agentBaseUrl)
    pick([file("a.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf")]))
    expect(service.upload.mock.calls[0]?.[1]?.url).toBe(expected)
  })
})

describe("FileUpload limits", () => {
  it.each([
    ["cs", "Soubor big.pdf je větší než 1 kB"],
    ["en", "File big.pdf is larger than 1 kB"],
  ] as const)("maxSize rejects larger files (%s)", async (locale, message) => {
    const service = fakeService()
    const view = await renderWith(
      field({ multiple: true, maxSize: 1024 }),
      service,
      locale as Language
    )
    pick([file("big.pdf", 2048), file("ok.pdf", 1024)])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("ok.pdf", 1024)]))
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(service.upload).toHaveBeenCalledTimes(1)
    expect(service.upload.mock.calls[0]?.[0].name).toBe("ok.pdf")
  })

  it.each([
    ["cs", "Lze nahrát nejvýše 2 soubory"],
    ["en", "At most 2 files can be uploaded"],
  ] as const)("maxFiles rejects extra files (%s)", async (locale, message) => {
    const service = fakeService()
    const view = await renderWith(
      field({ multiple: true, maxFiles: 2 }, { files: [ref("a.pdf")] }),
      service,
      locale as Language
    )
    pick([file("b.pdf"), file("c.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf"), ref("b.pdf")]))
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(service.upload).toHaveBeenCalledTimes(1)

    pick([file("d.pdf")])
    expect(service.upload).toHaveBeenCalledTimes(1)
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it("a new pick clears earlier rejection messages", async () => {
    const view = await renderWith(field({ maxSize: 10 }), fakeService())
    pick([file("big.pdf", 20)])
    expect(await screen.findByText(/big\.pdf/)).toBeInTheDocument()
    pick([file("ok.pdf", 5)])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("ok.pdf", 5)]))
    expect(screen.queryByText(/big\.pdf/)).toBeNull()
  })
})

describe("FileUpload actions", () => {
  it("changeAction after an upload batch carries the whole value", async () => {
    const view = await renderWith(
      field({ multiple: true, changeAction: CHANGE }, { files: [ref("a.pdf")] }),
      fakeService()
    )
    pick([file("b.pdf"), file("c.pdf")])
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched[0]?.action.context).toEqual({
      field: "files",
      value: [ref("a.pdf"), ref("b.pdf"), ref("c.pdf")],
    })
  })

  it("a batch where every upload fails writes nothing and fires nothing", async () => {
    const service = fakeService(["a.pdf", "b.pdf"])
    const view = await renderWith(field({ multiple: true, changeAction: CHANGE }), service)
    pick([file("a.pdf"), file("b.pdf")])
    await waitFor(() => expect(service.upload).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(document.querySelectorAll('[data-file-pending="failed"]')).toHaveLength(2)
    )
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
  })

  it("a partly successful batch writes the successes and keeps a failure row", async () => {
    const view = await renderWith(field({ multiple: true }), fakeService(["a.pdf"]))
    pick([file("a.pdf"), file("b.pdf")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("b.pdf")]))
    expect(rows()).toEqual(["b.pdf"])
    const failed = document.querySelector('[data-file-pending="failed"]')
    expect(failed).toHaveTextContent("a.pdf")
    expect(failed).toHaveTextContent("Nahrání selhalo")
  })
})

describe("FileUpload keyboard and ARIA", () => {
  it("Tab focuses the zone; Enter and Space open the picker", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {})
    onTestFinished(() => click.mockRestore())
    const view = await renderWith(field(), fakeService())
    await view.user.tab()
    expect(zone()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(click).toHaveBeenCalledTimes(1)
    await view.user.keyboard(" ")
    expect(click).toHaveBeenCalledTimes(2)
    await view.user.click(zone())
    expect(click).toHaveBeenCalledTimes(3)
  })

  it("Enter fires enterAction instead of opening the picker; Escape fires escapeAction", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {})
    onTestFinished(() => click.mockRestore())
    const view = await renderWith(
      field(
        {
          multiple: true,
          enterAction: { event: { name: "filesEnter" } },
          escapeAction: { event: { name: "filesEscape" } },
        },
        { files: [ref("a.pdf")] }
      ),
      fakeService()
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(click).not.toHaveBeenCalled()
    await view.user.keyboard("{Escape}")
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["filesEnter", "filesEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: [ref("a.pdf")] })
    expect(view.dispatched[1]?.action.context).toEqual({ value: [ref("a.pdf")] })
    await view.user.keyboard(" ")
    expect(click).toHaveBeenCalledTimes(1)
  })

  it("the zone is a button named by the label and the drop text", async () => {
    await renderComponent(field({ required: true }))
    expect(zone()).toHaveAttribute("role", "button")
    expect(zone()).toHaveAttribute("tabindex", "0")
    expect(zone()).not.toHaveAttribute("aria-required")
    expect(screen.getByRole("button", { name: /^Attachments.*Přetáhněte soubor sem/ })).toBe(zone())
  })

  it("hideLabel names the zone by aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).toBeNull()
    expect(screen.getByRole("button", { name: LABEL })).toBe(zone())
  })

  it("rows: size 0 is a size, download link and remove button are labelled", async () => {
    await renderComponent(field({ multiple: true }, { files: [ref("empty.csv", 0)] }))
    const row = document.querySelector("[data-file-row]") as HTMLElement
    expect(row).toHaveTextContent(formatFileSize(0, "cs-CZ"))
    expect(row.textContent).toBe(`empty.csv${formatFileSize(0, "cs-CZ")}`)
    const link = screen.getByRole("link", { name: "Stáhnout empty.csv" })
    expect(link).toHaveAttribute("href", "/files/empty.csv")
    expect(link).toHaveAttribute("download", "empty.csv")
    expect(link).toHaveAttribute("target", "_blank")
    expect(screen.getByRole("button", { name: "Odstranit empty.csv" })).toBeInTheDocument()
  })

  it("a row without url has no download link", async () => {
    await renderComponent(field({}, { files: [ref("a.pdf", 3, { url: "" })] }))
    expect(screen.queryByRole("link")).toBeNull()
  })
})

describe("FileUpload readOnly and disabled", () => {
  it.each([
    ["readOnly", { readOnly: true }, "0"],
    ["disabled", { disabled: true }, "-1"],
  ])("%s hides the zone, add link and remove buttons", async (_name, props, tabIndex) => {
    const service = fakeService()
    const view = await renderWith(
      field({ multiple: true, changeAction: CHANGE, ...props }, { files: [ref("a.pdf")] }),
      service
    )
    expect(document.querySelector('[role="button"]')).toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.getByRole("link", { name: "Stáhnout a.pdf" })).toBeInTheDocument()
    expect(group()).toHaveAttribute("tabindex", tabIndex)
    expect(screen.getByRole("group", { name: LABEL })).toBe(group())
    expect(input()).toBeDisabled()
    drop(group(), [file("b.pdf")])
    await Promise.resolve()
    expect(service.upload).not.toHaveBeenCalled()
    expect(view.data("/files")).toEqual([ref("a.pdf")])
    expect(view.dispatched).toHaveLength(0)
  })

  it("readOnly group is focusable, disabled is not", async () => {
    const view = await renderComponent(
      field({ readOnly: { "@path": "/ro" } }, { files: [], ro: true })
    )
    await view.user.tab()
    expect(group()).toHaveFocus()
    await view.push([dataModel("/ro", false)])
    expect(zone()).toBeInTheDocument()
  })

  it("showDropZone false with readOnly shows no add link", async () => {
    await renderComponent(field({ showDropZone: false, readOnly: true }))
    expect(screen.queryByRole("button")).toBeNull()
  })
})

describe("FileUpload add link", () => {
  it("showDropZone false shows the add link that opens the picker", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {})
    onTestFinished(() => click.mockRestore())
    const view = await renderWith(field({ showDropZone: false }), fakeService())
    const add = screen.getByRole("button", { name: /Přidat soubor$/ })
    expect(add.tagName).toBe("BUTTON")
    expect(document.querySelector("[data-dragging]")).toBeNull()
    await view.user.click(add)
    expect(click).toHaveBeenCalledTimes(1)
  })

  it("addFileLabel overrides the add text", async () => {
    await renderComponent(field({ showDropZone: false, addFileLabel: "Attach" }))
    expect(screen.getByRole("button", { name: /Attach$/ })).toBeInTheDocument()
  })

  it("dropLabel overrides the drop text", async () => {
    await renderComponent(field({ dropLabel: "Drop it" }))
    expect(zone()).toHaveTextContent("Drop it")
  })
})

describe("FileUpload checks", () => {
  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "required with an empty value shows its message after blur (%s)",
    async (locale, message) => {
      const view = await renderComponent(field({ required: true }), { locale })
      await view.user.tab()
      expect(screen.queryByText(message)).toBeNull()
      await view.user.tab()
      const shown = screen.getByText(message)
      expect(zone()).toHaveAttribute("aria-invalid", "true")
      expect(zone()).toHaveAttribute("aria-describedby", shown.id)
      expect(await axe(view.container)).toHaveNoViolations()
    }
  )

  it("an explicit length check shows after blur and clears when satisfied", async () => {
    const view = await renderWith(
      field({
        multiple: true,
        "@checks": [
          {
            condition: { "@call": "length", args: { value: BOUND, min: 2 } },
            message: "Attach two.",
          },
        ],
      }),
      fakeService()
    )
    await view.user.tab()
    await view.user.tab()
    expect(screen.getByText("Attach two.")).toBeInTheDocument()
    pick([file("a.pdf"), file("b.pdf")])
    await waitFor(() => expect(screen.queryByText("Attach two.")).toBeNull())
    expect(zone()).not.toHaveAttribute("aria-invalid")
  })
})

describe("FileUpload axe", () => {
  it.each([
    ["with files", { multiple: true }, { files: [ref("a.pdf"), ref("b.csv", 0)] }],
    ["no label", { label: undefined }, { files: [] }],
    ["add link", { showDropZone: false }, { files: [ref("a.pdf")] }],
    ["hideLabel", { hideLabel: true }, { files: [] }],
  ])("%s has no axe violations", async (_name, props, data) => {
    const view = await renderComponent(field(props, data))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("FileUpload locale", () => {
  it.each([
    [
      "cs",
      "Přetáhněte soubor sem nebo klikněte pro nahrání",
      "Přetáhněte soubory sem nebo klikněte pro nahrání",
      "Přidat soubor",
      "Přidat soubory",
    ],
    [
      "en",
      "Drop file here or click to upload",
      "Drop files here or click to upload",
      "Add file",
      "Add files",
    ],
  ] as const)("uses %s texts", async (locale, dropOne, dropMany, addOne, addMany) => {
    const one = await renderComponent(field(), { locale })
    expect(zone()).toHaveTextContent(dropOne)
    one.unmount()
    const many = await renderComponent(field({ multiple: true }), { locale })
    expect(zone()).toHaveTextContent(dropMany)
    many.unmount()
    const add = await renderComponent(field({ showDropZone: false }), { locale })
    expect(screen.getByRole("button", { name: new RegExp(`${addOne}$`) })).toBeInTheDocument()
    add.unmount()
    await renderComponent(field({ showDropZone: false, multiple: true }), { locale })
    expect(screen.getByRole("button", { name: new RegExp(`${addMany}$`) })).toBeInTheDocument()
  })

  it.each([
    ["cs", "Stáhnout a.pdf", "Odstranit a.pdf"],
    ["en", "Download a.pdf", "Remove a.pdf"],
  ] as const)("row labels in %s", async (locale, download, remove) => {
    await renderComponent(field({}, { files: [ref("a.pdf")] }), { locale })
    expect(screen.getByRole("link", { name: download })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: remove })).toBeInTheDocument()
  })
})

type Call = {
  file: File
  options: UploadOptions
  resolve: (r: FileRef) => void
  reject: (e: unknown) => void
}

/** An upload service whose uploads settle only when a test resolves or rejects them. */
function deferredService() {
  const calls: Call[] = []
  const service = {
    upload: vi.fn(
      (f: File, options: UploadOptions = {}) =>
        new Promise<FileRef>((resolve, reject) => {
          options.signal?.addEventListener(
            "abort",
            () => reject(new UploadError("aborted", null)),
            { once: true }
          )
          calls.push({ file: f, options, resolve, reject })
        })
    ),
  }
  const call = (i: number): Call => {
    const c = calls[i]
    if (c === undefined) throw new Error(`upload call ${i} not found`)
    return c
  }
  const settle = async (fn: () => void): Promise<void> => {
    await act(async () => {
      fn()
      await Promise.resolve()
    })
  }
  return {
    service,
    calls,
    call,
    resolve: (i: number, r: FileRef) => settle(() => call(i).resolve(r)),
    reject: (i: number, e: unknown) => settle(() => call(i).reject(e)),
    progress: (i: number, fraction: number | null) =>
      act(() => {
        call(i).options.onProgress?.({ loaded: 5, total: 10, fraction })
      }),
  }
}

const pendingRow = (status: "uploading" | "failed", name: string): HTMLElement => {
  const row = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-file-pending="${status}"]`)
  ).find((r) => r.querySelector(".truncate")?.textContent === name)
  if (row === undefined) throw new Error(`${status} row ${name} not found`)
  return row
}
const pendingCount = (): number => document.querySelectorAll("[data-file-pending]").length
const live = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[aria-live="polite"]:not([data-slot])')
  if (el === null) throw new Error("live region not found")
  return el
}

describe("FileUpload upload progress and cancel", () => {
  it("shows a progress row and cancel aborts without writing", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true, changeAction: CHANGE }), d.service)
    pick([file("a.pdf", 2048)])
    const row = pendingRow("uploading", "a.pdf")
    expect(row).toHaveTextContent(formatFileSize(2048, "cs-CZ"))
    expect(row).not.toHaveAttribute("data-file-row")
    expect(d.service.upload).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    const bar = screen.getByRole("progressbar", { name: "a.pdf" })
    expect(bar).not.toHaveAttribute("aria-valuenow")
    expect(bar).toHaveAttribute("aria-valuemin", "0")
    expect(bar).toHaveAttribute("aria-valuemax", "100")
    d.progress(0, 0.5)
    expect(bar).toHaveAttribute("aria-valuenow", "50")
    expect(view.data("/files")).toEqual([])

    await view.user.click(screen.getByRole("button", { name: "Zrušit nahrávání a.pdf" }))
    expect(d.call(0).options.signal?.aborted).toBe(true)
    expect(pendingCount()).toBe(0)
    expect(screen.queryByRole("progressbar")).toBeNull()
    expect(zone()).toHaveFocus()
    await act(async () => {
      await Promise.resolve()
    })
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("a late result of a cancelled upload is ignored", async () => {
    // A service that ignores the abort signal and still resolves.
    let resolve: ((r: FileRef) => void) | undefined
    let signal: AbortSignal | undefined
    const service: UploadService = {
      upload: (_f, options = {}) =>
        new Promise<FileRef>((r) => {
          resolve = r
          signal = options.signal
        }),
    }
    const view = await renderWith(field({ multiple: true }), service)
    pick([file("a.pdf")])
    await view.user.click(screen.getByRole("button", { name: "Zrušit nahrávání a.pdf" }))
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      resolve?.(ref("a.pdf"))
      await Promise.resolve()
    })
    expect(view.data("/files")).toEqual([])
    expect(rows()).toEqual([])
  })

  it("unmount during an upload aborts it", async () => {
    const d = deferredService()
    const view = await renderWith(field(), d.service)
    pick([file("a.pdf")])
    expect(d.call(0).options.signal?.aborted).toBe(false)
    view.unmount()
    expect(d.call(0).options.signal?.aborted).toBe(true)
  })

  it("single mode: a new pick aborts the upload in flight and only the new file is written", async () => {
    const d = deferredService()
    const view = await renderWith(field({}), d.service)
    pick([file("a.pdf")])
    pick([file("b.pdf")])
    expect(d.call(0).options.signal?.aborted).toBe(true)
    expect(pendingCount()).toBe(1)
    pendingRow("uploading", "b.pdf")
    await d.resolve(1, ref("b.pdf"))
    await waitFor(() => expect(view.data("/files")).toEqual([ref("b.pdf")]))
    expect(rows()).toEqual(["b.pdf"])
  })

  it("multiple mode: a file already uploading is not uploaded again and counts for maxFiles", async () => {
    const d = deferredService()
    await renderWith(field({ multiple: true, maxFiles: 2 }), d.service)
    pick([file("a.pdf")])
    pick([file("a.pdf")])
    expect(d.service.upload).toHaveBeenCalledTimes(1)
    pick([file("b.pdf"), file("c.pdf")])
    expect(d.service.upload).toHaveBeenCalledTimes(2)
    expect(screen.getByText("Lze nahrát nejvýše 2 soubory")).toBeInTheDocument()
  })

  it("readOnly hides the buttons of rows in flight", async () => {
    const d = deferredService()
    const view = await renderWith(
      field({ readOnly: { "@path": "/ro" } }, { files: [], ro: false }),
      d.service
    )
    pick([file("a.pdf")])
    expect(screen.getByRole("button", { name: "Zrušit nahrávání a.pdf" })).toBeInTheDocument()
    await view.push([dataModel("/ro", true)])
    expect(screen.queryByRole("button", { name: "Zrušit nahrávání a.pdf" })).toBeNull()
    expect(pendingRow("uploading", "a.pdf")).toBeInTheDocument()
  })
})

describe("FileUpload upload failure and retry", () => {
  it("a failure shows a row with retry and remove; retry uploads again and writes", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true, changeAction: CHANGE }), d.service)
    pick([file("a.pdf")])
    await d.reject(0, new UploadError("server", 500))
    const row = pendingRow("failed", "a.pdf")
    expect(row).toHaveTextContent("Nahrání selhalo")
    expect(screen.queryByRole("progressbar")).toBeNull()
    expect(screen.getByRole("button", { name: "Odstranit a.pdf" })).toBeInTheDocument()
    expect(live()).toHaveTextContent("a.pdf: Nahrání selhalo")
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(screen.getByRole("button", { name: "Zkusit znovu a.pdf" }))
    expect(d.service.upload).toHaveBeenCalledTimes(2)
    expect(d.call(1).file.name).toBe("a.pdf")
    pendingRow("uploading", "a.pdf")
    expect(live()).not.toHaveTextContent("Nahrání selhalo")
    expect(zone()).toHaveFocus()

    await d.resolve(1, ref("a.pdf"))
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf")]))
    expect(rows()).toEqual(["a.pdf"])
    expect(pendingCount()).toBe(0)
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "files", value: [ref("a.pdf")] })
    expectNoRenderErrors(view)
  })

  it("remove on a failure row drops it without writing", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true, changeAction: CHANGE }), d.service)
    pick([file("a.pdf")])
    await d.reject(0, new UploadError("network", null))
    await view.user.click(screen.getByRole("button", { name: "Odstranit a.pdf" }))
    expect(pendingCount()).toBe(0)
    expect(zone()).toHaveFocus()
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
  })

  it("a plain Error rejection also yields a failure row", async () => {
    const d = deferredService()
    await renderWith(field(), d.service)
    pick([file("a.pdf")])
    await d.reject(0, new Error("boom"))
    expect(pendingRow("failed", "a.pdf")).toHaveTextContent("Nahrání selhalo")
  })
})

describe("FileUpload writes only after a successful upload", () => {
  it("a two-file batch is written once, after both uploads finish", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true, changeAction: CHANGE }), d.service)
    pick([file("a.pdf"), file("b.pdf")])
    expect(pendingCount()).toBe(2)
    expect(view.data("/files")).toEqual([])
    await d.resolve(0, ref("a.pdf"))
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
    expect(pendingCount()).toBe(1)
    await d.resolve(1, ref("b.pdf"))
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.pdf"), ref("b.pdf")]))
    expect(view.dispatched).toHaveLength(1)
    expect(rows()).toEqual(["a.pdf", "b.pdf"])
  })

  it("a partly failed batch writes only the success", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    pick([file("a.pdf"), file("b.pdf")])
    await d.reject(0, new UploadError("server", 500))
    await d.resolve(1, ref("b.pdf"))
    await waitFor(() => expect(view.data("/files")).toEqual([ref("b.pdf")]))
    pendingRow("failed", "a.pdf")
  })
})

const formSurface = () =>
  surface(
    [
      {
        id: "root",
        component: "Form",
        rows: [{ items: [{ child: "files" }] }],
        footer: [{ child: "submit" }],
        dataPath: "/form",
      },
      {
        id: "files",
        component: "FileUpload",
        label: LABEL,
        value: { "@path": "/form/files" },
        multiple: true,
      },
      {
        id: "submit",
        component: "Button",
        formRole: "submit",
        child: "submitLabel",
        action: { event: { name: "submit" } },
      },
      { id: "submitLabel", component: "Text", text: "Btn submit" },
    ],
    { form: { files: [] } }
  )

const submits = (view: RenderA2UIResult) =>
  view.dispatched.filter((m) => m.action.name === "submit")
const formStatus = (view: RenderA2UIResult): HTMLElement => {
  const el = view.container.querySelector<HTMLElement>('[data-slot="form-status"]')
  if (el === null) throw new Error("no form status")
  return el
}
const submitButton = (view: RenderA2UIResult) =>
  within(view.container).getByRole("button", { name: "Btn submit" })

describe("FileUpload Form upload gate", () => {
  it.each([
    ["cs", "Počkejte na dokončení nahrávání"],
    ["en", "Wait until the upload finishes"],
  ] as const)("blocks submit while an upload is in flight (%s)", async (locale, message) => {
    const d = deferredService()
    const view = await renderWith(formSurface(), d.service, locale)
    pick([file("a.pdf")])
    await view.user.click(submitButton(view))
    expect(submits(view)).toHaveLength(0)
    expect(formStatus(view)).toHaveTextContent(message)

    await d.resolve(0, ref("a.pdf"))
    await waitFor(() => expect(view.data("/form/files")).toEqual([ref("a.pdf")]))
    await view.user.click(submitButton(view))
    expect(submits(view)).toHaveLength(1)
    expect(submits(view)[0]?.action.context).toEqual({ data: { files: [ref("a.pdf")] } })
    expectNoRenderErrors(view)
  })

  it("cancel releases the gate", async () => {
    const d = deferredService()
    const view = await renderWith(formSurface(), d.service)
    pick([file("a.pdf")])
    await view.user.click(screen.getByRole("button", { name: "Zrušit nahrávání a.pdf" }))
    await view.user.click(submitButton(view))
    expect(submits(view)).toHaveLength(1)
    expect(submits(view)[0]?.action.context).toEqual({ data: { files: [] } })
  })

  it("a failed upload does not block submit", async () => {
    const d = deferredService()
    const view = await renderWith(formSurface(), d.service)
    pick([file("a.pdf")])
    await d.reject(0, new UploadError("server", 500))
    await view.user.click(submitButton(view))
    expect(submits(view)).toHaveLength(1)
  })
})

describe("FileUpload pending rows axe and locale", () => {
  it("an uploading and a failed row have no axe violations", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    pick([file("a.pdf"), file("b.pdf")])
    d.progress(0, 0.25)
    await d.reject(1, new UploadError("server", 500))
    pendingRow("uploading", "a.pdf")
    pendingRow("failed", "b.pdf")
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Zrušit nahrávání a.pdf", "Nahrání selhalo", "Zkusit znovu"],
    ["en", "Cancel upload a.pdf", "Upload failed", "Retry"],
  ] as const)("pending row texts in %s", async (locale, cancel, failed, retry) => {
    const d = deferredService()
    await renderWith(field({ multiple: true }), d.service, locale)
    pick([file("a.pdf")])
    expect(screen.getByRole("button", { name: cancel })).toBeInTheDocument()
    await d.reject(0, new UploadError("server", 500))
    expect(pendingRow("failed", "a.pdf")).toHaveTextContent(failed)
    const retryButton = screen.getByRole("button", { name: `${retry} a.pdf` })
    expect(retryButton).toHaveTextContent(retry)
  })
})
