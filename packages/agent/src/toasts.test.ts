import { describe, expect, it } from "vitest"
import { TOASTS_PATH, toast, toasterDef } from "./toasts"

describe("toasts", () => {
  it("binds the Toaster to /toasts", () => {
    expect(toasterDef()).toEqual({
      id: "toaster",
      component: "Toaster",
      items: { "@path": TOASTS_PATH },
      position: "bottom-right",
    })
    expect(toasterDef("t2").id).toBe("t2")
    expect(toasterDef("t3", "App")["@accessibility"]).toEqual({ label: "App" })
    expect(toasterDef()).not.toHaveProperty("@accessibility")
  })

  it("writes one toast with a fresh id, success by default", () => {
    const first = toast("s", "Saved")
    const second = toast("s", "Failed", "danger")
    const value = (m: typeof first) =>
      "updateDataModel" in m ? (m.updateDataModel.value as { id: string }[])[0] : undefined
    expect(first).toMatchObject({
      version: "1.0",
      updateDataModel: { surfaceId: "s", path: TOASTS_PATH },
    })
    expect(value(first)).toMatchObject({ tone: "success", text: "Saved" })
    expect(value(second)).toMatchObject({ tone: "danger", text: "Failed" })
    expect(value(first)?.id).not.toBe(value(second)?.id)
  })
})
