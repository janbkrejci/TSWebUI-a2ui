/** Renderer config of the showcase: the whole catalog plus the components of the showcase. */
import { discoverComponents } from "@tswebui/catalog/discover"
import { createAppRendererConfig } from "@tswebui/react"
import { createRegistry } from "@tswebui/renderer/react"
import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { discoverSchemas } from "@tswebui/schemas/discover"
import ShowcaseExample, { schema as exampleSchema } from "./ShowcaseExample"
import ShowcaseInspector, { schema as inspectorSchema } from "./ShowcaseInspector"
import ShowcaseSkinPicker, { schema as skinPickerSchema } from "./ShowcaseSkinPicker"

const components = [...discoverComponents(), ShowcaseExample, ShowcaseInspector, ShowcaseSkinPicker]

export const schemas = [
  ...discoverSchemas(),
  { name: ShowcaseExample.name, schema: exampleSchema },
  { name: ShowcaseInspector.name, schema: inspectorSchema },
  { name: ShowcaseSkinPicker.name, schema: skinPickerSchema },
]

export const config = createAppRendererConfig({
  registry: createRegistry(components),
  bindingMap: buildBindingMap(schemas),
})
