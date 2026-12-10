/**
 * The agent sets the skin (KD4) by writing it to the reserved data path `SKIN_POINTER` (`/$skin`) of
 * any surface, also in `createSurface.dataModel`; it needs no TopBar. `DEFAULT_SKIN` returns to the
 * default look. The latest write wins; deleting the surface keeps the skin.
 */
import { setSkin } from "@tswebui/catalog/runtime/skin"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import type { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import { DEFAULT_SKIN, SKIN_POINTER } from "@tswebui/schemas/skin/tokens"
import { useEffect } from "react"
import { watchReservedPointers } from "./reservedPointers"

/** Applies every `SKIN_POINTER` write of `store`'s surfaces; returns the dispose. */
export function watchServerSkin(store: SurfaceStore): () => void {
  return watchReservedPointers(store, {
    [SKIN_POINTER]: (value) => setSkin(value === DEFAULT_SKIN ? null : value),
  })
}

/** Applies the agent's `SKIN_POINTER` writes on `client`'s surfaces while mounted. */
export function useServerSkin(client: A2UIClient): void {
  useEffect(() => watchServerSkin(client.store), [client])
}
