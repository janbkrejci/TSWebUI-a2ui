/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { type RendererConfig, RendererProvider } from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/ImageUpload/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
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
import { IMAGE_ACCEPT, THUMBNAIL_PX } from "./ImageUpload"
import ImageUploadDefinition from "./index"

// ImageUpload (C32). architecture.md §10.2 mapping: (1) schema and the full example;
// (2) bound read of value (thumbnails from url, external updates, single mode keeps one);
// (3) 2W write of the FileRef array after an upload and after a removal; (4) exact changeAction,
// enterAction and escapeAction payloads with `value`; (5) the implicit required check and an
// explicit `length` check, aria-invalid and aria-describedby; (6) keyboard on the drop zone and on
// the thumbnail (Enter opens the preview, Escape closes it, focus returns) and ARIA (named
// thumbnail button, named dialog); (7) vitest-axe with files, add link, pending
// and with the dialog open; (8) cs and en drop, row and dialog close texts. C32 acceptance tests:
// thumbnail from url, blob URL revoked after upload, non-image dropped file rejected, preview opens.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("ImageUpload", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "imageupload"
const LABEL = "Photos"
const BOUND = { "@path": "/files" }

const ref = (name: string, size = 3, extra: Partial<FileRef> = {}): FileRef => ({
  id: `id-${name}`,
  name,
  size,
  type: "image/png",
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

/** An ImageUpload root labelled "Photos", bound to /files unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { files: [] }
) => surface([{ id: "root", component: "ImageUpload", label: LABEL, value: BOUND, ...props }], data)

/** A fake upload service: each file becomes a FileRef named after it. */
function fakeService() {
  return {
    upload: vi.fn(
      async (f: File, _options?: UploadOptions): Promise<FileRef> => ({
        id: `id-${f.name}`,
        name: f.name,
        size: f.size,
        type: f.type,
        url: `/files/${f.name}`,
      })
    ),
  }
}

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
    call,
    resolve: (i: number, r: FileRef) => settle(() => call(i).resolve(r)),
    reject: (i: number, e: unknown) => settle(() => call(i).reject(e)),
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

const file = (name: string, size = 3, type = "image/png"): File => {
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
const rows = (): string[] =>
  Array.from(document.querySelectorAll("[data-file-row]")).map(
    (r) => r.querySelector(".truncate")?.textContent ?? ""
  )
const thumbnails = (): HTMLImageElement[] =>
  Array.from(document.querySelectorAll<HTMLImageElement>("[data-thumbnail] img"))
const pendingImg = (): HTMLImageElement | null =>
  document.querySelector<HTMLImageElement>("img[data-thumbnail-pending]")
const pendingCount = (): number => document.querySelectorAll("[data-file-pending]").length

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

// jsdom has no URL.createObjectURL / revokeObjectURL: stub them per test.
let blobCount = 0
const createObjectURL = vi.fn((_obj: Blob | MediaSource): string => {
  blobCount += 1
  return `blob:mock/${blobCount}`
})
const revokeObjectURL = vi.fn((_url: string): void => undefined)
const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL")
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL")

beforeEach(() => {
  blobCount = 0
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()
  Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true })
  Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true })
})
afterEach(() => {
  if (originalCreate === undefined) Reflect.deleteProperty(URL, "createObjectURL")
  else Object.defineProperty(URL, "createObjectURL", originalCreate)
  if (originalRevoke === undefined) Reflect.deleteProperty(URL, "revokeObjectURL")
  else Object.defineProperty(URL, "revokeObjectURL", originalRevoke)
})

describe("ImageUpload schema and examples", () => {
  it("registers under the name ImageUpload", () => {
    expect(ImageUploadDefinition.name).toBe("ImageUpload")
  })

  it("the full example lists the bound images with lg thumbnails", async () => {
    await renderComponent(full)
    expect(rows()).toEqual(["beach.svg", "forest.svg"])
    // Inline data URIs: the gallery has no upload server, so the thumbnails load offline.
    const sources = thumbnails().map((img) => img.getAttribute("src") ?? "")
    expect(sources).toHaveLength(2)
    for (const src of sources) expect(src).toMatch(/^data:image\/svg\+xml,/)
    const button = screen.getByRole("button", { name: "beach.svg" })
    expect(button.style.width).toBe("96px")
  })

  it("matches the C32 props table", () => {
    const json = JSON.parse(JSON.stringify(schema)) as unknown
    const queue: unknown[] = [json]
    let props: Record<string, Record<string, unknown>> | undefined
    let required: unknown
    while (queue.length > 0 && props === undefined) {
      const node = queue.shift() as { properties?: Record<string, unknown>; allOf?: unknown[] }
      if (node?.properties?.thumbnailSize !== undefined) {
        props = node.properties as Record<string, Record<string, unknown>>
        required = (node as { required?: unknown }).required
      } else if (Array.isArray(node?.allOf)) queue.push(...node.allOf)
    }
    if (props === undefined) throw new Error("props not found")
    expect(required).toEqual(["component"])
    expect(props.accept).toBeUndefined()
    expect(props.thumbnailSize?.enum).toEqual(["sm", "md", "lg"])
    expect(props.thumbnailSize?.default).toBe("md")
    expect(props.value?.$ref).toContain("DataBinding")
    expect(props.value?.default).toEqual([])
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
    const base = { id: "c", component: "ImageUpload" }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, value: BOUND, thumbnailSize: "sm" })).toBe(true)
    expect(validate({ ...base, accept: "image/*" })).toBe(false)
    expect(validate({ ...base, thumbnailSize: "xl" })).toBe(false)
    expect(validate({ ...base, value: [] })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("ImageUpload thumbnails (AT: thumbnail rendered from url)", () => {
  it("renders a cover img from url, 64 px by default", async () => {
    await renderComponent(field({ multiple: true }, { files: [ref("a.png")] }))
    const [img] = thumbnails()
    expect(img).toHaveAttribute("src", "/files/a.png")
    expect(img).toHaveAttribute("alt", "")
    expect(img).toHaveClass("object-cover")
    const button = screen.getByRole("button", { name: "a.png" })
    expect(button.style.width).toBe(`${THUMBNAIL_PX.md}px`)
    expect(button.style.height).toBe("64px")
  })

  it.each([
    ["sm", "48px"],
    ["lg", "96px"],
  ])("thumbnailSize %s is %s", async (size, px) => {
    await renderComponent(field({ thumbnailSize: size, multiple: true }, { files: [ref("a.png")] }))
    const button = screen.getByRole("button", { name: "a.png" })
    expect(button.style.width).toBe(px)
    expect(button.style.height).toBe(px)
  })

  it("an empty or unsafe url shows an icon and no preview button", async () => {
    await renderComponent(
      field(
        { multiple: true },
        { files: [ref("a.png", 3, { url: "" }), ref("b.png", 3, { url: "javascript:alert(1)" })] }
      )
    )
    expect(rows()).toEqual(["a.png", "b.png"])
    expect(thumbnails()).toHaveLength(0)
    expect(document.querySelectorAll("[data-thumbnail-empty]")).toHaveLength(2)
  })
})

describe("ImageUpload binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(
      field({ multiple: true }, { files: [ref("a.png"), { name: "bad" }, ref("b.png")] })
    )
    expect(rows()).toEqual(["a.png", "b.png"])
    await view.push([dataModel("/files", [ref("c.png")])])
    expect(rows()).toEqual(["c.png"])
    expect(thumbnails()[0]).toHaveAttribute("src", "/files/c.png")
    expectNoRenderErrors(view)
  })

  it("single mode shows at most one image", async () => {
    await renderComponent(field({}, { files: [ref("a.png"), ref("b.png")] }))
    expect(rows()).toEqual(["a.png"])
  })

  it("picking images uploads them and writes the FileRefs", async () => {
    const service = fakeService()
    const view = await renderWith(field({ multiple: true }), service)
    pick([file("a.png"), file("b.png", 5)])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.png"), ref("b.png", 5)]))
    expect(service.upload).toHaveBeenCalledTimes(2)
    expect(rows()).toEqual(["a.png", "b.png"])
  })

  it("remove writes the array without the item and fires changeAction", async () => {
    const view = await renderWith(
      field({ multiple: true, changeAction: CHANGE }, { files: [ref("a.png"), ref("b.png")] }),
      fakeService()
    )
    await view.user.click(screen.getByRole("button", { name: "Odstranit a.png" }))
    expect(view.data("/files")).toEqual([ref("b.png")])
    expect(zone()).toHaveFocus()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("filesChanged")
    expect(view.dispatched[0]?.action.sourceComponentId).toBe("root")
    expect(view.dispatched[0]?.action.context).toEqual({ field: "files", value: [ref("b.png")] })
  })
})

describe("ImageUpload uploadUrl", () => {
  it.each([
    ["the default", {}, undefined, "/api/uploads"],
    ["the prop", { uploadUrl: "/custom/up" }, undefined, "/custom/up"],
    ["the default against the agent", {}, "http://agent.test/", "http://agent.test/api/uploads"],
    [
      "an absolute prop",
      { uploadUrl: "https://up.test/x" },
      "http://agent.test",
      "https://up.test/x",
    ],
  ] as const)("uploads to %s", async (_label, props, agentBaseUrl, expected) => {
    const service = fakeService()
    const view = await renderWith(field(props), service, "cs", agentBaseUrl)
    pick([file("a.png")])
    await waitFor(() => expect(service.upload).toHaveBeenCalledTimes(1))
    expect(service.upload.mock.calls[0]?.[1]?.url).toBe(expected)
    await waitFor(() => expect(view.data("/files")).toHaveLength(1))
  })
})

describe("ImageUpload actions", () => {
  it("changeAction after an upload carries the whole value", async () => {
    const view = await renderWith(
      field({ multiple: true, changeAction: CHANGE }, { files: [ref("a.png")] }),
      fakeService()
    )
    pick([file("b.png")])
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched[0]?.action.context).toEqual({
      field: "files",
      value: [ref("a.png"), ref("b.png")],
    })
  })

  it("Enter fires enterAction instead of opening the picker; Escape fires escapeAction", async () => {
    const view = await renderComponent(
      field(
        {
          enterAction: { event: { name: "enter", context: { k: 1 } } },
          escapeAction: { event: { name: "escape" } },
          multiple: true,
        },
        { files: [ref("a.png")] }
      )
    )
    const click = vi.spyOn(input(), "click")
    await view.user.tab()
    expect(zone()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(click).not.toHaveBeenCalled()
    await view.user.keyboard("{Escape}")
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["enter", "escape"])
    expect(view.dispatched[0]?.action.context).toEqual({ k: 1, value: [ref("a.png")] })
    expect(view.dispatched[1]?.action.context).toEqual({ value: [ref("a.png")] })
  })
})

describe("ImageUpload checks", () => {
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
    }
  )

  it("an explicit length check shows after blur and clears when satisfied", async () => {
    const view = await renderWith(
      field({
        multiple: true,
        "@checks": [
          { condition: { "@call": "length", args: { value: BOUND, min: 2 } }, message: "Add two." },
        ],
      }),
      fakeService()
    )
    await view.user.tab()
    await view.user.tab()
    expect(screen.getByText("Add two.")).toBeInTheDocument()
    pick([file("a.png"), file("b.png")])
    await waitFor(() => expect(screen.queryByText("Add two.")).toBeNull())
    expect(zone()).not.toHaveAttribute("aria-invalid")
  })
})

describe("ImageUpload blob URLs (AT: blob URL revoked after upload)", () => {
  it("a pending row shows the blob URL, revoked after the upload succeeds", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    const a = file("a.png")
    pick([a])
    expect(createObjectURL).toHaveBeenCalledWith(a)
    expect(pendingImg()).toHaveAttribute("src", "blob:mock/1")
    expect(revokeObjectURL).not.toHaveBeenCalled()
    await d.resolve(0, ref("a.png"))
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.png")]))
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock/1")
    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(pendingImg()).toBeNull()
    expect(thumbnails()[0]).toHaveAttribute("src", "/files/a.png")
  })

  it("cancel revokes the blob URL", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    pick([file("a.png")])
    await view.user.click(screen.getByRole("button", { name: "Zrušit nahrávání a.png" }))
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock/1")
    expect(pendingCount()).toBe(0)
  })

  it("a failed row keeps the blob URL; retry reuses it; removing the row revokes it", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    pick([file("a.png")])
    await d.reject(0, new UploadError("server", 500))
    expect(pendingImg()).toHaveAttribute("src", "blob:mock/1")
    expect(revokeObjectURL).not.toHaveBeenCalled()
    await view.user.click(screen.getByRole("button", { name: "Zkusit znovu a.png" }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(pendingImg()).toHaveAttribute("src", "blob:mock/1")
    await d.reject(1, new UploadError("server", 500))
    await view.user.click(screen.getByRole("button", { name: "Odstranit a.png" }))
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock/1")
    expect(view.data("/files")).toEqual([])
  })

  it("single mode: a replaced upload revokes its blob URL", async () => {
    const d = deferredService()
    await renderWith(field(), d.service)
    pick([file("a.png")])
    pick([file("b.png")])
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock/1")
    expect(pendingImg()).toHaveAttribute("src", "blob:mock/2")
  })

  it("unmount during an upload aborts it and revokes the blob URL", async () => {
    const d = deferredService()
    const view = await renderWith(field(), d.service)
    pick([file("a.png")])
    view.unmount()
    expect(d.call(0).options.signal?.aborted).toBe(true)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock/1")
  })

  it("without URL.createObjectURL a pending row shows an icon", async () => {
    Reflect.deleteProperty(URL, "createObjectURL")
    const d = deferredService()
    await renderWith(field(), d.service)
    pick([file("a.png")])
    expect(pendingCount()).toBe(1)
    expect(pendingImg()).toBeNull()
  })
})

describe("ImageUpload accept (AT: non-image dropped file rejected)", () => {
  it("the input accepts image/* only", async () => {
    await renderComponent(field())
    expect(IMAGE_ACCEPT).toBe("image/*")
    expect(input()).toHaveAttribute("accept", "image/*")
  })

  it("a dropped non-image is not uploaded; images in the same drop are", async () => {
    const service = fakeService()
    const view = await renderWith(field({ multiple: true }), service)
    drop(zone(), [file("doc.pdf", 3, "application/pdf"), file("a.png")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("a.png")]))
    expect(service.upload).toHaveBeenCalledTimes(1)
    expect(service.upload.mock.calls[0]?.[0].name).toBe("a.png")
    expect(createObjectURL).toHaveBeenCalledTimes(1)
  })

  it("a lone dropped text file uploads and writes nothing", async () => {
    const service = fakeService()
    const view = await renderWith(field({ changeAction: CHANGE }), service)
    drop(zone(), [file("notes.txt", 3, "text/plain")])
    await act(async () => {
      await Promise.resolve()
    })
    expect(service.upload).not.toHaveBeenCalled()
    expect(view.data("/files")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
    expect(pendingCount()).toBe(0)
  })
})

const dialog = (): HTMLElement => screen.getByRole("dialog")

describe("ImageUpload preview (AT: preview opens)", () => {
  it("clicking a thumbnail opens a dialog with the Preview of the image", async () => {
    const view = await renderComponent(field({}, { files: [ref("a.png")] }))
    expect(screen.queryByRole("dialog")).toBeNull()
    await view.user.click(screen.getByRole("button", { name: "a.png" }))
    const box = await screen.findByRole("dialog", { name: "a.png" })
    expect(box).toHaveAttribute("data-slot", "image-preview")
    const img = box.querySelector('figure[data-slot="preview"] img')
    expect(img).toHaveAttribute("src", "/files/a.png")
    expect(img).toHaveAttribute("alt", "a.png")
    await view.user.click(within(box).getByRole("button", { name: "Zavřít" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(view.data("/files")).toEqual([ref("a.png")])
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("Enter on the thumbnail opens it; Escape closes and focus returns", async () => {
    const view = await renderComponent(field({ multiple: true }, { files: [ref("a.png")] }))
    const button = screen.getByRole("button", { name: "a.png" })
    await view.user.tab()
    expect(zone()).toHaveFocus()
    await view.user.tab()
    expect(button).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(await screen.findByRole("dialog", { name: "a.png" })).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(button).toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
  })

  it.each([["readOnly"], ["disabled"]])("the preview opens also when %s", async (prop) => {
    const view = await renderComponent(field({ [prop]: true }, { files: [ref("a.png")] }))
    await view.user.click(screen.getByRole("button", { name: "a.png" }))
    expect(await screen.findByRole("dialog", { name: "a.png" })).toBeInTheDocument()
  })
})

describe("ImageUpload axe", () => {
  it.each([
    ["with files", { multiple: true }, { files: [ref("a.png"), ref("b.png", 0)] }],
    ["add link", { showDropZone: false }, { files: [ref("a.png")] }],
  ])("%s has no axe violations", async (_name, props, data) => {
    const view = await renderComponent(field(props, data))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("pending rows have no axe violations", async () => {
    const d = deferredService()
    const view = await renderWith(field({ multiple: true }), d.service)
    pick([file("a.png"), file("b.png")])
    await d.reject(1, new UploadError("server", 500))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("the open preview dialog has no axe violations", async () => {
    const view = await renderComponent(field({}, { files: [ref("a.png")] }))
    await view.user.click(screen.getByRole("button", { name: "a.png" }))
    await screen.findByRole("dialog")
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe("ImageUpload locale", () => {
  it.each([
    [
      "cs",
      "Přetáhněte soubory sem nebo klikněte pro nahrání",
      "Stáhnout a.png",
      "Odstranit a.png",
      "Zavřít",
    ],
    ["en", "Drop files here or click to upload", "Download a.png", "Remove a.png", "Close"],
  ] as const)("uses %s texts", async (locale, dropText, download, remove, close) => {
    const view = await renderComponent(field({ multiple: true }, { files: [ref("a.png")] }), {
      locale,
    })
    expect(zone()).toHaveTextContent(dropText)
    expect(screen.getByRole("link", { name: download })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: remove })).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: "a.png" }))
    expect(within(dialog()).getByRole("button", { name: close })).toBeInTheDocument()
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
        component: "ImageUpload",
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

describe("ImageUpload Form upload gate", () => {
  it("blocks submit while an upload is in flight", async () => {
    const d = deferredService()
    const view = await renderWith(formSurface(), d.service)
    const submit = within(view.container).getByRole("button", { name: "Btn submit" })
    const submits = () => view.dispatched.filter((m) => m.action.name === "submit")
    pick([file("a.png")])
    await view.user.click(submit)
    expect(submits()).toHaveLength(0)
    await d.resolve(0, ref("a.png"))
    await waitFor(() => expect(view.data("/form/files")).toEqual([ref("a.png")]))
    await view.user.click(submit)
    expect(submits()).toHaveLength(1)
    expect(submits()[0]?.action.context).toEqual({ data: { files: [ref("a.png")] } })
  })
})

describe("ImageUpload single image surface", () => {
  const surfaceEl = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-slot="image-upload-surface"]')

  it("without a value shows the drop zone only", async () => {
    await renderComponent(field())
    expect(zone()).toBeInTheDocument()
    expect(surfaceEl()).toBeNull()
  })

  it("with a value shows one preview with Change and Remove and no drop zone", async () => {
    const view = await renderComponent(field({}, { files: [ref("a.png")] }), { locale: "en" })
    const box = surfaceEl() as HTMLElement
    expect(box).not.toBeNull()
    expect(document.querySelector('[role="button"][id^="a2ui-"]')).toBeNull()
    const [img] = thumbnails()
    expect(img).toHaveAttribute("src", "/files/a.png")
    expect(img).toHaveClass("object-contain")
    expect(within(box).getByRole("button", { name: "Change a.png" })).toHaveTextContent("Change")
    expect(within(box).getByRole("button", { name: "Remove a.png" })).toHaveTextContent("Remove")
    expect(rows()).toEqual(["a.png"])
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("names the actions in Czech", async () => {
    await renderComponent(field({}, { files: [ref("a.png")] }))
    expect(screen.getByRole("button", { name: "Změnit a.png" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Odebrat a.png" })).toBeInTheDocument()
  })

  it("Remove empties the value and brings the drop zone back", async () => {
    const view = await renderWith(
      field({ changeAction: CHANGE }, { files: [ref("a.png")] }),
      fakeService()
    )
    await view.user.click(screen.getByRole("button", { name: "Odebrat a.png" }))
    expect(view.data("/files")).toEqual([])
    expect(surfaceEl()).toBeNull()
    expect(zone()).toHaveFocus()
    expect(view.dispatched).toHaveLength(1)
  })

  it("Change opens the picker and the upload replaces the value", async () => {
    const view = await renderWith(field({}, { files: [ref("a.png")] }), fakeService())
    const click = vi.spyOn(input(), "click")
    await view.user.click(screen.getByRole("button", { name: "Změnit a.png" }))
    expect(click).toHaveBeenCalledTimes(1)
    pick([file("b.png")])
    await waitFor(() => expect(view.data("/files")).toEqual([ref("b.png")]))
    expect(rows()).toEqual(["b.png"])
  })

  it("read-only shows the preview without actions", async () => {
    await renderComponent(field({ readOnly: true }, { files: [ref("a.png")] }))
    expect(surfaceEl()).not.toBeNull()
    expect(screen.queryByRole("button", { name: /Změnit|Odebrat/ })).toBeNull()
  })

  it("multiple mode keeps the rows and the drop zone", async () => {
    await renderComponent(field({ multiple: true }, { files: [ref("a.png")] }))
    expect(surfaceEl()).toBeNull()
    expect(zone()).toBeInTheDocument()
  })
})
