/**
 * The `formatString` function of the basic catalog (architecture.md §1.9, §1.6).
 *
 * `value` is a template parsed by `parseTemplate`; every part is converted with the §1.6 string
 * conversion (null/undefined → "", objects and arrays as JSON) and joined. Nested calls go through
 * the same evaluator (`evaluateFunctionCall`): a failing or unknown nested call reports
 * FUNCTION_ERROR and contributes "". In an agent's call it fails the whole call instead. Agent
 * functions are not called from a template. `now()` is not a registered function (D30), so `${now()}`
 * reports FUNCTION_ERROR and renders as "".
 */
import {
  type A2uiFunction,
  type ExecuteContext,
  evaluateFunctionCall,
  FunctionError,
  invokeFunctionCall,
} from "../registry"
import { parseTemplate, TemplateParseError, type TemplatePart } from "../template"
import { toText } from "./coerce"

function parse(template: string, functionName: string): TemplatePart[] {
  try {
    return parseTemplate(template)
  } catch (error) {
    if (!(error instanceof TemplateParseError)) throw error
    throw new FunctionError({
      functionName,
      message: `${functionName}: ${error.message}`,
      cause: error,
    })
  }
}

/**
 * The text of a `${…}` template, its calls evaluated in `ctx`. For an agent's call a nested call
 * that is not allowed fails at once and any other failure after the last part.
 */
export function renderTemplate(
  template: string,
  functionName: string,
  ctx: ExecuteContext
): string {
  const local: ExecuteContext = { ...ctx, localOnly: true }
  const strict = ctx.caller === "agent"
  let failure: FunctionError | undefined
  let result = ""
  for (const part of parse(template, functionName)) {
    if (typeof part !== "object") result += toText(part)
    else if (!("@call" in part)) result += toText(ctx.resolve(part))
    else if (!strict) result += toText(evaluateFunctionCall(part, local))
    else {
      try {
        result += toText(invokeFunctionCall(part, local))
      } catch (error) {
        if (!(error instanceof FunctionError) || error.invalidCall) throw error
        failure ??= error
      }
    }
  }
  if (failure !== undefined) throw failure
  return result
}

/** Interpolates `${…}` expressions of the `value` template into a string. */
export const formatString: A2uiFunction = {
  name: "formatString",
  returnType: "string",
  execute(args, ctx) {
    const value = args.value
    return typeof value === "string" ? renderTemplate(value, "formatString", ctx) : toText(value)
  },
}
