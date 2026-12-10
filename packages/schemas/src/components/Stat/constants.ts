/** Constants of Stat that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Value formats of Stat (catalog.md C40, F2–F4). */
export const STAT_FORMATS = ["text", "number", "currency", "percent"] as const
export type StatFormat = (typeof STAT_FORMATS)[number]
