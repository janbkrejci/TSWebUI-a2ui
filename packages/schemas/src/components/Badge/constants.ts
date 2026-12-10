/** Constants of Badge that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const BADGE_VARIANTS = ["solid", "soft", "outline"] as const
export type BadgeVariant = (typeof BADGE_VARIANTS)[number]
