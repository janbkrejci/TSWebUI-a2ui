import { afterEach, describe, expect, it } from "vitest"
import { appStorage, createAppStorage, SIDEBAR_STORAGE_KEY } from "../../runtime/storage"
import { readSidebarPreference, writeSidebarPreference } from "./sidebarPreference"

afterEach(() => {
  localStorage.removeItem(SIDEBAR_STORAGE_KEY)
})

describe("sidebar preference (D15)", () => {
  it("round-trips through the one sidebar key in the exact format", () => {
    writeSidebarPreference({ open: true, collapsed: false })
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('{"open":true,"collapsed":false}')
    expect(readSidebarPreference()).toEqual({ open: true, collapsed: false })
    writeSidebarPreference({ open: false, collapsed: true }, appStorage)
    expect(readSidebarPreference(appStorage)).toEqual({ open: false, collapsed: true })
  })

  it("returns {} for a missing, invalid or non-object value", () => {
    expect(readSidebarPreference()).toEqual({})
    for (const raw of ["{", "null", "[1]", "true", '"x"']) {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, raw)
      expect(readSidebarPreference(), raw).toEqual({})
    }
  })

  it("keeps only boolean fields", () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, '{"open":"yes","collapsed":true,"x":1}')
    expect(readSidebarPreference()).toEqual({ collapsed: true })
    localStorage.setItem(SIDEBAR_STORAGE_KEY, '{"open":false,"collapsed":0}')
    expect(readSidebarPreference()).toEqual({ open: false })
  })

  it("never throws when the backend throws", () => {
    const fail = (): never => {
      throw new Error("denied")
    }
    const broken = createAppStorage({ getItem: fail, setItem: fail, removeItem: fail })
    expect(readSidebarPreference(broken)).toEqual({})
    expect(() => writeSidebarPreference({ open: true, collapsed: true }, broken)).not.toThrow()
    const missing = createAppStorage(null)
    expect(readSidebarPreference(missing)).toEqual({})
    expect(() => writeSidebarPreference({ open: true, collapsed: true }, missing)).not.toThrow()
  })
})
