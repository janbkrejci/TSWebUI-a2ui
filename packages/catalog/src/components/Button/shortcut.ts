/**
 * Keyboard shortcuts of Button (catalog.md C18 `shortcut`): parsing `mod+k`-style
 * specs, matching keydown events, the ARIA and display forms, and the open-modal guard.
 */

/** A parsed shortcut. `mod` is Ctrl, or Cmd on macOS. */
export interface Chord {
  readonly key: string
  readonly mod: boolean
  readonly ctrl: boolean
  readonly meta: boolean
  readonly shift: boolean
  readonly alt: boolean
}

const MODIFIERS = ["mod", "ctrl", "meta", "shift", "alt"] as const
type Modifier = (typeof MODIFIERS)[number]

/** Parses `mod+k`, `ctrl+shift+K`, `mod++`; null when `spec` is not a valid shortcut. */
export function parseShortcut(spec: unknown): Chord | null {
  if (typeof spec !== "string") return null
  const text = spec.trim().toLowerCase()
  if (text === "") return null
  let key: string
  let head: string
  if (text.endsWith("++")) {
    key = "+"
    head = text.slice(0, -2)
  } else if (text === "+") {
    key = "+"
    head = ""
  } else {
    const at = text.lastIndexOf("+")
    key = text.slice(at + 1).trim()
    head = at < 0 ? "" : text.slice(0, at)
  }
  if (key === "") return null
  const flags: Record<Modifier, boolean> = {
    mod: false,
    ctrl: false,
    meta: false,
    shift: false,
    alt: false,
  }
  if (head !== "") {
    for (const raw of head.split("+")) {
      const name = raw.trim()
      if (!(MODIFIERS as readonly string[]).includes(name)) return null
      flags[name as Modifier] = true
    }
  }
  return { key, ...flags }
}

/** The keydown fields a match reads. */
export interface ShortcutEvent {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly repeat?: boolean
}

/** True when `event` is `chord` (held-down repeats never match). */
export function matchesShortcut(chord: Chord, event: ShortcutEvent): boolean {
  if (event.repeat === true) return false
  if (typeof event.key !== "string" || event.key.toLowerCase() !== chord.key) return false
  if (chord.mod) {
    if (!(event.ctrlKey || event.metaKey)) return false
  } else if (event.ctrlKey !== chord.ctrl || event.metaKey !== chord.meta) {
    return false
  }
  return event.shiftKey === chord.shift && event.altKey === chord.alt
}

/** True when the chord holds Ctrl, Cmd or Alt (it may then fire while typing in a field). */
export function hasCommandModifier(chord: Chord): boolean {
  return chord.mod || chord.ctrl || chord.meta || chord.alt
}

interface PlatformNavigator {
  readonly platform?: string
  readonly userAgentData?: { readonly platform?: string }
}

/** True on Apple platforms, where `mod` is Cmd. */
export function isMacPlatform(nav: PlatformNavigator | undefined = globalThis.navigator): boolean {
  if (nav === undefined) return false
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform ?? nav.platform ?? "")
}

const displayKey = (key: string): string => (key.length === 1 ? key.toUpperCase() : key)

const ariaKey = (key: string): string => {
  if (key.length === 1) return key === "+" ? "Plus" : key.toUpperCase()
  return key.charAt(0).toUpperCase() + key.slice(1)
}

/** The `aria-keyshortcuts` value, e.g. `Control+K` (`Meta+K` on macOS for `mod`). */
export function ariaKeyShortcuts(chord: Chord, mac: boolean): string {
  const parts: string[] = []
  if (chord.ctrl || (chord.mod && !mac)) parts.push("Control")
  if (chord.meta || (chord.mod && mac)) parts.push("Meta")
  if (chord.alt) parts.push("Alt")
  if (chord.shift) parts.push("Shift")
  parts.push(ariaKey(chord.key))
  return parts.join("+")
}

/** The shortcut as shown to people: `Ctrl+Shift+K`, or `⌘⇧K` on macOS. */
export function shortcutLabel(chord: Chord, mac: boolean): string {
  const key = displayKey(chord.key)
  if (mac) {
    return `${chord.ctrl ? "⌃" : ""}${chord.alt ? "⌥" : ""}${chord.shift ? "⇧" : ""}${chord.meta || chord.mod ? "⌘" : ""}${key}`
  }
  const parts: string[] = []
  if (chord.ctrl || chord.mod) parts.push("Ctrl")
  if (chord.meta) parts.push("Meta")
  if (chord.alt) parts.push("Alt")
  if (chord.shift) parts.push("Shift")
  parts.push(key)
  return parts.join("+")
}

/** True when the keydown target is a text input, so a plain-key shortcut must not fire. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'
    ) !== null
  )
}

/** Open modal overlays: Modal, modal Window, ui Dialog and AlertDialog (confirmations). */
const OPEN_MODAL_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[data-slot="modal-content"][data-state="open"]',
  '[data-slot="dialog-content"][data-state="open"]',
  '[data-slot="alert-dialog-content"][data-state="open"]',
  '[role="alertdialog"]',
].join(", ")

/**
 * True when `el` must not react to a shortcut: it is detached, hidden, inert or aria-hidden, or an
 * open modal overlay does not contain it. The DOM is read because the overlay runtime's Escape
 * stack cannot be queried from a Button; Radix modals also aria-hide everything outside them.
 */
export function isObscured(el: Element | null): boolean {
  if (el === null || !el.isConnected) return true
  if (el.closest('[hidden], [inert], [aria-hidden="true"]') !== null) return true
  for (const modal of el.ownerDocument.querySelectorAll(OPEN_MODAL_SELECTOR)) {
    if (!modal.contains(el)) return true
  }
  return false
}
