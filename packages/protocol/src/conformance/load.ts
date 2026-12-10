/// <reference types="node" />
/**
 * Loader for the vendored official A2UI conformance suite (`conformance/core/*.yaml`).
 *
 * It selects the cases a 1.0 client runs (the rules are in `conformance/SOURCE.md`), maps catalog
 * paths to the vendored v1_0 files, excludes whole files named in `conformance/skip/files.json` and
 * merges the per-action skip lists in `conformance/skip/<action>.json`. Every selected case is read
 * as 1.0. Node-only (uses `node:fs`); do not re-export it from `src/index.ts`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { PROTOCOL_VERSION } from "../constants"

export const MAPPED_ACTIONS = [
  "validate",
  "process_messages",
  "data_model",
  "resolve_path",
  "parse_expression_template",
  "evaluate_function",
  "dispatch_action",
  "get_renderer_data_model",
  "get_renderer_capabilities",
  "validate_common_type",
  "accessibility_check",
  "handle_rpc",
  "select_catalog",
] as const

export type ConformanceAction = (typeof MAPPED_ACTIONS)[number]

export type JsonObject = { readonly [key: string]: unknown }

/**
 * Actions without any wire shape (plain JSON Pointers and data): their cases are version-neutral,
 * so the version they declare is ignored.
 */
const VERSION_NEUTRAL_ACTIONS: readonly ConformanceAction[] = ["resolve_path", "data_model"]

export interface ConformanceCase {
  /** Basename of the YAML file, e.g. `validator_v1_0.yaml`. */
  readonly file: string
  readonly name: string
  /** `${file}#${name}`; the skip-list key. */
  readonly id: string
  readonly action: ConformanceAction
  readonly description: string | null
  /**
   * Every top-level key except `name`, `description`, `features`, `action` and the expectation
   * keys.
   */
  readonly input: JsonObject
  /** Top-level expectation keys only; step-level expectations stay inside `input.steps`. */
  readonly expected: JsonObject
  /** Absolute paths of the vendored catalog files, in the order the case lists them. */
  readonly catalogFiles: readonly string[]
  /** Reason from `conformance/skip/<action>.json`, or null when the case runs. */
  readonly skipReason: string | null
}

export interface ExcludedCase {
  readonly file: string
  readonly name: string
  readonly id: string
  readonly action: string
  /** Every selection rule that fired; never empty. */
  readonly reasons: readonly string[]
}

export interface ConformanceSuite {
  /** Sorted `*.yaml` basenames. */
  readonly files: readonly string[]
  readonly selected: readonly ConformanceCase[]
  readonly excluded: readonly ExcludedCase[]
}

export interface LoadOptions {
  readonly coreDir?: string
  readonly skipDir?: string
  /** Directory of the vendored specification (`schemas/a2ui/v1_0/`). */
  readonly schemasDir?: string
}

export class ConformanceLoadError extends Error {
  override readonly name = "ConformanceLoadError"
}

export type CatalogResolution = { readonly file: string } | { readonly excludedReason: string }

export const EXPECT_KEYS = [
  "expect",
  "expectError",
  "expect_error",
  "expectDispatched",
  "expectSelected",
  "expectFile",
] as const

/** The whole files that do not run, with their reasons (`skip/files.json`). */
export const SKIPPED_FILES_LIST = "files.json"

export const REASON_ACTION = "akce mimo rozsah klienta"
export const REASON_V08_MESSAGE = "zpráva v0.8"
export const reasonProtocolVersion = (version: string): string =>
  `protocolVersion ${version} není ${PROTOCOL_VERSION}`
export const reasonMessageVersion = (version: string): string => `zpráva s version ${version}`
export const reasonUnvendoredCatalog = (path: string): string => `katalog není vendorovaný: ${path}`

const MESSAGE_KEYS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"]
const V08_MESSAGE_KEYS = ["beginRendering", "surfaceUpdate", "dataModelUpdate"]
const ERROR_CONTEXT_KEYS = ["expectError", "expect_error"]
// `features` (upstream since 36725ee) tags a case with the spec features it covers, such as
// `[F-CORE-26]`; like `description` it is metadata, never runner input.
const CASE_META_KEYS: readonly string[] = ["name", "description", "features", "action"]
const EXPECT_KEY_SET: readonly string[] = EXPECT_KEYS

const DEFAULT_CORE_DIR = fileURLToPath(new URL("../../conformance/core/", import.meta.url))
const DEFAULT_SKIP_DIR = fileURLToPath(new URL("../../conformance/skip/", import.meta.url))
const DEFAULT_SCHEMAS_DIR = fileURLToPath(new URL("../../schemas/a2ui/v1_0/", import.meta.url))

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isMappedAction = (value: string): value is ConformanceAction =>
  (MAPPED_ACTIONS as readonly string[]).includes(value)

/** Maps a catalog path used in the conformance YAML to a vendored file (architecture.md §10.3). */
export function resolveCatalogPath(
  path: string,
  schemasDir: string = DEFAULT_SCHEMAS_DIR
): CatalogResolution {
  switch (path) {
    case "catalogs/basic/v1/catalog.json":
    case "specification/v1_0/catalogs/basic/catalog.json":
      return { file: join(schemasDir, "catalogs", "basic", "catalog.json") }
    case "specification/v1_0/common_types.json":
      return { file: join(schemasDir, "json", "common_types.json") }
    default:
      return { excludedReason: reasonUnvendoredCatalog(path) }
  }
}

/** Actions whose `args.version` is the protocol version the metadata is requested in. */
const VERSIONED_REQUESTS = ["get_renderer_capabilities", "get_renderer_data_model"]

/** Every protocol version a case declares (rule R2). */
export function declaredProtocolVersions(raw: JsonObject): unknown[] {
  const found: unknown[] = []
  if ("protocolVersion" in raw) found.push(raw.protocolVersion)
  const catalog = raw.catalog
  if (isRecord(catalog) && "protocolVersion" in catalog) found.push(catalog.protocolVersion)
  const catalogs = raw.catalogs
  if (Array.isArray(catalogs)) {
    for (const entry of catalogs) {
      if (isRecord(entry) && "protocolVersion" in entry) found.push(entry.protocolVersion)
    }
  }
  const args = raw.args
  if (VERSIONED_REQUESTS.includes(String(raw.action)) && isRecord(args) && "version" in args) {
    found.push(args.version)
  }
  return found
}

/** Every catalog path a case references (rule R7), in listing order. */
export function catalogPathsOf(raw: JsonObject, where: string): string[] {
  const values: unknown[] = []
  if ("catalogPath" in raw) values.push(raw.catalogPath)
  for (const key of ["catalogPaths", "peerCatalogPaths"]) {
    const list = raw[key]
    if (list === undefined) continue
    if (!Array.isArray(list)) throw new ConformanceLoadError(`${where}: ${key} není pole`)
    values.push(...list)
  }
  const catalog = raw.catalog
  if (isRecord(catalog) && "catalogPath" in catalog) values.push(catalog.catalogPath)
  return values.map((value) => {
    if (typeof value !== "string") {
      throw new ConformanceLoadError(`${where}: cesta katalogu není řetězec`)
    }
    return value
  })
}

const walk = (node: unknown, visit: (object: JsonObject, inErrorContext: boolean) => void) => {
  const go = (value: unknown, inError: boolean) => {
    if (Array.isArray(value)) {
      for (const item of value) go(item, inError)
    } else if (isRecord(value)) {
      const nowInError = inError || ERROR_CONTEXT_KEYS.some((key) => key in value)
      visit(value, nowInError)
      for (const child of Object.values(value)) go(child, nowInError)
    }
  }
  go(node, false)
}

const selectionReasons = (raw: JsonObject, schemasDir: string, where: string): string[] => {
  const reasons = new Set<string>()
  const action = raw.action as string

  if (!isMappedAction(action)) reasons.add(REASON_ACTION)

  if (!isMappedAction(action) || !VERSION_NEUTRAL_ACTIONS.includes(action)) {
    for (const version of declaredProtocolVersions(raw)) {
      if (String(version) !== PROTOCOL_VERSION) reasons.add(reasonProtocolVersion(String(version)))
    }
  }

  walk(raw, (object, inErrorContext) => {
    // A message in another version under an expected error is a negative test: it proves the refusal.
    if (inErrorContext) return
    if (MESSAGE_KEYS.some((key) => key in object)) {
      if ("version" in object && object.version !== PROTOCOL_VERSION) {
        reasons.add(reasonMessageVersion(String(object.version)))
      }
    }
    if (V08_MESSAGE_KEYS.some((key) => key in object)) reasons.add(REASON_V08_MESSAGE)
  })

  for (const path of catalogPathsOf(raw, where)) {
    const resolved = resolveCatalogPath(path, schemasDir)
    if ("excludedReason" in resolved) reasons.add(resolved.excludedReason)
  }

  return [...reasons]
}

/** The `{key: reason}` object of one skip file. */
const readReasons = (skipDir: string, file: string): Map<string, string> => {
  let content: unknown
  try {
    content = JSON.parse(readFileSync(join(skipDir, file), "utf8"))
  } catch (error) {
    throw new ConformanceLoadError(`skip/${file}: neplatný JSON (${String(error)})`)
  }
  if (!isRecord(content)) throw new ConformanceLoadError(`skip/${file}: obsah není JSON objekt`)
  const entries = new Map<string, string>()
  for (const [key, reason] of Object.entries(content)) {
    if (typeof reason !== "string" || reason.trim() === "") {
      throw new ConformanceLoadError(`skip/${file}: důvod u klíče ${key} není neprázdný řetězec`)
    }
    entries.set(key, reason)
  }
  return entries
}

const readSkipList = (skipDir: string): Map<ConformanceAction, Map<string, string>> => {
  const result = new Map<ConformanceAction, Map<string, string>>()
  if (!existsSync(skipDir)) return result
  const files = readdirSync(skipDir)
    .filter((entry) => entry.endsWith(".json") && entry !== SKIPPED_FILES_LIST)
    .sort()
  for (const file of files) {
    const action = file.slice(0, -".json".length)
    if (!isMappedAction(action)) throw new ConformanceLoadError(`skip/${file}: neznámá akce`)
    result.set(action, readReasons(skipDir, file))
  }
  return result
}

/** Loads every vendored YAML file and splits the cases into selected and excluded ones. */
export function loadConformance(options: LoadOptions = {}): ConformanceSuite {
  const coreDir = options.coreDir ?? DEFAULT_CORE_DIR
  const skipDir = options.skipDir ?? DEFAULT_SKIP_DIR
  const schemasDir = options.schemasDir ?? DEFAULT_SCHEMAS_DIR

  // Validate the skip list format before the (expensive) YAML parse, so a malformed list fails fast.
  const skip = readSkipList(skipDir)
  const skippedFiles = existsSync(join(skipDir, SKIPPED_FILES_LIST))
    ? readReasons(skipDir, SKIPPED_FILES_LIST)
    : new Map<string, string>()

  const files = readdirSync(coreDir)
    .filter((entry) => entry.endsWith(".yaml"))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  for (const file of skippedFiles.keys()) {
    if (!files.includes(file)) {
      throw new ConformanceLoadError(`skip/${SKIPPED_FILES_LIST}: soubor ${file} neexistuje`)
    }
  }

  const selected: Omit<ConformanceCase, "skipReason">[] = []
  const excluded: ExcludedCase[] = []

  for (const file of files) {
    const document: unknown = parse(readFileSync(join(coreDir, file), "utf8"))
    if (!Array.isArray(document)) {
      throw new ConformanceLoadError(`${file}: dokument není sekvence případů`)
    }
    document.forEach((raw: unknown, index) => {
      const where = `${file}[${index}]`
      if (!isRecord(raw) || typeof raw.name !== "string" || typeof raw.action !== "string") {
        throw new ConformanceLoadError(`${where}: případ musí mít řetězce name a action`)
      }
      const name = raw.name
      const action = raw.action
      const id = `${file}#${name}`
      const fileReason = skippedFiles.get(file)
      const reasons =
        fileReason === undefined ? selectionReasons(raw, schemasDir, where) : [fileReason]
      if (reasons.length > 0 || !isMappedAction(action)) {
        excluded.push({ file, name, id, action, reasons })
        return
      }
      const input: Record<string, unknown> = {}
      const expected: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(raw)) {
        if (CASE_META_KEYS.includes(key)) continue
        if (EXPECT_KEY_SET.includes(key)) expected[key] = value
        else input[key] = value
      }
      const catalogFiles = catalogPathsOf(raw, where).map((path) => {
        const resolved = resolveCatalogPath(path, schemasDir)
        if (!("file" in resolved)) throw new ConformanceLoadError(`${where}: ${path}`)
        return resolved.file
      })
      selected.push({
        file,
        name,
        id,
        action,
        description: typeof raw.description === "string" ? raw.description : null,
        input,
        expected,
        catalogFiles,
      })
    })
  }

  const ids = new Set<string>()
  for (const id of [...selected, ...excluded].map((c) => c.id)) {
    if (ids.has(id)) throw new ConformanceLoadError(`duplicitní případ ${id}`)
    ids.add(id)
  }

  const stale: string[] = []
  for (const [action, entries] of skip) {
    for (const key of entries.keys()) {
      if (!selected.some((c) => c.id === key && c.action === action)) {
        stale.push(
          `skip/${action}.json: klíč ${key} neodpovídá žádnému vybranému případu akce ${action}`
        )
      }
    }
  }
  if (stale.length > 0) throw new ConformanceLoadError(stale.join("\n"))

  return {
    files,
    selected: selected.map((c) => ({ ...c, skipReason: skip.get(c.action)?.get(c.id) ?? null })),
    excluded,
  }
}

let defaultSuite: ConformanceSuite | undefined

/**
 * Selected cases of one action, including skipped ones (`skipReason !== null`), so runners can use
 * `it.skipIf(c.skipReason !== null)` and the skip shows in the log.
 */
export function casesFor(
  action: ConformanceAction,
  options?: LoadOptions
): readonly ConformanceCase[] {
  let suite: ConformanceSuite
  if (options === undefined) {
    defaultSuite ??= loadConformance()
    suite = defaultSuite
  } else {
    suite = loadConformance(options)
  }
  return suite.selected.filter((c) => c.action === action)
}
