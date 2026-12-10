/** The ICU-like template engine: simple arguments, plurals, argument kinds, syntax errors. */

import { describe, expect, it } from "vitest"
import { formatTemplate, parseTemplate, templateArgs } from "./template"

const CS_PLURAL = "{n, plural, one {one #} few {few #} many {many #} other {other #}}"

describe("formatTemplate", () => {
  it("fills simple arguments and keeps missing ones", () => {
    expect(formatTemplate("Page {page} of {total}", { page: 1, total: 3 }, "en-GB")).toBe(
      "Page 1 of 3"
    )
    expect(formatTemplate("Hi {x}", {}, "en-GB")).toBe("Hi {x}")
    expect(formatTemplate("Hi {x}", undefined, "en-GB")).toBe("Hi {x}")
    expect(formatTemplate("{v}", { v: 2.5 }, "en-GB")).toBe("2.5")
    expect(formatTemplate("plain", undefined, "en-GB")).toBe("plain")
  })

  it("selects Czech plural categories", () => {
    expect(formatTemplate(CS_PLURAL, { n: 1 }, "cs-CZ")).toBe("one 1")
    expect(formatTemplate(CS_PLURAL, { n: 2 }, "cs-CZ")).toBe("few 2")
    expect(formatTemplate(CS_PLURAL, { n: 3 }, "cs-CZ")).toBe("few 3")
    expect(formatTemplate(CS_PLURAL, { n: 4 }, "cs-CZ")).toBe("few 4")
    expect(formatTemplate(CS_PLURAL, { n: 5 }, "cs-CZ")).toBe("other 5")
    expect(formatTemplate(CS_PLURAL, { n: 1.5 }, "cs-CZ")).toBe("many 1.5")
  })

  it("selects English plural categories", () => {
    const tpl = "{n, plural, one {# item} other {# items}}"
    expect(formatTemplate(tpl, { n: 1 }, "en-GB")).toBe("1 item")
    expect(formatTemplate(tpl, { n: 2 }, "en-GB")).toBe("2 items")
  })

  it("prefers an exact =N match, fills nested arguments and falls back to other", () => {
    const tpl = "{n,plural,=0{none}one{# of {what}}other{# of {what}s}}"
    expect(formatTemplate(tpl, { n: 0, what: "file" }, "en-GB")).toBe("none")
    expect(formatTemplate(tpl, { n: 1, what: "file" }, "en-GB")).toBe("1 of file")
    expect(formatTemplate(tpl, { n: 7, what: "file" }, "en-GB")).toBe("7 of files")
    expect(formatTemplate("{n, plural, other {# x}}", { n: 2 }, "cs-CZ")).toBe("2 x")
    expect(formatTemplate("{n, plural, other {# x}}", { n: "abc" }, "cs-CZ")).toBe("abc x")
    expect(formatTemplate("{n, plural, other {# x}}", undefined, "cs-CZ")).toBe("# x")
  })

  it("keeps # as text outside plurals", () => {
    expect(formatTemplate("{c} #{id}", { c: "Button", id: "b1" }, "en-GB")).toBe("Button #b1")
  })
})

describe("templateArgs", () => {
  it("lists names and kinds, including arguments inside plural branches", () => {
    expect([...templateArgs("{a} and {n, plural, one {# {b}} other {# {b}s}}")]).toEqual([
      ["a", "simple"],
      ["n", "plural"],
      ["b", "simple"],
    ])
    expect(templateArgs("no args").size).toBe(0)
  })
})

describe("parseTemplate", () => {
  it("rejects malformed templates", () => {
    expect(() => parseTemplate("Hi {name")).toThrow(/Hi \{name/)
    expect(() => parseTemplate("Hi name}")).toThrow()
    expect(() => parseTemplate("{n, plural, one {x}}")).toThrow(/other/)
    expect(() => parseTemplate("{n, select, a {x} other {y}}")).toThrow(/select/)
    expect(() => parseTemplate("{n, plural, other {x}")).toThrow()
    expect(() => parseTemplate("{n, plural, other {{m, plural, other {y}}}}")).toThrow(/nested/)
  })

  it("caches the parsed AST", () => {
    expect(parseTemplate("a {b}")).toBe(parseTemplate("a {b}"))
  })
})
