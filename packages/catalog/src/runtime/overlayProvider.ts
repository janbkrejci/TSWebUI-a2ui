/**
 * Package entry for the overlay runtime. The catalog's `./*` export maps only `.ts` files, so
 * apps import `@tswebui/catalog/runtime/overlayProvider` instead of the `.tsx` module.
 */
export { OVERLAY_Z_INDEX, OverlayLayer, OverlayProvider } from "./overlay"
