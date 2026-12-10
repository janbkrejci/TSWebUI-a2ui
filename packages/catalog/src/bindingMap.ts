/**
 * The binding map of the production components: the committed snapshot (`catalog:build` writes it,
 * `catalog:check` compares it with the schemas), so the client needs neither the schemas nor TypeBox.
 */
import { type BindingMap, defineBindingMap, type PropBinding } from "@tswebui/protocol/bindingMap"
import bindingMapJson from "../catalogs/tswebui/v1/binding-map.json" with { type: "json" }

export const catalogBindingMap: BindingMap = defineBindingMap(
  bindingMapJson as Readonly<Record<string, readonly PropBinding[]>>
)
