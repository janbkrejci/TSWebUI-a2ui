/**
 * Toasts shared by the scenarios: a Toaster (C42) bound to `/toasts` and a message that shows one
 * toast. The toast is written as the whole `/toasts` array: the server does not track which toasts
 * the client already dismissed, and the fresh id starts a new timer (as in `errors`).
 */
import type { ComponentDef, UpdateDataModelMessage } from "@tswebui/protocol/types"
import { msg } from "./msg"

export const TOASTS_PATH = "/toasts"
export const TOASTER_ID = "toaster"

export type ToastTone = "info" | "success" | "warning" | "danger"

/**
 * The Toaster component bound to `/toasts`. `label` names its region; give one when a page shows
 * more than one Toaster (the shell and a hosted scenario), so the regions stay distinguishable.
 */
export function toasterDef(id: string = TOASTER_ID, label?: string): ComponentDef {
  return {
    id,
    component: "Toaster",
    items: { "@path": TOASTS_PATH },
    position: "bottom-right",
    ...(label === undefined ? {} : { "@accessibility": { label } }),
  }
}

let nextToast = 0

/** Shows one toast on `surfaceId`. */
export function toast(
  surfaceId: string,
  text: string,
  tone: ToastTone = "success"
): UpdateDataModelMessage {
  return msg.data(surfaceId, TOASTS_PATH, [{ id: `toast-${nextToast++}`, tone, text }])
}
