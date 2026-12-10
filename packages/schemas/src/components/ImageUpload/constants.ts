/** Constants of ImageUpload that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Thumbnail edge sizes (catalog.md C32): sm 48 px, md 64 px, lg 96 px. */
export const THUMBNAIL_SIZES = ["sm", "md", "lg"] as const
export type ThumbnailSize = (typeof THUMBNAIL_SIZES)[number]
