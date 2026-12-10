import type { JsonValue } from "@tswebui/protocol/types"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_FORM_CONFIG, normalizeErrors } from "./display"
import { createFormStore } from "./formStore"
import type { FieldRegistration, FormConfig, FormFlagBinding } from "./types"

afterEach(() => {
  document.body.innerHTML = ""
})

function el(): HTMLInputElement {
  const input = document.createElement("input")
  document.body.append(input)
  return input
}

function field(id: string, patch: Partial<FieldRegistration> = {}): FieldRegistration {
  return {
    componentId: id,
    valuePath: `/f/${id}`,
    checks: [],
    elementRef: { current: el() },
    tab: undefined,
    visible: true,
    disabled: false,
    readOnly: false,
    excludeFromSubmit: false,
    error: undefined,
    ...patch,
  }
}

function config(patch: Partial<FormConfig> = {}, errors?: Record<string, string>): FormConfig {
  return { ...DEFAULT_FORM_CONFIG, componentId: "form", ...normalizeErrors(errors), ...patch }
}

describe("createFormStore", () => {
  it("registers and unregisters fields with their state", () => {
    const store = createFormStore()
    store.configure(config({}, { "/f/a": "Server" }))
    const off = store.register(field("a"))
    store.register(field("b"))
    expect(store.fields().map((f) => f.componentId)).toEqual(["a", "b"])
    store.markTouched("a")
    store.markEdited("a")
    expect(store.isStale("a")).toBe(true)
    off()
    expect(store.fields().map((f) => f.componentId)).toEqual(["b"])
    expect(store.isTouched("a")).toBe(false)
    const offAgain = store.register(field("a"))
    expect(store.isStale("a")).toBe(false)
    off()
    expect(store.fields().map((f) => f.componentId)).toEqual(["b", "a"])
    store.update(field("a", { checks: ["x"] }))
    offAgain()
    expect(store.fields().map((f) => f.componentId)).toEqual(["b"])
  })

  it("computes validity and orders invalid fields by tab then DOM order", () => {
    const store = createFormStore()
    const later = field("later", { checks: ["e"] })
    const earlier = field("earlier", { checks: ["e"] })
    document.body.prepend(earlier.elementRef.current as HTMLElement)
    store.register(later)
    store.register(earlier)
    store.register(field("tab1", { checks: ["e"], tab: 1 }))
    store.register(field("tab0", { checks: ["e"], tab: 0 }))
    store.register(field("hidden", { checks: ["e"], visible: false }))
    store.register(field("off", { checks: ["e"], disabled: true }))
    store.register(field("ro", { checks: ["e"], readOnly: true }))
    store.register(field("ok"))
    expect(store.invalidFields()).toEqual(["earlier", "later", "tab0", "tab1"])
    expect(store.isValid()).toBe(false)
    store.configure(config({ disabled: true }))
    expect(store.isValid()).toBe(true)
    store.configure(config({ readOnly: true }))
    expect(store.invalidFields()).toEqual([])
  })

  it("marks tabs with errors per validation mode", () => {
    const store = createFormStore()
    store.configure(config())
    store.register(field("a", { checks: ["e"], tab: 1 }))
    store.register(field("hidden", { checks: ["e"], tab: 3, visible: false, error: "S" }))
    store.register(field("off", { tab: 4, disabled: true, error: "S" }))
    store.register(field("server", { tab: 2, error: "S" }))
    expect([...store.tabsWithErrors()]).toEqual([2])
    store.markTouched("a")
    expect([...store.tabsWithErrors()].sort()).toEqual([1, 2])

    const submitMode = createFormStore()
    submitMode.configure(config({ validationMode: "submit" }))
    submitMode.register(field("a", { checks: ["e"], tab: 1 }))
    submitMode.markTouched("a")
    expect(submitMode.tabsWithErrors().size).toBe(0)
    submitMode.requestSubmit("submit")
    expect([...submitMode.tabsWithErrors()]).toEqual([1])
  })

  it("applies inherited disabled and readOnly", () => {
    const store = createFormStore()
    store.register(field("a"))
    expect(store.getFieldDisplay("a")?.disabled).toBe(false)
    store.configure(config({ disabled: true, readOnly: true }))
    expect(store.getFieldDisplay("a")).toMatchObject({ disabled: true, readOnly: true })
    expect(store.getFieldDisplay("missing")).toBeUndefined()
  })

  it("makes server errors stale on edit and restores them when errors change", () => {
    const store = createFormStore()
    store.configure(config({}, { "/f/a": "Taken" }))
    store.register(field("a"))
    store.register(field("b"))
    expect(store.getFieldDisplay("a")?.serverError).toBe("Taken")
    const before = store.getFieldStateVersion()
    store.markEdited("b")
    expect(store.getFieldStateVersion()).toBe(before)
    store.markEdited("a")
    expect(store.getFieldDisplay("a")?.serverError).toBeUndefined()
    store.configure(config({}, { "/f/a": "Still taken" }))
    expect(store.getFieldDisplay("a")?.serverError).toBe("Still taken")
    store.markEdited("a")
    expect(store.isStale("a")).toBe(true)
    store.update(field("a", { error: "Own" }))
    expect(store.getFieldDisplay("a")?.serverError).toBe("Own")
    store.markEdited("a")
    expect(store.isStale("a")).toBe(true)
    store.requestSubmit("reset")
    expect(store.isStale("a")).toBe(false)
  })

  it("gates submit on validity and pending uploads", () => {
    const store = createFormStore()
    const invalid = field("a", { checks: ["e"] })
    store.register(invalid)
    expect(store.requestSubmit("submit")).toEqual({ ok: false, reason: "invalid", invalid: ["a"] })
    expect(store.submitAttempted).toBe(true)
    store.update({ ...invalid, checks: [] })
    const release = store.beginUpload()
    expect(store.pendingUploads).toBe(1)
    expect(store.requestSubmit("submit")).toEqual({
      ok: false,
      reason: "uploadPending",
      pending: 1,
    })
    release()
    release()
    expect(store.pendingUploads).toBe(0)
    expect(store.requestSubmit("submit")).toEqual({ ok: true })
  })

  it("cancel and reset clear touched and submitAttempted; none changes nothing", () => {
    const store = createFormStore()
    store.register(field("a"))
    for (const role of ["cancel", "reset"] as const) {
      store.markTouched("a")
      store.requestSubmit("submit")
      expect(store.requestSubmit(role)).toEqual({ ok: true })
      expect(store.isTouched("a")).toBe(false)
      expect(store.submitAttempted).toBe(false)
    }
    store.markTouched("a")
    const version = store.getVersion()
    expect(store.requestSubmit("none")).toEqual({ ok: true })
    expect(store.getVersion()).toBe(version)
    expect(store.isTouched("a")).toBe(true)
  })

  it("focuses the first invalid field after activating its tab", () => {
    const activateTab = vi.fn()
    const store = createFormStore({ activateTab })
    expect(store.focusFirstInvalid()).toBeUndefined()
    const target = field("a", { checks: ["e"], tab: 2 })
    store.register(target)
    expect(store.focusFirstInvalid()).toBe("a")
    expect(activateTab).toHaveBeenCalledWith(2)
    expect(document.activeElement).toBe(target.elementRef.current)
  })

  it("focuses the first visible server error after activating its tab", () => {
    const activateTab = vi.fn()
    const store = createFormStore({ activateTab })
    store.configure(config({}, { "/f/b": "B" }))
    expect(store.focusFirstServerError()).toBeUndefined()
    store.register(field("hidden", { tab: 0, error: "H", visible: false }))
    const target = field("b", { tab: 2 })
    store.register(target)
    expect(store.focusFirstServerError()).toBe("b")
    expect(activateTab).toHaveBeenCalledWith(2)
    expect(document.activeElement).toBe(target.elementRef.current)
  })

  it("collects data without excludeFromSubmit paths", () => {
    const data = { f: { a: 1, secret: 2, items: [0, 1, 2] } }
    const store = createFormStore({ readData: (path) => (path === "/f" ? data.f : undefined) })
    store.register(field("a"))
    store.register(field("secret", { excludeFromSubmit: true }))
    store.register(field("item", { valuePath: "/f/items/1", excludeFromSubmit: true }))
    store.register(field("literal", { valuePath: undefined, excludeFromSubmit: true }))
    expect(store.collectData("/f")).toEqual({ a: 1, items: [0, 2] })
    expect(data.f.secret).toBe(2)
    expect(store.collectData("/none")).toBeUndefined()
    expect(createFormStore().collectData("/f")).toBeUndefined()
  })

  it("delivers commits to subscribers and makes the server error stale", () => {
    const store = createFormStore()
    store.configure(config({}, { "/f/a": "Taken" }))
    store.register(field("a"))
    const listener = vi.fn()
    const off = store.subscribeCommit(listener)
    const event = { componentId: "a", path: "/f/a", value: 5 }
    store.notifyCommit(event)
    expect(listener).toHaveBeenCalledWith(event)
    expect(store.isStale("a")).toBe(true)
    off()
    store.notifyCommit(event)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("keeps check updates off the field-state channel", () => {
    const store = createFormStore()
    const reg = field("a")
    store.register(reg)
    const version = store.getVersion()
    const fieldVersion = store.getFieldStateVersion()
    store.update({ ...reg, checks: [] })
    expect(store.getVersion()).toBe(version)
    store.update({ ...reg, checks: ["e"] })
    expect(store.getVersion()).toBe(version + 1)
    expect(store.getFieldStateVersion()).toBe(fieldVersion)
    store.markTouched("a")
    expect(store.getFieldStateVersion()).toBe(fieldVersion + 1)
  })

  it("reports unmatched error keys and the first server error tab", () => {
    const store = createFormStore()
    store.configure(config({}, { "/f/b": "B", "/f/zzz": "Z" }))
    store.register(field("a", { tab: 0 }))
    store.register(field("b", { tab: 3 }))
    store.register(field("c", { tab: 1, error: "C" }))
    expect(store.unmatchedErrorKeys()).toEqual(["/f/zzz"])
    expect(store.firstServerErrorTab()).toBe(1)
    store.markEdited("c")
    expect(store.firstServerErrorTab()).toBe(3)
  })
})

describe("dirty and touched outputs (§5.10)", () => {
  /** A binding over a variable, like the data model: the server may set `value` directly. */
  function flag() {
    const state: { value: unknown } = { value: false }
    const write = vi.fn((value: boolean) => {
      state.value = value
    })
    const binding: FormFlagBinding = { read: () => state.value as boolean | undefined, write }
    return { state, write, binding }
  }

  it("writes dirty true once per false→true cycle and re-arms after a server false", () => {
    const dirty = flag()
    const store = createFormStore({ dirty: dirty.binding })
    store.configure(config())
    store.register(field("a"))
    store.register(field("b"))
    store.markEdited("a")
    expect(dirty.write).toHaveBeenCalledTimes(1)
    expect(dirty.write).toHaveBeenLastCalledWith(true)
    store.markEdited("a")
    store.markEdited("a")
    store.markEdited("b")
    expect(dirty.write).toHaveBeenCalledTimes(1)
    expect(store.isDirty()).toBe(true)
    dirty.state.value = false
    expect(store.isDirty()).toBe(false)
    store.markEdited("b")
    expect(dirty.write).toHaveBeenCalledTimes(2)
    expect(store.isDirty()).toBe(true)
  })

  it("ignores edits of unregistered fields and writes without a server error", () => {
    const dirty = flag()
    const store = createFormStore({ dirty: dirty.binding })
    store.configure(config())
    store.markEdited("ghost")
    expect(dirty.write).not.toHaveBeenCalled()
    store.register(field("a"))
    store.markEdited("a")
    expect(dirty.write).toHaveBeenCalledTimes(1)
  })

  it("does not bump the field-state version on an edit (no re-render per keystroke)", () => {
    const store = createFormStore({ dirty: flag().binding })
    store.configure(config())
    store.register(field("a"))
    const before = store.getFieldStateVersion()
    const beforeAll = store.getVersion()
    store.markEdited("a")
    store.markEdited("a")
    expect(store.getFieldStateVersion()).toBe(before)
    expect(store.getVersion()).toBe(beforeAll)
  })

  it("notifies subscribe once when the local dirty flag first turns true (no binding)", () => {
    const store = createFormStore()
    store.configure(config())
    store.register(field("a"))
    const listener = vi.fn()
    store.subscribe(listener)
    const fieldBefore = store.getFieldStateVersion()
    store.markEdited("a")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.isDirty()).toBe(true)
    store.markEdited("a")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getFieldStateVersion()).toBe(fieldBefore)
  })

  it("keeps local flags without bindings", () => {
    const store = createFormStore()
    store.configure(config())
    store.register(field("a"))
    expect(store.isDirty()).toBe(false)
    expect(store.isAnyTouched()).toBe(false)
    store.markEdited("a")
    store.markTouched("a")
    expect(store.isDirty()).toBe(true)
    expect(store.isAnyTouched()).toBe(true)
  })

  it("writes touched true on the first blur and again after a server false", () => {
    const touched = flag()
    const store = createFormStore({ touched: touched.binding })
    store.configure(config())
    store.register(field("a"))
    store.register(field("b"))
    store.markTouched("a")
    expect(touched.write).toHaveBeenCalledTimes(1)
    store.markTouched("b")
    store.markTouched("a")
    expect(touched.write).toHaveBeenCalledTimes(1)
    expect(store.isTouched("a")).toBe(true)
    expect(store.isTouched("b")).toBe(true)
    touched.state.value = false
    store.markTouched("a")
    expect(touched.write).toHaveBeenCalledTimes(2)
    expect(store.isAnyTouched()).toBe(true)
    store.markTouched("ghost")
    expect(touched.write).toHaveBeenCalledTimes(2)
  })

  it("cancel and reset never write the outputs", () => {
    const dirty = flag()
    const touched = flag()
    const store = createFormStore({ dirty: dirty.binding, touched: touched.binding })
    store.configure(config())
    store.register(field("a"))
    store.markEdited("a")
    store.markTouched("a")
    store.requestSubmit("cancel")
    store.requestSubmit("reset")
    expect(dirty.write).toHaveBeenCalledTimes(1)
    expect(touched.write).toHaveBeenCalledTimes(1)
    expect(dirty.state.value).toBe(true)
    expect(touched.state.value).toBe(true)
    expect(store.isTouched("a")).toBe(false)
  })
})

describe("moveErrors", () => {
  function bound(initial: JsonValue) {
    let value = initial
    const binding = {
      read: () => value,
      write: (next: JsonValue) => {
        value = next
      },
    }
    return { binding, value: () => value }
  }
  const up = (pointer: string): string | undefined =>
    pointer === "/r/0" ? undefined : pointer.replace(/\d+$/, (n) => String(Number(n) - 1))

  it("renames and drops keys in the data model; calls before a render compose", () => {
    const errors = { "/r/0": "A", "/r/1": "B", "/r/2": "C" }
    const { binding, value } = bound(errors)
    const store = createFormStore({ errors: binding })
    store.configure(config({}, errors))
    store.moveErrors(up)
    expect(value()).toEqual({ "/r/0": "B", "/r/1": "C" })
    store.moveErrors(up)
    expect(value()).toEqual({ "/r/0": "C" })
    expect(store.config.errors).toEqual({ "/r/0": "C" })
  })

  it("keeps an edited-away error hidden and counts only the server's changes", () => {
    const errors = { "/r/1": "B", "/r/2": "C" }
    const { binding } = bound(errors)
    const store = createFormStore({ errors: binding })
    store.configure(config({}, errors))
    const revision = store.errorsRevision
    store.register(field("b", { valuePath: "/r/1" }))
    store.markEdited("b")
    store.moveErrors(up)
    store.update(field("b", { valuePath: "/r/0" }))
    store.configure(config({}, { "/r/0": "B", "/r/1": "C" }))
    expect(store.getFieldDisplay("b")?.serverError).toBeUndefined()
    expect(store.errorsRevision).toBe(revision)
    store.configure(config({}, errors))
    expect(store.errorsRevision).toBe(revision + 1)
  })

  it("does nothing without a bound map", () => {
    const store = createFormStore()
    store.configure(config({}, { "/r/1": "B" }))
    store.moveErrors(up)
    expect(store.config.errors).toEqual({ "/r/1": "B" })
  })
})
