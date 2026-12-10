/** Constants of Modal that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Max-width steps of the modal (catalog.md C16). */
export const MODAL_SIZES = ["sm", "md", "lg", "xl", "full"] as const

export type ModalSize = (typeof MODAL_SIZES)[number]
