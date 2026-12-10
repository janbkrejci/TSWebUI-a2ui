/**
 * Checks engine (architecture.md §3.6, catalog.md RF3/S8/§5.1).
 *
 * Evaluates the spec `checks` (`{condition, message}`) of one component against the data model
 * and returns the messages of the failing rules plus the dependencies of every condition, so a
 * caller can re-evaluate when the data changes. Also builds the implicit rules that atomic form
 * components derive from their props (`required`, `min`/`max`,
 * must-be-true). Display rules (touched/submit) and the Form gate live elsewhere. DOM-free and
 * React-free.
 */
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type {
  DynamicBoolean,
  DynamicValue,
  FunctionCall,
  FunctionDependency,
} from "@tswebui/protocol/types"
import { toBoolean } from "./dialect"
import type { AgentCallError } from "./functions/registry"
import {
  collectDependencies,
  type Dependencies,
  type ResolveContext,
  resolveDynamic,
} from "./resolve"

/** A failing rule's result (`catalog_definition.json#/$defs/ValidationResult`). */
export interface CheckFailure {
  readonly valid: false
  readonly code?: string
  readonly message?: string
  readonly severity: "error" | "warning" | "info"
  readonly [extra: string]: unknown
}

/** Outcome of evaluating one component's rules. */
export interface CheckResult {
  /**
   * Messages of failing rules of severity `error`, in rule order (duplicates kept as given). A
   * failure without any message contributes "".
   */
  readonly messages: readonly string[]
  /** Every failing rule's result in rule order, warnings and info included. */
  readonly results: readonly CheckFailure[]
  /** True when `messages` is empty. */
  readonly valid: boolean
  /**
   * Union of the dependencies of every condition (all rules, not short-circuited),
   * deduplicated, first-seen order.
   */
  readonly dependencies: Dependencies
}

/** A rule to evaluate: a wire `CheckRule` or an implicit one, whose condition may be a literal. */
export type Rule = { readonly condition: unknown; readonly message?: string }

const SEVERITIES: readonly string[] = ["error", "warning", "info"]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The failure of one rule whose condition resolved to `resolved` (protocol §"DynamicBoolean and
 * CheckRule Coercion", rule 2), or undefined when it passes. A ValidationResult keeps its fields;
 * the rule's `message` wins over the result's own message, because `validation_result.yaml#test_validation_result_multiple_rules_preserve_order`
 * expects the rule message next to the function's code although the prose calls the rule message
 * a fallback (the YAML decides, plan R3). Any other value is coerced as a DynamicBoolean.
 * Components that evaluate their own implicit rules use it as well.
 */
export function checkRuleFailure(rule: Rule, resolved: unknown): CheckFailure | undefined {
  if (isRecord(resolved) && typeof resolved.valid === "boolean") {
    if (resolved.valid) return undefined
    const message =
      rule.message ?? (typeof resolved.message === "string" ? resolved.message : undefined)
    const severity = SEVERITIES.includes(String(resolved.severity))
      ? (resolved.severity as CheckFailure["severity"])
      : "error"
    const { message: _message, severity: _severity, ...rest } = resolved
    return {
      ...rest,
      valid: false,
      ...(message === undefined ? {} : { message }),
      severity,
    }
  }
  if (toBoolean(resolved)) return undefined
  return {
    valid: false,
    ...(rule.message === undefined ? {} : { message: rule.message }),
    severity: "error",
  }
}

/**
 * Evaluates `rules` in `scope`. A ValidationResult or the DynamicBoolean coercion decides, and
 * failures of severity `warning` or `info` do not block. A rule waiting for an agent function does
 * not fail; one whose agent function failed does. Never throws: resolution errors are reported
 * through `ctx`.
 */
export function evaluateChecks(
  rules: readonly Rule[] | undefined,
  scope: string,
  ctx: ResolveContext
): CheckResult {
  const messages: string[] = []
  const results: CheckFailure[] = []
  const paths = new Set<string>()
  const deps = new Set<FunctionDependency>()
  for (const rule of rules ?? []) {
    const found = collectDependencies(rule.condition, scope, ctx)
    for (const path of found.paths) paths.add(path)
    for (const dep of found.deps) deps.add(dep)
    const missing: AgentCallError[] = []
    const resolved = resolveDynamic(rule.condition, scope, {
      ...ctx,
      onAgentCall: (error) => missing.push(error),
    })
    const [agentError] = missing
    if (agentError?.pending) continue
    const failure =
      agentError === undefined
        ? checkRuleFailure(rule, resolved)
        : checkRuleFailure({ condition: null, message: rule.message ?? agentError.message }, false)
    if (failure === undefined) continue
    results.push(failure)
    if (failure.severity === "error") messages.push(failure.message ?? "")
  }
  return {
    messages,
    results,
    valid: messages.length === 0,
    dependencies: { paths: [...paths], deps: [...deps] },
  }
}

/**
 * Binds an implicit rule to the component's raw `value` prop (a DataBinding or a literal).
 *
 * The builders are curried because a condition must reference the field value, while the rule
 * itself is configured from literal props (message, pattern, bounds). A component builds the
 * rule from its props and binds its raw `value` prop.
 */
export type ImplicitCheck = (value: DynamicValue) => Rule

/** Messages of the implicit numeric rule; the one used depends on which bounds are set. */
export interface NumericMessages {
  /** Both `min` and `max` are set. */
  readonly range: string
  /** Only `min` is set. */
  readonly min: string
  /** Only `max` is set. */
  readonly max: string
}

/** A call of a basic function; it names its catalog, because the surface may have another or none. */
function call(name: string, args: NonNullable<FunctionCall["args"]>): FunctionCall {
  return { "@call": name, catalogId: BASIC_CATALOG_ID, args }
}

/** `or([not(required(value)), check])`: an empty optional field passes. */
function emptyOr(value: DynamicValue, check: FunctionCall): FunctionCall {
  return call("or", {
    values: [call("not", { value: call("required", { value }) }), check],
  })
}

/** The field must not be empty (catalog.md §5.1 `required`). */
export function implicitRequired(message: string): ImplicitCheck {
  return (value) => ({ condition: call("required", { value }), message })
}

/**
 * A non-empty value must be numeric within the bounds (catalog.md §5.1 `min`/`max`). Returns
 * `undefined` when neither bound is set (no rule).
 */
export function implicitNumeric(
  min: number | undefined,
  max: number | undefined,
  messages: NumericMessages
): ImplicitCheck | undefined {
  if (min === undefined && max === undefined) return undefined
  const message =
    min !== undefined && max !== undefined
      ? messages.range
      : min !== undefined
        ? messages.min
        : messages.max
  return (value) => ({
    condition: emptyOr(
      value,
      call("numeric", {
        value,
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
      })
    ),
    message,
  })
}

/**
 * The value must be true (CheckBox/Switch, catalog.md X4). The value itself is the condition, so
 * the DynamicBoolean coercion applies: `false`, `null` and missing data fail.
 */
export function implicitMustBeTrue(message: string): (value: DynamicBoolean) => Rule {
  return (value) => ({ condition: value, message })
}
