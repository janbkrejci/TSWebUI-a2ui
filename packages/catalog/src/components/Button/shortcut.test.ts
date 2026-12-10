import { afterEach, describe, expect, it } from "vitest"
import {
  ariaKeyShortcuts,
  type Chord,
  hasCommandModifier,
  isEditableTarget,
  isMacPlatform,
  isObscured,
  matchesShortcut,
  parseShortcut,
  shortcutLabel,
} from "./shortcut"

const chord = (spec: string): Chord => {
  const parsed = parseShortcut(spec)
  if (parsed === null) throw new Error(`invalid ${spec}`)
  return parsed
}

const key = (
  k: string,
  mods: Partial<Record<"ctrl" | "meta" | "shift" | "alt", boolean>> = {}
) => ({
  key: k,
  ctrlKey: mods.ctrl === true,
  metaKey: mods.meta === true,
  shiftKey: mods.shift === true,
  altKey: mods.alt === true,
})

afterEach(() => {
  document.body.innerHTML = ""
})

describe("parseShortcut", () => {
  it("parses modifiers and the key case-insensitively", () => {
    expect(parseShortcut("mod+k")).toEqual({
      key: "k",
      mod: true,
      ctrl: false,
      meta: false,
      shift: false,
      alt: false,
    })
    expect(parseShortcut(" Ctrl+Shift+K ")).toMatchObject({ key: "k", ctrl: true, shift: true })
    expect(parseShortcut("alt+meta+Enter")).toMatchObject({ key: "enter", alt: true, meta: true })
    expect(parseShortcut("/")).toMatchObject({ key: "/", mod: false })
  })

  it("names the plus key with a doubled plus", () => {
    expect(parseShortcut("mod++")).toMatchObject({ key: "+", mod: true })
    expect(parseShortcut("+")).toMatchObject({ key: "+", mod: false })
  })

  it("rejects unknown modifiers, a missing key and non-strings", () => {
    expect(parseShortcut("foo+k")).toBeNull()
    expect(parseShortcut("mod+")).toBeNull()
    expect(parseShortcut("")).toBeNull()
    expect(parseShortcut("  ")).toBeNull()
    expect(parseShortcut(42)).toBeNull()
    expect(parseShortcut(undefined)).toBeNull()
  })
})

describe("matchesShortcut", () => {
  it("mod is Ctrl or Cmd", () => {
    const c = chord("mod+k")
    expect(matchesShortcut(c, key("k", { ctrl: true }))).toBe(true)
    expect(matchesShortcut(c, key("K", { meta: true }))).toBe(true)
    expect(matchesShortcut(c, key("k"))).toBe(false)
    expect(matchesShortcut(c, key("j", { ctrl: true }))).toBe(false)
  })

  it("extra or missing shift and alt fail; repeats never match", () => {
    const c = chord("mod+k")
    expect(matchesShortcut(c, key("k", { ctrl: true, shift: true }))).toBe(false)
    expect(matchesShortcut(c, key("k", { ctrl: true, alt: true }))).toBe(false)
    expect(matchesShortcut(chord("mod+shift+k"), key("K", { meta: true, shift: true }))).toBe(true)
    expect(matchesShortcut(c, { ...key("k", { ctrl: true }), repeat: true })).toBe(false)
  })

  it("explicit ctrl and meta must match exactly", () => {
    expect(matchesShortcut(chord("ctrl+k"), key("k", { ctrl: true }))).toBe(true)
    expect(matchesShortcut(chord("ctrl+k"), key("k", { meta: true }))).toBe(false)
    expect(matchesShortcut(chord("meta+k"), key("k", { meta: true }))).toBe(true)
    expect(matchesShortcut(chord("k"), key("k", { ctrl: true }))).toBe(false)
  })
})

describe("display forms", () => {
  it("aria-keyshortcuts uses Control off macOS and Meta on it", () => {
    expect(ariaKeyShortcuts(chord("mod+k"), false)).toBe("Control+K")
    expect(ariaKeyShortcuts(chord("mod+k"), true)).toBe("Meta+K")
    expect(ariaKeyShortcuts(chord("ctrl+alt+shift+enter"), false)).toBe("Control+Alt+Shift+Enter")
    expect(ariaKeyShortcuts(chord("mod++"), false)).toBe("Control+Plus")
  })

  it("the label is Ctrl+K off macOS and ⌘K on it", () => {
    expect(shortcutLabel(chord("mod+k"), false)).toBe("Ctrl+K")
    expect(shortcutLabel(chord("mod+k"), true)).toBe("⌘K")
    expect(shortcutLabel(chord("ctrl+alt+shift+k"), true)).toBe("⌃⌥⇧K")
    expect(shortcutLabel(chord("meta+alt+shift+k"), false)).toBe("Meta+Alt+Shift+K")
  })

  it("detects macOS from the platform", () => {
    expect(isMacPlatform({ platform: "MacIntel" })).toBe(true)
    expect(isMacPlatform({ userAgentData: { platform: "macOS" }, platform: "Win32" })).toBe(true)
    expect(isMacPlatform({ platform: "Win32" })).toBe(false)
    expect(isMacPlatform({})).toBe(false)
  })

  it("command modifiers are mod, ctrl, meta and alt", () => {
    expect(hasCommandModifier(chord("mod+k"))).toBe(true)
    expect(hasCommandModifier(chord("alt+k"))).toBe(true)
    expect(hasCommandModifier(chord("shift+k"))).toBe(false)
    expect(hasCommandModifier(chord("/"))).toBe(false)
  })
})

describe("isEditableTarget", () => {
  it("is true inside inputs, textareas, selects and contenteditable", () => {
    document.body.innerHTML =
      '<input id="i"/><textarea id="t"></textarea><select id="s"></select><div contenteditable="true"><span id="c"></span></div><div id="d"></div>'
    for (const id of ["i", "t", "s", "c"]) {
      expect(isEditableTarget(document.getElementById(id)), id).toBe(true)
    }
    expect(isEditableTarget(document.getElementById("d"))).toBe(false)
    expect(isEditableTarget(document)).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})

describe("isObscured", () => {
  it("is true when detached, hidden, inert or aria-hidden", () => {
    const loose = document.createElement("button")
    expect(isObscured(null)).toBe(true)
    expect(isObscured(loose)).toBe(true)
    document.body.innerHTML =
      '<button id="ok"></button><div hidden><button id="h"></button></div><div inert><button id="n"></button></div><div aria-hidden="true"><button id="a"></button></div>'
    expect(isObscured(document.getElementById("ok"))).toBe(false)
    for (const id of ["h", "n", "a"]) expect(isObscured(document.getElementById(id)), id).toBe(true)
  })

  it("is true under an open modal that does not contain it", () => {
    document.body.innerHTML =
      '<button id="out"></button><div role="dialog" aria-modal="true"><button id="in"></button></div>'
    expect(isObscured(document.getElementById("out"))).toBe(true)
    expect(isObscured(document.getElementById("in"))).toBe(false)
    document.body.innerHTML =
      '<button id="out"></button><div data-slot="modal-content" data-state="closed"></div><div role="dialog"></div>'
    expect(isObscured(document.getElementById("out"))).toBe(false)
  })
})
