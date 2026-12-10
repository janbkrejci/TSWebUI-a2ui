/**
 * The official suite writes the dynamic values of its unversioned cases as `{path}` and
 * `{call, args, returnType}`, and the envelope keys `@catalogId` and `@metadata` of its 1.0 cases often
 * without the `@`. These helpers translate between that notation and the 1.0 one.
 */
type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const mapValues = (value: Obj, map: (item: unknown) => unknown): Obj =>
  Object.fromEntries(Object.entries(value).map(([key, item]) => [key, map(item)]))

/** Suite notation → 1.0: `{path}` → `{"@path"}`, `{call, args}` → `{"@call", args}`. */
export function toWire(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toWire)
  if (!isObject(value)) return value
  const keys = Object.keys(value)
  if (keys.length === 1 && typeof value.path === "string") return { "@path": value.path }
  if (
    typeof value.call === "string" &&
    keys.every((key) => ["call", "args", "returnType"].includes(key))
  ) {
    return { "@call": value.call, ...(isObject(value.args) ? { args: toWire(value.args) } : {}) }
  }
  return mapValues(value, toWire)
}

/** 1.0 template parts → suite notation (a call parsed from a template returns "any"). */
export function fromWire(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromWire)
  if (!isObject(value)) return value
  if (typeof value["@path"] === "string") return { path: value["@path"] }
  if (typeof value["@call"] === "string") {
    return { call: value["@call"], args: fromWire(value.args ?? {}), returnType: "any" }
  }
  return mapValues(value, fromWire)
}

/** The schema of a component in a catalog. */
export type SchemaOf = (catalogId: string, component: string) => unknown

/** `catalogId: string`, or `metadata` with nothing but `extensions`. */
function isEnvelopeShape(key: string, schema: unknown): boolean {
  if (!isObject(schema)) return false
  if (key === "catalogId") return schema.type === "string"
  const keys = isObject(schema.properties) ? Object.keys(schema.properties) : []
  return schema.type === "object" && keys.length === 1 && keys[0] === "extensions"
}

/** True when the component has a property `key` of its own, not the inlined envelope key. */
function declares(schema: unknown, key: string): boolean {
  if (!isObject(schema)) return false
  const { properties } = schema
  if (isObject(properties) && Object.hasOwn(properties, key)) {
    if (!Object.hasOwn(properties, "id") || !isEnvelopeShape(key, properties[key])) return true
  }
  return ["allOf", "oneOf", "anyOf"].some((word) => {
    const branches = schema[word]
    return Array.isArray(branches) && branches.some((branch) => declares(branch, key))
  })
}

/** One component with its unprefixed envelope keys as `@catalogId` and `@metadata`. */
function liftComponent(component: unknown, surfaceCatalogId: string, schemaOf: SchemaOf): unknown {
  if (!isObject(component) || typeof component.component !== "string") return component
  const name = component.component
  let out: Obj = component
  for (const key of ["catalogId", "metadata"]) {
    const own = out["@catalogId"] ?? surfaceCatalogId
    const { [key]: value, ...rest } = out
    if (value === undefined || `@${key}` in out) continue
    if (own !== "" && declares(schemaOf(String(own), name), key)) continue
    out = { ...rest, [`@${key}`]: value }
  }
  return out
}

/**
 * A message with the unprefixed envelope keys of its components lifted. `catalogOf` names the
 * catalog of a known surface.
 */
export function liftEnvelope(
  message: unknown,
  catalogOf: (surfaceId: unknown) => string | undefined,
  schemaOf: SchemaOf
): unknown {
  if (!isObject(message)) return message
  for (const kind of ["createSurface", "updateComponents"]) {
    const payload = message[kind]
    if (!isObject(payload) || !Array.isArray(payload.components)) continue
    const catalogId = kind === "createSurface" ? payload.catalogId : catalogOf(payload.surfaceId)
    const components = payload.components.map((component) =>
      liftComponent(component, typeof catalogId === "string" ? catalogId : "", schemaOf)
    )
    return { ...message, [kind]: { ...payload, components } }
  }
  return message
}
