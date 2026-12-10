/** The A2UI protocol version string (VD1): the `version` of every message. */
export const PROTOCOL_VERSION = "1.0" as const

/** Protocol versions accepted on input; a message with any other version is refused. */
export const PROTOCOL_VERSIONS_ACCEPTED = [PROTOCOL_VERSION] as const

/** A protocol version value accepted on input. */
export type ProtocolVersion = (typeof PROTOCOL_VERSIONS_ACCEPTED)[number]

/** Object key of renderer and agent capabilities (VD4). */
export const CAPABILITIES_KEY = "1.0"

/** catalogId of the vendored basic catalog (`schemas/a2ui/v1_0/catalogs/basic/catalog.json`). */
export const BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"

/**
 * Components of the basic catalog. The client needs the names at run time and must not bundle the
 * catalog document.
 */
export const BASIC_COMPONENT_NAMES: readonly string[] = [
  "Text",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "Slider",
  "DateTimeInput",
]

/** catalogId of the TSWebUI catalog (D22). */
export const TSWEBUI_CATALOG_ID =
  "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
