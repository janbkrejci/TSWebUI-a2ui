/** The basic catalog functions (architecture.md §1.9). */
import { type A2uiFunction, FunctionRegistry } from "../registry"
import { FORMAT_FUNCTIONS } from "./format"
import { formatString } from "./formatString"
import { and, not, or } from "./logic"
import { openUrl } from "./openUrl"
import { email, length, numeric, regex, required } from "./validation"

/** The 14 basic catalog functions (architecture §1.9). */
export const BASIC_FUNCTIONS: readonly A2uiFunction[] = [
  required,
  regex,
  length,
  numeric,
  email,
  and,
  or,
  not,
  openUrl,
  formatString,
  ...FORMAT_FUNCTIONS,
]

/** A fresh registry with BASIC_FUNCTIONS (one per surface/session; it tracks unknown-name reports). */
export function createBasicFunctionRegistry(): FunctionRegistry {
  return new FunctionRegistry(BASIC_FUNCTIONS)
}
