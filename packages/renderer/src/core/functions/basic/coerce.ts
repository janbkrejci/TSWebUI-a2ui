/** Value conversions shared by the basic catalog functions (architecture.md §1.6, §1.9). */
import type { JsonValue } from "@tswebui/protocol/types"
import { FunctionError } from "../registry"

/** String conversion of §1.6: null/undefined → "", objects and arrays as JSON. */
export function toText(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

/** Constraints for `optionalNumber`. */
export interface NumberConstraints {
  readonly integer?: boolean
  readonly min?: number
}

/** An optional numeric argument; undefined stays undefined, anything invalid throws FunctionError. */
export function optionalNumber(
  fnName: string,
  argName: string,
  value: JsonValue | undefined,
  constraints: NumberConstraints = {}
): number | undefined {
  if (value === undefined) return undefined
  const fail = (what: string): never => {
    throw new FunctionError({
      functionName: fnName,
      message: `${fnName}: ${argName} must be ${what}, got ${JSON.stringify(value)}`,
    })
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return fail("a finite number")
  if (constraints.integer === true && !Number.isInteger(value)) return fail("an integer")
  if (constraints.min !== undefined && value < constraints.min) {
    return fail(`at least ${constraints.min}`)
  }
  return value
}
