/// <reference types="node" />
/**
 * The library string bundle: cs/en key and argument parity per namespace, the namespace
 * set, excluded (D13, D6) and required keys, `translate` / `t` / `useT`.
 */

import { readdirSync } from "node:fs"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { LOCALE_STORAGE_KEY, setLocale } from "../locale"
import { appStorage } from "../storage"
import { NAMESPACES, STRINGS, type StringKey, t, translate, useT } from "./index"
import { templateArgs } from "./template"

const EXPECTED_NAMESPACES = [
  "table",
  "form",
  "window",
  "sidebar",
  "appShell",
  "common",
  "file",
  "modal",
  "media",
  "preview",
  "kanban",
  "calendar",
  "chart",
  "stat",
  "toast",
  "ruian",
  "theme",
  "locale",
  "connection",
  "avatar",
  "inspector",
  "errors",
  "icon",
  "dnd",
  "button",
  "money",
  "lineItems",
  "topBar",
  "toolbar",
  "asideLayout",
  "combobox",
]

const FILE_KEYS = ["dropFile", "dropFiles", "addFile", "addFiles", "fileUpload"]

afterEach(() => {
  setLocale("cs")
  appStorage.remove(LOCALE_STORAGE_KEY)
})

describe("parity", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: cs and en have the same keys and template arguments`, () => {
      const cs: Readonly<Record<string, string>> = STRINGS[ns].cs
      const en: Readonly<Record<string, string>> = STRINGS[ns].en
      expect(Object.keys(en).sort()).toEqual(Object.keys(cs).sort())
      for (const key of Object.keys(cs)) {
        const csValue = cs[key] ?? ""
        const enValue = en[key] ?? ""
        expect(csValue, `${ns}.${key} cs`).not.toBe("")
        expect(enValue, `${ns}.${key} en`).not.toBe("")
        const csArgs = [...templateArgs(csValue)].sort()
        const enArgs = [...templateArgs(enValue)].sort()
        expect(enArgs, `${ns}.${key}`).toEqual(csArgs)
      }
    })
  }
})

/**
 * RD16 (U7): Czech is complete. Every en key has a cs text, no cs text is a copy of the en one
 * (apart from the listed keys and texts with no letter once their `{name}` arguments are gone), and
 * no cs text carries a forbidden English word.
 */
describe("completeness (RD16)", () => {
  /** The keys whose cs text is rightly the en text: the language names (endonyms), "Server" and "Data", Czech words too. */
  const SAME_ALLOWED = ["locale.cs", "locale.en", "inspector.server", "inspector.data"]
  const FORBIDDEN = /(?<![\p{L}\p{N}_])(trigger\p{L}*|read|create|update|delete)(?![\p{L}\p{N}_])/iu
  const strip = (s: string): string => s.replace(/\{\w+\}/g, "")
  const tables = NAMESPACES.map((ns) => ({
    ns,
    cs: STRINGS[ns].cs as Readonly<Record<string, string>>,
    en: STRINGS[ns].en as Readonly<Record<string, string>>,
  }))

  it("has a cs text for every en key", () => {
    const missing = tables.flatMap(({ ns, cs, en }) =>
      Object.keys(en)
        .filter((k) => !Object.hasOwn(cs, k))
        .map((k) => `${ns}.${k}`)
    )
    expect(missing).toEqual([])
  })

  it("has no cs text equal to its en text, except the listed keys", () => {
    const same = tables.flatMap(({ ns, cs, en }) =>
      Object.keys(en)
        .filter((k) => cs[k] === en[k] && /\p{L}/u.test(strip(cs[k] ?? "")))
        .map((k) => `${ns}.${k}`)
    )
    expect(same.filter((k) => !SAME_ALLOWED.includes(k))).toEqual([])
    expect(SAME_ALLOWED.filter((k) => !same.includes(k))).toEqual([])
  })

  it("holds no forbidden English word in any cs text", () => {
    const hits = tables.flatMap(({ ns, cs }) =>
      Object.entries(cs)
        .filter(([, v]) => FORBIDDEN.test(strip(v)))
        .map(([k, v]) => `${ns}.${k}: ${v}`)
    )
    expect(hits).toEqual([])
  })
})

describe("namespaces", () => {
  it("are exactly the planned set", () => {
    expect([...NAMESPACES].sort()).toEqual([...EXPECTED_NAMESPACES].sort())
  })

  it("every namespace file is registered", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => f.slice(0, -3))
      .filter((f) => !["index", "define", "template"].includes(f))
    expect(files.sort()).toEqual([...NAMESPACES].sort())
  })

  it("leave out dropped namespaces", () => {
    for (const ns of ["formEditor", "nav", "demo"]) expect(Object.hasOwn(STRINGS, ns)).toBe(false)
  })
})

describe("keys", () => {
  it("drop the import/export table keys (D13)", () => {
    for (const key of ["export", "import", "exportAll", "importResults", "close"]) {
      expect(Object.hasOwn(STRINGS.table.cs, key), key).toBe(false)
    }
  })

  it("move the file strings from form to file", () => {
    for (const key of FILE_KEYS) {
      expect(Object.hasOwn(STRINGS.form.cs, key), key).toBe(false)
      expect(Object.hasOwn(STRINGS.file.cs, key), key).toBe(true)
    }
  })

  it("include the keys later tasks need", () => {
    expect(translate("cs", "common.confirm")).toBe("Potvrdit")
    expect(translate("en", "common.cancel")).toBe("Cancel")
    expect(translate("en", "common.loading")).toBe("Loading…")
    expect(translate("cs", "form.done")).toBe("Hotovo")
    expect(translate("en", "errors.renderError", { component: "Button", id: "b1" })).toBe(
      "Button #b1 failed"
    )
    expect(translate("cs", "errors.renderError", { component: "Button", id: "b1" })).toBe(
      "Chyba komponenty Button #b1"
    )
  })

  it("return an unknown key as is", () => {
    expect(translate("cs", "nope.x" as StringKey)).toBe("nope.x")
    expect(translate("cs", "table.nope" as StringKey)).toBe("table.nope")
    expect(translate("cs", "nodot" as StringKey)).toBe("nodot")
  })
})

describe("translate and t", () => {
  it("formats table.pageOf in both languages", () => {
    expect(translate("cs", "table.pageOf", { page: 1, total: 3 })).toBe("Stránka 1 z 3")
    expect(translate("en", "table.pageOf", { page: 1, total: 3 })).toBe("Page 1 of 3")
  })

  it("t follows the client locale", () => {
    setLocale("cs")
    expect(t("table.pageOf", { page: 1, total: 3 })).toBe("Stránka 1 z 3")
    setLocale("en")
    expect(t("table.pageOf", { page: 1, total: 3 })).toBe("Page 1 of 3")
  })

  it("pluralizes form.hasErrors", () => {
    expect(translate("cs", "form.hasErrors", { n: 1 })).toBe("Formulář obsahuje 1 chybu")
    expect(translate("cs", "form.hasErrors", { n: 2 })).toBe("Formulář obsahuje 2 chyby")
    expect(translate("cs", "form.hasErrors", { n: 5 })).toBe("Formulář obsahuje 5 chyb")
    expect(translate("en", "form.hasErrors", { n: 1 })).toBe("The form has 1 error")
    expect(translate("en", "form.hasErrors", { n: 5 })).toBe("The form has 5 errors")
  })

  it("pluralizes calendar.more in both languages", () => {
    expect(translate("cs", "calendar.more", { n: 3 })).toBe("+3 další")
    expect(translate("cs", "calendar.more", { n: 5 })).toBe("+5 dalších")
    expect(translate("en", "calendar.more", { n: 1 })).toBe("+1 more")
  })

  it("rejects an unknown key at compile time", () => {
    // @ts-expect-error unknown key
    expect(t("table.nope")).toBe("table.nope")
  })
})

describe("useT", () => {
  it("follows the locale and is stable while it is unchanged", () => {
    setLocale("cs")
    const { result, rerender } = renderHook(() => useT())
    const first = result.current
    expect(first("form.done")).toBe("Hotovo")
    rerender()
    expect(result.current).toBe(first)
    act(() => setLocale("en"))
    expect(result.current("form.done")).toBe("Done")
    expect(result.current).not.toBe(first)
  })
})
