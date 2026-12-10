import { screen, within } from "@testing-library/react"
import { COLUMN_TYPES, QUERY_COLUMN_TYPES } from "@tswebui/schemas/components/Table/schema"
import { describe, expect } from "vitest"
import { axeSerial } from "../../testing/axe"
import { BADGE_CLASSES } from "../Badge/Badge"
import {
  bodyRows,
  columnTexts,
  filterBy,
  guardTestBodies,
  header,
  it,
  norm,
  renderTable,
  sortButton,
  table,
  useFakeClock,
} from "./test-support"

// Table (C36) column types badge, code, avatar and progress.

const cellOf = (rowIndex: number, colIndex: number): HTMLElement => {
  const cell = within(bodyRows()[rowIndex] as HTMLElement).getAllByRole("cell")[colIndex]
  if (cell === undefined) throw new Error(`no cell ${rowIndex}:${colIndex}`)
  return cell
}

const badgeOf = (cell: HTMLElement): HTMLElement => {
  const badge = cell.querySelector<HTMLElement>('[data-slot="badge"]')
  if (badge === null) throw new Error("no badge")
  return badge
}

describe("Table badge column", () => {
  const rows = [
    { id: 1, name: "a", status: "Paid" },
    { id: 2, name: "b", status: "Weird" },
    { id: 3, name: "c", status: "" },
  ]

  it("colours a value by toneMap and an unmapped one by defaultTone", async () => {
    const columns = [
      { key: "name", title: "Name" },
      {
        key: "status",
        title: "Status",
        type: "badge",
        toneMap: { Paid: "success" },
        defaultTone: "danger",
      },
    ]
    await renderTable(table({ columns }, { rows }))
    const paid = badgeOf(cellOf(0, 1))
    expect(paid).toHaveTextContent("Paid")
    expect(paid).toHaveAttribute("data-tone", "success")
    expect(paid).toHaveAttribute("data-variant", "soft")
    for (const cls of BADGE_CLASSES.success.soft.split(" ")) expect(paid).toHaveClass(cls)
    const weird = badgeOf(cellOf(1, 1))
    expect(weird).toHaveAttribute("data-tone", "danger")
    for (const cls of BADGE_CLASSES.danger.soft.split(" ")) expect(weird).toHaveClass(cls)
    // An empty value renders no badge.
    expect(cellOf(2, 1).querySelector('[data-slot="badge"]')).toBeNull()
  })

  it("uses neutral without defaultTone and ignores invalid toneMap entries", async () => {
    const columns = [
      { key: "name", title: "Name" },
      {
        key: "status",
        title: "Status",
        type: "badge",
        toneMap: { Paid: "purple", Weird: "warning" },
      },
    ]
    // Bound columns skip schema validation, so the Table itself drops the invalid tone.
    await renderTable(table({ columns: { "@path": "/columns" } }, { columns, rows }))
    expect(badgeOf(cellOf(0, 1))).toHaveAttribute("data-tone", "neutral")
    expect(badgeOf(cellOf(1, 1))).toHaveAttribute("data-tone", "warning")
  })

  it("sorts as text with Czech collation", async () => {
    const columns = [
      { key: "name", title: "Name" },
      { key: "status", title: "Status", type: "badge" },
    ]
    const statusRows = [
      { id: 1, name: "a", status: "Čeká" },
      { id: 2, name: "b", status: "Hotovo" },
      { id: 3, name: "c", status: "Chyba" },
      { id: 4, name: "d", status: "Cena" },
    ]
    const view = await renderTable(table({ columns }, { rows: statusRows }))
    await view.user.click(sortButton("Status"))
    // Czech order: C < Č < H < Ch.
    expect(columnTexts(1)).toEqual(["Cena", "Čeká", "Hotovo", "Chyba"])
    expect(header("Status")).toHaveAttribute("aria-sort", "ascending")
  })

  it("filters as text", async () => {
    useFakeClock()
    const columns = [
      { key: "name", title: "Name" },
      { key: "status", title: "Status", type: "badge" },
    ]
    await renderTable(table({ columns }, { rows }))
    await filterBy("Status", "Pai")
    expect(columnTexts(0)).toEqual(["a"])
  })

  it("renders an array value as one badge per element, sorted and filtered as the joined text", async () => {
    useFakeClock()
    const columns = [
      { key: "name", title: "Name" },
      { key: "tags", title: "Tags", type: "badge", toneMap: { Eko: "success" } },
    ]
    const tagRows = [
      { id: 1, name: "a", tags: ["Novinka", "Eko", "Akce"] },
      { id: 2, name: "b", tags: [] },
      { id: 3, name: "c", tags: ["Akce"] },
    ]
    await renderTable(table({ columns }, { rows: tagRows }))
    const badges = [...cellOf(0, 1).querySelectorAll<HTMLElement>('[data-slot="badge"]')]
    expect(badges.map((b) => b.textContent)).toEqual(["Novinka", "Eko", "Akce"])
    expect(badges[1]).toHaveAttribute("data-tone", "success")
    expect(badges[0]).toHaveAttribute("data-tone", "neutral")
    expect(cellOf(0, 1).querySelector('[data-slot="table-badges"]')).toHaveClass(
      "flex",
      "flex-wrap",
      "gap-1"
    )
    // An empty array renders no badge.
    expect(cellOf(1, 1).querySelector('[data-slot="badge"]')).toBeNull()
    await filterBy("Tags", "Eko")
    expect(columnTexts(0)).toEqual(["a"])
  })
})

describe("Table code column", () => {
  it("renders the value in a monospace code element", async () => {
    const columns = [{ key: "sku", title: "SKU", type: "code" }]
    await renderTable(table({ columns }, { rows: [{ id: 1, sku: "DSK-120" }, { id: 2 }] }))
    const code = cellOf(0, 0).querySelector("code")
    expect(code).toHaveTextContent("DSK-120")
    expect(code).toHaveClass("font-mono")
    expect(cellOf(1, 0).querySelector("code")).toBeNull()
  })
})

describe("Table avatar column", () => {
  const columns = [{ key: "owner", title: "Owner", type: "avatar", sortable: true }]

  it("renders initials and the visible name, or an image with the title as alt", async () => {
    await renderTable(
      table(
        { columns },
        {
          rows: [
            { id: 1, owner: "Jana Nováková" },
            { id: 2, owner: "/avatars/3.png" },
          ],
        }
      )
    )
    const named = cellOf(0, 0)
    const avatar = named.querySelector('[data-slot="avatar"]')
    expect(avatar).toHaveTextContent("JN")
    expect(avatar).toHaveAttribute("data-chart")
    expect(norm(named.textContent)).toBe("JNJana Nováková")
    const img = within(cellOf(1, 0)).getByRole("img", { name: "Owner" })
    expect(img.tagName.toLowerCase()).toBe("img")
    expect(img).toHaveAttribute("src", "/avatars/3.png")
  })

  it("is never sortable", async () => {
    await renderTable(table({ columns }, { rows: [{ id: 1, owner: "Jana" }] }))
    expect(header("Owner")).not.toHaveAttribute("aria-sort")
    expect(screen.queryByRole("button", { name: "Owner" })).toBeNull()
  })
})

describe("Table progress column", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "progress", title: "Progress", type: "progress" },
  ]
  const rows = [
    { id: 1, name: "a", progress: 0.42 },
    { id: 2, name: "b", progress: "0,6" },
    { id: 3, name: "c", progress: 5 },
    { id: 4, name: "d", progress: "" },
  ]

  it("renders a labelled bar with a visible percent", async () => {
    await renderTable(table({ columns }, { rows }))
    const bar = within(cellOf(0, 1)).getByRole("progressbar", { name: "Progress" })
    expect(bar).toHaveAttribute("aria-valuenow", "42")
    expect(norm(cellOf(0, 1).textContent)).toBe("42 %")
    expect(within(cellOf(1, 1)).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60")
    expect(within(cellOf(2, 1)).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100")
    expect(cellOf(3, 1)).toBeEmptyDOMElement()
  })

  it("formats the percent for en", async () => {
    await renderTable(table({ columns }, { rows }), { locale: "en" })
    expect(norm(cellOf(0, 1).textContent)).toBe("42%")
  })

  it("sorts as a number", async () => {
    const sortRows = [
      { id: 1, name: "a", progress: 1 },
      { id: 2, name: "b", progress: 0.05 },
      { id: 3, name: "c", progress: "0,6" },
      { id: 4, name: "d", progress: 0.1 },
    ]
    const view = await renderTable(table({ columns }, { rows: sortRows }))
    await view.user.click(sortButton("Progress"))
    expect(columnTexts(0)).toEqual(["b", "d", "c", "a"])
  })

  it("filters as a number on the fraction", async () => {
    useFakeClock()
    await renderTable(table({ columns }, { rows }))
    await filterBy("Progress", "0.5..")
    expect(columnTexts(0)).toEqual(["b", "c"])
  })
})

describe("Table G8 column types", () => {
  it("maps every column type to a table-query type", () => {
    for (const type of COLUMN_TYPES) expect(QUERY_COLUMN_TYPES[type]).toBeDefined()
    expect(QUERY_COLUMN_TYPES.badge).toBe("text")
    expect(QUERY_COLUMN_TYPES.code).toBe("text")
    expect(QUERY_COLUMN_TYPES.avatar).toBe("text")
    expect(QUERY_COLUMN_TYPES.progress).toBe("number")
  })

  it("has no axe violations with every new type", async () => {
    const columns = [
      { key: "name", title: "Name" },
      { key: "status", title: "Status", type: "badge", toneMap: { Paid: "success" } },
      { key: "sku", title: "SKU", type: "code" },
      { key: "owner", title: "Owner", type: "avatar" },
      { key: "photo", title: "Photo", type: "avatar" },
      { key: "progress", title: "Progress", type: "progress" },
    ]
    const rows = [
      {
        id: 1,
        name: "a",
        status: "Paid",
        sku: "DSK-120",
        owner: "Jana Nováková",
        photo: "data:image/png;base64,iVBORw0KGgo=",
        progress: 0.25,
      },
      { id: 2, name: "b", status: "Draft", sku: "CHR-7", owner: "Petr", progress: "0,6" },
    ]
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    expect(screen.getAllByRole("progressbar")).toHaveLength(2)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Table datetime showSeconds", () => {
  const columns = [
    { key: "with", title: "With", type: "datetime" },
    { key: "without", title: "Without", type: "datetime", showSeconds: false },
  ]
  const rows = [{ id: 1, with: "2026-10-16T14:30:05", without: "2026-10-16T14:30:05" }]

  it.each([
    ["cs", "16. 10. 2026 14:30:05", "16. 10. 2026 14:30"],
    ["en", "16/10/2026, 14:30:05", "16/10/2026, 14:30"],
  ] as const)(
    "shows the seconds unless showSeconds is false, in the cell and its title (%s)",
    async (locale, withText, withoutText) => {
      await renderTable(table({ columns }, { rows }), { locale })
      const [withCell, withoutCell] = within(bodyRows()[0] as HTMLElement).getAllByRole("cell")
      expect(norm(withCell?.textContent)).toBe(withText)
      expect(norm(withCell?.getAttribute("title"))).toBe(withText)
      expect(norm(withoutCell?.textContent)).toBe(withoutText)
      expect(norm(withoutCell?.getAttribute("title"))).toBe(withoutText)
    }
  )

  it("matches the search on the shown text without seconds", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "cs" })
    await view.user.type(screen.getByRole("textbox", { name: "Hledat..." }), "14:30")
    expect(bodyRows()).toHaveLength(1)
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
