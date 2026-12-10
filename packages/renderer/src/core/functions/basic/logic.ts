/** Logic functions of the basic catalog (architecture.md §1.9); and/or short-circuit. */
import { isDataBinding, isFunctionCall, type JsonValue } from "@tswebui/protocol/types"
import { toBoolean } from "../../dialect"
import { type A2uiFunction, type ExecuteContext, FunctionError } from "../registry"

/** The raw operand list of and/or; a binding or call yielding the list is resolved first. */
function operands(
  name: string,
  raw: JsonValue | undefined,
  ctx: ExecuteContext
): readonly (JsonValue | undefined)[] {
  const list = isDataBinding(raw) || isFunctionCall(raw) ? ctx.resolve(raw) : raw
  if (!Array.isArray(list)) {
    throw new FunctionError({ functionName: name, message: `${name}: values must be an array` })
  }
  if (list.length < 2) {
    throw new FunctionError({
      functionName: name,
      message: `${name}: needs at least 2 values, got ${list.length}`,
    })
  }
  return list
}

/** True when every value coerces to true; stops at the first that does not. */
export const and: A2uiFunction = {
  name: "and",
  returnType: "boolean",
  lazyArgs: ["values"],
  execute(args, ctx) {
    for (const item of operands("and", args.values, ctx)) {
      if (!toBoolean(ctx.resolve(item))) return false
    }
    return true
  },
}

/** True when some value coerces to true; stops at the first that does. */
export const or: A2uiFunction = {
  name: "or",
  returnType: "boolean",
  lazyArgs: ["values"],
  execute(args, ctx) {
    for (const item of operands("or", args.values, ctx)) {
      if (toBoolean(ctx.resolve(item))) return true
    }
    return false
  },
}

/** The negated DynamicBoolean coercion of `value`. */
export const not: A2uiFunction = {
  name: "not",
  returnType: "boolean",
  execute(args) {
    return !toBoolean(args.value)
  },
}
