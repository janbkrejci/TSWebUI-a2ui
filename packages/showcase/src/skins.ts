/** The skins of the showcase: every file of `skins/` and the skins of the library. */
import type { Skin } from "@tswebui/schemas/skin/types"
import { hlinik } from "@tswebui/schemas/skins/hlinik"
import { tabule } from "@tswebui/schemas/skins/tabule"

export const skins: readonly Skin[] = [
  ...Object.values(import.meta.glob<Skin>("./skins/*.json", { eager: true, import: "default" })),
  tabule,
  hlinik,
]
