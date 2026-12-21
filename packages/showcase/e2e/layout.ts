/**
 * Browser proof of the layout that jsdom cannot measure. Not part of `verify`.
 *
 *   bun packages/showcase/e2e/layout.ts [outDir]        (from the repo root)
 *
 * 1. Fields: the same gap between label and control and between control and message in every field;
 *    controls of one Form row are aligned.
 * 2. Modal, confirmation dialog and Window: equal space above and below; the close button is centred
 *    with the title or the first line.
 * 3. Popovers, menus and tooltips stand whole above a card in a scroll area, a Modal, a Window, a
 *    modal Window and an app in a transformed box, and stay in the viewport.
 * 4. Weighted items of a `dnd` Column do not overlap.
 * 5. Density: a `##` title is 24 px, a Form field row about 64 px
 *    with its controls aligned, a Table body row 40 px.
 * 6. Popover: its panel opens anchored under its trigger (start-aligned, at its
 *    width, inside the viewport), and choosing an option of a Select inside keeps it open.
 * 7. AsideLayout: at 1680 px the panel stands right of the main area; at 1100 px it
 *    is below the main area (a live resize, no reload).
 * 8. Control heights: the trigger of MultiSelect, ChoicePicker and RelationshipPicker with a
 *    placeholder or one chip is `--control-height` high at 28, 32 and 36 px; wrapped chips
 *    make it grow.
 *
 * Exits 1 on a failed check or a console error. Screenshots go to outDir (default: a temp directory).
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, chromium, type Page } from "@playwright/test"
import { createServer, type ViteDevServer } from "vite"
import columnExample from "../../schemas/src/components/Column/examples/full.json" with {
  type: "json",
}

const ROOT = resolve(import.meta.dirname, "..")
const outDir = resolve(process.argv[2] ?? mkdtempSync(join(tmpdir(), "showcase-layout-")))
/** The gap between label, control and message, and how far a measured text box may be off it. */
const GAP = 4
const TOLERANCE = 1.5

type Component = { id: string; component: string; [prop: string]: unknown }

const problems: string[] = []
let where = ""
const problem = (text: string): void => {
  problems.push(text)
  console.error(`FAIL  ${where}: ${text}`)
}
const check = (ok: boolean, text: string): void => {
  if (!ok) problem(text)
}
const near = (a: number, b: number, tolerance = TOLERANCE): boolean => Math.abs(a - b) <= tolerance

let base = ""
let opened = 0
async function open(
  context: BrowserContext,
  components: readonly Component[],
  data: Record<string, unknown> = {},
  wrap = ""
): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) problem(`console: ${message.text()}`)
  })
  page.on("pageerror", (error) => problem(`page error: ${error.message}`))
  const hash = encodeURIComponent(JSON.stringify({ components, data }))
  await page.goto(`${base}/e2e/layout.html?wrap=${wrap}&n=${++opened}#${hash}`)
  await page.locator("#root *").first().waitFor()
  return page
}

const OPTIONS = ["Red", "Green", "Blue"]
const COLUMNS = [
  { key: "name", title: "Name", type: "text" },
  { key: "qty", title: "Quantity", type: "number" },
]
const RECORDS = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Person ${i + 1}` }))
const FILE = { id: "f", name: "a.txt", size: 12, type: "text/plain", url: "data:," }
const ADDRESS = {
  kod: 1,
  text: "Dlouhá 12, Staré Město, 11000 Praha",
  line1: "Dlouhá 12",
  line2: "Staré Město",
  line3: "11000 Praha",
  obec: "Praha",
  psc: "11000",
}

/** Every field of the catalog; the label and the message are added. */
const FIELDS: readonly Component[] = [
  { id: "text", component: "TextField", value: "" },
  { id: "area", component: "TextField", variant: "longText", value: "" },
  { id: "number", component: "NumberField", value: 1 },
  { id: "money", component: "MoneyField", value: { "@path": "/price" } },
  { id: "slider", component: "Slider", value: 40, max: 100, showValue: true },
  { id: "select", component: "Select", options: OPTIONS },
  { id: "multi", component: "MultiSelect", options: OPTIONS },
  { id: "combo", component: "Combobox", options: OPTIONS },
  { id: "radio", component: "RadioGroup", options: OPTIONS },
  { id: "radioRow", component: "RadioGroup", options: OPTIONS, orientation: "horizontal" },
  { id: "buttons", component: "ButtonGroup", options: OPTIONS },
  { id: "process", component: "ButtonGroup", options: OPTIONS, variant: "process" },
  ...["dropdown", "chips"].flatMap((displayStyle) =>
    ["mutuallyExclusive", "multipleSelection"].map((variant) => ({
      id: `choice-${displayStyle}-${variant}`,
      component: "ChoicePicker",
      displayStyle: displayStyle === "dropdown" ? "checkbox" : displayStyle,
      variant,
      options: OPTIONS.map((label) => ({ label, value: label })),
      value: [],
    }))
  ),
  { id: "date", component: "DateTimeInput", value: "" },
  { id: "checkbox", component: "CheckBox", value: false },
  { id: "switch", component: "Switch", value: false },
  { id: "file", component: "FileUpload" },
  { id: "fileLink", component: "FileUpload", showDropZone: false },
  {
    id: "files",
    component: "FileUpload",
    showDropZone: false,
    multiple: true,
    value: { "@path": "/files" },
  },
  { id: "filesLocked", component: "FileUpload", readOnly: true, value: { "@path": "/files" } },
  { id: "image", component: "ImageUpload" },
  { id: "imageLink", component: "ImageUpload", showDropZone: false },
  { id: "relation", component: "RelationshipPicker", options: RECORDS },
  { id: "address", component: "AddressAutocomplete" },
  {
    id: "addressDetail",
    component: "AddressAutocomplete",
    showDetail: true,
    value: { "@path": "/address" },
  },
  { id: "lines", component: "LineItems", value: { "@path": "/lines" }, columns: COLUMNS },
  {
    id: "linesLocked",
    component: "LineItems",
    value: { "@path": "/lines" },
    columns: COLUMNS,
    readOnly: true,
  },
]
const INLINE_LABEL = ["CheckBox", "Switch"]

/** Top and bottom of the label's text, of what is visible of the control, and of the message. */
function measureFields(): Record<string, Record<string, { top: number; bottom: number } | null>> {
  type Span = { top: number; bottom: number }
  const boxOf = (rects: readonly DOMRect[]): Span | null => {
    const shown = rects.filter((r) => r.width > 1 && r.height > 1)
    if (shown.length === 0) return null
    return {
      top: Math.min(...shown.map((r) => r.top)),
      bottom: Math.max(...shown.map((r) => r.bottom)),
    }
  }
  const textRects = (root: Node, skip = ".sr-only"): DOMRect[] => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const rects: DOMRect[] = []
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest(skip) != null) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      rects.push(...range.getClientRects())
    }
    return rects
  }
  const paints = (element: Element): boolean => {
    if (element.closest(".sr-only") !== null) return false
    if (["svg", "IMG"].includes(element.tagName)) return true
    const style = getComputedStyle(element)
    const border = ["Top", "Bottom"].some(
      (side) => Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
    )
    return border || !["rgba(0, 0, 0, 0)", "transparent"].includes(style.backgroundColor)
  }
  const result: Record<string, Record<string, Span | null>> = {}
  for (const field of document.querySelectorAll<HTMLElement>("[data-field]")) {
    const [label, ...rest] = [...field.children]
    const message = rest.pop()
    const controls = rest.flatMap((element) => [element, ...element.querySelectorAll("*")])
    result[field.dataset.field ?? ""] = {
      label: label === undefined ? null : boxOf(textRects(label)),
      control: boxOf([
        ...controls.filter(paints).map((element) => element.getBoundingClientRect()),
        // The label beside a box or a circle is centred with it.
        ...rest.flatMap((element) => textRects(element, ".sr-only, label")),
      ]),
      message: message === undefined ? null : boxOf(textRects(message)),
    }
  }
  return result
}

/** 1. */
async function checkFields(context: BrowserContext, kind: "hint" | "error"): Promise<void> {
  where = `fields with ${kind}`
  const page = await open(
    context,
    [
      { id: "root", component: "Column", gap: "md", children: FIELDS.map((f) => f.id) },
      ...FIELDS.map((f) => ({ ...f, label: f.id, [kind]: "Message" })),
    ],
    { lines: [{ name: "A", qty: 1 }], files: [FILE], address: ADDRESS }
  )
  await page
    .locator("[data-field]")
    .nth(FIELDS.length - 1)
    .waitFor()
  await page.setViewportSize({ width: 1280, height: 3200 })
  const spans = await page.evaluate(measureFields)
  check(Object.keys(spans).length === FIELDS.length, `${Object.keys(spans).length} fields`)
  for (const { id, component } of FIELDS) {
    const key = Object.keys(spans).find((name) => name.endsWith(`-${id}`))
    const { label, control, message } = spans[key ?? ""] ?? {}
    if (control == null || message == null) {
      problem(`${id}: no control or message`)
      continue
    }
    const below = message.top - control.bottom
    check(near(below, GAP), `${id}: ${below.toFixed(1)} px between control and message`)
    if (INLINE_LABEL.includes(component)) continue
    const above = control.top - (label?.bottom ?? 0)
    check(near(above, GAP), `${id}: ${above.toFixed(1)} px between label and control`)
  }
  await page.screenshot({ path: join(outDir, `fields-${kind}.png`), fullPage: true })
  await page.close()
}

async function checkRow(context: BrowserContext): Promise<void> {
  where = "form row"
  const ids = ["text", "select", "date", "checkbox", "switch"]
  const page = await open(context, [
    {
      id: "root",
      component: "Form",
      rows: [
        { items: [...ids, "send"].map((child) => ({ child })) },
        { items: [{ child: "end" }] },
      ],
    },
    ...FIELDS.filter((f) => ids.includes(f.id)).map((f) => ({ ...f, label: f.id })),
    { id: "send", component: "Button", child: "sendLabel", action: { event: { name: "send" } } },
    { id: "sendLabel", component: "Text", text: "Send" },
    { id: "end", component: "TextField", label: "End", value: "" },
  ])
  const measure = (): Promise<{ centres: number[]; heights: number[] }> =>
    page
      .locator('[data-slot="form-row"]')
      .first()
      .evaluate((row) => {
        const cells = [...row.children]
        const controls = cells.map((cell) =>
          cell.querySelector('input:not([type="hidden"]), button, [role="combobox"]')
        )
        return {
          centres: controls.map((c) => {
            const r = c?.getBoundingClientRect() ?? new DOMRect()
            return r.top + r.height / 2
          }),
          heights: cells.map((cell) => cell.firstElementChild?.getBoundingClientRect().height ?? 0),
        }
      })
  await page.getByRole("button", { name: "Send" }).waitFor()
  const { centres, heights } = await measure()
  for (const centre of centres)
    check(near(centre, centres[0] ?? 0, 1), `control centres are ${centres.join(", ")}`)
  for (const height of heights)
    check(near(height, heights[0] ?? 0), `cell heights are ${heights.join(", ")}`)
  await page.screenshot({ path: join(outDir, "row.png") })
  await page.close()
}

const BODY: Component = { id: "body", component: "Text", text: "The content of the dialog." }
const trigger = (props: Record<string, unknown> = {}): Component[] => [
  { id: "go", component: "Button", child: "goLabel", action: { event: { name: "go" } }, ...props },
  { id: "goLabel", component: "Text", text: "Open" },
]

/** The space above the first and below the last text or button of a box, in px. */
function measureBox(box: Element): { above: number; below: number; close: number; first: number } {
  const outer = box.getBoundingClientRect()
  const close = box.querySelector('[data-slot="dialog-close"]')
  const blocks = [...box.querySelectorAll("h2, p, button")].filter(
    (e) => e !== close && !e.classList.contains("sr-only") && e.getBoundingClientRect().height > 0
  )
  const rects = blocks.map((e) => e.getBoundingClientRect())
  const centre = (r: DOMRect | undefined): number => (r === undefined ? 0 : r.top + r.height / 2)
  return {
    above: Math.min(...rects.map((r) => r.top)) - outer.top,
    below: outer.bottom - Math.max(...rects.map((r) => r.bottom)),
    close: centre(close?.getBoundingClientRect()),
    first: centre(rects[0]),
  }
}

/** 2. */
async function checkDialogs(context: BrowserContext): Promise<void> {
  for (const title of ["Order", ""]) {
    where = `modal ${title === "" ? "without" : "with"} a title`
    const modal = { id: "root", component: "Modal", trigger: "go", content: "body" }
    const page = await open(context, [
      title === "" ? modal : { ...modal, title },
      ...trigger(),
      BODY,
    ])
    await page.getByRole("button", { name: "Open" }).click()
    const panel = page.locator('[data-slot="modal-panel"]')
    await panel.waitFor()
    await page.waitForTimeout(300)
    const { above, below, close, first } = await panel.evaluate(measureBox)
    check(near(above, below), `${above} px above, ${below} px below`)
    check(near(close, first), `the close button is at ${close}, the first line at ${first}`)
    await page.screenshot({ path: join(outDir, `${where.replaceAll(" ", "-")}.png`) })
    await page.close()
  }
  for (const text of ["Really?", ""]) {
    where = `confirmation ${text === "" ? "without" : "with"} a text`
    const page = await open(context, [
      ...trigger({ id: "root", confirmation: { title: "Delete", text } }),
    ])
    await page.getByRole("button", { name: "Open" }).click()
    const dialog = page.getByRole("alertdialog")
    await dialog.waitFor()
    await page.waitForTimeout(300)
    const { above, below } = await dialog.evaluate(measureBox)
    check(near(above, below), `${above} px above, ${below} px below`)
    const gap = await dialog.evaluate((box) => {
      const [header, footer] = [...box.children]
      const last = [...(header?.children ?? [])].filter((e) => e.clientHeight > 0).at(-1)
      return (
        (footer?.getBoundingClientRect().top ?? 0) - (last?.getBoundingClientRect().bottom ?? 0)
      )
    })
    check(near(gap, 16), `${gap} px between the text and the buttons`)
    await page.screenshot({ path: join(outDir, `${where.replaceAll(" ", "-")}.png`) })
    await page.close()
  }
  where = "window"
  const page = await open(context, [
    { id: "root", component: "Window", title: "Order", child: "body", minHeight: 50 },
    BODY,
  ])
  const content = page.locator('[data-slot="window-content"]')
  await content.waitFor()
  await page.waitForTimeout(300)
  const { above, below } = await content.evaluate(measureBox)
  check(near(above, below), `${above} px above, ${below} px below`)
  await page.screenshot({ path: join(outDir, "window.png") })
  await page.close()
}

/** A component with a popup, how to open it and the popup's element. */
interface Popup {
  readonly def: Component
  readonly open: (page: Page) => Promise<void>
  readonly popup: string
}
const clickTarget =
  (selector: string) =>
  (page: Page): Promise<void> =>
    page.locator(selector).first().click()
const POPOVER = '[data-slot="popover-content"], [data-radix-popper-content-wrapper] > *'
const POPUPS: readonly Popup[] = [
  {
    def: {
      id: "t",
      component: "DateTimeInput",
      label: "T",
      value: "",
      enableDate: true,
      enableTime: true,
    },
    open: clickTarget("[data-field] button"),
    popup: POPOVER,
  },
  {
    def: {
      id: "t",
      component: "Select",
      label: "T",
      options: RECORDS.map((r) => r.name),
      value: { "@path": "/value" },
    },
    open: clickTarget('[role="combobox"]'),
    popup: '[role="listbox"]',
  },
  {
    def: {
      id: "t",
      component: "Combobox",
      label: "T",
      options: Array.from({ length: 40 }, (_, i) => `Item ${i + 1}`),
      value: { "@path": "/value" },
    },
    open: clickTarget('[role="combobox"]'),
    popup: POPOVER,
  },
  {
    def: { id: "t", component: "MultiSelect", label: "T", options: RECORDS.map((r) => r.name) },
    open: clickTarget('[role="combobox"]'),
    popup: POPOVER,
  },
  {
    def: {
      id: "t",
      component: "RelationshipPicker",
      label: "T",
      variant: "dropdown",
      options: RECORDS,
    },
    open: clickTarget('[role="combobox"]'),
    popup: '[data-slot="relationship-dropdown"]',
  },
  {
    def: { id: "t", component: "AddressAutocomplete", label: "T" },
    open: (page) => page.locator("[data-field] input").pressSequentially("Dlouha"),
    popup: '[data-slot="address-panel"]',
  },
  {
    def: {
      ...(trigger()[0] as Component),
      id: "t",
      menu: ["One", "Two", "Three"].map((label) => ({
        label,
        action: { event: { name: "go" } },
      })),
    },
    open: clickTarget('[aria-haspopup="menu"]'),
    popup: '[role="menu"]',
  },
  {
    def: { ...(trigger()[0] as Component), id: "t", tooltip: "A long tooltip of the button" },
    open: (page) => page.getByRole("button", { name: "Open" }).hover(),
    popup: '[data-slot="tooltip-content"]',
  },
  {
    def: { id: "t", component: "Popover", label: "Filter", icon: "filter", content: "goLabel" },
    open: clickTarget('[data-slot="popover-trigger"]'),
    popup: "[data-popover-panel]",
  },
  {
    def: { id: "t", component: "Slider", label: "T", value: 40, max: 100 },
    open: (page) => page.locator('[data-slot="slider-field"]').hover(),
    popup: '[data-slot="slider-tooltip"]',
  },
]

type Place = "card" | "modal" | "window" | "modal window" | "transformed box" | "viewport bottom"
const PLACES: readonly Place[] = [
  "card",
  "modal",
  "window",
  "modal window",
  "transformed box",
  "viewport bottom",
]

/** `target` near the bottom edge of `place`. */
function inPlace(place: Place, target: Component): Component[] {
  const label = { id: "goLabel", component: "Text", text: "Open" }
  const parts = [target, label]
  const space = (height: number): Component => ({
    id: "space",
    component: "Image",
    url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="${height}"/>`)}`,
    description: "space",
  })
  switch (place) {
    case "modal":
      return [
        { id: "root", component: "Modal", title: "Box", trigger: "open", content: "t" },
        { id: "open", component: "Button", child: "boxLabel", action: { event: { name: "go" } } },
        { id: "boxLabel", component: "Text", text: "Show box" },
        ...parts,
      ]
    case "window":
    case "modal window":
      return [
        {
          id: "root",
          component: "Window",
          title: "Box",
          child: "t",
          modal: place === "modal window",
          x: 200,
          y: 150,
          width: 420,
        },
        ...parts,
      ]
    case "viewport bottom":
      return [
        // Away from the connection badge in the corner.
        { id: "root", component: "Column", align: "center", children: ["space", "t"] },
        space(680),
        ...parts,
      ]
    default:
      return [
        { id: "root", component: "Card", child: "column" },
        { id: "column", component: "Column", children: ["space", "t"] },
        space(170),
        ...parts,
      ]
  }
}

/** 3. */
async function checkPopup(context: BrowserContext, place: Place, popup: Popup): Promise<void> {
  const name = `${popup.def.component}${popup.def.menu ? " menu" : ""}`
  where = `${name} in ${place}`
  const wrap = place === "card" ? "scroll" : place === "transformed box" ? "transform" : ""
  const page = await open(context, inPlace(place, popup.def), {}, wrap)
  if (place === "modal") {
    await page.getByRole("button", { name: "Show box" }).click()
    await page.waitForTimeout(300)
  }
  await popup.open(page)
  const box = page.locator(popup.popup).last()
  await box.waitFor()
  await page.waitForTimeout(300)
  const result = await box.evaluate((element) => {
    // A tip that takes no pointer is hit-tested all the same.
    if (element instanceof HTMLElement) element.style.pointerEvents = "auto"
    const r = element.getBoundingClientRect()
    const inset = 5
    const points = [
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
      [r.left + r.width / 2, r.top + r.height / 2],
    ] as const
    return {
      rect: [r.left, r.top, r.right, r.bottom].map(Math.round),
      inside:
        r.left >= 0 &&
        r.top >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight &&
        r.width > 0,
      covered: points.filter(([x, y]) => !element.contains(document.elementFromPoint(x, y))).length,
    }
  })
  check(result.inside, `outside the viewport: ${result.rect}`)
  check(result.covered === 0, `${result.covered} of 5 points are covered or clipped`)
  await page.screenshot({ path: join(outDir, `${where.replaceAll(" ", "-")}.png`) })

  if (popup.def.component === "Combobox") {
    const list = page.locator("[cmdk-list]")
    await list.hover()
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(200)
    check((await list.evaluate((e) => e.scrollTop)) > 0, "the wheel does not scroll the list")
    await page.getByRole("option", { name: "Item 12", exact: true }).click()
    check(
      (await page.locator('[role="combobox"]').first().textContent())?.includes("Item 12") === true,
      "a click does not pick the option"
    )
  }
  await page.close()
}

/** 4. */
/** The page title, the pitch of two Form rows and a Table row (DD2). */
async function checkDensity(context: BrowserContext): Promise<void> {
  where = "density"
  const row = (suffix: string): string[] => ["text", "select", "date"].map((id) => `${id}${suffix}`)
  const fields = (suffix: string): Component[] =>
    FIELDS.filter((f) => ["text", "select", "date"].includes(f.id)).map((f) => ({
      ...f,
      id: `${f.id}${suffix}`,
      label: `${f.id}${suffix}`,
    }))
  const page = await open(
    context,
    [
      { id: "root", component: "Column", children: ["title", "form", "table"] },
      { id: "title", component: "Text", text: "## Orders" },
      {
        id: "form",
        component: "Form",
        rows: [
          { items: row("1").map((child) => ({ child })) },
          { items: row("2").map((child) => ({ child })) },
        ],
      },
      ...fields("1"),
      ...fields("2"),
      {
        id: "table",
        component: "Table",
        columns: [
          { key: "name", title: "Name" },
          { key: "city", title: "City" },
        ],
        rows: { "@path": "/rows" },
      },
    ],
    {
      rows: [
        { id: 1, name: "Alice", city: "Prague" },
        { id: 2, name: "Bob", city: "Brno" },
        { id: 3, name: "Carol", city: "Ostrava" },
      ],
    }
  )
  await page.getByText("Carol").waitFor()
  const m = await page.evaluate(() => {
    const title = document.querySelector("h2")
    const rows = [...document.querySelectorAll('[data-slot="form-row"]')]
    const tops = rows.map((r) =>
      [...r.querySelectorAll('input:not([type="hidden"]), button, [role="combobox"]')]
        .filter((c) => c.closest('[data-slot="form-cell"]') !== null)
        .map((c) => c.getBoundingClientRect().top)
    )
    const bodyRows = [...document.querySelectorAll('[data-slot="table"] tbody tr')]
    return {
      title: title === null ? 0 : Number.parseFloat(getComputedStyle(title).fontSize),
      firstTops: tops[0] ?? [],
      pitch:
        (rows[1]?.getBoundingClientRect().top ?? 0) - (rows[0]?.getBoundingClientRect().top ?? 0),
      tableRows: bodyRows.map((r) => r.getBoundingClientRect().height),
    }
  })
  check(near(m.title, 24, 1), `the ## title is ${m.title} px, not 24`)
  check(m.pitch >= 60 && m.pitch <= 68, `a form row is ${m.pitch} px, not about 64`)
  check(m.firstTops.length >= 3, `${m.firstTops.length} controls in the first form row`)
  for (const top of m.firstTops)
    check(near(top, m.firstTops[0] ?? 0, 1), `control tops are ${m.firstTops.join(", ")}`)
  check(m.tableRows.length === 3, `${m.tableRows.length} table rows`)
  for (const height of m.tableRows)
    check(near(height, 40, 1), `a table row is ${height} px, not 40`)
  await page.screenshot({ path: join(outDir, "density.png") })
  await page.close()
}

async function checkColumn(context: BrowserContext): Promise<void> {
  where = "Column example"
  const components = columnExample.flatMap((m) => m.updateComponents?.components ?? [])
  const data = columnExample.flatMap((m) => (m.updateDataModel ? [m.updateDataModel.value] : []))
  const page = await open(context, components as Component[], data[0] ?? {})
  const rect = async (text: string): Promise<{ y: number; height: number }> =>
    (await page.getByText(text, { exact: true }).boundingBox()) ?? { y: 0, height: 0 }
  const alice = await rect("Alice")
  const bob = await rect("Bob")
  check(alice.height > 10 && bob.height > 10, "Alice or Bob has no height")
  check(bob.y >= alice.y + alice.height, "Alice and Bob overlap")
  await page.close()
}

/** 6. */
async function checkPopoverAnchor(context: BrowserContext): Promise<void> {
  where = "popover anchor"
  const page = await open(
    context,
    [
      { id: "root", component: "Row", justify: "start", children: ["pop"] },
      { id: "pop", component: "Popover", label: "Filter", count: 2, content: "form", width: 400 },
      { id: "form", component: "Column", children: ["field", "add"] },
      {
        id: "field",
        component: "Select",
        label: "Attribute",
        options: OPTIONS,
        value: { "@path": "/value" },
      },
      { id: "add", component: "Button", child: "addLabel", action: { event: { name: "add" } } },
      { id: "addLabel", component: "Text", text: "Add" },
    ],
    { value: null }
  )
  const triggerBox = page.locator('[data-slot="popover-trigger"]')
  await triggerBox.click()
  const panel = page.locator("[data-popover-panel]")
  await panel.waitFor()
  await page.waitForTimeout(300)
  const t = await triggerBox.boundingBox()
  const p = await panel.boundingBox()
  if (t === null || p === null) {
    problem("no trigger or panel box")
  } else {
    check(
      p.y >= t.y + t.height && p.y - (t.y + t.height) <= 12,
      `panel ${p.y} not under ${t.y + t.height}`
    )
    check(near(p.x, t.x, 2), `panel left ${p.x} is not the trigger's ${t.x}`)
    check(near(p.width, 400, 2), `panel width ${p.width}, not 400`)
    check(p.x >= 0 && p.x + p.width <= 1280 && p.y + p.height <= 800, "panel outside the viewport")
  }
  await panel.getByRole("combobox", { name: "Attribute" }).click()
  await page.getByRole("option", { name: "Green" }).click()
  await page.waitForTimeout(200)
  check(await panel.isVisible(), "choosing a Select option closed the popover")
  check(
    (await panel.getByRole("combobox", { name: "Attribute" }).textContent())?.includes("Green") ===
      true,
    "the Select option was not picked"
  )
  await page.screenshot({ path: join(outDir, "popover-anchor.png") })
  await page.keyboard.press("Escape")
  await panel.waitFor({ state: "detached" })
  await page.close()
}

/** 7. */
async function checkAsideLayout(context: BrowserContext): Promise<void> {
  where = "aside layout"
  const page = await open(context, [
    { id: "root", component: "AsideLayout", child: "main", aside: "panel" },
    { id: "main", component: "Card", title: "Order", child: "mainText" },
    { id: "mainText", component: "Text", text: "The main area" },
    { id: "panel", component: "Card", title: "Activity", child: "panelText" },
    { id: "panelText", component: "Text", text: "The side panel" },
  ])
  const layout = page.locator('[data-slot="aside-layout"]')
  const main = page.locator('[data-slot="aside-layout-main"]')
  const aside = page.locator('[data-slot="aside-layout-aside"]')

  await page.setViewportSize({ width: 1680, height: 900 })
  await page.waitForTimeout(200)
  check((await layout.getAttribute("data-placement")) === "side", "not beside at 1680 px")
  let m = await main.boundingBox()
  let a = await aside.boundingBox()
  if (m === null || a === null) {
    problem("no main or aside box at 1680 px")
  } else {
    check(
      a.x >= m.x + m.width,
      `panel left ${a.x} is not right of the main area's ${m.x + m.width}`
    )
    check(near(a.width, 360, 2), `panel width ${a.width}, not 360`)
  }
  await page.screenshot({ path: join(outDir, "aside-layout-side.png") })

  await page.setViewportSize({ width: 1100, height: 900 })
  await page.waitForTimeout(200)
  check((await layout.getAttribute("data-placement")) === "below", "not below at 1100 px")
  m = await main.boundingBox()
  a = await aside.boundingBox()
  if (m === null || a === null) {
    problem("no main or aside box at 1100 px")
  } else {
    check(a.y >= m.y + m.height, `panel top ${a.y} is not below the main area's ${m.y + m.height}`)
  }
  await page.screenshot({ path: join(outDir, "aside-layout-below.png") })
  await page.close()
}

/** 8. */
async function checkControlHeights(context: BrowserContext): Promise<void> {
  const names = RECORDS.map((r) => r.name)
  const choices = (labels: readonly string[]) => labels.map((label) => ({ label, value: label }))
  const multi = { component: "MultiSelect", options: names }
  const choice = {
    component: "ChoicePicker",
    displayStyle: "checkbox",
    variant: "multipleSelection",
    options: choices(names),
  }
  const relation = {
    component: "RelationshipPicker",
    mode: "multiple",
    options: RECORDS,
    displayFields: ["name"],
    maxChips: names.length,
  }
  const one = names.slice(0, 1)
  const empty: Component[] = [
    { id: "multi-empty", ...multi },
    { id: "choice-empty", ...choice, value: [] },
    { id: "relation-empty", ...relation, value: [] },
  ]
  const chip: Component[] = [
    { id: "multi-chip", ...multi, value: one },
    { id: "choice-chip", ...choice, value: one },
    { id: "relation-chip", ...relation, value: [1] },
  ]
  // The popover of a single choice: without `filterable` it is a Select.
  const single: Component = {
    id: "choice-single",
    ...choice,
    variant: "mutuallyExclusive",
    filterable: true,
    value: one,
  }
  const wrapped: Component[] = [
    { id: "multi-wrapped", ...multi, value: names },
    { id: "choice-wrapped", ...choice, value: names },
    { id: "relation-wrapped", ...relation, value: RECORDS.map((r) => r.id) },
  ]
  const text: Component = { id: "text", component: "TextField", value: "" }
  const fields = [text, ...empty, ...chip, single, ...wrapped]
  where = "control heights"
  const page = await open(context, [
    { id: "root", component: "Column", children: fields.map((f) => f.id) },
    ...fields.map((f) => ({ ...f, label: f.id })),
  ])
  await page
    .locator("[data-field]")
    .nth(fields.length - 1)
    .waitFor()
  await page.setViewportSize({ width: 600, height: 1200 })

  type Control = { height: number; padding: string; chips: number }
  const measure = async (height: number, spacing = ""): Promise<Record<string, Control>> => {
    await page.evaluate(
      ([control, unit]) => {
        const { style } = document.documentElement
        style.setProperty("--control-height", control)
        if (unit === "") style.removeProperty("--spacing")
        else style.setProperty("--spacing", unit)
      },
      [`${height}px`, spacing] as const
    )
    const controls = await page.locator("[data-field]").evaluateAll((elements) =>
      elements.map((field) => {
        const control = field.querySelector('[role="combobox"], input')
        return {
          field: field.getAttribute("data-field") ?? "",
          height: control?.getBoundingClientRect().height ?? 0,
          padding: control === null ? "" : getComputedStyle(control).paddingTop,
          chips: control?.querySelectorAll("[data-chip]").length ?? 0,
        }
      })
    )
    return Object.fromEntries(
      fields.flatMap(({ id }) => {
        const control = controls.find((c) => c.field.endsWith(`-${id}`))
        if (control === undefined) problem(`${id}: no such field`)
        return control === undefined ? [] : [[id, control]]
      })
    )
  }
  const checkHeight = (measured: Record<string, Control>, { id }: Component, height: number) => {
    const actual = measured[id]?.height ?? 0
    check(near(actual, height, 1), `${id} is ${actual} px, not ${height}`)
  }

  for (const height of [28, 32, 36]) {
    where = `control heights at ${height} px`
    const measured = await measure(height)
    for (const field of [text, ...empty, ...chip, single]) checkHeight(measured, field, height)
    for (const { id } of empty) check(measured[id]?.chips === 0, `${id} has a chip`)
    for (const { id } of chip) check(measured[id]?.chips === 1, `${id} has not one chip`)
    for (const { id } of wrapped) {
      const actual = measured[id]?.height ?? 0
      check(actual > height + 10, `${id} did not grow: ${actual} px`)
    }
    // The default look.
    if (height === 36)
      for (const { id } of [...empty, ...chip])
        check(measured[id]?.padding === "6px", `${id} has a padding of ${measured[id]?.padding}`)
    await page.screenshot({ path: join(outDir, `control-heights-${height}.png`) })
  }
  where = "control heights at 28 px with a spacing of 6 px"
  const spaced = await measure(28, "6px")
  for (const field of [...empty, ...chip]) checkHeight(spaced, field, 28)
  await page.close()
}

let server: ViteDevServer | undefined
let browser: Browser | undefined
try {
  server = await createServer({
    configFile: join(ROOT, "vite.config.ts"),
    logLevel: "error",
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (typeof address !== "object" || address === null) throw new Error("no server port")
  base = `http://127.0.0.1:${address.port}`

  browser = await chromium.launch({ channel: "chrome", headless: true })
  const context = await browser.newContext({
    locale: "en-GB",
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  })
  const run = async (step: () => Promise<void>): Promise<void> => {
    try {
      await step()
    } catch (error) {
      problem(error instanceof Error ? error.message : String(error))
    }
  }
  await run(() => checkFields(context, "hint"))
  await run(() => checkFields(context, "error"))
  await run(() => checkRow(context))
  await run(() => checkDensity(context))
  await run(() => checkControlHeights(context))
  await run(() => checkDialogs(context))
  await run(() => checkColumn(context))
  await run(() => checkPopoverAnchor(context))
  await run(() => checkAsideLayout(context))
  for (const place of PLACES)
    for (const popup of POPUPS) await run(() => checkPopup(context, place, popup))
} catch (error) {
  problem(error instanceof Error ? error.message : String(error))
} finally {
  await browser?.close()
  await server?.close()
}
console.log(`screenshots: ${outDir}`)
console.log(problems.length === 0 ? "layout: ok" : `layout: ${problems.length} problems`)
process.exit(problems.length === 0 ? 0 : 1)
