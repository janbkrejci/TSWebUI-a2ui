/** Constants of Window that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Window states (catalog.md C46). `state` is a DynamicString, so the values live in its description; an enum would also reject a {"path"} binding. */
export const WINDOW_STATES = ["normal", "minimized", "maximized"] as const

export type WindowState = (typeof WINDOW_STATES)[number]
