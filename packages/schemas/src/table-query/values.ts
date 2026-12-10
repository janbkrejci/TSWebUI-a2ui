/**
 * Tolerant cell value parsing, ported from TSWebUI `ts-table/columns.tsx` (origin/main).
 */

/** True for `null`, `undefined` and blank strings; `0`, `false` and `"0"` are not empty. */
export function isEmptyCellValue(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "")
}

/**
 * The value a cell sorts, filters and searches as: an array (several badges)
 * is its non-empty elements joined with `", "`; any other value unchanged.
 */
export function cellQueryValue(value: unknown): unknown {
  if (!Array.isArray(value)) return value
  return value
    .filter((x) => !isEmptyCellValue(x))
    .map((x) => String(x))
    .join(", ")
}

/**
 * Parses a number cell: finite numbers pass through; strings drop whitespace, and when both
 * `,` and `.` occur the right-most one is the decimal separator; a single `,` or `.` followed
 * by at most 2 digits is decimal, otherwise a group separator. Anything else gives null.
 */
export function parseNumberCellValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string") return null

  const compact = value.trim().replace(/\s/g, "")
  if (!compact) return null

  const lastComma = compact.lastIndexOf(",")
  const lastDot = compact.lastIndexOf(".")
  let normalized = compact

  if (lastComma !== -1 && lastDot !== -1) {
    normalized =
      lastComma > lastDot ? compact.replace(/\./g, "").replace(",", ".") : compact.replace(/,/g, "")
  } else if (lastComma !== -1) {
    const parts = compact.split(",")
    const fraction = parts[1]
    if (parts.length === 2 && fraction !== undefined && fraction.length <= 2) {
      normalized = `${parts[0]}.${fraction}`
    } else {
      normalized = compact.replace(/,/g, "")
    }
  } else if (lastDot !== -1) {
    const parts = compact.split(".")
    const fraction = parts[1]
    if (!(parts.length === 2 && fraction !== undefined && fraction.length <= 2)) {
      normalized = compact.replace(/\./g, "")
    }
  }

  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

const FALSE_WORDS = new Set(["false", "0", "no", "n", "off", "ne", ""])
const TRUE_WORDS = new Set(["true", "1", "yes", "y", "on", "ano"])

/**
 * Parses a boolean cell: `true/1/yes/y/on/ano` are true, `false/0/no/n/off/ne/""` false,
 * numbers are true when non-zero, anything else by truthiness.
 */
export function parseBooleanCellValue(value: unknown): boolean {
  if (typeof value === "boolean") return value
  if (typeof value === "number") return value !== 0
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase()
    if (FALSE_WORDS.has(normalized)) return false
    if (TRUE_WORDS.has(normalized)) return true
  }
  return !!value
}
