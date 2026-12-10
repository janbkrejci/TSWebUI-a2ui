/** Constants of Toaster that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Screen positions of the toast stack (catalog.md C42). */
export const TOAST_POSITIONS = ["top-right", "top-center", "bottom-right", "bottom-center"] as const
export type ToastPosition = (typeof TOAST_POSITIONS)[number]

/** Default lifetime of a toast in ms. */
export const DEFAULT_TOAST_DURATION = 4000
export const DEFAULT_TOAST_POSITION: ToastPosition = "bottom-right"
