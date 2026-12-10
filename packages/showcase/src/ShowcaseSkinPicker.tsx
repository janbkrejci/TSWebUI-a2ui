/** `ShowcaseSkinPicker`: switches the skin of the showcase and of the live examples (KD4). */
import { useLanguage } from "@tswebui/catalog/runtime/locale"
import { setSkin, useSkin } from "@tswebui/catalog/runtime/skin"
import { defineComponent } from "@tswebui/renderer/react"
import { componentSchema } from "@tswebui/schemas/schema/common"
import { skinName } from "@tswebui/schemas/skin/name"
import type { ReactNode } from "react"
import { Type } from "typebox"
import { skins } from "./skins"

function ShowcaseSkinPicker(): ReactNode {
  const lang = useLanguage()
  const skin = useSkin()
  return (
    <select
      aria-label={lang === "cs" ? "Vzhled" : "Skin"}
      className="h-control rounded-md border bg-background px-2 text-sm"
      value={skin?.id ?? ""}
      onChange={(event) => setSkin(skins.find(({ id }) => id === event.target.value) ?? null)}
    >
      <option value="">{lang === "cs" ? "Výchozí" : "Default"}</option>
      {skins.map((item) => (
        <option key={item.id} value={item.id}>
          {skinName(item, lang)}
        </option>
      ))}
    </select>
  )
}

export const schema = componentSchema(
  Type.Object(
    { component: Type.Literal("ShowcaseSkinPicker") },
    { description: "Switches the skin of the page." }
  )
)

export default defineComponent({
  name: "ShowcaseSkinPicker",
  impl: ShowcaseSkinPicker,
})
